import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startEdge, type EdgeProcess } from '../../edge/store-edge/src/main';
import { apiHarness, TEST_IDP, TEST_PACK_KEY, type ApiHarness } from '../support/api-harness';
import type { HttpRequest } from '../../services/kernel/src/index';

/**
 * **OB-972 in a real Chromium (owner, 11 Dec 2026, in writing: "menu A").** Head office's real routes (in memory) and the
 * REAL store computer, which takes its store setup from head office like a shop's does.
 *   • The owner's menu: 174 screens, no note. On Settings he presses "Turn on Simple shop" (one press; recorded with who,
 *     when and why). When the store computer next takes its update, his menu has 161 (OB-980: Concessions stays) and its last line says
 *     "Simple shop is on — 13 screens hidden. Show all", linking to Settings. A hidden screen (Electronic shelf labels) still
 *     opens by its link. The store manager's menu has 142 and the note tells her to ask the owner (she cannot open Settings).
 *   • Tamil; a phone 360 px wide (no sideways scroll).
 *   • "Show all" → Settings → "Turn off Simple shop": every screen is back and the note is gone.
 * Screenshots (deviceScaleFactor 1) go to SRE_SCREENSHOT_DIR when it is set. Synthetic data only. Skips without a browser.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const HAVE_BROWSER = existsSync(CHROMIUM);
const SHOTS = process.env['SRE_SCREENSHOT_DIR'];
const S1 = 'br-1';
const TAMIL = /[஀-௿]/;

describe.skipIf(!HAVE_BROWSER)('OB-972 — the owner turns on Simple shop and the menu is shorter', () => {
  let browser: Browser;
  let h: ApiHarness;
  let box: EdgeProcess;
  let dir: string;
  const T = randomUUID();
  const savedFetch = globalThis.fetch;
  let n = 0;
  const call = (method: 'GET' | 'POST' | 'PUT', path: string, userId: string, body?: unknown) =>
    h.request({ method, path, userId, tenantId: T, branchId: S1, ...(method === 'GET' ? {} : { idempotencyKey: `ob972e-${n++}` }), ...(body === undefined ? {} : { body }) });

  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    h = apiHarness();
    await h.seedOwner(T, 'u-owner');
    await h.provisionRole(T, 'u-box', 'store_computer', [S1]);
    await h.provisionRole(T, 'u-mgr', 'store_manager', [S1]);
    for (const [id, body] of [['C1', { kind: 'company', name: 'SRE Retail' }], [S1, { kind: 'branch', name: 'SRE Hyper Market', parentId: 'C1', companyId: 'C1' }]] as const) {
      expect((await call('POST', `/v1/org/nodes/${id}`, 'u-owner', body)).status).toBeLessThan(300);
    }
    expect((await call('POST', `/v1/stores/${S1}/settings`, 'u-owner', { tradingDayCutoff: '02:00', staleAfterSeconds: 900, countApprovalThresholdMinor: 100_000, handoverToleranceMinor: 5_000, cashVarianceToleranceMinor: 5_000, privacySlaDays: 15, warehouseId: S1 })).status).toBeLessThan(300);
    globalThis.fetch = (async (url: string, init: RequestInit = {}): Promise<Response> => {
      if (url.startsWith('http://127.0.0.1:')) return savedFetch(url, init);
      const hdr = (init.headers ?? {}) as Record<string, string>;
      const u = new URL(url);
      const res = await h.raw({ method: (init.method ?? 'GET') as HttpRequest['method'], path: u.pathname, query: Object.fromEntries(u.searchParams), token: hdr['authorization']?.replace(/^Bearer /, ''), idempotencyKey: hdr['idempotency-key'], body: init.body === undefined ? undefined : JSON.parse(String(init.body)) as unknown });
      return new Response(JSON.stringify(res.body), { status: res.status, headers: { date: new Date().toUTCString() } });
    }) as unknown as typeof globalThis.fetch;
    dir = await mkdtemp(join(tmpdir(), 'sre-ob972-e2e-'));
    box = (await startEdge({
      EDGE_DATA_DIR: dir, EDGE_TENANT_ID: T, PACK_SIGNING_KEY: TEST_PACK_KEY, EDGE_CAPACITY_BYTES: '10485760', EDGE_LANE_PORT: '0', EDGE_SCREEN_PORT: '0', EDGE_APPS_DIR: 'apps',
      EDGE_SCREEN_TRUST_FORWARDED_USER: '1', EDGE_STORE_PACK_SOURCE: 'head-office', EDGE_STORE_ID: S1,
      CLOUD_API_URL: 'https://cloud.example.test', CLOUD_API_TOKEN: TEST_IDP.issue({ sub: 'u-box', tenantId: T, branchId: S1 }),
    }, () => {}))!;
    expect(await box.refreshStorePack!()).toMatchObject({ status: 'updated' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    if (SHOTS !== undefined) await mkdir(SHOTS, { recursive: true });
  }, 240_000);
  afterAll(async () => {
    await browser?.close();
    await box?.stop();
    globalThis.fetch = savedFetch;
    if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  });

  /** Open `path` on the store computer as `who`; every /v1 call the page makes reaches head office as that person. */
  async function open(who: string, path: string, viewport = { width: 1280, height: 900 }): Promise<{ page: Page; errors: string[]; status: number; close(): Promise<void> }> {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: 'block', extraHTTPHeaders: { 'x-sre-user': who } });
    await context.route('**/v1/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const raw = req.postData();
      const answer = await h.request({
        method: req.method() as 'GET', path: url.pathname, userId: who, tenantId: T, branchId: S1,
        ...(url.search === '' ? {} : { query: Object.fromEntries(url.searchParams) }),
        ...(req.method() === 'GET' ? {} : { idempotencyKey: req.headers()['idempotency-key'] ?? `k-${randomUUID()}` }),
        ...(raw === null || raw === '' ? {} : { body: JSON.parse(raw) as unknown }),
      });
      await route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify(answer.body ?? {}) });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const res = await page.goto(`http://127.0.0.1:${box.screens!.port}${path}`, { waitUntil: 'load' });
    return { page, errors, status: res?.status() ?? 0, close: () => context.close() };
  }
  const shot = async (page: Page, name: string): Promise<void> => { if (SHOTS !== undefined) await page.screenshot({ path: join(SHOTS, name) }); };
  /** The screens the menu offers (the workspaces — not the pinned / recent shortcuts). */
  const menuCount = async (page: Page): Promise<number> => {
    await page.waitForSelector('#sre-menu .group-section', { state: 'attached' });
    return page.$$eval('#sre-menu .group-section:not(.sre-quick) li a', (as) => as.length);
  };
  /** Wait until `selector`'s text matches `pattern`. */
  const textMatches = async (page: Page, selector: string, pattern: RegExp): Promise<void> => {
    await expect.poll(async () => (await page.textContent(selector).catch(() => null)) ?? '', { timeout: 15_000 }).toMatch(pattern);
  };
  const note = async (page: Page): Promise<string | null> => page.$eval('#sre-menu .sre-simple-shop', (p) => p.textContent).catch(() => null);

  it('turned on in one press, the menus are shorter and say so; a hidden screen opens by its link; Tamil; phone; turned off, all back', async () => {
    // ── Before: every screen, no note ──
    const before = await open('u-owner', '/manager/');
    expect(await menuCount(before.page)).toBe(174);
    expect(await note(before.page)).toBeNull();
    await before.close();

    // ── Settings: one press ──
    const s = await open('u-owner', '/settings/');
    await s.page.waitForSelector('#simple-shop:not([hidden])');
    await textMatches(s.page, '#simple-shop-state', /Off/);
    await shot(s.page, 'desk-1280-en-settings-off.png');
    await s.page.click('#simple-shop-toggle');
    await textMatches(s.page, '#simple-shop-status', /^Saved/);
    expect(await s.page.textContent('#simple-shop-status')).toMatch(/within 5 minutes/);
    await textMatches(s.page, '#simple-shop-state', /^On/);
    expect(await s.page.textContent('#simple-shop-toggle')).toMatch(/Turn off Simple shop/);
    await shot(s.page, 'desk-1280-en-settings-on.png');
    expect(s.errors).toEqual([]);
    await s.close();
    const history = (await call('GET', '/v1/platform/config/menu.simple_shop/history', 'u-owner')).body as { versions: { version: number; value: unknown; author: string; reason: string }[] };
    expect(history.versions).toEqual([expect.objectContaining({ version: 1, value: true, author: 'u-owner', reason: 'Simple shop switched on from Settings' })]);

    // ── The store computer takes its update: the owner's menu is 161, and its last line says so ──
    expect(await box.refreshStorePack!()).toMatchObject({ status: 'updated' });
    const owner = await open('u-owner', '/manager/');
    expect(await menuCount(owner.page)).toBe(161);
    expect(await note(owner.page)).toMatch(/^Simple shop is on — 13 screens hidden\.\s*Show all$/);
    expect(await owner.page.getAttribute('#sre-menu .sre-simple-shop a', 'href')).toBe('/settings#simple-shop');
    expect(await owner.page.$$eval('#sre-menu a[href="/esl"]', (as) => as.length)).toBe(0);
    await owner.page.click('#sre-menu button.sre-more-toggle');
    await owner.page.$eval('#sre-menu .groups', (g) => { g.scrollTop = g.scrollHeight; });
    await shot(owner.page, 'desk-1280-en-menu-simple-shop-on.png');
    expect(owner.errors).toEqual([]);
    await owner.close();

    // ── A hidden screen still opens by its link ──
    const esl = await open('u-owner', '/esl/');
    expect(esl.status).toBe(200);
    await esl.page.waitForSelector('#sre-menu .sre-simple-shop', { state: 'attached' });
    await esl.close();

    // ── The store manager: 142, and the note does not offer a page she cannot open ──
    const mgr = await open('u-mgr', '/manager/');
    expect(await menuCount(mgr.page)).toBe(142);
    expect(await note(mgr.page)).toMatch(/^Simple shop is on — 12 screens hidden\. Ask the owner to switch it off on Settings\.$/);
    expect(await mgr.page.$$('#sre-menu .sre-simple-shop a')).toHaveLength(0);
    await mgr.close();

    // ── Tamil, on Settings ──
    const ta = await open('u-owner', '/settings/');
    await ta.page.waitForSelector('#sre-menu .sre-simple-shop', { state: 'attached' });
    await textMatches(ta.page, '#simple-shop-state', /^On/);
    await ta.page.click('#lang');
    await textMatches(ta.page, '#sre-menu .sre-simple-shop', /[஀-௿]/);
    expect(await note(ta.page)).toMatch(/^எளிய கடை இயக்கத்தில் உள்ளது — 13 திரைகள் மறைக்கப்பட்டுள்ளன\.\s*அனைத்தையும் காட்டு$/);
    for (const sel of ['#simple-shop-h', '#simple-shop-lead', '#simple-shop-state', '#simple-shop-toggle']) expect(await ta.page.textContent(sel), sel).toMatch(TAMIL);
    expect(await ta.page.textContent('#simple-shop-toggle')).not.toMatch(/[A-Za-z]{3}/);
    await shot(ta.page, 'desk-1280-ta-settings-on.png');
    expect(ta.errors).toEqual([]);
    await ta.close();

    // ── A phone, 360 px: no sideways scroll; the note is in the menu drawer ──
    const phone = await open('u-owner', '/settings/', { width: 360, height: 780 });
    await phone.page.waitForSelector('#simple-shop:not([hidden])');
    await textMatches(phone.page, '#simple-shop-state', /^On/);
    expect(await phone.page.$eval('html', (html) => html.scrollWidth)).toBeLessThanOrEqual(360);
    await phone.page.locator('#simple-shop').scrollIntoViewIfNeeded();
    await shot(phone.page, 'phone-360-en-settings-on.png');
    await phone.close();

    // ── "Show all" → Settings → Turn off: every screen is back ──
    const back = await open('u-owner', '/manager/');
    await back.page.locator('#sre-menu .sre-simple-shop a').scrollIntoViewIfNeeded();
    await back.page.click('#sre-menu .sre-simple-shop a');
    await back.page.waitForURL(/\/settings\/?#simple-shop$/);
    await textMatches(back.page, '#simple-shop-state', /^On/);
    await back.page.click('#simple-shop-toggle');
    await textMatches(back.page, '#simple-shop-state', /^Off/);
    await back.close();
    expect(await box.refreshStorePack!()).toMatchObject({ status: 'updated' });
    const after = await open('u-owner', '/manager/');
    expect(await menuCount(after.page)).toBe(174);
    expect(await note(after.page)).toBeNull();
    await after.close();
    const versions = ((await call('GET', '/v1/platform/config/menu.simple_shop/history', 'u-owner')).body as { versions: { value: unknown; reason: string }[] }).versions;
    expect(versions.map((v) => [v.value, v.reason])).toEqual([[true, 'Simple shop switched on from Settings'], [false, 'Simple shop switched off from Settings']]);
  }, 240_000);
});
