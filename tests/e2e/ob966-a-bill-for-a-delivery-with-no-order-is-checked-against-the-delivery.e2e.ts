import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startInboxShop, ok, OWNER, type InboxShop } from './lib/ai-inbox-shop';
import type { RealCloud } from '../support/real-store';
import { DEFAULT_RETAIL_POSTING_MAP } from '../../packages/finance/src/index';

/**
 * **OB-966 · D-188 (owner, 9 Dec 2026, in writing: "bills A") — a supplier bill for a delivery with NO purchase order is
 * checked against that delivery, and the Supplier bills page says so, in a real browser, on the PRODUCTION API over real
 * PostgreSQL.** The owner books in 10 brooms that came with no order; the supplier's bill says 12 brooms at ₹50. Then the
 * accountant, through Chromium: matches the bill to the delivery on "Deliveries waiting for their bill" — told the bill is now
 * checked against the delivery and goes to the books; opens the bill from his list (held back: it bills 2 brooms more than
 * came in) and reads "Checked against the delivery (no purchase order)", "May be paid ₹500.00", the line's words; the same in
 * Tamil; a second delivery matched with the page in Tamil says it in Tamil. "Post the payables to the books" then puts the
 * ₹500 in the books. No page errors. Needs DATABASE_URL and the pre-installed Chromium; without either it SKIPS.
 * Screenshots (English and Tamil) go to SRE_SCREENSHOT_DIR when it is set.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const DATABASE_URL = process.env['DATABASE_URL'];
const SHOTS = process.env['SRE_SCREENSHOT_DIR'];
const KEY = ['ob966', 'no', 'order', 'bill', 'key'].join('-').padEnd(48, '0');
const ACCT = 'u-acct-966';
const BUYER = 'u-buyer-966';

describe.skipIf(!existsSync(CHROMIUM) || DATABASE_URL === undefined)('a bill for a delivery with no purchase order is checked against the delivery (OB-966 · D-188)', () => {
  let browser: Browser;
  let shop: InboxShop;
  const as = (c: RealCloud, path: string, body: unknown, key: string, userId: string) => c.request({ method: 'POST', path, userId, body, idempotencyKey: key });
  const delivery = (c: RealCloud, grnId: string, productId: string, qty: number) => ok(as(c, `/v1/inventory/goods-receipt/${grnId}`, {
    warehouseId: 'br-1', receivedOnDate: '2026-12-09', currency: 'INR',
    lines: [{ lineId: 'L1', productId, orderedMinor: qty, countedMinor: qty, uom: 'ea', unitCost: { minor: 9_999, currency: 'INR' }, condition: 'good' }],
  }, grnId, OWNER), `delivery ${grnId}`);
  const bill = (c: RealCloud, invoiceId: string, productId: string, qty: number, unitPriceMinor: number) => ok(as(c, `/v1/purchase/invoices/${invoiceId}/capture`, {
    supplierId: 'sup-966', poId: null, declaredTotalMinor: qty * unitPriceMinor,
    lines: [{ productId, quantity: qty, unitPriceMinor, lineTotalMinor: qty * unitPriceMinor }],
  }, `capture-${invoiceId}`, BUYER), `bill ${invoiceId}`);

  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    if (SHOTS !== undefined) await mkdir(SHOTS, { recursive: true });
    shop = await startInboxShop({
      databaseUrl: DATABASE_URL!, tenantId: randomUUID(), signingKey: KEY,
      page: { path: '/supplier-bills', html: 'supplier-bills.html', dataGlobal: 'supplierBillsData' },
      seed: async (c) => {
        await c.grant(ACCT, 'accountant', undefined, 'all');
        await c.grant(BUYER, 'store_manager', undefined, 'all');
        await ok(as(c, '/v1/purchase/suppliers/sup-966', { name: 'Synthetic Brooms Ltd' }, 'sup', BUYER), 'supplier');
        await ok(as(c, '/v1/purchase/suppliers/sup-966/approval', { reason: 'documents checked' }, 'sup-ok', ACCT), 'supplier approved');
        await delivery(c, 'grn-966', 'BROOM', 10);
        await bill(c, 'INV-966', 'BROOM', 12, 5_000); // the bill says 12; 10 came in
        await delivery(c, 'grn-966-b', 'MOP', 4);
        await bill(c, 'INV-966-B', 'MOP', 4, 3_000);
      },
    });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
  }, 300_000);
  afterAll(async () => { await browser?.close(); await shop?.stop(); });

  const open = async (who: string) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await shop.signIn(context, who);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${shop.base}/supplier-bills`, { waitUntil: 'load' });
    return { page, errors, close: () => context.close() };
  };
  const says = async (page: Page, selector: string, expected: RegExp): Promise<void> => {
    try {
      await page.waitForFunction(([sel, source]) => new RegExp(source!).test((globalThis as unknown as { document: { querySelector(x: string): { textContent: string | null } | null } }).document.querySelector(sel!)?.textContent ?? ''), [selector, expected.source], { timeout: 15_000 });
    } catch (e) {
      throw new Error(`${selector} never said ${String(expected)} — it says "${await page.locator(selector).first().textContent()}"`, { cause: e });
    }
  };
  const shot = async (page: Page, selector: string, name: string): Promise<void> => { if (SHOTS !== undefined) await page.locator(selector).screenshot({ path: join(SHOTS, name) }); };

  it('the accountant matches the bill to the delivery, reads that it is checked against the delivery (English and Tamil), and the books take it', async () => {
    let s = await open(ACCT);
    try {
      // ── Deliveries waiting for their bill: matched — the bill is now checked against the delivery ──────────────────────
      const row = s.page.locator('#cnk-list li[data-grn="grn-966"]');
      await row.waitFor({ timeout: 15_000 });
      await row.locator('select.cnk-bill').selectOption('INV-966');
      await row.locator('button[data-act="match-bill"]').click();
      await says(s.page, '#cnk-status', /^Matched — the cost of these goods is now the bill's, and their stock is valued at it\. The bill is checked against the delivery \(no purchase order\) and goes to the books with the next “Post the payables to the books”\.$/);
      await shot(s.page, '#cnk-status', 'ob966-bill-matched-en.png');

      // ── Tamil: the second delivery matched with the page in Tamil ──────────────────────────────────────────────────────
      await s.page.click('#lang');
      await says(s.page, '#cnk-h', /பில்லுக்காகக் காத்திருக்கும் டெலிவரிகள்/);
      const row2 = s.page.locator('#cnk-list li[data-grn="grn-966-b"]');
      await row2.locator('button[data-act="match-bill"]').click();
      await says(s.page, '#cnk-status', /^பொருத்தப்பட்டது — .* பில் டெலிவரியுடன் சரிபார்க்கப்பட்டது \(கொள்முதல் ஆர்டர் இல்லை\); அடுத்த “கொடுக்க வேண்டியவற்றைக் கணக்குகளில் பதிவு செய்” உடன் கணக்குகளுக்குச் செல்லும்\.$/);
      await shot(s.page, '#cnk-status', 'ob966-bill-matched-ta.png');
      expect(s.errors).toEqual([]);
    } finally { await s.close(); }

    // ── The bill, opened from the accountant's list: held back (2 more than came in), checked against the delivery ────────
    s = await open(ACCT);
    try {
      const item = s.page.locator('#register li[data-invoice="INV-966"][data-state="held_back"]');
      await item.waitFor({ timeout: 15_000 });
      expect(await s.page.locator('#register li[data-invoice="INV-966-B"]').count(), 'a bill that agrees with its delivery has left the list').toBe(0);
      await item.locator('button[data-act="check"]').click();
      await says(s.page, '#match-against', /^Checked against the delivery \(no purchase order\)$/);
      await says(s.page, '#match-verdict', /Do not pay this yet/);
      await says(s.page, '#match-verdict', /May be paid: ₹500\.00 · Billed: ₹600\.00 · Held back: ₹100\.00/);
      await says(s.page, '#match-lines', /BROOM: billed 12, the delivery brought in 10 \(no purchase order\)\. Paying what was received: 50000/);
      await shot(s.page, '#match-part', 'ob966-bill-check-en.png');
      await s.page.click('#lang');
      await says(s.page, '#match-against', /^டெலிவரியுடன் சரிபார்க்கப்பட்டது \(கொள்முதல் ஆர்டர் இல்லை\)$/);
      await shot(s.page, '#match-part', 'ob966-bill-check-ta.png');
      expect(s.errors).toEqual([]);
    } finally { await s.close(); }

    // ── The books: both bills post; the held-back one at what came in ──────────────────────────────────────────────────
    const cloud = shop.cloud();
    await ok(cloud.request({ method: 'PUT', path: '/v1/finance/posting-map', userId: ACCT, idempotencyKey: 'map-966', body: DEFAULT_RETAIL_POSTING_MAP }), 'map');
    const reply = await cloud.request({ method: 'POST', path: '/v1/finance/payables/post', userId: ACCT, idempotencyKey: 'post-966', body: {} });
    expect(reply.status, JSON.stringify(reply.body)).toBe(201);
    const posted = reply.body as { journals: { sourceId: string; lines: { accountCode: string; creditMinor: number }[] }[] };
    expect(posted.journals.map((j) => [j.sourceId, j.lines.find((l) => l.accountCode === 'supplier_payable')?.creditMinor]).sort()).toEqual([['INV-966', 50_000], ['INV-966-B', 12_000]]);
  }, 240_000);
});
