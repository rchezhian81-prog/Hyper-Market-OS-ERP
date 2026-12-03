// A real store box (edge/store-edge/src/main.ts startEdge) with the office PIN gate on (OB-259), for the integration and
// browser tests: a store setup naming an owner, a store manager, an accountant and a cashier, each with a till PIN issued
// on this box exactly as `till-pin` does (only the verifier is written). Synthetic people only.

import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startEdge, type EdgeProcess } from '../../edge/store-edge/src/main';
import { issueTillCredential, tillPinKey } from '../../packages/identity/src/till-pin';

export const OFFICE_KEY = ['office', 'gate', 'pack', 'key', 'for', 'tests'].join('-').padEnd(64, '0');
export const STORE = 'S-OFFICE';
export const PEOPLE = {
  owner: { userId: 'u-owner', displayName: 'Owner Person', roleId: 'owner', pin: '135790' },
  manager: { userId: 'u-manager', displayName: 'Manager Person', roleId: 'store_manager', pin: '246801' },
  accountant: { userId: 'u-accounts', displayName: 'Accounts Person', roleId: 'accountant', pin: '112233' },
  cashier: { userId: 'u-cashier', displayName: 'Cashier Person', roleId: 'cashier', pin: '998877' },
  // OB-942 / OB-945: a cashier's, a picker's and a driver's own PIN open their own screens, so the till-only answer is shown
  // with the PIN of a person whose only role opens nothing in the office (an Internal Committee member).
  floor: { userId: 'u-floor', displayName: 'Floor Person', roleId: 'internal_committee', pin: '445566' },
  // OB-945 (owner, 3 Dec 2026): a picker's own PIN opens their own screens (My payslip, My self-service, Help).
  picker: { userId: 'u-picker', displayName: 'Picker Person', roleId: 'picker', pin: '667788' },
} as const;

/** The roles as the store setup carries them — the permissions the gate and the screens read. */
const ROLES = [
  { id: 'owner', name: 'Owner', permissions: ['identity.self.read', 'till.dayclose.read', 'till.dayclose.approve', 'migration.cleaning.read', 'pos.sale.sync'] },
  { id: 'store_manager', name: 'Store manager', permissions: ['identity.self.read', 'till.dayclose.read', 'migration.cleaning.read', 'pos.sale.sync'] },
  { id: 'accountant', name: 'Accountant', permissions: ['identity.self.read', 'migration.cleaning.read'] },
  { id: 'cashier', name: 'Cashier', permissions: ['identity.self.read', 'pos.sale.sync', 'migration.screen.read'] },
  { id: 'picker', name: 'Picker', permissions: ['identity.self.read', 'payroll.ess.self', 'fulfilment.pack.record'] },
  { id: 'internal_committee', name: 'Internal Committee member', permissions: ['identity.self.read'] },
];

/** `base` is the screens' address (the office pages and the till); `lane` the box's lane socket (the till's writes). */
export interface OfficeBox { readonly edge: EdgeProcess; readonly base: string; readonly lane: string; readonly dataDir: string; stop(): Promise<void> }

/** Start the box (again, over the same folder, for a cold restart). `gate: false` starts it the old way, with no gate. */
export async function startOfficeBox(opts: {
  readonly dataDir?: string; readonly gate?: boolean;
  /** More pack sections (e.g. the store rules' closing `checklist`), merged over the default pack. */
  readonly packExtras?: Record<string, unknown>;
  /** More permissions for the store manager's role. */
  readonly managerPermissions?: readonly string[];
  /** More permissions for any role, by role id (e.g. the accountant's own daily screens). */
  readonly rolePermissions?: Readonly<Record<string, readonly string[]>>;
} = {}): Promise<OfficeBox> {
  const dataDir = opts.dataDir ?? await mkdtemp(join(tmpdir(), 'sre-office-gate-'));
  if (opts.dataDir === undefined) {
    const people = Object.values(PEOPLE);
    await writeFile(join(dataDir, 'store-pack.json'), JSON.stringify({
      version: 1,
      policies: { storeId: STORE, branchId: STORE, branchName: 'Office gate store', warehouseId: null, tradingDayCutoff: '00:00', staleAfterSeconds: 900, countApprovalThresholdMinor: 0 },
      lossPreventionRules: [],
      people: people.map((p) => ({ userId: p.userId, displayName: p.displayName, roleId: p.roleId })),
      roles: ROLES.map((r) => ({ ...r, permissions: [...r.permissions, ...(r.id === 'store_manager' ? opts.managerPermissions ?? [] : []), ...(opts.rolePermissions?.[r.id] ?? [])] })),
      roleAssignments: people.map((p) => ({ userId: p.userId, roleId: p.roleId, branchScope: [STORE] })),
      ...(opts.packExtras ?? {}),
    }), 'utf8');
    const at = new Date().toISOString();
    await writeFile(join(dataDir, 'till-credentials.json'), JSON.stringify({ version: 1, credentials: people.map((p) => issueTillCredential({ userId: p.userId, pin: p.pin, key: tillPinKey(OFFICE_KEY), issuedAt: at, issuedBy: 'test' })) }), { mode: 0o600 });
  }
  const edge = await startEdge({
    EDGE_DATA_DIR: dataDir, EDGE_TENANT_ID: 't-office', PACK_SIGNING_KEY: OFFICE_KEY, EDGE_CAPACITY_BYTES: '10485760',
    EDGE_LANE_PORT: '0', EDGE_LANE_ID: 'lane-1', EDGE_SCREEN_PORT: '0', EDGE_APPS_DIR: 'apps', EDGE_PACK_FILE: join(dataDir, 'store-pack.json'),
    ...(opts.gate === false ? {} : { EDGE_OFFICE_SIGN_IN: 'pin' }),
  }, () => {});
  if (edge === undefined || edge.screens === null || edge.screens === undefined || edge.lane === null || edge.lane === undefined) throw new Error('the box did not start');
  return { edge, base: `http://127.0.0.1:${edge.screens.port}`, lane: `http://127.0.0.1:${edge.lane.port}`, dataDir, stop: () => edge.stop() };
}
