import { describe, it, expect, afterEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { useRestartableBackings } from '../support/p3-backings';
import { P3, p3Shop, caller, issuedOrder, received, capturedAndMatched, type Call } from '../support/p3-purchase';
import { DEFAULT_RETAIL_POSTING_MAP } from '../../packages/finance/src/day-book';
import type { ApiHarness } from '../support/api-harness';

/**
 * OB-964 · OB-965 · D-187 (owner, 9 Dec 2026, in writing: "1 C, 2 A") — through the real head-office routes, on the
 * in-memory event store AND real PostgreSQL: the month-end stock adjustment counts a supplier bill matched to a delivery
 * whose cost was not known (OB-509) ONCE in purchases.
 *   • OB-964 "C": a bill-match cost posting adds to purchases only what its receipt was NOT already counted at in the
 *     receipt's own month (bill − counted). Same month: the receipt is counted at the bill's value, the bill adds nothing.
 *   • OB-965 "A": matching the bill UNLOCKS the receipt's month — a month not posted yet is valued with the bill's price for
 *     those units; a month ALREADY posted (it could only be, at the average) is never re-posted: only the difference counts
 *     in the bill's own month.
 * Example everywhere: 10 units, bill ₹500 (₹50 each), 4 sold. Every case checks purchases, closing stock, cost of goods
 * sold, the inventory account, and that the goods-received clearing nets to ZERO once the bills' own postings are in.
 * Synthetic data only.
 */

const backings = useRestartableBackings();
const inr = (minor: number) => ({ minor, currency: 'INR' });
interface Figures { booksInventoryBeforeMinor: number; purchasesMinor: number; closingValueMinor: number; costOfSalesMinor: number; inventoryChangeMinor: number }
interface Line { accountCode: string; debitMinor: number; creditMinor: number }
interface Preview { figures: Figures; valuation: { closingValueMinor: number; purchases: { purchasesMinor: number; unvalued: string[]; billCostsAtReceipt?: string[] }; unvalued: unknown[] } }

afterEach(() => { vi.useRealTimers(); });

const period = (): string => new Date().toISOString().slice(0, 7);
const sell = (call: Call, saleId: string, productId: string, qty: number) => call('POST', '/v1/sales', P3.OWNER, {
  saleId, receiptNumber: `R-${saleId}`, laneId: 'lane-1', cashierId: P3.OWNER, locationId: P3.STORE, tradingDay: new Date().toISOString().slice(0, 10),
  committedAt: new Date().toISOString(), totalMinor: qty * 10_500, currency: 'INR', packVersion: 1,
  lines: [{ productId, quantityMinor: qty, uom: 'each', unitPriceMinor: 10_500, lineTotalMinor: qty * 10_500, taxRateBps: 500 }],
  tenders: [{ kind: 'cash', amountMinor: qty * 10_500 }],
});
/** A delivery with NO order: its cost is not known (OB-509) until the supplier's bill is matched. */
const deliveryNoOrder = (call: Call, grnId: string, productId: string, qty: number) => call('POST', `/v1/inventory/goods-receipt/${grnId}`, P3.RECEIVER, {
  warehouseId: P3.BACK, receivedOnDate: new Date().toISOString().slice(0, 10), currency: 'INR',
  lines: [{ lineId: 'L1', productId, orderedMinor: qty, countedMinor: qty, uom: 'each', unitCost: inr(9_999), condition: 'good' }],
});
const billNoOrder = (call: Call, invoiceId: string, productId: string, qty: number, unitMinor: number) => call('POST', `/v1/purchase/invoices/${invoiceId}/capture`, P3.BUYER, {
  supplierId: 'sup-1', poId: null, declaredTotalMinor: qty * unitMinor,
  lines: [{ productId, quantity: qty, unitPriceMinor: unitMinor, lineTotalMinor: qty * unitMinor }],
});
const matchBill = (call: Call, grnId: string, invoiceId: string) => ok(call('POST', `/v1/inventory/goods-receipt/${grnId}/bill-match`, P3.MATCHER, { invoiceId }), `bill-match ${grnId}`);
const ok = async (p: Promise<{ status: number; body: unknown }>, what: string) => { const r = await p; expect(r.status, `${what}: ${JSON.stringify(r.body)}`).toBeLessThan(300); return r; };

async function shop(h: ApiHarness, T: string): Promise<Call> {
  await p3Shop(h, T);
  await ok(h.request({ method: 'PUT', path: '/v1/finance/posting-map', userId: P3.OWNER, tenantId: T, idempotencyKey: randomUUID(), body: DEFAULT_RETAIL_POSTING_MAP }), 'map');
  return caller(h, T);
}
const preview = async (h: ApiHarness, T: string, p: string): Promise<Preview> => (await ok(h.request({ method: 'GET', path: `/v1/finance/periods/${p}/stock-valuation`, userId: P3.MATCHER, tenantId: T }), `preview ${p}`)).body as Preview;
const adjust = (h: ApiHarness, T: string, p: string) => h.request({ method: 'POST', path: `/v1/finance/periods/${p}/stock-adjustment`, userId: P3.OWNER, tenantId: T, idempotencyKey: randomUUID(), body: {} });
const posted = async (h: ApiHarness, T: string, p: string): Promise<Figures> => {
  const r = await adjust(h, T, p);
  expect(r.status, `adjust ${p}: ${JSON.stringify(r.body)}`).toBe(201);
  return (r.body as { posted: { stockPeriod: Figures } }).posted.stockPeriod;
};
const balance = async (h: ApiHarness, T: string, account: string): Promise<number> => (await h.store.readStream(T, 'finance', { type: 'JournalPosted' }))
  .flatMap((e) => (e.event.payload as { lines: Line[] }).lines).filter((l) => l.accountCode === account).reduce((n, l) => n + l.debitMinor - l.creditMinor, 0);
/**
 * The supplier bills' own postings (Dr goods-received clearing): once they are in, the clearing must net to zero. OB-966 ·
 * D-188 (owner, 9 Dec 2026, "bills A"): a bill for a delivery with NO order is checked against that delivery and posts like
 * any checked bill, so its value no longer waits on the clearing — the month end credits it once, its bill debits it once.
 */
const NO_ORDER_BILL_WAITING = 0;
async function grniAfterBills(h: ApiHarness, T: string): Promise<number> {
  await ok(h.request({ method: 'POST', path: '/v1/finance/payables/post', userId: P3.MATCHER, tenantId: T, idempotencyKey: randomUUID(), body: {} }), 'payables post');
  return balance(h, T, 'purchases_grni');
}

describe.each(backings)('OB-964 · OB-965 — month-end purchases count a matched bill once — on $name', ({ harness }) => {
  it('CONTROL — cost known at delivery (ordered at ₹50), billed: purchases ₹500, closing ₹300, COGS ₹200; inventory ₹300; clearing nets to zero', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    await issuedOrder(call, 'PO-K', [{ productId: 'P-K', qty: 10, unitMinor: 5_000 }]);
    await received(call, 'g-k', 'PO-K', [{ productId: 'P-K', qty: 10, unitMinor: 5_000 }]);
    await capturedAndMatched(call, 'INV-K', 'PO-K', [{ productId: 'P-K', qty: 10, unitMinor: 5_000 }]);
    await ok(sell(call, 'S-K', 'P-K', 4), 'sale');
    expect(await posted(h, T, period())).toMatchObject({ purchasesMinor: 50_000, closingValueMinor: 30_000, costOfSalesMinor: 20_000 });
    expect(await balance(h, T, 'inventory')).toBe(30_000);
    expect(await grniAfterBills(h, T)).toBe(0);
  }, 120_000);

  it('SAME MONTH — cost not known, bill ₹500 matched in the same month: purchases ₹500 ONCE (was ₹1,000), COGS ₹200 (was ₹700); the clearing nets to ZERO (OB-966)', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    expect((await deliveryNoOrder(call, 'g-u', 'P-U', 10)).status).toBe(201);
    await ok(billNoOrder(call, 'INV-U', 'P-U', 10, 5_000), 'bill');
    await matchBill(call, 'g-u', 'INV-U');
    await ok(sell(call, 'S-U', 'P-U', 4), 'sale');
    const pv = await preview(h, T, period());
    expect(pv.figures).toMatchObject({ purchasesMinor: 50_000, closingValueMinor: 30_000, costOfSalesMinor: 20_000 });
    expect(pv.valuation.purchases.billCostsAtReceipt).toEqual(['bill-cost:g-u:L1']); // the receipt was counted at its bill's value
    const j = await posted(h, T, period());
    expect(j).toMatchObject({ purchasesMinor: 50_000, closingValueMinor: 30_000, costOfSalesMinor: 20_000 });
    expect(await balance(h, T, 'inventory')).toBe(30_000);
    expect(await balance(h, T, 'cost_of_goods_sold')).toBe(20_000);
    expect(await grniAfterBills(h, T)).toBe(NO_ORDER_BILL_WAITING); // OB-966: nets to ZERO (was the no-order bill's ₹500 waiting)
  }, 120_000);

  it('LANDED CHARGE — a costed receipt (₹50) whose bill adds ₹50 freight: purchases ₹550 counted once, closing ₹330, COGS ₹220', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    await issuedOrder(call, 'PO-L', [{ productId: 'P-L', qty: 10, unitMinor: 5_000 }]);
    await received(call, 'g-l', 'PO-L', [{ productId: 'P-L', qty: 10, unitMinor: 5_000 }]);
    await capturedAndMatched(call, 'INV-L', 'PO-L', [{ productId: 'P-L', qty: 10, unitMinor: 5_000 }], { freightMinor: 5_000 });
    await ok(sell(call, 'S-L', 'P-L', 4), 'sale');
    const j = await posted(h, T, period());
    expect(j).toMatchObject({ purchasesMinor: 55_000, closingValueMinor: 33_000, costOfSalesMinor: 22_000 });
    expect(await balance(h, T, 'inventory')).toBe(33_000);
  }, 120_000);

  it('TYPED OPENING COST (OB-960/963) — still not a purchase: purchases ₹0, books before ₹300 (its own journal), closing ₹180, COGS ₹120', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    const GRN = 'opening-load-964';
    await ok(call('POST', `/v1/inventory/goods-receipt/${GRN}`, P3.OWNER, {
      warehouseId: P3.BACK, receivedOnDate: new Date().toISOString().slice(0, 10), currency: 'INR',
      lines: [{ lineId: 'L1', productId: 'P-O', orderedMinor: 10, countedMinor: 10, uom: 'ea', unitCost: inr(0), condition: 'good', costNotKnown: true }],
    }), 'opening load');
    await ok(call('POST', '/v1/inventory/opening-stock-cost/oc-964', P3.BUYER, { grnId: GRN, lineId: 'L1', unitCostMinor: 3_000 }), 'typed');
    await ok(call('POST', '/v1/inventory/opening-stock-cost/oc-964/decision', P3.OWNER, { decision: 'approve' }), 'approved');
    await ok(sell(call, 'S-O', 'P-O', 4), 'sale');
    const pv = await preview(h, T, period());
    expect(pv.valuation.purchases.billCostsAtReceipt).toBeUndefined();
    const j = await posted(h, T, period());
    expect(j).toMatchObject({ booksInventoryBeforeMinor: 30_000, purchasesMinor: 0, closingValueMinor: 18_000, costOfSalesMinor: 12_000 });
    expect(await balance(h, T, 'inventory')).toBe(18_000);
    expect(await grniAfterBills(h, T)).toBe(0);
  }, 120_000);
});

describe.each(backings)('OB-964 · OB-965 — the bill matched in the NEXT month (clock moved) — on $name', ({ harness }) => {
  const REAL = new Date();
  const lastMonthDay = (): Date => { const d = new Date(REAL.getTime()); d.setUTCDate(12); d.setUTCMonth(d.getUTCMonth() - 1); d.setUTCHours(6, 0, 0, 0); return d; };
  const thisMonthDay = (): Date => { const d = new Date(REAL.getTime()); d.setUTCDate(9); d.setUTCHours(6, 0, 0, 0); return d; };

  it('3a — no other costed delivery: M is refused until the bill is matched, then M posts at the bill (purchases ₹500, COGS ₹200); N adds nothing; the clearing nets to ZERO (OB-966)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(lastMonthDay());
    const M = period();
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    expect((await deliveryNoOrder(call, 'g-n', 'P-N', 10)).status).toBe(201);
    await ok(billNoOrder(call, 'INV-N', 'P-N', 10, 5_000), 'bill');
    await ok(sell(call, 'S-N', 'P-N', 4), 'sale');
    const early = await adjust(h, T, M);
    expect(early.status).toBe(409);
    expect((early.body as { error: { code: string } }).error.code).toBe('stock_not_valued');

    vi.setSystemTime(thisMonthDay());
    const N = period();
    await matchBill(call, 'g-n', 'INV-N');
    // The match unlocks M: valued with the bill's price for those units (was: refused for ever).
    const pvM = await preview(h, T, M);
    expect(pvM.valuation.unvalued).toEqual([]);
    expect(pvM.figures).toMatchObject({ purchasesMinor: 50_000, closingValueMinor: 30_000, costOfSalesMinor: 20_000 });
    expect(await posted(h, T, M)).toMatchObject({ purchasesMinor: 50_000, closingValueMinor: 30_000, costOfSalesMinor: 20_000 });
    // N: the bill adds nothing more (bill − counted = ₹500 − ₹500).
    const pvN = await preview(h, T, N);
    expect(pvN.figures).toMatchObject({ booksInventoryBeforeMinor: 30_000, purchasesMinor: 0, closingValueMinor: 30_000, costOfSalesMinor: 0 });
    expect(await balance(h, T, 'inventory')).toBe(30_000);
    expect(await balance(h, T, 'cost_of_goods_sold')).toBe(20_000);
    expect(await grniAfterBills(h, T)).toBe(NO_ORDER_BILL_WAITING); // OB-966: nets to ZERO (was the no-order bill's ₹500 waiting)
  }, 120_000);

  it('3b — another costed delivery (₹40) in M, M POSTED before the bill: M ₹800 at the average; N adds only the ₹100 difference; two months: purchases ₹900, COGS ₹180', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(lastMonthDay());
    const M = period();
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    await issuedOrder(call, 'PO-D', [{ productId: 'P-D', qty: 10, unitMinor: 4_000 }]);
    await received(call, 'g-d1', 'PO-D', [{ productId: 'P-D', qty: 10, unitMinor: 4_000 }]);
    await capturedAndMatched(call, 'INV-D1', 'PO-D', [{ productId: 'P-D', qty: 10, unitMinor: 4_000 }]);
    expect((await deliveryNoOrder(call, 'g-d2', 'P-D', 10)).status).toBe(201);
    await ok(billNoOrder(call, 'INV-D2', 'P-D', 10, 5_000), 'bill');
    await ok(sell(call, 'S-D', 'P-D', 4), 'sale');
    const m = await posted(h, T, M);
    expect(m).toMatchObject({ purchasesMinor: 80_000, closingValueMinor: 64_000, costOfSalesMinor: 16_000 });

    vi.setSystemTime(thisMonthDay());
    const N = period();
    await matchBill(call, 'g-d2', 'INV-D2');
    // M is never re-posted: its figures read back as posted.
    expect((await preview(h, T, M)).figures).toEqual(m);
    const n = await posted(h, T, N);
    expect(n).toMatchObject({ booksInventoryBeforeMinor: 64_000, purchasesMinor: 10_000, closingValueMinor: 72_000, costOfSalesMinor: 2_000 });
    expect(m.purchasesMinor + n.purchasesMinor).toBe(90_000);
    expect(m.costOfSalesMinor + n.costOfSalesMinor).toBe(18_000);
    expect(await balance(h, T, 'inventory')).toBe(72_000);
    expect(await balance(h, T, 'cost_of_goods_sold')).toBe(18_000);
    expect(await grniAfterBills(h, T)).toBe(NO_ORDER_BILL_WAITING); // OB-966: nets to ZERO (was the no-order bill's ₹500 waiting)
  }, 120_000);

  it('3b′ — the same, but the bill is matched BEFORE M is posted: M is valued with the bill (purchases ₹900, COGS ₹180); N adds nothing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(lastMonthDay());
    const M = period();
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    await issuedOrder(call, 'PO-E', [{ productId: 'P-E', qty: 10, unitMinor: 4_000 }]);
    await received(call, 'g-e1', 'PO-E', [{ productId: 'P-E', qty: 10, unitMinor: 4_000 }]);
    await capturedAndMatched(call, 'INV-E1', 'PO-E', [{ productId: 'P-E', qty: 10, unitMinor: 4_000 }]);
    expect((await deliveryNoOrder(call, 'g-e2', 'P-E', 10)).status).toBe(201);
    await ok(billNoOrder(call, 'INV-E2', 'P-E', 10, 5_000), 'bill');
    await ok(sell(call, 'S-E', 'P-E', 4), 'sale');

    vi.setSystemTime(thisMonthDay());
    const N = period();
    await matchBill(call, 'g-e2', 'INV-E2');
    const m = await posted(h, T, M);
    expect(m).toMatchObject({ purchasesMinor: 90_000, closingValueMinor: 72_000, costOfSalesMinor: 18_000 });
    expect((await preview(h, T, N)).figures).toMatchObject({ booksInventoryBeforeMinor: 72_000, purchasesMinor: 0, closingValueMinor: 72_000, costOfSalesMinor: 0 });
    expect(await balance(h, T, 'inventory')).toBe(72_000);
    expect(await grniAfterBills(h, T)).toBe(NO_ORDER_BILL_WAITING); // OB-966: nets to ZERO (was the no-order bill's ₹500 waiting)
  }, 120_000);
});
