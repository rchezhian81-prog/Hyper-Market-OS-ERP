import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { useRestartableBackings } from '../support/p3-backings';
import { P3, p3Shop, caller, type Call } from '../support/p3-purchase';
import { DEFAULT_RETAIL_POSTING_MAP } from '../../packages/finance/src/day-book';
import { STREAM } from '../../services/api/src/adapters';
import { makeEvent } from '../../packages/contracts/src/event';
import { validateTallyImport } from '../../packages/tally-export/src/index';
import type { ApiHarness } from '../support/api-harness';
import { shopDateIn } from '../../packages/calendar/src/shop-clock';

/**
 * OB-966 · D-188 (owner, 9 Dec 2026, in writing: "bills A") — through the real head-office routes, on the in-memory event
 * store AND real PostgreSQL: a supplier bill matched (OB-509) to a delivery that came with NO purchase order is checked
 * against that DELIVERY and reaches the books through "Post the payables to the books" like any checked bill — one journal
 * Dr goods received (purchases_grni) / Cr the supplier, the goods-received clearing nets to ZERO after the month end, the
 * month's Tally supplier-bill file carries it, and a re-run posts nothing twice. A bill line for more than was received is
 * held with words. A bill matched BEFORE this change (its old check said "no order — payable ₹0") is picked up once.
 * Example: 10 units came with no order (cost not known), the bill is ₹500 (₹50 each). Synthetic data only.
 */

const backings = useRestartableBackings();
interface Line { accountCode: string; debitMinor: number; creditMinor: number }
interface Journal { entryId: string; kind: string; sourceId: string; period: string; documentDate: string; lines: Line[] }
interface Match { blocked: boolean; payableMinor: number; withheldMinor: number; matchedBy: string; flags: string[]; sources: { received: string; deliveries?: string[] }; lines: { productId: string; status: string; detail: string }[] }

// The shop's own day (India), never the UTC date: the two differ from midnight to 5:30 am in the shop (D-204).
const today = (): string => shopDateIn(new Date().toISOString());
const period = (): string => today().slice(0, 7);
const ok = async (p: Promise<{ status: number; body: unknown }>, what: string) => { const r = await p; expect(r.status, `${what}: ${JSON.stringify(r.body)}`).toBeLessThan(300); return r; };

async function shop(h: ApiHarness, T: string): Promise<Call> {
  await p3Shop(h, T);
  await ok(h.request({ method: 'PUT', path: '/v1/finance/posting-map', userId: P3.OWNER, tenantId: T, idempotencyKey: randomUUID(), body: DEFAULT_RETAIL_POSTING_MAP }), 'map');
  return caller(h, T);
}
const deliveryNoOrder = (call: Call, grnId: string, productId: string, qty: number) => ok(call('POST', `/v1/inventory/goods-receipt/${grnId}`, P3.RECEIVER, {
  warehouseId: P3.BACK, receivedOnDate: today(), currency: 'INR',
  lines: [{ lineId: 'L1', productId, orderedMinor: qty, countedMinor: qty, uom: 'each', unitCost: { minor: 9_999, currency: 'INR' }, condition: 'good' }],
}), `delivery ${grnId}`);
const billNoOrder = (call: Call, invoiceId: string, productId: string, qty: number, unitMinor: number) => ok(call('POST', `/v1/purchase/invoices/${invoiceId}/capture`, P3.BUYER, {
  supplierId: 'sup-1', poId: null, declaredTotalMinor: qty * unitMinor,
  lines: [{ productId, quantity: qty, unitPriceMinor: unitMinor, lineTotalMinor: qty * unitMinor }],
}), `bill ${invoiceId}`);
const matchToDelivery = (call: Call, grnId: string, invoiceId: string) => ok(call('POST', `/v1/inventory/goods-receipt/${grnId}/bill-match`, P3.MATCHER, { invoiceId }), `bill-match ${grnId}`);
const postPayables = async (h: ApiHarness, T: string): Promise<Journal[]> =>
  ((await ok(h.request({ method: 'POST', path: '/v1/finance/payables/post', userId: P3.MATCHER, tenantId: T, idempotencyKey: randomUUID(), body: {} }), 'payables post')).body as { journals: Journal[] }).journals;
const balance = async (h: ApiHarness, T: string, account: string): Promise<number> => (await h.store.readStream(T, 'finance', { type: 'JournalPosted' }))
  .flatMap((e) => (e.event.payload as { lines: Line[] }).lines).filter((l) => l.accountCode === account).reduce((n, l) => n + l.debitMinor - l.creditMinor, 0);
const theCheck = async (call: Call, invoiceId: string): Promise<Match> => ((await ok(call('GET', `/v1/purchase/invoices/${invoiceId}`, P3.MATCHER), 'read bill')).body as { match: Match }).match;

describe.each(backings)('OB-966 · D-188 — a bill for a delivery with no purchase order reaches the books — on $name', ({ harness }) => {
  it('delivery with no order → bill → matched → payables: ONE journal Dr goods received ₹500 / Cr the supplier ₹500; the clearing nets to ZERO after the month end; replay posts nothing', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    await deliveryNoOrder(call, 'g-1', 'P-1', 10);
    await billNoOrder(call, 'INV-1', 'P-1', 10, 5_000);
    await matchToDelivery(call, 'g-1', 'INV-1');

    const check = await theCheck(call, 'INV-1');
    expect(check).toMatchObject({ blocked: false, payableMinor: 50_000, withheldMinor: 0, matchedBy: P3.MATCHER, sources: { received: 'the_delivery_matched_to_the_bill', deliveries: ['g-1'] } });
    expect(check.flags).toContain('checked_against_the_delivery');
    // It has left the list of bills waiting to be checked.
    const toCheck = (await ok(call('GET', '/v1/purchase/invoices', P3.MATCHER), 'list')).body as { invoices: { invoice: { invoiceId: string }; match: { blocked: boolean } | null }[] };
    expect(toCheck.invoices.find((r) => r.invoice.invoiceId === 'INV-1')?.match?.blocked).toBe(false);

    const journals = await postPayables(h, T);
    expect(journals.map((j) => [j.kind, j.sourceId])).toEqual([['supplier_invoice', 'INV-1']]);
    expect(journals[0]!.lines.filter((l) => l.debitMinor + l.creditMinor > 0)).toEqual([
      { accountCode: 'purchases_grni', debitMinor: 50_000, creditMinor: 0 },
      { accountCode: 'supplier_payable', debitMinor: 0, creditMinor: 50_000 },
    ]);
    expect(journals[0]!.documentDate).toBe(today()); // dated as any bill posting: its check's (the match's) shop day
    expect(await postPayables(h, T)).toEqual([]); // replay: nothing twice

    // The month end (OB-964/965) credits the clearing with the delivery once; the bill's journal debits it once → ZERO.
    const adj = await h.request({ method: 'POST', path: `/v1/finance/periods/${period()}/stock-adjustment`, userId: P3.OWNER, tenantId: T, idempotencyKey: randomUUID(), body: {} });
    expect(adj.status, JSON.stringify(adj.body)).toBe(201);
    expect(await balance(h, T, 'purchases_grni')).toBe(0);
    expect(await balance(h, T, 'supplier_payable')).toBe(-50_000);
    expect(await postPayables(h, T)).toEqual([]);

    // The month's Tally supplier-bill file carries it, like any other bill.
    const codes = [...new Set(journals.flatMap((j) => j.lines.map((l) => l.accountCode)))];
    await ok(call('POST', '/v1/finance/tally/ledger-names', P3.MATCHER, { companyName: 'SRE Hyper Market (synthetic)', names: Object.fromEntries(codes.map((c) => [c, `Tally ${c}`])) }), 'ledger names');
    const file = (await ok(h.request({ method: 'GET', path: '/v1/finance/tally/ap-vouchers', query: { period: journals[0]!.period }, userId: P3.MATCHER, tenantId: T }), 'tally')).body as { empty: boolean; vouchers: { entryId: string }[]; xml?: string; controlTotals?: unknown; check: { ok: boolean } };
    expect(file).toMatchObject({ empty: false, check: { ok: true } });
    expect(file.vouchers.map((v) => v.entryId)).toEqual([journals[0]!.entryId]);
    expect(validateTallyImport(file.xml!, file.controlTotals as never).ok).toBe(true);
  }, 120_000);

  it('OB-970 (owner, "freight A") — the same bill with ₹50 FREIGHT: journal Dr goods received ₹550 / Cr the supplier ₹550; the freight is in the goods\' cost, so the clearing still nets to ZERO after the month end', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    await deliveryNoOrder(call, 'g-f', 'P-F', 10);
    await ok(call('POST', '/v1/purchase/invoices/INV-F/capture', P3.BUYER, {
      supplierId: 'sup-1', poId: null, declaredTotalMinor: 55_000, charges: { freightMinor: 5_000 },
      lines: [{ productId: 'P-F', quantity: 10, unitPriceMinor: 5_000, lineTotalMinor: 50_000 }],
    }), 'bill with freight');
    await matchToDelivery(call, 'g-f', 'INV-F');
    expect(await theCheck(call, 'INV-F')).toMatchObject({ blocked: false, payableMinor: 55_000 });
    const journals = await postPayables(h, T);
    expect(journals[0]!.lines.filter((l) => l.debitMinor + l.creditMinor > 0)).toEqual([
      { accountCode: 'purchases_grni', debitMinor: 55_000, creditMinor: 0 },
      { accountCode: 'supplier_payable', debitMinor: 0, creditMinor: 55_000 },
    ]);
    const adj = await h.request({ method: 'POST', path: `/v1/finance/periods/${period()}/stock-adjustment`, userId: P3.OWNER, tenantId: T, idempotencyKey: randomUUID(), body: {} });
    expect(adj.status, JSON.stringify(adj.body)).toBe(201);
    expect(await balance(h, T, 'purchases_grni')).toBe(0);
    expect(await balance(h, T, 'inventory')).toBe(55_000);
  }, 120_000);

  it('a bill for MORE than the delivery brought in (12 billed, 10 in): held with words — only the ₹500 received is payable and posts; ₹100 held back', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    await deliveryNoOrder(call, 'g-2', 'P-2', 10);
    await billNoOrder(call, 'INV-2', 'P-2', 12, 5_000);
    await matchToDelivery(call, 'g-2', 'INV-2');
    const check = await theCheck(call, 'INV-2');
    expect(check).toMatchObject({ blocked: true, payableMinor: 50_000, withheldMinor: 10_000 });
    expect(check.lines).toEqual([expect.objectContaining({ productId: 'P-2', status: 'blocked', detail: 'P-2: billed 12, the delivery brought in 10 (no purchase order). Paying what was received: 50000' })]);
    const journals = await postPayables(h, T);
    expect(journals.map((j) => [j.kind, j.lines.find((l) => l.accountCode === 'supplier_payable')?.creditMinor])).toEqual([['supplier_invoice', 50_000]]);
  }, 120_000);

  it('a person pressing "Check" on such a bill gets the same delivery check (recorded with its sources) — and the books post it once', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    await deliveryNoOrder(call, 'g-3', 'P-3', 10);
    await billNoOrder(call, 'INV-3', 'P-3', 10, 5_000);
    await matchToDelivery(call, 'g-3', 'INV-3');
    const pressed = (await ok(call('POST', '/v1/purchase/invoices/INV-3/match', P3.MATCHER, {}), 'check')).body as Match;
    expect(pressed).toMatchObject({ blocked: false, payableMinor: 50_000, sources: { received: 'the_delivery_matched_to_the_bill', deliveries: ['g-3'] } });
    expect(await theCheck(call, 'INV-3')).toMatchObject({ blocked: false, payableMinor: 50_000 });
    expect((await postPayables(h, T)).map((j) => j.sourceId)).toEqual(['INV-3']);
    expect(await postPayables(h, T)).toEqual([]);

    // §28: the person who booked the delivery in may not check its bill — refused by name, nothing recorded.
    await ok(call('POST', '/v1/inventory/goods-receipt/g-3b', P3.OWNER, {
      warehouseId: P3.BACK, receivedOnDate: today(), currency: 'INR',
      lines: [{ lineId: 'L1', productId: 'P-3B', orderedMinor: 2, countedMinor: 2, uom: 'each', unitCost: { minor: 1, currency: 'INR' }, condition: 'good' }],
    }), 'owner books a delivery in');
    await billNoOrder(call, 'INV-3B', 'P-3B', 2, 1_000);
    await matchToDelivery(call, 'g-3b', 'INV-3B');
    const self = await call('POST', '/v1/purchase/invoices/INV-3B/match', P3.OWNER, {});
    expect(self.status).toBe(409);
    expect((self.body as { error: { code: string; whatHappened: string } }).error).toMatchObject({ code: 'segregation_of_duties', whatHappened: expect.stringContaining('booked in the delivery this bill is for (g-3b)') });
    expect((await theCheck(call, 'INV-3B')).matchedBy).toBe(P3.MATCHER); // the standing check is still the bill match's
  }, 120_000);

  it('bills matched BEFORE this change — held at payable ₹0 by a check that found no order — are picked up by the next posting, ONCE', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    // (a) checked before the delivery match (the old answer: no order, nothing payable), then matched to the delivery.
    await deliveryNoOrder(call, 'g-4', 'P-4', 10);
    await billNoOrder(call, 'INV-4', 'P-4', 10, 5_000);
    const early = (await ok(call('POST', '/v1/purchase/invoices/INV-4/match', P3.MATCHER, {}), 'early check')).body as Match;
    expect(early).toMatchObject({ blocked: true, payableMinor: 0 });
    await matchToDelivery(call, 'g-4', 'INV-4');
    // (b) matched to the delivery, then an old-style check recorded AFTER it (as the code before this change wrote it).
    await deliveryNoOrder(call, 'g-5', 'P-5', 4);
    await billNoOrder(call, 'INV-5', 'P-5', 4, 2_500);
    await matchToDelivery(call, 'g-5', 'INV-5');
    const later = new Date(Date.now() + 60_000).toISOString();
    await h.store.append(T, STREAM.purchase, makeEvent({
      id: `old-match-INV-5-${T}`, type: 'InvoiceMatched', occurredAt: later, idempotencyKey: `old-match-${T}-INV-5`, source: 'test/before-ob966',
      payload: { invoiceId: 'INV-5', poId: null, lines: [{ productId: 'P-5', status: 'blocked', quantityDifference: 4, priceDifferenceMinor: 2_500, payableMinor: 0, detail: 'old' }],
        payableMinor: 0, invoicedMinor: 10_000, withheldMinor: 10_000, blocked: true, detail: 'old', ownerAction: 'old', matchedBy: P3.MATCHER, matchedAt: later,
        sources: { invoice: null, order: null, received: 'none' }, flags: ['no_purchase_order'] },
    }));
    // A posting run before this change would have posted nothing for either; the next one posts each, once.
    const journals = await postPayables(h, T);
    expect(journals.map((j) => [j.sourceId, j.lines.find((l) => l.accountCode === 'supplier_payable')?.creditMinor]).sort()).toEqual([['INV-4', 50_000], ['INV-5', 10_000]]);
    expect(await postPayables(h, T)).toEqual([]);
  }, 120_000);

  it('a no-order bill NOT matched to any delivery is unchanged: nothing to check it against, payable ₹0, nothing posts (control)', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    await billNoOrder(call, 'INV-6', 'P-6', 10, 5_000); // no delivery matched to it at all
    const pressed = (await ok(call('POST', '/v1/purchase/invoices/INV-6/match', P3.MATCHER, {}), 'check')).body as Match;
    expect(pressed).toMatchObject({ blocked: true, payableMinor: 0, sources: { received: 'none' } });
    expect(await postPayables(h, T)).toEqual([]);
  }, 120_000);
});
