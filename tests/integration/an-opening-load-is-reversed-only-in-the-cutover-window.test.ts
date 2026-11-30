import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { apiHarness, type ApiHarness } from '../support/api-harness';
import { aStoreWithRules } from '../support/store-rules';
import { MemoryIdempotencyStore, SqlIdempotencyStore } from '../../services/kernel/src/index';
import { pgPoolClient } from '../../packages/persistence/src/pg-client';
import { InMemoryEventStore, SqlEventStore, type EventStore } from '../../packages/persistence/src/event-store';
import { runMigrations } from '../../packages/persistence/src/migrations';
import { DEFAULT_RETAIL_POSTING_MAP } from '../../packages/finance/src/index';
import { planLoad, executeLoad, type ExtractBundle, type LoadRequest } from '../../packages/migration/src/index';
import { STREAM, streamName } from '../../services/api/src/adapters';
import { prepareCutoverEvidence, askTheGate, agreeRollbackLimits } from '../support/cutover-go';
import { makeEvent } from '../../packages/contracts/src/event';

/**
 * **OB-44 "A" (owner, 11 Oct 2026, "Trial: new shop; cutover: reverse") — an opening load is reversed only inside the real
 * cutover window, by a named person with a SECOND approver, through each domain's own compensating record, kept, and read back
 * to zero against the load (GT-05 · MG-08 · MG-11 · §28 · hard rules #2 #6 #10).**
 *
 * A synthetic opening — stock at two places with a batch, two gift cards / store credit, a credit customer's invoice, loyalty
 * points, two supplier bills (signed and posted) and the old trial balance (signed and posted) — is loaded through the real
 * routes, on the in-memory store and, with DATABASE_URL, on REAL PostgreSQL. Then:
 *
 *   0. OB-52 "A" (owner, 11 Oct 2026, "Opens at your GO", 48 hours): the window is never typed — the old window route is
 *      gone (410). Before any GO the reversal is refused (`no_cutover_go`); a NO GO decision (checks still failing) opens
 *      nothing, nor does a GO said by anybody but the owner; the gate's GO — every check passed on head office's records
 *      and the owner, signed in, said GO — is kept and audited, and opens the window, which closes exactly 48 hours later;
 *      a later GO never moves it; a restart reads the same window;
 *   1. after the close the reversal is refused by name (`outside_cutover_window`), nothing recorded; a request made inside
 *      the window whose approval arrives after the close is refused and nothing is reversed; a store manager cannot ask at
 *      all; a request for a card that has been spent since is refused by name;
 *   1b. round 7 (hard rule #10): the items a reversal takes back are head office's — every gift card, credit, invoice and points
 *      opening the load registered when it created them; a request that NAMES items is refused; a card issued after the load
 *      is never touched and never on the read-back;
 *   2. inside the window the owner asks; the SAME person cannot approve (`self_approval`); a second owner approves;
 *   3. every opening is taken back out by its own domain's record — stock out at its own cost, the cards adjusted to zero, the
 *      invoice credited, the points reversed, the supplier bills reversed and their postings undone, the trial balance's
 *      journal mirrored — and nothing is deleted: every opening record is still there beside its reversal;
 *   4. the read-back nets every domain to zero; the domains' own reads agree (on-hand, value, card balances, ageing, points,
 *      the supplier account, the payables ledger, the account openings); approving again lands nothing twice.
 */

const OPERATOR = 'u-loader';   // owner: runs the load, asks for the reversal
const APPROVER = 'u-owner2';   // a second owner: approves it
const ACCOUNTANT = 'u-acct';
const MANAGER = 'u-mgr';
const STORE = 'S1';
const BACK = 'S1-BACK';
const LOAD = 'load-cutover';
const COUNT_DATE = new Date().toISOString().slice(0, 10);
// D-158: the count is today, so the batch and the gift card run out a while AFTER today — a fixed 2027 date would
// become "expired before the count date" (refused by the load) once the calendar passed it.
const daysAfterCount = (n: number): string => new Date(Date.parse(`${COUNT_DATE}T00:00:00.000Z`) + n * 86_400_000).toISOString().slice(0, 10);
const BATCH_EXPIRY = daysAfterCount(210);
const GIFT_CARD_EXPIRY = daysAfterCount(400);

function extract(): ExtractBundle {
  const products = [1, 2, 3].map((i) => ({
    productId: `P-${i}`, sku: `SKU-${i}`, name: `Synthetic item ${i}`, baseUom: 'each', primaryCategoryId: 'home', taxClass: '3402',
    lifecycle: 'active' as const, barcodes: [{ code: `INT-${i}`, kind: 'internal' as const }], priceMinor: 2_000, mrpMinor: 2_500, costMinor: 1_000 + i * 100, marginFloorBps: 0,
  }));
  return {
    categories: [{ categoryId: 'home', name: 'Home care', parentId: null }],
    taxRates: [{ hsnCode: '3402', effectiveFrom: '2017-07-01', rateBps: 1800 }],
    products,
    suppliers: [{ partnerId: 'SUP-1', name: 'Synthetic Traders 1' }, { partnerId: 'SUP-2', name: 'Synthetic Traders 2' }],
    customers: [{ customerId: 'C-1', loyaltyPoints: 150 }, { customerId: 'C-2' }],
    openingStock: [
      { productId: 'P-1', locationId: STORE, quantityMinor: 12, uom: 'each', unitCostMinor: 1_100, batchId: 'B1', expiry: BATCH_EXPIRY },
      { productId: 'P-1', locationId: BACK, quantityMinor: 30, uom: 'each', unitCostMinor: 1_100, batchId: 'B1', expiry: BATCH_EXPIRY },
      { productId: 'P-2', quantityMinor: 7, uom: 'each', unitCostMinor: 1_200 },
      { productId: 'P-3', locationId: BACK, quantityMinor: 40, uom: 'each', unitCostMinor: 1_300 },
    ],
    storedValue: [
      { instrumentId: 'GV-1', kind: 'gift_card', customerId: 'C-1', balanceMinor: 50_000, expiresOn: GIFT_CARD_EXPIRY },
      { instrumentId: 'SC-1', kind: 'store_credit', customerId: 'C-2', balanceMinor: 12_500 },
    ],
    receivables: [{ customerId: 'C-1', invoiceId: 'INV-1', number: 'SRE/B2B/1001', issuedOn: '2026-09-01', dueOn: '2026-10-01', outstandingMinor: 180_000 }],
    payables: [
      { supplierId: 'SUP-1', openingId: 'OB-1', billNumber: 'BILL-1', billDate: '2026-09-15', outstandingMinor: 60_000 },
      { supplierId: 'SUP-2', openingId: 'OB-2', billNumber: 'BILL-2', billDate: '2026-09-15', outstandingMinor: 30_000 },
    ],
  };
}
const STOCK_VALUE = 42 * 1_100 + 7 * 1_200 + 40 * 1_300; // 106 600
const TB = [
  { accountCode: 'inventory', accountName: 'Stock in trade', debitMinor: STOCK_VALUE, creditMinor: 0 },
  { accountCode: 'bank', accountName: 'Bank', debitMinor: 200_000, creditMinor: 0 },
  { accountCode: 'opening_balances', accountName: 'Sundry creditors (control — bills loaded per supplier)', debitMinor: 0, creditMinor: 90_000 },
  { accountCode: 'capital', accountName: 'Capital', debitMinor: 0, creditMinor: STOCK_VALUE + 200_000 - 90_000 },
];
/** Round 7: what a caller might try to NAME — refused; head office reads the load's own opening-item register instead. */
const NAMED_ITEMS = {
  storedValue: [{ instrumentId: 'GV-1', balanceMinor: 50_000 }],
  receivables: [{ customerId: 'C-1', invoiceId: 'INV-1', outstandingMinor: 180_000 }],
  pointsCustomers: ['C-1'],
};

let pool: Pool | undefined;
const DATABASE_URL = process.env['DATABASE_URL'];
beforeAll(async () => {
  if (DATABASE_URL === undefined) return;
  pool = new Pool({ connectionString: DATABASE_URL, max: 6, options: '-c app.tenant_id=*' });
  const dir = 'db/migrations';
  await runMigrations(pgPoolClient(pool), readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') })));
});
afterAll(async () => { await pool?.end(); });
interface Backing { readonly store: EventStore; readonly idempotency: MemoryIdempotencyStore | SqlIdempotencyStore }
const backings: { name: string; backing: () => Backing }[] = [
  { name: 'the in-memory event store', backing: () => ({ store: new InMemoryEventStore(), idempotency: new MemoryIdempotencyStore() }) },
];
if (DATABASE_URL !== undefined) backings.push({ name: 'real PostgreSQL', backing: () => { const sql = pgPoolClient(pool!); return { store: new SqlEventStore(sql), idempotency: new SqlIdempotencyStore(sql) }; } });

type Reply = { status: number; body: unknown };
const codeOf = (r: Reply): string | undefined => (r.body as { error?: { code?: string } }).error?.code;
interface Line { domain: string; key: string; openedMinor: number; reversedMinor: number; netMinor: number }

async function loadedShop(h: ApiHarness, t: string) {
  await h.seedOwner(t, OPERATOR);
  await aStoreWithRules(h, t, OPERATOR, STORE, 0);
  await h.provisionRole(t, APPROVER, 'owner');
  await h.provisionRole(t, ACCOUNTANT, 'accountant');
  await h.provisionRole(t, MANAGER, 'store_manager');
  await h.enableFeature(t, 'b2b');
  let n = 0;
  const call = (method: 'GET' | 'POST' | 'PUT', path: string, userId: string, body?: unknown, key?: string, query?: Record<string, string>): Promise<Reply> =>
    h.request({ method, path, userId, tenantId: t, ...(method === 'GET' ? {} : { idempotencyKey: key ?? `k-${n += 1}` }), ...(body === undefined ? {} : { body }), ...(query === undefined ? {} : { query }) });
  const req: LoadRequest = {
    target: { targetId: 'cutover', tenantId: t, kind: 'rehearsal', label: 'OB-44 cutover tenant' }, tenantId: t, demoTenantIds: [], operator: OPERATOR,
    targetProductCount: 0, extractSealed: true, blockingExceptionsOpen: 0, loadId: LOAD, stockLocationId: STORE, receivedOnDate: COUNT_DATE, currency: 'INR',
  };
  const plan = planLoad(extract(), req);
  if (!plan.ok) throw new Error(`${plan.refusedBecause}: ${plan.problems.join('; ')}`);
  const loaded = await executeLoad(h, plan);
  if (!loaded.ok) throw new Error(JSON.stringify(loaded.steps.filter((s) => !s.ok)));
  // Finance signs the supplier bills and the trial balance; the payables post.
  expect((await call('POST', `/v1/purchase/opening-balances/sign-off/${LOAD}`, ACCOUNTANT, { expectedTotalMinor: 90_000, expectedCount: 2 })).status).toBe(201);
  expect((await call('PUT', '/v1/finance/posting-map', ACCOUNTANT, DEFAULT_RETAIL_POSTING_MAP)).status).toBe(200);
  expect((await call('POST', '/v1/finance/payables/post', ACCOUNTANT, {})).status).toBe(201);
  expect((await call('POST', `/v1/finance/account-openings/${LOAD}`, OPERATOR, { openingDate: COUNT_DATE, lines: TB })).status).toBe(201);
  const dr = TB.reduce((s, l) => s + l.debitMinor, 0);
  expect((await call('POST', `/v1/finance/account-openings/${LOAD}/sign-off`, ACCOUNTANT, { oldSystemDebitMinor: dr, oldSystemCreditMinor: dr, accountCount: TB.length })).status).toBe(201);
  return call;
}

const hour = 3_600_000;
afterEach(() => { vi.useRealTimers(); });
/** Move the clock (Date only — the database pool's timers stay real) to `ms`. */
const clockAt = (ms: number): void => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(ms); };
const SHOP_PEOPLE = { ownerId: OPERATOR, signerId: APPROVER, reconcilerId: MANAGER, deltaLocationId: 'S1-DELTA', storeIds: [STORE] };
const GO_STREAM = streamName(STREAM.migration, 'cutover-go');
/** The gate brought to GO through the real routes; returns the recorded GO time. */
async function goAt(h: ApiHarness, t: string, cutoverId = 'C-1'): Promise<number> {
  await prepareCutoverEvidence(h, { tenantId: t, ...SHOP_PEOPLE });
  const g = await askTheGate(h, t, OPERATOR, cutoverId, OPERATOR);
  expect(g.decision.go, JSON.stringify(g.decision.failed)).toBe(true);
  return Date.parse(g.recordedGo!.goAt);
}

describe.each(backings)('OB-44 an opening load is reversed only in the cutover window — on $name', ({ backing }) => {
  it('outside the window and by one person it is refused; inside it, a second approver reverses every opening by its own record, kept, read back to zero', async () => {
    const t = randomUUID();
    const b = backing();
    const h = apiHarness(b);
    const call = await loadedShop(h, t);
    const ask = (userId: string, cutoverId: string, key?: string) => call('POST', `/v1/migration/opening-reversals/${LOAD}`, userId, { cutoverId, reason: 'wrong extract loaded on cutover night' }, key);

    // 0. No GO yet: refused by name, nothing recorded. A typed window is no longer taken (410), and records nothing.
    expect(codeOf(await ask(OPERATOR, 'C-1'))).toBe('no_cutover_go');
    const typedWindow = await call('POST', '/v1/migration/cutover/windows/C-1', OPERATOR, { opensAt: new Date(Date.now() - hour).toISOString(), closesAt: new Date(Date.now() + hour).toISOString() });
    expect(typedWindow.status).toBe(410);
    expect(codeOf(typedWindow)).toBe('cutover_window_is_set_by_the_go');
    expect(codeOf(await ask(OPERATOR, 'C-1'))).toBe('no_cutover_go');
    expect((await call('GET', '/v1/migration/cutover/windows/C-1', OPERATOR)).body).toMatchObject({ go: false, window: null, openNow: false });
    // The owner says GO while the gate's checks still fail: NO GO — nothing is recorded, nothing opens.
    const noGo = await askTheGate(h, t, OPERATOR, 'C-1', OPERATOR);
    expect(noGo.decision.go).toBe(false);
    expect(noGo.recordedGo).toBeUndefined();
    expect(codeOf(await ask(OPERATOR, 'C-1'))).toBe('no_cutover_go');
    // Every check passes, but a person who is not the owner says GO: no GO, nothing opens.
    await prepareCutoverEvidence(h, { tenantId: t, ...SHOP_PEOPLE });
    const notOwner = await askTheGate(h, t, APPROVER, 'C-1', OPERATOR);
    expect(notOwner.decision.failed).toEqual(['owner_go']);
    expect(notOwner.recordedGo).toBeUndefined();
    expect(codeOf(await ask(OPERATOR, 'C-1'))).toBe('no_cutover_go');
    expect(await b.store.readStream(t, GO_STREAM)).toHaveLength(0);
    expect((await call('GET', `/v1/migration/opening-reversals/${LOAD}`, OPERATOR)).status).toBe(404);

    // The owner, signed in, gives GO: recorded, audited, and it opens the window — exactly 48 hours.
    const before = Date.now();
    const go = await askTheGate(h, t, OPERATOR, 'C-1', OPERATOR);
    expect(go.decision.go).toBe(true);
    expect(go.recordedGo).toMatchObject({ cutoverId: 'C-1', goBy: OPERATOR });
    const goMs = Date.parse(go.recordedGo!.goAt);
    expect(goMs).toBeGreaterThanOrEqual(before);
    expect(go.reversalWindow).toEqual({ cutoverId: 'C-1', goBy: OPERATOR, opensAt: new Date(goMs).toISOString(), closesAt: new Date(goMs + 48 * hour).toISOString() });
    // A later GO on the same cutover never moves the window: the first stands.
    await new Promise((r) => { setTimeout(r, 5); });
    expect((await askTheGate(h, t, OPERATOR, 'C-1', OPERATOR)).recordedGo?.goAt).toBe(go.recordedGo!.goAt);
    expect(await b.store.readStream(t, GO_STREAM)).toHaveLength(1);
    expect((await call('GET', '/v1/migration/cutover/windows/C-1', OPERATOR)).body).toMatchObject({ go: true, openNow: true, window: go.reversalWindow });
    const trail = await call('GET', '/v1/audit/trail', OPERATOR);
    expect(trail.status).toBe(200);
    expect(JSON.stringify(trail.body).match(/migration\.cutover\.go/g)).toHaveLength(1);
    // A different cutover has no window of its own: the shop's one cutover is C-1 (GT-05).
    expect(codeOf(await ask(OPERATOR, 'C-other'))).toBe('not_the_cutover');

    // Round 7 (hard rule #10): a card issued AFTER the load — not the load's — and a request that names items itself.
    expect((await call('POST', '/v1/stored-value/instruments', OPERATOR, { instrumentId: 'GV-AFTER', kind: 'gift_card', ownerRef: 'C-2', faceValueMinor: 7_000, channel: 'store' })).status).toBe(201);
    const named = await call('POST', `/v1/migration/opening-reversals/${LOAD}`, OPERATOR, { cutoverId: 'C-1', reason: 'wrong extract loaded on cutover night', ...NAMED_ITEMS });
    expect(named.status).toBe(400);
    expect(codeOf(named)).toBe('opening_items_come_from_the_load');
    const sneaky = await call('POST', `/v1/migration/opening-reversals/${LOAD}`, OPERATOR, { cutoverId: 'C-1', reason: 'wrong extract loaded on cutover night', storedValue: [{ instrumentId: 'GV-AFTER', balanceMinor: 7_000 }] });
    expect(codeOf(sneaky)).toBe('opening_items_come_from_the_load');

    // 2. Inside the window the owner asks; a manager may not ask; the asker may not approve; a second owner does.
    expect((await ask(MANAGER, 'C-1')).status).toBe(403);
    const asked = await ask(OPERATOR, 'C-1', 'ask-1');
    expect(asked.status).toBe(201);
    // The set is head office's: every card, invoice and points opening the load registered — and nothing else.
    expect((asked.body as { request: Record<string, unknown> }).request).toMatchObject({
      storedValue: [{ instrumentId: 'GV-1', balanceMinor: 50_000 }, { instrumentId: 'SC-1', balanceMinor: 12_500 }],
      receivables: [{ customerId: 'C-1', invoiceId: 'INV-1', outstandingMinor: 180_000 }],
      pointsCustomers: ['C-1'],
    });
    expect((asked.body as { position: Line[] }).position.every((l) => l.reversedMinor === 0 && l.netMinor === l.openedMinor)).toBe(true);
    const self = await call('POST', `/v1/migration/opening-reversals/${LOAD}/approval`, OPERATOR, {});
    expect(self.status).toBe(403);
    expect(codeOf(self)).toBe('self_approval');
    const approved = await call('POST', `/v1/migration/opening-reversals/${LOAD}/approval`, APPROVER, {}, 'approve-1');
    expect(approved.status).toBe(201);

    // 3–4. Read back: every domain nets to zero, and each line opened what the extract says.
    const rb = (await call('GET', `/v1/migration/opening-reversals/${LOAD}`, OPERATOR)).body as { position: Line[]; reversedToZero: boolean; approval: { approvedBy: string } };
    expect(rb.reversedToZero).toBe(true);
    expect(rb.approval.approvedBy).toBe(APPROVER);
    const by = (domain: string) => rb.position.filter((l) => l.domain === domain);
    expect(by('stock_quantity').map((l) => [l.key, l.openedMinor, l.netMinor])).toEqual([['P-1@S1', 12, 0], ['P-1@S1-BACK', 30, 0], ['P-2@S1', 7, 0], ['P-3@S1-BACK', 40, 0]]);
    expect(by('stock_value')).toEqual([expect.objectContaining({ openedMinor: STOCK_VALUE, reversedMinor: STOCK_VALUE, netMinor: 0 })]);
    expect(by('stored_value').map((l) => [l.key, l.openedMinor, l.netMinor])).toEqual([['GV-1', 50_000, 0], ['SC-1', 12_500, 0]]);
    expect(by('receivables').map((l) => [l.key, l.openedMinor, l.netMinor])).toEqual([['C-1/INV-1', 180_000, 0]]);
    expect(by('points').map((l) => [l.key, l.openedMinor, l.netMinor])).toEqual([['C-1', 150, 0]]);
    expect(by('supplier_openings').map((l) => [l.key, l.openedMinor, l.netMinor])).toEqual([['SUP-1/OB-1', 60_000, 0], ['SUP-2/OB-2', 30_000, 0]]);
    expect(by('ledger').map((l) => [l.key, l.openedMinor, l.netMinor])).toEqual(TB.map((l) => [l.accountCode, l.debitMinor - l.creditMinor, 0]).sort((x, y) => (String(x[0]) < String(y[0]) ? -1 : 1)));

    // The domains' own reads agree.
    // (The cutover's own delta — one P-DELTA in at S1-DELTA, applied for the gate — is not the load's and is left out.)
    const avail = ((await call('GET', '/v1/inventory/availability', OPERATOR)).body as { rows: { productId: string; onHandMinor: number }[] }).rows.filter((r) => r.productId !== 'P-DELTA');
    expect(avail.length).toBeGreaterThan(0);
    expect(avail.every((r) => r.onHandMinor === 0)).toBe(true);
    const valuation = (await call('GET', '/v1/inventory/valuation', OPERATOR)).body as { totalValueMinor: number; rows: { cogs: { minor: number } }[] };
    expect(valuation.totalValueMinor).toBe(100); // the delta's one unit at 100 paise; every unit the load opened is back out
    expect(valuation.rows.every((r) => r.cogs.minor === 0)).toBe(true); // undone, never "sold"
    for (const id of ['GV-1', 'SC-1']) expect((await call('GET', `/v1/stored-value/instruments/${id}`, OPERATOR)).body).toMatchObject({ balanceMinor: 0 });
    // The card that was not the load's is untouched, and is not on the read-back.
    expect((await call('GET', '/v1/stored-value/instruments/GV-AFTER', OPERATOR)).body).toMatchObject({ balanceMinor: 7_000 });
    expect(rb.position.some((l) => l.key === 'GV-AFTER')).toBe(false);
    expect((await call('GET', '/v1/b2b/collections/C-1/ageing', OPERATOR, undefined, undefined, { asOf: COUNT_DATE })).body).toMatchObject({ totalOutstandingMinor: 0 });
    expect((await call('GET', '/v1/customers/C-1/points', OPERATOR)).body).toMatchObject({ pointsBalance: 0 });
    const sup = (await call('GET', '/v1/purchase/suppliers/SUP-1/account', OPERATOR)).body as { totals: { openingMinor: number; owedMinor: number } };
    expect(sup.totals).toMatchObject({ openingMinor: 0, owedMinor: 0 });
    // The payables posting run takes the openings' postings back out by their own journal; the ledger and the register agree.
    expect((await call('POST', '/v1/finance/payables/post', ACCOUNTANT, {})).status).toBe(201);
    const pay = (await call('GET', '/v1/finance/payables', ACCOUNTANT)).body as { reconciliation: { agrees: boolean; registerOwedMinor: number; ledgerOwedMinor: number } };
    expect(pay.reconciliation).toMatchObject({ agrees: true, registerOwedMinor: 0, ledgerOwedMinor: 0 });
    const books = (await call('GET', `/v1/finance/account-openings/${LOAD}`, ACCOUNTANT)).body as { reversed: boolean; agrees: boolean; ledger: { debitMinor: number; creditMinor: number }[] };
    expect(books.reversed).toBe(true);
    expect(books.ledger.every((l) => l.debitMinor === 0 && l.creditMinor === 0)).toBe(true);
    expect(books.agrees).toBe(true); // every account at zero, and the opening clearing account at nothing

    // Kept, never erased: the opening records are all still there beside their reversals.
    const moved = await b.store.readStream(t, 'inventory', { type: 'InventoryMoved' });
    const kinds = moved.map((e) => e.event.payload as { kind: string; productId: string }).filter((m) => m.productId !== 'P-DELTA').map((m) => m.kind); // not the gate's delta
    expect(kinds.filter((k) => k === 'received')).toHaveLength(4);
    expect(kinds.filter((k) => k === 'opening_reversed')).toHaveLength(4);
    expect((((await call('GET', '/v1/purchase/opening-balances', OPERATOR, undefined, undefined, { loadId: LOAD })).body) as { openings: { reversed?: boolean }[] }).openings.every((o) => o.reversed === true)).toBe(true);

    // Approving again (an interrupted run re-sent) lands nothing twice; a restart reads the same.
    const again = await call('POST', `/v1/migration/opening-reversals/${LOAD}/approval`, APPROVER, {}, 'approve-2');
    expect(again.body).toMatchObject({ alreadyApproved: true });
    expect((await b.store.readStream(t, 'inventory', { type: 'InventoryMoved' })).length).toBe(moved.length);
    const restarted = apiHarness(b);
    const rb2 = (await restarted.request({ method: 'GET', path: `/v1/migration/opening-reversals/${LOAD}`, userId: OPERATOR, tenantId: t })).body as { reversedToZero: boolean };
    expect(rb2.reversedToZero).toBe(true);
    // …and the window the GO opened, from the record alone.
    expect((await restarted.request({ method: 'GET', path: '/v1/migration/cutover/windows/C-1', userId: OPERATOR, tenantId: t })).body).toMatchObject({ go: true, window: go.reversalWindow });
    // The plain movements route never takes the reversal kind.
    const typed = await call('POST', '/v1/inventory/movements', OPERATOR, { movementId: 'x-1', productId: 'P-1', locationId: STORE, kind: 'opening_reversed', quantityMinor: 1, uom: 'each', occurredAt: new Date().toISOString(), enteredBy: OPERATOR });
    expect(codeOf(typed)).toBe('opening_reversal_uses_its_own_route');
  }, 180_000);

  it('a gift card spent since the load is refused by name — never half-undone — and nothing is recorded', async () => {
    const t = randomUUID();
    const h = apiHarness(backing());
    const call = await loadedShop(h, t);
    await goAt(h, t);
    expect((await call('POST', '/v1/stored-value/instruments/GV-1/redeem', OPERATOR, { movementId: 'spend-1', amountMinor: 5_000, channel: 'store' })).status).toBeLessThan(300);
    const refused = await call('POST', `/v1/migration/opening-reversals/${LOAD}`, OPERATOR, { cutoverId: 'C-1', reason: 'wrong extract' });
    expect(codeOf(refused)).toBe('opening_cannot_be_reversed_as_loaded');
    expect((refused.body as { error: { whatHappened: string } }).error.whatHappened).toMatch(/GV-1 has moved since it opened/);
    expect((await call('GET', `/v1/migration/opening-reversals/${LOAD}`, OPERATOR)).status).toBe(404);
  }, 180_000);

  it('OB-52: after the GO\'s 48 hours a request is refused by name, and nothing is recorded — restart included', async () => {
    const t = randomUUID();
    const b = backing();
    const h = apiHarness(b);
    const call = await loadedShop(h, t);
    const goMs = await goAt(h, t);
    // One minute before the close: still open (read only — nothing asked).
    clockAt(goMs + 48 * hour - 60_000);
    expect((await call('GET', '/v1/migration/cutover/windows/C-1', OPERATOR)).body).toMatchObject({ openNow: true });
    // One minute after the close: refused, nothing recorded.
    clockAt(goMs + 48 * hour + 60_000);
    const late = await call('POST', `/v1/migration/opening-reversals/${LOAD}`, OPERATOR, { cutoverId: 'C-1', reason: 'found the wrong extract too late' });
    expect(late.status).toBe(422);
    expect(codeOf(late)).toBe('outside_cutover_window');
    expect((late.body as { error: { whatHappened: string } }).error.whatHappened).toContain(new Date(goMs + 48 * hour).toISOString());
    expect((await call('GET', `/v1/migration/opening-reversals/${LOAD}`, OPERATOR)).status).toBe(404);
    // A new GO on the same cutover does not reopen it: the first GO stands.
    expect((await askTheGate(h, t, OPERATOR, 'C-1', OPERATOR)).recordedGo?.goAt).toBe(new Date(goMs).toISOString());
    const restarted = apiHarness(b);
    const again = await restarted.request({ method: 'POST', path: `/v1/migration/opening-reversals/${LOAD}`, userId: OPERATOR, tenantId: t, idempotencyKey: 'late-2', body: { cutoverId: 'C-1', reason: 'found the wrong extract too late' } });
    expect(codeOf(again)).toBe('outside_cutover_window');
    expect((await restarted.request({ method: 'GET', path: '/v1/migration/cutover/windows/C-1', userId: OPERATOR, tenantId: t })).body).toMatchObject({ go: true, openNow: false });
  }, 240_000);

  it('GT-05 / OB-52: the window is single per shop — a second GO under a NEW cutover id opens nothing, while the first window is open and after it closed — restart included', async () => {
    const t = randomUUID();
    const b = backing();
    const h = apiHarness(b);
    const call = await loadedShop(h, t);
    const goMs = await goAt(h, t, 'C-1');
    type Second = { recordedGo?: unknown; reversalWindow?: unknown; goNotRecorded?: { code: string }; theCutover?: { cutoverId: string; opensAt: string } };
    const askUnder = (cutoverId: string) => call('POST', `/v1/migration/opening-reversals/${LOAD}`, OPERATOR, { cutoverId, reason: 'reopen the window under a new name' });

    // While C-1's window is OPEN: a GO under C-2 passes every check, yet is not recorded and opens nothing.
    clockAt(goMs + 1 * hour);
    const second = (await askTheGate(h, t, OPERATOR, 'C-2', OPERATOR)) as unknown as Second & { decision: { go: boolean } };
    expect(second.decision.go).toBe(true);
    expect(second.recordedGo).toBeUndefined();
    expect(second.reversalWindow).toBeUndefined();
    expect(second.goNotRecorded?.code).toBe('cutover_go_already_given');
    expect(second.theCutover).toMatchObject({ cutoverId: 'C-1', opensAt: new Date(goMs).toISOString() });
    const refusedOpen = await askUnder('C-2');
    expect(refusedOpen.status).toBe(409);
    expect(codeOf(refusedOpen)).toBe('not_the_cutover');
    expect((await call('GET', '/v1/migration/cutover/windows/C-2', OPERATOR)).body).toMatchObject({ go: false, openNow: false, window: null, theCutover: { cutoverId: 'C-1' } });
    expect(await b.store.readStream(t, GO_STREAM)).toHaveLength(1);

    // AFTER C-1's window CLOSED: a GO under C-3 does not reopen reversal; C-1 stays closed.
    clockAt(goMs + 49 * hour);
    const third = (await askTheGate(h, t, OPERATOR, 'C-3', OPERATOR)) as unknown as Second;
    expect(third.recordedGo).toBeUndefined();
    expect(third.goNotRecorded?.code).toBe('cutover_go_already_given');
    expect(codeOf(await askUnder('C-3'))).toBe('not_the_cutover');
    expect(codeOf(await askUnder('C-1'))).toBe('outside_cutover_window');
    expect(await b.store.readStream(t, GO_STREAM)).toHaveLength(1);
    expect((await call('GET', `/v1/migration/opening-reversals/${LOAD}`, OPERATOR)).status).toBe(404);
    // Visible, never silent: one GO audited, and each refused GO is on the trail.
    const trail = JSON.stringify((await call('GET', '/v1/audit/trail', OPERATOR)).body);
    expect(trail.match(/"migration\.cutover\.go"/g)).toHaveLength(1);
    expect(trail.match(/migration\.cutover\.go_not_recorded/g)).toHaveLength(2);
    // Defence in depth on the READ side: even a second GO already ON RECORD (e.g. one kept under the old per-cutover keying)
    // never opens a window of its own — the tenant's FIRST GO alone defines it.
    await b.store.append(t, GO_STREAM, makeEvent({ id: 'legacy-go-c4', type: 'CutoverGoRecorded', occurredAt: new Date().toISOString(), idempotencyKey: `legacy-cutover-go-${t}-C-4`, source: 'api/migration', payload: { cutoverId: 'C-4', goBy: OPERATOR, goAt: new Date().toISOString() } }));
    expect(codeOf(await askUnder('C-4'))).toBe('not_the_cutover');
    expect((await call('GET', '/v1/migration/cutover/windows/C-4', OPERATOR)).body).toMatchObject({ go: false, openNow: false, theCutover: { cutoverId: 'C-1' } });
    // A restart reads the same: one window, C-1's, closed; C-3 has none.
    const restarted = apiHarness(b);
    const again = await restarted.request({ method: 'POST', path: `/v1/migration/opening-reversals/${LOAD}`, userId: OPERATOR, tenantId: t, idempotencyKey: 'c3-after-restart', body: { cutoverId: 'C-3', reason: 'reopen the window under a new name' } });
    expect(codeOf(again)).toBe('not_the_cutover');
    expect((await restarted.request({ method: 'GET', path: '/v1/migration/cutover/windows/C-1', userId: OPERATOR, tenantId: t })).body).toMatchObject({ go: true, openNow: false });
  }, 240_000);

  it('GT-05 round 12: a shop whose GO was kept under the OLD per-cutover key — the gate reports that GO, exactly as the reversal route reads it', async () => {
    const t = randomUUID();
    const b = backing();
    const h = apiHarness(b);
    const call = await loadedShop(h, t);
    // OB-288 P5 · MG-11: the owner's rollback limits were agreed before that night (a GO freezes them).
    await agreeRollbackLimits(h, t, SHOP_PEOPLE.ownerId);
    // A GO from before the per-tenant key, kept under the old per-cutover key (laid on the ledger as it was then).
    const legacyAt = new Date(Date.now() - 1 * hour).toISOString();
    await b.store.append(t, GO_STREAM, makeEvent({ id: 'legacy-go-c-old', type: 'CutoverGoRecorded', occurredAt: legacyAt, idempotencyKey: `cutover-go-${t}-C-OLD`, source: 'api/migration', payload: { cutoverId: 'C-OLD', goBy: OPERATOR, goAt: legacyAt } }));
    type Reply = { decision: { go: boolean }; recordedGo?: { cutoverId: string; goAt: string }; reversalWindow?: { cutoverId: string; opensAt: string; closesAt: string }; goNotRecorded?: { code: string }; theCutover?: { cutoverId: string; opensAt: string; closesAt: string } };
    // A GO under a NEW id: every check passes, but nothing is appended and no misleading window is shown — the reply
    // names the GO that stands (C-OLD) and its window, the one the reversal route accepts.
    await prepareCutoverEvidence(h, { tenantId: t, ...SHOP_PEOPLE });
    const fresh = (await askTheGate(h, t, OPERATOR, 'C-NEW', OPERATOR)) as unknown as Reply;
    expect(fresh.decision.go).toBe(true);
    expect(fresh.recordedGo).toBeUndefined();
    expect(fresh.reversalWindow).toBeUndefined();
    expect(fresh.goNotRecorded?.code).toBe('cutover_go_already_given');
    expect(fresh.theCutover).toMatchObject({ cutoverId: 'C-OLD', opensAt: legacyAt });
    expect(await b.store.readStream(t, GO_STREAM)).toHaveLength(1);
    expect(codeOf(await call('POST', `/v1/migration/opening-reversals/${LOAD}`, OPERATOR, { cutoverId: 'C-NEW', reason: 'the window the gate showed' }))).toBe('not_the_cutover');
    // The gate asked again under the legacy GO's own id: the reply is THAT GO and its window, as the window read says.
    const same = (await askTheGate(h, t, OPERATOR, 'C-OLD', OPERATOR)) as unknown as Reply;
    expect(same.recordedGo).toMatchObject({ cutoverId: 'C-OLD', goAt: legacyAt });
    const read = (await call('GET', '/v1/migration/cutover/windows/C-OLD', OPERATOR)).body as { go: boolean; window: { opensAt: string; closesAt: string } };
    expect(read.go).toBe(true);
    expect(same.reversalWindow).toMatchObject({ opensAt: read.window.opensAt, closesAt: read.window.closesAt });
    expect(await b.store.readStream(t, GO_STREAM)).toHaveLength(1);
  }, 240_000);

  it('OB-52: a request made inside the window whose approval arrives after the close is refused, and nothing is reversed', async () => {
    const t = randomUUID();
    const b = backing();
    const h = apiHarness(b);
    const call = await loadedShop(h, t);
    const goMs = await goAt(h, t);
    clockAt(goMs + 47 * hour);
    const asked = await call('POST', `/v1/migration/opening-reversals/${LOAD}`, OPERATOR, { cutoverId: 'C-1', reason: 'wrong extract loaded on cutover night' });
    expect(asked.status).toBe(201);
    clockAt(goMs + 48 * hour + 1_000);
    // The asker still cannot approve (self-approval is refused first, whatever the time).
    expect(codeOf(await call('POST', `/v1/migration/opening-reversals/${LOAD}/approval`, OPERATOR, {}))).toBe('self_approval');
    const late = await call('POST', `/v1/migration/opening-reversals/${LOAD}/approval`, APPROVER, {});
    expect(late.status).toBe(422);
    expect(codeOf(late)).toBe('outside_cutover_window');
    const rb = (await call('GET', `/v1/migration/opening-reversals/${LOAD}`, OPERATOR)).body as { approval: unknown; reversedToZero: boolean; position: { reversedMinor: number }[] };
    expect(rb.approval).toBeNull();
    expect(rb.reversedToZero).toBe(false);
    expect(rb.position.every((l) => l.reversedMinor === 0)).toBe(true);
    const moved = await b.store.readStream(t, 'inventory', { type: 'InventoryMoved' });
    expect(moved.filter((e) => (e.event.payload as { kind: string }).kind === 'opening_reversed')).toHaveLength(0);
    expect(await b.store.readStream(t, streamName(STREAM.migration, 'opening-reversals'), { type: 'OpeningReversalApproved' })).toHaveLength(0);
  }, 240_000);
});
