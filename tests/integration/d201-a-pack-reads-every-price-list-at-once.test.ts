import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgPoolClient } from '../../packages/persistence/src/pg-client';
import { InMemoryEventStore, SqlEventStore, readEachStream, type EventStore, type PersistedEvent } from '../../packages/persistence/src/event-store';
import { InMemorySubjectKeyStore, isSealed } from '../../packages/persistence/src/personal-data';
import { runMigrations } from '../../packages/persistence/src/migrations';
import { makeEvent } from '../../packages/contracts/src/event';
import { money } from '../../packages/contracts/src/money';
import { cataloguePreviewAdapter, personalDataStore, priceListAdapter, productMasterAdapter, taxClassAdapter } from '../../services/api/src/adapters';
import { assembleCatalogueSnapshot } from '../../services/catalogue/src/catalogue-preview';
import type { PriceEntry } from '../../packages/price-list/src/price-list';

/**
 * **D-201 · OB-976 — a pack reads every product's price list in one go, and reads exactly what it read one by one.**
 *
 * Each product keeps its own price-list stream. A pack built for a store asked the database once for each product — 10,000
 * products, 10,000 questions on every price saved that day (each such save sends the pack to the tills, OB-806 A). The
 * store now answers several streams at once (`readStreams`, one statement on PostgreSQL); a store without it is asked stream
 * by stream (`readEachStream`). Proved here, in memory and on real PostgreSQL: the answer is, stream for stream, what
 * `readStream` gives (order, type, a stream with nothing in it, a name given twice, personal text opened as before); and the
 * pack built from the one read is the pack built product by product.
 */

const DATABASE_URL = process.env['DATABASE_URL'];
let pool: Pool | undefined;
beforeAll(async () => {
  if (DATABASE_URL === undefined) return;
  pool = new Pool({ connectionString: DATABASE_URL, max: 4, options: '-c app.tenant_id=*' });
  const dir = 'db/migrations';
  await runMigrations(pgPoolClient(pool), readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') })));
});
afterAll(async () => { await pool?.end(); });
const backings: { name: string; store: () => EventStore }[] = [{ name: 'the in-memory event store', store: () => new InMemoryEventStore() }];
if (DATABASE_URL !== undefined) backings.push({ name: 'real PostgreSQL', store: () => new SqlEventStore(pgPoolClient(pool!)) });

const AT = '2026-12-01T06:00:00.000Z';
const NOW = () => '2026-12-11T06:00:00.000Z';
const ev = (id: string, type: string, payload: object) => makeEvent({ id, type, occurredAt: AT, idempotencyKey: id, source: 'test', payload });
const strip = (rs: readonly PersistedEvent[]) => rs.map((r) => ({ seq: r.seq, stream: r.stream, id: r.event.id, type: r.event.type, payload: r.event.payload }));

describe.each(backings)('D-201: several streams read at once — on $name', ({ store: make }) => {
  it('each stream is exactly what readStream gives it — order, type, an empty stream, a name given twice', async () => {
    const store = make();
    const T = randomUUID();
    await store.registerTenant(T, 'test');
    // Interleaved across three streams, two types.
    for (let i = 0; i < 30; i += 1) {
      const stream = `pricing\u001flist\u001fp${i % 3}`;
      await store.append(T, stream, ev(`e${i}`, i % 4 === 0 ? 'Other' : 'PriceListEntryPublished', { n: i }));
    }
    const names = ['pricing\u001flist\u001fp2', 'pricing\u001flist\u001fp0', 'pricing\u001flist\u001fnothing', 'pricing\u001flist\u001fp0', 'pricing\u001flist\u001fp1'];
    for (const opts of [undefined, { type: 'PriceListEntryPublished' }, { type: 'Other' }]) {
      const many = await store.readStreams!(T, names, opts);
      const each = await readEachStream({ ...store, readStreams: undefined, readStream: (t, s, o) => store.readStream(t, s, o) } as EventStore, T, names, opts);
      expect([...many.keys()].sort()).toEqual([...new Set(names)].sort());
      for (const name of new Set(names)) {
        const one = await store.readStream(T, name, opts);
        expect(strip(many.get(name)!)).toEqual(strip(one));
        expect(strip(each.get(name)!)).toEqual(strip(one));
      }
      expect(many.get('pricing\u001flist\u001fnothing')).toEqual([]);
    }
    // Another tenant's streams of the same names are never in the answer.
    const other = randomUUID();
    await store.registerTenant(other, 'test');
    await store.append(other, 'pricing\u001flist\u001fp0', ev(`x-${other}`, 'PriceListEntryPublished', { n: -1 }));
    expect((await store.readStreams!(T, ['pricing\u001flist\u001fp0'])).get('pricing\u001flist\u001fp0')!.every((r) => r.tenantId === T)).toBe(true);
  });

  it('through the personal-data store: sealed text is kept sealed in the ledger and opened in the answer, as readStream opens it', async () => {
    const inner = make();
    const store = personalDataStore(inner, new InMemorySubjectKeyStore());
    const T = randomUUID();
    await store.registerTenant(T, 'test');
    await store.append(T, 'customers\u001fc1', ev(`c-${T}`, 'ConsentRecorded', { customerId: 'c1', evidence: 'otp to +91 98xxxx' }));
    await store.append(T, 'customers\u001fc2', ev(`d-${T}`, 'ConsentRecorded', { customerId: 'c2', evidence: 'signed at the desk' }));
    const inLedger = ((await inner.readStream(T, 'customers\u001fc1'))[0]!.event.payload as { evidence: unknown }).evidence;
    expect(isSealed(inLedger)).toBe(true);
    const many = await store.readStreams!(T, ['customers\u001fc2', 'customers\u001fc1']);
    expect((many.get('customers\u001fc1')![0]!.event.payload as { evidence: string }).evidence).toBe('otp to +91 98xxxx');
    expect((many.get('customers\u001fc2')![0]!.event.payload as { evidence: string }).evidence).toBe('signed at the desk');
    expect(strip(many.get('customers\u001fc1')!)).toEqual(strip(await store.readStream(T, 'customers\u001fc1')));
  });

  it('the pack built from the one read is the pack built product by product', async () => {
    const store = make();
    const T = randomUUID();
    await store.registerTenant(T, 'test');
    const products = productMasterAdapter({ store, now: NOW });
    for (let i = 0; i < 40; i += 1) {
      await products.publish(T, {
        productId: `P${i}`, sku: `SKU-${i}`, name: `Item ${i}`, baseUom: 'ea', primaryCategoryId: 'dairy', taxClass: '0401', lifecycle: 'active',
      } as never, `k${i}`);
    }
    await taxClassAdapter({ store, now: NOW }).setRate(T, '0401', { effectiveFrom: '2017-07-01', rateBps: 500 } as never, 'rate-0401');
    const prices = priceListAdapter({ store, now: NOW });
    const entry = (i: number, n: number): PriceEntry => ({
      id: `e${i}-${n}`, productId: `P${i}`, scope: n === 0 ? 'zone' : 'store', scopeRef: ['Z1', 'S2', 'S1', 'S1'][n]!,
      // A zone price, one for each store from earlier this month, and a later one at S1 that has not started yet.
      price: money(1_000 + i * 10 + n, 'INR'), effectiveFrom: ['2026-12-01', '2026-12-05', '2026-12-01', '2026-12-20'][n]!, effectiveTo: null, status: 'active', version: n + 1,
    });
    // Most products priced, some twice or more, some not at all — entries written interleaved across products.
    for (let n = 0; n < 4; n += 1) for (let i = 0; i < 40; i += 1) if ((i + n) % 5 !== 0) await prices.recordEntry(T, `P${i}`, entry(i, n));
    const deps = cataloguePreviewAdapter({ store, now: NOW });
    expect(deps.priceEntriesOf).toBeDefined();
    const oneByOne = { ...deps, priceEntriesOf: undefined }; // as before D-201: product by product
    for (const storeId of ['S1', 'S2']) {
      const fast = await assembleCatalogueSnapshot(deps, { tenantId: T, storeId, asOf: NOW(), version: 3 });
      const slow = await assembleCatalogueSnapshot(oneByOne, { tenantId: T, storeId, asOf: NOW(), version: 3 });
      expect(fast).toEqual(slow);
      expect(fast.snapshot.products.length).toBeGreaterThan(20);
    }
  });
});
