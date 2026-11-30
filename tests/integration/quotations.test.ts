import { describe, it, expect } from 'vitest';
import { apiHarness, type ApiHarness } from '../support/api-harness';
import { approvedRequestId, askForApproval, decide } from '../support/approval-request';
import { shopDateIn } from '../../packages/calendar/src/shop-clock';

// Quotations, end to end (M12-FR-02 / M22, API-05). A price PROMISED, not a sale: it moves no stock, the
// quoted price is honoured only inside its validity window (an expired quote is refused, never silently
// re-priced), a below-floor price needs an approval a separate person holding the pricing-approval authority gave
// in their own session (§28 · ADR-0024, kind `quotation_below_floor` — before, any typed name passed), converting is idempotent (one quote →
// one sale), and a withdrawn/expired quote is KEPT as a lost-sale signal (hard rule #6). Writes gated
// pos.quotation.write; the list and follow-up read pos.quotation.read.

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
// D-158: a quote is issued TODAY (the product stamps it with the real clock), so its validity is counted from today —
// a fixed "valid until 31 Dec 2027" stops being in the future once the calendar passes it.
const TODAY = shopDateIn(new Date().toISOString());
const daysFromToday = (n: number): string => new Date(Date.parse(`${TODAY}T00:00:00.000Z`) + n * 86_400_000).toISOString().slice(0, 10);
const VALID_UNTIL = daysFromToday(365);

const codeOf = (res: { body: unknown }): string | undefined => (res.body as { error?: { code?: string } }).error?.code;

const line = (over: Record<string, unknown> = {}) =>
  ({ lineId: 'l1', productId: 'p1', description: 'Rice 25kg', unitPriceMinor: 420000, quantityMinor: 1, uom: 'bag', taxBps: 0, ...over });

const issue = (h: ApiHarness, u: string, id: string, body: Record<string, unknown> = {}, key = `i-${id}`) =>
  h.request({ method: 'POST', path: `/v1/pos/quotations/${id}`, userId: u, tenantId: A, idempotencyKey: key,
    body: { storeId: 's1', customerRef: 'cust-1', currency: 'INR', validUntil: VALID_UNTIL, lines: [line()], ...body } });
const convert = (h: ApiHarness, u: string, id: string, body: Record<string, unknown>, key = `c-${id}`) =>
  h.request({ method: 'POST', path: `/v1/pos/quotations/${id}/convert`, userId: u, tenantId: A, idempotencyKey: key, body });
const withdraw = (h: ApiHarness, u: string, id: string, body: Record<string, unknown>, key = `w-${id}`) =>
  h.request({ method: 'POST', path: `/v1/pos/quotations/${id}/withdraw`, userId: u, tenantId: A, idempotencyKey: key, body });
const list = (h: ApiHarness, u: string, query?: Record<string, string>) =>
  h.request({ method: 'GET', path: '/v1/pos/quotations', userId: u, tenantId: A, ...(query ? { query } : {}) });
const followUp = (h: ApiHarness, u: string, query: Record<string, string>) =>
  h.request({ method: 'GET', path: '/v1/pos/quotations/follow-up', userId: u, tenantId: A, query });

async function cast(): Promise<ApiHarness> {
  const h = apiHarness();
  await h.seedOwner(A, 'u-owner');                    // pos.quotation.write + read
  await h.provisionRole(A, 'u-mgr', 'store_manager'); // pos.quotation.write + read
  await h.provisionRole(A, 'u-cash', 'cashier');      // neither
  // R9-A · OB-532: a product never received at a cost needs the OWNER's approval to be quoted — so p1 has come in at s1 at
  // ₹95.00 a unit (an opening-stock receipt before the cutover GO), and head office knows its floor.
  const booked = await h.request({ method: 'POST', path: '/v1/inventory/goods-receipt/opening-q-cast', userId: 'u-owner', tenantId: A, idempotencyKey: 'opening-q-cast',
    body: { warehouseId: 's1', receivedOnDate: '2027-01-02', currency: 'INR', lines: [{ lineId: 'L1', productId: 'p1', orderedMinor: 10, countedMinor: 10, uom: 'ea', unitCost: { minor: 9500, currency: 'INR' }, condition: 'good' }] } });
  if (booked.status !== 201) throw new Error(JSON.stringify(booked.body));
  return h;
}

describe('quotations: a price promised, converted once, held only while valid (M12-FR-02)', () => {
  it('issues a quotation, converts it at the quoted prices once (idempotently), and survives a restart', async () => {
    const h = await cast();
    expect((await issue(h, 'u-mgr', 'q1')).status).toBe(201);
    expect((await list(h, 'u-owner', { state: 'issued' })).body).toMatchObject({ count: 1 });

    const conv = await convert(h, 'u-mgr', 'q1', { saleId: 'sale-1' });
    expect(conv.status).toBe(200);
    const body = conv.body as { converted: boolean; saleId: string; saleLines: { unitPriceMinor: number }[] };
    expect(body).toMatchObject({ converted: true, saleId: 'sale-1' });
    expect(body.saleLines[0]!.unitPriceMinor).toBe(420000); // the promised price

    // A second convert returns the sale that already exists — one quote becomes one sale, not two.
    const again = await convert(h, 'u-mgr', 'q1', { saleId: 'sale-2' }, 'c-q1-again');
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ converted: false, alreadyConverted: true, saleId: 'sale-1' });

    // Durable across a restart.
    const h2 = apiHarness({ store: h.store });
    expect((await list(h2, 'u-owner', { state: 'converted' })).body).toMatchObject({ count: 1 });
  });

  it('refuses a below-floor price without a separate approver, a typed one, a self-approval or one without the authority (§28)', async () => {
    const h = await cast();
    // OB-525 (round 8): head office reads the floor ITSELF — here p1 came in at store s1 at ₹95.00 a unit (an opening-stock
    // receipt before the cutover GO, valued from the extract), so ₹90.00 is below its floor. A request naming a floor or a
    // cost is refused, never believed.
    const booked = await h.request({ method: 'POST', path: '/v1/inventory/goods-receipt/opening-q-floor', userId: 'u-owner', tenantId: A, idempotencyKey: 'opening-q-floor',
      body: { warehouseId: 's1', receivedOnDate: '2027-01-02', currency: 'INR', lines: [{ lineId: 'L1', productId: 'p1', orderedMinor: 10, countedMinor: 10, uom: 'ea', unitCost: { minor: 9500, currency: 'INR' }, condition: 'good' }] } });
    expect(booked.status, JSON.stringify(booked.body)).toBe(201);
    const typedFloor = await issue(h, 'u-mgr', 'q-typed-floor', { marginFloorBps: 1000, lines: [line({ unitPriceMinor: 10000, unitCostMinor: 9500 })] });
    expect(typedFloor.status).toBe(400);
    expect(codeOf(typedFloor)).toBe('quotation_carries_floor_or_cost');
    const belowFloor = { lines: [line({ unitPriceMinor: 9000 })] };
    const asked = (id: string) => ({ kind: 'quotation_below_floor', subjectRef: id, details: { storeId: 's1', customerRef: 'cust-1', currency: 'INR', validUntil: VALID_UNTIL, ...belowFloor, quotationId: id }, valueMinor: null });

    const unapproved = await issue(h, 'u-mgr', 'q-lo', belowFloor);
    expect(unapproved.status).toBe(422);
    expect(codeOf(unapproved)).toBe('quotation_below_floor_unapproved');

    // The audit's case: before, any name typed here passed with no authority check at all.
    const typed = await issue(h, 'u-mgr', 'q-typed', { ...belowFloor, approval: { subjectRef: 'q-typed', status: 'approved', decidedBy: 'u-cash', reason: 'x' } }, 'i-q-typed');
    expect(codeOf(typed)).toBe('approver_named_without_approval');

    const mgrs = ((await askForApproval(h, A, 'u-mgr', asked('q-self'))).body as { requestId: string }).requestId;
    expect((await decide(h, A, 'u-mgr', mgrs)).status).toBe(403);  // the store manager holds no pricing-approval authority
    expect((await decide(h, A, 'u-cash', mgrs)).status).toBe(403); // nor does a cashier
    const owners = ((await askForApproval(h, A, 'u-owner', asked('q-own'))).body as { requestId: string }).requestId;
    expect(codeOf(await decide(h, A, 'u-owner', owners))).toBe('self_approval'); // who may approve, never their own

    // The owner (holds price.change.approve) approves in their own session — it lets exactly this quotation through.
    const approvalId = await approvedRequestId(h, A, 'u-mgr', 'u-owner', asked('q-ok'));
    expect(codeOf(await issue(h, 'u-mgr', 'q-other', { ...belowFloor, approvalId }, 'i-q-other'))).toBe('approval_does_not_match');
    const approved = await issue(h, 'u-mgr', 'q-ok', { ...belowFloor, approvalId }, 'i-q-ok');
    expect(approved.status).toBe(201);
  });

  it('honours the price only inside the validity window — an expired quote is refused, not re-priced', async () => {
    const h = await cast();
    await issue(h, 'u-mgr', 'q-exp', { validUntil: daysFromToday(30) });
    const expired = await convert(h, 'u-mgr', 'q-exp', { saleId: 'sale-x', at: `${daysFromToday(31)}T09:00:00Z` }); // the day after it ran out
    expect(expired.status).toBe(422);
    expect(codeOf(expired)).toBe('quotation_expired');
  });

  it('withdraws with a reason (kept), refuses converting a withdrawn quote, and refuses a reasonless withdraw', async () => {
    const h = await cast();
    await issue(h, 'u-mgr', 'q-wd');
    expect((await withdraw(h, 'u-mgr', 'q-wd', { reason: 'customer went elsewhere' })).status).toBe(200);
    expect((await list(h, 'u-owner', { state: 'withdrawn' })).body).toMatchObject({ count: 1 }); // kept, not deleted

    const conv = await convert(h, 'u-mgr', 'q-wd', { saleId: 'sale-y' });
    expect(conv.status).toBe(422);
    expect(codeOf(conv)).toBe('quotation_withdrawn');

    await issue(h, 'u-mgr', 'q-wd2');
    expect((await withdraw(h, 'u-mgr', 'q-wd2', { reason: '' })).status).toBe(400);
  });

  it('surfaces quotations expiring soon on the follow-up list (soonest first)', async () => {
    const h = await cast();
    await issue(h, 'u-mgr', 'q-soon', { validUntil: daysFromToday(60) });
    const res = await followUp(h, 'u-owner', { today: daysFromToday(58), withinDays: '3' });
    expect(res.status).toBe(200);
    const body = res.body as { quotations: { quotationId: string; daysLeft: number }[] };
    expect(body.quotations.find((q) => q.quotationId === 'q-soon')).toMatchObject({ daysLeft: 2 });
  });

  it('refuses a re-issue of a known id (409), an unknown convert (404), and gates on the permissions', async () => {
    const h = await cast();
    await issue(h, 'u-mgr', 'q1');
    const dup = await issue(h, 'u-mgr', 'q1', {}, 'i-q1-dup');
    expect(dup.status).toBe(409);
    expect(codeOf(dup)).toBe('quotation_already_exists');

    expect((await convert(h, 'u-mgr', 'nope', { saleId: 's' })).status).toBe(404);

    // A cashier holds neither permission → refused on write and read.
    expect((await issue(h, 'u-cash', 'q-cash')).status).toBe(403);
    expect((await list(h, 'u-cash')).status).toBe(403);
  });
});
