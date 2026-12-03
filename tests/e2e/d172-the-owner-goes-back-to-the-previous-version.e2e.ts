import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startEdge } from '../../edge/store-edge/src/main';
import { GO_BACK_FILE, UPDATE_REQUEST_FILE } from '../../edge/store-edge/src/update-page';
import { GO_BACK_KIND } from '../../scripts/lib/store-pc-updater.mjs';
import { prepareTillBox, pinOf } from '../support/till-operator';

/**
 * **D-172 · OB-948 in a real Chromium, on a store-PC copy (office PIN sign-in on): the owner goes back to the previous
 * version after an update, as he would.**
 *
 *   Software update → "Go back to 1.0.2005" → the confirm sheet names both versions and what happens → Cancel closes it
 *   → again, his own PIN → "Yes, go back to 1.0.2005" → the page says it is requested in his name, and the request is
 *   left for the updater. The same in Tamil. And when the shop's data has moved on in a way the earlier version cannot
 *   read, the page says so and offers no button.
 *
 * Screenshots (deviceScaleFactor 1) go to SRE_SCREENSHOT_DIR when it is set. Synthetic data only. Skips without a browser.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const HAVE_BROWSER = existsSync(CHROMIUM);
const SHOTS = process.env['SRE_SCREENSHOT_DIR'];
const KEY = ['d172', 'go', 'back', 'e2e'].join('-').padEnd(48, '0');
const TAMIL = /[஀-௿]/;
const PACK = {
  version: 1,
  policies: { storeId: 'store-1', branchId: 'store-1', branchName: 'SRE Hyper Market', tradingDayCutoff: '00:00', warehouseId: 'wh-1' },
  lossPreventionRules: [], devices: [],
  roles: [{ id: 'owner', name: 'Owner', permissions: ['identity.self.read', 'platform.setup.write'] }],
  roleAssignments: [{ userId: 'u-owner', roleId: 'owner', branchScope: 'all' }],
};
const AVAILABLE = { kind: GO_BACK_KIND, checkedAt: '2026-12-03T03:00:00.000Z', state: 'available', running: '1.0.2012', previous: '1.0.2005', said: 'kept whole', problems: [] };

describe.skipIf(!HAVE_BROWSER)('D-172 — the owner goes back to the previous version from the Software update page', () => {
  let browser: Browser;
  const dirs: string[] = [];
  const stops: (() => Promise<void>)[] = [];
  beforeAll(async () => {
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    if (SHOTS !== undefined) await mkdir(SHOTS, { recursive: true });
  }, 60_000);
  afterAll(async () => { await browser?.close(); });
  afterEach(async () => {
    for (const stop of stops.splice(0).reverse()) await stop();
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
  });
  const shot = async (page: Page, name: string): Promise<void> => { if (SHOTS !== undefined) await page.screenshot({ path: join(SHOTS, name), fullPage: true }); };

  async function storePc(goBack: Record<string, unknown>): Promise<{ base: string; dir: string }> {
    const dir = await mkdtemp(join(tmpdir(), 'sre-d172-e2e-'));
    dirs.push(dir, `${dir}-witness`);
    const statusDir = join(dir, 'status');
    await mkdir(statusDir, { recursive: true });
    await writeFile(join(statusDir, 'update-check.json'), JSON.stringify({ kind: 'sre-store-pc-update-check-v1', checkedAt: '2026-12-03T03:00:00.000Z', running: '1.0.2012', state: 'up-to-date', latest: '1.0.2012', said: 'This PC runs the newest version.' }));
    await writeFile(join(statusDir, GO_BACK_FILE), JSON.stringify(goBack));
    const edge = (await startEdge({
      EDGE_DATA_DIR: dir, EDGE_TENANT_ID: 't-sre', PACK_SIGNING_KEY: KEY, EDGE_CAPACITY_BYTES: '10485760',
      EDGE_LANE_PORT: '0', EDGE_LANE_ID: 'lane-1', EDGE_SCREEN_PORT: '0', EDGE_APPS_DIR: 'apps', EDGE_OFFICE_SIGN_IN: 'pin',
      EDGE_STORE_COMPUTER_STATUS_FILE: join(statusDir, 'store-computer-status.json'),
      ...await prepareTillBox({ dir, key: KEY, pack: PACK, people: [{ userId: 'u-owner', displayName: 'The Owner' }] }),
    }, () => {}))!;
    stops.push(() => edge.stop());
    return { base: `http://127.0.0.1:${edge.screens!.port}`, dir };
  }

  async function ownerOnTheUpdatePage(base: string): Promise<{ page: Page; errors: string[] }> {
    const c = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    stops.push(() => c.close());
    const page = await c.newPage();
    page.setDefaultTimeout(15_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/update/`, { waitUntil: 'load' });
    await page.fill('#office-staff', 'u-owner');
    await page.fill('#office-pin', pinOf('u-owner'));
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('#office-submit')]);
    expect(page.url()).toBe(`${base}/update/`);
    return { page, errors };
  }

  it('Go back → the confirm sheet names both versions → Cancel → again, PIN, Yes → requested in his name; then the same page in Tamil', async () => {
    const { base, dir } = await storePc(AVAILABLE);
    const { page, errors } = await ownerOnTheUpdatePage(base);
    expect(await page.isVisible('#go-back-sheet')).toBe(false);
    await shot(page, 'd172-update-page-go-back-en.png');
    await page.click('#go-back-button');
    expect(await page.isVisible('#go-back-sheet')).toBe(true);
    const sheet = await page.innerText('#go-back-sheet');
    expect(sheet).toContain('Go back from version 1.0.2012 to version 1.0.2005?');
    expect(sheet).toContain('A backup is taken to the backup drive first.');
    expect(sheet).not.toMatch(TAMIL);
    await shot(page, 'd172-go-back-confirm-sheet-en.png');
    await page.click('#go-back-cancel');
    expect(await page.isVisible('#go-back-sheet')).toBe(false);
    expect(existsSync(join(dir, UPDATE_REQUEST_FILE))).toBe(false);

    await page.click('#go-back-button');
    await page.fill('#go-back-pin', pinOf('u-owner'));
    await page.click('#go-back-confirm');
    await page.waitForFunction("document.getElementById('go-back-answer').className === 'ok'");
    expect(await page.innerText('#go-back-answer')).toContain('Going back from version 1.0.2012 to version 1.0.2005 is requested, in your name.');
    await shot(page, 'd172-go-back-requested-en.png');
    expect(JSON.parse(readFileSync(join(dir, UPDATE_REQUEST_FILE), 'utf8'))).toMatchObject({ kind: 'sre-store-pc-go-back-request-v1', requestedBy: 'u-owner', version: '1.0.2005', from: '1.0.2012' });

    // The page again: it says going back was asked for; nothing to press. Then the switch: Tamil only.
    await page.goto(`${base}/update/`, { waitUntil: 'load' });
    expect(await page.innerText('#waiting')).toContain('Going back was asked for at');
    expect(await page.isVisible('#go-back-button')).toBe(false);
    await page.click('#sre-lang-switch');
    await page.waitForFunction('document.documentElement.lang === "ta"');
    const ta = await page.innerText('main');
    expect(ta).toMatch(TAMIL);
    expect(ta).not.toMatch(/Software update|Going back was asked/);
    await shot(page, 'd172-update-page-waiting-ta.png');
    expect(errors).toEqual([]);
  }, 120_000);

  it('in Tamil: the button and the confirm sheet in Tamil only', async () => {
    const { base } = await storePc(AVAILABLE);
    const { page, errors } = await ownerOnTheUpdatePage(base);
    await page.click('#sre-lang-switch');
    await page.waitForFunction('document.documentElement.lang === "ta"');
    expect(await page.innerText('#go-back-button')).toBe('1.0.2005-க்குத் திரும்பவும்');
    await page.click('#go-back-button');
    const sheet = await page.innerText('#go-back-sheet');
    expect(sheet).toContain('பதிப்பு 1.0.2012-இலிருந்து பதிப்பு 1.0.2005-க்குத் திரும்பவா?');
    expect(sheet).not.toMatch(/Go back from|backup drive|Cancel/);
    await shot(page, 'd172-go-back-confirm-sheet-ta.png');
    expect(errors).toEqual([]);
  }, 120_000);

  it('the shop\'s data has moved on in a way the earlier version cannot read: the page says so, and there is no button', async () => {
    const { base } = await storePc({ ...AVAILABLE, state: 'not-safe', said: 'the database step 0001 differs', problems: ['x'] });
    const { page, errors } = await ownerOnTheUpdatePage(base);
    expect(await page.isVisible('#go-back-button')).toBe(false);
    expect(await page.innerText('#go-back-not-safe')).toContain('Going back is refused so that no data is at risk.');
    await shot(page, 'd172-go-back-not-safe-en.png');
    await page.click('#sre-lang-switch');
    await page.waitForFunction('document.documentElement.lang === "ta"');
    expect(await page.innerText('#go-back-not-safe')).toMatch(TAMIL);
    await shot(page, 'd172-go-back-not-safe-ta.png');
    expect(errors).toEqual([]);
  }, 120_000);
});
