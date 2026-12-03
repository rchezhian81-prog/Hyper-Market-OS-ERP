import { describe, it, expect } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OfficeSessions, OFFICE_ROLE_IDS, OWN_SCREENS, OWN_SCREENS_ROLE_IDS, type PinCheck } from '../../edge/store-edge/src/office-sign-in';
import { ROLE_CATALOGUE, SECTION_28_ROLES } from '../../services/api/src/roles';
import { ERP_NAVIGATION } from '../../apps/web-erp/src/navigation';

/**
 * The owner's access decisions of 3 Dec 2026, in writing ("picker A, approver A"):
 *   • OB-945 — the Picker's and the Delivery driver's own PIN opens, at the store computer's front door, their own screens
 *     (the ones of My tasks, My payslip, My self-service and Help their own permissions open), exactly as the cashier's
 *     does (OB-942) — and nothing else. No permission is added: each role opens only what it already holds.
 *   • OB-946 — the Purchase approver reads stock (read only), as the Purchase user does (OB-943): never a stock movement,
 *     a count or an adjustment.
 *   • A role that is neither an office role nor an own-screens role (the Internal Committee member alone) is still told
 *     "This PIN opens the till only".
 */

const roleOf = (id: string) => ROLE_CATALOGUE.find((r) => r.id === id)!;
/** The own screens a role's own permissions open — read from the menu's own `requires`, as the store computer does. */
const ownScreensOf = (roleId: string): string[] =>
  OWN_SCREENS.filter((s) => ERP_NAVIGATION.some((i) => i.id === s && roleOf(roleId).permissions.includes(i.requires)));
const MOVES = ['inventory.movement.append', 'inventory.adjustment.approve', 'inventory.adjustment.request', 'inventory.count.plan', 'inventory.count.commit', 'inventory.dsd.checkin', 'purchase.order.receive'];

const pins = (good: Record<string, string>): PinCheck => ({
  verifyPerson: async ({ staffId, pin }) => (good[staffId] === pin ? { ok: true, userId: staffId, displayName: staffId } : { ok: false, refusedBecause: 'wrong_staff_id_or_pin', laneMessage: '' }),
});

describe('OB-945: the Picker and the Delivery driver open their own screens on the store computer, like the cashier', () => {
  it('both roles are own-screens roles; neither is an office role', () => {
    expect(OWN_SCREENS_ROLE_IDS).toEqual(['cashier', 'picker', 'delivery_driver']);
    for (const id of ['picker', 'delivery_driver']) expect(OFFICE_ROLE_IDS).not.toContain(id);
  });

  it.each(['picker', 'delivery_driver'])('%s: My payslip, My self-service and Help — My tasks is not theirs (no permission is added)', (id) => {
    expect(ownScreensOf(id)).toEqual(['my-payslip', 'ess', 'help']);
    expect(roleOf(id).permissions).not.toContain('workforce.task.complete.own');
    // Unchanged words: the decision opened screens, it granted nothing.
    const written = SECTION_28_ROLES.find((r) => r.id === id)!;
    expect(written.words.map((w) => w.permission)).toEqual(roleOf(id).permissions);
    expect(roleOf(id).permissions).toHaveLength(5);
  });

  it('the gate signs a picker and a driver in to their own screens only; the whole-office check still refuses them; a committee-only PIN still opens the till only', async () => {
    const now = Date.parse('2026-12-03T10:00:00.000Z');
    const roles: Record<string, string[]> = { 'u-p': ['picker'], 'u-d': ['delivery_driver'], 'u-ic': ['internal_committee'], 'u-m': ['store_manager'] };
    const gate = await OfficeSessions.open({
      dataDir: await mkdtemp(join(tmpdir(), 'ob945-')), capacityBytes: 1_000_000,
      pins: pins({ 'u-p': '333333', 'u-d': '444444', 'u-ic': '555555', 'u-m': '111111' }), officeRolesOf: (u) => roles[u] ?? [], displayNameOf: (u) => u, now: () => new Date(now).toISOString(),
    });
    for (const [user, pin] of [['u-p', '333333'], ['u-d', '444444']] as const) {
      const s = await gate.signIn({ staffId: user, pin });
      expect(s, user).toMatchObject({ ok: true, userId: user, scope: 'own_screens' });
      if (!s.ok) throw new Error('no sign-in');
      // Every door that asks for a whole-office sign-in (the day close, the privilege acts, …) still refuses.
      expect(await gate.check(s.token), user).toEqual({ ok: false, refusedBecause: 'not_an_office_role' });
      expect(await gate.checkPerson(s.token), user).toMatchObject({ ok: true, userId: user, scope: 'own_screens' });
    }
    // The till-only answer is still reachable: a person whose only role opens nothing in the office.
    expect(await gate.signIn({ staffId: 'u-ic', pin: '555555' })).toEqual({ ok: false, refusedBecause: 'not_an_office_role' });
    expect(await gate.signIn({ staffId: 'u-m', pin: '111111' })).toMatchObject({ ok: true, scope: 'office' });
    // The picker role taken away: the own-screens sign-in ends.
    const again = await gate.signIn({ staffId: 'u-p', pin: '333333' });
    if (!again.ok) throw new Error('no sign-in');
    roles['u-p'] = ['internal_committee'];
    expect(await gate.checkPerson(again.token)).toEqual({ ok: false, refusedBecause: 'not_an_office_role' });
  });

  it('the roles that still get "This PIN opens the till only" are the staff roles on neither list', () => {
    const tillOnly = ROLE_CATALOGUE.map((r) => r.id).filter((id) => !OFFICE_ROLE_IDS.includes(id) && !OWN_SCREENS_ROLE_IDS.includes(id));
    expect(tillOnly).toContain('internal_committee');
    for (const id of ['cashier', 'picker', 'delivery_driver', 'receiver_qc', 'warehouse_user', 'purchase_user', 'purchase_approver']) expect(tillOnly).not.toContain(id);
  });
});

describe('OB-946: the Purchase approver reads stock, and moves none', () => {
  it('holds the stock-read word the Reorder page asks for, written down with its reason; never a movement, adjustment or count word', () => {
    const pa = roleOf('purchase_approver').permissions;
    expect(pa).toContain('inventory.availability.read');
    for (const w of MOVES) expect(pa, w).not.toContain(w);
    expect(SECTION_28_ROLES.find((r) => r.id === 'purchase_approver')!.words.find((x) => x.permission === 'inventory.availability.read')?.why).toMatch(/OB-946/);
  });

  it('the Purchase approver still drafts nothing and pays nothing (one person drafts, another approves)', () => {
    const pa = roleOf('purchase_approver').permissions;
    for (const w of ['purchase.order.propose', 'purchase.supplier.manage', 'purchase.supplier.bank', 'purchase.supplier.pay']) expect(pa, w).not.toContain(w);
  });
});
