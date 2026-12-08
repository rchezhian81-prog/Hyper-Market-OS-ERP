import { describe, it, expect } from 'vitest';
import type { Route, RequestContext } from '../../services/kernel/src/index';
import type { GrnRecord, BillCostPosting } from '../../services/inventory/src/goods-receipt';
import { openingCostRoutes, type OpeningCostFact, type OpeningCostDeps } from '../../services/inventory/src/opening-stock-cost';
import {
  openingCostBooking, openingCostBooksRoutes, openingCostSourceId, openingCostEntryId, OPENING_STOCK_COST_KIND, OPENING_ADJUSTMENT_ACCOUNT,
  type ApprovedOpeningCost, type OpeningCostJournal, type OpeningCostBooksDeps,
} from '../../services/finance/src/opening-stock-cost-books';
import { stockPeriodFigures, type StockValuation } from '../../services/finance/src/stock-period';
import { SUGGESTED_ACCOUNT_CLASSES } from '../../services/finance/src/period-books';
import { DEFAULT_RETAIL_POSTING_MAP, OPENING_STOCK_COST_POSTING_RULES } from '../../packages/finance/src/day-book';
import type { StoredPostingMap } from '../../services/finance/src/day-book';
import type { JournalEntry, PeriodState } from '../../services/finance/src/index';
import { streamView, booksWords, STREAMS } from '../../apps/web-erp/src/books-postings-session';
import { createOpeningCostSession } from '../../apps/web-erp/src/opening-stock-cost-session';
import type { HeadOfficeHttp, HttpAnswer } from '../../apps/web-erp/src/head-office-http';

/**
 * OB-963 (owner, 8 Dec 2026, in writing: "books A") — a cost TYPED and APPROVED for opening stock the old system held no
 * cost for (OB-960) posts its OWN journal on approval: Dr the inventory account / Cr the opening-balance adjustment account,
 * for the value the approval adds, dated the approval's shop date, narrated with the item, quantity, cost each, who typed it
 * and who approved it — through the accountant's posting map (kind `opening_stock_cost`). Exactly once per approved line;
 * unmapped → it waits, said in words, never a guessed account; the month-end stock adjustment treats it as already in the
 * books (cost of goods sold is not moved by it). Made-up names.
 */

const MAP = (rules = DEFAULT_RETAIL_POSTING_MAP.rules): StoredPostingMap => ({ rules, version: 1, definedBy: 'acct', definedAt: '2026-12-01T00:00:00.000Z' });
const SOAP: ApprovedOpeningCost = {
  grnId: 'opening-load-1', receiptNumber: 'GRN1/26-27/00001', lineId: 'L2', proposalId: 'oc-1', productId: 'soap', name: 'TEST SOAP 100G',
  quantityMinor: 5, uom: 'ea', unitCostMinor: 3_000, valueMinor: 15_000, typedBy: 'manager', approvedBy: 'owner', at: '2026-12-08T09:00:00.000Z',
};
const OPEN = new Map<string, PeriodState>();

describe('OB-963: the posting map carries a rule for a typed opening cost — suggested, the CA confirms', () => {
  it('the suggested rule is Dr inventory / Cr opening_balance_adjustment (one figure, `amount`); the new account is equity', () => {
    expect(OPENING_STOCK_COST_KIND).toBe('opening_stock_cost');
    expect(OPENING_ADJUSTMENT_ACCOUNT).toBe('opening_balance_adjustment');
    expect(OPENING_STOCK_COST_POSTING_RULES).toEqual([{ kind: 'opening_stock_cost', legs: [
      { account: 'inventory', side: 'debit', component: 'amount' }, { account: 'opening_balance_adjustment', side: 'credit', component: 'amount' },
    ] }]);
    expect(DEFAULT_RETAIL_POSTING_MAP.rules.filter((r) => r.kind === 'opening_stock_cost')).toEqual(OPENING_STOCK_COST_POSTING_RULES);
    expect(SUGGESTED_ACCOUNT_CLASSES['opening_balance_adjustment']).toBe('equity');
    // Not the sub-ledger openings' clearing account, which must net to nothing (account-openings.ts).
    expect(OPENING_ADJUSTMENT_ACCOUNT).not.toBe('opening_balances');
  });
});

describe('OB-963: the journal — lines, amount, date and narration', () => {
  it('Dr inventory / Cr opening_balance_adjustment for qty × cost, dated the approval\'s shop date, narrated in full', () => {
    const b = openingCostBooking({ cost: SOAP, map: MAP(), shopDate: '2026-12-08', periodStates: OPEN, nextOpenPeriod: '2026-12', postedBy: 'owner' });
    expect(b.ok).toBe(true);
    const j = (b as { journal: OpeningCostJournal }).journal;
    expect(j.entryId).toBe(openingCostEntryId('opening-load-1', 'L2'));
    expect(j.entryId).toBe('opening-stock-cost:opening-load-1:L2');
    expect(j.period).toBe('2026-12');
    expect(j.documentDate).toBe('2026-12-08');
    expect(j.lines).toEqual([
      { accountCode: 'inventory', debitMinor: 15_000, creditMinor: 0 },
      { accountCode: 'opening_balance_adjustment', debitMinor: 0, creditMinor: 15_000 },
    ]);
    expect(j.narrative).toBe('Opening stock cost typed and approved (OB-963): TEST SOAP 100G [soap], 5 ea at ₹30.00 each = ₹150.00, opening receipt GRN1/26-27/00001 line L2; typed by manager, approved by owner');
    expect(j.postedBy).toBe('owner');
    expect(j.openingStockCost).toEqual({ sourceId: openingCostSourceId('opening-load-1', 'L2'), grnId: 'opening-load-1', lineId: 'L2', proposalId: 'oc-1', valueMinor: 15_000 });
  });

  it('a weighed line: grams at a per-kg cost, said in kg', () => {
    const dal: ApprovedOpeningCost = { ...SOAP, lineId: 'L3', proposalId: 'oc-4', productId: 'dal', name: 'TEST DAL LOOSE', quantityMinor: 2_500, uom: 'kg', unitCostMinor: 8_600, valueMinor: 21_500 };
    const j = (openingCostBooking({ cost: dal, map: MAP(), shopDate: '2026-12-08', periodStates: OPEN, nextOpenPeriod: '2026-12', postedBy: 'owner' }) as { journal: OpeningCostJournal }).journal;
    expect(j.lines.map((l) => l.debitMinor + l.creditMinor)).toEqual([21_500, 21_500]);
    expect(j.narrative).toContain('TEST DAL LOOSE [dal], 2.5 kg at ₹86.00 each = ₹215.00');
  });

  it('the approval\'s month is closed: the journal goes to the next open month carrying its real date', () => {
    const b = openingCostBooking({ cost: SOAP, map: MAP(), shopDate: '2026-12-08', periodStates: new Map([['2026-12', 'closed']]), nextOpenPeriod: '2027-01', postedBy: 'owner' });
    const j = (b as { journal: OpeningCostJournal }).journal;
    expect([j.period, j.documentDate, j.openingStockCost.belongsTo]).toEqual(['2027-01', '2026-12-08', '2026-12']);
    expect(j.narrative).toContain('(posted to 2027-01: 2026-12 is closed)');
  });
});

describe('OB-963: an unmapped account waits — said in words, never a guessed account', () => {
  it('no posting map at all, or a map with no opening_stock_cost rule: waits for the accountant\'s posting rule', () => {
    const none = openingCostBooking({ cost: SOAP, map: undefined, shopDate: '2026-12-08', periodStates: OPEN, nextOpenPeriod: '2026-12', postedBy: 'owner' });
    expect(none).toMatchObject({ ok: false, reason: 'posting_map_not_defined' });
    const noRule = openingCostBooking({ cost: SOAP, map: MAP(DEFAULT_RETAIL_POSTING_MAP.rules.filter((r) => r.kind !== 'opening_stock_cost')), shopDate: '2026-12-08', periodStates: OPEN, nextOpenPeriod: '2026-12', postedBy: 'owner' });
    expect(noRule).toMatchObject({ ok: false, reason: 'not_mapped' });
    expect((noRule as { detail: string }).detail).toBe('Waiting for the accountant\'s posting rule: the posting map has no "opening_stock_cost" rule (which account the opening-balance adjustment goes to), so TEST SOAP 100G\'s typed opening cost (₹150.00) is not in the books yet. Nothing is guessed.');
  });

  it('the rule debits a different account from the one the month-end stock adjustment carries stock in: waits (it would move cost of goods sold)', () => {
    const rules = DEFAULT_RETAIL_POSTING_MAP.rules.map((r) => (r.kind !== 'opening_stock_cost' ? r : { ...r, legs: [{ account: 'stock_in_trade', side: 'debit' as const, component: 'amount' }, r.legs[1]!] }));
    const b = openingCostBooking({ cost: SOAP, map: MAP(rules), shopDate: '2026-12-08', periodStates: OPEN, nextOpenPeriod: '2026-12', postedBy: 'owner' });
    expect(b).toMatchObject({ ok: false, reason: 'inventory_account_differs' });
    expect((b as { detail: string }).detail).toContain('stock_in_trade');
    expect((b as { detail: string }).detail).toContain('inventory');
  });
});

// ── The approval (inventory) posts the journal in the SAME write, once ──────────────────────────────────────────────

const lineOf = (lineId: string, productId: string, qty: number, uom = 'ea') => ({
  lineId, productId, sellableMinor: qty, quarantinedMinor: 0, rejectedMinor: 0, heldMinor: 0, disposition: 'accept',
  uom, batchId: null, expiry: null, unitCost: { minor: 0, currency: 'INR' }, costNotKnown: true as const,
});
const opening = (): GrnRecord => ({
  grnId: 'opening-load-1', number: 'opening-load-1', documentNumber: 'GRN1/26-27/00001', poId: null, warehouseId: 'S1', receivedBy: 'loader', receivedAt: '2026-12-08T10:00:00.000Z',
  captured: { receiptId: 'opening-load-1', lines: [lineOf('L2', 'soap', 5)], discrepancies: [], requiresApproval: false, discrepancyValue: { minor: 0, currency: 'INR' } },
  availableMinor: 5, heldMinor: 0,
  costNotKnown: [{ lineId: 'L2', productId: 'soap', quantityMinor: 5, uom: 'ea', because: 'no_cost_in_old_system', detail: '' }],
} as unknown as GrnRecord);

function inventoryWorld(mapped: boolean) {
  const receipts = new Map<string, GrnRecord>([['opening-load-1', opening()]]);
  const facts: OpeningCostFact[] = [];
  const postings: BillCostPosting[] = [];
  const journals: unknown[] = [];
  const audit: { action: string; after: Record<string, string> | null }[] = [];
  let version = 0;
  const deps: OpeningCostDeps = {
    now: () => '2026-12-08T09:00:00.000Z',
    grn: (_t, id) => receipts.get(id), all: () => [...receipts.values()], facts: () => facts, guardVersion: () => version,
    commit: (_t, fact, guard, valued) => {
      if (guard.expectedVersion !== version) throw new Error('moved');
      version += 1;
      facts.push(fact);
      if (valued !== undefined) { receipts.set(valued.record.grnId, valued.record); postings.push(...valued.postings); if (valued.journal !== undefined) journals.push(valued.journal); }
    },
    productNames: () => new Map([['soap', 'TEST SOAP 100G']]),
    recordAudit: (_t, e) => { audit.push({ action: e.action, after: e.after as Record<string, string> | null }); },
    books: (_t, approved) => {
      const b = openingCostBooking({ cost: approved, map: mapped ? MAP() : undefined, shopDate: '2026-12-08', periodStates: OPEN, nextOpenPeriod: '2026-12', postedBy: approved.approvedBy });
      return b.ok ? { state: 'posted', entryId: b.journal.entryId, period: b.journal.period, journal: b.journal } : { state: 'waiting', reason: b.reason, words: b.detail };
    },
  };
  const routes = openingCostRoutes(deps);
  const route = (path: string): Route => routes.find((r) => r.method === 'POST' && r.path === path)!;
  const ctx = (userId: string, params: Record<string, string>, body?: unknown): RequestContext => ({ tenantId: 't', userId, branchId: null, scope: 'all', params, query: {}, body, traceId: 'x' });
  const call = async (path: string, userId: string, params: Record<string, string>, body: unknown) => {
    try { const r = await route(path).handler(ctx(userId, params, body)); return { status: r.status, body: r.body as Record<string, unknown> }; } catch (e) {
      const err = e as { status?: number; body?: unknown }; if (err.status === undefined) throw e; return { status: err.status, body: { error: err.body } as Record<string, unknown> };
    }
  };
  const propose = (who: string, id: string) => call('/v1/inventory/opening-stock-cost/:proposalId', who, { proposalId: id }, { grnId: 'opening-load-1', lineId: 'L2', unitCostMinor: 3_000 });
  const decide = (who: string, id: string) => call('/v1/inventory/opening-stock-cost/:proposalId/decision', who, { proposalId: id }, { decision: 'approve' });
  return { journals, postings, audit, propose, decide };
}

describe('OB-963: on approval the journal is written in the same write as the approval — once', () => {
  it('mapped: one journal Dr inventory / Cr opening adjustment ₹150.00; the answer and the audit say it is in the books; a replay posts nothing', async () => {
    const w = inventoryWorld(true);
    await w.propose('manager', 'oc-1');
    expect(w.journals).toEqual([]); // a proposal posts nothing
    const a = await w.decide('owner', 'oc-1');
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body['books']).toEqual({ state: 'posted', entryId: 'opening-stock-cost:opening-load-1:L2', period: '2026-12' });
    expect(w.journals).toHaveLength(1);
    expect((w.journals[0] as JournalEntry).lines).toEqual([{ accountCode: 'inventory', debitMinor: 15_000, creditMinor: 0 }, { accountCode: 'opening_balance_adjustment', debitMinor: 0, creditMinor: 15_000 }]);
    expect(w.audit.at(-1)).toMatchObject({ action: 'opening_stock.cost.approve', after: expect.objectContaining({ books: 'posted opening-stock-cost:opening-load-1:L2' }) });
    const again = await w.decide('owner', 'oc-1');
    expect(again.body['alreadyDecided']).toBe(true);
    expect(w.journals).toHaveLength(1);
    expect(w.postings).toHaveLength(1);
  });

  it('unmapped: the approval stands (the stock is valued) and the journal waits, said in words', async () => {
    const w = inventoryWorld(false);
    await w.propose('manager', 'oc-1');
    const a = await w.decide('owner', 'oc-1');
    expect(a.status).toBe(200);
    expect(a.body['books']).toMatchObject({ state: 'waiting', reason: 'posting_map_not_defined' });
    expect(w.journals).toEqual([]);
    expect(w.postings).toHaveLength(1);
    expect(w.audit.at(-1)?.after).toMatchObject({ books: 'waiting posting_map_not_defined' });
  });
});

// ── The finance side: the list and the posting run (for what waited) ───────────────────────────────────────────────

function financeWorld(approved: readonly ApprovedOpeningCost[], map: StoredPostingMap | undefined) {
  const journals: JournalEntry[] = [];
  let currentMap = map;
  const deps: OpeningCostBooksDeps = {
    approved: () => approved, postingMap: () => currentMap, journals: async () => journals,
    periodStates: () => OPEN, nextOpenPeriod: () => '2026-12',
    appendJournal: (_t, j) => { if (!journals.some((x) => x.entryId === j.entryId)) journals.push(j); },
    now: () => '2026-12-09T00:00:00.000Z',
  };
  const routes = openingCostBooksRoutes(deps);
  const find = (m: string, p: string): Route => routes.find((r) => r.method === m && r.path === p)!;
  const ctx: RequestContext = { tenantId: 't', userId: 'acct', branchId: null, scope: 'all', params: {}, query: {}, body: {}, traceId: 'x' };
  return {
    routes, journals, setMap: (m: StoredPostingMap) => { currentMap = m; },
    read: async () => (await find('GET', '/v1/finance/opening-stock-costs').handler(ctx)).body as { costs: { sourceId: string; posted: boolean; valueMinor: number }[]; unposted: string[]; valueMinor: number; postedValueMinor: number; waiting: string | null },
    post: async () => (await find('POST', '/v1/finance/opening-stock-costs/post').handler(ctx)).body as { posted: OpeningCostJournal[]; exceptions: { sourceId: string; reason: string; detail: string }[] },
  };
}

describe('OB-963: what waited is listed, and posts once when the accountant maps it', () => {
  it('the routes: read needs finance.period.read, post needs finance.journal.post', () => {
    expect(financeWorld([], undefined).routes.map((r) => [r.method, r.path, r.permission, r.idempotent === true])).toEqual([
      ['GET', '/v1/finance/opening-stock-costs', 'finance.period.read', false],
      ['POST', '/v1/finance/opening-stock-costs/post', 'finance.journal.post', true],
    ]);
  });

  it('unmapped → listed as not in the books, the run says why; mapped → posts once; a second run posts nothing', async () => {
    const w = financeWorld([SOAP], MAP(DEFAULT_RETAIL_POSTING_MAP.rules.filter((r) => r.kind !== 'opening_stock_cost')));
    let r = await w.read();
    expect(r.unposted).toEqual(['opening-cost:opening-load-1:L2']);
    expect(r.costs).toEqual([expect.objectContaining({ sourceId: 'opening-cost:opening-load-1:L2', posted: false, valueMinor: 15_000 })]);
    expect(r.waiting).toContain('Waiting for the accountant\'s posting rule');
    let p = await w.post();
    expect(p.posted).toEqual([]);
    expect(p.exceptions).toEqual([expect.objectContaining({ sourceId: 'opening-cost:opening-load-1:L2', reason: 'not_mapped' })]);
    expect(w.journals).toEqual([]);

    w.setMap(MAP());
    p = await w.post();
    expect(p.posted.map((j) => j.entryId)).toEqual(['opening-stock-cost:opening-load-1:L2']);
    expect(p.posted[0]!.documentDate).toBe('2026-12-08'); // the approval's shop date, not the day of the run
    expect((await w.post()).posted).toEqual([]);
    expect(w.journals).toHaveLength(1);
    r = await w.read();
    expect([r.unposted, r.valueMinor, r.postedValueMinor, r.waiting]).toEqual([[], 15_000, 15_000, null]);
  });
});

// ── The month end: cost of goods sold is not moved by a typed opening cost ──────────────────────────────────────────

describe('OB-963: the month-end stock adjustment treats the typed opening value as already in the books', () => {
  it('with numbers: oil bought 10 @ ₹50, soap 5 typed @ ₹30, one of each sold → COGS ₹80 — exactly the goods sold, the typed value not in it', () => {
    const valuation = (closingValueMinor: number): StockValuation => ({
      period: '2026-12', closing: [], closingValueMinor, unvalued: [], negative: [],
      purchases: { receivedMinor: 50_000, returnedToSupplierMinor: 0, purchasesMinor: 50_000, unvalued: [] }, openingLoadsMinor: 0,
    });
    const closing = 9 * 5_000 + 4 * 3_000; // ₹570
    const journal = (openingCostBooking({ cost: SOAP, map: MAP(), shopDate: '2026-12-08', periodStates: OPEN, nextOpenPeriod: '2026-12', postedBy: 'owner' }) as { journal: OpeningCostJournal }).journal;
    const f = stockPeriodFigures('2026-12', valuation(closing), [journal], 'inventory');
    expect(f).toMatchObject({ booksInventoryBeforeMinor: 15_000, purchasesMinor: 50_000, closingValueMinor: 57_000, costOfSalesMinor: 8_000 });
    // Without the journal the same month would book −₹150 into cost of goods sold (option B, not chosen).
    expect(stockPeriodFigures('2026-12', valuation(closing), [], 'inventory').costOfSalesMinor).toBe(8_000 - 15_000);
    // Stock is not adjusted twice: the month-end moves inventory only by what the journal did not.
    expect(f.inventoryChangeMinor).toBe(57_000 - 15_000);
  });
});

// ── The screens ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('OB-963: "Into the books" shows the typed opening costs beside the other registers, in English and Tamil', () => {
  it('a stream of its own; each row says what, its value, and whether it is in the books; the wait is said', () => {
    expect(STREAMS).toContain('opening');
    const v = streamView('opening', {
      costs: [
        { sourceId: 'opening-cost:opening-load-1:L2', productId: 'soap', name: 'TEST SOAP 100G', quantityMinor: 5, uom: 'ea', unitCostMinor: 3_000, valueMinor: 15_000, typedBy: 'manager', approvedBy: 'owner', receiptNumber: 'GRN1/26-27/00001', posted: true },
        { sourceId: 'opening-cost:opening-load-1:L3', productId: 'dal', name: 'TEST DAL LOOSE', quantityMinor: 2_500, uom: 'kg', unitCostMinor: 8_600, valueMinor: 21_500, typedBy: 'owner', approvedBy: 'manager', receiptNumber: 'GRN1/26-27/00001', posted: false },
      ],
      unposted: ['opening-cost:opening-load-1:L3'], valueMinor: 36_500, postedValueMinor: 15_000, waiting: 'Waiting for the accountant\'s posting rule …',
    });
    expect(v.rows.map((r) => [r.id, r.valueMinor, r.posted])).toEqual([['opening-cost:opening-load-1:L2', 15_000, true], ['opening-cost:opening-load-1:L3', 21_500, false]]);
    expect(v.rows[1]!.what).toBe('TEST DAL LOOSE · 2.5 kg at ₹86.00 each · typed by owner, approved by manager · GRN1/26-27/00001');
    expect([v.inRegister, v.inBooks, v.waiting, v.valueMinor, v.postedValueMinor, v.detail]).toEqual([2, 1, 1, 36_500, 15_000, 'Waiting for the accountant\'s posting rule …']);
    expect(booksWords('en', 'openingH')).toBe('Opening stock costs typed and approved');
    expect(booksWords('ta', 'openingH')).toBe('தட்டச்சு செய்து ஒப்புக்கொள்ளப்பட்ட தொடக்க இருப்பு விலைகள்');
  });
});

describe('OB-963: the Opening stock cost screen says where the approval\'s journal stands', () => {
  const http = (body: unknown): HeadOfficeHttp => ({ get: async () => ({ result: 'ok', body } as HttpAnswer), post: async () => ({ result: 'ok', body } as HttpAnswer) } as unknown as HeadOfficeHttp);
  it('in the books, or waiting for the accountant\'s posting rule — English and Tamil', async () => {
    const viewer = { userId: 'owner', permissions: ['inventory.movement.append'] };
    const posted = await createOpeningCostSession(viewer, http({ decision: {}, books: { state: 'posted', entryId: 'e', period: '2026-12' } })).decide('oc-1', 'approve', '');
    const waiting = await createOpeningCostSession(viewer, http({ decision: {}, books: { state: 'waiting', reason: 'not_mapped', words: '…' } })).decide('oc-1', 'approve', '');
    const s = createOpeningCostSession(viewer, http({}));
    expect(s.outcomeWords('en', posted)).toBe('Approved. The item is now in the stock value, and its opening stock journal is in the books.');
    expect(s.outcomeWords('en', waiting)).toBe('Approved. The item is now in the stock value. Its opening stock journal waits for the accountant\'s posting rule — it is not in the books yet.');
    expect(s.outcomeWords('ta', posted)).toBe('ஒப்புக்கொள்ளப்பட்டது. பொருள் இப்போது இருப்பு மதிப்பில் உள்ளது, அதன் தொடக்க இருப்புப் பதிவு கணக்குப் புத்தகத்தில் உள்ளது.');
    expect(s.outcomeWords('ta', waiting)).toBe('ஒப்புக்கொள்ளப்பட்டது. பொருள் இப்போது இருப்பு மதிப்பில் உள்ளது. அதன் தொடக்க இருப்புப் பதிவு கணக்காளரின் பதிவு விதிக்காகக் காத்திருக்கிறது — இன்னும் புத்தகத்தில் இல்லை.');
  });
});
