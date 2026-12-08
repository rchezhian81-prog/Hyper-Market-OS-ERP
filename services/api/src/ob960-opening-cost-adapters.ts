// OB-960 (owner, 8 Dec 2026, in writing: "1 B") — the durable side of "Opening stock cost" (services/inventory/src/
// opening-stock-cost.ts): the typed-cost facts are their own append-only stream; an approval appends, in ONE batch under the
// receipt's guard, the decision, the receipt's next version (as a bill match does, `GoodsReceiptBillMatched`, OB-509) and the
// value-only posting (`StockCostAdjusted`, `costKnown`, keyed once per receipt line — the id a bill match would take).

import { makeEvent } from '../../../packages/contracts/src/event';
import type { EventStore } from '../../../packages/persistence/src/event-store';
import type { OpeningCostDeps, OpeningCostFact } from '../../inventory/src/opening-stock-cost';
import type { StockCostAdjustment } from '../../inventory/src/landed-cost';
import { STREAM, streamName, allOf, goodsReceiptAdapter, productMasterAdapter, STOCK_COST_ADJUSTMENTS_STREAM } from './adapters';

export const OPENING_COST_STREAM = streamName(STREAM.inventory, 'opening-stock-cost');
const GRN_STREAM = streamName(STREAM.purchase, 'grn');

export function openingCostAdapter(input: { readonly store: EventStore; readonly now: () => string }): Omit<OpeningCostDeps, 'recordAudit' | 'locationBranches'> {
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
      await store.appendBatch(tenantId, [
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
        ]),
      ], { guard });
    },
  };
}
