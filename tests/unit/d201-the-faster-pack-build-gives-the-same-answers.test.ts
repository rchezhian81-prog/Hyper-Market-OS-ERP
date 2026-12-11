import { describe, it, expect } from 'vitest';
import { buildCatalogueSnapshot, type MasterProduct, type BuildSnapshotInput } from '../../packages/catalogue/src/index';
import { money } from '../../packages/contracts/src/money';
import { resolvePrice, effectiveInstant, type PriceEntry } from '../../packages/price-list/src/price-list';
import { instantOf, wallClockIn } from '../../packages/calendar/src/trading-day';

/**
 * **D-201 · OB-976 — the faster pack build gives exactly the answers it gave before.**
 *
 * Saving a price that starts today sends the store's whole signed pack to the tills (OB-806 A). Three things made that
 * build slower with every price saved, and each was changed only in HOW it works out the answer:
 *  1. the build looked through every price entry of the shop for every product — now each product is handed its own
 *     entries (`resolvePrice` keeps only the product's entries anyway, in the order given);
 *  2. a day's start in the shop's zone was worked out afresh for every entry, every time — now remembered;
 *  3. a new date formatter was made for every reading of a zone's clock — now one per zone, reused.
 * Each is checked here against the plain way, over many seeded random price lists.
 */

/** A small seeded generator, so a failure can be replayed. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1_664_525 + 1_013_904_223) >>> 0; return s / 2 ** 32; };
}
const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

const DAYS = ['2026-07-30', '2026-08-01', '2026-08-02', '2026-08-03', '2026-08-02T00:30:00Z', '2026-08-01T18:29:00Z', '2026-08-01T18:31:00Z'];
function randomShop(seed: number): BuildSnapshotInput {
  const r = rng(seed);
  const productIds = Array.from({ length: 30 }, (_, i) => `p${i}`);
  const priceEntries: PriceEntry[] = Array.from({ length: 300 }, (_, i) => {
    const batch = r() < 0.15 ? pick(r, ['B1', 'B2']) : undefined;
    return {
      id: `e${i}`, productId: pick(r, productIds), scope: pick(r, ['store', 'zone', 'channel', 'customer'] as const),
      scopeRef: pick(r, ['store-1', 'store-2', 'zone-1', 'pos', 'online', 'c1']), price: money(100 + Math.floor(r() * 900), 'INR'),
      effectiveFrom: pick(r, DAYS), effectiveTo: r() < 0.2 ? pick(r, DAYS) : null,
      status: pick(r, ['active', 'active', 'active', 'draft', 'rolled_back'] as const), version: 1 + Math.floor(r() * 3),
      ...(batch === undefined ? {} : { batchId: batch }),
    };
  });
  const products: MasterProduct[] = productIds.map((productId, i) => ({
    productId, sku: `SKU${i}`, name: `Item ${i}`, baseUom: 'ea', taxClassId: i % 9 === 0 ? 'none' : 'gst18', status: 'active',
    ...(i % 4 === 0 ? { mrpMinor: 500 } : {}),
  }));
  return {
    scope: { tenantId: 't1', storeId: pick(r, ['store-1', 'store-2']), zoneId: 'zone-1', channel: pick(r, ['pos', 'online']) },
    version: 7, asOf: pick(r, ['2026-08-02T06:00:00Z', '2026-08-01T18:30:00Z', '2026-08-03T12:00:00Z']), products,
    barcodes: productIds.map((productId, i) => ({ code: `890${i}`, productId, kind: 'standard' as const })),
    priceEntries, taxClasses: { gst18: 1800 },
  };
}

/** The build as it was: every product resolved against every entry of the shop. */
function resolvedTheOldWay(input: BuildSnapshotInput, productId: string, batchId?: string): PriceEntry | null {
  return resolvePrice(input.priceEntries, {
    productId, at: input.asOf, storeId: input.scope.storeId, zoneId: input.scope.zoneId, channel: input.scope.channel, ...(batchId === undefined ? {} : { batchId }),
  });
}

describe('D-201: the faster pack build gives the same answers', () => {
  it('each product\'s price and batch prices are the ones resolved against every entry of the shop (200 random shops)', () => {
    let priced = 0;
    for (let seed = 1; seed <= 200; seed += 1) {
      const input = randomShop(seed);
      const built = buildCatalogueSnapshot(input);
      for (const p of input.products) {
        const old = resolvedTheOldWay(input, p.productId);
        const inPack = built.snapshot.products.find((x) => x.productId === p.productId);
        const excluded = built.excluded.find((x) => x.productId === p.productId);
        if (p.taxClassId === 'none') { expect(excluded?.reason).toBe('no_tax_class'); continue; }
        if (old === null) { expect(excluded?.reason).toBe('no_price'); continue; }
        if (p.mrpMinor !== undefined && old.price.minor > p.mrpMinor) { expect(excluded?.reason).toBe('price_above_mrp'); continue; }
        expect(inPack?.unitPriceMinor, `seed ${seed} ${p.productId}`).toBe(old.price.minor);
        priced += 1;
        const batches = ['B1', 'B2'].flatMap((b) => {
          const hasEntry = input.priceEntries.some((e) => e.productId === p.productId && e.batchId === b);
          const e = hasEntry ? resolvedTheOldWay(input, p.productId, b) : null;
          return e === null || (p.mrpMinor !== undefined && e.price.minor > p.mrpMinor) ? [] : [{ batchId: b, unitPriceMinor: e.price.minor }];
        });
        expect(inPack?.batchPrices ?? [], `seed ${seed} ${p.productId} batches`).toEqual(batches);
      }
      // Built twice from the same inputs, the same snapshot (rebuildable, auditable).
      expect(buildCatalogueSnapshot(input)).toEqual(built);
    }
    expect(priced).toBeGreaterThan(500); // the random shops really priced things
  });

  it('a day\'s start in a zone, remembered, is the one worked out afresh — for many days, past the memory\'s size', () => {
    const zones = ['Asia/Kolkata', 'Europe/London', 'America/New_York', 'Australia/Lord_Howe'];
    const start = Date.parse('2020-01-01T00:00:00Z');
    for (let i = 0; i < 25_000; i += 7) {
      const day = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
      const zone = zones[i % zones.length]!;
      const fresh = Date.parse(instantOf(`${day}T00:00`, zone));
      expect(effectiveInstant(day, zone)).toBe(fresh);
      expect(effectiveInstant(day, zone)).toBe(fresh); // and again, from memory
    }
    // An instant is still taken as written; an unreadable value is still not a number.
    expect(effectiveInstant('2026-08-01T18:31:00Z', 'Asia/Kolkata')).toBe(Date.parse('2026-08-01T18:31:00Z'));
    expect(effectiveInstant('not a date', 'Asia/Kolkata')).toBeNaN();
  });

  it('a zone\'s clock read with the kept formatter reads as a fresh one; an unknown zone is refused every time', () => {
    const fresh = (iso: string, timeZone: string): string => {
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
      const part = (t: string): string => parts.find((p) => p.type === t)?.value ?? '';
      return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
    };
    for (const zone of ['Asia/Kolkata', 'Europe/London', 'America/New_York', 'UTC']) {
      for (const iso of ['2026-03-29T00:59:00Z', '2026-03-29T01:00:00Z', '2026-11-01T05:30:00Z', '2026-12-31T18:29:59Z', '2026-12-31T18:30:00Z']) {
        expect(wallClockIn(iso, zone)).toBe(fresh(iso, zone));
      }
    }
    expect(() => wallClockIn('2026-08-01T00:00:00Z', 'Not/AZone')).toThrow(RangeError);
    expect(() => wallClockIn('2026-08-01T00:00:00Z', 'Not/AZone')).toThrow(RangeError);
    expect(() => wallClockIn('nonsense', 'Asia/Kolkata')).toThrow(RangeError);
  });
});
