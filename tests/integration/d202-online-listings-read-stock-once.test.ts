import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { apiHarness, type ApiHarness } from '../support/api-harness';
import { SqlIdempotencyStore } from '../../services/kernel/src/index';
import { pgPoolClient } from '../../packages/persistence/src/pg-client';
import { InMemoryEventStore, SqlEventStore, type EventStore } from '../../packages/persistence/src/event-store';
import { runMigrations } from '../../packages/persistence/src/migrations';
import { STREAM, streamName, productMasterAdapter } from '../../services/api/src/adapters';
import { onlineStoreDepsOf } from '../../services/api/src/r4-online-adapters';
import { hmacSigner } from '../../services/catalogue/src/index';
import { shopDateIn } from '../../packages/calendar/src/shop-clock';
import { seedOnlineShop, listShopOnline, callsFor, OWNER, MANAGER, CUSTOMER, STORE, type ShopCalls } from '../support/online-shop';

/**
 * **D-202 (OB-977) — the Online store's listings read the stock ledger and the product list ONCE, not once per product, and
 * give exactly the same figures — on the real API, in memory and on REAL PostgreSQL.**
 *
 * Found during D-197: with 10,000 products `GET /v1/online-store/listings` took 10–11 s, because head office's listing facts
 * for each product read every stock movement (twice: the other-seller check and the dated batches) and the whole product
 * master (twice: the product and its tobacco mark). Now the register's two lists (the owner's Online store screen and the
 * customer's listing) read every product's facts in one pass. Proved here:
 *   1. the facts read in one pass are, product by product, EXACTLY the facts read one at a time (best-before from the
 *      earliest dated batch on hand, the other seller of a concession item, the department's food mark, the tobacco mark);
 *      and the two lists say what they said before (a listed item, a concession item refused, a tobacco item refused);
 *   2. the number of reads of the stock ledger and of the product master does not grow with the number of products.
 */

const DATABASE_URL = process.env['DATABASE_URL'];
let pool: Pool | undefined;
beforeAll(async () => {
  if (DATABASE_URL === undefined) return;
  pool = new Pool({ connectionString: DATABASE_URL, max: 6, options: '-c app.tenant_id=*' });
  const dir = 'db/migrations';
  await runMigrations(pgPoolClient(pool), readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') })));
});
afterAll(async () => { await pool?.end(); });

/** Counts each stream read, by stream — every other call goes straight through. */
function counting(store: EventStore): { store: EventStore; reads: Map<string, number> } {
  const reads = new Map<string, number>();
  const proxy = new Proxy(store, {
    get(target, prop) {
      const v = Reflect.get(target, prop, target) as unknown;
      if (typeof v !== 'function') return v;
      if (prop === 'readStream') {
        return (tenantId: string, stream: string, ...rest: unknown[]) => {
          reads.set(stream, (reads.get(stream) ?? 0) + 1);
          return (v as (...a: unknown[]) => unknown).call(target, tenantId, stream, ...rest);
        };
      }
      return (v as (...a: unknown[]) => unknown).bind(target);
    },
  });
  return { store: proxy, reads };
}

const backings: { name: string; base: () => EventStore; harness: (store: EventStore) => ApiHarness }[] = [
  { name: 'the in-memory event store', base: () => new InMemoryEventStore(), harness: (store) => apiHarness({ store }) },
];
if (DATABASE_URL !== undefined) {
  backings.push({
    name: 'real PostgreSQL',
    base: () => new SqlEventStore(pgPoolClient(pool!)),
    harness: (store) => apiHarness({ store, idempotency: new SqlIdempotencyStore(pgPoolClient(pool!)) }),
  });
}

const PRODUCTS = streamName(STREAM.catalogue, 'products');
const today = (): string => shopDateIn(new Date().toISOString());

/** The online shop (MILK, BROOM listed; SAREE a concession's), a tobacco item, a second milk batch, and `extra` more items. */
async function seed(h: ApiHarness, T: string, c: ShopCalls, extra: number): Promise<void> {
  const { ok, req } = c;
  await seedOnlineShop(h, T, c);
  await listShopOnline(c);
  const arrived = new Date(Date.now() - 3_600_000).toISOString();
  // A second milk batch with an EARLIER date: the listing's best-before is the earliest dated batch on hand.
  await ok(req('POST', '/v1/inventory/movements', { movementId: 'rx-milk-2', productId: 'MILK', locationId: STORE, kind: 'received', quantityMinor: 5, uom: 'ea', occurredAt: arrived, enteredBy: OWNER, batchId: 'M-02', expiry: '2098-06-30', unitCostMinor: 40_00 }), 'receive MILK batch 2');
  // A cigarette pack, priced for the store (the till sells it, behind the counter).
  await ok(req('POST', '/v1/catalogue/tax-classes/2402/rates/2017-07-01', { rateBps: 2_800 }), 'tax 2402');
  // On the master directly, as the B15 test does (the route's warning-picture check is not what is proved here).
  await productMasterAdapter({ store: h.store, now: () => new Date().toISOString() }).publish(T, {
    productId: 'CIG', tenantId: T, sku: 'CIG-10', name: 'Synthetic cigarettes 10s', baseUom: 'ea', primaryCategoryId: 'household', taxClass: '2402', lifecycle: 'active',
    mrpHistory: [{ value: { minor: 200_00, currency: 'INR' }, effectiveFrom: '2026-01-01' }], safety: { tobacco: true, minimumAge: 18, packMinimumMinor: 1, countryOfOrigin: 'India' },
    // B16: a (synthetic) warning picture in force and a named person's confirmation — so the pack carries it, as a till sells it.
    tobaccoWarning: {
      images: [{ imageId: 'W-1', effectiveFrom: '2020-01-01', notifiedOn: '2019-12-01', reference: 'synthetic notification', evidenceRef: 'doc-synthetic-1', recordedBy: OWNER, recordedAt: '2020-01-01T00:00:00.000Z' }],
      confirmations: [{ imageId: 'W-1', confirmedBy: MANAGER, confirmedByName: 'Synthetic manager', confirmedAt: '2020-01-02T00:00:00.000Z', evidenceRef: 'doc-synthetic-2' }],
    },
  }, 'test');
  await ok(req('POST', '/v1/prices/list/CIG/entries/e1', { scope: 'store', scopeRef: STORE, priceMinor: 180_00, mrpMinor: 200_00, costMinor: 1, marginFloorBps: 0, currency: 'INR', effectiveFrom: today() }), 'price CIG');
  for (let i = 1; i <= extra; i += 1) {
    const id = `X${String(i).padStart(3, '0')}`;
    await ok(req('POST', `/v1/catalogue/products/${id}/publish`, {
      product: { sku: `SKU-${id}`, name: `Synthetic item ${id}`, baseUom: 'ea', primaryCategoryId: 'dairy', taxClass: '0401', lifecycle: 'active', mrpHistory: [{ value: { minor: 50_00, currency: 'INR' }, effectiveFrom: '2026-01-01' }], safety: { allergens: ['milk'], countryOfOrigin: 'India' } },
      categories: [{ categoryId: 'dairy', name: 'Dairy', parentId: null, regulated: ['food'] }],
    }), `publish ${id}`);
    await ok(req('POST', `/v1/prices/list/${id}/entries/e1`, { scope: 'store', scopeRef: STORE, priceMinor: 40_00, mrpMinor: 50_00, costMinor: 1, marginFloorBps: 0, currency: 'INR', effectiveFrom: today() }), `price ${id}`);
    await ok(req('POST', '/v1/inventory/movements', { movementId: `rx-${id}`, productId: id, locationId: STORE, kind: 'received', quantityMinor: 4, uom: 'ea', occurredAt: arrived, enteredBy: OWNER, batchId: `B-${id}`, expiry: `2099-0${1 + (i % 9)}-15`, unitCostMinor: 30_00 }), `receive ${id}`);
  }
  await ok(req('POST', '/v1/catalogue/pack', { storeId: STORE, asOf: today() }), 'pack again');
}

type Row = { productId: string; name: string; listed: boolean; publishable: boolean; refusal?: string; missing?: string[]; lines: { field: string; value: string }[] };

describe.each(backings)('D-202 — the Online store reads stock once, with the same figures — on $name', ({ base, harness }) => {
  it('the facts read in one pass equal the facts read one product at a time, and the two lists say what they said', async () => {
    const h = harness(base());
    const T = randomUUID();
    const c = callsFor(() => h, T);
    await seed(h, T, c, 12);
    const deps = onlineStoreDepsOf({ store: h.store, now: () => new Date().toISOString(), signer: hmacSigner(randomBytes(16).toString('hex')) });
    const products = await deps.catalogueProducts(T);
    expect(products).toEqual(expect.arrayContaining(['MILK', 'BROOM', 'SAREE', 'CIG', 'X001', 'X012']));
    const all = await deps.allListingFacts!(T);
    const tobacco = await deps.tobaccoProducts!(T);
    expect([...all.keys()].sort()).toEqual([...products].sort());
    for (const p of products) {
      expect(all.get(p), p).toEqual(await deps.listingFacts(T, p));
      expect(tobacco.has(p), p).toBe(await deps.isTobacco!(T, p));
    }
    // The figures themselves (not only "the same as one at a time").
    expect(all.get('MILK')).toMatchObject({ bestBefore: '2098-06-30', carriesDate: true, countryOfOrigin: 'India', seller: { own: true } });
    expect(all.get('SAREE')).toMatchObject({ seller: { own: false, sellerId: 'silks-counter' } });
    expect(all.get('X007')).toMatchObject({ bestBefore: '2099-08-15', carriesDate: true });
    expect([...tobacco]).toEqual(['CIG']);

    // The owner's list: MILK and BROOM listed, SAREE refused as another seller's, CIG refused as tobacco.
    const listings = (await c.ok(c.req('GET', '/v1/online-store/listings'), 'listings')).body as { listings: Row[]; count: number; listedCount: number };
    expect(listings.count).toBe(products.length);
    expect(listings.listings.map((r) => r.productId)).toEqual(products);
    expect(listings.listedCount).toBe(2);
    const row = (id: string): Row => listings.listings.find((r) => r.productId === id)!;
    expect(row('MILK')).toMatchObject({ listed: true, publishable: true });
    expect(row('MILK').lines).toEqual(expect.arrayContaining([expect.objectContaining({ value: expect.stringContaining('2098-06-30') })]));
    expect(row('SAREE')).toMatchObject({ listed: false, publishable: false, refusal: "other seller's goods: not sold online" });
    expect(row('CIG')).toMatchObject({ listed: false, publishable: false, missing: [], lines: [] });
    expect(row('CIG').refusal).toMatch(/^The online store cannot name a tobacco product \(CIG\)/);
    expect(row('X003')).toMatchObject({ listed: false, publishable: true });

    // The customer's list: tobacco never shown; MILK and BROOM sold online; SAREE not, in Lane 2's words.
    const shop = (await c.ok(c.req('GET', '/v1/storefront/listing', undefined, CUSTOMER), 'storefront')).body as { products: { productId: string; soldOnline: boolean; notOnline?: string }[] };
    expect(shop.products.map((p) => p.productId)).toEqual(products.filter((p) => p !== 'CIG'));
    expect(shop.products.filter((p) => p.soldOnline).map((p) => p.productId).sort()).toEqual(['BROOM', 'MILK']);
    expect(shop.products.find((p) => p.productId === 'SAREE')?.notOnline).toBe("other seller's goods: not sold online");
    expect(shop.products.find((p) => p.productId === 'X003')?.notOnline).toBe('not published online yet');
  }, 300_000);

  it('the stock ledger and the product master are read the same number of times for 10 or 40 more products', async () => {
    type Reads = { inventory: number; products: number };
    const readsFor = async (extra: number): Promise<{ owner: Reads; customer: Reads }> => {
      const counted = counting(base());
      const h = harness(counted.store);
      const T = randomUUID();
      const c = callsFor(() => h, T);
      await seed(h, T, c, extra);
      const readsOf = async (path: string, who: string): Promise<Reads> => {
        counted.reads.clear();
        await c.ok(c.req('GET', path, undefined, who), path);
        return { inventory: counted.reads.get(STREAM.inventory) ?? 0, products: counted.reads.get(PRODUCTS) ?? 0 };
      };
      return { owner: await readsOf('/v1/online-store/listings', OWNER), customer: await readsOf('/v1/storefront/listing', CUSTOMER) };
    };
    const few = await readsFor(10);
    const many = await readsFor(40);
    expect(many, 'the reads do not grow with the number of products').toEqual(few);
    for (const r of [few.owner, few.customer]) {
      expect(r.inventory, 'the stock ledger is read a handful of times, not once per product').toBeLessThanOrEqual(3);
      expect(r.products, 'the product master is read a handful of times, not once per product').toBeLessThanOrEqual(3);
    }
  }, 600_000);
});
