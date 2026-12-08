// OB-960 (owner, 8 Dec 2026, in writing: "1 B") — the durable side of "Opening stock cost" (services/inventory/src/
// opening-stock-cost.ts): the typed-cost facts are their own append-only stream; an approval appends, in ONE batch under the
// receipt's guard, the decision, the receipt's next version (as a bill match does, `GoodsReceiptBillMatched`, OB-509) and the
// value-only posting (`StockCostAdjusted`, `costKnown`, keyed once per receipt line — the id a bill match would take).
// OB-963 (owner, 8 Dec 2026, in writing: "books A"): and, when the accountant's posting map can post it, the opening-stock
// journal (`JournalPosted` on the finance stream, with the SAME id and key the finance posting path's append takes — so the
// later posting run for what waited never posts it a second time).

import { makeEvent } from '../../../packages/contracts/src/event';
import { ConcurrencyConflictError, type EventStore } from '../../../packages/persistence/src/event-store';
import { approvedForBooks, type OpeningCostDeps, type OpeningCostFact } from '../../inventory/src/opening-stock-cost';
import type { StockCostAdjustment } from '../../inventory/src/landed-cost';
import { openingCostBooking, type OpeningCostBooksDeps } from '../../finance/src/opening-stock-cost-books';
import { shopClock, type ShopCalendarOf } from '../../../packages/calendar/src/shop-clock';
import { STREAM, streamName, allOf, goodsReceiptAdapter, productMasterAdapter, periodBooksAdapter, STOCK_COST_ADJUSTMENTS_STREAM } from './adapters';

export const OPENING_COST_STREAM = streamName(STREAM.inventory, 'opening-stock-cost');
const GRN_STREAM = streamName(STREAM.purchase, 'grn');

export function openingCostAdapter(input: { readonly store: EventStore; readonly now: () => string }): Omit<OpeningCostDeps, 'recordAudit' | 'locationBranches' | 'books'> {
  const { store, now } = input;
  const grns = goodsReceiptAdapter(input);
  return {
    now,
    grn: (tenantId, grnId) => grns.grn(tenantId, grnId),
    all: (tenantId) => grns.all(tenantId),
    facts: (tenantId) => allOf<OpeningCostFact>(store, tenantId, OPENING_COST_STREAM, 'OpeningStockCostFact'),
    guardVersion: (tenantId, key) => store.guardVersion(tenantId, key),
    productNames: async (tenantId) => new Map((await productMasterAdapter(input).products(tenantId)).map((p) => [p.productId, p.name] as const)),
    commit: async (tenantId, fact, guard, valued) => {
      const id = `opening-cost-${fact.proposalId}-${fact.kind === 'proposed' ? 'proposed' : 'decided'}`;
      const written = await store.appendBatch(tenantId, [
        // One proposal per id, and ONE decision per proposal (the key names the proposal, not the decision).
        { stream: OPENING_COST_STREAM, event: makeEvent({ id, type: 'OpeningStockCostFact', occurredAt: fact.at, idempotencyKey: `${id}-${tenantId}`, source: 'api/inventory', payload: fact as unknown as Record<string, unknown> }) },
        ...(valued === undefined ? [] : [
          { stream: GRN_STREAM, event: makeEvent({
            id: `grn-typed-cost-${fact.proposalId}`, type: 'GoodsReceiptBillMatched', occurredAt: fact.at,
            idempotencyKey: `grn-typed-cost-${tenantId}-${fact.proposalId}`, source: 'api/inventory', payload: valued.record as unknown as Record<string, unknown>,
          }) },
          ...valued.postings.map((p) => {
            const adj: StockCostAdjustment = {
              adjustmentId: `bill-cost:${valued.record.grnId}:${p.lineId}`, invoiceId: p.invoiceId, poId: p.poId, productId: p.productId, locationId: p.locationId,
              quantityMinor: p.quantityMinor, valueMinor: p.valueMinor, occurredAt: fact.at, postedBy: fact.by, matchedAt: fact.at,
              costKnown: true, grnId: valued.record.grnId, lineId: p.lineId, uom: p.uom,
            };
            return { stream: STOCK_COST_ADJUSTMENTS_STREAM, event: makeEvent({
              id: adj.adjustmentId, type: 'StockCostAdjusted', occurredAt: fact.at,
              // The same key a supplier bill's match would take: a receipt line's unvalued units are valued once, ever.
              idempotencyKey: `stock-cost-${tenantId}-${adj.adjustmentId}`, source: 'api/inventory', payload: adj as unknown as Record<string, unknown>,
            }) };
          }),
          // OB-963: the opening-stock journal, as the finance posting path appends it (financeAdapter.appendJournal).
          ...(valued.journal === undefined ? [] : [{ stream: STREAM.finance, event: makeEvent({
            id: `je-${valued.journal.entryId}`, type: 'JournalPosted', occurredAt: now(),
            idempotencyKey: `je-${tenantId}-${valued.journal.entryId}`, source: 'api/finance', payload: valued.journal as unknown as Record<string, unknown>,
          }) }]),
        ]),
      ], { guard });
      // D-186 (OB-963): a batch that dedups ENTIRELY skips the guard (the store treats it as a replay) — but the route has
      // already answered every true replay before it writes, so here it means ANOTHER person's decision on this proposal
      // landed first (two people pressing Approve at once). Said as a conflict, never a false "you approved it" (hard rule #10).
      if (written.length > 0 && written.every((r) => r.deduped)) throw new ConcurrencyConflictError(guard.key, guard.expectedVersion);
    },
  };
}

/**
 * OB-963: the approval's journal, worked out from the accountant's posting map at the approval's shop date — handed to the
 * approval so it is written in the same batch; or why it waits, in words.
 */
export function openingCostBooksFor(input: { readonly store: EventStore; readonly now: () => string; readonly calendar?: ShopCalendarOf }): NonNullable<OpeningCostDeps['books']> {
  const pb = periodBooksAdapter(input);
  const clock = shopClock(input.calendar);
  return async (tenantId, approved) => {
    const [map, states, next, shopDate] = await Promise.all([pb.postingMap(tenantId), pb.periodStates(tenantId), pb.nextOpenPeriod(tenantId), clock.tradingDayOf(tenantId, approved.at)]);
    const b = openingCostBooking({ cost: approved, map, shopDate, periodStates: states, nextOpenPeriod: next, postedBy: approved.approvedBy });
    return b.ok ? { state: 'posted', entryId: b.journal.entryId, period: b.journal.period, journal: b.journal } : { state: 'waiting', reason: b.reason, words: b.detail };
  };
}

/** OB-963: the finance side — every approved typed opening cost, and the posting run for what waited. */
export function openingCostBooksAdapter(input: { readonly store: EventStore; readonly now: () => string; readonly calendar?: ShopCalendarOf }): OpeningCostBooksDeps {
  const pb = periodBooksAdapter(input);
  const oc = openingCostAdapter(input);
  return {
    approved: async (tenantId) => {
      const [facts, receipts, names] = await Promise.all([oc.facts(tenantId), oc.all(tenantId), oc.productNames?.(tenantId)]);
      return approvedForBooks(facts, receipts, names ?? new Map());
    },
    postingMap: pb.postingMap, journals: pb.journals, periodStates: pb.periodStates, nextOpenPeriod: pb.nextOpenPeriod, appendJournal: pb.appendJournal,
    ...(input.calendar === undefined ? {} : { calendar: input.calendar }),
    now: input.now,
  };
}
