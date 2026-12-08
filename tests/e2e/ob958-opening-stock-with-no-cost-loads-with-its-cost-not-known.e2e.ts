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
 * OB-958 (owner, 8 Dec 2026, in writing: "My answer is B: load the quantity with its cost 'not known' until a person types
 * it. Never load it at zero cost. Show me on the Import page how many lines were loaded this way, and give me a list of
 * them so the cost can be typed.") · D-182 — on the store PC's Import page, in a real browser, as the owner and the store
 * manager do it: Bpal's Stock Report holds the soap at Qty 5, Amount 0 → the check panel shows ONE amber line with the
 * count (never red) → the opening stock part shows a "Cost not known" tile, the same words and the list, each item saying
 * "Cost: not known" → Tamil → prepared → the store manager's load card says it → accepted → loaded: the soap is on hand,
 * and the list still shows it, now "Loaded", with the download. Made-up data.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const SHOTS = process.env['SRE_SHOTS_DIR'];
const OWNER = 'owner-01';
const MANAGER = 'store-manager-01';
const PINS: Record<string, string> = { [OWNER]: '111111', [MANAGER]: '222222' };
const SHOP = [['TEST SHOP'], ['1 Test Road']];
const EAN = [['Item Id', 'Item Name', 'EanCode'], ['1008', 'TEST TEA 250G', '8901234567890'], ['1040', 'TEST SOAP 100G', '8901234567906']];
const HSN = [['Item Id', 'Item Name', 'Hsn Code', 'Item Quantity', 'Gst %'], ['1008', 'TEST TEA 250G', '09023020', '50', '5'], ['1040', 'TEST SOAP 100G', '34011190', '30', '18']];
const BUYS = [['Purc Date', 'Purc No', 'Item Id', 'Cost', 'NetCost', 'Selling', 'MRP'], ['01/12/2026', '1', '1008', '87.90', '87.90', '95', '100'], ['01/12/2026', '1', '1040', '30', '30', '38', '40']];
const STOCK = [['From Date : 01/12/2026', '', 'To Date : 08/12/2026'],
  ['Item Id', 'Item Name', 'MRP', 'Selling', 'Qty', 'Amount', 'Mrp Value', 'Selling Value'],
  ['1008', 'TEST TEA 250G', '100', '95', '23', '2,021.71', '2300', '2185'],
  ['1040', 'TEST SOAP 100G', '40', '38', '5', '0', '200', '190'],
  ['Total : 2', '', '', '', '28', '2,021.71', '', '']];

describe.skipIf(!existsSync(CHROMIUM))('OB-958: a Stock Report line with no cost loads with its cost not known — on the Import page, by clicking', () => {
  let browser: Browser; let server: Server; let base = ''; let dir = ''; let h: ApiHarness; let T = '';
  beforeAll(async () => {
    h = apiHarness();
    T = randomUUID();
    await h.seedOwner(T, OWNER);
    await aStoreWithRules(h, T, OWNER, 'SRE-T1', 0);
    await h.provisionRole(T, MANAGER, 'store_manager');
    const token = (sub: string) => buildPersonToken({ sub, tenantId: T, ttlSeconds: 300, authTimeSec: Math.floor(Date.now() / 1000) }, TEST_IDP.policy(), Date.now());
    await h.raw({ method: 'POST', path: '/v1/migration/exceptions', body: { exceptions: [] }, token: token(OWNER) });
    dir = mkdtempSync(join(tmpdir(), 'sre-import-958-'));
    let tick = 0;
    const app = createImportApp({
      client: { request: async (r) => h.raw({ method: r.method, path: r.path, ...(r.body === undefined ? {} : { body: r.body }), ...(r.idempotencyKey === undefined ? {} : { idempotencyKey: r.idempotencyKey }), token: buildPersonToken({ sub: r.userId, tenantId: r.tenantId, ttlSeconds: 300, authTimeSec: Math.floor(Date.parse(r.signedInAt) / 1000) }, TEST_IDP.policy(), Date.now()) }) },
      verifyPin: (u, p) => (PINS[u] === undefined ? 'no_pin_issued' : PINS[u] === p ? 'ok' : 'wrong'), tenantId: T, storeId: 'SRE-T1', targetKind: 'rehearsal', demoTenantIds: ['pilot-demo'],
      dataDir: join(dir, 'imports'), pageHtml: readFileSync('scripts/import-page/index.html', 'utf8'), now: () => new Date(Date.parse('2026-12-08T14:00:00.000Z') + 1000 * tick++),
    });
    server = createServer((rq, rs) => { void app(rq, rs); });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const [name, rows] of [['EANCODE.xlsx', EAN], ['HSN.xlsx', HSN], ['Purchases.xlsx', BUYS], ['Stock Report.xlsx', STOCK]] as const) writeFileSync(join(dir, name), xlsx([...SHOP, ...rows]));
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
  }, 90_000);
  afterAll(async () => { await browser?.close(); await new Promise<void>((r) => server?.close(() => r())); });

  type Doc = { document: { getElementById(id: string): { textContent: string | null } | null; querySelector(q: string): { textContent: string | null } | null } };
  const textOf = async (page: Page, sel: string): Promise<string> => (await page.textContent(sel)) ?? '';
  const waitResult = (page: Page, words: string) => page.waitForFunction((w) => ((globalThis as unknown as Doc).document.getElementById('checks-result')?.textContent ?? '').includes(w), words);
  const waitMsg = (page: Page, words: string) => page.waitForFunction((w) => ((globalThis as unknown as Doc).document.getElementById('msg')?.textContent ?? '').includes(w), words);
  const shot = async (page: Page, name: string, sel: string): Promise<void> => {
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

  it('the panel counts it (amber) → the list says "Cost: not known" (English, Tamil) → prepared → the second person sees it → loaded, still listed, downloadable', { timeout: 120_000 }, async () => {
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true })).newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => { errors.push(`a browser dialog: ${d.message()}`); void d.dismiss(); });
    await signIn(page, OWNER);
    await page.fill('#backup-on', '2026-12-07');
    await page.setInputFiles('#f-all', [f('Stock Report.xlsx'), f('HSN.xlsx'), f('EANCODE.xlsx'), f('Purchases.xlsx')]);
    await page.waitForSelector('#work:not([hidden])');
    await waitResult(page, 'All checks passed');

    // ── the panel: ONE amber line with the count — not red, Prepare stays open ─────────────────────────────────────────
    const line = page.locator('#check-list .check[data-check="cost-not-known"]');
    expect(await line.getAttribute('data-tone')).toBe('warn');
    expect(await line.locator('.words').textContent()).toBe('1 item line(s) load with cost not known — type their cost on the office screen “Opening stock cost” (Stock & counts); a second person approves it. Bpal gives them no cost (Amount 0), so their quantity loads and their cost stays "not known" — never zero — and they are left out of every stock value until a person types it. The list: "Show: Cost not known" below.');
    expect(await page.isDisabled('#prepare-btn')).toBe(false);
    await shot(page, 'panel-cost-not-known-en.png', '#checks');

    // ── the list: the "Cost not known" tile → the soap, "Cost: not known", no value of its own ──────────────────────────
    expect(await page.isVisible('#stock-no-cost')).toBe(true);
    expect(await textOf(page, '#stock-no-cost')).toContain('1 item line(s) load with cost not known — type their cost on the office screen “Opening stock cost” (Stock & counts); a second person approves it.');
    await page.click('#tile-no-cost');
    await page.waitForSelector('#stock-lines .stock-line[data-cost-not-known="yes"]');
    const cards = page.locator('#stock-lines .stock-line');
    expect(await cards.count()).toBe(1);
    expect(await cards.first().locator('.what').textContent()).toBe('TEST SOAP 100G — Goes into the next load');
    expect(await cards.first().locator('.cost').textContent()).toBe('Cost: not known');
    expect(await cards.first().locator('.nums').first().textContent()).toBe('Line 6 · item 1040 · MRP ₹40.00 · selling ₹38.00 · Qty 5 pieces');
    expect(await page.inputValue('#stock-show')).toBe('cost_not_known');
    expect(await page.isVisible('#dl-no-cost')).toBe(true);
    expect(await textOf(page, '#dl-no-cost')).toBe('Download the items with cost not known (Excel)');
    await shot(page, 'list-cost-not-known-en.png', '#stock');

    // ── Tamil, the same ─────────────────────────────────────────────────────────────────────────────────────────────────
    await page.click('#lang');
    expect(await line.locator('.words').textContent()).toContain('1 பொருள் வரிகள் அடக்க விலை தெரியாமல் ஏறும்');
    expect(await cards.first().locator('.cost').textContent()).toBe('அடக்க விலை: தெரியாது');
    expect(await textOf(page, '#dl-no-cost')).toBe('விலை தெரியாத பொருட்களைப் பதிவிறக்கு (Excel)');
    await shot(page, 'panel-cost-not-known-ta.png', '#checks');
    await shot(page, 'list-cost-not-known-ta.png', '#stock');
    await page.click('#lang');

    // ── prepared; the store manager's load card says it; one Accept ─────────────────────────────────────────────────────
    await page.fill('#prep-pin', PINS[OWNER]!);
    await page.click('#prepare-btn');
    await waitMsg(page, 'Prepared ');
    await signIn(page, MANAGER);
    await page.waitForSelector('#load-list .load-card button.accept');
    expect(await textOf(page, '#load-list .load-stock')).toContain('1 item line(s) load with cost not known — not in that value; type their cost on the office screen “Opening stock cost”.');
    expect(await page.locator('#check-list .check[data-check="cost-not-known"]').getAttribute('data-tone')).toBe('warn');
    await shot(page, 'accept-view-cost-not-known-en.png', 'main');
    await page.click('#load-list .load-card button.accept');
    await page.waitForSelector('#sheet:not([hidden])');
    await page.getByRole('dialog').getByLabel('Your till PIN').fill(PINS[MANAGER]!);
    await page.click('#sheet-ok');
    await waitMsg(page, 'Accepted.');

    // ── the owner loads; the soap is on hand, and still on the list — now "Loaded" ─────────────────────────────────────
    await signIn(page, OWNER);
    await page.waitForSelector('#load-list .load-card button.load');
    await page.click('#load-list .load-card button.load');
    await page.waitForSelector('#sheet:not([hidden])');
    await page.getByRole('dialog').getByLabel('Your till PIN').fill(PINS[OWNER]!);
    await page.click('#sheet-ok');
    await waitMsg(page, 'Loaded.');
    await page.waitForFunction(() => ((globalThis as unknown as Doc).document.querySelector('#load-list .load-what')?.textContent ?? '').includes('LOADED'));
    await page.click('#tile-no-cost');
    await page.waitForFunction(() => ((globalThis as unknown as Doc).document.querySelector('#stock-lines .stock-line .what')?.textContent ?? '').includes('Loaded'));
    expect(await page.locator('#stock-lines .stock-line .cost').allTextContents()).toEqual(['Cost: not known']);
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#dl-no-cost')]);
    expect(download.suggestedFilename()).toMatch(/-cost-not-known\.csv$/);
    expect(readFileSync(await download.path(), 'utf8')).toContain('6,1040,TEST SOAP 100G,5,pcs,40.00,not known,loaded,2026-12-08');

    const res = await h.raw({ method: 'GET', path: '/v1/inventory/valuation', token: buildPersonToken({ sub: OWNER, tenantId: T, ttlSeconds: 300, authTimeSec: Math.floor(Date.now() / 1000) }, TEST_IDP.policy(), Date.now()) });
    const body = res.body as { rows: { productId: string; onHandMinor: number; value: { minor: number }; unvaluedMinor: number }[]; notValued?: { words: string } };
    expect(body.rows.filter((r) => r.productId === '1040').map((r) => [r.onHandMinor, r.value.minor, r.unvaluedMinor])).toEqual([[5, 0, 5]]);
    expect(body.notValued?.words).toBe('₹2,021.71 — 1 item has no cost yet (not in this value)');
    expect(errors).toEqual([]);
  });
});
