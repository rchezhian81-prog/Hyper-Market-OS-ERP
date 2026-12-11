import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser } from 'playwright-core';
import { startOfficeShop, PEOPLE, S1, type OfficeShop } from './lib/office-shop';
import { shopDateIn } from '../../packages/calendar/src/shop-clock';

/**
 * **D-202 (OB-977) — the Online store screen opens within 3 s in the 10,000-item shop.**
 *
 * Found during D-197 (outside audit 11 Dec 2026, item 8): with 10,000 products the Online store took 10–11 s to open, because
 * head office read every stock movement (twice) and the whole product list (twice) once for EACH listing. The same shop as
 * the D-197 test (`audit11-long-product-lists-open-fast.e2e.ts`): the REAL head office (every route as in production, in
 * memory) holds 10,000 products, each with a barcode and stock (1,200 of them below zero), every tenth one priced for the
 * store; the REAL store computer serves the page. The owner opens Online store at a desk (1280 px):
 *   - it is usable within 3 s — the first listings are drawn and the page answers;
 *   - it shows the same figures head office gives (the count of listings, each listing's state and what it misses);
 *   - a listing far down the list is reached by the list's own search, with its state and refusal.
 * Synthetic data only. Without a browser it SKIPS. `D202_ITEMS` sets the count (default 10,000); `D202_FIGURES` names a file
 * the measured figures are appended to (before/after evidence).
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const HAVE_BROWSER = existsSync(CHROMIUM);
const N = Number(process.env['D202_ITEMS'] ?? 10_000);
const NEGATIVE = Math.min(1_200, Math.floor(N / 8));
const FIGURES = process.env['D202_FIGURES'];
const USABLE_MS = 3_000;
const WAIT = 180_000; // how long the page is given before it is called unusable (the measured time is what is asserted)

const id = (i: number): string => `P${String(i).padStart(5, '0')}`;
const nameOf = (i: number): string => `Test item ${String(i).padStart(5, '0')}`;
const barcodeOf = (i: number): string => `29${String(i).padStart(11, '0')}`;
const FAR = Math.min(9_870, N - (N % 10)); // a priced item far down the list — never on the first page
const SHOTS = process.env['D202_SHOTS']; // a folder for pictures of the screen (English and Tamil), when set
const note = (line: string): void => { if (FIGURES !== undefined) appendFileSync(FIGURES, `${line}\n`); };

type Listing = { productId: string; name: string; listed: boolean; publishable: boolean; refusal?: string; missing?: string[] };

describe.skipIf(!HAVE_BROWSER)(`D-202 — the Online store opens fast with ${N.toLocaleString('en-IN')} items`, () => {
  let browser: Browser;
  let shop: OfficeShop;

  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    const started = Date.now();
    shop = await startOfficeShop(browser, {
      seed: async (ok) => {
        const at = new Date(Date.now() - 3_600_000).toISOString();
        const today = shopDateIn(new Date().toISOString());
        for (let i = 1; i <= N; i += 1) {
          await ok(`/v1/catalogue/products/${id(i)}/publish`, PEOPLE.owner, {
            product: { sku: `SKU-${String(i).padStart(5, '0')}`, name: nameOf(i), baseUom: 'ea', primaryCategoryId: 'dairy', taxClass: '0401', lifecycle: 'active' },
            categories: [{ categoryId: 'dairy', name: 'Dairy', parentId: null }],
          });
          await ok(`/v1/catalogue/products/${id(i)}/barcodes/${barcodeOf(i)}`, PEOPLE.owner, { kind: 'internal' });
          // As in the D-197 shop: every tenth item has a store price from today (prices are saved one at a time — slow).
          if (i % 10 === 0) await ok(`/v1/prices/list/${id(i)}/entries/e-${i}`, PEOPLE.owner, { scope: 'store', scopeRef: S1, priceMinor: 5_000, mrpMinor: 6_000, costMinor: 1_000, marginFloorBps: 0, currency: 'INR', effectiveFrom: today });
          await ok('/v1/inventory/movements', PEOPLE.owner, { movementId: `rcv-${i}`, productId: id(i), locationId: 'S1', kind: 'received', quantityMinor: 10 + (i % 7), uom: 'ea', occurredAt: at, enteredBy: PEOPLE.owner, unitCostMinor: 1_000 });
          if (i % 8 === 0 && i / 8 <= NEGATIVE) {
            await ok('/v1/inventory/movements', PEOPLE.owner, { movementId: `sold-${i}`, productId: id(i), locationId: 'S1', kind: 'sold', quantityMinor: 20 + (i % 13), uom: 'ea', occurredAt: at, enteredBy: 'u-till' });
          }
        }
        // The pack the online store lists from: every priced item.
        await ok('/v1/catalogue/pack', PEOPLE.owner, { storeId: S1, asOf: today });
      },
    });
    note(`seeded ${N} products (${NEGATIVE} below zero) in ${Math.round((Date.now() - started) / 1000)} s`);
  }, 3_600_000);
  afterAll(async () => { await browser?.close(); await shop?.stop(); });

  it('Online store: usable within 3 s, with head office\'s figures; a listing far down the list is reached by its search', async () => {
    const { context, page, errors } = await shop.asPerson(PEOPLE.owner, { viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(WAIT);
    try {
      const started = Date.now();
      await page.goto(`${shop.base}/online-store`, { waitUntil: 'commit', timeout: WAIT });
      await page.locator('#listings [data-product]').first().waitFor({ state: 'visible', timeout: WAIT });
      await page.evaluate(() => new Promise((r) => { setTimeout(r, 0); }));
      const ms = Date.now() - started;
      note(`/online-store  usable in ${ms} ms`);
      expect(ms, 'Online store is usable within 3 s').toBeLessThan(USABLE_MS);

      // The same figures head office gives, read straight from its route.
      const t0 = Date.now();
      const api = await shop.h.request({ method: 'GET', path: '/v1/online-store/listings', userId: PEOPLE.owner, tenantId: shop.tenantId });
      note(`GET /v1/online-store/listings  answered in ${Date.now() - t0} ms`);
      expect(api.status).toBe(200);
      const body = api.body as { listings: Listing[]; count: number; listedCount: number };
      expect(body.count, 'every priced item is a listing').toBe(Math.floor(N / 10));
      expect(await page.textContent('#listings-count')).toContain(`of ${body.count.toLocaleString('en-IN')}`);
      const far = body.listings.find((l) => l.productId === id(FAR))!;
      // No shop details are set: every listing is refused naming the first missing detail (the same words on the page).
      expect(far).toMatchObject({ name: nameOf(FAR), listed: false, publishable: false });
      expect(far.refusal).toMatch(/^online listing incomplete: /);

      // The far listing is not on the first page; the list's own search reaches it, with its state and refusal.
      expect(await page.locator(`#listings [data-product="${id(FAR)}"]`).count()).toBe(0);
      await page.fill('#listings-search', nameOf(FAR));
      const row = page.locator(`#listings [data-product="${id(FAR)}"]`);
      await row.waitFor({ timeout: 10_000 });
      const said = (await row.textContent()) ?? '';
      expect(said).toContain(nameOf(FAR));
      expect(said).toContain(far.refusal!);
      if (SHOTS !== undefined) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, 'online-store-en.png'), fullPage: true }); }
      // In Tamil the same listing, with head office's same refusal.
      await page.click('#lang');
      await page.waitForFunction(() => (globalThis as unknown as { document: { documentElement: { lang: string } } }).document.documentElement.lang === 'ta');
      await row.waitFor({ timeout: 10_000 });
      expect((await row.textContent()) ?? '').toContain(far.refusal!);
      if (SHOTS !== undefined) await page.screenshot({ path: join(SHOTS, 'online-store-ta.png'), fullPage: true });
      expect(errors).toEqual([]);
    } finally { await context.close(); }
  }, 900_000);
});
