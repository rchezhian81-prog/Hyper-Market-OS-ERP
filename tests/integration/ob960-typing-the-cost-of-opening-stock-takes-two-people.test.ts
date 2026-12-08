import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { ApiHarness } from '../support/api-harness';
import { r3OpsBackings, tenantClient, type Res } from '../support/r3-ops-backings';
import { deliveryPlaces } from '../support/approved-supplier';

/**
 * OB-960 (owner, 8 Dec 2026, in writing: "1 B") · D-184 — through the real API, on the in-memory event store AND real
 * PostgreSQL, with a cold restart: opening stock loaded with its cost NOT KNOWN (OB-958, `no_cost_in_old_system`) → listed
 * on "Opening stock cost" → one person types the cost (a proposal: nothing valued) → the same person cannot approve it, a
 * Receiver/QC and a cashier are refused → a DIFFERENT person approves → the units are valued at that cost (the stock value
 * and the average buying cost include them, "no cost yet" is gone), the line leaves the list and is shown as done; the loaded
 * receipt line itself is untouched (hard rule #2). A refused cost values nothing and can be typed again. Made-up names.
 */

const backings = r3OpsBackings();
const OWNER = 'u-owner';
const MANAGER = 'u-manager';
const CASHIER = 'u-cashier';
const RECEIVER = 'u-receiver';

type Row = { grnId: string; lineId: string; productId: string; name?: string; quantityMinor: number; uom: string; state: string; waiting?: { proposalId: string; proposedBy: string; valueMinor: number }; refused?: { by: string; reason: string } };
type Done = { lineId: string; productId: string; valueMinor: number; proposedBy: string; approvedBy: string; unitCost: { minor: number } };
type Valuation = { rows: { productId: string; value: { minor: number }; unitCostMinor: number | string; unvaluedMinor: number }[]; totalValueMinor: number; notValued?: { items: number; words: string } };

describe.each(backings)('OB-960: the cost of opening stock with no cost is typed by one person and approved by another — on $name', ({ harness, restart }) => {
  it('listed → typed (nothing valued) → refused to the typer, a receiver and a cashier → approved by another → valued, gone from the list; a refusal values nothing', async () => {
    let h: ApiHarness = harness();
    const T = randomUUID();
    await h.seedOwner(T, OWNER);
    await h.provisionRole(T, MANAGER, 'store_manager');
    await h.provisionRole(T, CASHIER, 'cashier');
    await h.provisionRole(T, RECEIVER, 'receiver_qc');
    await deliveryPlaces(h, T, 'S1', 'S1-BACK');
    const { req, ok } = tenantClient(() => h, T);
    const code = (r: Res): string | undefined => (r.body as { error?: { code?: string } }).error?.code;
    const publish = async (productId: string, name: string, baseUom: string) => ok(req('POST', `/v1/catalogue/products/${productId}/publish`, {
      product: { sku: productId, name, baseUom, primaryCategoryId: 'grocery', taxClass: '1006', lifecycle: 'active', handling: 'ambient' },
      categories: [{ categoryId: 'grocery', name: 'Grocery', parentId: null }],
    }, OWNER), `publish ${productId}`);
    await publish('p-rice', 'TEST RICE 5KG', 'ea');
    await publish('p-soap', 'TEST SOAP 100G', 'ea');
    await publish('p-dal', 'TEST DAL LOOSE', 'kg');

    // The opening load as OB-958 books it: rice at the old system's cost; soap and loose dal with their cost NOT KNOWN.
    const GRN = 'opening-load-960';
    const loaded = await ok(req('POST', `/v1/inventory/goods-receipt/${GRN}`, {
      warehouseId: 'S1-BACK', receivedOnDate: '2026-12-08', currency: 'INR',
      lines: [
        { lineId: 'L1', productId: 'p-rice', orderedMinor: 23, countedMinor: 23, uom: 'ea', unitCost: { minor: 8_790, currency: 'INR' }, condition: 'good' },
        { lineId: 'L2', productId: 'p-soap', orderedMinor: 5, countedMinor: 5, uom: 'ea', unitCost: { minor: 0, currency: 'INR' }, condition: 'good', costNotKnown: true },
        { lineId: 'L3', productId: 'p-dal', orderedMinor: 2_500, countedMinor: 2_500, uom: 'kg', unitCost: { minor: 0, currency: 'INR' }, condition: 'good', costNotKnown: true },
      ],
    }, OWNER), 'opening load');
    const grnAsLoaded = (loaded.body as { grn: { captured: unknown; costNotKnown: unknown } }).grn;

    const list = async (who = MANAGER) => (await ok(req('GET', '/v1/inventory/opening-stock-cost', undefined, who), 'list')).body as { rows: Row[]; done: Done[] };
    const valuation = async () => (await ok(req('GET', '/v1/inventory/valuation', undefined, OWNER), 'valuation')).body as Valuation;
    let l = await list();
    expect(l.rows.map((r) => [r.lineId, r.productId, r.name, r.quantityMinor, r.uom, r.state])).toEqual([
      ['L2', 'p-soap', 'TEST SOAP 100G', 5, 'ea', 'not_typed'], ['L3', 'p-dal', 'TEST DAL LOOSE', 2_500, 'kg', 'not_typed'],
    ]);
    expect((await valuation()).notValued?.items).toBe(2);

    // ── typing PROPOSES: 0 refused in words; the cashier (no stock-movement word) and the Receiver/QC (OB-623) refused ──
    const propose = (who: string, id: string, lineId: string, unitCostMinor: number) => req('POST', `/v1/inventory/opening-stock-cost/${id}`, { grnId: GRN, lineId, unitCostMinor }, who);
    const decide = (who: string, id: string, decision: string, reason?: string) => req('POST', `/v1/inventory/opening-stock-cost/${id}/decision`, { decision, ...(reason === undefined ? {} : { reason }) }, who);
    const zero = await propose(MANAGER, 'oc-0', 'L2', 0);
    expect([zero.status, code(zero)]).toEqual([422, 'cost_must_be_above_zero']);
    expect((await propose(CASHIER, 'oc-c', 'L2', 3_000)).status).toBe(403);
    expect(code(await propose(RECEIVER, 'oc-r', 'L2', 3_000))).toBe('not_your_kind_of_stock_movement');
    await ok(propose(MANAGER, 'oc-1', 'L2', 3_000), 'manager types ₹30.00 for the soap');
    l = await list(OWNER);
    expect(l.rows.find((r) => r.lineId === 'L2')).toMatchObject({ state: 'waiting', waiting: { proposalId: 'oc-1', proposedBy: MANAGER, valueMinor: 15_000 } });
    let v = await valuation();
    expect(v.rows.find((r) => r.productId === 'p-soap')).toMatchObject({ value: { minor: 0 }, unvaluedMinor: 5 }); // nothing valued yet

    // ── the person who typed it cannot approve it; a cashier and a Receiver/QC cannot either ────────────────────────────
    const self = await decide(MANAGER, 'oc-1', 'approve');
    expect([self.status, code(self)]).toEqual([403, 'self_approval']);
    expect((await decide(CASHIER, 'oc-1', 'approve')).status).toBe(403);
    expect(code(await decide(RECEIVER, 'oc-1', 'approve'))).toBe('not_your_kind_of_stock_movement');

    // ── a DIFFERENT person approves: valued, gone from the list, shown as done ──────────────────────────────────────────
    await ok(decide(OWNER, 'oc-1', 'approve'), 'owner approves');
    h = restart(h); // a cold restart: everything below is read back from the durable store
    v = await valuation();
    expect(v.rows.find((r) => r.productId === 'p-soap')).toMatchObject({ value: { minor: 15_000 }, unitCostMinor: 3_000, unvaluedMinor: 0 });
    expect(v.totalValueMinor).toBe(23 * 8_790 + 15_000);
    expect(v.notValued?.items).toBe(1); // only the dal is still without a cost
    l = await list();
    expect(l.rows.map((r) => r.lineId)).toEqual(['L3']);
    expect(l.done).toEqual([expect.objectContaining({ lineId: 'L2', productId: 'p-soap', valueMinor: 15_000, proposedBy: MANAGER, approvedBy: OWNER, unitCost: expect.objectContaining({ minor: 3_000 }) })]);
    // Append-only: the loaded receipt line is untouched — its placeholder and "cost not known" stay; the cost is beside it.
    const grn = ((await ok(req('GET', `/v1/inventory/goods-receipt/${GRN}`, undefined, OWNER), 'receipt')).body as { grn: { captured: unknown; costNotKnown: unknown; billCosts: { lineId: string; because?: string; typedBy?: string; matchedBy: string }[] } }).grn;
    expect(grn.captured).toEqual(grnAsLoaded.captured);
    expect(grn.costNotKnown).toEqual(grnAsLoaded.costNotKnown);
    expect(grn.billCosts).toEqual([expect.objectContaining({ lineId: 'L2', because: 'typed_and_approved', typedBy: MANAGER, matchedBy: OWNER })]);
    // Decided once; the soap cannot be typed again.
    expect(code(await decide(OWNER, 'oc-1', 'refuse', 'changed my mind'))).toBe('already_decided');
    expect(code(await propose(MANAGER, 'oc-2', 'L2', 100))).toBe('not_waiting_for_a_typed_cost');

    // ── a refusal: needs a reason, values nothing, and the dal can be typed again ───────────────────────────────────────
    await ok(propose(OWNER, 'oc-3', 'L3', 9_000), 'owner types ₹90.00 a kg for the dal');
    expect(code(await decide(MANAGER, 'oc-3', 'refuse'))).toBe('reason_required');
    await ok(decide(MANAGER, 'oc-3', 'refuse', 'The last bill says ₹86.00 a kg'), 'manager refuses');
    l = await list();
    expect(l.rows).toEqual([expect.objectContaining({ lineId: 'L3', state: 'refused', refused: expect.objectContaining({ by: MANAGER, reason: 'The last bill says ₹86.00 a kg' }) })]);
    expect((await valuation()).rows.find((r) => r.productId === 'p-dal')).toMatchObject({ value: { minor: 0 }, unvaluedMinor: 2_500 });
    await ok(propose(OWNER, 'oc-4', 'L3', 8_600), 'typed again');
    await ok(decide(MANAGER, 'oc-4', 'approve'), 'manager approves the second one');
    v = await valuation();
    expect(v.rows.find((r) => r.productId === 'p-dal')).toMatchObject({ value: { minor: 21_500 }, unvaluedMinor: 0 }); // 2.5 kg × ₹86.00
    expect(v.notValued).toBeUndefined();
    expect((await list()).rows).toEqual([]);

    // ── the month's books: a typed opening cost is NOT a purchase (opening loads never are; nothing is put on the
    // goods-received clearing a supplier bill would clear) — the opening stock's value is said beside the purchases, and
    // (OB-963) it reaches the books by its own journal (tests/integration/ob963-a-typed-opening-cost-posts-its-own-journal.test.ts) ─
    const at = ((await list()).done[0] as unknown as { at: string }).at;
    const period = new Date(Date.parse(at) + 330 * 60_000).toISOString().slice(0, 7); // the shop's (IST) month
    const month = (await ok(req('GET', `/v1/finance/periods/${period}/stock-valuation`, undefined, OWNER), 'month stock valuation')).body as { valuation: { purchases: { receivedMinor: number; purchasesMinor: number }; openingCostsTyped?: { valueMinor: number; lines: number; words: string } } };
    expect(month.valuation.purchases).toMatchObject({ receivedMinor: 0, purchasesMinor: 0 });
    expect(month.valuation.openingCostsTyped).toEqual({ valueMinor: 36_500, lines: 2, words: '2 opening stock line(s) had their cost typed and approved this month (₹365.00) — in the closing stock value, not a purchase; each is in the books by its own opening stock journal (Dr inventory, Cr opening balance adjustment — OB-963), so it is not in cost of goods sold.' });
  }, 120_000);
});
