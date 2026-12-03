import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startEdge } from '../../edge/store-edge/src/main';
import { writeSignedPack } from '../../edge/store-edge/src/signed-pack-file';
import { hmacSigner, publishPack } from '../../services/catalogue/src/index';
import type { CatalogueSnapshot } from '../../packages/catalogue/src/catalogue';
import { ROLE_CATALOGUE } from '../../services/api/src/roles';
import { prepareTillBox, pinOf } from '../support/till-operator';

/**
 * **D-174 (option C, 3 Dec 2026) — Store setup follows the language the person chose**, in a real Chromium, on a store-PC
 * copy as installed (office PIN sign-in on, no head office link — as in the shop with the internet down).
 *
 * Before: Store setup read head office before it wired its own language switch, so the chrome's "open in the language
 * last chosen" press found nothing to press — the page opened in English after Tamil was chosen. Now:
 *   1. Tamil chosen on another page → Store setup opens in Tamil (its title, and the head-office sentence);
 *   2. its own switch still works both ways on the page.
 *
 * Screenshots (deviceScaleFactor 1) go to SRE_SCREENSHOT_DIR when it is set. Synthetic data only. Skips without a browser.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const HAVE_BROWSER = existsSync(CHROMIUM);
const SHOTS = process.env['SRE_SCREENSHOT_DIR'];
const KEY = ['d174', 'store', 'pc', 'key'].join('-').padEnd(48, '0');
const TAMIL = /[஀-௿]/;
const OWNER_PERMISSIONS = [...(ROLE_CATALOGUE.find((r) => r.id === 'owner') as unknown as { permissions: readonly string[] }).permissions];
const STORE = 'store-1';

function signedCatalogue(tenantId: string) {
  const snapshot: CatalogueSnapshot = {
    tenantId, version: 3, builtAt: new Date().toISOString(),
    products: [{ productId: 'P1', sku: 'DAL', name: 'Toor dal 1kg', baseUom: 'ea', unitPriceMinor: 10_500, taxBps: 500, hsnCode: '071360', status: 'active' }],
    barcodes: [{ code: '8901234567890', productId: 'P1', kind: 'standard' }],
  };
  const result = publishPack({ snapshot, approvals: [], signer: hmacSigner(KEY), publishedBy: 'u-owner', publishedAt: snapshot.builtAt });
  if (!result.ok || result.pack === undefined) throw new Error(result.detail);
  return result.pack;
}

const heading = (page: Page): Promise<string> => page.evaluate<string>("document.getElementById('who').firstChild.textContent.trim()");

describe.skipIf(!HAVE_BROWSER)('D-174 — Store setup opens in the language the person chose', () => {
  let browser: Browser;
  const dirs: string[] = [];
  const stops: (() => Promise<void>)[] = [];
  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    if (SHOTS !== undefined) await mkdir(SHOTS, { recursive: true });
  }, 120_000);
  afterAll(async () => { await browser?.close(); });
  afterEach(async () => {
    for (const stop of stops.splice(0).reverse()) await stop();
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
  });
  const shot = async (page: Page, name: string): Promise<void> => { if (SHOTS !== undefined) await page.screenshot({ path: join(SHOTS, name), fullPage: true }); };

  async function storePc(): Promise<string> {
    const tenantId = randomUUID();
    const dir = await mkdtemp(join(tmpdir(), 'sre-d174-'));
    dirs.push(dir, `${dir}-witness`);
    await writeSignedPack(dir, signedCatalogue(tenantId));
    const pack = {
      version: 1,
      policies: { storeId: STORE, branchId: STORE, branchName: 'SRE Hyper Market', tradingDayCutoff: '00:00', staleAfterSeconds: 300, countApprovalThresholdMinor: 100_000, handoverToleranceMinor: 10_000, cashVarianceToleranceMinor: 10_000, privacySlaDays: 15, warehouseId: 'wh-1' },
      servicePolicy: { returnWindowDays: 30, approvalThresholdMinor: 1_000_000, noReceiptCapMinor: 0, agentAuthorityMinor: 0, compensationCapMinor: 0 },
      lossPreventionRules: [],
      roles: [{ id: 'owner', name: 'Owner', permissions: OWNER_PERMISSIONS }],
      roleAssignments: [{ userId: 'u-owner', roleId: 'owner', branchScope: 'all' }],
    };
    const people = [{ userId: 'u-owner', displayName: 'The Owner' }];
    const edge = (await startEdge({
      EDGE_DATA_DIR: dir, EDGE_TENANT_ID: tenantId, PACK_SIGNING_KEY: KEY, EDGE_CAPACITY_BYTES: '10485760',
      EDGE_LANE_PORT: '0', EDGE_LANE_ID: 'lane-1', EDGE_SCREEN_PORT: '0', EDGE_APPS_DIR: 'apps', EDGE_OFFICE_SIGN_IN: 'pin',
      ...await prepareTillBox({ dir, key: KEY, pack, people }),
    }, () => {}))!;
    stops.push(() => edge.stop());
    return `http://127.0.0.1:${edge.screens!.port}`;
  }

  it('Tamil chosen on another page: Store setup opens in Tamil, and its own switch still works both ways', async () => {
    const base = await storePc();
    const c = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    stops.push(() => c.close());
    const page = await c.newPage();
    page.setDefaultTimeout(15_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    // Sign in at the front door, then open Store setup in English first (the default).
    await page.goto(`${base}/manager/`, { waitUntil: 'load' });
    await page.fill('#office-staff', 'u-owner');
    await page.fill('#office-pin', pinOf('u-owner'));
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('#office-submit')]);
    await page.goto(`${base}/setup`, { waitUntil: 'load' });
    await page.waitForFunction("document.getElementById('live-state').textContent.includes('Head office')");
    expect(await page.evaluate('document.documentElement.lang')).toBe('en');
    expect(await heading(page)).toBe('Store setup');
    await shot(page, 'd174-store-setup-en-1366.png');

    // The person chooses Tamil on another page (the manager's Today page) — remembered on this device.
    await page.goto(`${base}/manager/`, { waitUntil: 'load' });
    await page.click('#lang');
    await page.waitForFunction('document.documentElement.lang === "ta"');

    // Store setup now opens in Tamil — its title and the head-office sentence, no English heading. Head office answers
    // after a moment, as it does over the shop's internet (the page reads it before it draws anything).
    await page.route('**/v1/platform/setup', async (route) => { await new Promise((r) => setTimeout(r, 2_500)); await route.continue(); });
    await page.goto(`${base}/setup`, { waitUntil: 'load' });
    await page.waitForFunction('document.documentElement.lang === "ta"');
    // while head office is read, the waiting sentence is already Tamil; then head office's answer, in Tamil too
    await page.waitForFunction("document.getElementById('live-state').textContent.includes('படிக்கப்படுகிறது')");
    await page.waitForFunction("const t = document.getElementById('live-state').textContent; t.includes('தலைமை அலுவலக') && !t.includes('படிக்கப்படுகிறது')", undefined, { timeout: 15_000 });
    expect(await heading(page)).toBe('கடை அமைப்பு');
    const ta = await page.evaluate<string>('document.body.innerText');
    expect(ta).toMatch(TAMIL);
    expect(ta).not.toMatch(/Head office cannot be reached|Head office refused|Reading the store setup|Store setup/);
    await shot(page, 'd174-store-setup-ta-1366.png');

    // Its own switch: English, then Tamil again.
    await page.click('#lang');
    await page.waitForFunction('document.documentElement.lang === "en"');
    expect(await heading(page)).toBe('Store setup');
    expect(await page.textContent('#live-state')).toContain('Head office');
    await page.click('#lang');
    await page.waitForFunction('document.documentElement.lang === "ta"');
    expect(await heading(page)).toBe('கடை அமைப்பு');
    expect(errors).toEqual([]);
  }, 120_000);
});
