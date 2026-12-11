import { describe, it, expect } from 'vitest';
import { AccessControl } from '../../packages/rbac/src/rbac';
import { ERP_NAVIGATION, SIMPLE_SHOP_HIDDEN, canOpen, navigationFor, simpleShopHiddenFor } from '../../apps/web-erp/src/navigation';
import { ROLE_CATALOGUE } from '../../services/api/src/roles';
import { navigationPayload } from '../../edge/store-edge/src/screen-navigation';
import { known, notKnown, type StorePack } from '../../edge/store-edge/src/store-pack';
import { SETTINGS } from '../../packages/tenant/src/settings';
import { setupItem, validateSetupAnswer } from '../../packages/tenant/src/setup';

/**
 * **OB-972 (owner, 11 Dec 2026, in writing: "menu A") — one "Simple shop" switch on Settings hides a FIXED list of 16
 * screens a single shop does not use.** The owner's menu goes from 174 to 161, the store manager's from 154 to 142.
 * Nothing else is hidden; permissions do not change; switched off, every screen is back; a hidden screen still opens by
 * its link for whoever holds its permission.
 */

const ids = (roleId: string, simpleShop: boolean): string[] => {
  const access = new AccessControl(ROLE_CATALOGUE as never, [{ userId: 'u', roleId, branchScope: 'all' }]);
  return navigationFor(access, { userId: 'u', branchId: 'S1', roleIds: [roleId], simpleShop }).flatMap((g) => g.items.map((i) => i.id));
};

describe('the switch hides only the list, and only from the menu', () => {
  it('switched on, a role loses exactly the listed screens it held — nothing else; switched off, all are back', () => {
    for (const role of ROLE_CATALOGUE) {
      const off = ids(role.id, false);
      const on = ids(role.id, true);
      expect(on, role.id).toEqual(off.filter((id) => !SIMPLE_SHOP_HIDDEN.includes(id)));
      const access = new AccessControl(ROLE_CATALOGUE as never, [{ userId: 'u', roleId: role.id, branchScope: 'all' }]);
      expect(simpleShopHiddenFor(access, { userId: 'u', branchId: 'S1' }), role.id).toBe(off.length - on.length);
      // The switch absent is the switch off.
      expect(navigationFor(access, { userId: 'u', branchId: 'S1', roleIds: [role.id] }).flatMap((g) => g.items.map((i) => i.id))).toEqual(off);
    }
  });

  it('permissions are untouched: a hidden screen still opens for whoever holds its word, and stays refused for who does not', () => {
    const owner = new AccessControl(ROLE_CATALOGUE as never, [{ userId: 'u', roleId: 'owner', branchScope: 'all' }]);
    const cashier = new AccessControl(ROLE_CATALOGUE as never, [{ userId: 'u', roleId: 'cashier', branchScope: 'all' }]);
    for (const id of SIMPLE_SHOP_HIDDEN.filter((x) => x !== 'partners' && x !== 'developer-docs')) {
      const path = ERP_NAVIGATION.find((i) => i.id === id)!.path;
      expect(canOpen(owner, { userId: 'u', branchId: 'S1', simpleShop: true }, path), id).toBe(true);
      expect(canOpen(cashier, { userId: 'u', branchId: 'S1', simpleShop: true }, path), id).toBe(false);
    }
  });
});

describe('the store computer applies the setting from the pack it holds (P-01)', () => {
  const OWNER_ROLE = ROLE_CATALOGUE.find((r) => r.id === 'owner')!;
  const MGR_ROLE = ROLE_CATALOGUE.find((r) => r.id === 'store_manager')!;
  const pack = (simpleShop: boolean | undefined): StorePack => {
    const over: Record<string, unknown> = {
      roles: known([OWNER_ROLE, MGR_ROLE]),
      roleAssignments: known([{ userId: 'u-owner', roleId: 'owner', branchScope: 'all' }, { userId: 'u-mgr', roleId: 'store_manager', branchScope: ['b1'] }]),
      policies: known({ storeId: 'store-1', branchId: 'b1', branchName: 'Main', tradingDayCutoff: '02:00', ...(simpleShop === undefined ? {} : { simpleShop }) }),
    };
    return new Proxy({} as Record<string, unknown>, { get: (_t, key) => (key in over ? over[key as string] : notKnown('not pulled')) }) as unknown as StorePack;
  };
  const menu = (p: StorePack, who: string) => navigationPayload({ screen: 'manager', pack: p, payload: { userId: who }, screenOf: () => null });
  const count = (m: ReturnType<typeof menu>) => m.groups.reduce((n, g) => n + g.items.length, 0);

  it('off (or not in the pack): every screen, and no note', () => {
    for (const p of [pack(undefined), pack(false)]) {
      expect(count(menu(p, 'u-owner'))).toBe(174);
      expect(menu(p, 'u-owner').simpleShop).toBeUndefined();
    }
  });

  it('on: the owner 161 and the manager 142; the note says how many of THEIR screens are hidden and where to show them', () => {
    const owner = menu(pack(true), 'u-owner');
    const mgr = menu(pack(true), 'u-mgr');
    expect(count(owner)).toBe(161);
    expect(count(mgr)).toBe(142);
    expect(owner.groups.flatMap((g) => g.items.map((i) => i.id)).filter((id) => SIMPLE_SHOP_HIDDEN.includes(id))).toEqual([]);
    expect(owner.simpleShop).toEqual({ hidden: 13, settingsPath: '/settings' });
    // The manager may not open Settings: the note names no link she would be refused on.
    expect(mgr.simpleShop).toEqual({ hidden: 12, settingsPath: null });
  });
});

describe('the setting itself', () => {
  it('is one ordinary yes/no store setting, off by default, not high-impact', () => {
    expect(SETTINGS.SIMPLE_SHOP).toMatchObject({ key: 'menu.simple_shop', defaultValue: false });
    const item = setupItem('menu.simple_shop')!;
    expect(item).toBeDefined();
    expect(() => validateSetupAnswer(item, true)).not.toThrow();
    expect(() => validateSetupAnswer(item, false)).not.toThrow();
    expect(() => validateSetupAnswer(item, 'yes')).toThrow();
  });
});
