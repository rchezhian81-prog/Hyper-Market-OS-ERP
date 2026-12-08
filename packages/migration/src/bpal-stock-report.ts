// OB-940 (owner, 2 Dec 2026, in writing: "opening stock A") · D-165 · MG-05 · MG-06 · M30 — the opening stock from the old
// ERP's (Bpal's) Stock Report, read on the store PC's Import page. Pure and tested: no I/O, no clock.
//
// The report (Stock Report → Stock Summary → Product Summary, exported to Excel on the evening the side-by-side run starts,
// after the last bill) opens with the shop's name, a From Date and a To Date (day first), then one row per item AND price:
//
//   Item Id · Item Name · MRP · Selling · Qty · Amount · Mrp Value · Selling Value
//
// and a total row at the bottom. The same Item Id may be on two rows (stock held at two prices at once — 1033 at MRP 210 /
// selling 185 and again at MRP 210 / selling 190). "Amount" is the value AT COST (Qty × cost): 1008, Qty 23, Amount
// 2,021.71 → 87.90 each. Numbers may carry Indian grouping (1,10,57,948.54).
//
//   readStockReport     the sheet's rows → each line read, or REFUSED with its reason (never dropped, P-08)
//   matchOpeningStock   the lines + the import's items → each line's place: in a load, ready to go with its item, waiting
//                       for its item's gaps, or SET ASIDE with its reason (hard rule #10: never a silent drop)
//   exactCost           MONEY: the line's value is kept to the paisa. A cost per unit that does not divide into whole paise
//                       is carried as "this much for so many units" (OB-46 A, the case-cost rule the receipts already use),
//                       never rounded away; the per-unit figure is SHOWN rounded and the difference said in words.
//   openingStockFile    the lines going into a load → the slice's opening-stock.csv (sealed, staged, accepted, loaded)
//   openingStockSummary the counts, quantity per unit and value — and the report's own total row against them.
//
// OB-958 (owner, 8 Dec 2026, in writing: "My answer is B: load the quantity with its cost 'not known' until a person types
// it. Never load it at zero cost.") — changes OB-944 A. A line with Qty above zero and an Amount of exactly 0 (Bpal holds no
// cost for it) is READ as a line whose cost is NOT KNOWN (`costNotKnown`): its quantity loads, its cost is never 0, never
// guessed, never the MRP or the selling price. It goes in through the opening receipt as a cost-not-known line (OB-509's
// mechanism: the stock is UNVALUED, left out of every value and average, and said). A NEGATIVE Amount is not "no cost": it
// stays set aside (decided under OB-801).
//
// Each line becomes ONE opening stock line of the opening goods receipt (load.ts — append-only, hard rule #2), at the store's
// own location, in the item's unit (kg items in kg). Two lines of one item stay two lines, each carrying its MRP on the
// receipt line (the receipt's printed-MRP mechanism: an MRP that differs from the item's master MRP is flagged for the
// buyer to review, M07-FR-02) — no new pricing feature.

import { purchaseDay } from './bpal-slice';
import { minorPerUnitOf } from '../../contracts/src/quantity';
import type { ResolvedItem } from './old-system-import';

// ── reading numbers as the export writes them ───────────────────────────────────────────────────────────────────────

/** "1,10,57,948.54", "₹ 2,021.71", "2021.7100000000001" → paise; undefined when it is not an amount to the paisa. */
export function amountToPaise(raw: string): number | undefined {
  const t = raw.replace(/[₹,\s]/g, '').replace(/^Rs\.?/i, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return undefined;
  const x = Number(t) * 100;
  const p = Math.round(x);
  // Excel's float noise (2021.7100000000001) is the same amount; a third real decimal (12.345) is not paise.
  return Math.abs(x - p) < 1e-4 && Number.isSafeInteger(p) ? p : undefined;
}

/** "23", "12.345", "1,250" → the quantity in thousandths (23 000, 12 345); undefined beyond three decimals or not a number. */
export function quantityToMilli(raw: string): number | undefined {
  const t = raw.replace(/[,\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return undefined;
  const x = Number(t) * 1000;
  const m = Math.round(x);
  return Math.abs(x - m) < 1e-3 && Number.isSafeInteger(m) ? m : undefined;
}

/** Thousandths → the quantity as people write it: 23000 → "23", 12345 → "12.345", 500 → "0.5". */
export const milliText = (m: number): string => {
  const neg = m < 0; const a = Math.abs(m);
  const whole = Math.floor(a / 1000); const frac = String(a % 1000).padStart(3, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${whole}${frac === '' ? '' : `.${frac}`}`;
};

/** Paise → rupees with Indian grouping: 1105794854 → "₹1,10,57,948.54". */
export function rupeesText(paise: number): string {
  const neg = paise < 0; const a = Math.abs(paise);
  const whole = String(Math.floor(a / 100)); const frac = String(a % 100).padStart(2, '0');
  const last3 = whole.slice(-3); const rest = whole.slice(0, -3);
  const grouped = rest === '' ? last3 : `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`;
  return `${neg ? '-' : ''}₹${grouped}.${frac}`;
}

// ── the report → its lines ──────────────────────────────────────────────────────────────────────────────────────────

const norm = (h: string): string => h.toLowerCase().replace(/[\s_.-]/g, '');
const COLUMNS = { itemId: ['itemid', 'itemcode'], name: ['itemname', 'name'], mrp: ['mrp'], sell: ['selling', 'sellingprice', 'sellingrate'], qty: ['qty', 'quantity', 'stockqty'], amount: ['amount', 'costvalue'] } as const;
const NEEDED: readonly (keyof typeof COLUMNS)[] = ['itemId', 'qty', 'amount', 'mrp', 'sell'];

/** Is this the Stock Report (Product Summary)? Its columns, case and spaces ignored: Item Id, Qty, Amount, MRP, Selling. */
export function isStockReportHeader(headers: readonly string[]): boolean {
  const have = new Set(headers.map(norm));
  return NEEDED.every((k) => COLUMNS[k].some((n) => have.has(n))) && !have.has('purcdate') && !have.has('purchasedate');
}

/** Why a line of the report is not opening stock — each in plain words, kept and shown (P-08). */
export type StockRefusalCode = 'no_item_id' | 'qty_unreadable' | 'qty_not_above_zero' | 'amount_without_qty' | 'amount_unreadable' | 'amount_not_above_zero' | 'mrp_unreadable' | 'selling_unreadable';

export interface StockReportLine {
  /** The row number as Excel shows it. */
  readonly line: number;
  readonly itemId: string;
  readonly name: string;
  readonly mrpMinor?: number;
  readonly sellMinor?: number;
  /** The quantity × 1000 (whole thousandths), above zero. */
  readonly qtyMilli: number;
  /** The value at cost the report gives (its "Amount"), in paise, above zero — or 0 when `costNotKnown` (OB-958). */
  readonly amountMinor: number;
  /** OB-958 B: Bpal's Amount is 0 — the cost is NOT KNOWN (never zero); the quantity loads unvalued until a person types it. */
  readonly costNotKnown?: true;
}

export interface StockReportRefusal {
  readonly line: number;
  readonly itemId: string;
  readonly name: string;
  readonly code: StockRefusalCode;
  readonly reason: string;
  /** The amount when it could be read — so the report's total can still be explained. */
  readonly amountMinor?: number;
  /** OB-950: the Qty when it could be read (zero and negative ones too) — so the total row's Qty can be agreed with. */
  readonly qtyMilli?: number;
}

export interface StockReportTotal {
  readonly line: number;
  readonly items?: number;
  readonly qtyMilli?: number;
  readonly amountMinor?: number;
}

export interface StockReport {
  /** The report's To Date — the day the stock is "as at". */
  readonly asAt?: string;
  readonly fromDate?: string;
  readonly lines: readonly StockReportLine[];
  readonly refused: readonly StockReportRefusal[];
  readonly total?: StockReportTotal;
  /** A problem with the file itself — then nothing of it is taken. */
  readonly problems: readonly string[];
}

/** The date in a header cell ("To Date : 02/12/2026", "To Date", "02-12-2026", an Excel day number), day first. */
function dateAfter(grid: readonly (readonly string[])[], at: number, label: RegExp): string | undefined {
  for (let r = 0; r < at; r += 1) {
    const row = grid[r] ?? [];
    for (let c = 0; c < row.length; c += 1) {
      const cellText = (row[c] ?? '').trim();
      const m = label.exec(cellText);
      if (m === null) continue;
      // The date in the same cell after the label, or in the next cells of the row.
      const tail = cellText.slice(m.index + m[0].length).replace(/^\s*[:-]?\s*/, '');
      const inCell = /^(\S+)/.exec(tail)?.[1];
      if (inCell !== undefined) { const d = purchaseDay(inCell); if (d !== undefined) return d; }
      for (let k = c + 1; k < row.length; k += 1) {
        const t = (row[k] ?? '').trim().replace(/^[:-]\s*/, '');
        if (t === '') continue;
        const d = purchaseDay(t.split(/\s+/)[0] ?? '');
        if (d !== undefined) return d;
        if (/date/i.test(t)) break;
      }
    }
  }
  return undefined;
}

/**
 * Read the Stock Report's first sheet (its rows of cell text, as `readXlsxGrid` gives them). The header is the first row
 * holding "Item Id"; the From and To Date are read from the rows above it. Every line under it is read on its own: a good
 * line is kept, a bad one is REFUSED with its reason (never dropped); the last row, when it is the report's total, is kept
 * as the total to agree with.
 */
export function readStockReport(grid: readonly (readonly string[])[]): StockReport {
  const at = grid.findIndex((r) => r.some((c) => COLUMNS.itemId.includes(norm(c) as 'itemid')));
  if (at < 0) return { lines: [], refused: [], problems: ['no header row with "Item Id" — is this the Stock Report (Stock Summary → Product Summary)?'] };
  const head = (grid[at] ?? []).map((h) => norm(h));
  const col = (k: keyof typeof COLUMNS): number => head.findIndex((h) => (COLUMNS[k] as readonly string[]).includes(h));
  const problems: string[] = [];
  const missing = NEEDED.filter((k) => col(k) < 0);
  if (missing.length > 0) problems.push(`the Stock Report has no column for ${missing.join(', ')} (its columns are: ${(grid[at] ?? []).filter((h) => h.trim() !== '').join(', ')})`);
  const asAt = dateAfter(grid, at, /to\s*date/i);
  const fromDate = dateAfter(grid, at, /from\s*date/i);
  if (asAt === undefined) problems.push('the report\'s To Date could not be read above its columns — export it again with the From and To Date shown (the stock is "as at" the To Date; a date is never guessed)');
  if (problems.length > 0) return { ...(asAt === undefined ? {} : { asAt }), ...(fromDate === undefined ? {} : { fromDate }), lines: [], refused: [], problems };

  const cellAt = (row: readonly string[], k: keyof typeof COLUMNS): string => { const i = col(k); return i < 0 ? '' : (row[i] ?? '').trim(); };
  const rows = grid.map((r, i) => ({ r, line: i + 1 })).slice(at + 1).filter(({ r }) => r.some((c) => (c ?? '').trim() !== ''));
  // The total row: the LAST row, when it names no item (or says "total").
  let total: StockReportTotal | undefined;
  const last = rows.at(-1);
  if (last !== undefined) {
    const id = cellAt(last.r, 'itemId'); const name = cellAt(last.r, 'name');
    if (id === '' || name === '' || /total/i.test(id) || /total/i.test(name)) {
      const countFrom = /total/i.test(name) ? name : /total/i.test(id) ? id : /^\d+$/.test(id) && name === '' ? id : '';
      const count = /(\d+)/.exec(countFrom)?.[1];
      const q = quantityToMilli(cellAt(last.r, 'qty')); const a = amountToPaise(cellAt(last.r, 'amount'));
      total = { line: last.line, ...(count === undefined ? {} : { items: Number(count) }), ...(q === undefined ? {} : { qtyMilli: q }), ...(a === undefined ? {} : { amountMinor: a }) };
      rows.pop();
    }
  }

  const lines: StockReportLine[] = [];
  const refused: StockReportRefusal[] = [];
  for (const { r, line } of rows) {
    const itemId = cellAt(r, 'itemId'); const name = cellAt(r, 'name');
    const qtyText = cellAt(r, 'qty'); const amountText = cellAt(r, 'amount');
    const amount = amountText === '' ? undefined : amountToPaise(amountText);
    const qtyRead = qtyText === '' ? undefined : quantityToMilli(qtyText);
    const refuse = (code: StockRefusalCode, reason: string): void => { refused.push({ line, itemId, name, code, reason, ...(amount === undefined ? {} : { amountMinor: amount }), ...(qtyRead === undefined ? {} : { qtyMilli: qtyRead }) }); };
    if (itemId === '') { refuse('no_item_id', `line ${line} names no Item Id, so no item can take its stock`); continue; }
    if (qtyText === '' && amountText !== '') { refuse('amount_without_qty', `the report gives an Amount (${amountText}) but no Qty — a value with no quantity is not stock`); continue; }
    const qty = quantityToMilli(qtyText);
    if (qty === undefined) { refuse('qty_unreadable', `the Qty "${qtyText}" could not be read as a number (at most three decimals)`); continue; }
    if (qty <= 0) { refuse('qty_not_above_zero', `the Qty is ${milliText(qty)} — only stock above zero opens; a zero or negative figure is for the old ERP to correct (MG-04)`); continue; }
    if (amount === undefined) { refuse('amount_unreadable', `the Amount "${amountText}" could not be read as rupees and paise — the value is never guessed`); continue; }
    // OB-958 B: an Amount of exactly 0 is "no cost in Bpal" — the line loads with its cost NOT KNOWN (never as zero). A negative
    // Amount is not "no cost" (decided under OB-801): it stays set aside for the old ERP to correct.
    if (amount < 0) { refuse('amount_not_above_zero', `the Amount is ${rupeesText(amount)} — a negative value at cost is for the old ERP to correct; it is never loaded`); continue; }
    const noCost = amount === 0;
    const mrpText = cellAt(r, 'mrp'); const sellText = cellAt(r, 'sell');
    const mrp = mrpText === '' ? undefined : amountToPaise(mrpText);
    if (mrpText !== '' && (mrp === undefined || mrp <= 0)) { refuse('mrp_unreadable', `the MRP "${mrpText}" could not be read as rupees and paise above zero`); continue; }
    const sell = sellText === '' ? undefined : amountToPaise(sellText);
    if (sellText !== '' && (sell === undefined || sell < 0)) { refuse('selling_unreadable', `the Selling "${sellText}" could not be read as rupees and paise`); continue; }
    lines.push({ line, itemId, name, ...(mrp === undefined ? {} : { mrpMinor: mrp }), ...(sell === undefined ? {} : { sellMinor: sell }), qtyMilli: qty, amountMinor: amount, ...(noCost ? { costNotKnown: true as const } : {}) });
  }
  return { asAt: asAt!, ...(fromDate === undefined ? {} : { fromDate }), lines, refused, ...(total === undefined ? {} : { total }), problems: [] };
}

// ── money: the line's value, exactly ────────────────────────────────────────────────────────────────────────────────

const gcd = (a: number, b: number): number => { let x = Math.abs(a); let y = Math.abs(b); while (y !== 0) { [x, y] = [y, x % y]; } return x; };
/** Smallest steps in one whole unit: 1000 for kg (grams) and litres, 1 for pieces — the receipts' own rule (OB-31). */
const scaleOf = (uom: string): number => minorPerUnitOf(uom);

/**
 * The cost basis that carries `valueMinor` for `quantityMinor` (pieces, or grams for kg) EXACTLY: `minor` paise per `per`
 * whole units (OB-46 A). valueAtCost(quantityMinor, uom, cost) === valueMinor, always. `per` is absent when the cost per
 * unit is whole paise.
 */
export function exactCost(valueMinor: number, quantityMinor: number, uom: string): { readonly minor: number; readonly per?: number } {
  const num = valueMinor * scaleOf(uom);
  const g = gcd(num, quantityMinor);
  const minor = num / g; const per = quantityMinor / g;
  if (!Number.isSafeInteger(minor) || !Number.isSafeInteger(per)) throw new Error(`the cost of ${valueMinor} paise for ${quantityMinor} cannot be carried exactly`);
  return per === 1 ? { minor } : { minor, per };
}

/** The cost per whole unit, SHOWN rounded to the paisa (half up), and what the rounding hides, said in words. */
export function costEach(valueMinor: number, quantityMinor: number, uom: string): { readonly eachMinor: number; readonly exact: boolean; readonly words?: string } {
  const scale = scaleOf(uom);
  const n = valueMinor * scale;
  const eachMinor = Math.floor((2 * n + quantityMinor) / (2 * quantityMinor));
  if (n % quantityMinor === 0) return { eachMinor, exact: true };
  const shownTotal = Math.floor((2 * eachMinor * quantityMinor + scale) / (2 * scale));
  const diff = valueMinor - shownTotal;
  const unit = uom === 'kg' ? 'kg' : 'piece';
  const qty = milliText(uom === 'kg' ? quantityMinor : quantityMinor * 1000);
  const words = diff === 0
    ? `cost ${rupeesText(eachMinor)} a ${unit} is shown rounded; the report's ${rupeesText(valueMinor)} for ${qty} is kept exactly`
    : `cost ${rupeesText(eachMinor)} a ${unit} is shown rounded: ${qty} × ${rupeesText(eachMinor)} = ${rupeesText(shownTotal)}, but the report says ${rupeesText(valueMinor)} — the receipt keeps ${rupeesText(valueMinor)} exactly (${Math.abs(diff)} paise ${diff > 0 ? 'more' : 'less'} than the rounded figure), nothing is lost or added`;
  return { eachMinor, exact: false, words };
}

// ── the lines + the import's items → each line's place ─────────────────────────────────────────────────────────────

export type StockStatus = 'loaded' | 'ready' | 'waiting' | 'set_aside';
export type StockAsideCode = StockRefusalCode | 'not_in_the_reports' | 'left_out_of_the_load' | 'set_up_elsewhere' | 'part_quantity_in_pieces' | 'kg_beyond_grams' | 'item_waiting';

export interface OpeningStockLine {
  readonly line: number;
  readonly itemId: string;
  readonly name: string;
  readonly status: StockStatus;
  /** Why it is waiting or set aside (empty when it loads) — plain words, also in the downloads. */
  readonly reason: string;
  readonly code?: StockAsideCode;
  readonly mrpMinor?: number;
  readonly sellMinor?: number;
  readonly qtyMilli?: number;
  readonly amountMinor?: number;
  /** Once the item is known: its unit, the quantity in the ledger's minor units, the exact cost and the cost each shown. */
  readonly uom?: 'kg' | 'pcs';
  readonly quantityMinor?: number;
  readonly cost?: { readonly minor: number; readonly per?: number };
  readonly eachMinor?: number;
  readonly roundingWords?: string;
  /** OB-958 B: the cost is NOT KNOWN (Bpal's Amount is 0) — no `cost`, no `eachMinor`; it loads unvalued, never at zero. */
  readonly costNotKnown?: true;
}

/**
 * Each line's place against the import as it stands now (it changes as gaps are fixed). An item that is loaded took its
 * stock lines with it; a ready item takes them in the next load; an item with gaps keeps them waiting. Set aside — each
 * with its reason, never dropped: a line the report could not give, an item that is in none of the three item reports, an
 * item left out of the load, goods set up on the Products page (tobacco, medicines, gold), a part quantity of an item sold
 * in pieces, a kg quantity finer than a gram.
 */
export function matchOpeningStock(report: Pick<StockReport, 'lines' | 'refused'>, items: readonly ResolvedItem[]): OpeningStockLine[] {
  const byId = new Map(items.map((i) => [i.itemId, i] as const));
  const out: OpeningStockLine[] = [];
  for (const r of report.refused) out.push({ line: r.line, itemId: r.itemId, name: r.name, status: 'set_aside', code: r.code, reason: r.reason, ...(r.amountMinor === undefined ? {} : { amountMinor: r.amountMinor }) });
  for (const l of report.lines) {
    const base = { line: l.line, itemId: l.itemId, name: l.name, qtyMilli: l.qtyMilli, amountMinor: l.amountMinor, ...(l.mrpMinor === undefined ? {} : { mrpMinor: l.mrpMinor }), ...(l.sellMinor === undefined ? {} : { sellMinor: l.sellMinor }), ...(l.costNotKnown === true ? { costNotKnown: true as const } : {}) };
    const aside = (code: StockAsideCode, reason: string): void => { out.push({ ...base, status: 'set_aside', code, reason }); };
    const it = byId.get(l.itemId);
    if (it === undefined) { aside('not_in_the_reports', `item ${l.itemId} is not in the barcode (EANCODE), HSN or purchase report, so it is not in this load — its stock is not loaded`); continue; }
    if (it.excluded) { aside('left_out_of_the_load', `item ${l.itemId} is left out of the load, so its stock is not loaded (take the item back in to load its stock)`); continue; }
    if (it.gaps.some((g) => g.kind === 'setup')) { aside('set_up_elsewhere', `item ${l.itemId} is set up on the Products page (tobacco, medicines or gold are never loaded from the old system), so its stock is not loaded from here either`); continue; }
    const uom: 'kg' | 'pcs' = it.soldAs === 'loose_kg' ? 'kg' : 'pcs';
    const part = uom === 'pcs' && l.qtyMilli % 1000 !== 0;
    // An item still with gaps keeps its stock waiting — a part quantity may only mean it is sold loose, which is one of its fixes.
    if (!it.loaded && it.gaps.length > 0 && part) {
      out.push({ ...base, status: 'waiting', code: 'item_waiting', reason: `waits for item ${l.itemId}: ${it.gaps.length} gap(s) to fix on this page — its stock loads with it (its Qty ${milliText(l.qtyMilli)} is a part: if it is sold loose by weight, mark it "Sold loose")` });
      continue;
    }
    if (part) { aside('part_quantity_in_pieces', `the Qty ${milliText(l.qtyMilli)} is a part, but item ${l.itemId} is sold in pieces — if it is sold loose by weight, mark it "Sold loose" (by weight); otherwise correct the count in the old ERP`); continue; }
    const quantityMinor = uom === 'kg' ? l.qtyMilli : l.qtyMilli / 1000;
    // OB-958 B: a cost not known carries NO cost at all — never exactCost(0, …), never a guess.
    const each = l.costNotKnown === true ? undefined : costEach(l.amountMinor, quantityMinor, uom);
    const priced = l.costNotKnown === true || each === undefined
      ? { ...base, uom, quantityMinor }
      : { ...base, uom, quantityMinor, cost: exactCost(l.amountMinor, quantityMinor, uom), eachMinor: each.eachMinor, ...(each.words === undefined ? {} : { roundingWords: each.words }) };
    if (it.loaded) { out.push({ ...priced, status: 'loaded', reason: '' }); continue; }
    if (it.gaps.length > 0) { out.push({ ...priced, status: 'waiting', code: 'item_waiting', reason: `waits for item ${l.itemId}: ${it.gaps.length} gap(s) to fix on this page — its stock loads with it` }); continue; }
    out.push({ ...priced, status: 'ready', reason: '' });
  }
  return out.sort((a, b) => a.line - b.line);
}

// ── into a load ─────────────────────────────────────────────────────────────────────────────────────────────────────

const csvCell = (v: string): string => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const paise = (p: number): string => (p / 100).toFixed(2);

/**
 * The opening stock lines going into a load → the slice's opening-stock.csv (one row per report line). OB-958: a line whose
 * cost is not known has its value BLANK and `cost_not_known` "yes" — never a value of 0.
 */
export function openingStockFile(lines: readonly OpeningStockLine[], asAt: string): string {
  const header = ['item_code', 'quantity', 'uom', 'value', 'mrp', 'selling_price', 'report_line', 'as_at', 'cost_not_known'];
  const rows = lines.map((l) => [l.itemId, milliText(l.qtyMilli!), l.uom!, l.costNotKnown === true ? '' : paise(l.amountMinor!), l.mrpMinor === undefined ? '' : paise(l.mrpMinor), l.sellMinor === undefined ? '' : paise(l.sellMinor), String(l.line), asAt, l.costNotKnown === true ? 'yes' : '']);
  return [header.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n') + '\r\n';
}

// ── the figures a person reads ─────────────────────────────────────────────────────────────────────────────────────

export interface StockFigures {
  readonly lines: number;
  /** Pieces (whole), kilograms (in grams), and — for lines whose item is not known — the report's own quantity in thousandths. */
  readonly pcs: number;
  readonly kgGrams: number;
  readonly otherMilli: number;
  /** The value of the lines whose cost is known — a line with its cost not known adds nothing (it is not zero, it is unknown). */
  readonly valueMinor: number;
  /** OB-958 B: how many of these lines have their cost NOT KNOWN (not in `valueMinor`). */
  readonly costNotKnown: number;
}

export interface OpeningStockSummary {
  readonly asAt?: string;
  readonly byStatus: Readonly<Record<StockStatus, StockFigures>>;
  /** Every line of the report (refused ones included). */
  readonly lines: number;
  /** The value of every line whose Amount could be read; and how many could not be read. */
  readonly readValueMinor: number;
  readonly unreadAmounts: number;
  /** Lines whose cost each is shown rounded (the line's value is kept exactly all the same). */
  readonly roundedLines: number;
  readonly reportTotal?: StockReportTotal;
  /** True / false against the report's total row; absent when the report has none. */
  readonly agrees?: boolean;
  readonly differenceMinor?: number;
  /**
   * OB-950: the Qty of every line whose Qty could be read (refused ones too — Bpal's total row counts them), how many could
   * not be read, and the agreement with the total row's Qty — absent when the total row gives no Qty or the report's lines
   * were not given.
   */
  readonly readQtyMilli?: number;
  readonly unreadQtys?: number;
  readonly qtyAgrees?: boolean;
  readonly qtyDifferenceMilli?: number;
  /** The agreement in plain words. */
  readonly words: string;
}

export function figuresOf(lines: readonly OpeningStockLine[]): StockFigures {
  let pcs = 0; let kgGrams = 0; let otherMilli = 0; let valueMinor = 0; let costNotKnown = 0;
  for (const l of lines) {
    if (l.uom === 'pcs') pcs += l.quantityMinor!; else if (l.uom === 'kg') kgGrams += l.quantityMinor!; else otherMilli += l.qtyMilli ?? 0;
    if (l.costNotKnown === true) costNotKnown += 1; else valueMinor += l.amountMinor ?? 0;
  }
  return { lines: lines.length, pcs, kgGrams, otherMilli, valueMinor, costNotKnown };
}

export function openingStockSummary(lines: readonly OpeningStockLine[], report: Pick<StockReport, 'asAt' | 'total'> & Partial<Pick<StockReport, 'lines' | 'refused'>>): OpeningStockSummary {
  const by = (s: StockStatus): StockFigures => figuresOf(lines.filter((l) => l.status === s));
  const byStatus = { loaded: by('loaded'), ready: by('ready'), waiting: by('waiting'), set_aside: by('set_aside') };
  const readValueMinor = lines.reduce((s, l) => s + (l.amountMinor ?? 0), 0);
  const unreadAmounts = lines.filter((l) => l.amountMinor === undefined).length;
  const roundedLines = lines.filter((l) => l.roundingWords !== undefined).length;
  const total = report.total;
  let words: string; let agrees: boolean | undefined; let differenceMinor: number | undefined;
  if (total?.amountMinor === undefined) {
    words = `The report has no total row to agree with: its ${lines.length} line(s) add up to ${rupeesText(readValueMinor)}${unreadAmounts > 0 ? ` (${unreadAmounts} line(s) whose Amount could not be read are not in that figure)` : ''}.`;
  } else {
    differenceMinor = total.amountMinor - readValueMinor;
    agrees = differenceMinor === 0;
    words = agrees
      ? `The lines add up to ${rupeesText(readValueMinor)} — exactly the report's total row${total.items === undefined ? '' : ` (${total.items} item line(s))`}.`
      : `The lines add up to ${rupeesText(readValueMinor)}, but the report's total row says ${rupeesText(total.amountMinor)}: a difference of ${rupeesText(Math.abs(differenceMinor))} (${differenceMinor > 0 ? 'the total is more' : 'the total is less'})${unreadAmounts > 0 ? ` — ${unreadAmounts} line(s) whose Amount could not be read are not in the lines' figure` : ''}. Check the report in the old ERP before loading.`;
  }
  // OB-950: the quantities against the total row's Qty — from the report itself (every line, refused ones too).
  let qty: Pick<OpeningStockSummary, 'readQtyMilli' | 'unreadQtys' | 'qtyAgrees' | 'qtyDifferenceMilli'> = {};
  if (report.lines !== undefined && report.refused !== undefined) {
    const readQtyMilli = report.lines.reduce((s, l) => s + l.qtyMilli, 0) + report.refused.reduce((s, r) => s + (r.qtyMilli ?? 0), 0);
    const unreadQtys = report.refused.filter((r) => r.qtyMilli === undefined).length;
    qty = { readQtyMilli, unreadQtys, ...(total?.qtyMilli === undefined ? {} : { qtyAgrees: total.qtyMilli === readQtyMilli, qtyDifferenceMilli: total.qtyMilli - readQtyMilli }) };
  }
  return { ...(report.asAt === undefined ? {} : { asAt: report.asAt }), byStatus, lines: lines.length, readValueMinor, unreadAmounts, roundedLines, ...(total === undefined ? {} : { reportTotal: total }), ...(agrees === undefined ? {} : { agrees, differenceMinor: differenceMinor! }), ...qty, words };
}
