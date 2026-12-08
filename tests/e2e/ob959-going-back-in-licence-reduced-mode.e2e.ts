import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { generateKeyPairSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startEdge } from '../../edge/store-edge/src/main';
import { GO_BACK_FILE, REFUSAL_WORDS, UPDATE_REQUEST_FILE } from '../../edge/store-edge/src/update-page';
import { GO_BACK_KIND } from '../../scripts/lib/store-pc-updater.mjs';
import { prepareTillBox, pinOf } from '../support/till-operator';

/**
 * **OB-959 · D-183 in a real Chromium (owner, 8 Dec 2026, in writing: "My answer is B: allow going back even in reduced
 * mode. Every other rule stays: owner only, my own PIN, no till shift open, backup first.")**
 *
 *   A store-PC copy whose release carries the seller's public key, with no licence loaded and the setup period long
 *   over: REDUCED MODE. On Software update the Update button is replaced by the reduced-mode words (an update stays
 *   refused), while "Go back to 1.0.2005" is offered with the same words as always; the owner goes back with his own PIN
 *   and the request left for the updater says it was made in reduced mode. English, then Tamil. And an earlier version
 *   that would not keep the licence is named but not offered.
 *
 * Screenshots (deviceScaleFactor 1) go to SRE_SCREENSHOT_DIR when it is set. Synthetic data only. Skips without a browser.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const HAVE_BROWSER = existsSync(CHROMIUM);
const SHOTS = process.env['SRE_SCREENSHOT_DIR'];
const KEY = ['ob959', 'reduced', 'go', 'back'].join('-').padEnd(48, '0');
const TAMIL = /[஀-௿]/;
const PACK = {
  version: 1,
  policies: { storeId: 'store-1', branchId: 'store-1', branchName: 'SRE Hyper Market', tradingDayCutoff: '00:00', warehouseId: 'wh-1' },
  lossPreventionRules: [], devices: [],
  roles: [{ id: 'owner', name: 'Owner', permissions: ['identity.self.read', 'platform.setup.write'] }],
  roleAssignments: [{ userId: 'u-owner', roleId: 'owner', branchScope: 'all' }],
};
const KEEPS = { kind: GO_BACK_KIND, checkedAt: '2026-12-08T03:00:00.000Z', state: 'available', running: '1.0.2012', previous: '1.0.2005', said: 'kept whole', problems: [], licence: 'kept' };

describe.skipIf(!HAVE_BROWSER)('OB-959 — in licence reduced mode the owner may go back; an update stays refused', () => {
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

  async function reducedStorePc(goBack: Record<string, unknown>): Promise<{ base: string; dir: string }> {
    const dir = await mkdtemp(join(tmpdir(), 'sre-ob959-e2e-'));
    const release = await mkdtemp(join(tmpdir(), 'sre-ob959-release-'));
    dirs.push(dir, `${dir}-witness`, release);
    await symlink(resolve('apps'), join(release, 'apps'), 'dir');
    await writeFile(join(release, 'licence-signing.pub'), generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }) as string);
    await mkdir(join(dir, 'licence'), { recursive: true });
    await writeFile(join(dir, 'licence', 'licensing-first-seen.json'), JSON.stringify({ kind: 'sre-licensing-first-seen-v1', firstSeenOn: '2020-01-01' }));
    const statusDir = join(dir, 'status');
    await mkdir(statusDir, { recursive: true });
    await writeFile(join(statusDir, 'update-check.json'), JSON.stringify({ kind: 'sre-store-pc-update-check-v1', checkedAt: '2026-12-08T03:00:00.000Z', running: '1.0.2012', withKey: false, state: 'available', latest: '1.0.2020', tag: 'store-pc-v1.0.2020', commit: 'a'.repeat(40), sha256: 'b'.repeat(64), said: 'A newer signed version is ready.' }));
    await writeFile(join(statusDir, GO_BACK_FILE), JSON.stringify(goBack));
    const edge = (await startEdge({
      EDGE_DATA_DIR: dir, EDGE_TENANT_ID: 't-sre', PACK_SIGNING_KEY: KEY, EDGE_CAPACITY_BYTES: '10485760',
      EDGE_LANE_PORT: '0', EDGE_LANE_ID: 'lane-1', EDGE_SCREEN_PORT: '0', EDGE_APPS_DIR: join(release, 'apps'), EDGE_OFFICE_SIGN_IN: 'pin',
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

  it('Update is refused in plain words; Go back is offered; the owner goes back with his own PIN — then the same page in Tamil', async () => {
    const { base, dir } = await reducedStorePc(KEEPS);
    const { page, errors } = await ownerOnTheUpdatePage(base);
    expect(await page.isVisible('#update-button')).toBe(false);
    expect(await page.innerText('#update-licence-reduced')).toBe(REFUSAL_WORDS.licence_reduced.en);
    expect(await page.innerText('#go-back-button')).toBe('Go back to 1.0.2005');
    await shot(page, 'ob959-update-page-reduced-mode-en.png');
    await page.click('#go-back-button');
    expect(await page.innerText('#go-back-sheet')).toContain('Go back from version 1.0.2012 to version 1.0.2005?');
    await page.fill('#go-back-pin', pinOf('u-owner'));
    await page.click('#go-back-confirm');
    await page.waitForFunction("document.getElementById('go-back-answer').className === 'ok'");
    expect(await page.innerText('#go-back-answer')).toContain('Going back from version 1.0.2012 to version 1.0.2005 is requested, in your name.');
    await shot(page, 'ob959-go-back-requested-reduced-mode-en.png');
    expect(JSON.parse(readFileSync(join(dir, UPDATE_REQUEST_FILE), 'utf8'))).toMatchObject({ kind: 'sre-store-pc-go-back-request-v1', requestedBy: 'u-owner', version: '1.0.2005', licenceReduced: true });

    const fresh = await reducedStorePc(KEEPS);
    const ta = await ownerOnTheUpdatePage(fresh.base);
    await ta.page.click('#sre-lang-switch');
    await ta.page.waitForFunction('document.documentElement.lang === "ta"');
    expect(await ta.page.innerText('#update-licence-reduced')).toBe(REFUSAL_WORDS.licence_reduced.ta);
    expect(await ta.page.innerText('#go-back-button')).toBe('1.0.2005-க்குத் திரும்பவும்');
    expect(await ta.page.innerText('main')).not.toMatch(/Go back to|reduced mode/);
    await shot(ta.page, 'ob959-update-page-reduced-mode-ta.png');
    expect([...errors, ...ta.errors]).toEqual([]);
  }, 120_000);

  it('an earlier version that would not keep the licence: named, no button, in plain words (English and Tamil)', async () => {
    const { base } = await reducedStorePc({ ...KEEPS, licence: 'not-kept' });
    const { page, errors } = await ownerOnTheUpdatePage(base);
    expect(await page.isVisible('#go-back-button')).toBe(false);
    expect(await page.innerText('#go-back-licence-not-kept')).toContain('the licence is in reduced mode and that version would not keep it');
    await shot(page, 'ob959-go-back-licence-not-kept-en.png');
    await page.click('#sre-lang-switch');
    await page.waitForFunction('document.documentElement.lang === "ta"');
    expect(await page.innerText('#go-back-licence-not-kept')).toMatch(TAMIL);
    await shot(page, 'ob959-go-back-licence-not-kept-ta.png');
    expect(errors).toEqual([]);
  }, 120_000);
});
