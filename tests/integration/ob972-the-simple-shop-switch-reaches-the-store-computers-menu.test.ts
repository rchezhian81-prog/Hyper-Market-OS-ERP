import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { useRestartableBackings } from '../support/p3-backings';
import { TEST_IDP, TEST_PACK_KEY } from '../support/api-harness';
import type { HttpRequest } from '../../services/kernel/src/index';
import { startEdge, type EdgeProcess } from '../../edge/store-edge/src/main';
import { SIMPLE_SHOP_HIDDEN } from '../../apps/web-erp/src/navigation';

// OB-972 (owner, 11 Dec 2026, in writing: "menu A") — the "Simple shop" switch, head office's side and the REAL store
// computer, in memory and (with DATABASE_URL) on real PostgreSQL, with a cold restart and the cable out. Synthetic people.
//   • the setting is an ordinary store setting: whoever holds `platform.setup.write` changes it, with a reason; every change
//     is a version (who, why, when); one step back is a new version; a person without the setup word is refused;
//   • it rides the signed store pack: the store computer's menu leaves out exactly the listed screens, says so at its end,
//     and keeps doing so with head office unreachable, across a restart (P-01);
//   • a hidden screen still opens by its link for whoever holds its permission; a person without it is still refused.

const backings = useRestartableBackings();
type Res = { status: number; body: unknown };
const S1 = 'br-1';
const savedFetch = globalThis.fetch;
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  globalThis.fetch = savedFetch;
  for (const c of cleanups.splice(0).reverse()) await c();
});
interface Menu { groups: { items: { id: string; path: string }[] }[]; simpleShop?: { hidden: number; settingsPath: string | null } }

describe.each(backings)('OB-972 Simple shop — on $name', ({ harness }) => {
  it('stored with its history, one step back, refused without the setup word; the box hides exactly the list, offline too; links still open', async () => {
    const h = harness();
    const T = randomUUID();
    let n = 0;
    const call = (method: 'GET' | 'POST' | 'PUT', path: string, userId: string, body?: unknown) =>
      h.request({ method, path, userId, tenantId: T, branchId: S1, ...(method === 'GET' ? {} : { idempotencyKey: `ob972-${n++}` }), ...(body === undefined ? {} : { body }) });
    const ok = async (p: Promise<Res>, what: string) => { const r = await p; expect(r.status, `${what}: ${JSON.stringify(r.body)}`).toBeLessThan(300); return r; };
    await h.seedOwner(T, 'u-owner');
    await h.provisionRole(T, 'u-box', 'store_computer', [S1]);
    await h.provisionRole(T, 'u-mgr', 'store_manager', [S1]);
    await h.provisionRole(T, 'u-cash', 'cashier', [S1]);
    for (const [id, body] of [['C1', { kind: 'company', name: 'SRE Retail' }], [S1, { kind: 'branch', name: 'SRE Hyper Market', parentId: 'C1', companyId: 'C1' }]] as const) await ok(call('POST', `/v1/org/nodes/${id}`, 'u-owner', body), `org ${id}`);
    await ok(call('POST', `/v1/stores/${S1}/settings`, 'u-owner', { tradingDayCutoff: '02:00', staleAfterSeconds: 900, countApprovalThresholdMinor: 100_000, handoverToleranceMinor: 5_000, cashVarianceToleranceMinor: 5_000, privacySlaDays: 15, warehouseId: S1 }), 'settings');

    // ── The setting: off by default; changed with a reason; the manager (no setup word) refused ──
    const setup = (await ok(call('GET', '/v1/platform/setup', 'u-owner'), 'setup')).body as { items: { key: string; value: unknown; isDefault: boolean; version: number }[] };
    expect(setup.items.find((i) => i.key === 'menu.simple_shop')).toMatchObject({ value: false, isDefault: true, version: 0 });
    const refused = await call('PUT', '/v1/platform/setup/menu.simple_shop', 'u-mgr', { value: true, ifVersion: 0, reason: 'shorter menu' });
    expect(refused.status).toBe(403);
    await ok(call('PUT', '/v1/platform/setup/menu.simple_shop', 'u-owner', { value: true, ifVersion: 0, reason: 'One shop: hide the screens we do not use' }), 'turn on');
    await ok(call('PUT', '/v1/platform/setup/menu.simple_shop', 'u-owner', { value: false, ifVersion: 1, reason: 'Show all again' }), 'turn off');
    await ok(call('POST', '/v1/platform/config/menu.simple_shop/rollback', 'u-owner', { toVersion: 1, reason: 'Back to the simple menu' }), 'one step back');
    const history = (await ok(call('GET', '/v1/platform/config/menu.simple_shop/history', 'u-owner'), 'history')).body as { versions: { version: number; value: unknown; author: string; reason: string; rolledBackFrom: number | null }[] };
    expect(history.versions.map((v) => [v.version, v.value, v.author, v.reason, v.rolledBackFrom])).toEqual([
      [1, true, 'u-owner', 'One shop: hide the screens we do not use', null],
      [2, false, 'u-owner', 'Show all again', null],
      [3, true, 'u-owner', 'Back to the simple menu', 1],
    ]);

    // ── The store computer takes its pack from head office ──
    const dir = await mkdtemp(join(tmpdir(), 'sre-ob972-box-'));
    cleanups.push(async () => { await rm(dir, { recursive: true, force: true }); });
    const net = { up: true };
    globalThis.fetch = (async (url: string, init: RequestInit = {}): Promise<Response> => {
      if (url.startsWith('http://127.0.0.1:')) return savedFetch(url, init);
      if (!net.up) throw new Error('ECONNREFUSED');
      const hdr = (init.headers ?? {}) as Record<string, string>;
      const u = new URL(url);
      const res = await h.raw({ method: (init.method ?? 'GET') as HttpRequest['method'], path: u.pathname, query: Object.fromEntries(u.searchParams), token: hdr['authorization']?.replace(/^Bearer /, ''), idempotencyKey: hdr['idempotency-key'], body: init.body === undefined ? undefined : JSON.parse(String(init.body)) as unknown });
      return new Response(JSON.stringify(res.body), { status: res.status, headers: { date: new Date().toUTCString() } });
    }) as unknown as typeof globalThis.fetch;
    const start = async (): Promise<EdgeProcess> => {
      const edge = (await startEdge({
        EDGE_DATA_DIR: dir, EDGE_TENANT_ID: T, PACK_SIGNING_KEY: TEST_PACK_KEY, EDGE_CAPACITY_BYTES: '10485760', EDGE_LANE_PORT: '0', EDGE_SCREEN_PORT: '0', EDGE_APPS_DIR: 'apps',
        EDGE_SCREEN_TRUST_FORWARDED_USER: '1', EDGE_STORE_PACK_SOURCE: 'head-office', EDGE_STORE_ID: S1,
        CLOUD_API_URL: 'https://cloud.example.test', CLOUD_API_TOKEN: TEST_IDP.issue({ sub: 'u-box', tenantId: T, branchId: S1 }),
      }, () => {}))!;
      cleanups.push(async () => { await edge.stop(); });
      return edge;
    };
    const open = async (edge: EdgeProcess, path: string, user: string): Promise<{ status: number; menu: Menu | null }> => {
      const res = await savedFetch(`http://127.0.0.1:${edge.screens!.port}${path}`, { headers: { 'x-sre-user': user } });
      const html = await res.text();
      const m = /<script>window\.sreNavigation = ([\s\S]*?);<\/script>/.exec(html);
      return { status: res.status, menu: m === null ? null : JSON.parse(m[1]!) as Menu };
    };
    const idsOf = (menu: Menu | null): string[] => (menu?.groups ?? []).flatMap((g) => g.items.map((i) => i.id));

    const first = await start();
    expect(await first.refreshStorePack!()).toMatchObject({ status: 'updated' });
    const on = await open(first, '/manager/', 'u-owner');
    expect(idsOf(on.menu).filter((id) => SIMPLE_SHOP_HIDDEN.includes(id))).toEqual([]);
    expect(on.menu?.simpleShop).toMatchObject({ hidden: expect.any(Number) as number, settingsPath: '/settings' });
    const hiddenForOwner = on.menu!.simpleShop!.hidden;
    expect(hiddenForOwner).toBeGreaterThan(0);

    // ── Cable out, cold restart: the box keeps the setting it was last sent ──
    net.up = false;
    await first.stop(); cleanups.pop();
    const box = await start();
    const offline = await open(box, '/manager/', 'u-owner');
    expect(idsOf(offline.menu)).toEqual(idsOf(on.menu));
    expect(offline.menu?.simpleShop?.hidden).toBe(hiddenForOwner);
    // A hidden screen still opens by its link for the owner; the cashier is refused as before.
    expect((await open(box, '/esl/', 'u-owner')).status).toBe(200);
    expect((await open(box, '/company-report/', 'u-owner')).status).toBe(200);
    expect((await open(box, '/esl/', 'u-cash')).status).toBe(403);

    // ── Back online, switched off: every screen returns, and the note goes ──
    net.up = true;
    await ok(call('PUT', '/v1/platform/setup/menu.simple_shop', 'u-owner', { value: false, ifVersion: 3, reason: 'Show all' }), 'off again');
    expect(await box.refreshStorePack!()).toMatchObject({ status: 'updated' });
    const off = await open(box, '/manager/', 'u-owner');
    expect(off.menu?.simpleShop).toBeUndefined();
    expect(idsOf(off.menu).length).toBe(idsOf(on.menu).length + hiddenForOwner);
    expect(idsOf(off.menu).filter((id) => !idsOf(on.menu).includes(id)).every((id) => SIMPLE_SHOP_HIDDEN.includes(id))).toBe(true);
  }, 120_000);
});
