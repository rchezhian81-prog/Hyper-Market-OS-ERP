import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startInboxShop, ok, MGR, type InboxShop } from './lib/ai-inbox-shop';
import { askedThenConfirmed, confirmIt, sheetOpens, writeCounter } from './lib/confirm-sheet';
import { auditPage } from './lib/a11y-audit';

/**
 * **OB-960 (owner, 8 Dec 2026, in writing: "1 B") · D-184 — the "Opening stock cost" screen, in a real browser, on the
 * PRODUCTION API over real PostgreSQL.** The opening load holds a soap the old system had no cost for (OB-958). The br-1
 * manager sees it listed with "Cost: not known"; typing ₹0 is refused in words with nothing sent; typing ₹30.00 opens the
 * confirm sheet (item, quantity, cost each, the value it adds) — Go back sends nothing — then proposes it: the row says
 * "Waiting for approval by a second person" and offers the typer no Approve. A SECOND manager approves it behind the sheet:
 * the soap leaves the list and shows under "Costs typed and approved", and head office values it. The words in Tamil on
 * the toggle; the page audit clean. Screenshots in English and Tamil. Needs DATABASE_URL and Chromium; SKIPS without them.
 * Made-up names.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const DATABASE_URL = process.env['DATABASE_URL'];
const KEY = ['ob960', 'opening', 'cost', 'e2e', 'signing', 'key'].join('-').padEnd(48, '0');
const MGR2 = 'u-mgr2-ob960';
const SHOTS = process.env['OB960_SHOTS'] ?? '';

describe.skipIf(!existsSync(CHROMIUM) || DATABASE_URL === undefined)('Opening stock cost: one person types the cost, another approves it — in a real browser (OB-960)', () => {
  let browser: Browser;
  let shop: InboxShop;

  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    shop = await startInboxShop({
      databaseUrl: DATABASE_URL!, tenantId: randomUUID(), signingKey: KEY,
      page: { path: '/opening-stock-cost', html: 'opening-stock-cost.html', dataGlobal: 'openingStockCostData' },
      seed: async (cloud) => {
        await cloud.grant(MGR2, 'store_manager');
        const p = (path: string, userId: string, body: unknown) => ok(cloud.request({ method: 'POST', path, userId, idempotencyKey: `seed-${randomUUID()}`, body }), path);
        await p('/v1/org/nodes/C1', 'u-owner', { kind: 'company', name: 'SRE Retail' });
        await p('/v1/org/nodes/br-1', 'u-owner', { kind: 'branch', name: 'Store 1', parentId: 'C1', companyId: 'C1' });
        for (const [id, name] of [['p-soap', 'TEST SOAP 100G'], ['p-rice', 'TEST RICE 5KG']] as const) {
          await p(`/v1/catalogue/products/${id}/publish`, 'u-owner', {
            product: { sku: id, name, baseUom: 'ea', primaryCategoryId: 'grocery', taxClass: '1006', lifecycle: 'active', handling: 'ambient' },
            categories: [{ categoryId: 'grocery', name: 'Grocery', parentId: null }],
          });
        }
        // The opening load as OB-958 books it: rice at the old system's cost, the soap with its cost NOT KNOWN.
        await p('/v1/inventory/goods-receipt/opening-load-e2e', 'u-owner', { warehouseId: 'br-1', receivedOnDate: new Date().toISOString().slice(0, 10), currency: 'INR', lines: [
          { lineId: 'L1', productId: 'p-rice', orderedMinor: 23, countedMinor: 23, uom: 'ea', unitCost: { minor: 8_790, currency: 'INR' }, condition: 'good' },
          { lineId: 'L2', productId: 'p-soap', orderedMinor: 5, countedMinor: 5, uom: 'ea', unitCost: { minor: 0, currency: 'INR' }, condition: 'good', costNotKnown: true },
        ] });
      },
    });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
  }, 240_000);
  afterAll(async () => { await browser?.close(); await shop?.stop(); });

  const open = async (who: string, width = 1280) => {
    const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    await shop.signIn(context, who, 'br-1');
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const writes = writeCounter(page);
    await page.goto(`${shop.base}/opening-stock-cost`, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof (globalThis as unknown as { sreOffice?: { table?: unknown } }).sreOffice?.table === 'function', null, { timeout: 15_000 });
    return { page, errors, writes, close: async () => { await page.waitForLoadState('networkidle').catch(() => {}); await context.close(); } };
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
  const soapValue = async (): Promise<{ value: { minor: number }; unvaluedMinor: number } | undefined> =>
    ((await shop.cloud().request({ method: 'GET', path: '/v1/inventory/valuation', userId: 'u-owner' })).body as { rows: { productId: string; value: { minor: number }; unvaluedMinor: number }[] }).rows.find((r) => r.productId === 'p-soap');

  it('listed with "Cost: not known" → ₹0 refused in words → typed behind the sheet → waits for another person → approved by a second manager → gone from the list, valued; Tamil', async () => {
    const a = await open(MGR);
    try {
      const row = a.page.locator('#opening-cost-grid tbody tr').filter({ hasText: 'TEST SOAP 100G' });
      await row.waitFor({ timeout: 15_000 });
      expect(await a.page.locator('#opening-cost-grid tbody tr').count()).toBe(1); // only the soap — never the costed rice
      expect(await row.innerText()).toMatch(/TEST SOAP 100G[\s\S]*5[\s\S]*Cost: not known/);
      await shot(a.page, 'opening-stock-cost-en');
      // ₹0: refused in words, no sheet, nothing sent.
      await row.locator('input.oc-cost').fill('0');
      await row.locator('button[data-act="type"]').click();
      await says(a.page, '#status', /A cost of ₹0\.00 or below is never typed/);
      expect(a.writes()).toBe(0);
      // ₹30.00: the sheet says the item, quantity, cost each and the value it adds; Go back sends nothing; then confirmed.
      await row.locator('input.oc-cost').fill('30');
      await askedThenConfirmed(a.page, async () => { await row.locator('button[data-act="type"]').click(); }, /Check before you send/, a.writes);
      await says(a.page, '#status', /Sent\. It waits for a second person to approve it\./);
      const waiting = a.page.locator('#opening-cost-grid tbody tr').filter({ hasText: 'TEST SOAP 100G' });
      await says(a.page, '#opening-cost-grid', /Waiting for approval by a second person/);
      expect(await waiting.innerText()).toMatch(/₹30\.00 each[\s\S]*You typed it — another person approves it/);
      expect(await waiting.locator('button[data-act="approve"]').count()).toBe(0);
      expect((await soapValue())).toMatchObject({ value: { minor: 0 }, unvaluedMinor: 5 }); // nothing valued yet
      expect(await auditPage(a.page, { expectLang: 'en' })).toEqual([]);
      // Tamil.
      await a.page.click('#lang');
      await says(a.page, '#page-h', /^தொடக்க இருப்பின் விலை$/);
      await says(a.page, '#opening-cost-grid', /இரண்டாவது நபரின் ஒப்புதலுக்காகக் காத்திருக்கிறது/);
      expect(await auditPage(a.page, { expectLang: 'ta' })).toEqual([]);
      await shot(a.page, 'opening-stock-cost-ta-waiting');
      expect(a.errors).toEqual([]);
    } finally { await a.close(); }

    const b = await open(MGR2);
    try {
      const row = b.page.locator('#opening-cost-grid tbody tr').filter({ hasText: 'TEST SOAP 100G' });
      await row.waitFor({ timeout: 15_000 });
      expect(await row.innerText()).toMatch(/Waiting for approval by a second person[\s\S]*₹30\.00 each[\s\S]*u-mgr-br1/);
      await shot(b.page, 'opening-stock-cost-en-second-person');
      await row.locator('button[data-act="approve"]').click();
      expect(await sheetOpens(b.page)).toMatch(/Approve this cost\?/);
      expect(await b.page.textContent('#sre-confirm-detail')).toContain('TEST SOAP 100G · 5 · ₹30.00 each · adds ₹150.00 to the stock value when you approve it');
      await confirmIt(b.page);
      // OB-963: the e2e shop has no posting map, so the approval's opening stock journal waits — said in the same line.
      await says(b.page, '#status', /^Approved\. The item is now in the stock value\. Its opening stock journal waits for the accountant's posting rule/);
      await says(b.page, '#opening-cost-done-grid', /TEST SOAP 100G[\s\S]*₹30\.00 each[\s\S]*₹150\.00/);
      await b.page.waitForFunction(() => (globalThis as unknown as { document: { querySelectorAll(x: string): { length: number } } }).document.querySelectorAll('#opening-cost-grid tbody tr[data-line]').length === 0, null, { timeout: 15_000 });
      expect((await soapValue())).toMatchObject({ value: { minor: 15_000 }, unvaluedMinor: 0 });
      await shot(b.page, 'opening-stock-cost-en-approved');
      await b.page.click('#lang');
      await says(b.page, '#done-h', /^தட்டச்சு செய்து ஒப்புக்கொள்ளப்பட்ட விலைகள்$/);
      await shot(b.page, 'opening-stock-cost-ta-approved');
      expect(b.errors).toEqual([]);
    } finally { await b.close(); }
  }, 180_000);
});
