import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startEdge, type EdgeProcess } from '../../edge/store-edge/src/main';
import { openFileLog, readLog } from '../../edge/store-edge/src/file-log';
import { GO_BACK_FILE, UPDATE_LOG, UPDATE_PATHS, UPDATE_REQUEST_FILE } from '../../edge/store-edge/src/update-page';
import { GO_BACK_KIND, REQUEST_FILE, checkGoBackRequest } from '../../scripts/lib/store-pc-updater.mjs';
import { prepareTillBox, pinOf } from '../support/till-operator';

/**
 * **D-172 · OB-948 on the REAL till service (`startEdge`), office PIN sign-in on: the owner's "Go back".**
 *
 *   /update/ shows "Go back to <previous>" when status\go-back.json (beside the store computer's status file) says the
 *   earlier version is kept whole and can read the shop's data, for the version this PC runs. The owner — signed in with
 *   his own PIN — confirms with his PIN again; the request is written to update-requests.log and left as
 *   update-request.json, the very file and shape the updater takes (checked here with the updater's own check). The
 *   store manager is refused; a wrong PIN, an open till shift, data the earlier version cannot read, and a second request
 *   over a waiting one are refused; a request from another site, or with nobody signed in, is refused. All written down.
 */

const KEY = ['d172', 'go', 'back', 'page'].join('-').padEnd(48, '0');
const PACK = {
  version: 1,
  policies: { storeId: 'store-1', branchId: 'store-1', tradingDayCutoff: '00:00', warehouseId: 'wh-1' },
  lossPreventionRules: [], devices: [],
  roles: [
    { id: 'owner', name: 'Owner', permissions: ['identity.self.read', 'platform.setup.write'] },
    { id: 'store_manager', name: 'Store manager', permissions: ['identity.self.read', 'pos.sale.sync', 'platform.setup.write'] },
  ],
  roleAssignments: [{ userId: 'u-owner', roleId: 'owner', branchScope: 'all' }, { userId: 'u-mgr', roleId: 'store_manager', branchScope: 'all' }],
};
const UP_TO_DATE = { kind: 'sre-store-pc-update-check-v1', checkedAt: '2026-12-03T03:00:00.000Z', running: '1.0.2012', withKey: false, state: 'up-to-date', latest: '1.0.2012', said: 'this PC runs the newest version' };
const READY = { ...UP_TO_DATE, state: 'available', latest: '1.0.2020', tag: 'store-pc-v1.0.2020', commit: 'a'.repeat(40), sha256: 'b'.repeat(64), said: 'ready' };
const AVAILABLE = { kind: GO_BACK_KIND, checkedAt: '2026-12-03T03:00:00.000Z', state: 'available', running: '1.0.2012', previous: '1.0.2005', said: 'version 1.0.2005 is kept whole on this PC and can run on the shop\'s data as it is now', problems: [] };

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const c of cleanups.splice(0).reverse()) await c(); });

async function box(opts: { openShift?: boolean; goBack?: Record<string, unknown>; reduced?: boolean; update?: boolean } = {}): Promise<{ edge: EdgeProcess; dir: string; url: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'sre-d172-'));
  cleanups.push(async () => { await rm(dir, { recursive: true, force: true }); await rm(`${dir}-witness`, { recursive: true, force: true }); });
  const env = await prepareTillBox({ dir, key: KEY, pack: PACK, people: [{ userId: 'u-owner', displayName: 'The Owner' }, { userId: 'u-mgr', displayName: 'Manager' }, { userId: 'u-lanecash', displayName: 'Lane Cashier' }] });
  const statusDir = join(dir, 'status');
  await mkdir(statusDir, { recursive: true });
  await writeFile(join(statusDir, 'update-check.json'), JSON.stringify(opts.update === true ? READY : UP_TO_DATE), 'utf8');
  // OB-959: a release carrying the seller's public key, no licence loaded, the setup period long over — REDUCED MODE.
  let appsDir = 'apps';
  if (opts.reduced === true) {
    const release = await mkdtemp(join(tmpdir(), 'sre-d172-release-'));
    cleanups.push(async () => { await rm(release, { recursive: true, force: true }); });
    await symlink(resolve('apps'), join(release, 'apps'), 'dir');
    await writeFile(join(release, 'licence-signing.pub'), generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }) as string);
    await mkdir(join(dir, 'licence'), { recursive: true });
    await writeFile(join(dir, 'licence', 'licensing-first-seen.json'), JSON.stringify({ kind: 'sre-licensing-first-seen-v1', firstSeenOn: '2020-01-01' }));
    appsDir = join(release, 'apps');
  }
  await writeFile(join(statusDir, GO_BACK_FILE), JSON.stringify(opts.goBack ?? AVAILABLE), 'utf8');
  if (opts.openShift === true) {
    const cash = await openFileLog({ dataDir: dir, capacityBytes: 10_485_760, fileName: 'till-cash.log' });
    await cash.append(JSON.stringify({ kind: 'movement', movementId: 'cm-1', tillId: 'lane-1', laneId: 'lane-1', movementKind: 'float_issue', amountMinor: 200_000, deltaMinor: 200_000, currency: 'INR', custodianId: 'u-lanecash', performedBy: 'u-mgr', tradingDay: '2026-12-03', at: '2026-12-03T03:30:00.000Z' }));
    await cash.close();
  }
  const edge = (await startEdge({
    EDGE_DATA_DIR: dir, EDGE_TENANT_ID: 't-sre', PACK_SIGNING_KEY: KEY, EDGE_CAPACITY_BYTES: '10485760',
    EDGE_LANE_PORT: '0', EDGE_SCREEN_PORT: '0', EDGE_APPS_DIR: appsDir, EDGE_OFFICE_SIGN_IN: 'pin',
    EDGE_STORE_COMPUTER_STATUS_FILE: join(statusDir, 'store-computer-status.json'), ...env,
  }, () => {}))!;
  cleanups.push(async () => { await edge.stop(); });
  return { edge, dir, url: `http://127.0.0.1:${edge.screens!.port}` };
}

async function signIn(url: string, userId: string): Promise<string> {
  const r = await fetch(`${url}/office/sign-in`, {
    method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ staffId: userId, pin: pinOf(userId), next: UPDATE_PATHS.page }).toString(),
  });
  expect(r.status).toBe(303);
  return r.headers.get('set-cookie')!.split(';')[0]!;
}

const goBack = (url: string, cookie: string | undefined, pin: string, version = '1.0.2005', site = 'same-origin'): Promise<Response> => fetch(`${url}${UPDATE_PATHS.goBack}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': site, ...(cookie === undefined ? {} : { cookie }) }, body: JSON.stringify({ pin, version }),
});

const logged = async (dir: string): Promise<Record<string, unknown>[]> =>
  (await readLog(join(dir, UPDATE_LOG))).flatMap((r) => (r.ok ? [JSON.parse(r.record) as Record<string, unknown>] : []));

describe('"Go back to the previous version" on the real till (D-172)', () => {
  it('the owner sees the button, confirms with his own PIN; the request is written down and left exactly as the updater takes it', async () => {
    const { url, dir } = await box();
    expect(REQUEST_FILE).toBe(UPDATE_REQUEST_FILE); // the same file as an update request
    const cookie = await signIn(url, 'u-owner');
    const html = await (await fetch(`${url}${UPDATE_PATHS.page}`, { headers: { cookie } })).text();
    expect(html).toContain('id="go-back-button"');
    expect(html).toContain('Go back from version 1.0.2012 to version 1.0.2005?');

    const wrong = await goBack(url, cookie, '000000');
    expect(wrong.status).toBe(403);
    expect(existsSync(join(dir, UPDATE_REQUEST_FILE))).toBe(false);

    const right = await goBack(url, cookie, pinOf('u-owner'));
    expect(right.status).toBe(200);
    expect(await right.json()).toMatchObject({ ok: true, version: '1.0.2005' });
    const left = JSON.parse(await readFile(join(dir, UPDATE_REQUEST_FILE), 'utf8')) as Record<string, unknown>;
    expect(left).toMatchObject({ kind: 'sre-store-pc-go-back-request-v1', requestedBy: 'u-owner', version: '1.0.2005', from: '1.0.2012' });
    // Picked up the way an update request is: the updater's own check accepts it as it stands.
    expect(checkGoBackRequest(left, '1.0.2012', new Date(String(left['requestedAt'])))).toEqual({ request: left });

    // While it waits: the page offers nothing more, and a second request is refused.
    const waiting = await (await fetch(`${url}${UPDATE_PATHS.page}`, { headers: { cookie } })).text();
    expect(waiting).toContain('Going back was asked for at');
    expect(waiting).not.toContain('id="go-back-button"');
    const again = await goBack(url, cookie, pinOf('u-owner'));
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ refusedBecause: 'busy' });

    const log = await logged(dir);
    expect(log.map((r) => `${r['kind']} ${r['outcome']}`)).toEqual(['go_back_request refused:pin_not_confirmed', 'go_back_request requested', 'go_back_request refused:busy']);
    expect(JSON.stringify(log)).not.toContain(pinOf('u-owner'));
  });

  it('the store manager (even holding the setup authority) sees no button and is refused as not the owner', async () => {
    const { url, dir } = await box();
    const cookie = await signIn(url, 'u-mgr');
    const html = await (await fetch(`${url}${UPDATE_PATHS.page}`, { headers: { cookie } })).text();
    expect(html).toContain('Only the owner may go back to it.');
    expect(html).not.toContain('id="go-back-button"');
    const r = await goBack(url, cookie, pinOf('u-mgr'));
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ refusedBecause: 'not_the_owner' });
    expect(existsSync(join(dir, UPDATE_REQUEST_FILE))).toBe(false);
    expect((await logged(dir)).map((x) => [x['userId'], x['outcome']])).toEqual([['u-mgr', 'refused:not_the_owner']]);
  });

  it('NEVER RISK DATA: the earlier version cannot read the data as it is now — no button, and a request is refused', async () => {
    const { url, dir } = await box({ goBack: { ...AVAILABLE, state: 'not-safe', said: 'the database step 0001_first.sql differs between the two releases — going back is not safe', problems: ['x'] } });
    const cookie = await signIn(url, 'u-owner');
    const html = await (await fetch(`${url}${UPDATE_PATHS.page}`, { headers: { cookie } })).text();
    expect(html).toContain('id="go-back-not-safe"');
    expect(html).not.toContain('id="go-back-button"');
    const r = await goBack(url, cookie, pinOf('u-owner'));
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ refusedBecause: 'data_moved_on', detail: expect.stringContaining('0001_first.sql differs') });
    expect(existsSync(join(dir, UPDATE_REQUEST_FILE))).toBe(false);
  });

  it('OB-718: an open till shift refuses it, naming the till', async () => {
    const { url, dir } = await box({ openShift: true });
    const cookie = await signIn(url, 'u-owner');
    const html = await (await fetch(`${url}${UPDATE_PATHS.page}`, { headers: { cookie } })).text();
    expect(html).toMatch(/id="go-back-button" disabled/);
    const r = await goBack(url, cookie, pinOf('u-owner'));
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ refusedBecause: 'shift_open', detail: expect.stringContaining('lane-1') });
    expect(existsSync(join(dir, UPDATE_REQUEST_FILE))).toBe(false);
  });

  it('a request from another site, or with nobody signed in, is refused; a GET of the act is not an act', async () => {
    const { url, dir } = await box();
    const cookie = await signIn(url, 'u-owner');
    expect((await goBack(url, cookie, pinOf('u-owner'), '1.0.2005', 'cross-site')).status).toBe(403);
    expect((await goBack(url, undefined, pinOf('u-owner'))).status).toBe(401);
    expect((await fetch(`${url}${UPDATE_PATHS.goBack}`, { headers: { cookie } })).status).toBe(405);
    expect(existsSync(join(dir, UPDATE_REQUEST_FILE))).toBe(false);
  });
});

/**
 * **OB-959 · D-183 (owner, 8 Dec 2026, in writing: "My answer is B") on the REAL till service: in licence REDUCED MODE the
 * owner may go back; an update stays refused.** The release carries the seller's public key, no licence is loaded, and
 * the setup period is long over. go-back.json says the earlier version keeps the licence (the same key and check).
 */
describe('"Go back" in licence reduced mode on the real till (OB-959)', () => {
  const KEEPS = { ...AVAILABLE, licence: 'kept' };

  it('the page offers Go back and shows Update as refused; the owner goes back with his own PIN — written down as in reduced mode; Update is still refused', async () => {
    const { url, dir } = await box({ reduced: true, update: true, goBack: KEEPS });
    const cookie = await signIn(url, 'u-owner');
    const html = await (await fetch(`${url}${UPDATE_PATHS.page}`, { headers: { cookie } })).text();
    expect(html).toContain('id="go-back-button"');
    expect(html).toContain('Go back from version 1.0.2012 to version 1.0.2005?');
    expect(html).not.toContain('id="update-button"');
    expect(html).toContain('id="update-licence-reduced"');

    const update = await fetch(`${url}${UPDATE_PATHS.request}`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', cookie }, body: JSON.stringify({ pin: pinOf('u-owner') }) });
    expect(update.status).toBe(409);
    expect(await update.json()).toMatchObject({ refusedBecause: 'licence_reduced' });
    expect(existsSync(join(dir, UPDATE_REQUEST_FILE))).toBe(false);

    const wrong = await goBack(url, cookie, '000000');
    expect(wrong.status).toBe(403);
    const right = await goBack(url, cookie, pinOf('u-owner'));
    expect(right.status).toBe(200);
    expect(await right.json()).toMatchObject({ ok: true, version: '1.0.2005' });
    const left = JSON.parse(await readFile(join(dir, UPDATE_REQUEST_FILE), 'utf8')) as Record<string, unknown>;
    expect(left).toMatchObject({ kind: 'sre-store-pc-go-back-request-v1', requestedBy: 'u-owner', version: '1.0.2005', from: '1.0.2012', licenceReduced: true });
    expect(checkGoBackRequest(left, '1.0.2012', new Date(String(left['requestedAt'])))).toEqual({ request: left });
    expect((await logged(dir)).map((r) => `${r['kind']} ${r['outcome']} ${r['licenceReduced'] ?? '-'}`)).toEqual([
      'update_request refused:licence_reduced -', 'go_back_request refused:pin_not_confirmed true', 'go_back_request requested true',
    ]);
  });

  it('the store manager is still refused as not the owner; an open till shift still refuses it', async () => {
    const a = await box({ reduced: true, goBack: KEEPS });
    const r = await goBack(a.url, await signIn(a.url, 'u-mgr'), pinOf('u-mgr'));
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ refusedBecause: 'not_the_owner' });
    const b = await box({ reduced: true, goBack: KEEPS, openShift: true });
    const s = await goBack(b.url, await signIn(b.url, 'u-owner'), pinOf('u-owner'));
    expect(s.status).toBe(409);
    expect(await s.json()).toMatchObject({ refusedBecause: 'shift_open' });
    expect(existsSync(join(a.dir, UPDATE_REQUEST_FILE)) || existsSync(join(b.dir, UPDATE_REQUEST_FILE))).toBe(false);
  });

  it('an earlier version that would not keep the licence: named, not offered, and refused', async () => {
    const { url, dir } = await box({ reduced: true, goBack: { ...AVAILABLE, licence: 'not-kept' } });
    const cookie = await signIn(url, 'u-owner');
    const html = await (await fetch(`${url}${UPDATE_PATHS.page}`, { headers: { cookie } })).text();
    expect(html).toContain('id="go-back-licence-not-kept"');
    expect(html).not.toContain('id="go-back-button"');
    const r = await goBack(url, cookie, pinOf('u-owner'));
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ refusedBecause: 'licence_not_kept' });
    expect(existsSync(join(dir, UPDATE_REQUEST_FILE))).toBe(false);
  });
});
