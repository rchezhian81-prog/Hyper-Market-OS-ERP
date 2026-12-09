// OB-964 "C" · OB-965 "A" (owner, 9 Dec 2026, in writing: "1 C, 2 A") · D-187 — a supplier bill matched to a delivery whose
// cost was not known (OB-509) is counted ONCE in the month-end purchases. Pure: the adapter hands it the facts.
//
// The one rule:
//   • A bill-match cost posting ("bill-cost:<grn>:<line>", value only) covers the receipt movements of that receipt line that
//     came in with no cost — the line's sellable units and any held units released before the match.
//   • Each such receipt is counted in ITS OWN month. If that month is not posted yet — or its posted journal lists the bill
//     (it was matched before the month was posted) — the receipt is counted at its share of the bill's value, and the bill
//     joins the average from that month (OB-965 "A": the match unlocks the receipt's month). Otherwise (the month was
//     already posted, which it can only have been at the average) it stays counted as it was posted: a posted month is
//     never re-opened or re-posted (hard rule #2).
//   • In the bill's own month the posting adds to purchases only what its receipts were NOT already counted at
//     (OB-964 "C": bill − counted). Same month, or an unlocked month: bill − bill = 0. Rounding of the shares lands here,
//     so the bill's value is counted exactly once, never lost.
// Landed charges on costed receipts (OB-288 P3) and typed opening costs (OB-960/963) are not bill-match costs of this kind
// and are not handled here.

/** One bill-match cost posting (OB-509): the value its bill put on a cost-not-known receipt line's units. */
export interface BillCostIn {
  readonly adjustmentId: string;
  readonly grnId: string;
  readonly lineId: string;
  readonly quantityMinor: number;
  readonly valueMinor: number;
  /** The month (YYYY-MM) of the match, by the shop's trading day. */
  readonly billMonth: string;
}

/** A receipt into own stock that carried no cost (not an opening load). */
export interface UncostedReceiptIn {
  readonly movementId: string;
  readonly quantityMinor: number;
  /** The month (YYYY-MM) of the receipt, by the shop's trading day. */
  readonly month: string;
}

/** A month whose month-end stock adjustment is posted, and the bill-match costs it counted at the receipt (OB-965). */
export interface PostedStockMonth {
  readonly period: string;
  readonly billCostsCounted?: readonly string[];
}

export interface BillCostCounting {
  /** The value a cost-not-known receipt is counted at in `month` when its bill counts there; undefined → the average, as before. */
  readonly receiptValueMinor: (movementId: string, month: string) => number | undefined;
  /** What the bill-match posting adds to the purchases of ITS OWN month: its value less what its receipts were counted at. */
  readonly purchaseMinor: (bill: BillCostIn, countedAtAverage: (receipt: UncostedReceiptIn) => number | undefined) => number;
  /** The cost-not-known receipts of the bill's receipt line (what the bill values). */
  readonly receiptsOf: (bill: BillCostIn) => readonly UncostedReceiptIn[];
  /** The month from which the bill's units and value join the average buying cost. */
  readonly averageMonth: (bill: BillCostIn) => string;
  /** The bill-match costs counted at their receipts in `month` (recorded on that month's posted journal). */
  readonly countedAtReceipt: (month: string) => readonly string[];
}

/** Does `movementId` belong to the receipt line (`<grn>:<line>` or `<grn>:<line>:<suffix>`)? Never `g:L10` for `g:L1`. */
const ofLine = (movementId: string, grnId: string, lineId: string): boolean => {
  const base = `${grnId}:${lineId}`;
  return movementId === base || movementId.startsWith(`${base}:`);
};

export function billCostCounting(bills: readonly BillCostIn[], receipts: readonly UncostedReceiptIn[], posted: readonly PostedStockMonth[]): BillCostCounting {
  const postedMonth = new Map(posted.map((p) => [p.period, new Set(p.billCostsCounted ?? [])] as const));
  /** Does the bill count at its receipt in `month`? Yes while the month is not posted, or when its posting listed the bill. */
  const countsAt = (bill: BillCostIn, month: string): boolean => {
    const listed = postedMonth.get(month);
    return listed === undefined || listed.has(bill.adjustmentId);
  };
  const covered = new Map<string, readonly UncostedReceiptIn[]>();
  const share = new Map<string, { bill: BillCostIn; valueMinor: number }>();
  for (const bill of bills) {
    const mine = receipts.filter((r) => ofLine(r.movementId, bill.grnId, bill.lineId) && r.quantityMinor > 0);
    covered.set(bill.adjustmentId, mine);
    if (bill.quantityMinor <= 0) continue;
    // Shares by quantity; the last takes what rounding left, so the shares add up to the bill exactly.
    let left = bill.valueMinor;
    mine.forEach((r, i) => {
      const v = i === mine.length - 1 && mine.reduce((n, x) => n + x.quantityMinor, 0) === bill.quantityMinor
        ? left : Math.round((bill.valueMinor * r.quantityMinor) / bill.quantityMinor);
      left -= v;
      share.set(r.movementId, { bill, valueMinor: v });
    });
  }
  return {
    receiptValueMinor: (movementId, month) => {
      const s = share.get(movementId);
      return s === undefined || !countsAt(s.bill, month) ? undefined : s.valueMinor;
    },
    purchaseMinor: (bill, countedAtAverage) => {
      let counted = 0;
      for (const r of covered.get(bill.adjustmentId) ?? []) {
        const s = share.get(r.movementId);
        counted += s !== undefined && countsAt(bill, r.month) ? s.valueMinor : (countedAtAverage(r) ?? 0);
      }
      return bill.valueMinor - counted;
    },
    receiptsOf: (bill) => covered.get(bill.adjustmentId) ?? [],
    averageMonth: (bill) => {
      const months = (covered.get(bill.adjustmentId) ?? []).filter((r) => countsAt(bill, r.month)).map((r) => r.month);
      return [bill.billMonth, ...months].sort()[0]!;
    },
    countedAtReceipt: (month) => [...new Set(bills.filter((b) => (covered.get(b.adjustmentId) ?? []).some((r) => r.month === month && share.has(r.movementId) && countsAt(b, month)))
      .map((b) => b.adjustmentId))].sort(),
  };
}
