// OB-960 (owner, 8 Dec 2026, in writing: "1 B") · D-184 — TYPING THE COST of opening stock that was loaded with its cost NOT
// KNOWN (OB-958 B: a Bpal Stock Report line with Qty above zero and Amount 0, booked through OB-509's own mechanism with the
// reason `no_cost_in_old_system`). TWO people: one types the cost, a DIFFERENT person approves or refuses it — the same
// pattern, and the same permission pair, as a receipt correction and a write-off (OB-873 · OB-872 · approval kinds
// `goods_receipt_correction` / `stock_write_off`: `inventory.movement.append` asks, ANOTHER holder of it approves; decided
// under OB-801 in OB-960 — no new role, nobody newly holds anything).
//
//   • "Type the cost" PROPOSES it: one append-only fact (`proposed`), audited. Nothing is valued; the row says "waiting for
//     approval by a second person". A cost of ₹0.00 or below is refused in words. One proposal waits per line at a time.
//   • A DIFFERENT person approves or refuses (a refusal needs a reason). The person who typed it is refused by name.
//   • On approval, in ONE append under the receipt's guard: the decision fact, the receipt's NEXT version (its `billCosts`
//     gains the line's cost with its own reason `typed_and_approved` — the resolution a matched supplier bill uses, OB-509),
//     and the value-only posting that brings those units into value (`StockCostAdjusted`, `costKnown`, once per receipt line —
//     the same id a bill match would take, so a line is never valued twice). The loaded line is NEVER overwritten (hard rule
//     #2): its captured cost stays the placeholder and its `costNotKnown` entry stays; the average buying cost and the stock
//     value follow the existing rule for a cost that became known (OB-509 · OB-39) — nothing new is invented here.
//   • OB-963 (owner, 8 Dec 2026, in writing: "books A"): the approval's write also carries the line's opening-stock journal
//     (Dr inventory / Cr opening-balance adjustment, through the accountant's posting map — `books`, worked out by
//     services/finance/src/opening-stock-cost-books.ts); unmapped, the journal waits and the answer says so in words.
//   • A refusal records why; nothing is valued and the line can be typed again.
//   • Two people deciding at once, or a proposal racing a decision: the receipt's guard lets one land and refuses the other
//     by name (hard rule #10) — never silent last-write-wins.
//
// Head office only: the store computer's office page reaches these routes in the person's own session, like a receipt
// correction (a lost link says nothing changed). No till depends on this (P-01).

import type { Route, RequestContext } from '../../kernel/src/index';
import { apiError, notFound, concurrentChange } from '../../kernel/src/index';
import { ConcurrencyConflictError } from '../../../packages/persistence/src/event-store';
import type { AuditEntry } from '../../../packages/audit/src/index';
import { valueAtCost } from '../../../packages/contracts/src/quantity';
import { assertLocationInScope, locationInScope, type LocationBranches } from './location-scope';
import { isOpeningReceipt, releasedUnitsOf, stillCostNotKnown, type BillCost, type BillCostPosting, type GrnRecord, type OrderLineCost } from './goods-receipt';

/** One append-only fact about a typed cost: the proposal, then at most one decision on it. */
export interface OpeningCostFact {
  readonly proposalId: string;
  readonly kind: 'proposed' | 'approved' | 'refused';
  readonly grnId: string;
  readonly lineId: string;
  readonly productId: string;
  /** The line's units the cost is put on (smallest steps — grams for kg). */
  readonly quantityMinor: number;
  readonly uom: string;
  /** The cost of ONE whole unit (per kg for a weighed item), as typed. */
  readonly unitCost: OrderLineCost;
  readonly valueMinor: number;
  /** Who did THIS step: the person who typed it (`proposed`), or the second person (`approved` / `refused`). */
  readonly by: string;
  readonly at: string;
  /** `approved` / `refused`: the person who typed it (copied from the proposal). */
  readonly proposedBy?: string;
  /** `refused` (required) / `approved` (optional): why. */
  readonly reason?: string;
}

/** OB-963: an approved typed cost as the books read it (the shape services/finance/src/opening-stock-cost-books.ts takes). */
export interface OpeningCostForBooks {
  readonly grnId: string;
  readonly receiptNumber: string;
  readonly lineId: string;
  readonly proposalId: string;
  readonly productId: string;
  readonly name?: string;
  readonly quantityMinor: number;
  readonly uom: string;
  readonly unitCostMinor: number;
  readonly valueMinor: number;
  readonly typedBy: string;
  readonly approvedBy: string;
  readonly at: string;
}
/** A finance journal, as this module passes it through untouched to the write. */
export interface OpeningCostJournalOut { readonly entryId: string; readonly period: string }
/** OB-963: where the approval's journal stands — written with the approval, or waiting (said in words, P-08). */
export type OpeningCostBooks =
  | { readonly state: 'posted'; readonly entryId: string; readonly period: string; readonly journal: OpeningCostJournalOut }
  | { readonly state: 'waiting'; readonly reason: string; readonly words: string };

/** The approved facts the books read, with each receipt's number and the item's name. Pure. */
export function approvedForBooks(facts: readonly OpeningCostFact[], receipts: readonly GrnRecord[], names: ReadonlyMap<string, string> = new Map()): readonly OpeningCostForBooks[] {
  const numberOf = new Map(receipts.map((r) => [r.grnId, r.documentNumber ?? r.number] as const));
  return facts.filter((f) => f.kind === 'approved').map((f) => forBooks(f, numberOf.get(f.grnId) ?? f.grnId, names.get(f.productId)));
}
const forBooks = (f: OpeningCostFact, receiptNumber: string, name: string | undefined): OpeningCostForBooks => ({
  grnId: f.grnId, receiptNumber, lineId: f.lineId, proposalId: f.proposalId, productId: f.productId, ...(name === undefined || name.trim() === '' ? {} : { name }),
  quantityMinor: f.quantityMinor, uom: f.uom, unitCostMinor: f.unitCost.minor, valueMinor: f.valueMinor, typedBy: f.proposedBy ?? '', approvedBy: f.by, at: f.at,
});

/** The guard every write about one receipt's typed costs holds (proposals and decisions; hard rule #10). */
export const openingCostGuardKey = (grnId: string): string => `opening-stock-cost:${grnId}`;
/** The pseudo invoice id a typed cost carries on the receipt and its posting — never a supplier bill. */
export const typedCostRef = (proposalId: string): string => `typed-cost:${proposalId}`;

export interface OpeningCostDeps {
  readonly now: () => string;
  readonly grn: (tenantId: string, grnId: string) => Promise<GrnRecord | undefined> | GrnRecord | undefined;
  readonly all: (tenantId: string) => Promise<readonly GrnRecord[]> | readonly GrnRecord[];
  readonly facts: (tenantId: string) => Promise<readonly OpeningCostFact[]> | readonly OpeningCostFact[];
  readonly guardVersion: (tenantId: string, key: string) => Promise<number> | number;
  /**
   * ONE append under the receipt's guard: the fact, and on an approval the receipt's next version and its value-only
   * postings. Throws `ConcurrencyConflictError` when the guard moved.
   */
  readonly commit: (
    tenantId: string, fact: OpeningCostFact, guard: { readonly key: string; readonly expectedVersion: number },
    valued?: { readonly record: GrnRecord; readonly postings: readonly BillCostPosting[]; readonly journal?: OpeningCostJournalOut },
  ) => Promise<void> | void;
  /**
   * OB-963 (owner, 8 Dec 2026, in writing: "books A"): the approval's opening-stock journal (Dr inventory / Cr the
   * opening-balance adjustment, through the accountant's posting map — services/finance/src/opening-stock-cost-books.ts),
   * worked out BEFORE the approval is written so it is appended in the same write; or why it waits (in words). Absent: the
   * books are not wired here (nothing is said about them).
   */
  readonly books?: (tenantId: string, approved: OpeningCostForBooks) => Promise<OpeningCostBooks> | OpeningCostBooks;
  /** The product master's names, so a row reads by name. */
  readonly productNames?: (tenantId: string) => Promise<ReadonlyMap<string, string>> | ReadonlyMap<string, string>;
  readonly locationBranches?: LocationBranches;
  readonly recordAudit?: (tenantId: string, entry: AuditEntry) => Promise<unknown> | void;
}

/** A line still waiting for its cost, as the office screen lists it. */
export interface OpeningCostRow {
  readonly grnId: string;
  readonly receiptNumber: string;
  readonly lineId: string;
  readonly productId: string;
  readonly name?: string;
  readonly warehouseId: string;
  readonly quantityMinor: number;
  readonly uom: string;
  /** `not_typed` — nobody typed it yet; `waiting` — typed, waiting for a second person; `refused` — the last one was refused. */
  readonly state: 'not_typed' | 'waiting' | 'refused';
  readonly waiting?: { readonly proposalId: string; readonly unitCost: OrderLineCost; readonly valueMinor: number; readonly proposedBy: string; readonly at: string; readonly byYou: boolean };
  readonly refused?: { readonly proposalId: string; readonly unitCost: OrderLineCost; readonly proposedBy: string; readonly by: string; readonly reason: string; readonly at: string };
}

/** A line whose typed cost a second person approved — kept visible (P-08), no longer waiting. */
export interface OpeningCostDone {
  readonly grnId: string;
  readonly receiptNumber: string;
  readonly lineId: string;
  readonly productId: string;
  readonly name?: string;
  readonly quantityMinor: number;
  readonly uom: string;
  readonly unitCost: OrderLineCost;
  readonly valueMinor: number;
  readonly proposedBy: string;
  readonly approvedBy: string;
  readonly at: string;
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const rupees = (m: number): string => `${m < 0 ? '-' : ''}₹${(Math.abs(m) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The opening lines a person may type a cost for: loaded with no cost in the old system, and not yet valued. */
function waitingLines(rec: GrnRecord) {
  if (!isOpeningReceipt(rec.grnId)) return [];
  return stillCostNotKnown(rec).filter((l) => l.because === 'no_cost_in_old_system');
}

/** Each proposal with its decision (if any), in the order typed. */
function proposalsOf(facts: readonly OpeningCostFact[]) {
  const out = new Map<string, { proposal: OpeningCostFact; decision?: OpeningCostFact }>();
  for (const f of facts) {
    if (f.kind === 'proposed') { if (!out.has(f.proposalId)) out.set(f.proposalId, { proposal: f }); continue; }
    const p = out.get(f.proposalId);
    if (p !== undefined && p.decision === undefined) p.decision = f;
  }
  return [...out.values()];
}

/** The office screen's list: every opening line still waiting for its cost (with where it stands), and the done ones. Pure. */
export function openingCostList(
  receipts: readonly GrnRecord[], facts: readonly OpeningCostFact[], viewer: string, names: ReadonlyMap<string, string> = new Map(),
): { readonly rows: readonly OpeningCostRow[]; readonly done: readonly OpeningCostDone[] } {
  const props = proposalsOf(facts);
  const named = (productId: string) => { const n = names.get(productId); return n === undefined || n.trim() === '' ? {} : { name: n }; };
  const rows: OpeningCostRow[] = [];
  const done: OpeningCostDone[] = [];
  const sorted = [...receipts].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.grnId.localeCompare(b.grnId));
  for (const rec of sorted) {
    if (!isOpeningReceipt(rec.grnId)) continue;
    const receiptNumber = rec.documentNumber ?? rec.number;
    for (const l of waitingLines(rec)) {
      const mine = props.filter((p) => p.proposal.grnId === rec.grnId && p.proposal.lineId === l.lineId);
      const open = mine.find((p) => p.decision === undefined);
      const last = mine.at(-1);
      const base = { grnId: rec.grnId, receiptNumber, lineId: l.lineId, productId: l.productId, ...named(l.productId), warehouseId: rec.warehouseId, quantityMinor: l.quantityMinor, uom: l.uom };
      if (open !== undefined) {
        const p = open.proposal;
        rows.push({ ...base, state: 'waiting', waiting: { proposalId: p.proposalId, unitCost: p.unitCost, valueMinor: p.valueMinor, proposedBy: p.by, at: p.at, byYou: p.by === viewer } });
      } else if (last?.decision?.kind === 'refused') {
        const d = last.decision;
        rows.push({ ...base, state: 'refused', refused: { proposalId: d.proposalId, unitCost: d.unitCost, proposedBy: last.proposal.by, by: d.by, reason: d.reason ?? '', at: d.at } });
      } else {
        rows.push({ ...base, state: 'not_typed' });
      }
    }
    for (const b of rec.billCosts ?? []) {
      if (b.because !== 'typed_and_approved') continue;
      done.push({
        grnId: rec.grnId, receiptNumber, lineId: b.lineId, productId: b.productId, ...named(b.productId), quantityMinor: b.quantityMinor,
        uom: rec.captured.lines.find((x) => x.lineId === b.lineId)?.uom ?? 'ea', unitCost: b.unitCost, valueMinor: b.valueMinor,
        proposedBy: b.typedBy ?? '', approvedBy: b.matchedBy, at: b.matchedAt,
      });
    }
  }
  return { rows, done };
}

const refuse = (status: number, code: string, whatHappened: string, nextSafeAction: string) =>
  apiError(status, { code, whatHappened, wasItSaved: 'not_saved', nextSafeAction });

export function openingCostRoutes(deps: OpeningCostDeps): readonly Route[] {
  const audit = async (ctx: RequestContext, action: string, f: OpeningCostFact, before: Record<string, string> | null, reason?: string, books?: string) => {
    await deps.recordAudit?.(ctx.tenantId, {
      actorId: ctx.userId, action, objectType: 'goods_receipt', objectId: f.grnId, at: f.at,
      origin: { tenantId: ctx.tenantId, branchId: ctx.branchId ?? null }, before,
      after: { proposalId: f.proposalId, step: f.kind, lineId: f.lineId, productId: f.productId, quantityMinor: String(f.quantityMinor), uom: f.uom, unitCostMinor: String(f.unitCost.minor), valueMinor: String(f.valueMinor), proposedBy: f.proposedBy ?? f.by, ...(books === undefined ? {} : { books }) },
      ...(reason === undefined || reason === '' ? {} : { reason }), correlationId: f.grnId,
    });
  };
  const commitOrSay = async (ctx: RequestContext, f: OpeningCostFact, version: number, valued?: { readonly record: GrnRecord; readonly postings: readonly BillCostPosting[] }) => {
    try {
      await deps.commit(ctx.tenantId, f, { key: openingCostGuardKey(f.grnId), expectedVersion: version }, valued);
    } catch (err) {
      if (err instanceof ConcurrencyConflictError) throw concurrentChange(`the opening stock cost of ${f.productId} (another person typed or decided a cost on this receipt a moment ago — look again)`);
      throw err;
    }
  };
  return [
    {
      // The office screen's list: every opening line loaded with its cost not known, where it stands, and the done ones.
      api: 'API-04', method: 'GET', path: '/v1/inventory/opening-stock-cost',
      permission: 'inventory.availability.read',
      handler: async (ctx) => {
        const [receipts, facts, names] = await Promise.all([deps.all(ctx.tenantId), deps.facts(ctx.tenantId), deps.productNames?.(ctx.tenantId)]);
        const mine: GrnRecord[] = [];
        for (const r of receipts) if (isOpeningReceipt(r.grnId) && await locationInScope(ctx, r.warehouseId, deps.locationBranches)) mine.push(r);
        const { rows, done } = openingCostList(mine, facts, ctx.userId, names ?? new Map());
        return { status: 200, body: { rows, done, asAt: deps.now() } };
      },
    },
    {
      // "Type the cost": { grnId, lineId, unitCostMinor } — the cost of one whole unit (per kg for a weighed item), in paise.
      api: 'API-04', method: 'POST', path: '/v1/inventory/opening-stock-cost/:proposalId',
      permission: 'inventory.movement.append', idempotent: true,
      handler: async (ctx) => {
        const proposalId = (ctx.params['proposalId'] ?? '').trim();
        const b = (ctx.body ?? {}) as Record<string, unknown>;
        const cost = b['unitCostMinor'];
        if (proposalId === '' || !isStr(b['grnId']) || !isStr(b['lineId']) || typeof cost !== 'number' || !Number.isSafeInteger(cost)) {
          throw refuse(400, 'not_readable_as_a_cost', 'A typed cost needs the receipt, its line and the cost of one unit in rupees and paise.', 'Type the cost of one unit (for example 32.50) and send it again. Nothing was changed.');
        }
        if (cost <= 0) {
          throw refuse(422, 'cost_must_be_above_zero', `A cost of ${rupees(cost)} was typed. A cost of ₹0.00 or below is never typed — stock with no cost stays "cost not known" (OB-958).`, 'Type what one unit really cost. Nothing was changed.');
        }
        const grnId = String(b['grnId']).trim();
        const lineId = String(b['lineId']).trim();
        const version = await deps.guardVersion(ctx.tenantId, openingCostGuardKey(grnId));
        const facts = await deps.facts(ctx.tenantId);
        const again = facts.find((f) => f.proposalId === proposalId && f.kind === 'proposed');
        if (again !== undefined) {
          if (again.grnId === grnId && again.lineId === lineId && again.unitCost.minor === cost && again.by === ctx.userId) return { status: 200, body: { proposal: again, alreadyRecorded: true } };
          throw refuse(409, 'proposal_already_recorded', `Typed cost ${proposalId} is already recorded — an id is used once.`, 'Type the cost again (a new one). Nothing was changed.');
        }
        const rec = await deps.grn(ctx.tenantId, grnId);
        if (rec === undefined) throw notFound(`goods receipt ${grnId}`);
        await assertLocationInScope(ctx, rec.warehouseId, deps.locationBranches);
        const line = rec.captured.lines.find((l) => l.lineId === lineId);
        if (line === undefined) throw notFound(`line ${lineId} on goods receipt ${rec.documentNumber ?? rec.number}`);
        const waiting = waitingLines(rec).find((l) => l.lineId === lineId);
        if (waiting === undefined) {
          throw refuse(409, 'not_waiting_for_a_typed_cost', `${line.productId} on ${rec.documentNumber ?? rec.number} is not opening stock waiting for its cost — only opening stock the old system held no cost for (OB-958) is costed here; a delivery's cost comes from its order or its supplier bill.`, 'Look at the list again. Nothing was changed.');
        }
        const open = proposalsOf(facts).find((p) => p.proposal.grnId === grnId && p.proposal.lineId === lineId && p.decision === undefined);
        if (open !== undefined) {
          throw refuse(409, 'cost_already_waiting', `${open.proposal.by} already typed ${rupees(open.proposal.unitCost.minor)} for ${line.productId}; it waits for a second person to approve or refuse it.`, 'Approve or refuse that one first (another person). Nothing was changed.');
        }
        const quantityMinor = line.sellableMinor + releasedUnitsOf(rec, line);
        const unitCost: OrderLineCost = { minor: cost, currency: line.unitCost.currency };
        const fact: OpeningCostFact = {
          proposalId, kind: 'proposed', grnId, lineId, productId: line.productId, quantityMinor, uom: line.uom, unitCost,
          valueMinor: valueAtCost(quantityMinor, line.uom, unitCost), by: ctx.userId, at: deps.now(),
        };
        await commitOrSay(ctx, fact, version);
        await audit(ctx, 'opening_stock.cost.propose', fact, { lineId, cost: 'not_known' });
        return { status: 201, body: { proposal: fact } };
      },
    },
    {
      // The SECOND person: { decision: 'approve' | 'refuse', reason } — never the person who typed it.
      api: 'API-04', method: 'POST', path: '/v1/inventory/opening-stock-cost/:proposalId/decision',
      permission: 'inventory.movement.append', idempotent: true,
      handler: async (ctx) => {
        const proposalId = (ctx.params['proposalId'] ?? '').trim();
        const b = (ctx.body ?? {}) as Record<string, unknown>;
        const decision = b['decision'];
        if (decision !== 'approve' && decision !== 'refuse') {
          throw refuse(400, 'not_readable_as_a_decision', 'A decision on a typed cost is "approve" or "refuse".', 'Press Approve or Refuse. Nothing was changed.');
        }
        const reason = isStr(b['reason']) ? b['reason'].trim() : '';
        const before = (await deps.facts(ctx.tenantId)).find((f) => f.proposalId === proposalId && f.kind === 'proposed');
        if (before === undefined) throw notFound(`typed cost ${proposalId}`);
        const version = await deps.guardVersion(ctx.tenantId, openingCostGuardKey(before.grnId));
        const entry = proposalsOf(await deps.facts(ctx.tenantId)).find((p) => p.proposal.proposalId === proposalId)!;
        const p = entry.proposal;
        const kind = decision === 'approve' ? 'approved' as const : 'refused' as const;
        if (entry.decision !== undefined) {
          if (entry.decision.kind === kind && entry.decision.by === ctx.userId) return { status: 200, body: { decision: entry.decision, alreadyDecided: true } };
          throw refuse(409, 'already_decided', `${entry.decision.by} already ${entry.decision.kind} the cost ${p.by} typed for ${p.productId} (${rupees(p.unitCost.minor)}) at ${entry.decision.at}; a different decision now would be a second truth.`, 'Look at the list again. Nothing was changed.');
        }
        if (p.by === ctx.userId) {
          throw refuse(403, 'self_approval', `${ctx.userId} typed this cost (${rupees(p.unitCost.minor)} for ${p.productId}), so another person who handles stock approves or refuses it — never the person who typed it.`, 'Ask another person to approve or refuse it. Nothing was changed.');
        }
        if (kind === 'refused' && reason === '') {
          throw refuse(422, 'reason_required', 'A refused cost needs a reason — what is wrong with it.', 'Write why, and press Refuse again. Nothing was changed.');
        }
        const rec = await deps.grn(ctx.tenantId, p.grnId);
        if (rec === undefined) throw notFound(`goods receipt ${p.grnId}`);
        await assertLocationInScope(ctx, rec.warehouseId, deps.locationBranches);
        const at = deps.now();
        const fact: OpeningCostFact = { ...p, kind, by: ctx.userId, at, proposedBy: p.by, ...(reason === '' ? {} : { reason }) };
        if (kind === 'refused') {
          await commitOrSay(ctx, fact, version);
          await audit(ctx, 'opening_stock.cost.refuse', fact, { proposalId, state: 'waiting' }, reason);
          return { status: 200, body: { decision: fact } };
        }
        const line = rec.captured.lines.find((l) => l.lineId === p.lineId);
        if (line === undefined || !waitingLines(rec).some((l) => l.lineId === p.lineId)) {
          throw refuse(409, 'not_waiting_for_a_typed_cost', `${p.productId} on ${rec.documentNumber ?? rec.number} already has its cost — nothing is valued twice.`, 'Look at the list again. Nothing was changed.');
        }
        // OB-509's resolution, as a matched bill makes it: the units in stock from the line, once, at the approved cost.
        const quantityMinor = line.sellableMinor + releasedUnitsOf(rec, line);
        const valueMinor = valueAtCost(quantityMinor, line.uom, p.unitCost);
        const ref = typedCostRef(proposalId);
        const cost: BillCost = {
          lineId: p.lineId, productId: p.productId, invoiceId: ref, unitCost: p.unitCost, quantityMinor, valueMinor,
          matchedBy: ctx.userId, matchedAt: at, because: 'typed_and_approved', typedBy: p.by,
        };
        const record: GrnRecord = { ...rec, billCosts: [...(rec.billCosts ?? []), cost] };
        const postings: BillCostPosting[] = quantityMinor > 0
          ? [{ lineId: p.lineId, productId: p.productId, locationId: rec.warehouseId, quantityMinor, uom: line.uom, valueMinor, invoiceId: ref, poId: rec.poId }]
          : [];
        const approved: OpeningCostFact = { ...fact, quantityMinor, valueMinor };
        // OB-963 "A": the opening-stock journal goes in the SAME write as the approval (once per line), or waits in words.
        const names = deps.books === undefined ? undefined : await deps.productNames?.(ctx.tenantId);
        const books = deps.books === undefined ? undefined : await deps.books(ctx.tenantId, forBooks(approved, rec.documentNumber ?? rec.number, names?.get(p.productId)));
        await commitOrSay(ctx, approved, version, { record, postings, ...(books?.state === 'posted' ? { journal: books.journal } : {}) });
        await audit(ctx, 'opening_stock.cost.approve', approved, { proposalId, state: 'waiting', cost: 'not_known' }, reason,
          books === undefined ? undefined : books.state === 'posted' ? `posted ${books.entryId}` : `waiting ${books.reason}`);
        const said = books === undefined ? {} : { books: books.state === 'posted' ? { state: 'posted', entryId: books.entryId, period: books.period } : { state: 'waiting', reason: books.reason, words: books.words } };
        return { status: 200, body: { decision: approved, ...said } };
      },
    },
  ];
}
