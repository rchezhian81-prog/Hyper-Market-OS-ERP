// API-09 Finance — a typed and approved opening stock cost reaches the books (OB-963 "A", owner, 8 Dec 2026, in writing:
// "books A" · OB-960 · OB-958 · MG-06 "load and sign off … accounting openings" · M23-FR-01 "every operational event maps to a
// journal or an exception" · WF-18 · P-08 · hard rules #2 #10).
//
// Opening stock the old system held no cost for was loaded with its cost NOT KNOWN (OB-958), so the opening trial balance
// carried no value for it. When one person types its cost and a DIFFERENT person approves it (OB-960), the stock ledger
// values those units — and the books must follow: ONE journal per approved line,
//
//     Dr  the inventory account                       qty × cost each (the value the approval adds)
//     Cr  the opening-balance adjustment account      the same
//
// dated the approval's SHOP date, narrated with the item, the quantity, the cost each, who typed it and who approved it —
// through the accountant's posting map (kind `opening_stock_cost`; a suggested rule ships, the CA confirms the account).
//
//   • It is posted IN the approval's own write when the map can post it (services/inventory/src/opening-stock-cost.ts takes
//     the journal from `openingCostBooking` and appends it in the same batch, keyed on the line: `opening-stock-cost:<grn>:<line>`).
//   • When it cannot — no map, no `opening_stock_cost` rule, or a rule whose debit is not the account the month-end stock
//     adjustment carries stock in (cost of goods sold would then move) — the approval still stands (the stock is valued) and
//     the journal WAITS, said in words on the approval, on "Into the books" and as an outstanding stock posting that holds the
//     month-end adjustment (posting it later would otherwise put the value into cost of goods sold). Never a guessed account.
//   • `POST /v1/finance/opening-stock-costs/post` puts what waited in the books once the accountant has mapped it; a re-run,
//     a replayed approval or two people deciding at once never post twice (one entry id per line; the journal append is
//     idempotent on it).
//   • Append-only: a wrong one is corrected by a reversing journal in the open period, never an edit (hard rule #2).
//
// The month end: the stock valuation already holds the approved value and this journal already moved the inventory
// account, so "stock in the books before" includes it and the closing value includes it — they cancel, and cost of goods
// sold is not moved by a typed opening cost (OB-56's formula unchanged; OB-961: today's valuation rule stays).

import type { Route } from '../../kernel/src/index';
import { postJournal as postMapped, UnmappedKindError, MissingComponentError, UnbalancedJournalError } from '../../../packages/finance/src/posting';
import { postJournal, type JournalEntry, type PeriodState } from './index';
import type { StoredPostingMap } from './day-book';
import { stockPeriodAccounts } from './stock-period';
import { shopClock, type ShopCalendarOf } from '../../../packages/calendar/src/shop-clock';

export const OPENING_STOCK_COST_KIND = 'opening_stock_cost';
/** The SUGGESTED account the credit goes to (equity); the CA confirms it on the posting map. */
export const OPENING_ADJUSTMENT_ACCOUNT = 'opening_balance_adjustment';
/** What the books post: one approved line of one opening receipt. */
export const openingCostSourceId = (grnId: string, lineId: string): string => `opening-cost:${grnId}:${lineId}`;
/** One journal per approved line, ever. */
export const openingCostEntryId = (grnId: string, lineId: string): string => `opening-stock-cost:${grnId}:${lineId}`;

/** One approved typed opening cost, as the books read it. */
export interface ApprovedOpeningCost {
  readonly grnId: string;
  readonly receiptNumber: string;
  readonly lineId: string;
  readonly proposalId: string;
  readonly productId: string;
  readonly name?: string;
  /** Smallest steps (grams for kg). */
  readonly quantityMinor: number;
  readonly uom: string;
  /** The cost of ONE whole unit (per kg for a weighed item). */
  readonly unitCostMinor: number;
  /** The value the approval added to the stock (paise). */
  readonly valueMinor: number;
  readonly typedBy: string;
  readonly approvedBy: string;
  /** When the second person approved it. */
  readonly at: string;
}

export interface OpeningCostJournal extends JournalEntry {
  readonly openingStockCost: { readonly sourceId: string; readonly grnId: string; readonly lineId: string; readonly proposalId: string; readonly valueMinor: number; readonly belongsTo?: string };
}

export type OpeningCostWaitReason = 'posting_map_not_defined' | 'not_mapped' | 'inventory_account_differs' | 'missing_component' | 'unbalanced_journal' | 'not_posted';
export type OpeningCostBooking =
  | { readonly ok: true; readonly journal: OpeningCostJournal }
  | { readonly ok: false; readonly reason: OpeningCostWaitReason; readonly detail: string };

const rupees = (m: number): string => `${m < 0 ? '-' : ''}₹${(Math.abs(m) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const WEIGHED = new Set(['kg', 'l', 'ltr']);
const qtyWords = (q: number, uom: string): string => (WEIGHED.has(uom) ? `${(q / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${uom}` : `${q} ${uom}`);
const itemWords = (c: ApprovedOpeningCost): string => (c.name === undefined || c.name.trim() === '' ? c.productId : c.name);

/** The journal for one approved line — or why it waits, in words. Pure. */
export function openingCostBooking(input: {
  readonly cost: ApprovedOpeningCost;
  readonly map: StoredPostingMap | undefined;
  /** The approval's shop trading day (YYYY-MM-DD): the journal's date and, unless that month is closed, its period. */
  readonly shopDate: string;
  readonly periodStates: ReadonlyMap<string, PeriodState>;
  readonly nextOpenPeriod: string;
  readonly postedBy: string;
}): OpeningCostBooking {
  const { cost: c, map } = input;
  const what = `${itemWords(c)}'s typed opening cost (${rupees(c.valueMinor)})`;
  if (map === undefined) {
    return { ok: false, reason: 'posting_map_not_defined', detail: `Waiting for the accountant's posting rule: no posting map is defined yet, so ${what} is not in the books yet. Nothing is guessed.` };
  }
  const rule = map.rules.find((r) => r.kind === OPENING_STOCK_COST_KIND);
  if (rule === undefined) {
    return { ok: false, reason: 'not_mapped', detail: `Waiting for the accountant's posting rule: the posting map has no "${OPENING_STOCK_COST_KIND}" rule (which account the opening-balance adjustment goes to), so ${what} is not in the books yet. Nothing is guessed.` };
  }
  // The debit must be the account the month-end stock adjustment carries stock in — else cost of goods sold would move.
  const debit = rule.legs.find((l) => l.side === 'debit')?.account;
  const stockAccount = stockPeriodAccounts(map)?.inventory;
  if (stockAccount !== undefined && debit !== stockAccount) {
    return { ok: false, reason: 'inventory_account_differs', detail: `Waiting for the accountant: the "${OPENING_STOCK_COST_KIND}" rule debits ${debit ?? 'no account'}, but the month-end stock adjustment carries stock in ${stockAccount}. Posted as it stands, the month's cost of goods sold would move by ${rupees(c.valueMinor)}. The accountant makes the debit ${stockAccount}; ${what} is not in the books yet.` };
  }
  let mapped;
  try {
    mapped = postMapped({ id: openingCostSourceId(c.grnId, c.lineId), kind: OPENING_STOCK_COST_KIND, at: c.at, currency: 'INR', components: { amount: c.valueMinor } }, map);
  } catch (err) {
    const reason: OpeningCostWaitReason = err instanceof UnmappedKindError ? 'not_mapped' : err instanceof MissingComponentError ? 'missing_component' : err instanceof UnbalancedJournalError ? 'unbalanced_journal' : 'not_posted';
    return { ok: false, reason, detail: `The "${OPENING_STOCK_COST_KIND}" rule cannot post ${what}: ${err instanceof Error ? err.message : String(err)}. It is not in the books yet.` };
  }
  const belongsTo = input.shopDate.slice(0, 7);
  const closed = input.periodStates.get(belongsTo) === 'closed';
  const period = closed ? input.nextOpenPeriod : belongsTo;
  const journal: OpeningCostJournal = {
    entryId: openingCostEntryId(c.grnId, c.lineId), period, documentDate: input.shopDate,
    narrative: `Opening stock cost typed and approved (OB-963): ${itemWords(c)} [${c.productId}], ${qtyWords(c.quantityMinor, c.uom)} at ${rupees(c.unitCostMinor)} each = ${rupees(c.valueMinor)}, opening receipt ${c.receiptNumber} line ${c.lineId}; typed by ${c.typedBy}, approved by ${c.approvedBy}`
      + (closed ? ` (posted to ${period}: ${belongsTo} is closed)` : ''),
    lines: mapped.lines.map((l) => ({ accountCode: l.account, debitMinor: l.side === 'debit' ? l.amount.minor : 0, creditMinor: l.side === 'credit' ? l.amount.minor : 0 })),
    postedBy: input.postedBy,
    openingStockCost: { sourceId: openingCostSourceId(c.grnId, c.lineId), grnId: c.grnId, lineId: c.lineId, proposalId: c.proposalId, valueMinor: c.valueMinor, ...(closed ? { belongsTo } : {}) },
  };
  const gate = postJournal({ entry: journal, periodStates: input.periodStates, nextOpenPeriod: period });
  if (!gate.ok) return { ok: false, reason: 'not_posted', detail: `${what} is not in the books yet: ${gate.detail}` };
  return { ok: true, journal };
}

export interface OpeningCostBooksDeps {
  /** Every typed opening cost a second person approved (the OB-960 facts). */
  readonly approved: (tenantId: string) => Promise<readonly ApprovedOpeningCost[]> | readonly ApprovedOpeningCost[];
  readonly postingMap: (tenantId: string) => Promise<StoredPostingMap | undefined> | StoredPostingMap | undefined;
  readonly journals: (tenantId: string) => Promise<readonly JournalEntry[]>;
  readonly periodStates: (tenantId: string) => Promise<ReadonlyMap<string, PeriodState>> | ReadonlyMap<string, PeriodState>;
  readonly nextOpenPeriod: (tenantId: string) => Promise<string> | string;
  /** The finance posting path's append (idempotent on the entry id). */
  readonly appendJournal: (tenantId: string, j: JournalEntry) => Promise<void> | void;
  readonly calendar?: ShopCalendarOf;
  readonly now: () => string;
}

/** The posted journals for typed opening costs, by source. */
export const openingCostJournalsIn = (journals: readonly JournalEntry[]): readonly OpeningCostJournal[] =>
  journals.filter((j): j is OpeningCostJournal => 'openingStockCost' in j);

export function openingCostBooksRoutes(deps: OpeningCostBooksDeps): readonly Route[] {
  const clock = shopClock(deps.calendar);
  const position = async (t: string) => {
    const [approved, journals] = await Promise.all([deps.approved(t), deps.journals(t)]);
    const ours = openingCostJournalsIn(journals);
    const posted = new Set(ours.map((j) => j.openingStockCost.sourceId));
    return { approved, ours, posted, unposted: approved.filter((c) => !posted.has(openingCostSourceId(c.grnId, c.lineId))) };
  };
  const book = async (t: string, c: ApprovedOpeningCost, postedBy: string): Promise<OpeningCostBooking> => {
    const [map, states, next, shopDate] = await Promise.all([deps.postingMap(t), deps.periodStates(t), deps.nextOpenPeriod(t), clock.tradingDayOf(t, c.at)]);
    return openingCostBooking({ cost: c, map, shopDate, periodStates: states, nextOpenPeriod: next, postedBy });
  };
  return [
    {
      // Every approved typed opening cost: in the books or not, and why not (P-08).
      api: 'API-09', method: 'GET', path: '/v1/finance/opening-stock-costs',
      permission: 'finance.period.read',
      handler: async (ctx) => {
        const t = ctx.tenantId;
        const p = await position(t);
        const first = p.unposted[0];
        const waiting = first === undefined ? null : await book(t, first, ctx.userId);
        return {
          status: 200,
          body: {
            costs: p.approved.map((c) => ({ ...c, sourceId: openingCostSourceId(c.grnId, c.lineId), entryId: openingCostEntryId(c.grnId, c.lineId), posted: p.posted.has(openingCostSourceId(c.grnId, c.lineId)) })),
            unposted: p.unposted.map((c) => openingCostSourceId(c.grnId, c.lineId)),
            valueMinor: p.approved.reduce((s, c) => s + c.valueMinor, 0),
            postedValueMinor: p.ours.reduce((s, j) => s + j.openingStockCost.valueMinor, 0),
            // Why what waits is waiting (the same for each: the map) — null when nothing waits, or it would now post.
            waiting: waiting === null || waiting.ok ? null : waiting.detail,
            journals: p.ours,
            asAt: deps.now(),
          },
        };
      },
    },
    {
      // Put every approved typed opening cost the books do not hold yet in the books — once. Nothing to send.
      api: 'API-09', method: 'POST', path: '/v1/finance/opening-stock-costs/post',
      permission: 'finance.journal.post', idempotent: true,
      handler: async (ctx) => {
        const t = ctx.tenantId;
        const { unposted } = await position(t);
        const posted: OpeningCostJournal[] = [];
        const exceptions: { readonly sourceId: string; readonly kind: string; readonly reason: string; readonly detail: string }[] = [];
        for (const c of unposted) {
          const b = await book(t, c, ctx.userId);
          if (!b.ok) { exceptions.push({ sourceId: openingCostSourceId(c.grnId, c.lineId), kind: OPENING_STOCK_COST_KIND, reason: b.reason, detail: b.detail }); continue; }
          await deps.appendJournal(t, b.journal);
          posted.push(b.journal);
        }
        return { status: posted.length > 0 ? 201 : 200, body: { posted, exceptions, asAt: deps.now() } };
      },
    },
  ];
}
