import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startInboxShop, ok, OWNER, type InboxShop } from './lib/ai-inbox-shop';
import { confirmIt, sheetOpens } from './lib/confirm-sheet';
import { auditPage } from './lib/a11y-audit';
import { DEFAULT_RETAIL_POSTING_MAP } from '../../packages/finance/src/day-book';
import { shopDateIn } from '../../packages/calendar/src/shop-clock';

/**
 * **OB-963 (owner, 8 Dec 2026, in writing: "books A") — a typed and approved opening cost reaches the books, in a real
 * browser, on the PRODUCTION API over real PostgreSQL.** The opening load holds a soap the old system had no cost for
 * (OB-958); the owner typed ₹30.00 for it (OB-960). The shop's posting map has no rule for it yet. A SECOND manager
 * approves it on the "Opening stock cost" screen: the screen says the stock is valued and its opening stock journal WAITS
 * for the accountant's posting rule. On the Month-end page, "Into the books" → "Opening stock costs typed and approved"
 * shows it not yet in the books with head office's words why; the accountant maps the rule and presses Post: ONE journal
 * Dr inventory / Cr opening_balance_adjustment ₹150.00; pressing it again posts nothing. Tamil heading on the toggle; the
 * page audit clean. Screenshots in English and Tamil. Needs DATABASE_URL and Chromium; SKIPS without them. Made-up names.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const DATABASE_URL = process.env['DATABASE_URL'];
const KEY = ['ob963', 'opening', 'books', 'e2e', 'signing', 'key'].join('-').padEnd(48, '0');
const MGR2 = 'u-mgr2-ob963';
const ACCT = 'u-acct-ob963';
const SHOTS = process.env['OB963_SHOTS'] ?? '';
const TODAY = shopDateIn(new Date().toISOString());
const PERIOD = TODAY.slice(0, 7);

describe.skipIf(!existsSync(CHROMIUM) || DATABASE_URL === undefined)('A typed and approved opening cost reaches the books — in a real browser (OB-963)', () => {
  let browser: Browser;
  let shop: InboxShop;
  let n = 0;
  const call = (method: 'GET' | 'POST' | 'PUT', path: string, userId: string, body?: unknown) =>
    shop.cloud().request({ method, path, userId, ...(body === undefined ? {} : { body }), ...(method === 'GET' ? {} : { idempotencyKey: `ob963-${n += 1}-${randomUUID()}` }) });

  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    shop = await startInboxShop({
      databaseUrl: DATABASE_URL!, tenantId: randomUUID(), signingKey: KEY,
      page: { path: '/finance-close', html: 'finance-close.html', dataGlobal: 'financeCloseData', extraData: async () => ({ period: PERIOD }) },
      alsoPages: [{ path: '/opening-stock-cost', html: 'opening-stock-cost.html', dataGlobal: 'openingStockCostData' }],
      seed: async (cloud) => {
        await cloud.grant(MGR2, 'store_manager');
        await cloud.grant(ACCT, 'accountant');
        const p = (method: 'POST' | 'PUT', path: string, userId: string, body: unknown) => ok(cloud.request({ method, path, userId, idempotencyKey: `seed-${randomUUID()}`, body }), path);
        await p('POST', '/v1/org/nodes/C1', OWNER, { kind: 'company', name: 'SRE Retail' });
        await p('POST', '/v1/org/nodes/br-1', OWNER, { kind: 'branch', name: 'Store 1', parentId: 'C1', companyId: 'C1' });
        await p('POST', '/v1/catalogue/products/p-soap/publish', OWNER, {
          product: { sku: 'p-soap', name: 'TEST SOAP 100G', baseUom: 'ea', primaryCategoryId: 'grocery', taxClass: '1006', lifecycle: 'active', handling: 'ambient' },
          categories: [{ categoryId: 'grocery', name: 'Grocery', parentId: null }],
        });
        // The shop's posting map as it stands today: no rule for a typed opening cost yet.
        await p('PUT', '/v1/finance/posting-map', ACCT, { rules: DEFAULT_RETAIL_POSTING_MAP.rules.filter((r) => r.kind !== 'opening_stock_cost') });
        await p('POST', '/v1/inventory/goods-receipt/opening-load-e2e', OWNER, { warehouseId: 'br-1', receivedOnDate: TODAY, currency: 'INR', lines: [
          { lineId: 'L2', productId: 'p-soap', orderedMinor: 5, countedMinor: 5, uom: 'ea', unitCost: { minor: 0, currency: 'INR' }, condition: 'good', costNotKnown: true },
        ] });
        await p('POST', '/v1/inventory/opening-stock-cost/oc-e2e', OWNER, { grnId: 'opening-load-e2e', lineId: 'L2', unitCostMinor: 3_000 });
      },
    });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
  }, 240_000);
  afterAll(async () => { await browser?.close(); await shop?.stop(); });

  const open = async (who: string, path: string, waitFor: string) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await shop.signIn(context, who, 'br-1');
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${shop.base}${path}`, { waitUntil: 'load' });
    await page.waitForSelector(waitFor, { timeout: 15_000 });
    return { page, errors, close: async () => { await page.waitForLoadState('networkidle').catch(() => {}); await context.close(); } };
  };
  const says = async (page: Page, selector: string, expected: RegExp): Promise<void> => {
    try {
      await page.waitForFunction(([sel, source]) => new RegExp(source!).test((globalThis as unknown as { document: { querySelector(x: string): { textContent: string | null } | null } }).document.querySelector(sel!)?.textContent ?? ''), [selector, expected.source], { timeout: 15_000 });
    } catch (e) {
      throw new Error(`${selector} never said ${String(expected)} — it says "${await page.locator(selector).first().textContent().catch(() => '(nothing)')}"`, { cause: e });
    }
  };
  const shot = async (page: Page, name: string) => {
    if (SHOTS === '') return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
  };
  type Books = { unposted: string[]; journals: { entryId: string; lines: { accountCode: string; debitMinor: number; creditMinor: number }[] }[] };
  const books = async (): Promise<Books> => (await call('GET', '/v1/finance/opening-stock-costs', ACCT)).body as Books;

  it('approved with no rule → "waits for the accountant\'s posting rule" → Into the books lists it, says why → mapped → Post: one journal; again: nothing', async () => {
    // ── the second manager approves on the Opening stock cost screen; the journal waits, said ───────────────────────────
    const b = await open(MGR2, '/opening-stock-cost', '#opening-cost-grid');
    try {
      const row = b.page.locator('#opening-cost-grid tbody tr').filter({ hasText: 'TEST SOAP 100G' });
      await row.waitFor({ timeout: 15_000 });
      await row.locator('button[data-act="approve"]').click();
      expect(await sheetOpens(b.page)).toMatch(/Approve this cost\?/);
      await confirmIt(b.page);
      await says(b.page, '#status', /^Approved\. The item is now in the stock value\. Its opening stock journal waits for the accountant's posting rule — it is not in the books yet\.$/);
      await shot(b.page, 'opening-stock-cost-en-approved-books-wait');
      expect(b.errors).toEqual([]);
    } finally { await b.close(); }
    expect((await books()).unposted).toEqual(['opening-cost:opening-load-e2e:L2']);

    // ── the accountant: Month-end → Into the books → the typed opening costs ────────────────────────────────────────────
    const a = await open(ACCT, '/finance-close', '#tab-books:not([hidden])');
    try {
      await a.page.fill('#period', PERIOD); await a.page.dispatchEvent('#period', 'change');
      await a.page.click('#tab-books');
      await a.page.waitForSelector('#view-books:not([hidden])');
      await says(a.page, '#bk-opening-h', /^Opening stock costs typed and approved$/);
      await a.page.click('#bk-opening-read');
      await expect.poll(() => a.page.locator('#bk-opening-tiles').innerText(), { timeout: 15_000 }).toMatch(/In the register\s*1[\s\S]*In the books\s*0[\s\S]*Not yet in the books\s*1[\s\S]*₹150\.00/);
      await says(a.page, '#bk-opening-rows', /TEST SOAP 100G · 5 ea at ₹30\.00 each · typed by u-owner, approved by u-mgr2-ob963/);
      await says(a.page, '#bk-opening-status', /Waiting for the accountant's posting rule: the posting map has no "opening_stock_cost" rule/);
      await shot(a.page, 'into-the-books-en-opening-waiting');
      await a.page.click('#bk-opening-post');
      await says(a.page, '#bk-opening-ex', /not_mapped/);
      expect((await books()).journals).toEqual([]);

      // The accountant maps the rule (suggested: Dr inventory / Cr opening_balance_adjustment), then posts: once.
      await ok(call('PUT', '/v1/finance/posting-map', ACCT, DEFAULT_RETAIL_POSTING_MAP), 'posting map with the rule');
      await a.page.click('#bk-opening-post');
      await says(a.page, '#bk-opening-status', /^1 entr\(ies\) put in the books\.$/);
      await expect.poll(() => a.page.locator('#bk-opening-tiles').innerText(), { timeout: 15_000 }).toMatch(/In the books\s*1[\s\S]*Not yet in the books\s*0/);
      await says(a.page, '#bk-opening-rows', /in the books/);
      await shot(a.page, 'into-the-books-en-opening-posted');
      await a.page.click('#bk-opening-post');
      await says(a.page, '#bk-opening-status', /^Nothing new was posted\.$/);
      const js = (await books()).journals;
      expect(js).toHaveLength(1);
      expect(js[0]!.lines).toEqual([{ accountCode: 'inventory', debitMinor: 15_000, creditMinor: 0 }, { accountCode: 'opening_balance_adjustment', debitMinor: 0, creditMinor: 15_000 }]);
      expect(await auditPage(a.page, { expectLang: 'en' })).toEqual([]);

      // Tamil.
      await a.page.click('#lang');
      await says(a.page, '#bk-opening-h', /^தட்டச்சு செய்து ஒப்புக்கொள்ளப்பட்ட தொடக்க இருப்பு விலைகள்$/);
      await a.page.click('#bk-opening-read');
      await says(a.page, '#bk-opening-rows', /ஒன்றுக்கு[\s\S]*தட்டச்சு செய்தவர்[\s\S]*ஒப்புக்கொண்டவர்/);
      expect(await auditPage(a.page, { expectLang: 'ta' })).toEqual([]);
      await shot(a.page, 'into-the-books-ta-opening-posted');
      expect(a.errors).toEqual([]);
    } finally { await a.close(); }
  }, 240_000);
});
