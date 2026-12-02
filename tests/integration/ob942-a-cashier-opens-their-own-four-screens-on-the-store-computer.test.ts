import { describe, it, expect, afterEach } from 'vitest';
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
 * **OB-942 (owner, 2 Dec 2026, in writing — question 2, "A") · D-168, on the REAL till service (`startEdge`) and the office
 * API's REAL pipeline over HTTP.** The store PC as installed: office PIN sign-in on, no head-office sign-in link. Before
 * this, a cashier's PIN at the front door was told "Your work is on the till", though the cashier's daily menu lists My
 * tasks, My payslip, My self-service and Help. Now:
 *   • the cashier's own PIN lands on My tasks and opens exactly those four screens;
 *   • every other office screen is refused (Users & roles, Stock health, Prices, Indents — even one the cashier's role
 *     would allow — and the manager's screen), with the existing "may not open this screen" words;
 *   • the four screens' own head-office calls go through, as the cashier; every other call (another person's payslip, a
 *     product) is refused at the box before it reaches head office;
 *   • the office jobs on the till's socket (the day close) stay refused; the Help page's "I have read this" is taken for
 *     the cashier themselves only — never for somebody else, and no other kind of work;
 *   • the manager's sign-in is unchanged.
 * Synthetic data only.
 */

const T = randomUUID();
const KEY = ['ob942', 'own', 'screens', 'box'].join('-').padEnd(48, '0');
const PRIVILEGE_SECRET = randomBytes(32).toString('base64url');
const real = (id: string) => ({ id, name: id, permissions: [...ROLE_CATALOGUE.find((r) => r.id === id)!.permissions] });
const PACK = {
  version: 1,
  policies: { storeId: 'S1', branchId: 'S1', tradingDayCutoff: '00:00', warehouseId: 'wh-1' },
  lossPreventionRules: [], devices: [],
  roles: [real('owner'), real('store_manager'), real('cashier')],
  roleAssignments: [
    { userId: 'u-owner', roleId: 'owner', branchScope: 'all' }, { userId: 'u-mgr', roleId: 'store_manager', branchScope: 'all' },
    { userId: 'u-cash', roleId: 'cashier', branchScope: 'all' },
  ],
};

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const c of cleanups.splice(0).reverse()) await c(); });

async function officeApi(): Promise<{ h: ApiHarness; url: string; calls: string[] }> {
  const h = apiHarness({ privilegeSealSecret: PRIVILEGE_SECRET });
  await h.seedOwner(T, 'u-owner');
  await h.provisionRole(T, 'u-mgr', 'store_manager');
  await h.provisionRole(T, 'u-cash', 'cashier');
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
  const dir = await mkdtemp(join(tmpdir(), 'sre-ob942-'));
  cleanups.push(async () => { await rm(dir, { recursive: true, force: true }); await rm(`${dir}-witness`, { recursive: true, force: true }); });
  const env = await prepareTillBox({ dir, key: KEY, pack: PACK, people: [{ userId: 'u-owner', displayName: 'The Owner' }, { userId: 'u-mgr', displayName: 'Manager' }, { userId: 'u-cash', displayName: 'Cashier Person' }] });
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

describe('OB-942: a cashier\'s own PIN opens their own four screens on the store computer — nothing else', () => {
  it('lands on My tasks; opens My tasks, My payslip, My self-service and Help; every other office screen is refused', async () => {
    const api = await officeApi();
    const b = await box(api.url);
    const cash = await frontDoor(b.url, 'u-cash');
    expect(cash.status, cash.html.slice(0, 300)).toBe(303);
    expect(cash.location).toMatch(/^\/my-tasks\/?$/);
    expect(cash.cookie).toMatch(/^sre_office=.{20,}/);
    for (const path of ['/my-tasks/', '/my-payslip/', '/ess/', '/help/']) {
      const r = await page(b.url, path, cash.cookie);
      expect(r.status, path).toBe(200);
      // The menu offers the cashier's own screens only — never one that would refuse them (Indents, Loyalty, …).
      const html = await r.text();
      expect(html, path).toContain('"/my-payslip"');
      for (const not of ['"/indents"', '"/users"', '"/manager"']) expect(html, `${path} ${not}`).not.toContain(not);
    }
    // Users & roles, Stock health, Prices — and Indents, which the cashier's role would open — and the manager's screen.
    for (const path of ['/users/', '/stock-health/', '/price-lists/', '/indents/', '/manager/', '/approvals/']) {
      const r = await page(b.url, path, cash.cookie);
      expect(r.status, path).toBe(403);
      const html = await r.text();
      expect(html, path).toContain('Cashier Person may not open this screen');
      expect(html, path).toContain('Your role does not include it.');
      // The screens offered are the cashier's own four (and the till), never another office screen.
      for (const own of ['/my-payslip', '/help']) expect(html, path).toContain(`href="${own}`);
      expect(html, path).not.toContain('href="/indents');
    }
    // The manager is unchanged: a whole-office sign-in that opens their screens.
    const mgr = await frontDoor(b.url, 'u-mgr');
    expect(mgr.status).toBe(303);
    expect((await page(b.url, '/manager/', mgr.cookie)).status).toBe(200);
  });

  it('the four screens\' own head-office calls go through as the cashier; anybody else\'s payslip and every other call stop at the box', async () => {
    const api = await officeApi();
    const b = await box(api.url);
    const cash = await frontDoor(b.url, 'u-cash');
    const own = await call(b.url, 'GET', '/v1/hr/payroll/my-payslip', cash.cookie);
    expect(own.status, await own.clone().text()).toBe(200);
    expect((await call(b.url, 'GET', '/v1/hr/workforce/my-tasks', cash.cookie)).status).toBe(200);
    expect((await call(b.url, 'GET', '/v1/hr/workforce/my-roster', cash.cookie)).status).toBe(200);
    expect((await call(b.url, 'GET', '/v1/hr/workforce/help', cash.cookie)).status).toBe(200);
    const reached = [...api.calls];
    for (const [method, path] of [['GET', '/v1/hr/payroll/payslips/u-mgr'], ['GET', '/v1/hr/payroll/payslips/u-mgr/2026-11'], ['GET', '/v1/catalogue/products/SALT'], ['GET', '/v1/identity/users'], ['POST', '/v1/hr/workforce/help/sops/X']] as const) {
      const r = await call(b.url, method, path, cash.cookie, method === 'POST' ? {} : undefined);
      expect(r.status, path).toBe(403);
      const body = await r.json() as { error: { code: string; whatHappened: string; whatHappenedTa: string } };
      expect(body.error.code, path).toBe('not_your_own_screen');
      expect(body.error.whatHappenedTa.length, path).toBeGreaterThan(10);
    }
    expect(api.calls).toEqual(reached); // none of those reached head office
  });

  it('the till socket\'s office jobs stay refused; "I have read this" is taken for the cashier only', async () => {
    const api = await officeApi();
    const b = await box(api.url);
    const cash = await frontDoor(b.url, 'u-cash');
    const close = await lanePost(b, '/lane/day-close', cash.cookie!, { dayCloseId: 'dc-1', closedBy: 'u-cash' });
    expect(close.status).toBe(403);
    expect(close.body).toMatchObject({ closed: false, refusedBecause: 'not_an_office_sign_in' });
    const mine = relayItem('SopAcknowledged', { sopId: 'EM-FIRE', employeeId: 'u-cash', version: 1, acknowledgedAt: new Date().toISOString() });
    const theirs = relayItem('SopAcknowledged', { sopId: 'EM-FIRE', employeeId: 'u-mgr', version: 1, acknowledgedAt: new Date().toISOString() });
    const other = relayItem('AttendanceMarked', { employeeId: 'u-cash' });
    const handed = await lanePost(b, '/lane/outbox', cash.cookie!, { source: 'manager', items: [mine, theirs, other] });
    expect(handed.status, JSON.stringify(handed.body)).toBe(200);
    const acks = handed.body['acks'] as { key: string; status: string; reason?: string }[];
    expect(acks.map((a) => a.key)).toEqual([mine.key, theirs.key, other.key]);
    expect(acks[0]!.status).not.toBe('refused');
    expect(acks[1]).toMatchObject({ status: 'refused' });
    expect(acks[1]!.reason).toMatch(/only for themselves/);
    expect(acks[2]).toMatchObject({ status: 'refused' });
    // Another page's batch (not an office page's) is refused whole.
    const notOffice = await lanePost(b, '/lane/outbox', cash.cookie!, { source: 'warehouse', items: [relayItem('SopAcknowledged', { sopId: 'EM-FIRE', employeeId: 'u-cash', version: 1, acknowledgedAt: new Date().toISOString() })] });
    expect(notOffice.status).toBe(403);
  });
});
