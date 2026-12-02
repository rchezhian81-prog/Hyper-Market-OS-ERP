import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser, type Page } from 'playwright-core';
import { apiHarness, TEST_IDP, type ApiHarness } from '../support/api-harness';
import { aStoreWithRules } from '../support/store-rules';
import { buildPersonToken } from '../../scripts/lib/operator-env';
import { createImportApp } from '../../scripts/lib/import-app';
import { xlsx } from '../support/xlsx';

/**
 * OB-940 (owner, 2 Dec 2026, in writing: "opening stock A") · D-165 — on the store PC's Import page, in a real browser, as
 * the owner and the store manager do it: choose the three item reports AND Bpal's Stock Report together, read them, see the
 * opening stock "as at" the report's To Date with its figures against the report's own total (English, then Tamil); the
 * owner prepares the load, the store manager signs in, reads the opening stock figures on the load and accepts it, the owner
 * loads it — and head office's stock on hand holds the report's quantities. Made-up data.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const SHOTS = process.env['SRE_SHOTS_DIR'];
const OWNER = 'owner-01';
const MANAGER = 'store-manager-01';
const PINS: Record<string, string> = { [OWNER]: '111111', [MANAGER]: '222222' };
const SHOP = [['TEST SHOP'], ['1 Test Road']];
const EAN = [['Item Id', 'Item Name', 'EanCode'], ['1008', 'TEST TEA 250G', '8901234567890'], ['1033', 'TEST OIL 1L', '8901234567906']];
const HSN = [['Item Id', 'Item Name', 'Hsn Code', 'Item Quantity', 'Gst %'], ['1008', 'TEST TEA 250G', '09023020', '50', '5'], ['1033', 'TEST OIL 1L', '15079010', '30', '5']];
const BUYS = [['Purc Date', 'Purc No', 'Item Id', 'Cost', 'NetCost', 'Selling', 'MRP'], ['01/11/2026', '1', '1008', '87.90', '87.90', '95', '100'], ['01/11/2026', '1', '1033', '180', '180', '190', '210']];
const STOCK = [['From Date : 02/12/2026', '', 'To Date : 02/12/2026'],
  ['Item Id', 'Item Name', 'MRP', 'Selling', 'Qty', 'Amount', 'Mrp Value', 'Selling Value'],
  ['1008', 'TEST TEA 250G', '100', '95', '23', '2,021.71', '2300', '2185'],
  ['1033', 'TEST OIL 1L', '210', '185', '23', '4,140.00', '4830', '4255'],
  ['1033', 'TEST OIL 1L', '210', '190', '30', '5,400.00', '6300', '5700'],
  ['1105', 'TEST CIGARETTES', '45', '40', '100', '3,500.00', '4500', '4000'],
  ['Total : 4', '', '', '', '176', '15,061.71', '', '']];

describe.skipIf(!existsSync(CHROMIUM))('OB-940: the Import page loads the opening stock from Bpal\'s Stock Report, by clicking', () => {
  let browser: Browser; let server: Server; let base = ''; let dir = ''; let h: ApiHarness; let T = '';
  beforeAll(async () => {
    h = apiHarness();
    T = randomUUID();
    await h.seedOwner(T, OWNER);
    await aStoreWithRules(h, T, OWNER, 'SRE-T1', 0);
    await h.provisionRole(T, MANAGER, 'store_manager');
    const token = (sub: string, at: string) => buildPersonToken({ sub, tenantId: T, ttlSeconds: 300, authTimeSec: Math.floor(Date.parse(at) / 1000) }, TEST_IDP.policy(), Date.now());
    await h.raw({ method: 'POST', path: '/v1/migration/exceptions', body: { exceptions: [] }, token: token(OWNER, new Date().toISOString()) });
    dir = mkdtempSync(join(tmpdir(), 'sre-import-940-'));
    let tick = 0;
    const app = createImportApp({
      client: { request: async (r) => h.raw({ method: r.method, path: r.path, ...(r.body === undefined ? {} : { body: r.body }), ...(r.idempotencyKey === undefined ? {} : { idempotencyKey: r.idempotencyKey }), token: buildPersonToken({ sub: r.userId, tenantId: r.tenantId, ttlSeconds: 300, authTimeSec: Math.floor(Date.parse(r.signedInAt) / 1000) }, TEST_IDP.policy(), Date.now()) }) },
      verifyPin: (u, p) => (PINS[u] === undefined ? 'no_pin_issued' : PINS[u] === p ? 'ok' : 'wrong'), tenantId: T, storeId: 'SRE-T1', targetKind: 'rehearsal', demoTenantIds: ['pilot-demo'],
      dataDir: join(dir, 'imports'), pageHtml: readFileSync('scripts/import-page/index.html', 'utf8'), now: () => new Date(Date.parse('2026-12-02T14:00:00.000Z') + 1000 * tick++),
    });
    server = createServer((rq, rs) => { void app(rq, rs); });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const [name, rows] of [['EANCODE.xlsx', EAN], ['HSN.xlsx', HSN], ['Purchases.xlsx', BUYS], ['Stock Report.xlsx', STOCK]] as const) writeFileSync(join(dir, name), xlsx([...SHOP, ...rows]));
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
  }, 90_000);
  afterAll(async () => { await browser?.close(); await new Promise<void>((r) => server?.close(() => r())); });

  const textOf = async (page: Page, sel: string): Promise<string> => (await page.textContent(sel)) ?? '';
  const signIn = async (page: Page, who: string): Promise<void> => {
    await page.goto(`${base}/`);
    if (await page.isVisible('#signout')) { await page.click('#signout'); await page.waitForSelector('#signin:not([hidden])'); }
    await page.fill('#staff', who);
    await page.fill('#pin', PINS[who]!);
    await page.click('#signin-form button[type=submit]');
    await page.waitForSelector('#start:not([hidden])');
  };
  const waitMsg = (page: Page, words: string) => page.waitForFunction((w) => ((globalThis as unknown as { document: { getElementById(id: string): { textContent: string | null } | null } }).document.getElementById('msg')?.textContent ?? '').includes(w), words);

  it('choose the four reports → read → the opening stock as at the To Date, agreeing with the report\'s total → prepared, accepted by a second person, loaded → on hand', { timeout: 90_000 }, async () => {
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await signIn(page, OWNER);
    await page.setInputFiles('#f-all', [join(dir, 'Stock Report.xlsx'), join(dir, 'HSN.xlsx'), join(dir, 'EANCODE.xlsx'), join(dir, 'Purchases.xlsx')]);
    await page.fill('#backup-on', '2026-12-01');
    await page.click('#read-form button[type=submit]');
    await page.waitForSelector('#stock:not([hidden])');
    expect(await textOf(page, '#msg')).toContain('Opening stock: Stock Report.xlsx, 4 line(s), as at 2026-12-02.');
    expect(await textOf(page, '#stock-when')).toBe('The stock is as at 2026-12-02 (the report\'s To Date; From Date 2026-12-02).');
    expect(await textOf(page, '#stock-take')).toBe('Take this report on the evening the side-by-side run starts, after the last bill.');
    expect(await textOf(page, '#stock-agree')).toBe('The lines add up to ₹15,061.71 — exactly the report\'s total row.');
    const tile = (status: string) => page.locator(`#stock-tiles .tile[data-status="${status}"]`);
    expect(await tile('ready').textContent()).toBe('Go into the next load376 pieces · value ₹11,561.71');
    expect(await tile('set_aside').textContent()).toBe('Set aside1100 as the report counts · value ₹3,500.00');
    // The set-aside line is listed with its reason (the cigarettes are not in the item reports here).
    expect(await page.locator('#stock-lines .stock-line').count()).toBe(1);
    expect(await textOf(page, '#stock-lines .stock-line .why')).toContain('item 1105 is not in the barcode (EANCODE), HSN or purchase report');
    expect(await textOf(page, '#stock-rounded')).toContain('1 line(s): the cost of one does not divide into whole paise');
    // The two prices of the oil are two lines.
    await page.selectOption('#stock-show', 'ready');
    expect(await page.locator('#stock-lines .stock-line').allTextContents()).toEqual([
      'TEST TEA 250G — Goes into the next loadLine 5 · item 1008 · MRP ₹100.00 · selling ₹95.00 · Qty 23 pieces · value ₹2,021.71 · cost each ₹87.90 (rounded)cost ₹87.90 a piece is shown rounded: 23 × ₹87.90 = ₹2,021.70, but the report says ₹2,021.71 — the receipt keeps ₹2,021.71 exactly (1 paise more than the rounded figure), nothing is lost or added',
      'TEST OIL 1L — Goes into the next loadLine 6 · item 1033 · MRP ₹210.00 · selling ₹185.00 · Qty 23 pieces · value ₹4,140.00 · cost each ₹180.00',
      'TEST OIL 1L — Goes into the next loadLine 7 · item 1033 · MRP ₹210.00 · selling ₹190.00 · Qty 30 pieces · value ₹5,400.00 · cost each ₹180.00',
    ]);
    if (SHOTS !== undefined) { mkdirSync(SHOTS, { recursive: true }); await page.locator('#stock').screenshot({ path: join(SHOTS, 'opening-stock-en.png') }); }
    // Tamil — one language at a time, the same figures.
    await page.click('#lang');
    expect(await textOf(page, '#stock-title')).toBe('தொடக்க இருப்பு — பழைய முறையின் இருப்பு அறிக்கையிலிருந்து');
    expect(await textOf(page, '#stock-agree')).toBe('வரிகளின் கூட்டுத்தொகை ₹15,061.71 — அறிக்கையின் மொத்த வரிக்குச் சரியாகச் சமம்.');
    await page.selectOption('#stock-show', 'set_aside');
    expect(await textOf(page, '#stock-lines .stock-line .why')).toContain('பொருள் 1105 பார்கோடு (EANCODE), HSN அல்லது கொள்முதல் அறிக்கையில் இல்லை');
    if (SHOTS !== undefined) await page.locator('#stock').screenshot({ path: join(SHOTS, 'opening-stock-ta.png') });
    await page.click('#lang');

    // The owner prepares the load: the opening stock goes in with its items.
    await page.fill('#prep-pin', PINS[OWNER]!);
    await page.click('#prepare-btn');
    await waitMsg(page, 'Prepared ');
    expect(await textOf(page, '#msg')).toContain('Opening stock in this load: 3 line(s) · 76 pieces · value ₹11,561.71 at cost · as at 2026-12-02.');

    // The store manager signs in, reads the figures on the load, and accepts it.
    await signIn(page, MANAGER);
    await page.locator('#imports .tile').first().click();
    await page.waitForSelector('#loads:not([hidden])');
    expect(await textOf(page, '#load-list .load-stock')).toBe('Opening stock in this load: 3 line(s) · 76 pieces · value ₹11,561.71 at cost · as at 2026-12-02. 1 line(s) show the cost of one rounded; the value is kept to the paisa.');
    if (SHOTS !== undefined) await page.locator('#loads').screenshot({ path: join(SHOTS, 'opening-stock-load-en.png') });
    await page.click('#lang');
    expect(await textOf(page, '#load-list .load-stock')).toContain('இந்த ஏற்றத்தில் தொடக்க இருப்பு: 3 வரிகள் · 76 துண்டுகள்');
    if (SHOTS !== undefined) await page.locator('#loads').screenshot({ path: join(SHOTS, 'opening-stock-load-ta.png') });
    await page.click('#lang');
    const card = page.locator('#load-list .gap').first();
    await card.getByLabel('Second person: what you read and decided (a full sentence)').fill('Read the 2 items and their 3 opening stock lines worth 11,561.71; the cigarettes are set aside.');
    await card.getByLabel('Your till PIN').fill(PINS[MANAGER]!);
    await card.getByRole('button', { name: 'Accept (second person)' }).click();
    await waitMsg(page, 'Accepted.');

    // The owner loads it.
    await signIn(page, OWNER);
    await page.locator('#imports .tile').first().click();
    await page.waitForSelector('#loads:not([hidden])');
    const ownerCard = page.locator('#load-list .gap').first();
    await ownerCard.getByLabel('Your till PIN').fill(PINS[OWNER]!);
    await ownerCard.getByRole('button', { name: 'Load (person who prepared)' }).click();
    await waitMsg(page, 'Loaded.');
    await page.waitForFunction(() => ((globalThis as unknown as { document: { querySelector(q: string): { textContent: string | null } | null } }).document.querySelector('#stock-tiles .tile[data-status="loaded"] .v')?.textContent ?? '') === '3');
    expect(await tile('loaded').textContent()).toBe('Loaded376 pieces · value ₹11,561.71');

    // Head office's stock on hand: the report's quantities at the store.
    const res = await h.raw({ method: 'GET', path: '/v1/inventory/availability', token: buildPersonToken({ sub: OWNER, tenantId: T, ttlSeconds: 300, authTimeSec: Math.floor(Date.now() / 1000) }, TEST_IDP.policy(), Date.now()) });
    const rows = (res.body as { rows: { productId: string; locationId: string; onHandMinor: number }[] }).rows.filter((r) => r.locationId === 'SRE-T1');
    expect(rows.map((r) => [r.productId, r.onHandMinor]).sort()).toEqual([['1008', 23], ['1033', 53]]);
    expect(errors).toEqual([]);
  });
});
