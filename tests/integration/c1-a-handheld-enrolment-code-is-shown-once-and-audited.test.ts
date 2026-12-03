import { describe, it, expect } from 'vitest';
import { useRestartableBackings } from '../support/p3-backings';
import { aBranch } from '../support/a-branch';
import { randomUUID } from 'node:crypto';
import { enrolmentCodeHash } from '../../packages/platform-admin/src/device-enrolment';
import { WITHHELD_ON_REPLAY } from '../../services/kernel/src/pipeline';

/**
 * **C1 · D-171 · OB-947 — a handheld's enrolment code, issued from the Devices page, is shown once and audited (SP-3a ·
 * ADR-0019 · M33 · M34 · hard rule #4).** Through the REAL API — in memory and, with DATABASE_URL, on real PostgreSQL with a
 * cold restart. Synthetic data only.
 *   • the store manager (who holds `platform.device.manage`) gets a code for a registered handheld: one day, the route's own
 *     default; head office's register keeps only its fingerprint;
 *   • the same press replayed (same key) — before or after a restart — gets the first answer WITHOUT the code: head office
 *     kept no copy of it (`shownOnce`), and the reply says `no-store`;
 *   • the issue is on the audit trail: who, which device, the fingerprint and the expiry — never the code;
 *   • a cashier is refused, and so are a till, a blocked handheld and a device head office does not know (no code made).
 */

const backings = useRestartableBackings();
const OWNER = 'u-owner'; const MGR = 'u-mgr'; const CASH = 'u-cash'; const STORE = 'store-1';

describe.each(backings.map((b) => [b.name, b] as const))('C1 · the enrolment code on %s', (_name, backing) => {
  it('is shown once to the manager, never kept for a replay (even after a restart), and audited without the code', async () => {
    const h = backing.harness();
    const T = randomUUID();
    await h.seedOwner(T, OWNER);
    await aBranch(h, T, OWNER, STORE);
    await h.provisionRole(T, MGR, 'store_manager', [STORE]);
    await h.provisionRole(T, CASH, 'cashier', [STORE]);
    const as = (who: string, path: string, body: unknown, key = `k-${randomUUID()}`) => h.request({ method: 'POST', path, userId: who, tenantId: T, branchId: STORE, idempotencyKey: key, body });
    expect((await as(OWNER, '/v1/platform/devices/hh-7/register', { branchId: STORE, kind: 'handheld', label: 'Dock handheld' })).status).toBe(201);

    const first = await as(MGR, '/v1/platform/devices/hh-7/enrolment', {}, 'press-1');
    expect(first.status).toBe(201);
    const issued = first.body as { code: string; expiresAt: string; issuedAt: string };
    expect(issued.code).toMatch(/^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/);
    expect(Date.parse(issued.expiresAt) - Date.parse(issued.issuedAt)).toBe(24 * 60 * 60_000);
    expect(String(first.headers?.['cache-control'] ?? '')).toMatch(/no-store/);

    // The same press again (a lost reply resent): the first answer, but the code withheld — head office kept no copy.
    const replay = await as(MGR, '/v1/platform/devices/hh-7/enrolment', {}, 'press-1');
    expect(replay.status).toBe(201);
    expect((replay.body as { code: string }).code).toBe(WITHHELD_ON_REPLAY);
    expect((replay.body as { expiresAt: string }).expiresAt).toBe(issued.expiresAt);

    // On PostgreSQL, a cold restart over the same store and replay store: the replay still carries no code; the register still
    // holds only the fingerprint. (The in-memory backing keeps no replay store across a restart, so it replays on the same one.)
    const h2 = backing.name === 'real PostgreSQL' ? backing.harness(h) : h;
    const cold = await h2.request({ method: 'POST', path: '/v1/platform/devices/hh-7/enrolment', userId: MGR, tenantId: T, branchId: STORE, idempotencyKey: 'press-1', body: {} });
    expect(cold.status).toBe(201);
    expect((cold.body as { code: string }).code).toBe(WITHHELD_ON_REPLAY);
    const fleet = (await h2.request({ method: 'GET', path: '/v1/platform/devices', userId: OWNER, tenantId: T })).body as { devices: { deviceId: string; enrolment?: { codeHash: string; expiresAt: string } }[] };
    expect(fleet.devices.find((d) => d.deviceId === 'hh-7')?.enrolment).toMatchObject({ codeHash: enrolmentCodeHash(issued.code), expiresAt: issued.expiresAt });
    expect(JSON.stringify(fleet)).not.toContain(issued.code);

    // The audit trail: who issued a code for which device — the fingerprint and the expiry, never the code.
    const trail = (await h2.request({ method: 'GET', path: '/v1/audit/trail', userId: OWNER, tenantId: T, query: { action: 'device.enrolment.issue' } })).body as { matches: { actorId: string; objectId: string; after: Record<string, unknown> }[] };
    expect(trail.matches.map((m) => [m.actorId, m.objectId])).toEqual([[MGR, 'hh-7']]);
    expect(trail.matches[0]!.after).toMatchObject({ kind: 'handheld', label: 'Dock handheld', codeHash: enrolmentCodeHash(issued.code), expiresAt: issued.expiresAt });
    expect(JSON.stringify(trail)).not.toContain(issued.code);
  });

  it('a cashier, a till, a blocked handheld and an unknown device get no code', async () => {
    const h = backing.harness();
    const T = randomUUID();
    await h.seedOwner(T, OWNER);
    await aBranch(h, T, OWNER, STORE);
    await h.provisionRole(T, CASH, 'cashier', [STORE]);
    const as = (who: string, path: string, body: unknown) => h.request({ method: 'POST', path, userId: who, tenantId: T, branchId: STORE, idempotencyKey: `k-${randomUUID()}`, body });
    const code = (r: { body: unknown }) => (r.body as { error?: { code?: string } }).error?.code;
    await as(OWNER, '/v1/platform/devices/hh-1/register', { branchId: STORE, kind: 'handheld', label: 'Handheld 1' });
    await as(OWNER, '/v1/platform/devices/hh-2/register', { branchId: STORE, kind: 'handheld', label: 'Handheld 2' });
    await as(OWNER, '/v1/platform/devices/lane-1/register', { branchId: STORE, kind: 'pos_lane', label: 'Till 1' });
    await as(OWNER, '/v1/platform/devices/hh-2/status', { status: 'blocked', reason: 'lost on the floor (synthetic)' });

    const cashier = await as(CASH, '/v1/platform/devices/hh-1/enrolment', {});
    expect(cashier.status).toBe(403);
    expect(JSON.stringify(cashier.body)).not.toMatch(/"code":"[A-Z2-9]{5}-/);
    const till = await as(OWNER, '/v1/platform/devices/lane-1/enrolment', {});
    expect([till.status, code(till)]).toEqual([422, 'device_kind_cannot_enrol']);
    const blocked = await as(OWNER, '/v1/platform/devices/hh-2/enrolment', {});
    expect([blocked.status, code(blocked)]).toEqual([409, 'device_not_active']);
    const unknown = await as(OWNER, '/v1/platform/devices/hh-99/enrolment', {});
    expect([unknown.status, code(unknown)]).toEqual([404, 'device_not_registered']);

    const fleet = (await h.request({ method: 'GET', path: '/v1/platform/devices', userId: OWNER, tenantId: T })).body as { devices: { deviceId: string; enrolment?: unknown }[] };
    expect(fleet.devices.filter((d) => d.enrolment !== undefined)).toEqual([]);
    const trail = (await h.request({ method: 'GET', path: '/v1/audit/trail', userId: OWNER, tenantId: T, query: { action: 'device.enrolment.issue' } })).body as { matches: unknown[] };
    expect(trail.matches).toEqual([]);
  });
});
