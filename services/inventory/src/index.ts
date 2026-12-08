// API-04 Inventory — movements, availability, batches, adjustments, counts.
//
// **Movements are appended; balances are projected** (hard rule #2, M08). Nothing here updates a
// quantity, and there is no endpoint that could: a correction is a compensating movement with its
// own reason and its own approver, so the ledger reads as what happened rather than as what
// somebody last decided it should look like.
//
// Two consequences that shape the surface:
//
//   • **Arrival order does not matter.** A handheld back from the chiller and a lane back from
//     three days offline both send movements out of order. Because the balance is a projection of
//     an append-only set, the same movements in any order give the same figure — asserted, not
//     assumed.
//
//   • **Negative available stock is reported, not blocked.** A shelf that has gone negative is a
//     shelf that was already wrong before this service heard about it, and refusing the movement
//     would leave the ledger disagreeing with the aisle while the aisle wins. It becomes a visible
//     exception (P-08, hard rule #10).

import type { Route } from '../../kernel/src/index';
import { apiError, requireActorIsCaller } from '../../kernel/src/index';
import { actionDetails, approvalNamedIn, type ApprovalPort } from '../../identity/src/approval-requests';
import { notValuedWords, type ProductValuation } from '../../../packages/stock/src/valuation';
import type { AgeingSource } from '../../../packages/stock/src/ageing-source';
import { stockAgeing, inventoryTurns, gmroi, stockoutImpact, type Ratio, type StockoutInput } from '../../../packages/stock/src/metrics';
import { isCurrencyCode, type Money, type CurrencyCode } from '../../../packages/contracts/src/money';
import { assertLocationInScope, stockReadScope, type LocationBranches } from './location-scope';
import { shopDateIn } from '../../../packages/calendar/src/shop-clock';

// --- small readers for the one stateless "what-if" on this surface --------------
// Every other route here reads the append-only ledger; the stockout estimate is the
// exception — a sale that never happened leaves no movement to fold — so its figures
// arrive in the request body and must be validated before they reach the engine.
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isNonNegNum = (v: unknown): v is number => isFiniteNum(v) && v >= 0;
const isMoney = (v: unknown): v is Money =>
  isObj(v) && Number.isInteger(v['minor']) && isStr(v['currency']);
const isStockoutRow = (v: unknown, currency: string): v is StockoutInput =>
  isObj(v) &&
  isStr(v['productId']) &&
  isNonNegNum(v['daysOutOfStock']) &&
  isFiniteNum(v['periodDays']) &&
  (v['periodDays'] as number) > 0 &&
  (v['daysOutOfStock'] as number) <= (v['periodDays'] as number) &&
  isNonNegNum(v['averageDailyUnits']) &&
  isMoney(v['marginPerUnit']) &&
  // one reporting currency only — summing minor units across currencies would be a lie (P-08)
  (v['marginPerUnit'] as Money).currency === currency;

export type MovementKind =
  | 'received' | 'sold' | 'returned' | 'transferred_in' | 'transferred_out'
  | 'adjusted' | 'wasted' | 'counted'
  /** SP-7b: a rejected over-delivery the handheld's scans had put on-hand goes back to the supplier (goods-receipt.ts). */
  | 'returned_to_supplier'
  /** Batch 2 · FUL-01: an ingredient a committed production run used up (production.ts) — its value moves into the run's
   *  output, it is not a cost of goods sold. Only the production routes post it. */
  | 'consumed_in_production'
  /** Batch 2 · FUL-01: a finished production batch released by quality (production.ts) — on-hand at the run's own
   *  output unit cost. Only the production release posts it. */
  | 'produced'
  /** OB-44 "A": an opening receipt reversed inside the cutover window — the same quantity out at the receipt's own cost
   *  (never cost of goods sold). Only the opening-reversal route posts it, with a named person and a second approver. */
  | 'opening_reversed'
  /** R2 (batch 18c · OB-873): a saved goods receipt corrected DOWN (a quantity keyed too high) — the difference out at the
   *  receipt line's own cost, a reversal of a purchase (never cost of goods sold). Only the receipt-correction route posts it. */
  | 'receipt_corrected_out';

/**
 * Who owns a lot of stock on the store's shelves (M27-FR-02, M08 ownership field). Absent on a
 * movement ⇒ the store's own. Concession / consignment / customer-property stock sits on our
 * shelves and moves through our tills but belongs to somebody else, so it is EXCLUDED from the
 * store's valuation and its access is restricted (least privilege, P-04).
 */
export type StockOwnership = 'own' | 'concession' | 'consignment' | 'customer_property';

/** What each kind does to on-hand. Declared, never inferred from a sign on the quantity. */
export const EFFECT_ON_HAND: Readonly<Record<MovementKind, 1 | -1>> = {
  received: 1, returned: 1, transferred_in: 1, counted: 1, adjusted: 1, produced: 1,
  sold: -1, transferred_out: -1, wasted: -1, returned_to_supplier: -1, consumed_in_production: -1, opening_reversed: -1, receipt_corrected_out: -1,
};

/** Batch 2 · FUL-01: the kinds only the production routes post — never accepted on the plain movements route. */
export const PRODUCTION_ONLY_KINDS: readonly MovementKind[] = ['consumed_in_production', 'produced'];
/** OB-44: the kind only the cutover opening-reversal posts — never accepted on the plain movements route. */
export const REVERSAL_ONLY_KINDS: readonly MovementKind[] = ['opening_reversed', 'receipt_corrected_out'];
/** The kinds that take a receipt back out at the receipt's own cost (valuation treats them as a receipt reversal). */
export const isReceiptReversalKind = (kind: MovementKind): boolean => kind === 'opening_reversed' || kind === 'receipt_corrected_out';

/**
 * An issue whose VALUE moves on rather than being spent (valuation's `isTransferOut`): stock sent to another of our own
 * places, or an ingredient used up in production (its value is carried by the output). Never cost of goods sold.
 */
export const movesValueOnward = (kind: MovementKind): boolean => kind === 'transferred_out' || kind === 'consumed_in_production';

export interface Movement {
  readonly movementId: string;
  readonly productId: string;
  readonly locationId: string;
  readonly kind: MovementKind;
  /** Always positive; `kind` carries the direction. */
  readonly quantityMinor: number;
  readonly uom: string;
  readonly occurredAt: string;
  readonly batchId?: string;
  /**
   * The batch's expiry date (YYYY-MM-DD), carried on a `received` movement from the goods receipt that
   * captured it (ADR-0015). Cloud/back-office only — it does not touch the offline till path or the sale.
   * Optional and absent by default; expiry-driven reads (near-expiry stock, A03 markdown) use it, and
   * nothing else reads it, so valuation/recall are unaffected.
   */
  readonly expiry?: string;
  /** Required for `adjusted` and `wasted` — a quantity change with no reason is untraceable. */
  readonly reason?: string;
  readonly approvedBy?: string;
  readonly enteredBy: string;
  /**
   * Unit cost in minor units, for a `received` movement — the price this receipt re-averages the
   * stock value at (M08-FR-04, weighted-average policy). Optional: a receipt with no cost is on-hand
   * but reported as unvalued rather than folded in at zero (P-08). Ignored for non-receipts.
   */
  readonly unitCostMinor?: number;
  /**
   * OB-46 "A": `unitCostMinor` is the cost of this many whole units (a case cost carried exactly — ₹250 for 24 is
   * `unitCostMinor: 25000, unitCostPer: 24`). Absent ⇒ 1, a cost per whole unit as before.
   */
  readonly unitCostPer?: number;
  /**
   * Who owns this stock (M27-FR-02). Absent ⇒ the store's own. Set on a `received` movement, with
   * `ownerId`, when the goods belong to a concessionaire / consignor / customer rather than the
   * store — so the ownership rides on the append-only ledger itself (the M08 `ownership` field), and
   * the store's valuation can exclude what it does not own without a second source of truth.
   */
  readonly ownership?: StockOwnership;
  /** The owner (concessionaire / consignor / customer) when `ownership` is not 'own'. */
  readonly ownerId?: string;
}

/** The owner of a movement's stock — absent ownership means the store owns it (M27-FR-02). */
export const ownershipOf = (m: Movement): StockOwnership => m.ownership ?? 'own';

export interface Availability {
  readonly productId: string;
  readonly locationId: string;
  readonly onHandMinor: number;
  readonly movements: number;
  /** Projected from the ledger at this instant, and stamped so staleness is visible (P-08). */
  readonly asAt: string;
}

/**
 * Project on-hand from an append-only movement set. Order-independent by construction.
 *
 * `opening` is a balance already projected from the movements **before** this set — a snapshot.
 * Folding from the beginning of time is correct and unbounded: a hypermarket generates a few
 * thousand movements a day, so a year is well over a million, and every availability lookup was
 * replaying all of them. A snapshot is not a second source of truth, because it is derived from
 * the ledger and can be thrown away and rebuilt; what it is not allowed to be is *editable*, which
 * is why it is itself an event.
 */
export function project(
  movements: readonly Movement[], asAt: string, opening: readonly Availability[] = [],
): readonly Availability[] {
  const byKey = new Map<string, { productId: string; locationId: string; qty: number; n: number }>();
  for (const a of opening) {
    byKey.set(`${a.productId}\u001f${a.locationId}`, {
      productId: a.productId, locationId: a.locationId, qty: a.onHandMinor, n: a.movements,
    });
  }
  for (const m of movements) {
    const key = `${m.productId}\u001f${m.locationId}`;
    const acc = byKey.get(key) ?? { productId: m.productId, locationId: m.locationId, qty: 0, n: 0 };
    acc.qty += m.quantityMinor * EFFECT_ON_HAND[m.kind];
    acc.n += 1;
    byKey.set(key, acc);
  }
  return [...byKey.values()]
    .sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : a.locationId < b.locationId ? -1 : 1))
    .map((a) => ({
      productId: a.productId, locationId: a.locationId,
      onHandMinor: a.qty, movements: a.n, asAt,
    }));
}

/**
 * SF-03 — on-hand per product, location AND batch, from the same movement ledger as `project` (one truth, finer grain).
 * `batchId` is null for stock moved without a batch. The batch's expiry is the one its receipt captured. A transfer of a
 * named batch is measured against THAT batch here — never the product's total across every batch.
 */
export interface BatchBalance {
  readonly productId: string;
  readonly locationId: string;
  readonly batchId: string | null;
  readonly onHandMinor: number;
  /** YYYY-MM-DD, from the batch's receipt; absent when none was captured. */
  readonly expiry?: string;
}

export function projectBatches(movements: readonly Movement[], opening: readonly BatchBalance[] = []): readonly BatchBalance[] {
  const keyOf = (productId: string, locationId: string, batchId: string | null): string => `${productId}\u001f${locationId}\u001f${batchId ?? ''}`;
  const byKey = new Map<string, { productId: string; locationId: string; batchId: string | null; qty: number; expiry?: string }>();
  for (const b of opening) byKey.set(keyOf(b.productId, b.locationId, b.batchId), { productId: b.productId, locationId: b.locationId, batchId: b.batchId, qty: b.onHandMinor, ...(b.expiry === undefined ? {} : { expiry: b.expiry }) });
  for (const m of movements) {
    const batchId = m.batchId ?? null;
    const key = keyOf(m.productId, m.locationId, batchId);
    const acc = byKey.get(key) ?? { productId: m.productId, locationId: m.locationId, batchId, qty: 0 };
    acc.qty += m.quantityMinor * EFFECT_ON_HAND[m.kind];
    if (m.expiry !== undefined && acc.expiry === undefined) acc.expiry = m.expiry;
    byKey.set(key, acc);
  }
  return [...byKey.values()]
    .sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : a.locationId < b.locationId ? -1 : a.locationId > b.locationId ? 1 : (a.batchId ?? '') < (b.batchId ?? '') ? -1 : 1))
    .map((a) => ({ productId: a.productId, locationId: a.locationId, batchId: a.batchId, onHandMinor: a.qty, ...(a.expiry === undefined ? {} : { expiry: a.expiry }) }));
}

/**
 * OB-35 "A" (owner, 10 Oct 2026) — head office assigns each sold line to the EARLIEST-EXPIRY batch on hand (FEFO). This is the
 * ONE batch-aware read for that: per batch on hand at a location for a product, earliest expiry first, from the same
 * `projectBatches` truth as every other stock read. Only positive on-hand batches; a batch with no expiry captured sorts
 * LAST (never ahead of a known-dated batch); ties by batch id so the order is deterministic. The unbatched remainder
 * (`batchId: null`) is included, last, so a sale of an untracked product still has somewhere to draw from.
 */
export function fefoBatchesAt(batches: readonly BatchBalance[], locationId: string, productId: string): readonly BatchBalance[] {
  return batches
    .filter((b) => b.locationId === locationId && b.productId === productId && b.onHandMinor > 0)
    .sort((a, b) => {
      if ((a.batchId === null) !== (b.batchId === null)) return a.batchId === null ? 1 : -1;
      if ((a.expiry === undefined) !== (b.expiry === undefined)) return a.expiry === undefined ? 1 : -1;
      if (a.expiry !== undefined && b.expiry !== undefined && a.expiry !== b.expiry) return a.expiry < b.expiry ? -1 : 1;
      return (a.batchId ?? '') < (b.batchId ?? '') ? -1 : (a.batchId ?? '') > (b.batchId ?? '') ? 1 : 0;
    });
}

export type MovementRefusal = 'adjustment_without_a_reason' | 'adjustment_not_approved' | 'quantity_not_positive' | 'ownership_without_an_owner';

export interface MovementCheck {
  readonly ok: boolean;
  readonly refusedBecause?: MovementRefusal;
  readonly detail: string;
}

/**
 * The only refusals: a quantity change nobody explained, and one nobody approved.
 *
 * Everything else that arrives is something that already happened in the building.
 */
export function checkMovement(m: Movement): MovementCheck {
  if (!Number.isInteger(m.quantityMinor) || m.quantityMinor <= 0) {
    return {
      ok: false, refusedBecause: 'quantity_not_positive',
      detail: 'a movement quantity is a magnitude and its kind carries the direction. A signed quantity here is how a receipt becomes an issue when somebody reads it back',
    };
  }
  if ((m.kind === 'adjusted' || m.kind === 'wasted')) {
    if (m.reason === undefined || m.reason.trim().length < 4) {
      return {
        ok: false, refusedBecause: 'adjustment_without_a_reason',
        detail: `a ${m.kind} movement with no reason is a quantity change nobody can account for later. Shrinkage, damage and a miscount need telling apart at the year end`,
      };
    }
    if (m.approvedBy === undefined || m.approvedBy === m.enteredBy) {
      return {
        ok: false, refusedBecause: 'adjustment_not_approved',
        detail: `${m.enteredBy} entered and approved this ${m.kind}. Writing stock off is the one movement that makes a difference disappear, so it takes two people (§28)`,
      };
    }
  }
  if (m.ownership !== undefined && m.ownership !== 'own' && (m.ownerId === undefined || m.ownerId.trim() === '')) {
    return {
      ok: false, refusedBecause: 'ownership_without_an_owner',
      detail: `stock marked ${m.ownership} must name its owner — concession/consignment/customer stock is excluded from the store's valuation, and without an owner it cannot be told apart from the store's own or attributed back to whoever it belongs to`,
    };
  }
  return { ok: true, detail: `${m.kind} ${m.quantityMinor} of ${m.productId} at ${m.locationId}` };
}

export interface NegativeStock {
  readonly productId: string;
  readonly locationId: string;
  readonly onHandMinor: number;
  readonly detail: string;
  readonly ownerAction: string;
  /** D-016: the item's name and its unit (OB-31: `onHandMinor` is a count for `ea`, grams for kg) when head office's
   *  product master holds them — so a page says "Biscuits −4 pieces", never a code and never 1/100th. */
  readonly name?: string;
  readonly uom?: string;
}

/** D-016: what head office's product master says of one product — its name and the unit it is counted in. */
export interface ProductFacts { readonly name: string; readonly uom: string }

/** Negative on-hand, reported rather than prevented. */
export const negativeStock = (rows: readonly Availability[]): readonly NegativeStock[] =>
  rows.filter((r) => r.onHandMinor < 0).map((r) => ({
    productId: r.productId, locationId: r.locationId, onHandMinor: r.onHandMinor,
    detail: `${r.productId} at ${r.locationId} projects to ${r.onHandMinor}`,
    ownerAction: 'The shelf cannot hold less than nothing, so something was sold that was never received or received against the wrong code. Count the line — do not adjust it to zero, which hides whichever of those it was.',
  }));

export interface InventoryDeps {
  readonly appendMovement: (tenantId: string, m: Movement) => Promise<void> | void;
  /**
   * Verifier r18 C2-R1: whether head office has REGISTERED this stock place (an org node, a set-up store or its back-store
   * warehouse, a warehouse bin). A movement at any other id is refused 422 `unknown_location` — it would create a phantom
   * place in availability. Absent → not checked (a bare stub with no registers).
   */
  readonly knownLocation?: (tenantId: string, locationId: string) => Promise<boolean> | boolean;
  /**
   * Verifier r19 (6a/6b · P-08): the registered stock places, and which org nodes are CLOSED — so stock left at a place that
   * is not (or no longer) a stock place is listed (`strandedStock` on the exceptions read) and the refusal says which it is.
   */
  readonly stockPlaces?: (tenantId: string) => Promise<{ readonly registeredAny: boolean; readonly isKnown: (locationId: string) => boolean; readonly closed: ReadonlySet<string> }>;
  /**
   * WF-08 (round 8): the open count plan that FREEZES this kind of movement at this place for this product, if any — the
   * plain movements route refuses a frozen movement by name while the count is open. Optional on a bare stub.
   */
  readonly frozenBy?: (tenantId: string, locationId: string, productId: string, kind: string) => Promise<string | undefined> | string | undefined;
  /** Head office's maker-checker engine (ADR-0024): an upward correction's approver gave it in their own session.
   *  Optional on a bare stub (then every approval is unknown); the running system provides it. */
  readonly approvals?: ApprovalPort;
  /**
   * Has this exact movement already been recorded?
   *
   * Was `known(tenantId) => Set<string>` — every movement id the shop has ever recorded, loaded so
   * that one `.has()` could be run against it. A handheld back from the chiller sending forty
   * movements paid that forty times.
   */
  readonly isKnown: (tenantId: string, movementId: string) => Promise<boolean> | boolean;
  /**
   * On-hand, already projected — snapshot plus whatever has happened since.
   *
   * This was `movements(tenantId, productId?) => Movement[]`, and the route folded them. That put
   * an **unbounded read** behind every availability lookup: a few thousand movements a day is well
   * over a million a year, all replayed to answer "how many bags of rice are there?". The domain
   * still owns *how* to project (`project` above); the adapter owns *from where*.
   */
  readonly availability: (tenantId: string, productId?: string) => Promise<readonly Availability[]> | readonly Availability[];
  /** SF-03 — on-hand per batch, from the same ledger (optional: a deployment without it reads no batch figure). */
  readonly batches?: (tenantId: string, productId?: string) => Promise<readonly BatchBalance[]> | readonly BatchBalance[];
  /**
   * Stock valued at weighted-average cost (M08-FR-04) — projected from the same movement ledger as
   * on-hand, never a stored figure. Returns per product/location the value, the average unit cost,
   * cost of goods sold and any unvalued (uncosted) quantity.
   */
  readonly valuation: (tenantId: string, productId?: string) => Promise<readonly ProductValuation[]> | readonly ProductValuation[];
  /**
   * Current remaining stock as receipt-dated lots valued at weighted-average cost (M08-FR-04) —
   * the "from where" for the ageing report. Folded from the same movement ledger as on-hand and
   * valuation, so the three reconcile. The route buckets these by age; `unvaluedMinor` carries any
   * uncosted on-hand so it is stated, never priced at a guess (P-08).
   */
  readonly ageing: (tenantId: string, productId?: string, covers?: (locationId: string) => boolean) => Promise<AgeingSource> | AgeingSource;
  /**
   * The period inputs for stock productivity (M08-FR-04): cost of goods sold and average inventory
   * over `[from, to]`, both at weighted-average cost, plus net (ex-tax) sales and gross margin when
   * revenue can be stated. COGS and value come from the inventory ledger; net sales from the POS
   * ledger de-grossed by the catalogue's tax rate per product. `netSales`/`grossMargin` are ABSENT
   * (not zero) when a sold product has no known tax rate — the route then reports GMROI as not
   * meaningful rather than inventing a margin (P-08).
   */
  readonly performance: (tenantId: string, opts: {
    readonly from: string; readonly to: string;
    /** PA-01-r1: only movements, sales and returns at locations this covers (absent → every location). */
    readonly covers?: (locationId: string) => boolean;
  }) => Promise<StockPerformanceInputs> | StockPerformanceInputs;
  /**
   * SP-5 (F05 · M08-FR-02): stock IN TRANSIT to a destination — dispatched, not yet received. Read from the transfer
   * aggregates (the authoritative record of what is on the van), never folded into on-hand: visible at the destination,
   * deliberately not sellable there until received. Optional so a bare deps stub may omit it.
   */
  readonly inTransit?: (tenantId: string, productId?: string) => Promise<readonly InTransitStock[]> | readonly InTransitStock[];
  /**
   * SP-5 (F05 · M09-FR-03): what left a location and never arrived at the other — the receipt shortfalls the transfer
   * engine values and raises as exceptions. Surfaced on the exceptions read beside negative stock (P-08, #10).
   */
  readonly transferShortfalls?: (tenantId: string) => Promise<readonly TransferShortfall[]> | readonly TransferShortfall[];
  /**
   * PA-01-r1: which branch each stock location belongs to (the org hierarchy). Every read is narrowed to the caller's
   * branches and every movement refused outside them. Absent → a location is its own branch key (fail closed for a
   * branch-limited caller at any location that is not literally one of their branches).
   */
  readonly locationBranches?: LocationBranches;
  /** D-016: each product's name and unit from the product master (absent → the exceptions read names neither). */
  readonly productFacts?: (tenantId: string) => Promise<ReadonlyMap<string, ProductFacts>> | ReadonlyMap<string, ProductFacts>;
  readonly now: () => string;
}

/** Stock on the van (SP-5 · M08-FR-02): dispatched from `fromLocationId`, held in transit AT `locationId`, not sellable. */
export interface InTransitStock {
  readonly transferId: string;
  readonly productId: string;
  readonly batchId: string | null;
  /** The DESTINATION — where the stock is owned while it travels. */
  readonly locationId: string;
  readonly fromLocationId: string;
  readonly quantityMinor: number;
  readonly uom: string;
  readonly dispatchedAt: string;
}

/** A valued receipt shortfall (SP-5 · M09-FR-03): what was dispatched and did not arrive — an exception with an owner. */
export interface TransferShortfall {
  readonly transferId: string;
  readonly productId: string;
  readonly batchId: string | null;
  readonly fromLocationId: string;
  readonly locationId: string;
  readonly dispatchedMinor: number;
  readonly receivedMinor: number;
  /** Negative: the units missing. */
  readonly differenceMinor: number;
  readonly value: Money;
  readonly receivedAt: string;
  readonly detail: string;
  /** Batch 2: how a person resolved it (found / confirmed lost, who, why) — `null` while it is still open. Never removed. */
  readonly resolution?: {
    readonly resolvedBy: string;
    readonly resolvedAt: string;
    readonly reasonCode: string;
    readonly note: string;
    readonly foundMinor: number;
    readonly lostMinor: number;
    readonly lostValueMinor: number;
    readonly movementIds: readonly string[];
  } | null;
}

/** One row of period inputs for turns/GMROI — for the whole store, or for one product. */
export interface StockPerformanceRow {
  /** Cost of goods sold during the period, at weighted-average cost. */
  readonly cogs: Money;
  /** Average stock value held over the period, at cost — the two-point (opening+closing)/2. */
  readonly averageInventory: Money;
  /** Net (ex-tax) sales in the period, AFTER deducting returns; absent when a tax rate is unknown. */
  readonly netSales?: Money;
  /** Net sales minus COGS (COGS itself net of resell returns); absent whenever `netSales` is. */
  readonly grossMargin?: Money;
  /** The ex-tax value of customer returns deducted from `netSales` in the period. */
  readonly returnsMinor?: Money;
}

/** Period inputs for turns/GMROI, computed cross-domain (inventory COGS + POS revenue). */
export interface StockPerformanceInputs {
  readonly from: string;
  readonly to: string;
  readonly periodDays: number;
  /** The whole store over the period. */
  readonly total: StockPerformanceRow;
  /** One row per product that held stock or sold in the period. Where the range decisions live. */
  readonly byProduct: readonly (StockPerformanceRow & { readonly productId: string })[];
}

export function inventoryRoutes(deps: InventoryDeps): readonly Route[] {
  return [
    {
      api: 'API-04', method: 'POST', path: '/v1/inventory/movements',
      permission: 'inventory.movement.append', idempotent: true,
      handler: async (ctx) => {
        const m = ctx.body as Movement;
        if (m === null || typeof m !== 'object' || typeof m.movementId !== 'string') {
          throw apiError(400, {
            code: 'not_readable_as_a_movement',
            whatHappened: 'This payload could not be read as a stock movement.',
            wasItSaved: 'not_saved',
            nextSafeAction: 'Keep it queued on the device and raise it. A movement that cannot be sent still happened on the floor.',
          });
        }
        // A stock LOSS is not a plain movement — a write-off makes stock disappear, so it goes through the
        // governed write-off route, which carries a value, evidence for a material loss, and a §28 approver
        // who genuinely holds the authority (none of which this sync route can enforce, and where `enteredBy`
        // and `approvedBy` are unverified body strings). Refuse it here rather than let a loss through the
        // ungoverned door. Upward corrections (`adjusted`) still flow here — they add stock, they do not remove it.
        if ((PRODUCTION_ONLY_KINDS as readonly string[]).includes(m.kind)) {
          throw apiError(422, {
            code: 'production_uses_the_production_routes',
            whatHappened: `A "${m.kind}" movement is posted only by a committed production run or its quality release — never typed here.`,
            wasItSaved: 'not_saved',
            nextSafeAction: 'Commit the run at POST /v1/production/runs/:runId and release it at …/release. Nothing was appended here.',
          });
        }
        if ((REVERSAL_ONLY_KINDS as readonly string[]).includes(m.kind)) {
          throw apiError(422, {
            code: 'opening_reversal_uses_its_own_route',
            whatHappened: 'An opening receipt is reversed only inside the cutover window, by a named person with a second approver — never typed here.',
            wasItSaved: 'not_saved',
            nextSafeAction: 'Use POST /v1/migration/opening-reversals/:loadId and its approval. Nothing was appended here.',
          });
        }
        // PA-01-r1: stock moves only at a location inside the caller's branches — refused by name, nothing appended.
        if (typeof m.locationId === 'string') await assertLocationInScope(ctx, m.locationId, deps.locationBranches);
        // Verifier r18 C2-R1: and only at a place head office has registered — never a phantom place a typed id creates.
        // A movement already on file (a lost reply re-sent) is the same movement and is not judged again.
        if (deps.knownLocation !== undefined && typeof m.locationId === 'string' && !(await deps.isKnown(ctx.tenantId, m.movementId))
          && !(await deps.knownLocation(ctx.tenantId, m.locationId))) {
          // Verifier r19 (6b): a CLOSED place is said to be closed (not "not registered"), with the way to move its stock out.
          const isClosed = deps.stockPlaces !== undefined && (await deps.stockPlaces(ctx.tenantId)).closed.has(m.locationId);
          throw apiError(422, {
            code: 'unknown_location',
            whatHappened: isClosed
              ? `"${m.locationId}" is a CLOSED place in the organisation, so it is no longer a stock place and stock cannot be booked there.`
              : `"${m.locationId}" is not a stock place head office has registered (a store, warehouse or department in the organisation, a set-up store or its back-store warehouse, or a warehouse bin).`,
            wasItSaved: 'not_saved',
            nextSafeAction: isClosed
              ? 'Any stock still at it is listed on the stock exceptions (strandedStock). To move it out, reopen the place in the organisation, move or write the stock off, then close it again. Nothing was appended.'
              : 'Check the location id. If it is a new place, register it first (organisation → add the store, warehouse or department), then send the movement again. Stock booked at this id before places were registered is listed on the stock exceptions (strandedStock); registering the id makes it movable. Nothing was appended.',
          });
        }
        // WF-08 (round 8): a movement a count plan has FROZEN at this place for this product is refused while the count is open.
        const freezingPlan = typeof m.locationId === 'string' && typeof m.productId === 'string' && deps.frozenBy !== undefined && !(await deps.isKnown(ctx.tenantId, m.movementId))
          ? await deps.frozenBy(ctx.tenantId, m.locationId, m.productId, m.kind) : undefined;
        if (freezingPlan !== undefined) {
          throw apiError(409, {
            code: 'frozen_by_a_stock_count',
            whatHappened: `${m.productId} is being counted at ${m.locationId} under count plan ${freezingPlan}, which freezes "${m.kind}" movements there until the count is approved or cancelled.`,
            wasItSaved: 'not_saved',
            nextSafeAction: 'Hold the movement until the count closes, then send it again. Nothing was appended.',
          });
        }
        if (m.kind === 'wasted') {
          throw apiError(422, {
            code: 'write_off_uses_the_write_off_route',
            whatHappened: 'A stock write-off (a loss) is recorded through the governed write-off route, not the movements route.',
            wasItSaved: 'not_saved',
            nextSafeAction: 'Record the loss at POST /v1/inventory/write-off/:writeOffId — it reduces the stock and captures the value, evidence and approver. Nothing was appended here.',
          });
        }
        // An upward correction (`adjusted`) is never relayed by a store computer — it is a person at head office making
        // stock appear. Both people are real (ADR-0024 · §28 · 2b-vi-b-3): whoever enters it is the signed-in caller, and
        // the second person is an approval ANOTHER person who handles stock GAVE in their own session for exactly this
        // correction (kind `stock_adjustment_up`). Before, both were body strings compared with each other.
        let opened: Awaited<ReturnType<typeof approvalNamedIn>>;
        let movement: Movement = m;
        if (m.kind === 'adjusted') {
          requireActorIsCaller(ctx, m as unknown as Record<string, unknown>, 'enteredBy');
          // Already on file (a lost reply re-sent under a new key): the same movement, not a second one — and its
          // approval, already spent on it, is not asked to pay again.
          if (await deps.isKnown(ctx.tenantId, m.movementId)) return { status: 202, body: { movementId: m.movementId, appended: true } };
          const body = m as unknown as Record<string, unknown>;
          opened = await approvalNamedIn(deps.approvals, {
            tenantId: ctx.tenantId, approvalId: body['approvalId'], typedField: 'approvedBy', typedValue: body['approvedBy'],
            kind: 'stock_adjustment_up', subjectRef: m.movementId, details: actionDetails(ctx.body), valueMinor: null,
            maker: ctx.userId, usedBy: `stock-adjustment:${m.movementId}`, now: deps.now(),
          });
          const { approvalId: _a, ...rest } = body;
          void _a;
          movement = { ...(rest as unknown as Movement), enteredBy: ctx.userId, ...(opened === undefined ? {} : { approvedBy: opened.decision.decidedBy }) };
        }
        const check = checkMovement(movement);
        if (!check.ok) {
          throw apiError(422, {
            code: check.refusedBecause!,
            whatHappened: check.detail,
            wasItSaved: 'not_saved',
            nextSafeAction: check.refusedBecause === 'adjustment_not_approved'
              ? 'Nothing was appended. Ask for approval (POST /v1/approvals/requests, kind stock_adjustment_up, with exactly this movement); once another person who handles stock approves it, send it with the approvalId.'
              : 'Nothing was appended. Add what is missing and send it again — the stock has not moved in the system either way.',
          });
        }
        if (!(await deps.isKnown(ctx.tenantId, movement.movementId))) {
          // Every rule passed: the approval is spent — once — and only then does the stock move.
          await opened?.spend();
          await deps.appendMovement(ctx.tenantId, movement);
        }
        return { status: 202, body: { movementId: m.movementId, appended: true } };
      },
    },
    {
      api: 'API-04', method: 'GET', path: '/v1/inventory/availability',
      permission: 'inventory.availability.read',
      handler: async (ctx) => {
        const productId = ctx.query['productId'];
        const scope = await stockReadScope(ctx, deps.locationBranches);
        const rows = (await deps.availability(ctx.tenantId, productId)).filter((r) => scope.covers(r.locationId));
        // SP-5 (F05): what is on the van is visible at its destination — beside on-hand, never inside it (M08-FR-02).
        const inTransit = (deps.inTransit === undefined ? [] : await deps.inTransit(ctx.tenantId, productId)).filter((r) => scope.covers(r.locationId));
        return { status: 200, body: { rows, inTransit, scope: scope.scope, asAt: deps.now() } };
      },
    },
    {
      // OB-35: per batch on hand at a place for a product, earliest expiry first (FEFO) — `fefoBatchesAt`. Needs both
      // ?locationId= and ?productId=; a place outside the caller's branches is refused by name (PA-01-r1).
      api: 'API-04', method: 'GET', path: '/v1/inventory/batches',
      permission: 'inventory.availability.read',
      handler: async (ctx) => {
        const locationId = (ctx.query['locationId'] ?? '').trim();
        const productId = (ctx.query['productId'] ?? '').trim();
        if (locationId === '' || productId === '') {
          throw apiError(400, { code: 'not_readable_as_a_batch_read', whatHappened: 'Reading batches needs ?locationId= and ?productId=.', wasItSaved: 'not_saved', nextSafeAction: 'Send both. Nothing was changed.' });
        }
        await assertLocationInScope(ctx, locationId, deps.locationBranches);
        const all = deps.batches === undefined ? [] : await deps.batches(ctx.tenantId, productId);
        return { status: 200, body: { locationId, productId, batches: fefoBatchesAt(all, locationId, productId), order: 'earliest_expiry_first', asAt: deps.now() } };
      },
    },
    {
      // U7 (OB-726) · the batch DIRECTORY: a product's batches on hand at every place the reader may see, by place then
      // earliest expiry, so the office picks a batch by product (the quarantine hold form) instead of typing its id. The
      // same stock-read scope as availability: a place outside the caller's branches is never listed.
      api: 'API-04', method: 'GET', path: '/v1/inventory/batch-directory',
      permission: 'inventory.availability.read',
      handler: async (ctx) => {
        const productId = (ctx.query['productId'] ?? '').trim();
        if (productId === '') {
          throw apiError(400, { code: 'not_readable_as_a_batch_read', whatHappened: 'Listing batches needs ?productId= — the product whose batches to list.', wasItSaved: 'not_saved', nextSafeAction: 'Choose the product first. Nothing was changed.' });
        }
        const scope = await stockReadScope(ctx, deps.locationBranches);
        const all = deps.batches === undefined ? [] : await deps.batches(ctx.tenantId, productId);
        const places = [...new Set(all.filter((b) => b.productId === productId && scope.covers(b.locationId)).map((b) => b.locationId))].sort();
        const batches = places.flatMap((loc) => fefoBatchesAt(all, loc, productId)).filter((b) => b.batchId !== null);
        return { status: 200, body: { productId, batches, order: 'place_then_earliest_expiry', scope: scope.scope, asAt: deps.now() } };
      },
    },
    {
      api: 'API-04', method: 'GET', path: '/v1/inventory/exceptions',
      permission: 'inventory.availability.read',
      handler: async (ctx) => {
        const scope = await stockReadScope(ctx, deps.locationBranches);
        const rows = (await deps.availability(ctx.tenantId)).filter((r) => scope.covers(r.locationId));
        // SP-5 (F05): a transfer shortfall is stock that left one place and never reached the other — an exception with a
        // value and an owner, listed here beside negative stock so nobody has to know to look for it (P-08).
        // PA-01-r1: a shortfall is the caller's when either end of the transfer is in their branches.
        const transferShortfalls = (deps.transferShortfalls === undefined ? [] : await deps.transferShortfalls(ctx.tenantId))
          .filter((t) => scope.covers(t.locationId) || scope.covers(t.fromLocationId));
        // Verifier r19 (6a/6b · P-08): stock left at a place that is not a registered stock place — booked before the business
        // registered its places, or at a department/warehouse since CLOSED. Movements there are refused (they would make a
        // phantom place), so it is LISTED here for head office with the way out, never left silently unmovable.
        // Verifier r20: scoped like its neighbours — it is read from `rows`, which hold only the caller's places
        // (`scope.covers` above), so a store manager sees their own stores' stranded stock and never another store's. A place
        // that belongs to no branch (never registered) is seen by a reader of every branch (the owner, head office).
        const places = deps.stockPlaces === undefined ? undefined : await deps.stockPlaces(ctx.tenantId);
        const strandedStock = places === undefined || !places.registeredAny ? []
          : rows.filter((r) => r.onHandMinor !== 0 && !places.isKnown(r.locationId)).map((r) => {
            const closed = places.closed.has(r.locationId);
            return {
              productId: r.productId, locationId: r.locationId, onHandMinor: r.onHandMinor, why: closed ? 'place_closed' as const : 'place_not_registered' as const,
              says: closed
                ? `${r.onHandMinor} of ${r.productId} is still at ${r.locationId}, which is CLOSED: reopen it in the organisation, move or write the stock off, then close it again`
                : `${r.onHandMinor} of ${r.productId} is at ${r.locationId}, which is not a registered stock place (booked before the places were registered): register ${r.locationId} in the organisation, then move or write the stock off`,
            };
          });
        // D-016: each negative row carries the item's name and unit, so the office page says it in the shop's words.
        const facts = deps.productFacts === undefined ? undefined : await deps.productFacts(ctx.tenantId);
        const negative = negativeStock(rows).map((n) => {
          const f = facts?.get(n.productId);
          return f === undefined ? n : { ...n, name: f.name, uom: f.uom };
        });
        return { status: 200, body: { negative, transferShortfalls, strandedStock, scope: scope.scope, asAt: deps.now() } };
      },
    },
    {
      // Stock valued at weighted-average cost (M08-FR-04). Projected from the movement ledger, so it
      // is the same one truth as on-hand; `unvalued` surfaces any stock received without a cost.
      api: 'API-04', method: 'GET', path: '/v1/inventory/valuation',
      permission: 'inventory.availability.read',
      handler: async (ctx) => {
        const scope = await stockReadScope(ctx, deps.locationBranches);
        // Valued per product AND location (the average is pooled per location), so keeping only the caller's locations
        // keeps exactly their figures.
        const rows = (await deps.valuation(ctx.tenantId, ctx.query['productId'])).filter((r) => scope.covers(r.locationId));
        return {
          status: 200,
          body: {
            rows,
            scope: scope.scope,
            totalValueMinor: rows.reduce((s, r) => s + r.value.minor, 0),
            // OB-958 (P-08): stock on hand with no known cost is never counted as zero — the total says so in words.
            ...((): { notValued?: { items: number; words: string } } => { const n = notValuedWords(rows); return n === undefined ? {} : { notValued: n }; })(),
            method: 'weighted_average',
            asAt: deps.now(),
          },
        };
      },
    },
    {
      // Stock aged by how long the money has been asleep (M08-FR-04). The remaining stock is folded
      // from the movement ledger and valued at weighted-average cost, then bucketed by receipt age —
      // so the ageing total reconciles to the valuation's stock value. `unvalued` is uncosted on-hand,
      // stated separately rather than priced at a guess (P-08).
      api: 'API-04', method: 'GET', path: '/v1/inventory/ageing',
      permission: 'inventory.availability.read',
      handler: async (ctx) => {
        const scope = await stockReadScope(ctx, deps.locationBranches);
        const { lots, unvaluedMinor } = await deps.ageing(ctx.tenantId, ctx.query['productId'], scope.everything ? undefined : scope.covers);
        const asAt = deps.now();
        const report = stockAgeing(lots, shopDateIn(asAt), 'INR'); // R1c: aged to the shop's today
        return {
          status: 200,
          body: { ...report, unvaluedMinor, scope: scope.scope, method: 'weighted_average', asAt },
        };
      },
    },
    {
      // Stock productivity over a period (M08-FR-04): is the money tied up in stock working, or
      // sitting there dying? TURNS (COGS ÷ average inventory) and days-of-cover are pure inventory —
      // how many times the stock sold through. GMROI (gross margin ÷ average inventory) is the rupees
      // of margin earned per rupee of stock, and needs revenue, so it is stated NET of tax and is
      // reported as `not_meaningful` — never a guessed number — when a sold product's tax rate is
      // unknown or no stock was held. Period is `?from=&to=`; default is the trailing 365 days.
      api: 'API-04', method: 'GET', path: '/v1/inventory/performance',
      permission: 'inventory.availability.read',
      handler: async (ctx) => {
        const asAt = deps.now();
        const to = ctx.query['to'] ?? asAt;
        const from = ctx.query['from'] ?? new Date(Date.parse(to) - 365 * 86_400_000).toISOString();
        const scope = await stockReadScope(ctx, deps.locationBranches);
        const inp = await deps.performance(ctx.tenantId, { from, to, ...(scope.everything ? {} : { covers: scope.covers }) });
        // Turns/GMROI for one row (store or product), each ratio honest about when it is not meaningful.
        const figuresOf = (row: StockPerformanceRow): Record<string, unknown> => {
          const turns = inventoryTurns({ cogs: row.cogs, averageInventory: row.averageInventory, periodDays: inp.periodDays });
          const margin: Ratio = row.grossMargin !== undefined
            ? gmroi({ grossMargin: row.grossMargin, averageInventory: row.averageInventory })
            : { kind: 'not_meaningful', because: 'net sales could not be computed — a product sold in the period has no known tax rate in the catalogue, so revenue cannot be stated net of tax' };
          return {
            cogs: row.cogs,
            averageInventory: row.averageInventory,
            netSales: row.netSales ?? null,
            grossMargin: row.grossMargin ?? null,
            returns: row.returnsMinor ?? null,
            turns: turns.turns,
            annualisedTurns: turns.annualisedTurns,
            daysOfCover: turns.daysOfCover,
            gmroi: margin,
          };
        };
        return {
          status: 200,
          body: {
            period: { from: inp.from, to: inp.to, days: inp.periodDays },
            // Store-wide figures at the top level (unchanged), plus the per-product breakdown.
            ...figuresOf(inp.total),
            byProduct: inp.byProduct.map((p) => ({ productId: p.productId, ...figuresOf(p) })),
            method: 'weighted_average',
            revenueBasis: 'net_of_tax; net_of_returns (resell cost reversed)',
            scope: scope.scope,
            asAt,
          },
        };
      },
    },
    {
      // What the empty shelf cost (M08-FR-04, STOCKOUTS). The fourth stock-health number, and the
      // only one that cannot be projected from the ledger: a sale that never happened leaves no
      // movement behind. So the caller supplies the figures it CAN know — how many days the shelf was
      // empty and the product's normal rate of sale — and this estimates the margin that never landed.
      // It is stated as an ESTIMATE and never mixed into actuals (P-08): the engine returns it in its
      // own field, labelled, so nobody mistakes a might-have-been for a receipt. A read-only "what-if"
      // (no ledger touched), so it takes the analysis in the body rather than reading a durable store.
      api: 'API-04', method: 'POST', path: '/v1/inventory/stockout-impact',
      permission: 'inventory.availability.read', idempotent: true,
      handler: async (ctx) => {
        const b = ctx.body;
        const rawCurrency = isObj(b) && b['currency'] !== undefined ? b['currency'] : 'INR';
        const currency: CurrencyCode | undefined =
          typeof rawCurrency === 'string' && isCurrencyCode(rawCurrency) ? rawCurrency : undefined;
        const products = isObj(b) ? b['products'] : undefined;
        if (currency === undefined || !Array.isArray(products) || products.length === 0 || !products.every((p) => isStockoutRow(p, currency))) {
          throw apiError(400, {
            code: 'not_readable_as_a_stockout_analysis',
            whatHappened:
              'This payload could not be read as a stockout analysis. Each product needs a productId, the days it was out of stock (no more than the period), the period length, its normal units per day, and a margin per unit in the reporting currency.',
            wasItSaved: 'not_saved',
            nextSafeAction: 'Nothing was computed and nothing was stored. Correct the figures and send it again — this only estimates, it changes no stock.',
          });
        }
        return { status: 200, body: { ...stockoutImpact(products, currency), asAt: deps.now() } };
      },
    },
  ];
}
