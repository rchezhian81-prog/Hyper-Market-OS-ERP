import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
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
 * OB-958 (owner, 8 Dec 2026, in writing: "My answer is B: load the quantity with its cost 'not known' until a person types
 * it. Never load it at zero cost. Show me on the Import page how many lines were loaded this way, and give me a list of
 * them so the cost can be typed.") · D-182 — changes OB-944 A. End to end on the store PC's Import page against the real API
 * (in-memory store AND real PostgreSQL): Bpal's Stock Report holds the soap at Qty 5 and Amount 0 → the check panel says
 * "1 item line(s) load with cost not known" (amber) → prepared (the load's figures count it, its row says "cost not known",
 * never a 0 value) → the second person sees the same → accepted → loaded: 5 soaps ON HAND, booked with their cost NOT
 * KNOWN (no 0 cost on the receipt line, no value, no average), the stock value says "1 item has no cost yet", the soap is
 * not offered for a supplier bill match, and the list of items with cost not known downloads; a cashier cannot read it.
 * A negative Amount stays set aside. Made-up names.
 */

const backings = r3OpsBackings();
const OWNER = 'owner-01';
const MANAGER = 'store-manager-01';
const CASHIER = 'cashier-01';
const STORE = 'SRE-T1';
const PINS: Record<string, string> = { [OWNER]: '111111', [MANAGER]: '222222', [CASHIER]: '444444' };
const SHOP = [['TEST SHOP'], ['1 Test Road']];
const EAN = [['Item Id', 'Item Name', 'EanCode'], ['31', 'TEST RICE 5KG', '8901234567890'], ['33', 'TEST SOAP 100G', '8901234567906']];
const HSN = [['Item Id', 'Item Name', 'Hsn Code', 'Item Quantity', 'Gst %'], ['31', 'TEST RICE 5KG', '10063020', '50', '5'], ['33', 'TEST SOAP 100G', '34011190', '20', '18']];
const BUYS = [['Purc Date', 'Purc No', 'Item Id', 'Item Name', 'Qty', 'Cost', 'NetCost', 'Selling', 'MRP'],
  ['01/12/2026', '1', '31', 'TEST RICE 5KG', '10', '87.90', '87.90', '340', '360'], ['01/12/2026', '1', '33', 'TEST SOAP 100G', '10', '30', '30', '38', '40']];
const STOCK = [['From Date : 01/12/2026', '', 'To Date : 08/12/2026'],
  ['Item Id', 'Item Name', 'MRP', 'Selling', 'Qty', 'Amount', 'Mrp Value', 'Selling Value'],
  ['31', 'TEST RICE 5KG', '360', '340', '23', '2,021.71', '8280', '7820'],
  ['33', 'TEST SOAP 100G', '40', '38', '5', '0', '200', '190'], // Bpal holds no cost for it
  ['36', 'TEST MINUS', '10', '9', '3', '-10', '30', '27'], // a negative Amount
  ['Total : 3', '', '', '', '31', '2,011.71', '', '']];

function personClient(get: () => ApiHarness): SetupClient {
  return {
    request: async (r) => get().raw({
      method: r.method, path: r.path, ...(r.body === undefined ? {} : { body: r.body }), ...(r.idempotencyKey === undefined ? {} : { idempotencyKey: r.idempotencyKey }),
      token: buildPersonToken({ sub: r.userId, tenantId: r.tenantId, ttlSeconds: 300, authTimeSec: Math.floor(Date.parse(r.signedInAt) / 1000) }, TEST_IDP.policy(), Date.now()),
    }),
  };
}

describe.each(backings)('OB-958: an opening stock line with no cost in Bpal loads with its cost NOT KNOWN — on $name', ({ harness }) => {
  it('counted on the panel → prepared and accepted with the count → loaded unvalued, never at zero → said in the value → listed, downloadable; a cashier cannot read it', async () => {
    const h: ApiHarness = harness();
    const T = randomUUID();
    await h.seedOwner(T, OWNER);
    await aStoreWithRules(h, T, OWNER, STORE, 0);
    await h.provisionRole(T, MANAGER, 'store_manager');
    await h.provisionRole(T, CASHIER, 'cashier');
    const { req, ok } = tenantClient(() => h, T);
    await ok(req('POST', '/v1/migration/exceptions', { exceptions: [] }, OWNER), 'cleaning register');

    const dataDir = mkdtempSync(join(tmpdir(), 'sre-imports-958-'));
    const app = createImportApp({
      client: personClient(() => h), verifyPin: (u, p) => (PINS[u] === undefined ? 'no_pin_issued' : PINS[u] === p ? 'ok' : 'wrong'),
      tenantId: T, storeId: STORE, targetKind: 'rehearsal', demoTenantIds: ['pilot-demo'], dataDir, pageHtml: '<!doctype html><title>t</title>', now: () => new Date('2026-12-08T14:00:00.000Z'),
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

      const read = await call(owner, 'POST', '/api/imports', { files: [f('Stock Report.xlsx', STOCK), f('HSN.xlsx', HSN), f('EANCODE.xlsx', EAN), f('Purchases.xlsx', BUYS)], backupRestoredOn: '2026-12-07' });
      expect(read.status, JSON.stringify(read.body)).toBe(201);
      const id = read.body['importId'] as string;

      type Line = { line: number; itemId: string; status: string; code?: string; costNotKnown?: boolean; cost?: unknown; eachMinor?: number; quantityMinor?: number };
      type View = { stock: { summary: { agrees: boolean }; lines: Line[] }; checks: CheckPanel; loads: { loadId: string; stock?: Record<string, unknown> }[] };
      const view = async (cookie = owner) => (await call(cookie, 'GET', `/api/imports/${id}`)).body as unknown as View;
      let v = await view();
      // ── the panel: one amber line with the count; the report still adds up to its total row ──────────────────────────
      expect(v.checks.allPassed).toBe(true);
      const line = v.checks.checks.find((c) => c.id === 'cost-not-known')!;
      expect(line.tone).toBe('warn');
      expect(line.en.startsWith('1 item line(s) load with cost not known — type their cost on the office screen “Opening stock cost” (Stock & counts); a second person approves it.')).toBe(true);
      expect(v.stock.summary.agrees).toBe(true);
      const soap = v.stock.lines.find((l) => l.itemId === '33')!;
      expect(soap).toMatchObject({ status: 'ready', costNotKnown: true, quantityMinor: 5 });
      expect(soap.cost).toBeUndefined();
      expect(soap.eachMinor).toBeUndefined();
      expect(v.stock.lines.find((l) => l.itemId === '36')).toMatchObject({ status: 'set_aside', code: 'amount_not_above_zero' });

      // ── prepared: the load's figures count it and leave it out of the value; its row says "cost not known", no value ──
      const prepared = await call(owner, 'POST', `/api/imports/${id}/prepare`, { pin: PINS[OWNER] });
      expect(prepared.status, JSON.stringify(prepared.body)).toBe(201);
      expect(prepared.body['stock']).toEqual({ lines: 2, pcs: 28, kgGrams: 0, otherMilli: 0, valueMinor: 202_171, costNotKnown: 1, asAt: '2026-12-08', reportLines: [5, 6], roundedLines: 1 });
      expect((prepared.body['lines'] as string[]).join('\n')).toContain('Opening stock (OB-940): 2 line(s), 28 piece(s), value ₹2,021.71 at cost — 1 line(s) have no cost yet (cost not known, not in that value), as at 2026-12-08.');
      const loadId = prepared.body['loadId'] as string;
      expect(readFileSync(join(dataDir, id, loadId, 'opening-stock.csv'), 'utf8')).toBe('item_code,quantity,uom,value,mrp,selling_price,report_line,as_at,cost_not_known\r\n31,23,pcs,2021.71,360.00,340.00,5,2026-12-08,\r\n33,5,pcs,,40.00,38.00,6,2026-12-08,yes\r\n');
      // The panel kept with the load carries the line.
      expect(readFileSync(join(dataDir, id, loadId, 'checks.json'), 'utf8')).toContain('1 item line(s) load with cost not known');

      // ── the second person sees the same count, accepts; head office records the line with the acceptance ────────────
      const mv = await view(manager);
      expect(mv.loads.find((l) => l.loadId === loadId)!.stock).toMatchObject({ costNotKnown: 1, valueMinor: 202_171 });
      expect(mv.checks.checks.find((c) => c.id === 'cost-not-known')!.en).toBe(line.en);
      const accepted = await call(manager, 'POST', `/api/imports/${id}/loads/${loadId}/accept`, { pin: PINS[MANAGER] });
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
      const record = (await req('GET', `/v1/migration/loads/${loadId}`, undefined, OWNER)).body as { acceptance: { statement: string } };
      expect(record.acceptance.statement).toContain('! 1 item line(s) load with cost not known — type their cost on the office screen “Opening stock cost” (Stock & counts); a second person approves it.');
      const applied = await call(owner, 'POST', `/api/imports/${id}/loads/${loadId}/apply`, { pin: PINS[OWNER] });
      expect(applied.status, JSON.stringify(applied.body)).toBe(200);

      // ── loaded: 5 soaps on hand, booked with their cost NOT KNOWN — never a 0 cost ──────────────────────────────────────
      type Grn = { governanceFlags: string[]; costNotKnown: { productId: string; quantityMinor: number; because: string }[]; captured: { lines: { productId: string; sellableMinor: number; costNotKnown?: boolean; unitCost: { minor: number } }[] } };
      const grnRes = (await req('GET', `/v1/inventory/goods-receipt/opening-${loadId}`, undefined, OWNER)).body as { grn: Grn; costNotKnown: { productId: string }[] };
      const grn = grnRes.grn;
      expect(grn.captured.lines.map((l) => [l.productId, l.sellableMinor, l.costNotKnown === true])).toEqual([['31', 23, false], ['33', 5, true]]);
      expect(grn.costNotKnown).toEqual([expect.objectContaining({ productId: '33', quantityMinor: 5, because: 'no_cost_in_old_system' })]);
      expect(grn.governanceFlags).toEqual(expect.arrayContaining(['opening_stock_cost_from_extract', 'cost_unknown']));
      expect(grnRes.costNotKnown.map((c) => c.productId)).toEqual(['33']);
      const onHand = ((await req('GET', '/v1/inventory/availability', undefined, OWNER)).body as { rows: { productId: string; locationId: string; onHandMinor: number }[] }).rows.filter((r) => r.locationId === STORE);
      expect(onHand.map((r) => [r.productId, r.onHandMinor]).sort()).toEqual([['31', 23], ['33', 5]]);
      // The stock ledger's movement for the soap carries NO cost (unvalued), never ₹0.
      const ledger = (await req('GET', `/v1/inventory/movements?productId=33`, undefined, OWNER));
      if (ledger.status === 200) {
        const ms = ((ledger.body as { movements?: { kind: string; unitCostMinor?: number }[] }).movements ?? []).filter((m) => m.kind === 'received');
        for (const m of ms) expect(m.unitCostMinor).toBeUndefined();
      }

      // ── the value: never counted as zero — left out, and said in words ──────────────────────────────────────────────
      const val = (await req('GET', '/v1/inventory/valuation', undefined, OWNER)).body as { rows: { productId: string; value: { minor: number }; unitCostMinor: number | string; unvaluedMinor: number }[]; totalValueMinor: number; notValued?: { items: number; words: string } };
      const soapVal = val.rows.find((r) => r.productId === '33')!;
      expect([soapVal.value.minor, soapVal.unitCostMinor, soapVal.unvaluedMinor]).toEqual([0, 'not_known', 5]);
      expect(val.totalValueMinor).toBe(202_171);
      expect(val.notValued).toEqual({ items: 1, words: '₹2,021.71 — 1 item has no cost yet (not in this value)' });
      const report = (await req('GET', '/v1/reports/stock_on_hand', undefined, OWNER)).body as { figures: { name: string; valueMinor?: number }[] };
      expect(report.figures.find((x) => x.name === 'Lines with stock at no known cost')!.valueMinor).toBe(1);
      expect(report.figures.find((x) => x.name === 'Value on hand')!.valueMinor).toBe(202_171);
      // Not offered for a supplier bill: its cost is typed by a person, never taken from an unrelated bill.
      const waitingForBill = (await req('GET', '/v1/inventory/receipts-cost-not-known', undefined, OWNER)).body as { receipts: { grnId: string }[] };
      expect(waitingForBill.receipts.map((r) => r.grnId)).not.toContain(`opening-${loadId}`);

      // ── the list on the Import page, and its download; a cashier cannot read it ────────────────────────────────────────
      v = await view();
      expect(v.stock.lines.filter((l) => l.costNotKnown === true).map((l) => [l.itemId, l.status])).toEqual([['33', 'loaded']]);
      const list = await fetch(`${base}/api/imports/${id}/export/cost-not-known.csv`, { headers: { cookie: owner } });
      expect(list.status).toBe(200);
      const text = await list.text();
      expect(text).toContain('report_line,item_code,description,qty,unit,mrp,cost,status,as_at');
      expect(text).toContain('6,33,TEST SOAP 100G,5,pcs,40.00,not known,loaded,2026-12-08');
      expect(text).not.toContain('TEST RICE');
      expect((await fetch(`${base}/api/imports/${id}/export/cost-not-known.csv`, { headers: { cookie: cashier } })).status).not.toBe(200);
      const all = await (await fetch(`${base}/api/imports/${id}/export/stock.csv`, { headers: { cookie: owner } })).text();
      expect(all).toContain('6,33,TEST SOAP 100G,40.00,38.00,5,pcs,,,not known,loaded,');
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  }, 120_000);
});
