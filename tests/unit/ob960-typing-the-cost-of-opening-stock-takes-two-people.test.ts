import { describe, it, expect } from 'vitest';
import type { Route, RequestContext } from '../../services/kernel/src/index';
import type { GrnRecord, BillCostPosting } from '../../services/inventory/src/goods-receipt';
import { openingCostRoutes, openingCostList, type OpeningCostFact, type OpeningCostDeps } from '../../services/inventory/src/opening-stock-cost';
import { createOpeningCostSession, OPENING_COST_WORDS, costPaiseOf } from '../../apps/web-erp/src/opening-stock-cost-session';
import type { HeadOfficeHttp, HttpAnswer } from '../../apps/web-erp/src/head-office-http';

/**
 * OB-960 (owner, 8 Dec 2026, in writing: "1 B") · D-184 — the cost of opening stock loaded with its cost NOT KNOWN (OB-958,
 * reason `no_cost_in_old_system`) is typed by one person and approved by a DIFFERENT person — the same pair receipt
 * corrections and write-offs use (`inventory.movement.append` asks, another holder of it approves). Typing only PROPOSES
 * (an append-only fact, nothing valued); the approval values the units through OB-509's own resolution (the receipt's next
 * version gains a cost for the line, a value-only posting), the loaded line itself untouched. A cost of 0 or below is
 * refused in words; the proposer can never approve; a refusal needs a reason and the line can be typed again.
 * Made-up names.
 */

const T = 't-1';
const line = (lineId: string, productId: string, qty: number, uom = 'ea', costNotKnown = true) => ({
  lineId, productId, sellableMinor: qty, quarantinedMinor: 0, rejectedMinor: 0, heldMinor: 0, disposition: 'accept',
  uom, batchId: null, expiry: null, unitCost: { minor: costNotKnown ? 0 : 3_000, currency: 'INR' }, ...(costNotKnown ? { costNotKnown: true as const } : {}),
});
const opening = (): GrnRecord => ({
  grnId: 'opening-load-1', number: 'opening-load-1', documentNumber: 'GRN1/26-27/00001', poId: null, warehouseId: 'S1', receivedBy: 'loader', receivedAt: '2026-12-08T10:00:00.000Z',
  captured: { receiptId: 'opening-load-1', lines: [line('L1', 'rice', 23, 'ea', false), line('L2', 'soap', 5), line('L3', 'dal', 2_500, 'kg')], discrepancies: [], requiresApproval: false, discrepancyValue: { minor: 0, currency: 'INR' } },
  availableMinor: 2_528, heldMinor: 0,
  costNotKnown: [
    { lineId: 'L2', productId: 'soap', quantityMinor: 5, uom: 'ea', because: 'no_cost_in_old_system', detail: '' },
    { lineId: 'L3', productId: 'dal', quantityMinor: 2_500, uom: 'kg', because: 'no_cost_in_old_system', detail: '' },
  ],
} as unknown as GrnRecord);
const delivery = (): GrnRecord => ({
  ...opening(), grnId: 'g-2', number: 'g-2', documentNumber: 'GRN1/26-27/00002',
  costNotKnown: [{ lineId: 'L2', productId: 'soap', quantityMinor: 5, uom: 'ea', because: 'no_issued_order', detail: '' }],
} as unknown as GrnRecord);

function world() {
  const receipts = new Map<string, GrnRecord>([['opening-load-1', opening()], ['g-2', delivery()]]);
  const facts: OpeningCostFact[] = [];
  const postings: BillCostPosting[] = [];
  const audit: { action: string; actorId: string }[] = [];
  let version = 0;
  let clock = 0;
  const deps: OpeningCostDeps = {
    now: () => `2026-12-09T0${Math.min(9, clock++)}:00:00.000Z`,
    grn: (_t, id) => receipts.get(id),
    all: () => [...receipts.values()],
    facts: () => facts,
    guardVersion: () => version,
    commit: (_t, fact, guard, valued) => {
      if (guard.expectedVersion !== version) throw new Error('moved');
      version += 1;
      facts.push(fact);
      if (valued !== undefined) { receipts.set(valued.record.grnId, valued.record); postings.push(...valued.postings); }
    },
    productNames: () => new Map([['soap', 'TEST SOAP 100G'], ['dal', 'TEST DAL LOOSE']]),
    recordAudit: (_t, e) => { audit.push({ action: e.action, actorId: e.actorId }); },
  };
  const routes = openingCostRoutes(deps);
  const route = (method: string, path: string): Route => routes.find((r) => r.method === method && r.path === path)!;
  const ctx = (userId: string, params: Record<string, string>, body?: unknown): RequestContext => ({ tenantId: T, userId, branchId: null, scope: 'all', params, query: {}, body, traceId: 'x' });
  const call = async (method: string, path: string, userId: string, params: Record<string, string>, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
    try {
      const r = await route(method, path).handler(ctx(userId, params, body));
      return { status: r.status, body: r.body as Record<string, unknown> };
    } catch (e) {
      const err = e as { status?: number; body?: { code?: string; whatHappened?: string } };
      if (err.status === undefined) throw e;
      return { status: err.status, body: { error: err.body } };
    }
  };
  const propose = (who: string, proposalId: string, lineId: string, unitCostMinor: unknown, grnId = 'opening-load-1') =>
    call('POST', '/v1/inventory/opening-stock-cost/:proposalId', who, { proposalId }, { grnId, lineId, unitCostMinor });
  const decide = (who: string, proposalId: string, decision: string, reason?: string) =>
    call('POST', '/v1/inventory/opening-stock-cost/:proposalId/decision', who, { proposalId }, { decision, ...(reason === undefined ? {} : { reason }) });
  const list = async (who = 'manager') => (await call('GET', '/v1/inventory/opening-stock-cost', who, {})).body as ReturnType<typeof openingCostList>;
  return { receipts, facts, postings, audit, routes, propose, decide, list };
}
const code = (r: { body: Record<string, unknown> }): string | undefined => (r.body['error'] as { code?: string } | undefined)?.code;
const words = (r: { body: Record<string, unknown> }): string => (r.body['error'] as { whatHappened?: string } | undefined)?.whatHappened ?? '';

describe('OB-960: the routes ask the receipt-correction pair — the stock-movement word asks AND approves', () => {
  it('propose and decide need inventory.movement.append (another holder approves); the list needs inventory.availability.read', () => {
    const { routes } = world();
    expect(routes.map((r) => [r.method, r.path, r.permission, r.idempotent === true])).toEqual([
      ['GET', '/v1/inventory/opening-stock-cost', 'inventory.availability.read', false],
      ['POST', '/v1/inventory/opening-stock-cost/:proposalId', 'inventory.movement.append', true],
      ['POST', '/v1/inventory/opening-stock-cost/:proposalId/decision', 'inventory.movement.append', true],
    ]);
  });
});

describe('OB-960: the list — only opening stock with its cost not known from the old system', () => {
  it('lists the two opening lines (never a delivery waiting for its bill, never a costed line), each "not typed"', async () => {
    const w = world();
    const l = await w.list();
    expect(l.rows.map((r) => [r.grnId, r.lineId, r.productId, r.name, r.quantityMinor, r.uom, r.state])).toEqual([
      ['opening-load-1', 'L2', 'soap', 'TEST SOAP 100G', 5, 'ea', 'not_typed'],
      ['opening-load-1', 'L3', 'dal', 'TEST DAL LOOSE', 2_500, 'kg', 'not_typed'],
    ]);
    expect(l.rows[0]!.receiptNumber).toBe('GRN1/26-27/00001');
    expect(l.done).toEqual([]);
  });
});

describe('OB-960: typing the cost PROPOSES it — nothing is valued', () => {
  it('a proposal is one fact, audited; the row waits for a second person; no posting, the receipt unchanged', async () => {
    const w = world();
    const p = await w.propose('manager', 'oc-1', 'L2', 3_250);
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    expect(p.body['proposal']).toMatchObject({ proposalId: 'oc-1', kind: 'proposed', lineId: 'L2', productId: 'soap', quantityMinor: 5, unitCost: { minor: 3_250, currency: 'INR' }, valueMinor: 16_250, by: 'manager' });
    expect(w.postings).toEqual([]);
    expect(w.receipts.get('opening-load-1')).toEqual(opening());
    expect(w.audit).toEqual([{ action: 'opening_stock.cost.propose', actorId: 'manager' }]);
    const row = (await w.list('owner')).rows.find((r) => r.lineId === 'L2')!;
    expect(row.state).toBe('waiting');
    expect(row.waiting).toMatchObject({ proposalId: 'oc-1', proposedBy: 'manager', valueMinor: 16_250, byYou: false });
    expect((await w.list('manager')).rows.find((r) => r.lineId === 'L2')!.waiting!.byYou).toBe(true);
  });

  it('a cost of 0 or below is refused in words; not a whole number of paise is refused; nothing recorded', async () => {
    const w = world();
    for (const bad of [0, -100]) {
      const r = await w.propose('manager', `oc-${bad}`, 'L2', bad);
      expect([r.status, code(r)]).toEqual([422, 'cost_must_be_above_zero']);
      expect(words(r)).toContain('A cost of ₹0.00 or below is never typed');
    }
    expect(code(await w.propose('manager', 'oc-x', 'L2', 12.5))).toBe('not_readable_as_a_cost');
    expect(code(await w.propose('manager', 'oc-y', 'L2', '3250'))).toBe('not_readable_as_a_cost');
    expect(w.facts).toEqual([]);
  });

  it('only an opening line whose old system held no cost: a delivery waiting for its bill and a costed line are refused', async () => {
    const w = world();
    expect(code(await w.propose('manager', 'oc-a', 'L2', 100, 'g-2'))).toBe('not_waiting_for_a_typed_cost');
    expect(code(await w.propose('manager', 'oc-b', 'L1', 100))).toBe('not_waiting_for_a_typed_cost');
    expect((await w.propose('manager', 'oc-c', 'L9', 100)).status).toBe(404);
  });

  it('one proposal waits at a time per line; the same proposal sent again answers as already recorded', async () => {
    const w = world();
    expect((await w.propose('manager', 'oc-1', 'L2', 3_250)).status).toBe(201);
    const again = await w.propose('manager', 'oc-1', 'L2', 3_250);
    expect([again.status, again.body['alreadyRecorded']]).toEqual([200, true]);
    const second = await w.propose('owner', 'oc-2', 'L2', 3_000);
    expect([second.status, code(second)]).toEqual([409, 'cost_already_waiting']);
    expect(words(second)).toContain('manager');
  });
});

describe('OB-960: a DIFFERENT person approves or refuses', () => {
  it('the person who typed it cannot approve it (nor refuse it); nothing valued', async () => {
    const w = world();
    await w.propose('manager', 'oc-1', 'L2', 3_250);
    const self = await w.decide('manager', 'oc-1', 'approve');
    expect([self.status, code(self)]).toEqual([403, 'self_approval']);
    expect(words(self)).toContain('another person');
    expect(code(await w.decide('manager', 'oc-1', 'refuse', 'no'))).toBe('self_approval');
    expect(w.postings).toEqual([]);
  });

  it('approved by another person: the units are valued at that cost through OB-509\'s resolution, the line leaves the list', async () => {
    const w = world();
    await w.propose('manager', 'oc-1', 'L3', 9_000); // ₹90.00 a kg, 2.5 kg
    const ok = await w.decide('owner', 'oc-1', 'approve');
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body['decision']).toMatchObject({ kind: 'approved', by: 'owner', valueMinor: 22_500 });
    // The receipt's NEXT version: a cost for the line, with its own reason — the loaded line itself untouched.
    const rec = w.receipts.get('opening-load-1')!;
    expect(rec.captured).toEqual(opening().captured);
    expect(rec.costNotKnown).toEqual(opening().costNotKnown);
    expect(rec.billCosts).toEqual([expect.objectContaining({ lineId: 'L3', productId: 'dal', unitCost: { minor: 9_000, currency: 'INR' }, quantityMinor: 2_500, valueMinor: 22_500, matchedBy: 'owner', because: 'typed_and_approved', typedBy: 'manager' })]);
    expect(w.postings).toEqual([{ lineId: 'L3', productId: 'dal', locationId: 'S1', quantityMinor: 2_500, uom: 'kg', valueMinor: 22_500, invoiceId: 'typed-cost:oc-1', poId: null }]);
    const l = await w.list();
    expect(l.rows.map((r) => r.lineId)).toEqual(['L2']);
    expect(l.done).toEqual([expect.objectContaining({ lineId: 'L3', proposedBy: 'manager', approvedBy: 'owner', valueMinor: 22_500 })]);
    expect(w.audit.map((a) => a.action)).toEqual(['opening_stock.cost.propose', 'opening_stock.cost.approve']);
    // Decided once: the same decision again answers as decided; a different one is refused; the line cannot be typed again.
    expect((await w.decide('owner', 'oc-1', 'approve')).body['alreadyDecided']).toBe(true);
    expect(code(await w.decide('owner', 'oc-1', 'refuse', 'x'))).toBe('already_decided');
    expect(code(await w.propose('manager', 'oc-2', 'L3', 100))).toBe('not_waiting_for_a_typed_cost');
  });

  it('refused with a reason (a reason is required): nothing valued, the row says refused, and the cost can be typed again', async () => {
    const w = world();
    await w.propose('manager', 'oc-1', 'L2', 3_250);
    const noWhy = await w.decide('owner', 'oc-1', 'refuse');
    expect([noWhy.status, code(noWhy)]).toEqual([422, 'reason_required']);
    const no = await w.decide('owner', 'oc-1', 'refuse', 'The supplier bill says ₹30.00');
    expect(no.status).toBe(200);
    expect(w.postings).toEqual([]);
    const row = (await w.list()).rows.find((r) => r.lineId === 'L2')!;
    expect(row.state).toBe('refused');
    expect(row.refused).toMatchObject({ by: 'owner', reason: 'The supplier bill says ₹30.00', unitCost: { minor: 3_250, currency: 'INR' } });
    expect((await w.propose('manager', 'oc-2', 'L2', 3_000)).status).toBe(201);
    expect(code(await w.decide('owner', 'oc-9', 'approve'))).toBe('not_found');
    expect(code(await w.decide('owner', 'oc-2', 'maybe'))).toBe('not_readable_as_a_decision');
  });
});

// ── The page model (apps/web-erp) ──────────────────────────────────────────────────────────────────────────────────
function fakeHttp(answers: Record<string, HttpAnswer>) {
  const sent: { method: string; path: string; body?: unknown }[] = [];
  const http: HeadOfficeHttp = {
    get: async (path) => { sent.push({ method: 'GET', path }); return answers[`GET ${path}`] ?? { result: 'lost_link' }; },
    post: async (path, body) => { sent.push({ method: 'POST', path, body }); return answers[`POST ${path.replace(/oc-[^/]+/, 'ID')}`] ?? { result: 'lost_link' }; },
  };
  return { http, sent };
}

describe('OB-960: the Opening stock cost page model — English and Tamil, asks nothing it cannot', () => {
  it('reads rupees and paise into paise; 0, below 0, more than two decimals and words are not a cost', () => {
    expect(costPaiseOf('32.50')).toBe(3_250);
    expect(costPaiseOf('₹ 1,250')).toBe(125_000);
    expect(costPaiseOf('0')).toBe(0);
    expect(costPaiseOf('-5')).toBeNull();
    expect(costPaiseOf('1.234')).toBeNull();
    expect(costPaiseOf('abc')).toBeNull();
    expect(costPaiseOf('')).toBeNull();
  });

  it('every English word has a Tamil word', () => {
    expect(Object.keys(OPENING_COST_WORDS.ta).sort()).toEqual(Object.keys(OPENING_COST_WORDS.en).sort());
    for (const v of Object.values(OPENING_COST_WORDS.ta)) expect(v.trim()).not.toBe('');
    expect(OPENING_COST_WORDS.en.heading).toBe('Opening stock cost');
  });

  it('a person without the stock-movement word is offered nothing and sends nothing', async () => {
    const { http, sent } = fakeHttp({});
    const s = createOpeningCostSession({ userId: 'cashier', permissions: ['inventory.availability.read'] }, http, () => 'oc-1');
    expect(s.may).toBe(false);
    expect((await s.propose({ grnId: 'g', lineId: 'L', quantityMinor: 1, uom: 'ea' }, '10')).kind).toBe('not_permitted');
    expect((await s.decide('oc-1', 'approve', '')).kind).toBe('not_permitted');
    expect(sent).toEqual([]);
  });

  it('typing sends the cost in paise; 0 is refused before anything is sent; a lost link says nothing changed', async () => {
    const { http, sent } = fakeHttp({ 'POST /v1/inventory/opening-stock-cost/ID': { result: 'ok', status: 201, body: { proposal: { proposalId: 'oc-1' } } } });
    const s = createOpeningCostSession({ userId: 'manager', permissions: ['inventory.movement.append'] }, http, () => 'oc-1');
    const row = { grnId: 'opening-load-1', lineId: 'L2', quantityMinor: 5, uom: 'ea' };
    expect((await s.propose(row, '0')).kind).toBe('zero');
    expect(s.outcomeWords('en', { kind: 'zero' })).toBe('A cost of ₹0.00 or below is never typed. Type the cost of one unit.');
    expect(sent).toEqual([]);
    expect(s.confirmWords('en', row, 'TEST SOAP 100G', 3_250)).toBe('TEST SOAP 100G · 5 · ₹32.50 each · adds ₹162.50 to the stock value once another person approves it');
    expect((await s.propose(row, '32.50')).kind).toBe('proposed');
    expect(sent).toEqual([{ method: 'POST', path: '/v1/inventory/opening-stock-cost/oc-1', body: { grnId: 'opening-load-1', lineId: 'L2', unitCostMinor: 3_250 } }]);
    const { http: down } = fakeHttp({});
    const lost = await createOpeningCostSession({ userId: 'manager', permissions: ['inventory.movement.append'] }, down, () => 'oc-2').propose(row, '1');
    expect(lost.kind).toBe('lost_link');
    expect(createOpeningCostSession(undefined, down).outcomeWords('ta', lost)).toBe(OPENING_COST_WORDS.ta.lost);
  });

  it('a refusal needs a reason before it is sent; the state words are said in both languages', async () => {
    const { http, sent } = fakeHttp({ 'POST /v1/inventory/opening-stock-cost/ID/decision': { result: 'refused', status: 403, code: 'self_approval', whatHappened: 'manager typed this cost, so another person approves or refuses it.' } });
    const s = createOpeningCostSession({ userId: 'manager', permissions: ['inventory.movement.append'] }, http);
    expect((await s.decide('oc-1', 'refuse', ' ')).kind).toBe('reason_needed');
    expect(sent).toEqual([]);
    const self = await s.decide('oc-1', 'approve', '');
    expect(s.outcomeWords('en', self)).toBe('Head office did not save it: manager typed this cost, so another person approves or refuses it.');
    expect(s.stateWords('en', 'waiting')).toBe('Waiting for approval by a second person');
    expect(s.stateWords('ta', 'waiting')).toBe(OPENING_COST_WORDS.ta.stateWaiting);
    expect(s.stateWords('en', 'not_typed')).toBe('Cost: not known');
  });
});

describe('OB-960: the Import page\'s amber line names the office screen where the cost is typed', () => {
  it('"type their cost" now points to "Opening stock cost" (English) and "தொடக்க இருப்பின் விலை" (Tamil)', async () => {
    const { readFileSync } = await import('node:fs');
    const checks = readFileSync('packages/migration/src/import-checks.ts', 'utf8');
    const page = readFileSync('scripts/import-page/index.html', 'utf8');
    for (const text of [checks, page]) {
      expect(text).toContain('type their cost on the office screen “Opening stock cost” (Stock & counts); a second person approves it.');
      expect(text).toContain('அலுவலகத் திரை “தொடக்க இருப்பின் விலை”');
    }
  });
});
