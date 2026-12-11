import { describe, it, expect } from 'vitest';
import { AccessControl } from '../../packages/rbac/src/rbac';
import { ERP_NAVIGATION, SIMPLE_SHOP_HIDDEN, navigationFor } from '../../apps/web-erp/src/navigation';
import { ROLE_CATALOGUE } from '../../services/api/src/roles';

/**
 * **OB-980 (owner, 11 Dec 2026, in writing): "The shop runs all of these today: café or fresh food, online orders,
 * loyalty points, gift cards, credit (business) customers, rented counters, self-checkout, and payroll in this system.
 * The simple shop menu must keep every screen these need. Check pull request #1026 against this list."**
 * The check found one screen OB-972 hid that the shop needs: **Concessions** (the rented counters). This test holds the
 * whole list: with Simple shop on, the owner's menu still has every screen each of the eight needs.
 */
const NEEDED: Readonly<Record<string, readonly string[]>> = {
  'café or fresh food': ['production', 'production-recipes', 'production-costs', 'food-safety', 'scales', 'waste', 'expiry'],
  'online orders': ['online-orders', 'online-store', 'order-refunds', 'product-content'],
  'loyalty points': ['loyalty-desk'],
  'gift cards': ['gift-cards', 'stored-value'],
  'credit (business) customers': ['b2b'],
  'rented counters': ['concessions'],
  'self-checkout': ['fleet', 'till'],
  'payroll in this system': ['payroll', 'payroll-legal', 'my-payslip'],
};

describe('OB-980: the Simple shop menu keeps every screen the shop runs today', () => {
  const owner = new AccessControl(ROLE_CATALOGUE as never, [{ userId: 'u', roleId: 'owner', branchScope: 'all' }]);
  const menu = navigationFor(owner, { userId: 'u', branchId: 'S1', roleIds: ['owner'], simpleShop: true }).flatMap((g) => g.items.map((i) => i.id));

  for (const [activity, screens] of Object.entries(NEEDED)) {
    it(`${activity}: ${screens.join(', ')} — on the owner's Simple shop menu, none on the hidden list`, () => {
      for (const id of screens) {
        expect(ERP_NAVIGATION.some((i) => i.id === id), `${id} is a real screen`).toBe(true);
        expect(SIMPLE_SHOP_HIDDEN, `${activity} needs ${id}`).not.toContain(id);
        expect(menu, `${activity} needs ${id}`).toContain(id);
      }
    });
  }
});
