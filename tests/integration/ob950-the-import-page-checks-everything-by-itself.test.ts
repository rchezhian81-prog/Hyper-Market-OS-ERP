import { describe, it, expect } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { ApiHarness } from '../support/api-harness';
import { TEST_IDP } from '../support/api-harness';
import { r3OpsBackings, tenantClient } from '../support/r3-ops-backings';
import { aStoreWithRules } from '../support/store-rules';
import { buildPersonToken } from '../../scripts/lib/operator-env';
import { createImportApp } from '../../scripts/lib/import-app';
import type { SetupClient } from '../../packages/migration/src/owner-steps-command';
import type { CheckPanel } from '../../packages/migration/src/import-checks';
import { xlsx } from '../support/xlsx';

/**
 * OB-950 (owner, 3 Dec 2026, in writing: "Make the Bpal Import page automatic (option A)") · D-176 · MG-05 · MG-06. The
 * store PC's Import page against the real API (in-memory store AND real PostgreSQL):
 *   • files the page cannot tell are named in a red check panel and NOTHING is read or kept;
 *   • a Stock Report whose lines miss its total row by ₹0.01 reads, but its panel is red and Prepare is REFUSED (no load);
 *   • the right files → "All checks passed" → prepared, the panel kept with the load once (checks.json, its digest on the load);
 *   • the preparer cannot accept; a cashier cannot; while a check turns red the second person's Accept is refused (409, the
 *     panel says why); green again → ONE Accept, no sentence to type — head office records the panel line by line in the
 *     second person's name (MG-06); the preparer loads it, once — loading again changes nothing (MG-05).
 * Made-up data.
 */

const backings = r3OpsBackings();
const OWNER = 'owner-01';
const MANAGER = 'store-manager-01';
const CASHIER = 'cashier-01';
const STORE = 'SRE-T1';
const PINS: Record<string, string> = { [OWNER]: '111111', [MANAGER]: '222222', [CASHIER]: '444444' };
const SHOP = [['TEST SHOP'], ['1 Test Road']];
const EAN = [['Item Id', 'Item Name', 'EanCode'], ['31', 'TEST RICE 5KG', '8901234567890'], ['33', 'TEST DAL 1KG', '8901234567906']];
const HSN = [['Item Id', 'Item Name', 'Hsn Code', 'Item Quantity', 'Gst %'], ['31', 'TEST RICE 5KG', '10063020', '50', '5'], ['33', 'TEST DAL 1KG', '07133100', '20', '5']];
// The dal has no purchase in the year: it waits for its price (a gap) — the rice is ready.
const BUYS = [['Purc Date', 'Purc No', 'Item Id', 'Item Name', 'Qty', 'Cost', 'NetCost', 'Selling', 'MRP'], ['01/11/2026', '1', '31', 'TEST RICE 5KG', '10', '87.90', '87.90', '340', '360']];
const stock = (total: string): string[][] => [['From Date : 01/12/2026', '', 'To Date : 02/12/2026'],
  ['Item Id', 'Item Name', 'MRP', 'Selling', 'Qty', 'Amount', 'Mrp Value', 'Selling Value'],
  ['31', 'TEST RICE 5KG', '360', '340', '23', '2,021.71', '8280', '7820'],
  ['31', 'TEST RICE 5KG', '350', '330', '30', '2,637.00', '10500', '9900'],
  ['99', 'TEST NOT IN THE ITEM REPORTS', '10', '9', '5', '40.00', '50', '45'],
  ['Total : 3', '', '', '', '58', total, '', '']];

function personClient(get: () => ApiHarness): SetupClient {
  return {
    request: async (r) => get().raw({
      method: r.method, path: r.path, ...(r.body === undefined ? {} : { body: r.body }), ...(r.idempotencyKey === undefined ? {} : { idempotencyKey: r.idempotencyKey }),
      token: buildPersonToken({ sub: r.userId, tenantId: r.tenantId, ttlSeconds: 300, authTimeSec: Math.floor(Date.parse(r.signedInAt) / 1000) }, TEST_IDP.policy(), Date.now()),
    }),
  };
}

describe.each(backings)('OB-950: the Import page checks everything by itself — on $name', ({ harness }) => {
  it('red files read nothing · a total off by ₹0.01 cannot be prepared · green → prepared with its checks kept → one Accept by a second person → loaded once', async () => {
    const h: ApiHarness = harness();
    const T = randomUUID();
    await h.seedOwner(T, OWNER);
    await aStoreWithRules(h, T, OWNER, STORE, 0);
    await h.provisionRole(T, MANAGER, 'store_manager');
    await h.provisionRole(T, CASHIER, 'cashier');
    const { req, ok } = tenantClient(() => h, T);
    await ok(req('POST', '/v1/migration/exceptions', { exceptions: [] }, OWNER), 'cleaning register');

    const dataDir = mkdtempSync(join(tmpdir(), 'sre-imports-950-'));
    let tick = 0;
    const app = createImportApp({
      client: personClient(() => h), verifyPin: (u, p) => (PINS[u] === undefined ? 'no_pin_issued' : PINS[u] === p ? 'ok' : 'wrong'),
      tenantId: T, storeId: STORE, targetKind: 'rehearsal', demoTenantIds: ['pilot-demo'], dataDir, pageHtml: '<!doctype html><title>t</title>',
      now: () => new Date(Date.parse('2026-12-02T14:00:00.000Z') + 1000 * tick++),
    });
    const server: Server = createServer((rq, rs) => { void app(rq, rs); });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const signIn = async (who: string): Promise<string> => {
        const r = await fetch(`${base}/session`, { method: 'POST', headers: { 'x-sre-import': '1', 'content-type': 'application/json' }, body: JSON.stringify({ staffId: who, pin: PINS[who] }) });
        if (r.status !== 200) throw new Error(`${who}: ${JSON.stringify(await r.json())}`);
        return r.headers.get('set-cookie')!.split(';')[0]!;
      };
      const call = async (cookie: string, method: string, path: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
        const r = await fetch(`${base}${path}`, { method, headers: { cookie, 'x-sre-import': '1', ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        return { status: r.status, body: await r.json() as Record<string, unknown> };
      };
      const owner = await signIn(OWNER);
      const manager = await signIn(MANAGER);
      const cashier = await signIn(CASHIER);
      const f = (name: string, rows: string[][]) => ({ name, base64: xlsx([...SHOP, ...rows]).toString('base64') });
      const ITEM_FILES = [f('EANCODE.xlsx', EAN), f('HSN.xlsx', HSN), f('Purchases.xlsx', BUYS)];
      const imports = () => (existsSync(dataDir) ? readdirSync(dataDir) : []);

      // ── a file the page cannot tell, and no HSN report: the red lines name both; nothing is read or kept ─────────────
      const stranger = await call(owner, 'POST', '/api/imports', { files: [f('EANCODE.xlsx', EAN), f('Purchases.xlsx', BUYS), f('Distributor Invoice.xlsx', [['Grn No', 'Item Id', 'Purchase Qty'], ['1', '31', '5']])], backupRestoredOn: '2026-12-01' });
      expect(stranger.status).toBe(422);
      const red = stranger.body['checks'] as CheckPanel;
      expect(red.allPassed).toBe(false);
      expect(red.headline).toEqual({ en: '2 things to fix', ta: 'சரிசெய்ய வேண்டியவை: 2' });
      expect(red.checks.filter((c) => c.tone === 'fail').map((c) => c.en)).toEqual([
        'Distributor Invoice.xlsx is not a report this page reads (its columns are: Grn No, Item Id, Purchase Qty). Choose the barcode (EANCODE), HSN and Product wise Detail reports. Nothing was read.',
        'The HSN report (Item Id, Hsn Code, Gst %) is not among the files chosen. Nothing was read.',
      ]);
      expect(String(stranger.body['error'])).toBe(red.checks[0]!.en);
      expect(imports()).toEqual([]);

      // ── the Stock Report's lines miss its total row by ₹0.01: read, but red — Prepare refused, nothing staged ────────
      const off = await call(owner, 'POST', '/api/imports', { files: [...ITEM_FILES, f('Stock Report.xlsx', stock('4,698.72'))], backupRestoredOn: '2026-12-01' });
      expect(off.status, JSON.stringify(off.body)).toBe(201);
      const offId = off.body['importId'] as string;
      const offView = (await call(owner, 'GET', `/api/imports/${offId}`)).body as { checks: CheckPanel };
      expect(offView.checks.allPassed).toBe(false);
      expect(offView.checks.checks[0]).toMatchObject({ id: 'stock-total', tone: 'fail' });
      expect(offView.checks.checks[0]!.en).toContain('its lines come to ₹4,698.71, but its total row says ₹4,698.72 — a difference of ₹0.01');
      const refused = await call(owner, 'POST', `/api/imports/${offId}/prepare`, { pin: PINS[OWNER] });
      expect(refused.status).toBe(422);
      expect(String(refused.body['error'])).toMatch(/^Not prepared: 1 thing to fix — The Stock Report does not add up/);
      expect((refused.body['checks'] as CheckPanel).fails).toBe(1);
      expect(readdirSync(join(dataDir, offId)).filter((d) => d.includes('-load-'))).toEqual([]);

      // ── the right files: All checks passed (amber lines do not block) ─────────────────────────────────────────────
      const read = await call(owner, 'POST', '/api/imports', { files: [f('Stock Report.xlsx', stock('4,698.71')), ...ITEM_FILES] });
      expect(read.status, JSON.stringify(read.body)).toBe(201); // the backup day remembered (MG-02)
      const id = read.body['importId'] as string;
      const view = async (cookie = owner) => (await call(cookie, 'GET', `/api/imports/${id}`)).body as { checks: CheckPanel; loads: { loadId: string; checks?: { digest: string; headline: string; lines: number }; acceptedBy?: string }[] };
      const green = (await view()).checks;
      expect(green.allPassed).toBe(true);
      expect(green.headline.en).toBe('All checks passed');
      expect(Object.fromEntries(green.checks.map((c) => [c.id, c.tone]))).toEqual({ files: 'pass', reports: 'pass', 'stock-report': 'pass', backup: 'pass', items: 'warn', departments: 'warn', 'stock-total': 'pass', 'set-aside': 'warn', 'as-at': 'info' });
      expect(green.checks.find((c) => c.id === 'stock-total')!.en).toBe('The Stock Report adds up: its lines come to ₹4,698.71 and Qty 58 — exactly its total row.');
      expect(green.checks.find((c) => c.id === 'set-aside')!.en).toContain('1 Stock Report line(s) set aside: 1 not in the item reports.');
      expect(green.checks.find((c) => c.id === 'reports')!.en).toBe('Reports A, B and C are here: the barcodes, the HSN and GST rates, and the prices (1 purchase line(s), 1 November 2026 to 1 November 2026).');

      // ── prepared: the panel kept once with the load, its digest on the load ─────────────────────────────────────
      const prepared = await call(owner, 'POST', `/api/imports/${id}/prepare`, { pin: PINS[OWNER] });
      expect(prepared.status, JSON.stringify(prepared.body)).toBe(201);
      const loadId = prepared.body['loadId'] as string;
      const kept = readFileSync(join(dataDir, id, loadId, 'checks.json'), 'utf8');
      expect(JSON.parse(kept)).toMatchObject({ loadId, preparedBy: OWNER, panel: { allPassed: true, headline: { en: 'All checks passed' } } });
      const onLoad = (await view(manager)).loads.find((l) => l.loadId === loadId)!;
      expect(onLoad.checks).toMatchObject({ headline: 'All checks passed', lines: 9, digest: createHash('sha256').update(kept).digest('hex') });

      // ── the preparer cannot accept; a cashier cannot ──────────────────────────────────────────────────────────────
      const own = await call(owner, 'POST', `/api/imports/${id}/loads/${loadId}/accept`, { pin: PINS[OWNER] });
      expect(own.status).toBe(403);
      expect(String(own.body['error'])).toContain('cannot accept it');
      expect((await call(cashier, 'POST', `/api/imports/${id}/loads/${loadId}/accept`, { pin: PINS[CASHIER] })).status).not.toBe(200);

      // ── a check turns red before the Accept (the rice is left out: nothing is ready) → refused, the panel says why ───
      const fix = (cookie: string, itemId: string, kind: string, value: unknown, reason: string) => call(cookie, 'POST', `/api/imports/${id}/fix`, { itemId, kind, value, reason });
      expect((await fix(manager, '31', 'exclude', { excluded: true }, 'checking the rice with the supplier first')).status).toBe(201);
      const whileRed = await call(manager, 'POST', `/api/imports/${id}/loads/${loadId}/accept`, { pin: PINS[MANAGER] });
      expect(whileRed.status).toBe(409);
      expect(String(whileRed.body['error'])).toBe('Not accepted: the checks no longer pass (1 thing to fix) — No item is ready yet: every item still has a gap to fix. Fix them below, best sellers first.');
      expect((whileRed.body['checks'] as CheckPanel).fails).toBe(1);
      expect((await fix(manager, '31', 'exclude', { excluded: false }, 'the supplier confirmed the rice')).status).toBe(201);

      // ── green again: ONE Accept, no sentence to type; head office records the panel in the second person's name ──────
      const accepted = await call(manager, 'POST', `/api/imports/${id}/loads/${loadId}/accept`, { pin: PINS[MANAGER] });
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
      expect(accepted.body).toMatchObject({ accepted: true, acceptedBy: MANAGER, preparedBy: OWNER });
      const record = (await req('GET', `/v1/migration/loads/${loadId}`, undefined, OWNER)).body as { acceptance: { acceptedBy: string; statement: string } };
      expect(record.acceptance.acceptedBy).toBe(MANAGER);
      expect(record.acceptance.statement).toMatch(new RegExp(`^Accepted load ${loadId} \\(1 item\\(s\\)\\) on the Import page after reading its check panel: All checks passed\\. `));
      expect(record.acceptance.statement).toContain('✓ The Stock Report adds up: its lines come to ₹4,698.71 and Qty 58 — exactly its total row.');
      expect(record.acceptance.statement).toContain('! 1 Stock Report line(s) set aside: 1 not in the item reports.');
      expect((await view(owner)).loads.find((l) => l.loadId === loadId)!.acceptedBy).toBe(MANAGER);
      // A second Accept changes nothing at head office (the first stands).
      const twice = await call(manager, 'POST', `/api/imports/${id}/loads/${loadId}/accept`, { pin: PINS[MANAGER], statement: 'pressed again by mistake on the same load' });
      expect(twice.status).toBe(409);
      expect(String(twice.body['error'])).toBe(`Load ${loadId} is already accepted by ${MANAGER} — nothing more to accept. ${OWNER} loads it.`);
      expect(((await req('GET', `/v1/migration/loads/${loadId}`, undefined, OWNER)).body as { acceptance: { statement: string } }).acceptance.statement).toBe(record.acceptance.statement);

      // ── the preparer loads it, once ───────────────────────────────────────────────────────────────────────────────
      const onHand = async () => ((await req('GET', '/v1/inventory/availability', undefined, OWNER)).body as { rows: { productId: string; locationId: string; onHandMinor: number }[] }).rows
        .filter((r) => r.locationId === STORE).map((r) => [r.productId, r.onHandMinor]);
      expect(await onHand()).toEqual([]);
      expect((await call(manager, 'POST', `/api/imports/${id}/loads/${loadId}/apply`, { pin: PINS[MANAGER] })).status).toBe(403);
      const applied = await call(owner, 'POST', `/api/imports/${id}/loads/${loadId}/apply`, { pin: PINS[OWNER] });
      expect(applied.status, JSON.stringify(applied.body)).toBe(200);
      expect(await onHand()).toEqual([['31', 53]]);
      expect((await call(owner, 'POST', `/api/imports/${id}/loads/${loadId}/apply`, { pin: PINS[OWNER] })).status).toBe(200);
      expect(await onHand()).toEqual([['31', 53]]);
      // The panel kept at prepare is never rewritten.
      expect(readFileSync(join(dataDir, id, loadId, 'checks.json'), 'utf8')).toBe(kept);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  }, 120_000);
});
