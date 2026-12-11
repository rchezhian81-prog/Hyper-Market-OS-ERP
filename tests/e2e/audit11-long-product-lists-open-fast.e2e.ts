import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync } from 'node:fs';
import { appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startOfficeShop, PEOPLE, S1, type OfficeShop } from './lib/office-shop';
import { shopDateIn } from '../../packages/calendar/src/shop-clock';

/**
 * **Outside audit 11 Dec 2026, item 8 (D-197, OB-974) — long product lists open fast with 10,000 items.**
 *
 * The audit opened Products (Items tab) and Stock health with 3,000 products: Products drew every item on one page
 * (461,118 elements, 7.8 million px tall) and Stock health took 25.7 s to open. Here the REAL head office (every route as in
 * production, in memory) holds 10,000 products, each with a barcode and stock (and 1,200 of them below zero, which Stock
 * health lists), and the REAL store computer serves the pages. The owner opens each at a desk (1280 px), as he would:
 *   - each is usable within 3 s — its first rows are on the screen and the page answers;
 *   - each page holds a bounded number of elements (under 5,000) — one page of the list, never all 10,000 rows;
 *   - "Find an item" on Products finds an item that is NOT on the first page — by its name and by its barcode — and opens it;
 *   - Stock health pages its list too, and the last line below zero is reached with Next / its search.
 * Synthetic data only. Without a browser it SKIPS. `AUDIT11_ITEMS` sets the count (default 10,000); `AUDIT11_FIGURES`
 * names a file the measured figures are appended to (before/after evidence); `AUDIT11_SHOTS` names a folder for pictures.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const HAVE_BROWSER = existsSync(CHROMIUM);
const N = Number(process.env['AUDIT11_ITEMS'] ?? 10_000);
const NEGATIVE = Math.min(1_200, Math.floor(N / 8));
const FIGURES = process.env['AUDIT11_FIGURES'];
const SHOTS = process.env['AUDIT11_SHOTS']; // a folder: pictures of the paged screens (desk 1280 English and Tamil, phone 360)
const USABLE_MS = 3_000;
const MAX_ELEMENTS = 5_000;
const WAIT = 180_000; // how long the page is given before it is called unusable (the measured time is what is asserted)

const id = (i: number): string => `P${String(i).padStart(5, '0')}`;
const nameOf = (i: number): string => `Test item ${String(i).padStart(5, '0')}`;
const barcodeOf = (i: number): string => `29${String(i).padStart(11, '0')}`; // 13 digits, distinct per item (an in-store code)
const FAR = Math.min(9_876, N); // an item far down the list — never on the first page

interface Doc {
  readonly documentElement: { readonly scrollHeight: number; readonly lang: string };
  querySelectorAll(s: string): { readonly length: number };
}
/**
 * Elements DRAWN on the page. A typing helper's suggestions (`<datalist>` options, which the browser never draws and filters as
 * the person types — every item stays findable offline) are counted apart, as `suggestions` (decided under OB-974).
 */
const measure = async (page: Page): Promise<{ elements: number; height: number; suggestions: number }> => page.evaluate(() => {
  const d = (globalThis as unknown as { document: Doc }).document;
  const suggestions = d.querySelectorAll('datalist option').length;
  return { elements: d.querySelectorAll('*').length - suggestions, height: d.documentElement.scrollHeight, suggestions };
});
const note = (line: string): void => { if (FIGURES !== undefined) appendFileSync(FIGURES, `${line}\n`); };

describe.skipIf(!HAVE_BROWSER)(`D-197 — Products and Stock health open fast with ${N.toLocaleString('en-IN')} items`, () => {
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
          // A price for this store from today for every tenth item and the far one: those are on the tills, their barcodes
          // with them (the store computer's Products page knows the barcodes of the items on the tills). Not every item: head
          // office takes ever longer per price as the list grows (10,000 prices did not finish in 30 minutes — reported).
          if (i % 10 === 0 || i === FAR) await ok(`/v1/prices/list/${id(i)}/entries/e-${i}`, PEOPLE.owner, { scope: 'store', scopeRef: S1, priceMinor: 5_000, mrpMinor: 6_000, costMinor: 1_000, marginFloorBps: 0, currency: 'INR', effectiveFrom: today });
          await ok('/v1/inventory/movements', PEOPLE.owner, { movementId: `rcv-${i}`, productId: id(i), locationId: 'S1', kind: 'received', quantityMinor: 10 + (i % 7), uom: 'ea', occurredAt: at, enteredBy: PEOPLE.owner, unitCostMinor: 1_000 });
          // Every eighth item (up to 1,200) sold more than came in: a line below zero, which Stock health lists.
          if (i % 8 === 0 && i / 8 <= NEGATIVE) {
            await ok('/v1/inventory/movements', PEOPLE.owner, { movementId: `sold-${i}`, productId: id(i), locationId: 'S1', kind: 'sold', quantityMinor: 20 + (i % 13), uom: 'ea', occurredAt: at, enteredBy: 'u-till' });
          }
        }
      },
    });
    note(`seeded ${N} products (${NEGATIVE} below zero) in ${Math.round((Date.now() - started) / 1000)} s`);
  }, 3_600_000);
  afterAll(async () => { await browser?.close(); await shop?.stop(); });

  const openAsOwner = async (path: string): Promise<{ page: Page; errors: string[]; close: () => Promise<void>; started: number }> => {
    const { context, page, errors } = await shop.asPerson(PEOPLE.owner, { viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(WAIT);
    const started = Date.now();
    await page.goto(`${shop.base}${path}`, { waitUntil: 'commit', timeout: WAIT });
    return { page, errors, close: () => context.close(), started };
  };
  /** Usable: the first rows are drawn AND the page answers (a script still drawing holds the evaluate back). */
  const usableAfter = async (page: Page, started: number, rows: string): Promise<number> => {
    await page.locator(rows).first().waitFor({ state: 'visible', timeout: WAIT });
    await page.evaluate(() => new Promise((r) => { setTimeout(r, 0); }));
    return Date.now() - started;
  };

  it('Products (Items tab): usable within 3 s, one page of rows; "Find an item" finds and opens an item far down the list', async () => {
    const { page, errors, close, started } = await openAsOwner('/products');
    try {
      const ms = await usableAfter(page, started, '#item-list strong');
      // On-hand is read once from head office for every item; it is in place before the page is measured.
      await page.locator('#item-list small.on-hand').first().waitFor({ timeout: WAIT });
      await page.waitForFunction(() => !/reading/i.test((globalThis as unknown as { document: { querySelector(s: string): { textContent: string | null } | null } }).document.querySelector('#item-list small.on-hand')?.textContent ?? 'reading'), undefined, { timeout: WAIT });
      const { elements, height } = await measure(page);
      note(`/products  usable in ${ms} ms · ${elements} elements · ${height} px tall`);
      expect(ms, 'Products is usable within 3 s').toBeLessThan(USABLE_MS);
      expect(elements, 'Products holds one page of rows, not every item').toBeLessThan(MAX_ELEMENTS);
      // The far item is not on the first page.
      expect(await page.locator('#item-list').textContent()).not.toContain(nameOf(FAR));

      // "Find an item" — by its name: found among all items, and opened.
      const t0 = Date.now();
      await page.fill('#item-search', nameOf(FAR));
      await page.locator('#item-list strong', { hasText: nameOf(FAR) }).waitFor({ timeout: WAIT });
      note(`/products  found by name in ${Date.now() - t0} ms`);
      expect(Date.now() - t0, 'the search answers within 3 s').toBeLessThan(USABLE_MS);
      await page.click(`#item-list button[aria-label="${nameOf(FAR)}"]`);
      await page.locator('#view-item').waitFor({ state: 'visible' });
      expect((await page.textContent('#item-title'))?.trim()).toBe(nameOf(FAR));

      // …and by its barcode.
      await page.click('#back-to-items');
      const t1 = Date.now();
      await page.fill('#item-search', barcodeOf(FAR));
      await page.locator('#item-list strong', { hasText: nameOf(FAR) }).waitFor({ timeout: WAIT });
      note(`/products  found by barcode in ${Date.now() - t1} ms`);
      expect(await page.locator('#item-list strong').count(), 'the barcode finds that one item').toBe(1);
      await page.click(`#item-list button[aria-label="${nameOf(FAR)}"]`);
      await page.locator('#view-item').waitFor({ state: 'visible' });
      expect((await page.textContent('#item-title'))?.trim()).toBe(nameOf(FAR));
      expect(errors).toEqual([]);
    } finally { await close(); }
  }, 900_000);

  it(`Stock health: usable within 3 s, one page of the ${NEGATIVE.toLocaleString('en-IN')} lines below zero; the last is reached by its search`, async () => {
    const { page, errors, close, started } = await openAsOwner('/stock-health');
    try {
      const ms = await usableAfter(page, started, '#negative-lines .where');
      const { elements, height } = await measure(page);
      note(`/stock-health  usable in ${ms} ms · ${elements} elements · ${height} px tall`);
      expect(ms, 'Stock health is usable within 3 s').toBeLessThan(USABLE_MS);
      expect(elements, 'Stock health holds one page of lines, not every line').toBeLessThan(MAX_ELEMENTS);
      // Every line below zero is still there: the count says so (the seeded lines and the office's milk, sold 25 times with
      // no delivery), and the search reaches one that is not on the first page.
      expect(await page.textContent('#negative-lines-count', { timeout: 10_000 })).toContain(`of ${(NEGATIVE + 1).toLocaleString('en-IN')}`);
      expect(await page.textContent('#rows')).toContain(`${(NEGATIVE + 1).toLocaleString('en-IN')} lines below zero`);
      const last = nameOf(NEGATIVE * 8);
      await page.fill('#negative-lines-search', last);
      await page.locator('#negative-lines .where', { hasText: last }).waitFor({ timeout: 10_000 });
      expect(errors).toEqual([]);
    } finally { await close(); }
  }, 900_000);

  // Every other office screen that lists products, stock lines or prices, opened by the owner with the same 10,000 items:
  // each holds a bounded page (under 5,000 elements), never one row per item. The figures are written for the report.
  const OTHERS = [
    '/products?tab=shelf', '/products?tab=price', '/price-lists', '/pricing', '/promotions', '/offer-results', '/product-categories',
    '/product-checks', '/product-content', '/product-details', '/product-merges', '/product-publish-review', '/data-quality',
    '/shelf-tags', '/tax-rates', '/price-integrity', '/category-policy', '/stock-ledger', '/counts', '/count-plans', '/indents',
    '/opening-stock-cost', '/quarantine', '/stock-adjustments', '/transfers', '/packaging', '/buying/', '/requisitions', '/rfq',
    '/blanket-orders', '/supplier-bills', '/expiry/', '/unsellable', '/waste', '/write-off-capture', '/recall-trace',
    '/held-returns', '/scrap', '/merchandising/', '/planogram-compliance', '/range-clusters', '/space-setup', '/online-store',
    '/reporting/', '/waste-analytics', '/basket-affinity', '/store-tasks', '/production-recipes', '/warehouse-supervisor/',
  ];
  // One screen per test, each with a bounded wait (SURVEY_WAIT): a screen that has not drawn by then counts as heavy.
  const SURVEY_WAIT = 30_000;
  it.each(OTHERS)('%s holds one page, not one row per item', async (path) => {
    const { page, errors, close, started } = await openAsOwner(path);
    try {
      let loaded = -1;
      try {
        await page.waitForLoadState('load', { timeout: SURVEY_WAIT });
        loaded = Date.now() - started;
        await page.waitForTimeout(2_500); // its reads from head office answer and are drawn
      } catch { /* not drawn within the bounded wait — measured as it stands */ }
      const { elements, height, suggestions } = await Promise.race([
        measure(page),
        new Promise<{ elements: number; height: number; suggestions: number }>((r) => { setTimeout(() => r({ elements: Number.POSITIVE_INFINITY, height: -1, suggestions: 0 }), SURVEY_WAIT); }),
      ]);
      const pagers = await page.evaluate(() => (globalThis as unknown as { document: Doc }).document.querySelectorAll('.sre-pager').length).catch(() => -1);
      note(`${path}  ${loaded < 0 ? 'NOT loaded within 30 s' : `loaded in ${loaded} ms`} · ${elements} elements · ${height} px tall · ${pagers} paged lists${suggestions > 0 ? ` · ${suggestions} typing suggestions (not drawn)` : ''}${errors.length > 0 ? ` · errors: ${errors.join(' / ')}` : ''}`);
      expect(loaded, `${path} opens within ${SURVEY_WAIT / 1000} s`).toBeGreaterThanOrEqual(0);
      expect(elements, `${path} draws a bounded page, not a row for every item`).toBeLessThan(MAX_ELEMENTS);
    } finally { await close().catch(() => undefined); }
  }, 120_000);

  it.skipIf(SHOTS === undefined)('pictures of the paged screens: desk 1280 English and Tamil, phone 360', async () => {
    const screens: ReadonlyArray<readonly [string, string, string]> = [
      ['products', '/products', '#item-list strong'], ['products-shelf', '/products#tab-shelf', '#unmapped-list strong'],
      ['stock-health', '/stock-health', '#negative-lines .where'], ['online-store', '/online-store', '#listings .row'],
    ];
    for (const [name, path, ready] of screens) {
      for (const [view, width, height] of [['desk', 1280, 900], ['phone', 360, 780]] as const) {
        const { context, page } = await shop.asPerson(PEOPLE.owner, { viewport: { width, height } });
        try {
          const [where, tab] = path.split('#');
          await page.goto(`${shop.base}${where}`, { timeout: WAIT });
          if (tab !== undefined) { await page.locator('#item-list strong').first().waitFor({ timeout: WAIT }); await page.click(`#${tab}`); }
          await page.locator(ready).first().waitFor({ state: 'visible', timeout: WAIT });
          await page.waitForTimeout(1_000);
          await page.screenshot({ path: `${SHOTS}/d197-${name}-${view}-en.png`, fullPage: view === 'desk' });
          if (view === 'desk') {
            await page.click('#lang');
            await page.waitForTimeout(800);
            await page.screenshot({ path: `${SHOTS}/d197-${name}-${view}-ta.png`, fullPage: true });
          }
        } finally { await context.close(); }
      }
    }
  }, 900_000);
});
