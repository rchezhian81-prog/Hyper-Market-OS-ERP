import { describe, it, expect, afterEach } from 'vitest';
import { useRestartableBackings } from '../support/p3-backings';
import { aBranch } from '../support/a-branch';
import { createServer, type Server } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startEdge, type EdgeProcess } from '../../edge/store-edge/src/main';
import { apiHarness, TEST_IDP, type ApiHarness } from '../support/api-harness';
import { prepareTillBox, pinOf } from '../support/till-operator';
import type { HttpRequest } from '../../services/kernel/src/index';
import { ROLE_CATALOGUE } from '../../services/api/src/roles';

/**
 * **OB-945 and OB-946 (owner, 3 Dec 2026, in writing — "picker A, approver A") · D-170.**
 *
 * OB-945, on the REAL till service (`startEdge`) and the office API's REAL pipeline over HTTP — the store PC as installed
 * (office PIN sign-in on). Before this, the Picker's and the Delivery driver's own PIN at the front door was told "Your work
 * is on the till", though both hold their own payslip, self-service and Help. Now, exactly as the cashier (OB-942):
 *   • each lands on the first of their own screens (My payslip) and opens My payslip, My self-service and Help — and not
 *     My tasks, which their role does not hold (no permission was added);
 *   • every other office screen is refused with the existing "may not open this screen" words;
 *   • their own screens' head-office calls go through as them; another person's payslip and every other call stop at the box;
 *   • the office jobs on the till's socket stay refused; "I have read this" is taken for themselves only;
 *   • a person whose only role is the Internal Committee is still told "This PIN opens the till only".
 *
 * OB-946, through the REAL API — in memory and, with DATABASE_URL, on real PostgreSQL with a cold restart: the Purchase
 * approver reads the stock for Buying → Reorder and is refused every stock movement, count and adjustment (the twelve
 * kinds the Purchase user's OB-943 test refuses).
 * Synthetic data only.
 */

const T = randomUUID();
const KEY = ['ob945', 'own', 'screens', 'box'].join('-').padEnd(48, '0');
const PRIVILEGE_SECRET = randomBytes(32).toString('base64url');
const real = (id: string) => ({ id, name: id, permissions: [...ROLE_CATALOGUE.find((r) => r.id === id)!.permissions] });
const PACK = {
  version: 1,
  policies: { storeId: 'S1', branchId: 'S1', tradingDayCutoff: '00:00', warehouseId: 'wh-1' },
  lossPreventionRules: [], devices: [],
  roles: [real('owner'), real('store_manager'), real('picker'), real('delivery_driver'), real('internal_committee')],
  roleAssignments: [
    { userId: 'u-owner', roleId: 'owner', branchScope: 'all' }, { userId: 'u-mgr', roleId: 'store_manager', branchScope: 'all' },
    { userId: 'u-pick', roleId: 'picker', branchScope: 'all' }, { userId: 'u-drive', roleId: 'delivery_driver', branchScope: 'all' },
    { userId: 'u-ic', roleId: 'internal_committee', branchScope: 'all' },
  ],
};

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const c of cleanups.splice(0).reverse()) await c(); });

async function officeApi(): Promise<{ h: ApiHarness; url: string; calls: string[] }> {
  const h = apiHarness({ privilegeSealSecret: PRIVILEGE_SECRET });
  await h.seedOwner(T, 'u-owner');
  await h.provisionRole(T, 'u-mgr', 'store_manager');
  await h.provisionRole(T, 'u-pick', 'picker');
  await h.provisionRole(T, 'u-drive', 'delivery_driver');
  await h.provisionRole(T, 'u-ic', 'internal_committee');
  await h.provisionRole(T, 'u-box', 'store_computer', ['S1']);
  const calls: string[] = [];
  const server: Server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      void (async () => {
        const url = new URL(req.url ?? '/', 'http://x');
        calls.push(`${req.method} ${url.pathname}`);
        const raw = Buffer.concat(parts).toString('utf8');
        const out = await h.raw({
          method: (req.method ?? 'GET') as HttpRequest['method'], path: url.pathname, token: String(req.headers['authorization'] ?? '').replace(/^Bearer /, ''),
          ...(raw === '' ? {} : { body: JSON.parse(raw) as unknown }),
          ...(typeof req.headers['idempotency-key'] === 'string' ? { idempotencyKey: req.headers['idempotency-key'] } : {}),
          query: Object.fromEntries(url.searchParams),
        });
        res.writeHead(out.status, { 'content-type': 'application/json' }).end(JSON.stringify(out.body));
      })().catch(() => { res.writeHead(500).end('{}'); });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  cleanups.push(async () => { await new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }); });
  return { h, url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, calls };
}

async function box(api: string): Promise<{ edge: EdgeProcess; url: string; lane: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'sre-ob945-'));
  cleanups.push(async () => { await rm(dir, { recursive: true, force: true }); await rm(`${dir}-witness`, { recursive: true, force: true }); });
  const env = await prepareTillBox({ dir, key: KEY, pack: PACK, people: [{ userId: 'u-owner', displayName: 'The Owner' }, { userId: 'u-mgr', displayName: 'Manager' }, { userId: 'u-pick', displayName: 'Picker Person' }, { userId: 'u-drive', displayName: 'Driver Person' }, { userId: 'u-ic', displayName: 'Committee Person' }] });
  const edge = (await startEdge({
    EDGE_DATA_DIR: dir, EDGE_TENANT_ID: T, PACK_SIGNING_KEY: KEY, EDGE_CAPACITY_BYTES: '10485760',
    EDGE_LANE_PORT: '0', EDGE_SCREEN_PORT: '0', EDGE_APPS_DIR: 'apps', EDGE_OFFICE_SIGN_IN: 'pin',
    CLOUD_API_URL: api, CLOUD_API_TOKEN: TEST_IDP.issue({ sub: 'u-box', tenantId: T, branchId: 'S1' }), BOX_PRIVILEGE_SEAL_KEY: PRIVILEGE_SECRET,
    ...env,
  }, () => {}))!;
  cleanups.push(async () => { await edge.stop(); });
  return { edge, url: `http://127.0.0.1:${edge.screens!.port}`, lane: `http://127.0.0.1:${edge.lane!.port}` };
}

async function frontDoor(url: string, userId: string): Promise<{ status: number; location: string | null; cookie: string | undefined; html: string }> {
  const r = await fetch(`${url}/office/sign-in`, {
    method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ staffId: userId, pin: pinOf(userId), next: '/office/' }).toString(),
  });
  return { status: r.status, location: r.headers.get('location'), cookie: r.headers.get('set-cookie')?.split(';')[0], html: await r.text() };
}
const page = (url: string, path: string, cookie: string | undefined): Promise<Response> => fetch(`${url}${path}`, { redirect: 'manual', headers: cookie === undefined ? {} : { cookie } });
const call = (url: string, method: 'GET' | 'POST', path: string, cookie: string | undefined, body?: unknown): Promise<Response> => fetch(`${url}${path}`, {
  method, headers: { 'sec-fetch-site': 'same-origin', ...(cookie === undefined ? {} : { cookie }), ...(body === undefined ? {} : { 'content-type': 'application/json', 'idempotency-key': `k-${randomUUID()}` }) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const lanePost = async (b: { url: string; lane: string }, path: string, cookie: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
  const r = await fetch(`${b.lane}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: b.url, cookie }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() as Record<string, unknown> };
};
const relayItem = (type: string, payload: Record<string, unknown>) => {
  const key = `k-${randomUUID()}`;
  return { key, event: { id: key, type, occurredAt: new Date().toISOString(), idempotencyKey: key, source: 'web-erp/help', version: 1, payload } };
};

const backings = useRestartableBackings();

describe.each([['u-pick', 'Picker Person'], ['u-drive', 'Driver Person']] as const)('OB-945: %s opens their own screens on the store computer — nothing else', (user, name) => {
  it('lands on My payslip; opens My payslip, My self-service and Help; My tasks and every other office screen are refused', async () => {
    const api = await officeApi();
    const b = await box(api.url);
    const me = await frontDoor(b.url, user);
    expect(me.status, me.html.slice(0, 300)).toBe(303);
    expect(me.location).toMatch(/^\/my-payslip\/?$/);
    expect(me.cookie).toMatch(/^sre_office=.{20,}/);
    for (const path of ['/my-payslip/', '/ess/', '/help/']) {
      const r = await page(b.url, path, me.cookie);
      expect(r.status, path).toBe(200);
      const html = await r.text();
      expect(html, path).toContain('"/my-payslip"');
      for (const not of ['"/indents"', '"/users"', '"/manager"', '"/my-tasks"']) expect(html, `${path} ${not}`).not.toContain(not);
    }
    // My tasks (not their role's), Users & roles, Stock health, Prices, Indents, the manager's screen, Approvals.
    for (const path of ['/my-tasks/', '/users/', '/stock-health/', '/price-lists/', '/indents/', '/manager/', '/approvals/']) {
      const r = await page(b.url, path, me.cookie);
      expect(r.status, path).toBe(403);
      const html = await r.text();
      expect(html, path).toContain(`${name} may not open this screen`);
      for (const own of ['/my-payslip', '/help']) expect(html, path).toContain(`href="${own}`);
      expect(html, path).not.toContain('href="/indents');
      expect(html, path).not.toContain('href="/my-tasks');
    }
  });

  it('their own screens\' head-office calls go through as them; anybody else\'s payslip and every other call stop at the box', async () => {
    const api = await officeApi();
    const b = await box(api.url);
    const me = await frontDoor(b.url, user);
    const own = await call(b.url, 'GET', '/v1/hr/payroll/my-payslip', me.cookie);
    expect(own.status, await own.clone().text()).toBe(200);
    expect((await call(b.url, 'GET', '/v1/hr/workforce/my-roster', me.cookie)).status).toBe(200);
    expect((await call(b.url, 'GET', '/v1/hr/workforce/help', me.cookie)).status).toBe(200);
    const reached = [...api.calls];
    for (const [method, path] of [['GET', '/v1/hr/payroll/payslips/u-mgr'], ['GET', '/v1/hr/payroll/payslips/u-mgr/2026-11'], ['GET', '/v1/catalogue/products/SALT'], ['GET', '/v1/identity/users'], ['GET', '/v1/inventory/availability'], ['POST', '/v1/hr/workforce/help/sops/X']] as const) {
      const r = await call(b.url, method, path, me.cookie, method === 'POST' ? {} : undefined);
      expect(r.status, path).toBe(403);
      const body = await r.json() as { error: { code: string; whatHappenedTa: string } };
      expect(body.error.code, path).toBe('not_your_own_screen');
      expect(body.error.whatHappenedTa.length, path).toBeGreaterThan(10);
    }
    expect(api.calls).toEqual(reached); // none of those reached head office
  });

  it('the till socket\'s office jobs stay refused; "I have read this" is taken for themselves only', async () => {
    const api = await officeApi();
    const b = await box(api.url);
    const me = await frontDoor(b.url, user);
    const close = await lanePost(b, '/lane/day-close', me.cookie!, { dayCloseId: 'dc-1', closedBy: user });
    expect(close.status).toBe(403);
    expect(close.body).toMatchObject({ closed: false, refusedBecause: 'not_an_office_sign_in' });
    const mine = relayItem('SopAcknowledged', { sopId: 'EM-FIRE', employeeId: user, version: 1, acknowledgedAt: new Date().toISOString() });
    const theirs = relayItem('SopAcknowledged', { sopId: 'EM-FIRE', employeeId: 'u-mgr', version: 1, acknowledgedAt: new Date().toISOString() });
    const handed = await lanePost(b, '/lane/outbox', me.cookie!, { source: 'manager', items: [mine, theirs] });
    expect(handed.status, JSON.stringify(handed.body)).toBe(200);
    const acks = handed.body['acks'] as { key: string; status: string; reason?: string }[];
    expect(acks[0]!.status).not.toBe('refused');
    expect(acks[1]).toMatchObject({ status: 'refused' });
    expect(acks[1]!.reason).toMatch(/only for themselves/);
  });
});

describe('OB-945: the till-only answer is still given to a PIN whose role opens nothing in the office', () => {
  it('an Internal Committee member\'s PIN is told "Your work is on the till" and is not signed in; the manager is unchanged', async () => {
    const api = await officeApi();
    const b = await box(api.url);
    const ic = await frontDoor(b.url, 'u-ic');
    expect(ic.status).toBe(403);
    expect(ic.html).toContain('Your work is on the till');
    expect(ic.cookie ?? 'sre_office=').toMatch(/^sre_office=$/);
    const mgr = await frontDoor(b.url, 'u-mgr');
    expect(mgr.status).toBe(303);
    expect((await page(b.url, '/manager/', mgr.cookie)).status).toBe(200);
  });
});

type Res = { status: number; body: unknown };
const codeOf = (r: Res): string | undefined => (r.body as { error?: { code?: string } } | null)?.error?.code;
const at = '2026-11-01T05:00:00.000Z';
const move = (kind: string) => ({ movementId: `m-${randomUUID()}`, productId: 'rice', locationId: 'store-1', kind, quantityMinor: 5, uom: 'each', occurredAt: at, enteredBy: 'u-appr', reason: 'r' });

describe.each(backings)('OB-946: the Purchase approver reads stock and moves none — on $name', ({ harness }) => {
  it('reads the Reorder page\'s stock and settings after a cold restart; every stock movement, count and adjustment is refused', async () => {
    let h = harness();
    const TT = randomUUID();
    await h.seedOwner(TT, 'u-owner');
    await aBranch(h, TT, 'u-owner');
    await h.provisionRole(TT, 'u-buy', 'purchase_user', ['store-1']);
    await h.provisionRole(TT, 'u-appr', 'purchase_approver', ['store-1']);
    const as = (method: 'GET' | 'POST', path: string, userId: string, body?: unknown, query?: Record<string, string>): Promise<Res> =>
      h.request({ method, path, userId, tenantId: TT, branchId: 'store-1', ...(method === 'POST' ? { idempotencyKey: `k-${randomUUID()}` } : {}), ...(body === undefined ? {} : { body }), ...(query === undefined ? {} : { query }) });
    const set = await as('POST', '/v1/replenishment/parameters/store-1/rice', 'u-buy', { maxLevel: 40, reorderPoint: 10, reason: 'season' });
    expect(set.status, JSON.stringify(set.body)).toBeLessThan(300);

    h = harness(h); // ── COLD RESTART ──
    const params = await as('GET', '/v1/replenishment/parameters', 'u-appr', undefined, { storeId: 'store-1' });
    expect(params.status, JSON.stringify(params.body)).toBe(200);
    expect((params.body as { products: { current: { productId: string; setBy: string } }[] }).products.map((p) => [p.current.productId, p.current.setBy])).toEqual([['rice', 'u-buy']]);
    for (const [path, query] of [['/v1/inventory/availability', { locationId: 'store-1' }], ['/v1/inventory/sales-history', {}]] as const) {
      const r = await as('GET', path, 'u-appr', undefined, query);
      expect(r.status, `${path}: ${JSON.stringify(r.body)}`).not.toBe(403);
      expect(r.status, path).toBeLessThan(500);
    }
    // Read only: the twelve ways stock moves (OB-943's list) are refused to the approver, by name.
    for (const [path, body] of [
      ['/v1/inventory/movements', move('counted')], ['/v1/inventory/movements', move('adjusted')], ['/v1/inventory/movements', move('received')],
      ['/v1/inventory/counts/c-1', {}], ['/v1/inventory/counts/c-1/decide', {}], ['/v1/inventory/count-plans/p-1/counts/c-1', {}],
      ['/v1/inventory/adjustment-requests/a-1', {}], ['/v1/inventory/adjustment-requests/a-1/decide', {}],
      ['/v1/warehouse/movements/w-1', { kind: 'put_away' }], ['/v1/warehouse/transfers/t-1', {}], ['/v1/inventory/write-off/wo-1', {}],
      ['/v1/inventory/goods-receipt/g-1', {}],
    ] as const) {
      const r = await as('POST', path, 'u-appr', body);
      expect(r.status, `${path}: ${JSON.stringify(r.body)}`).toBe(403);
      expect(codeOf(r), path).toBe('forbidden');
    }
    // The approver still cannot change the reorder settings (drafting is the Purchase user's).
    expect((await as('POST', '/v1/replenishment/parameters/store-1/rice', 'u-appr', { maxLevel: 50, reorderPoint: 12, reason: 'x' })).status).toBe(403);
  });
});
