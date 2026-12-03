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
 * OB-950 (owner, 3 Dec 2026, in writing: "Make the Bpal Import page automatic (option A)") · D-176 — on the store PC's Import
 * page, in a real browser, as the owner and the store manager do it. No "Read the files" press: choosing the files reads
 * and checks them, and ONE panel says "All checks passed" or names, in red, exactly what is wrong (English, then Tamil):
 *   • a file the page cannot tell, and the backup day not given the first time → red lines naming them; nothing read;
 *   • a Stock Report whose lines miss its total row by ₹0.01 → read, but red: Prepare stays shut;
 *   • the right files → green → the owner prepares → the store manager signs in: the load opens by itself with the same
 *     panel and ONE Accept (the confirm sheet asks only her PIN) → the owner signs in: Load → head office holds the stock.
 * Made-up data.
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
const stock = (total: string): string[][] => [['From Date : 02/12/2026', '', 'To Date : 02/12/2026'],
  ['Item Id', 'Item Name', 'MRP', 'Selling', 'Qty', 'Amount', 'Mrp Value', 'Selling Value'],
  ['1008', 'TEST TEA 250G', '100', '95', '23', '2,021.71', '2300', '2185'],
  ['1033', 'TEST OIL 1L', '210', '185', '23', '4,140.00', '4830', '4255'],
  ['1033', 'TEST OIL 1L', '210', '190', '30', '5,400.00', '6300', '5700'],
  ['1105', 'TEST CIGARETTES', '45', '40', '100', '3,500.00', '4500', '4000'],
  ['Total : 4', '', '', '', '176', total, '', '']];
const STRANGER = [['Grn No', 'Item Id', 'Purchase Qty'], ['1', '1008', '5']];

describe.skipIf(!existsSync(CHROMIUM))('OB-950: the Import page checks everything by itself, by clicking', () => {
  let browser: Browser; let server: Server; let base = ''; let dir = ''; let h: ApiHarness; let T = '';
  beforeAll(async () => {
    h = apiHarness();
    T = randomUUID();
    await h.seedOwner(T, OWNER);
    await aStoreWithRules(h, T, OWNER, 'SRE-T1', 0);
    await h.provisionRole(T, MANAGER, 'store_manager');
    const token = (sub: string) => buildPersonToken({ sub, tenantId: T, ttlSeconds: 300, authTimeSec: Math.floor(Date.now() / 1000) }, TEST_IDP.policy(), Date.now());
    await h.raw({ method: 'POST', path: '/v1/migration/exceptions', body: { exceptions: [] }, token: token(OWNER) });
    dir = mkdtempSync(join(tmpdir(), 'sre-import-950-'));
    let tick = 0;
    const app = createImportApp({
      client: { request: async (r) => h.raw({ method: r.method, path: r.path, ...(r.body === undefined ? {} : { body: r.body }), ...(r.idempotencyKey === undefined ? {} : { idempotencyKey: r.idempotencyKey }), token: buildPersonToken({ sub: r.userId, tenantId: r.tenantId, ttlSeconds: 300, authTimeSec: Math.floor(Date.parse(r.signedInAt) / 1000) }, TEST_IDP.policy(), Date.now()) }) },
      verifyPin: (u, p) => (PINS[u] === undefined ? 'no_pin_issued' : PINS[u] === p ? 'ok' : 'wrong'), tenantId: T, storeId: 'SRE-T1', targetKind: 'rehearsal', demoTenantIds: ['pilot-demo'],
      dataDir: join(dir, 'imports'), pageHtml: readFileSync('scripts/import-page/index.html', 'utf8'), now: () => new Date(Date.parse('2026-12-02T14:00:00.000Z') + 1000 * tick++),
    });
    server = createServer((rq, rs) => { void app(rq, rs); });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const [name, rows] of [['EANCODE.xlsx', EAN], ['HSN.xlsx', HSN], ['Purchases.xlsx', BUYS], ['Stock Report.xlsx', stock('15,061.71')],
      ['Stock Report (off).xlsx', stock('15,061.72')], ['Distributor Invoice.xlsx', STRANGER]] as const) writeFileSync(join(dir, name), xlsx([...SHOP, ...rows]));
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
  }, 90_000);
  afterAll(async () => { await browser?.close(); await new Promise<void>((r) => server?.close(() => r())); });

  type Doc = { document: { getElementById(id: string): { textContent: string | null; hidden?: boolean } | null } };
  const textOf = async (page: Page, sel: string): Promise<string> => (await page.textContent(sel)) ?? '';
  const result = (page: Page) => textOf(page, '#checks-result');
  const waitResult = (page: Page, words: string) => page.waitForFunction((w) => ((globalThis as unknown as Doc).document.getElementById('checks-result')?.textContent ?? '').includes(w), words);
  const waitMsg = (page: Page, words: string) => page.waitForFunction((w) => ((globalThis as unknown as Doc).document.getElementById('msg')?.textContent ?? '').includes(w), words);
  const lines = (page: Page, tone: string) => page.locator(`#check-list .check[data-tone="${tone}"] .words`).allTextContents();
  const shot = async (page: Page, name: string, sel = '#checks'): Promise<void> => {
    if (SHOTS === undefined) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.locator(sel).screenshot({ path: join(SHOTS, name) });
  };
  const signIn = async (page: Page, who: string): Promise<void> => {
    await page.goto(`${base}/`);
    if (await page.isVisible('#signout')) { await page.click('#signout'); await page.waitForSelector('#signin:not([hidden])'); }
    await page.fill('#staff', who);
    await page.fill('#pin', PINS[who]!);
    await page.click('#signin-form button[type=submit]');
    await page.waitForSelector('#start:not([hidden]), #work:not([hidden])');
  };
  const f = (name: string) => join(dir, name);

  it('choose the files → the panel appears by itself → red names what is wrong → green → prepare → the second person\'s one Accept → loaded', { timeout: 120_000 }, async () => {
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => { errors.push(`a browser dialog: ${d.message()}`); void d.dismiss(); });
    await signIn(page, OWNER);
    // There is no "Read the files" button to press.
    expect(await page.locator('button', { hasText: 'Read the files' }).count()).toBe(0);
    expect(await textOf(page, '#read-how')).toBe('The page reads and checks the files as soon as you choose them.');

    // ── red: a file the page cannot tell, and (first time) no backup day — chosen, and the panel appears by itself ─────
    await page.setInputFiles('#f-all', [f('EANCODE.xlsx'), f('HSN.xlsx'), f('Purchases.xlsx'), f('Stock Report.xlsx'), f('Distributor Invoice.xlsx')]);
    await waitResult(page, '2 things to fix');
    expect(await result(page)).toBe('✗ 2 things to fix');
    expect(await lines(page, 'fail')).toEqual([
      'Distributor Invoice.xlsx is not a report this page reads (its columns are: Grn No, Item Id, Purchase Qty). Choose the barcode (EANCODE), HSN and Product wise Detail reports. Nothing was read.',
      'First time only: give the day the old system\'s backup was restored on another PC and checked (MG-02). The page remembers it after this.',
    ]);
    expect(await page.isVisible('#backup-label')).toBe(true);
    expect(await page.isVisible('#work')).toBe(false); // nothing was read
    // The backup day typed → read again by itself; the stranger is still named.
    await page.fill('#backup-on', '2026-12-01');
    await waitResult(page, '1 thing to fix');
    expect(await lines(page, 'fail')).toEqual(['Distributor Invoice.xlsx is not a report this page reads (its columns are: Grn No, Item Id, Purchase Qty). Choose the barcode (EANCODE), HSN and Product wise Detail reports. Nothing was read.']);
    expect((await lines(page, 'info'))[0]).toContain('Recognised: barcodes (EANCODE): EANCODE.xlsx · HSN and GST: HSN.xlsx · prices (Product wise Detail): Purchases.xlsx · opening stock (Stock Report): Stock Report.xlsx.');
    await shot(page, 'red-file-en.png');
    await page.click('#lang');
    expect(await result(page)).toBe('✗ சரிசெய்ய வேண்டியவை: 1');
    expect((await lines(page, 'fail'))[0]).toContain('Distributor Invoice.xlsx இந்தப் பக்கம் படிக்கும் அறிக்கை அல்ல');
    await shot(page, 'red-file-ta.png');
    await page.click('#lang');

    // ── red after reading: the Stock Report misses its total row by ₹0.01 — Prepare stays shut ───────────────────────
    await page.setInputFiles('#f-all', [f('EANCODE.xlsx'), f('HSN.xlsx'), f('Purchases.xlsx'), f('Stock Report (off).xlsx')]);
    await page.waitForSelector('#work:not([hidden])');
    await waitResult(page, '1 thing to fix');
    expect(await lines(page, 'fail')).toEqual(['The Stock Report does not add up: its lines come to ₹15,061.71, but its total row says ₹15,061.72 — a difference of ₹0.01. Take the report again in Bpal (Stock Report → Stock Summary → Product Summary) and choose the files again.']);
    expect(await page.isDisabled('#prepare-btn')).toBe(true);
    expect(await textOf(page, '#prepare-blocked')).toBe('Fix the red lines in the checks above first — Prepare opens when no line is red.');
    await shot(page, 'red-total-en.png');
    await page.click('#lang');
    expect((await lines(page, 'fail'))[0]).toContain('இருப்பு அறிக்கை கூடவில்லை');
    await shot(page, 'red-total-ta.png');
    await page.click('#lang');

    // ── green: the right files → All checks passed ──────────────────────────────────────────────────────────────────
    await page.click('#back');
    await page.waitForSelector('#start:not([hidden])');
    await page.setInputFiles('#f-all', [f('Stock Report.xlsx'), f('HSN.xlsx'), f('EANCODE.xlsx'), f('Purchases.xlsx')]);
    await waitResult(page, 'All checks passed');
    await page.waitForSelector('#work:not([hidden])');
    expect(await result(page)).toBe('✓ All checks passed');
    expect(await lines(page, 'fail')).toEqual([]);
    expect(await page.locator('#check-list .check[data-check="stock-total"] .words').textContent()).toBe('The Stock Report adds up: its lines come to ₹15,061.71 and Qty 176 — exactly its total row.');
    expect(await page.locator('#check-list .check[data-check="set-aside"] .words').textContent()).toBe('1 Stock Report line(s) set aside: 1 not in the item reports. They do not load; each reason is in "Download the opening stock lines".');
    expect(await page.locator('#check-list .check[data-check="as-at"] .words').textContent()).toContain('The opening stock is as at 2 December 2026');
    expect(await page.locator('#check-list .check[data-check="set-aside"] button').textContent()).toBe('Download the opening stock lines (Excel)');
    expect(await page.isDisabled('#prepare-btn')).toBe(false);
    expect(await page.isVisible('#prepare-blocked')).toBe(false);
    await shot(page, 'green-en.png');
    await page.click('#lang');
    expect(await result(page)).toBe('✓ எல்லாச் சோதனைகளும் சரி');
    expect(await page.locator('#check-list .check[data-check="stock-total"] .words').textContent()).toBe('இருப்பு அறிக்கை சரியாகக் கூடுகிறது: வரிகளின் கூட்டுத்தொகை ₹15,061.71, அளவு 176 — அதன் மொத்த வரிக்குச் சரியாகச் சமம்.');
    await shot(page, 'green-ta.png');
    await page.click('#lang');

    // ── the owner prepares ──────────────────────────────────────────────────────────────────────────────────────────
    await page.fill('#prep-pin', PINS[OWNER]!);
    await page.click('#prepare-btn');
    await waitMsg(page, 'Prepared ');
    await page.waitForSelector('#load-list .load-card');
    expect(await textOf(page, '#load-list .load-card .load-what')).toContain('— Waiting: a second person signs in on this page and presses Accept.');
    expect(await page.locator('#load-list .load-card button').count()).toBe(0); // the preparer has no Accept

    // ── the store manager signs in: the load opens by itself, the same panel, ONE Accept ────────────────────────────
    await signIn(page, MANAGER);
    await page.waitForSelector('#load-list .load-card button.accept');
    expect(await textOf(page, '#msg')).toContain('prepared by owner-01, waits for a second person\'s Accept. Read the checks, then press Accept.');
    expect(await result(page)).toBe('✓ All checks passed');
    expect(await page.locator('#load-list .load-card button').allTextContents()).toEqual(['Accept']);
    expect(await textOf(page, '#load-list .load-checks')).toBe('Checks when it was prepared: All checks passed (9 line(s), kept with the load).');
    await shot(page, 'accept-view-en.png', 'main');
    await page.click('#lang');
    expect(await page.locator('#load-list .load-card button').allTextContents()).toEqual(['ஏற்கிறேன்']);
    await shot(page, 'accept-view-ta.png', 'main');
    await page.click('#lang');
    await page.click('#load-list .load-card button.accept');
    await page.waitForSelector('#sheet:not([hidden])');
    expect(await textOf(page, '#sheet-title')).toMatch(/^Accept load bpal-.*-load-1\?$/);
    expect(await textOf(page, '#sheet-body')).toBe('You read the check panel: All checks passed. Your Accept records it, line by line, in your name. Then owner-01 loads it.');
    await shot(page, 'accept-sheet-en.png', '.sheet-box');
    // A wrong PIN is said inside the sheet; nothing is accepted.
    await page.getByRole('dialog').getByLabel('Your till PIN').fill('000000');
    await page.click('#sheet-ok');
    await page.waitForSelector('#sheet-msg:not([hidden])');
    expect(await textOf(page, '#sheet-msg')).toBe('That is not store-manager-01\'s till PIN. Nothing was done.');
    await page.getByRole('dialog').getByLabel('Your till PIN').fill(PINS[MANAGER]!);
    await page.click('#sheet-ok');
    await waitMsg(page, 'Accepted. owner-01 now signs in and presses Load.');
    expect(await page.isVisible('#sheet')).toBe(false);
    await page.waitForFunction(() => ((globalThis as unknown as { document: { querySelector(q: string): { textContent: string | null } | null } }).document.querySelector('#load-list .load-what')?.textContent ?? '').includes('Accepted by store-manager-01'));
    expect(await page.locator('#load-list .load-card button').count()).toBe(0);

    // ── the owner signs in: Load ────────────────────────────────────────────────────────────────────────────────────
    await signIn(page, OWNER);
    await page.waitForSelector('#load-list .load-card button.load');
    expect(await textOf(page, '#msg')).toContain('is accepted by store-manager-01. Press Load.');
    await page.click('#load-list .load-card button.load');
    await page.waitForSelector('#sheet:not([hidden])');
    await page.getByRole('dialog').getByLabel('Your till PIN').fill(PINS[OWNER]!);
    await page.click('#sheet-ok');
    await waitMsg(page, 'Loaded.');
    await page.waitForFunction(() => ((globalThis as unknown as { document: { querySelector(q: string): { textContent: string | null } | null } }).document.querySelector('#load-list .load-what')?.textContent ?? '').includes('LOADED'));

    const res = await h.raw({ method: 'GET', path: '/v1/inventory/availability', token: buildPersonToken({ sub: OWNER, tenantId: T, ttlSeconds: 300, authTimeSec: Math.floor(Date.now() / 1000) }, TEST_IDP.policy(), Date.now()) });
    const rows = (res.body as { rows: { productId: string; locationId: string; onHandMinor: number }[] }).rows.filter((r) => r.locationId === 'SRE-T1');
    expect(rows.map((r) => [r.productId, r.onHandMinor]).sort()).toEqual([['1008', 23], ['1033', 53]]);
    expect(errors).toEqual([]);
  });
});
