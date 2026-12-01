import { describe, it, expect } from 'vitest';
import { waitingOrders } from '../../apps/web-erp/src/open-to-buy-session';

/**
 * **D-160 (found 1 Dec 2026): an order raised in the first hours of a month vanished from the Buying page's "waiting for a
 * second person" list.**
 *
 * The page reads the shop's month (Asia/Kolkata). The list kept an order when the UTC date of its moment (`at`) fell in
 * that month — so an order proposed at 00:30 on 1 December in the shop (19:00 UTC, 30 November) was filed under November
 * and missing from December's list for the first 5½ hours of every month. Head office already files the same order under
 * the shop's month (services/purchase/src/open-to-buy.ts `shopMonthIn`); the page now does the same, and when head office
 * has checked the order against the budget, its own month (`budgetCheck.period`) is the one that counts.
 */
const order = (poId: string, at: string, extra: Record<string, unknown> = {}) => ({
  poId, status: 'proposed', at, supplierId: 'sup-1', requisitionedBy: 'u-mgr', totalMinor: 228_000, deliverTo: 'br-1', ...extra,
});

describe('D-160: the waiting list files an order under the shop\'s month', () => {
  it('an order proposed at 00:30 on 1 Dec in the shop waits in December, not November', () => {
    const raw = { orders: [order('po-early', '2026-11-30T19:00:00.000Z')] };
    expect(waitingOrders(raw, '2026-12').map((o) => o.poId)).toEqual(['po-early']);
    expect(waitingOrders(raw, '2026-11')).toEqual([]);
  });

  it('an order proposed at 23:30 on 30 Nov in the shop waits in November', () => {
    const raw = { orders: [order('po-late', '2026-11-30T18:00:00.000Z')] };
    expect(waitingOrders(raw, '2026-11').map((o) => o.poId)).toEqual(['po-late']);
    expect(waitingOrders(raw, '2026-12')).toEqual([]);
  });

  it('head office\'s own month for the order (its budget check) is the one that counts', () => {
    const raw = { orders: [order('po-checked', '2026-11-30T19:00:00.000Z', { budgetCheck: { period: '2026-12', overBudget: false, categories: [] } })] };
    expect(waitingOrders(raw, '2026-12').map((o) => o.poId)).toEqual(['po-checked']);
  });

  it('an order whose moment cannot be read is not shown in any month (never guessed)', () => {
    expect(waitingOrders({ orders: [order('po-bad', 'yesterday')] }, '2026-12')).toEqual([]);
  });
});
