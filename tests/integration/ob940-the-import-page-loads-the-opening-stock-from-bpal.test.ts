import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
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
import { xlsx } from '../support/xlsx';

/**
 * OB-940 (owner, 2 Dec 2026, in writing: "opening stock A") · D-165 ("the Import page loaded no opening stock") · MG-05 ·
 * MG-06. The store PC's Import page, end to end against the real API (in-memory store AND real PostgreSQL): the owner
 * chooses the three item reports AND Bpal's Stock Report (Stock Summary → Product Summary) together; the page reads the
 * stock "as at" the report's To Date; a cashier cannot prepare the load; the owner prepares it, the store manager reads the
 * opening stock figures and accepts, the owner loads — ONE opening goods receipt holds every line, stock on hand per item
 * equals the report, the value is the report's to the paisa (23 at ₹2,021.71 is not whole paise each), the rice held at two
 * MRPs is two lines; loading again changes nothing. Lines the load cannot take are set aside with their reasons. Made up.
 */

const backings = r3OpsBackings();
const OWNER = 'owner-01';
const MANAGER = 'store-manager-01';
const CASHIER = 'cashier-01';
const STORE = 'SRE-T1';
const PINS: Record<string, string> = { [OWNER]: '111111', [MANAGER]: '222222', [CASHIER]: '444444' };
const SHOP = [['TEST SHOP'], ['1 Test Road']];
const EAN = [['Item Id', 'Item Name', 'EanCode'], ['31', 'TEST RICE 5KG', '8901234567890'], ['32', 'TEST BANANA', '123'], ['34', 'TEST CIGARETTES 10', '8901234567913']];
const HSN = [['Item Id', 'Item Name', 'Hsn Code', 'Item Quantity', 'Gst %'],
  ['31', 'TEST RICE 5KG', '10063020', '50', '5'], ['32', 'TEST BANANA', '08039010', '412.5', '0'], ['34', 'TEST CIGARETTES 10', '24022090', '40', '28']];
const BUYS = [['Purc Date', 'Purc No', 'Item Id', 'Item Name', 'Qty', 'Cost', 'NetCost', 'Selling', 'MRP'],
  ['01/11/2026', '1', '31', 'TEST RICE 5KG', '10', '87.90', '87.90', '340', '360'], ['01/11/2026', '1', '32', 'TEST BANANA', '50', '30', '30', '40', '40'],
  ['01/11/2026', '1', '34', 'TEST CIGARETTES 10', '10', '80', '80', '95', '100']];
// Bpal's Stock Report, as the owner's photo shows it: From/To Date above, one line per item and price, the total below.
const STOCK = [['From Date : 01/12/2026', '', 'To Date : 02/12/2026'],
  ['Item Id', 'Item Name', 'MRP', 'Selling', 'Qty', 'Amount', 'Mrp Value', 'Selling Value'],
  ['31', 'TEST RICE 5KG', '360', '340', '23', '2,021.71', '8280', '7820'],
  ['31', 'TEST RICE 5KG', '350', '330', '30', '2,637.00', '10500', '9900'],
  ['32', 'TEST BANANA', '40', '40', '12.345', '370.35', '493.8', '493.8'],
  ['34', 'TEST CIGARETTES 10', '100', '95', '40', '3,200.00', '4000', '3800'],
  ['99', 'TEST NOT IN THE ITEM REPORTS', '10', '9', '5', '40.00', '50', '45'],
  ['35', 'TEST NOTHING LEFT', '10', '9', '0', '0', '0', '0'],
  ['Total', '', '', '', '', '8,269.06', '', '']];

function personClient(get: () => ApiHarness): SetupClient {
  return {
    request: async (r) => get().raw({
      method: r.method, path: r.path, ...(r.body === undefined ? {} : { body: r.body }), ...(r.idempotencyKey === undefined ? {} : { idempotencyKey: r.idempotencyKey }),
      token: buildPersonToken({ sub: r.userId, tenantId: r.tenantId, ttlSeconds: 300, authTimeSec: Math.floor(Date.parse(r.signedInAt) / 1000) }, TEST_IDP.policy(), Date.now()),
    }),
  };
}

describe.each(backings)('OB-940: the Import page loads the opening stock from Bpal\'s Stock Report — on $name', ({ harness }) => {
  it('read with the Stock Report → figures as at its To Date → a cashier is refused → prepared, accepted by a second person, loaded once → stock on hand and value equal the report', async () => {
    const h: ApiHarness = harness();
    const T = randomUUID();
    await h.seedOwner(T, OWNER);
    await aStoreWithRules(h, T, OWNER, STORE, 0);
    await h.provisionRole(T, MANAGER, 'store_manager');
    await h.provisionRole(T, CASHIER, 'cashier');
    const { req, ok } = tenantClient(() => h, T);
    await ok(req('POST', '/v1/migration/exceptions', { exceptions: [] }, OWNER), 'cleaning register');

    const dataDir = mkdtempSync(join(tmpdir(), 'sre-imports-940-'));
    const app = createImportApp({
      client: personClient(() => h), verifyPin: (u, p) => (PINS[u] === undefined ? 'no_pin_issued' : PINS[u] === p ? 'ok' : 'wrong'),
      tenantId: T, storeId: STORE, targetKind: 'rehearsal', demoTenantIds: ['pilot-demo'], dataDir, pageHtml: '<!doctype html><title>t</title>', now: () => new Date('2026-12-02T14:00:00.000Z'),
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

      // ── the four reports, chosen together, in any order; the Stock Report is told apart by its columns ─────────────
      const read = await call(owner, 'POST', '/api/imports', { files: [f('Stock Report.xlsx', STOCK), f('HSN.xlsx', HSN), f('EANCODE.xlsx', EAN), f('Purchases.xlsx', BUYS)], backupRestoredOn: '2026-12-01' });
      expect(read.status, JSON.stringify(read.body)).toBe(201);
      expect(read.body['stock']).toEqual({ file: 'Stock Report.xlsx', asAt: '2026-12-02', lines: 6, takeItWhen: 'Take this report on the evening the side-by-side run starts, after the last bill.' });
      const id = read.body['importId'] as string;
      const record = ((await req('GET', `/v1/migration/old-system-imports/${id}`, undefined, OWNER)).body as { import: { files: { role: string; name: string }[] } }).import;
      expect(record.files.find((x) => x.role === 'stock-1')?.name).toBe('Stock Report.xlsx'); // kept as evidence with the others

      type Line = { line: number; itemId: string; status: string; reason: string; code?: string; uom?: string; quantityMinor?: number; roundingWords?: string };
      type Stock = { asAt: string; fromDate: string; takeItWhen: string; summary: { agrees: boolean; words: string; byStatus: Record<string, { lines: number; pcs: number; kgGrams: number; valueMinor: number }> }; lines: Line[] };
      const view = async (cookie = owner) => (await call(cookie, 'GET', `/api/imports/${id}`)).body as { stock: Stock; summary: { ready: number } };
      let v = await view();
      expect([v.stock.asAt, v.stock.fromDate]).toEqual(['2026-12-02', '2026-12-01']);
      expect(v.stock.summary.agrees).toBe(true);
      expect(v.stock.summary.words).toBe('The lines add up to ₹8,269.06 — exactly the report\'s total row.');
      // The banana still needs "sold loose" — its stock waits for it; the cigarettes, item 99 and the zero line are set aside.
      expect(v.stock.lines.map((l) => [l.line, l.itemId, l.status])).toEqual([[5, '31', 'ready'], [6, '31', 'ready'], [7, '32', 'waiting'], [8, '34', 'set_aside'], [9, '99', 'set_aside'], [10, '35', 'set_aside']]);
      expect(v.stock.lines.find((l) => l.itemId === '99')!.reason).toContain('not in the barcode (EANCODE), HSN or purchase report');
      expect(v.stock.lines.find((l) => l.itemId === '35')!.code).toBe('qty_not_above_zero');
      expect(v.stock.lines.find((l) => l.line === 5)!.roundingWords).toContain('the receipt keeps ₹2,021.71 exactly');

      // ── the banana is sold loose by weight: its stock is now ready too, in kg ─────────────────────────────────────
      const fix = (cookie: string, itemId: string, kind: string, value: unknown, reason = 'checked in the shop') => call(cookie, 'POST', `/api/imports/${id}/fix`, { itemId, kind, value, reason });
      expect((await fix(manager, '32', 'loose', { soldBy: 'kg', plu: '00123' }, 'weighed at the counter')).status).toBe(201);
      expect((await fix(manager, '32', 'label', { allergens: 'none', country_of_origin: 'India' }, 'loose fruit, grown in India')).status).toBe(201);
      v = await view();
      expect(v.stock.lines.find((l) => l.itemId === '32')).toMatchObject({ status: 'ready', uom: 'kg', quantityMinor: 12_345 });
      expect(v.stock.summary.byStatus['ready']).toEqual({ lines: 3, pcs: 53, kgGrams: 12_345, otherMilli: 0, valueMinor: 202_171 + 263_700 + 37_035, costNotKnown: 0 });

      // ── a cashier cannot prepare the load (nor read the import) ────────────────────────────────────────────────────
      const byCashier = await call(cashier, 'POST', `/api/imports/${id}/prepare`, { pin: PINS[CASHIER] });
      expect(byCashier.status).not.toBe(201);
      expect((await call(cashier, 'GET', `/api/imports/${id}`)).status).not.toBe(200);

      // ── prepared by the owner, with the opening stock in it ─────────────────────────────────────────────────────────
      const prepared = await call(owner, 'POST', `/api/imports/${id}/prepare`, { pin: PINS[OWNER] });
      expect(prepared.status, JSON.stringify(prepared.body)).toBe(201);
      expect(prepared.body['stock']).toEqual({ lines: 3, pcs: 53, kgGrams: 12_345, otherMilli: 0, valueMinor: 502_906, costNotKnown: 0, asAt: '2026-12-02', reportLines: [5, 6, 7], roundedLines: 1 });
      expect((prepared.body['lines'] as string[]).join('\n')).toContain('Opening stock (OB-940): 3 line(s), 53 piece(s) and 12.345 kg, value ₹5,029.06 at cost, as at 2026-12-02.');
      const loadId = prepared.body['loadId'] as string;
      expect(readFileSync(join(dataDir, id, loadId, 'opening-stock.csv'), 'utf8')).toBe('item_code,quantity,uom,value,mrp,selling_price,report_line,as_at,cost_not_known\r\n31,23,pcs,2021.71,360.00,340.00,5,2026-12-02,\r\n31,30,pcs,2637.00,350.00,330.00,6,2026-12-02,\r\n32,12.345,kg,370.35,40.00,40.00,7,2026-12-02,\r\n'); // OB-958: a ninth column, blank when the cost is known
      // "What was set aside" names every Stock Report line not in this load, with its reason.
      const aside = await (await fetch(`${base}/api/imports/${id}/loads/${loadId}/exceptions.csv`, { headers: { cookie: owner } })).text();
      expect(aside).toContain('Stock Report.xlsx,8,34,,stock_set_up_elsewhere,');
      expect(aside).toContain('Stock Report.xlsx,9,99,,stock_not_in_the_reports,');
      expect(aside).toContain('Stock Report.xlsx,10,35,,stock_qty_not_above_zero,');
      // The second person sees the figures before accepting (MG-06): the load on the page carries them.
      const pending = ((await view(manager)) as unknown as { loads: { loadId: string; stock?: unknown }[] }).loads.find((l) => l.loadId === loadId)!;
      expect(pending.stock).toMatchObject({ lines: 3, valueMinor: 502_906, asAt: '2026-12-02' });
      // Nothing is on hand before the load.
      const onHand = async () => ((await req('GET', '/v1/inventory/availability', undefined, OWNER)).body as { rows: { productId: string; locationId: string; onHandMinor: number }[] }).rows.filter((r) => r.locationId === STORE);
      expect(await onHand()).toEqual([]);
      const accepted = await call(manager, 'POST', `/api/imports/${id}/loads/${loadId}/accept`, { statement: 'Read the 2 items and their 3 stock lines worth 5,029.06; 3 stock lines set aside.', pin: PINS[MANAGER] });
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
      expect((accepted.body['lines'] as string[]).join('\n')).toContain('It carries the opening stock (OB-940): 3 line(s)');
      const applied = await call(owner, 'POST', `/api/imports/${id}/loads/${loadId}/apply`, { pin: PINS[OWNER] });
      expect(applied.status, JSON.stringify(applied.body)).toBe(200);
      expect((applied.body['lines'] as string[]).join('\n')).toContain('opening stock received');

      // ── ONE opening receipt holds every line; on hand and value equal the report, to the paisa ──────────────────────
      const grn = ((await req('GET', `/v1/inventory/goods-receipt/opening-${loadId}`, undefined, OWNER)).body as { grn: { warehouseId: string; captured: { lines: { productId: string; sellableMinor: number; unitCost: { minor: number; per?: number } }[]; discrepancies: { productId: string; kind: string }[] } } }).grn;
      expect(grn.warehouseId).toBe(STORE); // the store's own sales-floor location, as the full loader uses
      expect(grn.captured.lines.map((l) => [l.productId, l.sellableMinor, l.unitCost.minor, l.unitCost.per ?? 1])).toEqual([['31', 23, 202_171, 23], ['31', 30, 8_790, 1], ['32', 12_345, 3_000, 1]]);
      // The rice held at the OLD MRP (₹350, the master says ₹360) is flagged for the buyer — never silently relabelled.
      expect(grn.captured.discrepancies.map((d) => [d.productId, d.kind])).toEqual([['31', 'mrp_mismatch']]);
      const stockNow = await onHand();
      expect(stockNow.map((r) => [r.productId, r.onHandMinor]).sort()).toEqual([['31', 53], ['32', 12_345]]);
      const valuation = async () => ((await req('GET', '/v1/inventory/valuation', undefined, OWNER)).body as { rows: { productId: string; value: { minor: number } }[] }).rows;
      const valueOf = (rows: { productId: string; value: { minor: number } }[], pid: string) => rows.filter((r) => r.productId === pid).reduce((s, r) => s + r.value.minor, 0);
      const vals = await valuation();
      expect([valueOf(vals, '31'), valueOf(vals, '32')]).toEqual([202_171 + 263_700, 37_035]);
      v = await view();
      expect(v.stock.lines.filter((l) => l.status === 'loaded').map((l) => l.line)).toEqual([5, 6, 7]);

      // ── loading again changes nothing ──────────────────────────────────────────────────────────────────────────────
      const again = await call(owner, 'POST', `/api/imports/${id}/loads/${loadId}/apply`, { pin: PINS[OWNER] });
      expect(again.status, JSON.stringify(again.body)).toBe(200);
      expect((await onHand()).map((r) => [r.productId, r.onHandMinor]).sort()).toEqual([['31', 53], ['32', 12_345]]);
      const valsAgain = await valuation();
      expect([valueOf(valsAgain, '31'), valueOf(valsAgain, '32')]).toEqual([202_171 + 263_700, 37_035]);
      expect(existsSync(join(dataDir, id, loadId, 'opening-stock.csv'))).toBe(true);
      // The whole Stock Report downloads with each line's place and reason.
      const all = await (await fetch(`${base}/api/imports/${id}/export/stock.csv`, { headers: { cookie: owner } })).text();
      expect(all).toContain('5,31,TEST RICE 5KG,360.00,340.00,23,pcs,2021.71,87.90,,loaded,'); // OB-958: the cost column is blank when the cost is known
      expect(all).toContain('9,99,TEST NOT IN THE ITEM REPORTS,10.00,9.00,5,,40.00,,,set aside,"item 99 is not in the barcode');
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  }, 120_000);
});
