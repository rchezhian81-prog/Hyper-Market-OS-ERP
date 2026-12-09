import { describe, it, expect } from 'vitest';
import { billCostCounting, type BillCostIn, type UncostedReceiptIn } from '../../services/finance/src/bill-cost-counting';

/**
 * OB-964 "C" · OB-965 "A" (owner, 9 Dec 2026, in writing: "1 C, 2 A") — the pure arithmetic of counting a supplier bill
 * matched to a cost-not-known delivery ONCE in the month-end purchases. Example: 10 units, bill ₹500.
 */

const bill = (over: Partial<BillCostIn> = {}): BillCostIn => ({ adjustmentId: 'bill-cost:g:L1', grnId: 'g', lineId: 'L1', quantityMinor: 10, valueMinor: 50_000, billMonth: '2026-12', ...over });
const receipt = (over: Partial<UncostedReceiptIn> = {}): UncostedReceiptIn => ({ movementId: 'g:L1', quantityMinor: 10, month: '2026-12', ...over });
const noneAt = (): number | undefined => undefined;

describe('OB-964 · OB-965 — a matched bill in the month-end purchases', () => {
  it('same month: the receipt is counted at the bill\'s value, and the bill adds NOTHING more (₹500 − ₹500 = 0)', () => {
    const c = billCostCounting([bill()], [receipt()], []);
    expect(c.receiptValueMinor('g:L1', '2026-12')).toBe(50_000);
    expect(c.purchaseMinor(bill(), noneAt)).toBe(0);
    expect(c.averageMonth(bill())).toBe('2026-12');
    expect(c.countedAtReceipt('2026-12')).toEqual(['bill-cost:g:L1']);
  });

  it('next month, receipt month NOT posted: the match unlocks it — the receipt counted there at the bill, the bill\'s month adds nothing', () => {
    const r = receipt({ month: '2026-11' });
    const c = billCostCounting([bill()], [r], []);
    expect(c.receiptValueMinor('g:L1', '2026-11')).toBe(50_000);
    expect(c.averageMonth(bill())).toBe('2026-11'); // joins the average from the receipt's month
    expect(c.purchaseMinor(bill(), noneAt)).toBe(0);
    expect(c.countedAtReceipt('2026-11')).toEqual(['bill-cost:g:L1']);
    expect(c.countedAtReceipt('2026-12')).toEqual([]);
  });

  it('next month, receipt month ALREADY posted at the average (₹40): never re-posted — the bill\'s month adds only ₹500 − ₹400 = ₹100', () => {
    const r = receipt({ month: '2026-11' });
    const c = billCostCounting([bill()], [r], [{ period: '2026-11' }]);
    expect(c.receiptValueMinor('g:L1', '2026-11')).toBeUndefined(); // at the average, as it was posted
    expect(c.averageMonth(bill())).toBe('2026-12');
    expect(c.purchaseMinor(bill(), (r) => (r.month === '2026-11' ? 40_000 : undefined))).toBe(10_000);
    expect(c.countedAtReceipt('2026-11')).toEqual([]);
  });

  it('a posted month that LISTS the bill (it was matched before that month was posted) keeps counting it there', () => {
    const r = receipt({ month: '2026-11' });
    const c = billCostCounting([bill()], [r], [{ period: '2026-11', billCostsCounted: ['bill-cost:g:L1'] }]);
    expect(c.receiptValueMinor('g:L1', '2026-11')).toBe(50_000);
    expect(c.purchaseMinor(bill(), () => 40_000)).toBe(0);
  });

  it('a bill whose receipt cannot be found counts in its own month in full (as before)', () => {
    const c = billCostCounting([bill()], [], []);
    expect(c.purchaseMinor(bill(), noneAt)).toBe(50_000);
    expect(c.averageMonth(bill())).toBe('2026-12');
  });

  it('units released later in another month (held excess) share the bill by quantity; rounding lands in the bill\'s month, never lost', () => {
    const b = bill({ quantityMinor: 3, valueMinor: 10_000 });
    const rs = [receipt({ quantityMinor: 2, month: '2026-11' }), receipt({ movementId: 'g:L1:excess', quantityMinor: 1, month: '2026-12' })];
    const c = billCostCounting([b], rs, []);
    expect(c.receiptValueMinor('g:L1', '2026-11')).toBe(6_667);
    expect(c.receiptValueMinor('g:L1:excess', '2026-12')).toBe(3_333);
    expect(c.purchaseMinor(b, noneAt)).toBe(0);
    // November posted at the average (₹30 a unit) before the match: December adds the bill less what November counted.
    const p = billCostCounting([b], rs, [{ period: '2026-11' }]);
    expect(p.receiptValueMinor('g:L1:excess', '2026-12')).toBe(3_333);
    expect(p.purchaseMinor(b, (r) => (r.month === '2026-11' ? r.quantityMinor * 3_000 : undefined))).toBe(10_000 - 6_000 - 3_333);
    expect(p.averageMonth(b)).toBe('2026-12');
  });

  it('another receipt line is never confused with this one (g:L10 is not g:L1)', () => {
    const c = billCostCounting([bill()], [receipt(), receipt({ movementId: 'g:L10', quantityMinor: 5 })], []);
    expect(c.receiptValueMinor('g:L10', '2026-12')).toBeUndefined();
  });
});
