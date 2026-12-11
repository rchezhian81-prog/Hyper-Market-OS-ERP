import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { apiHarness, type ApiHarness } from '../support/api-harness';
import { STORE_RULES } from '../support/store-rules';
import { shopDateIn } from '../../packages/calendar/src/shop-clock';
import { SqlIdempotencyStore } from '../../services/kernel/src/index';
import { pgPoolClient } from '../../packages/persistence/src/pg-client';
import { SqlEventStore } from '../../packages/persistence/src/event-store';
import { runMigrations } from '../../packages/persistence/src/migrations';

/**
 * **D-201 · OB-976 (owner, 11 Dec 2026, in writing: "A, tell me when merged") — saving a price costs about the same
 * however long the price list already is.**
 *
 * Found during D-197: saving 10,000 prices one at a time through `POST /v1/prices/list/:productId/entries/:entryId` did not
 * finish in 30 minutes. Each price that starts today is sent to the store's tills at once (OB-806 A): head office builds the
 * store's whole signed pack again. That build worked out every product's price by looking through EVERY price entry of the
 * shop (products × entries), and turned each entry's start day into an instant by making a new date formatter each time —
 * so each save cost more than the one before (1,000 products: 18 ms a save for the first 200, 146 ms for the fifth 200).
 *
 * The shop of the store-acceptance browser tests (a branch, its rules, a tax rate) with PRODUCTS products published and
 * received at a cost; then one price a product, each from the shop's today, saved one by one as the owner — every save
 * still sends a new pack to the tills (the same OB-806 A send), with the same checks. THE BOUND: a save among the last 100
 * takes no more than THREE times one among the first 100 (the middle save of each hundred). Before D-201 it was 31 times.
 * Not twice: the pack each save sends grows here from no priced item to 2,000, and building, signing and keeping that
 * larger pack alone about doubles a save (measured 6 → 13 ms in memory, 88 → 132 ms on PostgreSQL) — work every send must
 * do, not the price list being looked through again. The answers are checked too —
 * every save went to the tills, the last pack carries every price — so a save made fast by doing less fails too.
 * In memory, and on real PostgreSQL when DATABASE_URL is set.
 */

const PRODUCTS = 2_000;
const WINDOW = 100;
const DATABASE_URL = process.env['DATABASE_URL'];
let pool: Pool | undefined;
beforeAll(async () => {
  if (DATABASE_URL === undefined) return;
  pool = new Pool({ connectionString: DATABASE_URL, max: 6, options: '-c app.tenant_id=*' });
  const dir = 'db/migrations';
  await runMigrations(pgPoolClient(pool), readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') })));
});
afterAll(async () => { await pool?.end(); });
const backings: { name: string; harness: () => ApiHarness }[] = [{ name: 'the in-memory event store', harness: () => apiHarness() }];
if (DATABASE_URL !== undefined) backings.push({ name: 'real PostgreSQL', harness: () => { const sql = pgPoolClient(pool!); return apiHarness({ store: new SqlEventStore(sql), idempotency: new SqlIdempotencyStore(sql) }); } });

const id = (i: number): string => `P${String(i).padStart(5, '0')}`;

describe.each(backings)('D-201: a price save costs about the same at any list size — on $name', ({ harness }) => {
  it(`${PRODUCTS.toLocaleString('en-IN')} prices saved one by one: the last ${WINDOW} take at most three times the first ${WINDOW}`, async () => {
    const h = harness();
    const T = randomUUID();
    let n = 0;
    const post = (path: string, body: unknown) => h.request({ method: 'POST', path, userId: 'u-owner', tenantId: T, idempotencyKey: `d201-${n++}`, body });
    const ok = async (path: string, body: unknown): Promise<unknown> => {
      const r = await post(path, body);
      if (r.status >= 300) throw new Error(`${path}: ${r.status} ${JSON.stringify(r.body)}`);
      return r.body;
    };
    await h.seedOwner(T, 'u-owner');
    await ok('/v1/org/nodes/C1', { kind: 'company', name: 'SRE Retail' });
    await ok('/v1/org/nodes/S1', { kind: 'branch', name: 'SRE Hyper Market', parentId: 'C1', companyId: 'C1' });
    await ok('/v1/stores/S1/settings', { tradingDayCutoff: '02:00', staleAfterSeconds: 900, countApprovalThresholdMinor: 100_000, handoverToleranceMinor: 5_000, cashVarianceToleranceMinor: 5_000, privacySlaDays: 15, warehouseId: 'S1-BACK' });
    await ok('/v1/stores/S1/rules', STORE_RULES);
    await ok('/v1/catalogue/tax-classes/0401/rates/2017-07-01', { rateBps: 0 });
    const at = new Date(Date.now() - 3_600_000).toISOString();
    for (let i = 1; i <= PRODUCTS; i += 1) {
      await ok(`/v1/catalogue/products/${id(i)}/publish`, {
        product: { sku: `SKU-${i}`, name: `Test item ${i}`, baseUom: 'ea', primaryCategoryId: 'dairy', taxClass: '0401', lifecycle: 'active' },
        categories: [{ categoryId: 'dairy', name: 'Dairy', parentId: null }],
      });
      await ok('/v1/inventory/movements', { movementId: `rcv-${i}`, productId: id(i), locationId: 'S1', kind: 'received', quantityMinor: 10, uom: 'ea', occurredAt: at, enteredBy: 'u-owner', unitCostMinor: 1_000 });
    }

    const today = shopDateIn(new Date().toISOString());
    const took: number[] = [];
    let lastVersion = 0;
    for (let i = 1; i <= PRODUCTS; i += 1) {
      const started = performance.now();
      const r = await post(`/v1/prices/list/${id(i)}/entries/e-${i}`, { scope: 'store', scopeRef: 'S1', priceMinor: 5_000 + (i % 7), mrpMinor: 6_000, costMinor: 1_000, marginFloorBps: 0, currency: 'INR', effectiveFrom: today });
      took.push(performance.now() - started);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      // Every save still goes to the tills at once, as a new signed pack (OB-806 A): nothing was made fast by skipping it.
      const tills = (r.body as { tills?: readonly { sent: boolean; version?: number }[] }).tills;
      expect(tills?.length).toBe(1);
      expect(tills?.[0]?.sent, JSON.stringify(tills)).toBe(true);
      expect(tills![0]!.version).toBeGreaterThan(lastVersion);
      lastVersion = tills![0]!.version!;
    }
    // The last pack carries every price, each as saved.
    const pack = (await h.request({ method: 'GET', path: '/v1/catalogue/pack', userId: 'u-owner', tenantId: T })).body as { snapshot: { version: number; products: { productId: string; unitPriceMinor: number }[] } };
    expect(pack.snapshot.version).toBe(lastVersion);
    expect(pack.snapshot.products.length).toBe(PRODUCTS);
    expect(pack.snapshot.products.every((p) => p.unitPriceMinor === 5_000 + (Number(p.productId.slice(1)) % 7))).toBe(true);

    // The middle save of each hundred: a pause to tidy memory (the in-memory store keeps every pack ever sent) lands on a
    // few saves and is not what a save costs.
    const median = (xs: readonly number[]): number => { const s = [...xs].sort((a, b) => a - b); return (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2; };
    const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
    const first = median(took.slice(0, WINDOW));
    const last = median(took.slice(-WINDOW));
    console.log(`D-201 ${PRODUCTS} saves: first ${WINDOW} ${first.toFixed(1)} ms a save (mean ${mean(took.slice(0, WINDOW)).toFixed(1)}), last ${WINDOW} ${last.toFixed(1)} ms a save (mean ${mean(took.slice(-WINDOW)).toFixed(1)}), all ${(took.reduce((a, b) => a + b, 0) / 1000).toFixed(1)} s`);
    expect(last, `first ${WINDOW}: ${first.toFixed(1)} ms a save; last ${WINDOW}: ${last.toFixed(1)} ms a save`).toBeLessThanOrEqual(3 * first);
  }, 3_600_000);
});
