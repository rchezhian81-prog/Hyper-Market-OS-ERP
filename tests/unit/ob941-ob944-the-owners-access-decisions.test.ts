import { describe, it, expect } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as gateModule from '../../edge/store-edge/src/office-sign-in';
import { OfficeSessions, OFFICE_ROLE_IDS, type PinCheck } from '../../edge/store-edge/src/office-sign-in';
import { ROLE_CATALOGUE, SECTION_28_ROLES } from '../../services/api/src/roles';
import { DAILY_WORK, ERP_NAVIGATION } from '../../apps/web-erp/src/navigation';

/**
 * The owner's access decisions of 2 Dec 2026, in writing ("1 A, 2 A, 3 A, 4 A"):
 *   • OB-941 — the Receiver/QC, the Warehouse user, the Purchase user, the Purchase approver, the Picker and the Delivery
 *     driver hold the two words the cashier holds for Help and procedures: read them, and acknowledge a sheet for themselves.
 *     A role not named (the security reviewer, "nothing else") still does not.
 *   • OB-942 — a cashier's own PIN opens their own four screens (My tasks, My payslip, My self-service, Help) and nothing
 *     else; every door that asks for a whole-office sign-in stays shut to it. The Picker and the Delivery driver: not decided.
 *   • OB-943 — the Purchase user reads stock (read only): never a stock movement, an adjustment or a count.
 */

const HELP_WORDS = ['workforce.help.read', 'workforce.sop.ack.self'];
const SIX = ['receiver_qc', 'warehouse_user', 'purchase_user', 'purchase_approver', 'picker', 'delivery_driver'];
const roleOf = (id: string) => ROLE_CATALOGUE.find((r) => r.id === id)!;
// The own-screens rule's names, read loosely so this file fails (rather than does not compile) before the rule exists.
const g = gateModule as unknown as Record<string, unknown>;

describe('OB-941: the six roles read Help and acknowledge their own sheets', () => {
  it('the cashier\'s two Help words are the ones the Help screen asks for', () => {
    expect(roleOf('cashier').permissions).toEqual(expect.arrayContaining(HELP_WORDS));
    expect(ERP_NAVIGATION.find((i) => i.id === 'help')?.requires).toBe('workforce.help.read');
  });

  it.each(SIX)('%s holds both words, each written down with its reason', (id) => {
    expect(roleOf(id).permissions).toEqual(expect.arrayContaining(HELP_WORDS));
    const written = SECTION_28_ROLES.find((r) => r.id === id)!;
    for (const w of HELP_WORDS) expect(written.words.find((x) => x.permission === w)?.why, `${id} ${w}`).toMatch(/OB-941/);
  });

  it('a role that is not named does not: the security reviewer still holds neither', () => {
    for (const w of HELP_WORDS) expect(roleOf('security_reviewer').permissions).not.toContain(w);
  });
});

describe('OB-943: the Purchase user reads stock, and moves none', () => {
  it('holds the stock-read word the Reorder page asks for; never a movement, adjustment or count word', () => {
    const pu = roleOf('purchase_user').permissions;
    expect(pu).toContain('inventory.availability.read');
    for (const w of ['inventory.movement.append', 'inventory.adjustment.approve', 'inventory.adjustment.request', 'inventory.count.plan', 'inventory.count.commit', 'inventory.dsd.checkin', 'purchase.order.receive']) {
      expect(pu, w).not.toContain(w);
    }
    expect(SECTION_28_ROLES.find((r) => r.id === 'purchase_user')!.words.find((x) => x.permission === 'inventory.availability.read')?.why).toMatch(/OB-943/);
  });

  it('OB-946 (owner, 3 Dec 2026): the Purchase approver now reads stock too — see ob945-ob946-the-owners-access-decisions-part-2', () => {
    expect(roleOf('purchase_approver').permissions).toContain('inventory.availability.read');
  });
});

const pins = (good: Record<string, string>): PinCheck => ({
  verifyPerson: async ({ staffId, pin }) => (good[staffId] === pin ? { ok: true, userId: staffId, displayName: staffId } : { ok: false, refusedBecause: 'wrong_staff_id_or_pin', laneMessage: '' }),
});

describe('OB-942: a cashier\'s own PIN opens their own four screens, nothing else', () => {
  it('the cashier signs in to their own screens only; the whole-office check still says "not an office role"; a committee-only PIN is refused', async () => {
    let now = Date.parse('2026-12-02T10:00:00.000Z');
    const roles: Record<string, string[]> = { 'u-c': ['cashier'], 'u-p': ['internal_committee'], 'u-d': ['internal_committee'], 'u-m': ['store_manager'] };
    const gate = await OfficeSessions.open({
      dataDir: await mkdtemp(join(tmpdir(), 'ob942-')), capacityBytes: 1_000_000,
      pins: pins({ 'u-c': '222222', 'u-p': '333333', 'u-d': '444444', 'u-m': '111111' }), officeRolesOf: (u) => roles[u] ?? [], displayNameOf: (u) => u, now: () => new Date(now).toISOString(),
    });
    const cash = await gate.signIn({ staffId: 'u-c', pin: '222222' });
    expect(cash).toMatchObject({ ok: true, userId: 'u-c', scope: 'own_screens' });
    if (!cash.ok) throw new Error('no sign-in');
    // Every door that asks for a whole-office sign-in (the day close, the privilege acts, the evening check, …) still refuses.
    expect(await gate.check(cash.token)).toEqual({ ok: false, refusedBecause: 'not_an_office_role' });
    const checkPerson = (gate as unknown as { checkPerson: (t: string) => Promise<unknown> }).checkPerson.bind(gate);
    expect(await checkPerson(cash.token)).toMatchObject({ ok: true, userId: 'u-c', scope: 'own_screens' });
    // The manager's sign-in is a whole-office one, as before.
    const mgr = await gate.signIn({ staffId: 'u-m', pin: '111111' });
    expect(mgr).toMatchObject({ ok: true, scope: 'office' });
    // A role on neither list is refused exactly as before (the Picker and the Delivery driver: OB-945, part 2's test).
    expect(await gate.signIn({ staffId: 'u-p', pin: '333333' })).toEqual({ ok: false, refusedBecause: 'not_an_office_role' });
    expect(await gate.signIn({ staffId: 'u-d', pin: '444444' })).toEqual({ ok: false, refusedBecause: 'not_an_office_role' });
    // Thirty minutes, then the PIN again.
    now += 30 * 60_000;
    expect(await checkPerson(cash.token)).toEqual({ ok: false, refusedBecause: 'session_ended' });
    // The cashier role taken away: the own-screens sign-in ends (and stays ended).
    const again = await gate.signIn({ staffId: 'u-c', pin: '222222' });
    if (!again.ok) throw new Error('no sign-in');
    roles['u-c'] = ['internal_committee'];
    expect(await checkPerson(again.token)).toEqual({ ok: false, refusedBecause: 'not_an_office_role' });
    roles['u-c'] = ['cashier'];
    expect(await checkPerson(again.token)).toEqual({ ok: false, refusedBecause: 'not_signed_in' });
  });

  it('the four screens, and the only head-office calls they make — each one about the person signed in', () => {
    expect(g['OWN_SCREENS_ROLE_IDS']).toEqual(['cashier', 'picker', 'delivery_driver']); // OB-945 added the picker and the driver
    expect(g['OWN_SCREENS']).toEqual(['my-tasks', 'my-payslip', 'ess', 'help']);
    // The cashier's daily menu, less the till, is exactly those four.
    expect(DAILY_WORK['cashier']!.filter((id) => id !== 'till')).toEqual(['my-tasks', 'my-payslip', 'ess', 'help']);
    expect(OFFICE_ROLE_IDS).not.toContain('cashier');
    const allowed = g['ownScreenCallAllowed'] as (m: string, p: string) => boolean;
    for (const [m, p] of [['GET', '/v1/hr/payroll/my-payslip'], ['GET', '/v1/hr/workforce/my-roster'], ['GET', '/v1/hr/workforce/my-tasks'], ['POST', '/v1/hr/workforce/assigned-tasks/t-1/complete'], ['GET', '/v1/hr/workforce/help'], ['POST', '/v1/hr/workforce/sops/SOP-01/acknowledge'], ['GET', '/v1/identity/me']] as const) {
      expect(allowed(m, p), `${m} ${p}`).toBe(true);
    }
    for (const [m, p] of [['GET', '/v1/hr/payroll/payslips/u-other'], ['GET', '/v1/hr/payroll/payslips/u-other/2026-11'], ['POST', '/v1/hr/payroll/my-payslip'], ['GET', '/v1/identity/users'], ['GET', '/v1/inventory/availability'], ['POST', '/v1/hr/workforce/assigned-tasks/t-1'], ['GET', '/v1/hr/workforce/help/built-in'], ['POST', '/v1/hr/workforce/help/sops/X'], ['GET', '/v1/hr/workforce/my-tasks/../users'], ['GET', '/v1/catalogue/products/SALT']] as const) {
      expect(allowed(m, p), `${m} ${p}`).toBe(false);
    }
    expect(g['OWN_SCREEN_WORK']).toEqual(['SopAcknowledged']);
  });
});
