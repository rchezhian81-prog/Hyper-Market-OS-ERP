import { describe, it, expect } from 'vitest';
import { AccessControl } from '../../packages/rbac/src/rbac';
import { ERP_NAVIGATION, SIMPLE_SHOP_HIDDEN, navigationFor } from '../../apps/web-erp/src/navigation';
import { ROLE_CATALOGUE } from '../../services/api/src/roles';

/**
 * **Guardrail — OB-972 (owner, 11 Dec 2026, in writing: "menu A").** The "Simple shop" switch hides EXACTLY the 15 screens (16 until OB-980, 11 Dec 2026, put Concessions — the rented counters — back)
 * put to the owner, and the counts he was told hold: his menu 174 → 161, the store manager's 154 → 142. A screen added to or
 * taken off the list, or a new screen that changes these counts, must come back to the owner first (P-03 · P-07 · P-08).
 */

const THE_LIST = [
  'supplier-submissions', 'display-contracts', 'range-clusters', 'gates', 'epr', 'company-report', 'branch-compare',
  'branches', 'rollout', 'esl', 'cert-in', 'partner-webhooks', 'floor-devices', 'partners', 'developer-docs',
];

const ids = (roleId: string, simpleShop: boolean): string[] => {
  const access = new AccessControl(ROLE_CATALOGUE as never, [{ userId: 'u', roleId, branchScope: 'all' }]);
  return navigationFor(access, { userId: 'u', branchId: 'S1', roleIds: [roleId], simpleShop }).flatMap((g) => g.items.map((i) => i.id));
};

describe('the list is exactly the one the owner chose', () => {
  it('names the 15 screens, each once, each a real screen of the menu', () => {
    expect([...SIMPLE_SHOP_HIDDEN].sort()).toEqual([...THE_LIST].sort());
    expect(new Set(SIMPLE_SHOP_HIDDEN).size).toBe(15);
    for (const id of SIMPLE_SHOP_HIDDEN) expect(ERP_NAVIGATION.some((i) => i.id === id), id).toBe(true);
  });

  it('never hides a screen that shows problems, alerts, sync or a legal duty (P-08)', () => {
    for (const id of ['dashboard', 'approval-requests', 'integration-health', 'failed-jobs', 'incidents', 'store-computers', 'settings',
      'gst-returns', 'payroll', 'payroll-legal', 'data-requests', 'posh-report']) {
      expect(SIMPLE_SHOP_HIDDEN, id).not.toContain(id);
    }
  });
});

describe('the counts the owner was told', () => {
  it.each([
    ['owner', 174, 161], ['store_manager', 154, 142], ['accountant', 47, 46], ['platform_admin', 21, 15], ['security_reviewer', 11, 8],
    ['purchase_user', 31, 31], ['cashier', 20, 20], ['warehouse_user', 26, 26],
  ] as const)('%s: %i screens, %i with Simple shop on', (roleId, off, on) => {
    expect(ids(roleId, false)).toHaveLength(off);
    expect(ids(roleId, true)).toHaveLength(on);
  });
});
