// Effective-dated price lists (M05-FR-01) — one price truth (P-02) resolved by
// explicit precedence: customer > channel > zone > store base. Prices are
// effective-dated, so a scheduled price activates ONLY on its effective date (a
// future price never activates early), and price entries are append-only — a change
// is a new entry, never an overwrite (§29.1), giving a complete who-changed-what
// history. Resolution is pure and input-determined, so a sale can capture the exact
// entry it referenced and stay on that version even as new prices activate later
// ("in-flight sales keep the version they referenced", §31.1). Only a published
// ('active') entry can apply — a draft or rolled-back entry never does. Composes
// only the Money primitive.

import type { Money } from '../../contracts/src/money';
import { instantOf } from '../../calendar/src/trading-day';
import { DEFAULT_SHOP_CALENDAR } from '../../calendar/src/shop-clock';

/** Price scopes, highest precedence first. */
export type PriceScope = 'customer' | 'channel' | 'zone' | 'store';
const PRECEDENCE: readonly PriceScope[] = ['customer', 'channel', 'zone', 'store'];

export type PriceEntryStatus = 'draft' | 'active' | 'rolled_back';

/** An immutable, effective-dated price entry (append-only — a change is a new one). */
export interface PriceEntry {
  readonly id: string;
  readonly productId: string;
  readonly scope: PriceScope;
  /** The id of the customer / channel / zone / store this entry is for. */
  readonly scopeRef: string;
  readonly price: Money;
  readonly effectiveFrom: string; // ISO-8601 UTC
  /** Open-ended when null/absent. */
  readonly effectiveTo?: string | null;
  readonly status: PriceEntryStatus;
  /** Monotonic version for tie-breaks and for a sale to reference. */
  readonly version: number;
  /**
   * D-20 — the ONE batch this price is for (a markdown on a batch near its use-by). It is charged only when the barcode
   * carries that batch (a GS1 2D code); it never becomes the product's own price. Absent = the product's price.
   */
  readonly batchId?: string;
}

/**
 * D-022 (fix batch 6): one row of the price history as a person reads it — entries that say exactly the same thing (same
 * dates, price, state, scope and batch; only the version differs) are ONE row naming all their versions. The record
 * itself is untouched: every entry is still kept (append-only), this only stops the screen repeating itself.
 */
export interface PriceHistoryRow {
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly price: Money;
  readonly status: PriceEntryStatus;
  readonly scope: PriceScope;
  readonly scopeRef: string;
  readonly batchId?: string;
  /** The newest version of the identical entries. */
  readonly version: number;
  /** Every version this row stands for, oldest first. */
  readonly versions: readonly number[];
}

export function priceHistoryRows(entries: readonly PriceEntry[], productId: string): PriceHistoryRow[] {
  const rows: PriceHistoryRow[] = [];
  const keyOf = (e: PriceEntry): string => JSON.stringify([e.effectiveFrom, e.effectiveTo ?? null, e.price.minor, e.price.currency, e.status, e.scope, e.scopeRef, e.batchId ?? null]);
  const at = new Map<string, number>();
  for (const e of priceHistory(entries, productId)) {
    const key = keyOf(e);
    const i = at.get(key);
    if (i !== undefined) {
      const row = rows[i]!;
      rows[i] = { ...row, version: Math.max(row.version, e.version), versions: [...row.versions, e.version] };
      continue;
    }
    at.set(key, rows.length);
    rows.push({
      effectiveFrom: e.effectiveFrom, effectiveTo: e.effectiveTo ?? null, price: e.price, status: e.status, scope: e.scope, scopeRef: e.scopeRef,
      ...(e.batchId === undefined ? {} : { batchId: e.batchId }), version: e.version, versions: [e.version],
    });
  }
  return rows;
}

/** The context a price is resolved against at a moment in time. */
export interface ResolveContext {
  readonly productId: string;
  readonly at: string; // ISO-8601 UTC evaluation instant
  /** R1c (M01-FR-02): the shop's zone — a date-only effective date starts at the SHOP's midnight. Default: the shop default zone. */
  readonly timeZone?: string;
  readonly storeId: string;
  readonly zoneId?: string;
  readonly channel?: string;
  readonly customerId?: string;
  /** D-20 — resolve the price of THIS batch. Absent = the product's own price; a batch's price never answers for it. */
  readonly batchId?: string;
}

function scopeValue(scope: PriceScope, ctx: ResolveContext): string | undefined {
  switch (scope) {
    case 'customer':
      return ctx.customerId;
    case 'channel':
      return ctx.channel;
    case 'zone':
      return ctx.zoneId;
    case 'store':
      return ctx.storeId;
    default:
      return undefined;
  }
}

/** Published and within its effective window at `at` — a future price is not yet live. */
/**
 * An effective date as an instant. A date alone (YYYY-MM-DD) means the start of that day on the SHOP's clock (R1c ·
 * M01-FR-02) — read as UTC midnight, a price "from today" began only at 05:30 IST. An instant is taken as written.
 */
export function effectiveInstant(value: string, timeZone: string = DEFAULT_SHOP_CALENDAR.timeZone): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return Date.parse(value);
  // D-201: a day's start in a zone never changes, so it is worked out once and remembered (a pack build reads every price's
  // start day, on every price a save sends to the tills). Same answer, an unknown zone still throws; the memory is bounded.
  const key = `${timeZone}\u0000${value}`;
  let at = dayStarts.get(key);
  if (at === undefined) {
    at = Date.parse(instantOf(`${value}T00:00`, timeZone));
    if (dayStarts.size >= DAY_STARTS_KEPT) dayStarts.clear();
    dayStarts.set(key, at);
  }
  return at;
}
/** D-201: the start instant of each (zone, day) already worked out — at most this many kept, then begun afresh. */
const DAY_STARTS_KEPT = 20_000;
const dayStarts = new Map<string, number>();

function isEffective(entry: PriceEntry, at: string, timeZone: string = DEFAULT_SHOP_CALENDAR.timeZone): boolean {
  if (entry.status !== 'active') return false;
  const t = Date.parse(at);
  const from = effectiveInstant(entry.effectiveFrom, timeZone);
  if (Number.isNaN(t) || Number.isNaN(from)) return false;
  if (t < from) return false;
  if (entry.effectiveTo !== undefined && entry.effectiveTo !== null) {
    const to = effectiveInstant(entry.effectiveTo, timeZone);
    if (Number.isNaN(to) || t > to) return false;
  }
  return true;
}

/**
 * Resolve the effective price entry for a product in a context. Walks the
 * precedence order (customer > channel > zone > store) and returns the winning
 * entry at the highest-precedence scope that has a match; within a scope, the most
 * recently effective entry wins (ties broken by version, then id) — the explicit
 * precedence for overlapping prices. Returns null when no price applies. The
 * returned entry carries its id/version, so a caller can lock the sale to it.
 */
export function resolvePrice(
  entries: readonly PriceEntry[],
  ctx: ResolveContext,
): PriceEntry | null {
  for (const scope of PRECEDENCE) {
    const ref = scopeValue(scope, ctx);
    if (ref === undefined) continue;
    const candidates = entries.filter(
      (e) =>
        e.productId === ctx.productId &&
        e.scope === scope &&
        e.scopeRef === ref &&
        (e.batchId ?? null) === (ctx.batchId ?? null) &&
        isEffective(e, ctx.at, ctx.timeZone),
    );
    if (candidates.length === 0) continue;
    candidates.sort((a, b) => {
      const byFrom = Date.parse(b.effectiveFrom) - Date.parse(a.effectiveFrom);
      if (byFrom !== 0) return byFrom;
      if (b.version !== a.version) return b.version - a.version;
      return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
    });
    return candidates[0] ?? null;
  }
  return null;
}

/**
 * The full, chronological price history for a product (every entry, any status) —
 * the append-only who-changed-what record (M05-FR-01 audit). Sorted by effective
 * date, then version.
 */
export function priceHistory(entries: readonly PriceEntry[], productId: string): PriceEntry[] {
  return entries
    .filter((e) => e.productId === productId)
    .sort((a, b) => {
      const byFrom = Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom);
      if (byFrom !== 0) return byFrom;
      return a.version - b.version;
    });
}
