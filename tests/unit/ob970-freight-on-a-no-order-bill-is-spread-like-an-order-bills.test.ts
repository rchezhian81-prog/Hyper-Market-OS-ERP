import { describe, it, expect } from 'vitest';
import { receivedAtPlacesForBill, type GrnRecord } from '../../services/inventory/src/goods-receipt';
import { apportionLandedCharges } from '../../packages/stock/src/landed-cost';

// OB-970 · D-192 (owner, 11 Dec 2026, in writing: "freight A"): the places and units a no-order bill's charges are spread over —
// what its deliveries brought in (sellable + units a second person released, OB-971 "A"), per product and receiving place —
// and the spread itself is the ORDER bill's rule unchanged (OB-288 P3: by value paid for, then by units per place). Pure.

const grn = (over: Partial<GrnRecord> & Pick<GrnRecord, 'grnId'>): GrnRecord => ({
  number: over.grnId, poId: null, warehouseId: 'wh-1', receivedBy: 'u-recv', receivedAt: '2026-12-01T05:00:00.000Z',
  captured: { receiptId: over.grnId, lines: [], discrepancies: [] } as unknown as GrnRecord['captured'],
  availableMinor: 0, heldMinor: 0, ...over,
} as GrnRecord);
const line = (lineId: string, productId: string, sellableMinor: number, extra: Record<string, unknown> = {}) => ({
  lineId, productId, sellableMinor, quarantinedMinor: 0, rejectedMinor: 0, heldMinor: 0, disposition: 'accepted', uom: 'ea', batchId: null, expiry: null,
  unitCost: { minor: 0, currency: 'INR' }, costNotKnown: true, ...extra,
});
const billCost = (lineId: string, productId: string, invoiceId: string, extra: Record<string, unknown> = {}) => ({
  lineId, productId, invoiceId, unitCost: { minor: 5_000, currency: 'INR' }, quantityMinor: 10, valueMinor: 50_000, matchedBy: 'u-acct', matchedAt: '2026-12-02T06:00:00.000Z', ...extra,
});

describe('OB-970 — where a no-order bill\'s charges are spread (pure)', () => {
  it('per product and place: sellable plus RELEASED units, several deliveries added up; pending quarantine, other bills and ordered deliveries left out', () => {
    const receipts = [
      grn({ grnId: 'g1', captured: { receiptId: 'g1', lines: [line('L1', 'P', 6), line('L2', 'Q', 3), line('L3', 'P', 0, { quarantinedMinor: 2 })], discrepancies: [] } as never,
        billCosts: [billCost('L1', 'P', 'INV-1'), billCost('L2', 'Q', 'INV-OTHER'), billCost('L3', 'P', 'INV-1')] as never }),
      grn({ grnId: 'g2', warehouseId: 'wh-2', captured: { receiptId: 'g2', lines: [line('L1', 'P', 2, { quarantinedMinor: 2 })], discrepancies: [] } as never,
        dispositions: [{ lineId: 'L1', productId: 'P', disposition: 'accept' }] as never, billCosts: [billCost('L1', 'P', 'INV-1')] as never }),
      grn({ grnId: 'g3', captured: { receiptId: 'g3', lines: [line('L1', 'P', 4)], discrepancies: [] } as never, billCosts: [billCost('L1', 'P', 'INV-1')] as never }),
      grn({ grnId: 'g4', poId: 'PO-1', captured: { receiptId: 'g4', lines: [line('L1', 'P', 50)], discrepancies: [] } as never, billCosts: [billCost('L1', 'P', 'INV-1')] as never }),
    ];
    expect(receivedAtPlacesForBill(receipts, 'INV-1')).toEqual([
      { productId: 'P', locationId: 'wh-1', quantityMinor: 10 }, // g1 L1 6 + g3 4 (g1 L3's 2 still in quarantine)
      { productId: 'P', locationId: 'wh-2', quantityMinor: 4 }, // 2 sellable + 2 released
    ]);
    expect(receivedAtPlacesForBill(receipts, 'INV-NONE')).toEqual([]);
  });

  it('a typed opening cost (OB-960) and a line whose cost was already known (OB-530) carry none of it', () => {
    const receipts = [grn({ grnId: 'g', captured: { receiptId: 'g', lines: [line('L1', 'P', 5), line('L2', 'Q', 5)], discrepancies: [] } as never,
      billCosts: [billCost('L1', 'P', 'INV-1', { costWasKnown: true }), billCost('L2', 'Q', 'INV-1', { because: 'typed_and_approved' })] as never })];
    expect(receivedAtPlacesForBill(receipts, 'INV-1')).toEqual([]);
  });

  it('the spread is the order bill\'s rule: ₹100 freight on ₹500 + ₹500 → ₹50 each; a product at two places split by units, to the paisa', () => {
    expect(apportionLandedCharges(10_000, [{ productId: 'A', valueMinor: 50_000 }, { productId: 'B', valueMinor: 50_000 }],
      [{ productId: 'A', locationId: 'wh-1', quantityMinor: 10 }, { productId: 'B', locationId: 'wh-1', quantityMinor: 5 }]).map((s) => [s.productId, s.valueMinor])).toEqual([['A', 5_000], ['B', 5_000]]);
    const split = apportionLandedCharges(1_001, [{ productId: 'P', valueMinor: 70_000 }], [{ productId: 'P', locationId: 'wh-1', quantityMinor: 10 }, { productId: 'P', locationId: 'wh-2', quantityMinor: 4 }]);
    expect(split.reduce((n, s) => n + s.valueMinor, 0)).toBe(1_001);
    expect(split.map((s) => s.locationId)).toEqual(['wh-1', 'wh-2']);
  });
});
