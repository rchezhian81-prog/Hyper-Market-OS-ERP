import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { useRestartableBackings } from '../support/p3-backings';
import { P3, p3Shop, caller, issuedOrder, received, capturedAndMatched, type Call } from '../support/p3-purchase';
import { DEFAULT_RETAIL_POSTING_MAP } from '../../packages/finance/src/day-book';
import { STOCK_COST_ADJUSTMENTS_STREAM } from '../../services/api/src/adapters';
import type { ApiHarness } from '../support/api-harness';

/**
 * OB-970 · D-192 (owner, 11 Dec 2026, in writing: "freight A") — through the real head-office routes, on the in-memory event
 * store AND real PostgreSQL: the freight / other charges on a supplier bill matched to a delivery that came with NO purchase
 * order are spread into the goods' cost EXACTLY as an order bill's charges are (OB-288 P3: across the products by the value
 * paid for, then across the places by the units received there; value-only cost postings, `landed:`; only the difference is
 * ever posted). So the average cost and the closing stock include them, the month end counts them once as purchases (as an
 * order bill's landed charges, OB-964), and the goods-received clearing nets to ZERO once the bill is in the books.
 * OB-971 (owner, "quarantine A"): quarantined units are paid only once a second person releases them — until then the bill
 * says "Do not pay this yet", its charges are held back with it, and nothing is spread (as on a held order bill).
 * Example: 10 units came with no order, the bill is ₹500 goods + ₹50 freight → ₹55 each. Synthetic data only.
 */

const backings = useRestartableBackings();
interface Line { accountCode: string; debitMinor: number; creditMinor: number }
interface Figures { purchasesMinor: number; closingValueMinor: number; costOfSalesMinor: number }
interface Adjustment { adjustmentId: string; invoiceId: string; productId: string; locationId: string; quantityMinor: number; valueMinor: number; costKnown?: true }

const today = (): string => new Date().toISOString().slice(0, 10);
const period = (): string => today().slice(0, 7);
const ok = async (p: Promise<{ status: number; body: unknown }>, what: string) => { const r = await p; expect(r.status, `${what}: ${JSON.stringify(r.body)}`).toBeLessThan(300); return r; };

async function shop(h: ApiHarness, T: string): Promise<Call> {
  await p3Shop(h, T);
  await ok(h.request({ method: 'PUT', path: '/v1/finance/posting-map', userId: P3.OWNER, tenantId: T, idempotencyKey: randomUUID(), body: DEFAULT_RETAIL_POSTING_MAP }), 'map');
  return caller(h, T);
}
type DeliveryLine = { lineId: string; productId: string; qty: number; condition?: 'good' | 'damaged' };
const deliveryNoOrder = (call: Call, grnId: string, lines: readonly DeliveryLine[]) => ok(call('POST', `/v1/inventory/goods-receipt/${grnId}`, P3.RECEIVER, {
  warehouseId: P3.BACK, receivedOnDate: today(), currency: 'INR',
  lines: lines.map((l) => ({ lineId: l.lineId, productId: l.productId, orderedMinor: l.qty, countedMinor: l.qty, uom: 'each', unitCost: { minor: 9_999, currency: 'INR' }, condition: l.condition ?? 'good' })),
}), `delivery ${grnId}`);
const billNoOrder = (call: Call, invoiceId: string, lines: readonly { productId: string; qty: number; unitMinor: number }[], freightMinor: number) => {
  const goods = lines.reduce((n, l) => n + l.qty * l.unitMinor, 0);
  return ok(call('POST', `/v1/purchase/invoices/${invoiceId}/capture`, P3.BUYER, {
    supplierId: 'sup-1', poId: null, declaredTotalMinor: goods + freightMinor,
    lines: lines.map((l) => ({ productId: l.productId, quantity: l.qty, unitPriceMinor: l.unitMinor, lineTotalMinor: l.qty * l.unitMinor })),
    ...(freightMinor === 0 ? {} : { charges: { freightMinor } }),
  }), `bill ${invoiceId}`);
};
const matchToDelivery = (call: Call, grnId: string, invoiceId: string) => ok(call('POST', `/v1/inventory/goods-receipt/${grnId}/bill-match`, P3.MATCHER, { invoiceId }), `bill-match ${grnId}`);
const sell = (call: Call, saleId: string, productId: string, qty: number) => ok(call('POST', '/v1/sales', P3.OWNER, {
  saleId, receiptNumber: `R-${saleId}`, laneId: 'lane-1', cashierId: P3.OWNER, locationId: P3.STORE, tradingDay: today(),
  committedAt: new Date().toISOString(), totalMinor: qty * 10_500, currency: 'INR', packVersion: 1,
  lines: [{ productId, quantityMinor: qty, uom: 'each', unitPriceMinor: 10_500, lineTotalMinor: qty * 10_500, taxRateBps: 500 }],
  tenders: [{ kind: 'cash', amountMinor: qty * 10_500 }],
}), `sale ${saleId}`);
const postPayables = async (h: ApiHarness, T: string) =>
  ((await ok(h.request({ method: 'POST', path: '/v1/finance/payables/post', userId: P3.MATCHER, tenantId: T, idempotencyKey: randomUUID(), body: {} }), 'payables post')).body as { journals: { sourceId: string; lines: Line[] }[] }).journals;
const monthEnd = async (h: ApiHarness, T: string): Promise<Figures> => {
  const r = await h.request({ method: 'POST', path: `/v1/finance/periods/${period()}/stock-adjustment`, userId: P3.OWNER, tenantId: T, idempotencyKey: randomUUID(), body: {} });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return (r.body as { posted: { stockPeriod: Figures } }).posted.stockPeriod;
};
const balance = async (h: ApiHarness, T: string, account: string): Promise<number> => (await h.store.readStream(T, 'finance', { type: 'JournalPosted' }))
  .flatMap((e) => (e.event.payload as { lines: Line[] }).lines).filter((l) => l.accountCode === account).reduce((n, l) => n + l.debitMinor - l.creditMinor, 0);
/** The landed charges (not the bill's cost of the goods — OB-509 `costKnown`) posted for a bill. */
const landedFor = async (h: ApiHarness, T: string, invoiceId: string): Promise<Adjustment[]> => (await h.store.readStream(T, STOCK_COST_ADJUSTMENTS_STREAM, { type: 'StockCostAdjusted' }))
  .map((e) => e.event.payload as unknown as Adjustment).filter((a) => a.invoiceId === invoiceId && a.costKnown !== true);
const unitCost = async (h: ApiHarness, T: string, productId: string): Promise<number | 'not_known' | undefined> =>
  ((await ok(h.request({ method: 'GET', path: '/v1/inventory/valuation', userId: P3.OWNER, tenantId: T, query: { productId } }), 'valuation')).body as { rows: { productId: string; locationId: string; unitCostMinor: number | 'not_known' }[] })
    .rows.find((r) => r.productId === productId && r.locationId === P3.BACK)?.unitCostMinor;
const sum = (xs: readonly Adjustment[]) => xs.reduce((n, a) => n + a.valueMinor, 0);

describe.each(backings)('OB-970 · D-192 — freight on a bill with no purchase order goes into the goods\' cost — on $name', ({ harness }) => {
  it('10 units, bill ₹500 + ₹50 freight: ₹55 each; 4 sold → purchases ₹550, closing ₹330, COGS ₹220; bill journal ₹550; clearing ZERO; a replay posts nothing more', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    await deliveryNoOrder(call, 'g-1', [{ lineId: 'L1', productId: 'P-1', qty: 10 }]);
    await billNoOrder(call, 'INV-1', [{ productId: 'P-1', qty: 10, unitMinor: 5_000 }], 5_000);
    await matchToDelivery(call, 'g-1', 'INV-1');

    // The freight is spread at the match: one value-only posting of ₹50 over the 10 received units at the back store.
    expect((await landedFor(h, T, 'INV-1')).map((a) => [a.productId, a.locationId, a.quantityMinor, a.valueMinor])).toEqual([['P-1', P3.BACK, 10, 5_000]]);
    expect((await landedFor(h, T, 'INV-1'))[0]!.adjustmentId).toMatch(/^landed:INV-1:/);
    expect(await unitCost(h, T, 'P-1')).toBe(5_500);

    await sell(call, 'S-1', 'P-1', 4);
    const journals = await postPayables(h, T);
    expect(journals.map((j) => j.sourceId)).toEqual(['INV-1']);
    expect(journals[0]!.lines.filter((l) => l.debitMinor + l.creditMinor > 0)).toEqual([
      { accountCode: 'purchases_grni', debitMinor: 55_000, creditMinor: 0 },
      { accountCode: 'supplier_payable', debitMinor: 0, creditMinor: 55_000 },
    ]);
    // Replay: pressing the check again, matching the delivery again and a second posting run add nothing.
    await ok(call('POST', '/v1/purchase/invoices/INV-1/match', P3.MATCHER, {}), 'pressed check');
    await matchToDelivery(call, 'g-1', 'INV-1');
    expect(await postPayables(h, T)).toEqual([]);
    expect(sum(await landedFor(h, T, 'INV-1'))).toBe(5_000);
    expect(await landedFor(h, T, 'INV-1')).toHaveLength(1);

    // The month end counts the freight ONCE, as an order bill's landed charge.
    expect(await monthEnd(h, T)).toMatchObject({ purchasesMinor: 55_000, closingValueMinor: 33_000, costOfSalesMinor: 22_000 });
    expect(await balance(h, T, 'inventory')).toBe(33_000);
    expect(await balance(h, T, 'cost_of_goods_sold')).toBe(22_000);
    expect(await balance(h, T, 'purchases_grni')).toBe(0);
    expect(await balance(h, T, 'supplier_payable')).toBe(-55_000);
  }, 180_000);

  it('one bill over TWO no-order deliveries: the freight is spread by the value paid for, across both (₹100 → ₹50 + ₹50); nothing while only one is matched (the bill is held)', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    await deliveryNoOrder(call, 'g-a', [{ lineId: 'L1', productId: 'P-A', qty: 10 }]);
    await deliveryNoOrder(call, 'g-b', [{ lineId: 'L1', productId: 'P-B', qty: 5 }]);
    await billNoOrder(call, 'INV-2', [{ productId: 'P-A', qty: 10, unitMinor: 5_000 }, { productId: 'P-B', qty: 5, unitMinor: 10_000 }], 10_000);
    await matchToDelivery(call, 'g-a', 'INV-2');
    // Only g-a is matched: the bill names 5 of P-B that no matched delivery brought in → held, charges withheld, nothing spread.
    expect(await landedFor(h, T, 'INV-2')).toEqual([]);
    await matchToDelivery(call, 'g-b', 'INV-2');
    expect((await landedFor(h, T, 'INV-2')).map((a) => [a.productId, a.quantityMinor, a.valueMinor]).sort()).toEqual([['P-A', 10, 5_000], ['P-B', 5, 5_000]]);
    expect(await unitCost(h, T, 'P-A')).toBe(5_500);
    expect(await unitCost(h, T, 'P-B')).toBe(11_000);
    expect((await postPayables(h, T)).map((j) => j.lines.find((l) => l.accountCode === 'supplier_payable')?.creditMinor)).toEqual([110_000]);
    expect(await monthEnd(h, T)).toMatchObject({ purchasesMinor: 110_000, closingValueMinor: 110_000, costOfSalesMinor: 0 });
    expect(await balance(h, T, 'purchases_grni')).toBe(0);
  }, 180_000);

  it('OB-971 — 2 of 12 units quarantined: the bill is held ("Do not pay this yet") and nothing is spread; once a second person releases them, the next posting run spreads ₹60 over 12 (₹55 each), once', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    await deliveryNoOrder(call, 'g-q', [{ lineId: 'L1', productId: 'P-Q', qty: 10 }, { lineId: 'L2', productId: 'P-Q', qty: 2, condition: 'damaged' }]);
    await billNoOrder(call, 'INV-Q', [{ productId: 'P-Q', qty: 12, unitMinor: 5_000 }], 6_000);
    await matchToDelivery(call, 'g-q', 'INV-Q');
    const held = ((await ok(call('GET', '/v1/purchase/invoices/INV-Q', P3.MATCHER), 'read')).body as { match: { blocked: boolean; payableMinor: number; withheldMinor: number } }).match;
    expect(held).toMatchObject({ blocked: true, payableMinor: 50_000, withheldMinor: 10_000 + 6_000 });
    expect(await landedFor(h, T, 'INV-Q')).toEqual([]);
    expect(await unitCost(h, T, 'P-Q')).toBe(5_000);

    await ok(call('POST', '/v1/inventory/goods-receipt/g-q/lines/L2/disposition', P3.OWNER, { disposition: 'accept', reason: 'only the outer box was dented' }), 'release');
    const journals = await postPayables(h, T);
    expect(journals.map((j) => j.lines.find((l) => l.accountCode === 'supplier_payable')?.creditMinor)).toEqual([66_000]);
    expect((await landedFor(h, T, 'INV-Q')).map((a) => [a.productId, a.locationId, a.quantityMinor, a.valueMinor])).toEqual([['P-Q', P3.BACK, 12, 6_000]]);
    expect(await unitCost(h, T, 'P-Q')).toBe(5_500);
    expect(await postPayables(h, T)).toEqual([]);
    expect(await landedFor(h, T, 'INV-Q')).toHaveLength(1);
    expect(await monthEnd(h, T)).toMatchObject({ purchasesMinor: 66_000, closingValueMinor: 66_000, costOfSalesMinor: 0 });
    expect(await balance(h, T, 'purchases_grni')).toBe(0);
  }, 180_000);

  it('CONTROL — an ORDER bill\'s freight is spread exactly as before (₹50 on 10 units at the match; month end ₹550 / ₹330 / ₹220)', async () => {
    const h = harness(); const T = randomUUID(); const call = await shop(h, T);
    await issuedOrder(call, 'PO-K', [{ productId: 'P-K', qty: 10, unitMinor: 5_000 }]);
    await received(call, 'g-k', 'PO-K', [{ productId: 'P-K', qty: 10, unitMinor: 5_000 }]);
    const m = await capturedAndMatched(call, 'INV-K', 'PO-K', [{ productId: 'P-K', qty: 10, unitMinor: 5_000 }], { freightMinor: 5_000 });
    expect((m.body as { landedCost: { posted: { productId: string; valueMinor: number }[] } }).landedCost.posted.map((p) => [p.productId, p.valueMinor])).toEqual([['P-K', 5_000]]);
    expect((await landedFor(h, T, 'INV-K')).map((a) => [a.adjustmentId.split(':')[0], a.quantityMinor, a.valueMinor])).toEqual([['landed', 10, 5_000]]);
    await sell(call, 'S-K', 'P-K', 4);
    expect(await postPayables(h, T)).toHaveLength(1);
    expect(await postPayables(h, T)).toEqual([]);
    expect(await landedFor(h, T, 'INV-K')).toHaveLength(1);
    expect(await monthEnd(h, T)).toMatchObject({ purchasesMinor: 55_000, closingValueMinor: 33_000, costOfSalesMinor: 22_000 });
    expect(await balance(h, T, 'purchases_grni')).toBe(0);
  }, 180_000);
});
