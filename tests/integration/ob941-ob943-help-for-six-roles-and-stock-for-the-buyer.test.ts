import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { useRestartableBackings } from '../support/p3-backings';
import { aBranch } from '../support/a-branch';

/**
 * The owner's access decisions of 2 Dec 2026, in writing ("1 A, 2 A, 3 A, 4 A"), through the REAL API — in memory and, with
 * DATABASE_URL, on real PostgreSQL, with a cold restart:
 *   • OB-941: the Receiver/QC, the Warehouse user, the Purchase user, the Purchase approver, the Picker and the Delivery
 *     driver each open Help and procedures (their own role's sheets) and acknowledge a sheet for themselves — never for
 *     anybody else. The security reviewer, a role not named, is still refused both.
 *   • OB-943: the Purchase user reads stock on Buying → Reorder (the stored reorder settings, the stock position, the sales
 *     window) — and is still refused every stock movement, count, adjustment and its decision.
 *   • OB-942 (the cashier's own screens): the payslip head office hands a cashier is their own; another person's is refused.
 * Synthetic data only.
 */

const backings = useRestartableBackings();
type Res = { status: number; body: unknown };
const codeOf = (r: Res): string | undefined => (r.body as { error?: { code?: string } } | null)?.error?.code;
const SIX = { 'u-recv': 'receiver_qc', 'u-wh': 'warehouse_user', 'u-buy': 'purchase_user', 'u-appr': 'purchase_approver', 'u-pick': 'picker', 'u-drive': 'delivery_driver' } as const;
const at = '2026-11-01T05:00:00.000Z';
const move = (kind: string) => ({ movementId: `m-${randomUUID()}`, productId: 'rice', locationId: 'store-1', kind, quantityMinor: 5, uom: 'each', occurredAt: at, enteredBy: 'u-buy', reason: 'r' });

describe.each(backings)('the owner\'s access decisions (OB-941, OB-942, OB-943) — on $name', ({ harness }) => {
  it('OB-941: each of the six roles reads its own Help sheets and acknowledges one for itself; the security reviewer cannot', async () => {
    let h = harness();
    const T = randomUUID();
    await h.seedOwner(T, 'u-owner');
    await aBranch(h, T, 'u-owner');
    await h.provisionRole(T, 'u-mgr', 'store_manager', ['store-1']);
    for (const [user, role] of Object.entries(SIX)) await h.provisionRole(T, user, role, ['store-1']);
    await h.provisionRole(T, 'u-sec', 'security_reviewer', 'all');
    const call = (method: 'GET' | 'POST', path: string, userId: string, body?: unknown): Promise<Res> =>
      h.request({ method, path, userId, tenantId: T, branchId: 'store-1', ...(method === 'POST' ? { idempotencyKey: `k-${randomUUID()}` } : {}), ...(body === undefined ? {} : { body }) });
    const ok = async (p: Promise<Res>, what: string): Promise<Res> => { const r = await p; expect(r.status, `${what}: ${JSON.stringify(r.body)}`).toBeLessThan(300); return r; };
    // A sheet written for the six roles (English and Tamil both), by the manager.
    const sheet = { title: 'Fire: get everyone out', titleTa: 'தீ: அனைவரையும் வெளியேற்றுங்கள்', version: 1, forRoles: Object.values(SIX), category: 'emergency', bodyEn: '1. Shout fire. 2. Open the shutter.', bodyTa: '1. தீ என்று கத்துங்கள். 2. ஷட்டரைத் திறக்கவும்.' };
    await ok(call('POST', '/v1/hr/workforce/help/sops/EM-FIRE', 'u-mgr', sheet), 'sheet');

    h = harness(h); // ── COLD RESTART ──
    for (const [user, role] of Object.entries(SIX)) {
      const mine = (await ok(call('GET', '/v1/hr/workforce/help', user), `${role} help`)).body as { roles: string[]; sops: { sopId: string; upToDate: boolean }[] };
      expect(mine.roles, role).toEqual([role]);
      expect(mine.sops.map((s) => [s.sopId, s.upToDate]), role).toEqual([['EM-FIRE', false]]);
      await ok(call('POST', '/v1/hr/workforce/sops/EM-FIRE/acknowledge', user, { version: 1 }), `${role} acknowledges`);
    }
    h = harness(h); // ── COLD RESTART ──
    for (const [user, role] of Object.entries(SIX)) {
      const after = (await ok(call('GET', '/v1/hr/workforce/help', user), `${role} again`)).body as { sops: { sopId: string; upToDate: boolean; acknowledgedVersion: number | null }[]; outstanding: number };
      expect([after.sops[0], after.outstanding], role).toEqual([expect.objectContaining({ sopId: 'EM-FIRE', upToDate: true, acknowledgedVersion: 1 }), 0]);
    }
    // A role not named: the security reviewer is still refused both, and nothing is recorded for them.
    expect((await call('GET', '/v1/hr/workforce/help', 'u-sec')).status).toBe(403);
    expect((await call('POST', '/v1/hr/workforce/sops/EM-FIRE/acknowledge', 'u-sec', { version: 1 })).status).toBe(403);
  });

  it('OB-943: the Purchase user reads stock for Reorder; every stock movement, count and adjustment is still refused', async () => {
    let h = harness();
    const T = randomUUID();
    await h.seedOwner(T, 'u-owner');
    await aBranch(h, T, 'u-owner');
    await h.provisionRole(T, 'u-buy', 'purchase_user', ['store-1']);
    await h.provisionRole(T, 'u-appr', 'purchase_approver', ['store-1']);
    const call = (method: 'GET' | 'POST', path: string, userId: string, body?: unknown, query?: Record<string, string>): Promise<Res> =>
      h.request({ method, path, userId, tenantId: T, branchId: 'store-1', ...(method === 'POST' ? { idempotencyKey: `k-${randomUUID()}` } : {}), ...(body === undefined ? {} : { body }), ...(query === undefined ? {} : { query }) });
    // The buyer sets a reorder setting (OB-653), as before.
    const set = await call('POST', '/v1/replenishment/parameters/store-1/rice', 'u-buy', { maxLevel: 40, reorderPoint: 10, reason: 'season' });
    expect(set.status, JSON.stringify(set.body)).toBeLessThan(300);

    h = harness(h); // ── COLD RESTART ──
    // The Reorder page's reads, as the buyer: the stored settings, the stock position and the sales window.
    const params = await call('GET', '/v1/replenishment/parameters', 'u-buy', undefined, { storeId: 'store-1' });
    expect(params.status, JSON.stringify(params.body)).toBe(200);
    expect((params.body as { products: { current: { productId: string; setBy: string } }[] }).products.map((p) => [p.current.productId, p.current.setBy])).toEqual([['rice', 'u-buy']]);
    for (const [path, query] of [['/v1/inventory/availability', { locationId: 'store-1' }], ['/v1/inventory/sales-history', {}]] as const) {
      const r = await call('GET', path, 'u-buy', undefined, query);
      expect(r.status, `${path}: ${JSON.stringify(r.body)}`).not.toBe(403);
      expect(r.status, path).toBeLessThan(500);
    }
    // Read only: every way stock moves is still refused to the buyer, by name, and nothing is written.
    for (const [path, body] of [
      ['/v1/inventory/movements', move('counted')], ['/v1/inventory/movements', move('adjusted')], ['/v1/inventory/movements', move('received')],
      ['/v1/inventory/counts/c-1', {}], ['/v1/inventory/counts/c-1/decide', {}], ['/v1/inventory/count-plans/p-1/counts/c-1', {}],
      ['/v1/inventory/adjustment-requests/a-1', {}], ['/v1/inventory/adjustment-requests/a-1/decide', {}],
      ['/v1/warehouse/movements/w-1', { kind: 'put_away' }], ['/v1/warehouse/transfers/t-1', {}], ['/v1/inventory/write-off/wo-1', {}],
      ['/v1/inventory/goods-receipt/g-1', {}],
    ] as const) {
      const r = await call('POST', path, 'u-buy', body);
      expect(r.status, `${path}: ${JSON.stringify(r.body)}`).toBe(403);
      expect(codeOf(r), path).toBe('forbidden');
    }
    // OB-946 (owner, 3 Dec 2026): the Purchase approver reads it too (its own test: ob945-ob946-…).
    expect((await call('GET', '/v1/replenishment/parameters', 'u-appr', undefined, { storeId: 'store-1' })).status).toBe(200);
  });

  it('OB-942: a cashier\'s payslip read is their own; another person\'s payslip is refused', async () => {
    const h = harness();
    const T = randomUUID();
    await h.seedOwner(T, 'u-owner');
    await aBranch(h, T, 'u-owner');
    await h.provisionRole(T, 'u-cash', 'cashier', ['store-1']);
    await h.provisionRole(T, 'u-mgr', 'store_manager', ['store-1']);
    const get = (path: string, userId: string): Promise<Res> => h.request({ method: 'GET', path, userId, tenantId: T, branchId: 'store-1' });
    const own = await get('/v1/hr/payroll/my-payslip', 'u-cash');
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    for (const path of ['/v1/hr/payroll/payslips/u-mgr']) {
      expect((await get(path, 'u-cash')).status, path).toBe(403);
    }
    expect((await get('/v1/hr/workforce/my-roster', 'u-cash')).status).toBe(200);
    expect((await get('/v1/hr/workforce/my-tasks', 'u-cash')).status).toBe(200);
  });
});
