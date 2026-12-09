import { describe, it, expect } from 'vitest';
import { deliveryCheck } from '../../packages/purchasing/src/three-way-match';
import { receivedOnDeliveriesForBill, type GrnRecord } from '../../services/inventory/src/goods-receipt';
import { standingMatch, DEFAULT_MATCH_POLICY, type SupplierInvoiceRecord, type StoredMatch, type DeliveryForBill } from '../../services/purchase/src/index';

/**
 * OB-966 · D-188 (owner, 9 Dec 2026, in writing: "bills A") — a supplier bill matched to a delivery that came with NO purchase
 * order (OB-509) is checked against that DELIVERY instead of an order: two-way, bill vs received, at the bill's own price (the
 * bill set the delivery's cost). Payable = the bill, never more than was received, by the existing tolerance and rounding
 * rules (the same engine). A bill line for more than was received is held with words. Synthetic data only.
 */

const policy = { ...DEFAULT_MATCH_POLICY };

describe('OB-966 — the two-way check of a bill against its delivery (pure)', () => {
  it('bill and delivery agree: payable the bill (10 × ₹50 = ₹500), nothing held, words name the delivery', () => {
    const r = deliveryCheck({ lines: [{ productId: 'P', receivedQty: 10, invoicedQty: 10, invoicedUnitMinor: 5_000 }], ...policy });
    expect(r).toMatchObject({ blocked: false, payableMinor: 50_000, invoicedMinor: 50_000, withheldMinor: 0 });
    expect(r.lines[0]).toMatchObject({ status: 'matched', payableMinor: 50_000 });
    expect(r.ownerAction).toMatch(/the delivery and the bill agree/);
    expect(r.ownerAction).not.toMatch(/order/i);
  });

  it('the bill claims MORE than was received (12 billed, 10 in): held — payable what was received (₹500), ₹100 held back, in words', () => {
    const r = deliveryCheck({ lines: [{ productId: 'P', receivedQty: 10, invoicedQty: 12, invoicedUnitMinor: 5_000 }], ...policy });
    expect(r).toMatchObject({ blocked: true, payableMinor: 50_000, invoicedMinor: 60_000, withheldMinor: 10_000 });
    expect(r.lines[0]!.status).toBe('blocked');
    expect(r.lines[0]!.detail).toBe('P: billed 12, the delivery brought in 10 (no purchase order). Paying what was received: 50000');
    expect(r.ownerAction).toMatch(/^10000 is held back until the difference is settled/);
  });

  it('a product on the bill that the delivery never brought in is held; one the bill names less of is paid as billed (as on an order)', () => {
    const r = deliveryCheck({ lines: [
      { productId: 'A', receivedQty: 10, invoicedQty: 8, invoicedUnitMinor: 1_000 },
      { productId: 'B', receivedQty: 0, invoicedQty: 3, invoicedUnitMinor: 2_000 },
    ], ...policy });
    expect(r.lines.map((l) => [l.productId, l.status, l.payableMinor])).toEqual([['A', 'within_tolerance', 8_000], ['B', 'blocked', 0]]);
    expect(r.lines[0]!.detail).toBe('A: billed 8, the delivery brought in 10 — inside the allowed difference. Paying 8000');
    expect(r).toMatchObject({ blocked: true, payableMinor: 8_000, withheldMinor: 6_000 });
  });

  it('uses the EXISTING tolerances, never a new one: a difference worth no more than the immaterial ₹1 is within tolerance', () => {
    // 1001 g billed, 1000 g in, ₹80 a kg: the gram is worth 8 paise — inside the ₹1 immaterial figure.
    const r = deliveryCheck({ lines: [{ productId: 'RICE', receivedQty: 1000, invoicedQty: 1001, invoicedUnitMinor: 8_000, minorPerUnit: 1000 }], ...policy });
    expect(r.lines[0]).toMatchObject({ status: 'within_tolerance', payableMinor: 8_000 });
    expect(r.blocked).toBe(false);
    // The owner's quantity tolerance (2%) applies as it does to an order.
    const t = deliveryCheck({ lines: [{ productId: 'P', receivedQty: 100, invoicedQty: 102, invoicedUnitMinor: 5_000 }], ...policy, quantityToleranceBps: 200 });
    expect(t.lines[0]).toMatchObject({ status: 'matched', payableMinor: 500_000 });
  });

  it('a case price (₹250 per 24) is carried exactly, as on an order', () => {
    const r = deliveryCheck({ lines: [{ productId: 'P', receivedQty: 48, invoicedQty: 48, invoicedUnitMinor: 25_000, invoicedPer: 24 }], ...policy });
    expect(r).toMatchObject({ blocked: false, payableMinor: 50_000 });
  });
});

const grn = (over: Partial<GrnRecord> & Pick<GrnRecord, 'grnId'>): GrnRecord => ({
  number: over.grnId, poId: null, warehouseId: 'br-1', receivedBy: 'u-recv', receivedAt: '2026-12-01T05:00:00.000Z',
  captured: { receiptId: over.grnId, lines: [], discrepancies: [] } as unknown as GrnRecord['captured'],
  availableMinor: 0, heldMinor: 0, ...over,
} as GrnRecord);
const line = (lineId: string, productId: string, sellableMinor: number, extra: Record<string, unknown> = {}) => ({
  lineId, productId, sellableMinor, quarantinedMinor: 0, rejectedMinor: 0, heldMinor: 0, disposition: 'accepted', uom: 'ea', batchId: null, expiry: null,
  unitCost: { minor: 0, currency: 'INR' }, costNotKnown: true, ...extra,
});
const billCost = (lineId: string, productId: string, invoiceId: string, matchedAt: string, extra: Record<string, unknown> = {}) => ({
  lineId, productId, invoiceId, unitCost: { minor: 5_000, currency: 'INR' }, quantityMinor: 10, valueMinor: 50_000, matchedBy: 'u-acct', matchedAt, ...extra,
});

describe('OB-966 — what the deliveries matched to a bill brought in (pure)', () => {
  it('sums the lines this bill costed on deliveries with NO order — sellable plus released units; the latest match dates it', () => {
    const receipts = [
      grn({ grnId: 'g1', captured: { receiptId: 'g1', lines: [line('L1', 'P', 6), line('L2', 'Q', 3)], discrepancies: [] } as never,
        billCosts: [billCost('L1', 'P', 'INV-1', '2026-12-02T06:00:00.000Z'), billCost('L2', 'Q', 'INV-OTHER', '2026-12-02T06:00:00.000Z')] as never }),
      grn({ grnId: 'g2', captured: { receiptId: 'g2', lines: [line('L1', 'P', 2, { quarantinedMinor: 2 })], discrepancies: [] } as never,
        dispositions: [{ lineId: 'L1', productId: 'P', disposition: 'accept' }] as never,
        billCosts: [billCost('L1', 'P', 'INV-1', '2026-12-03T06:00:00.000Z', { matchedBy: 'u-buyer' })] as never }),
      // An ordered delivery never counts here: its bill is checked against its order.
      grn({ grnId: 'g3', poId: 'PO-1', captured: { receiptId: 'g3', lines: [line('L1', 'P', 50)], discrepancies: [] } as never,
        billCosts: [billCost('L1', 'P', 'INV-1', '2026-12-04T06:00:00.000Z')] as never }),
    ];
    expect(receivedOnDeliveriesForBill(receipts, 'INV-1')).toEqual({
      grnIds: ['g1', 'g2'], receivedBy: ['u-recv'], receivedByProduct: { P: 10 }, minorPerUnitByProduct: {}, matchedBy: 'u-buyer', matchedAt: '2026-12-03T06:00:00.000Z',
    });
    expect(receivedOnDeliveriesForBill(receipts, 'INV-NONE')).toBeUndefined();
  });

  it('a typed opening cost (OB-960) and a line whose cost was already known (OB-530) are not a delivery the bill is checked against', () => {
    const receipts = [grn({ grnId: 'g', captured: { receiptId: 'g', lines: [line('L1', 'P', 5), line('L2', 'Q', 5)], discrepancies: [] } as never,
      billCosts: [billCost('L1', 'P', 'INV-1', '2026-12-02T06:00:00.000Z', { costWasKnown: true }), billCost('L2', 'Q', 'INV-1', '2026-12-02T06:00:00.000Z', { because: 'typed_and_approved' })] as never })];
    expect(receivedOnDeliveriesForBill(receipts, 'INV-1')).toBeUndefined();
  });
});

const invoice = (over: Partial<SupplierInvoiceRecord> = {}): SupplierInvoiceRecord => ({
  invoiceId: 'INV-1', supplierId: 'sup-1', poId: null, declaredTotalMinor: 50_000, totalMinor: 50_000, currency: 'INR',
  lines: [{ productId: 'P', quantity: 10, unitPriceMinor: 5_000, lineTotalMinor: 50_000 }] as SupplierInvoiceRecord['lines'],
  capturedBy: 'u-buyer', capturedAt: '2026-12-01T06:00:00.000Z', approvedBy: null, approvedAt: null, source: 'buyer-screen', governanceFlags: ['no_approval', 'no_purchase_order'],
  ...over,
});
const delivery: DeliveryForBill = { grnIds: ['g1'], receivedBy: ['u-recv'], receivedByProduct: { P: 10 }, minorPerUnitByProduct: {}, matchedBy: 'u-acct', matchedAt: '2026-12-02T06:00:00.000Z' };
const oldBlocked = { invoiceId: 'INV-1', poId: null, blocked: true, payableMinor: 0, invoicedMinor: 50_000, withheldMinor: 50_000, lines: [], detail: '', ownerAction: '',
  matchedBy: 'u-acct', matchedAt: '2026-12-05T06:00:00.000Z', flags: ['no_purchase_order'],
  sources: { invoice: null, order: null, received: 'none' } } as unknown as StoredMatch;

describe('OB-966 — the check that stands for a bill', () => {
  it('a no-order bill matched to its delivery is checked against it — dated when it was matched, by whom — even with no stored check (matched before this change)', () => {
    const m = standingMatch(invoice(), undefined, delivery, policy)!;
    expect(m).toMatchObject({ invoiceId: 'INV-1', poId: null, blocked: false, payableMinor: 50_000, withheldMinor: 0, matchedBy: 'u-acct', matchedAt: '2026-12-02T06:00:00.000Z' });
    expect(m.sources).toMatchObject({ received: 'the_delivery_matched_to_the_bill', order: null, deliveries: ['g1'] });
    expect(m.flags).toContain('checked_against_the_delivery');
  });

  it('an OLD check that found no order (payable ₹0) no longer stands once the bill is matched to its delivery — whenever it was run', () => {
    expect(standingMatch(invoice(), oldBlocked, delivery, policy)).toMatchObject({ blocked: false, payableMinor: 50_000 });
  });

  it('a recorded delivery check stands while it is the newest; a later delivery match is read afresh', () => {
    const recorded = { ...standingMatch(invoice(), undefined, delivery, policy)!, matchedAt: '2026-12-06T06:00:00.000Z', matchedBy: 'u-press' };
    expect(standingMatch(invoice(), recorded, delivery, policy)).toBe(recorded);
    const later = { ...delivery, receivedByProduct: { P: 10 }, matchedAt: '2026-12-07T06:00:00.000Z' };
    expect(standingMatch(invoice(), recorded, later, policy)!.matchedAt).toBe('2026-12-07T06:00:00.000Z');
  });

  it('carries the bill\'s GST and round off exactly as an ordinary bill\'s check does (no new tax rule)', () => {
    const taxed = invoice({
      lines: [{ productId: 'P', quantity: 10, unitPriceMinor: 5_000, lineTotalMinor: 50_000, cgstMinor: 1_250, sgstMinor: 1_250 }] as SupplierInvoiceRecord['lines'],
      totalMinor: 52_460, declaredTotalMinor: 52_460, roundOffMinor: -40,
    });
    const m = standingMatch(taxed, undefined, delivery, policy)!;
    expect(m.tax).toMatchObject({ taxablePayableMinor: 50_000, cgstMinor: 1_250, sgstMinor: 1_250, igstMinor: 0 });
    expect(m).toMatchObject({ payableMinor: 52_460, roundOffMinor: -40, withheldMinor: 0 });
  });

  it('a bill WITH an order, or a no-order bill not matched to any delivery, keeps exactly what it had', () => {
    expect(standingMatch(invoice({ poId: 'PO-1' }), oldBlocked, delivery, policy)).toBe(oldBlocked);
    expect(standingMatch(invoice(), oldBlocked, undefined, policy)).toBe(oldBlocked);
    expect(standingMatch(invoice(), undefined, undefined, policy)).toBeUndefined();
  });
});
