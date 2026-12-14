import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { ApiHarness } from '../support/api-harness';
import { r3OpsBackings, tenantClient, type Res } from '../support/r3-ops-backings';
import { deliveryPlaces } from '../support/approved-supplier';
import { DEFAULT_RETAIL_POSTING_MAP } from '../../packages/finance/src/day-book';

/**
 * OB-963 (owner, 8 Dec 2026, in writing: "books A") — through the real API, on the in-memory event store AND real
 * PostgreSQL, with a cold restart: opening stock loaded with its cost NOT KNOWN (OB-958) → a cost typed by one person and
 * approved by another (OB-960) → ONE journal Dr inventory / Cr opening_balance_adjustment for quantity × cost, dated the
 * approval's shop date, through the accountant's posting map. While the map has no rule for it, the approval still values
 * the stock and the journal WAITS, said in words, and the month-end stock adjustment waits for it too; once mapped, the
 * posting run puts it in the books once. A replay, or two people deciding at once, never posts twice. The month end: cost
 * of goods sold is exactly the goods sold — the typed opening value is not in it, and the stock is not adjusted twice.
 * Made-up names.
 */

const backings = r3OpsBackings();
const OWNER = 'u-owner';
const MANAGER = 'u-manager';
const MANAGER2 = 'u-manager-2';
const ACCT = 'u-acct';

type Line = { accountCode: string; debitMinor: number; creditMinor: number };
type Journal = { entryId: string; period: string; documentDate: string; narrative: string; lines: Line[] };
type Books = { costs: { sourceId: string; posted: boolean; valueMinor: number }[]; unposted: string[]; valueMinor: number; postedValueMinor: number; waiting: string | null; journals: Journal[] };

describe.each(backings)('OB-963: a typed and approved opening cost posts its own journal, once — on $name', ({ harness, restart }) => {
  it('unmapped → valued, the journal waits (and the month end with it) → mapped → posted once; mapped at approval → posted with it; COGS unmoved', async () => {
    let h: ApiHarness = harness();
    const T = randomUUID();
    await h.seedOwner(T, OWNER);
    await h.provisionRole(T, MANAGER, 'store_manager');
    await h.provisionRole(T, MANAGER2, 'store_manager');
    await h.provisionRole(T, ACCT, 'accountant');
    await deliveryPlaces(h, T, 'S1', 'S1-BACK');
    const { req, ok } = tenantClient(() => h, T);
    const code = (r: Res): string | undefined => (r.body as { error?: { code?: string } }).error?.code;
    const putMap = (rules: typeof DEFAULT_RETAIL_POSTING_MAP.rules) => ok(h.request({ method: 'PUT', path: '/v1/finance/posting-map', userId: OWNER, tenantId: T, idempotencyKey: `map-${randomUUID()}`, body: { rules } }), 'posting map');
    const publish = async (productId: string, name: string, baseUom: string) => ok(req('POST', `/v1/catalogue/products/${productId}/publish`, {
      product: { sku: productId, name, baseUom, primaryCategoryId: 'grocery', taxClass: '1006', lifecycle: 'active', handling: 'ambient' },
      categories: [{ categoryId: 'grocery', name: 'Grocery', parentId: null }],
    }, OWNER), `publish ${productId}`);
    await publish('p-oil', 'TEST OIL 1L', 'ea');
    await publish('p-soap', 'TEST SOAP 100G', 'ea');
    await publish('p-dal', 'TEST DAL LOOSE', 'kg');
    const shopNow = new Date(Date.now() + 330 * 60_000).toISOString();
    const TODAY = shopNow.slice(0, 10);
    const PERIOD = shopNow.slice(0, 7);

    // The accountant's map WITHOUT the new rule (as every shop's map stands today).
    await putMap(DEFAULT_RETAIL_POSTING_MAP.rules.filter((r) => r.kind !== 'opening_stock_cost'));

    // The opening load (OB-958): soap and loose dal with their cost NOT KNOWN. Then a delivery of oil, bought at ₹50.
    const GRN = 'opening-load-963';
    await ok(req('POST', `/v1/inventory/goods-receipt/${GRN}`, {
      warehouseId: 'S1-BACK', receivedOnDate: TODAY, currency: 'INR',
      lines: [
        { lineId: 'L2', productId: 'p-soap', orderedMinor: 5, countedMinor: 5, uom: 'ea', unitCost: { minor: 0, currency: 'INR' }, condition: 'good', costNotKnown: true },
        { lineId: 'L3', productId: 'p-dal', orderedMinor: 2_500, countedMinor: 2_500, uom: 'kg', unitCost: { minor: 0, currency: 'INR' }, condition: 'good', costNotKnown: true },
      ],
    }, OWNER), 'opening load');
    await ok(req('POST', '/v1/inventory/movements', {
      movementId: 'rcv-oil', productId: 'p-oil', locationId: 'S1-BACK', kind: 'received', quantityMinor: 10, uom: 'ea', occurredAt: `${TODAY}T03:00:00.000Z`, enteredBy: OWNER, unitCostMinor: 5_000,
    }, OWNER), 'oil bought');

    const propose = (who: string, id: string, lineId: string, unitCostMinor: number) => req('POST', `/v1/inventory/opening-stock-cost/${id}`, { grnId: GRN, lineId, unitCostMinor }, who);
    const decide = (who: string, id: string) => req('POST', `/v1/inventory/opening-stock-cost/${id}/decision`, { decision: 'approve' }, who);
    const books = async () => (await ok(req('GET', '/v1/finance/opening-stock-costs', undefined, ACCT), 'books')).body as Books;
    const ours = async () => (await books()).journals;

    // ── unmapped: the approval values the soap; its journal WAITS, said in words; nothing guessed ───────────────────────
    await ok(propose(MANAGER, 'oc-1', 'L2', 3_000), 'manager types ₹30.00 for the soap');
    const approved = await ok(decide(OWNER, 'oc-1'), 'owner approves');
    expect((approved.body as { books: unknown }).books).toMatchObject({ state: 'waiting', reason: 'not_mapped' });
    expect(((approved.body as { books: { words: string } }).books.words)).toContain('Waiting for the accountant\'s posting rule');
    h = restart(h);
    let b = await books();
    expect(b.unposted).toEqual([`opening-cost:${GRN}:L2`]);
    expect(b.waiting).toContain('Waiting for the accountant\'s posting rule');
    expect(b.journals).toEqual([]);
    // The month-end adjustment waits for it (else cost of goods sold would absorb the typed value).
    const early = await req('POST', `/v1/finance/periods/${PERIOD}/stock-adjustment`, {}, OWNER);
    expect(code(early)).toBe('stock_postings_outstanding');
    expect((early.body as { error: { whatHappened: string } }).error.whatHappened).toContain(`opening-cost:${GRN}:L2`);
    const run0 = await ok(req('POST', '/v1/finance/opening-stock-costs/post', {}, ACCT), 'run while unmapped');
    expect((run0.body as { posted: unknown[]; exceptions: { reason: string }[] })).toMatchObject({ posted: [], exceptions: [{ reason: 'not_mapped' }] });

    // ── the accountant maps it: the run posts it ONCE, dated the approval's shop date; again → nothing ─────────────────
    await putMap(DEFAULT_RETAIL_POSTING_MAP.rules);
    const run1 = await ok(req('POST', '/v1/finance/opening-stock-costs/post', {}, ACCT), 'run once mapped');
    expect((run1.body as { posted: Journal[] }).posted.map((j) => j.entryId)).toEqual([`opening-stock-cost:${GRN}:L2`]);
    expect((await ok(req('POST', '/v1/finance/opening-stock-costs/post', {}, ACCT), 'run again')).body).toMatchObject({ posted: [], exceptions: [] });
    let js = await ours();
    expect(js).toHaveLength(1);
    expect(js[0]).toMatchObject({ entryId: `opening-stock-cost:${GRN}:L2`, period: PERIOD, documentDate: TODAY });
    expect(js[0]!.lines).toEqual([{ accountCode: 'inventory', debitMinor: 15_000, creditMinor: 0 }, { accountCode: 'opening_balance_adjustment', debitMinor: 0, creditMinor: 15_000 }]);
    // The opening receipt is named by its document number (GRN…), as the office screens name it.
    expect(js[0]!.narrative).toMatch(new RegExp(`^Opening stock cost typed and approved \\(OB-963\\): TEST SOAP 100G \\[p-soap\\], 5 ea at ₹30\\.00 each = ₹150\\.00, opening receipt GRN\\S+ line L2; typed by ${MANAGER}, approved by ${OWNER}$`));

    // ── mapped at the approval: posted IN the approval's write; two people deciding at once → one decision, one journal ─
    await ok(propose(MANAGER, 'oc-2', 'L3', 8_600), 'manager types ₹86.00 a kg for the dal');
    const [a, c] = await Promise.all([decide(OWNER, 'oc-2'), decide(MANAGER2, 'oc-2')]);
    const landed = [a, c].filter((r) => r.status === 200);
    expect(landed, JSON.stringify([a.body, c.body])).toHaveLength(1);
    expect((landed[0]!.body as { books: unknown }).books).toEqual({ state: 'posted', entryId: `opening-stock-cost:${GRN}:L3`, period: PERIOD });
    const loser = [a, c].find((r) => r.status !== 200)!;
    // The loser is refused however the two writes interleave: while the winner is mid-write (concurrent_change), after it
    // decided (already_decided), or after it had already valued the line ("already has its cost — nothing is valued twice").
    expect(['concurrent_change', 'already_decided', 'not_waiting_for_a_typed_cost']).toContain(code(loser));
    // A replay by the person who decided: already decided, nothing posted again.
    const winner = landed[0] === a ? OWNER : MANAGER2;
    expect((await ok(decide(winner, 'oc-2'), 'replay')).body).toMatchObject({ alreadyDecided: true });
    h = restart(h);
    js = await ours();
    expect(js.map((j) => j.entryId).sort()).toEqual([`opening-stock-cost:${GRN}:L2`, `opening-stock-cost:${GRN}:L3`]);
    expect(js.find((j) => j.entryId.endsWith(':L3'))!.lines.map((l) => l.debitMinor + l.creditMinor)).toEqual([21_500, 21_500]); // 2.5 kg × ₹86.00
    b = await books();
    expect([b.unposted, b.valueMinor, b.postedValueMinor, b.waiting]).toEqual([[], 36_500, 36_500, null]);
    expect((await ok(req('POST', '/v1/finance/opening-stock-costs/post', {}, ACCT), 'run after')).body).toMatchObject({ posted: [] });

    // ── the month end: sell one oil and one soap; cost of goods sold = ₹50 + ₹30 — the typed value is not in it ────────
    await ok(req('POST', '/v1/sales', {
      saleId: 'S-963', receiptNumber: 'R-963', laneId: 'lane-1', cashierId: OWNER, locationId: 'S1-BACK', tradingDay: TODAY, committedAt: `${TODAY}T04:00:00.000Z`,
      totalMinor: 14_000, currency: 'INR', packVersion: 1,
      lines: [
        { productId: 'p-oil', quantityMinor: 1, uom: 'ea', unitPriceMinor: 10_000, lineTotalMinor: 10_000, taxRateBps: 0 },
        { productId: 'p-soap', quantityMinor: 1, uom: 'ea', unitPriceMinor: 4_000, lineTotalMinor: 4_000, taxRateBps: 0 },
      ],
      tenders: [{ kind: 'cash', amountMinor: 14_000 }],
    }, OWNER), 'sale');
    const month = (await ok(req('GET', `/v1/finance/periods/${PERIOD}/stock-valuation`, undefined, ACCT), 'month')).body as {
      valuation: { closingValueMinor: number; purchases: { purchasesMinor: number }; openingCostsTyped?: { valueMinor: number; lines: number; words: string } };
      figures: { booksInventoryBeforeMinor: number; purchasesMinor: number; closingValueMinor: number; costOfSalesMinor: number; inventoryChangeMinor: number };
      outstandingStockPostings: string[];
    };
    expect(month.outstandingStockPostings).toEqual([]);
    expect(month.valuation.openingCostsTyped).toMatchObject({ valueMinor: 36_500, lines: 2 });
    expect(month.valuation.openingCostsTyped!.words).toBe('2 opening stock line(s) had their cost typed and approved this month (₹365.00) — in the closing stock value, not a purchase; each is in the books by its own opening stock journal (Dr inventory, Cr opening balance adjustment — OB-963), so it is not in cost of goods sold.');
    expect(month.figures).toEqual(expect.objectContaining({
      booksInventoryBeforeMinor: 36_500, // the two opening-stock journals
      purchasesMinor: 50_000, // the oil only — a typed opening cost is never a purchase
      closingValueMinor: 9 * 5_000 + 4 * 3_000 + 21_500, // oil 9 @ ₹50 · soap 4 @ ₹30 · dal 2.5 kg @ ₹86
      costOfSalesMinor: 5_000 + 3_000, // one oil and one soap — exactly the goods sold
    }));
    const adj = await ok(req('POST', `/v1/finance/periods/${PERIOD}/stock-adjustment`, {}, OWNER), 'month-end adjustment');
    const adjLines = (adj.body as { posted: { lines: Line[] } }).posted.lines;
    // The stock is not adjusted twice: the month end raises inventory only by what the journals did not (₹500 of oil less ₹80 sold).
    expect(adjLines).toContainEqual({ accountCode: 'inventory', debitMinor: 9 * 5_000 + 4 * 3_000 + 21_500 - 36_500, creditMinor: 0 });
    expect(adjLines).toContainEqual({ accountCode: 'cost_of_goods_sold', debitMinor: 8_000, creditMinor: 0 });
  }, 180_000);
});
