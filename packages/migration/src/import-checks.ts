// OB-950 (owner, 3 Dec 2026, in writing: "Make the Bpal Import page automatic (option A)") · D-176 · MG-02 · MG-05 · MG-06 ·
// M30 — the Import page's ONE check panel. Pure and tested: no I/O, no clock, no DOM.
//
// The owner: "as soon as I select the files, the page checks everything by itself (every department present, totals against
// Bpal's total row, set-aside lines with reasons, opening stock 'as at' date) and shows one green 'All checks passed' or red
// lines saying exactly what is wrong." Every check here is a rule the page ALREADY had (never a new one), now said as one
// line each, in English and Tamil:
//
//   fail  (red ✗)    blocks Prepare and Accept — a file the page cannot tell, a report missing, two Stock Reports, a file it
//                    cannot read, the backup check day not given (MG-02), no item found, no item ready (the prepare rule),
//                    the Stock Report's lines not adding up to its own total row (value to the paisa; Qty).
//   warn  (amber !)  look at it, it does not block — items still waiting for a fix, a department of the export sheet not
//                    found in these files, Stock Report lines set aside (each kind counted, the download has every reason),
//                    no Stock Report at all (no opening stock in this import), a report with no total row.
//   info  (grey i)   said, never judged — the opening stock's "as at" day (OB-940 decided: no rule refuses an older report).
//   pass  (green ✓)
//
// `readChecks` judges the files as chosen (before anything is kept): a failing line there means nothing was read.
// `importChecks` judges an import as it stands now (it changes as gaps are fixed). `acceptanceStatement` is what the second
// person's one Accept records at head office: the panel they were shown, line by line (MG-06 evidence).

import { STORE_DEPARTMENTS } from './bpal-slice';
import { milliText, rupeesText, type OpeningStockLine, type OpeningStockSummary, type StockAsideCode } from './bpal-stock-report';

export type CheckTone = 'pass' | 'warn' | 'fail' | 'info';
export type CheckId = 'files' | 'reports' | 'stock-report' | 'backup' | 'items' | 'departments' | 'stock-total' | 'set-aside' | 'cost-not-known' | 'as-at';

export interface ImportCheck {
  readonly id: CheckId;
  readonly tone: CheckTone;
  readonly en: string;
  readonly ta: string;
  /** A failing line found while reading: the answer's status (the page's older single message keeps its own). */
  readonly status?: number;
}

export interface CheckPanel {
  /** Red lines first (in the order found), then the rest in the panel's fixed order. */
  readonly checks: readonly ImportCheck[];
  readonly fails: number;
  readonly warns: number;
  readonly allPassed: boolean;
  /** "All checks passed" or "N things to fix". */
  readonly headline: { readonly en: string; readonly ta: string };
}

/** What a chosen file was told apart as. */
export type FileKind = 'barcodes' | 'hsn' | 'purchases' | 'stock';

/** Why a chosen file cannot be read — each a rule the page already had. `detail` is the reader's own words. */
export type FileProblem =
  | { readonly code: 'same_file'; readonly sameAs: string }
  | { readonly code: 'unreadable'; readonly detail: string }
  | { readonly code: 'not_a_report'; readonly columns: readonly string[] }
  | { readonly code: 'purchases_unreadable'; readonly detail: string }
  | { readonly code: 'stock_unreadable'; readonly detail: string };

export interface FileSeen { readonly name: string; readonly kind?: FileKind; readonly problem?: FileProblem }

export interface PurchaseFacts { readonly rows: number; readonly from?: string; readonly to?: string }

export type BackupState = { readonly state: 'known'; readonly day: string } | { readonly state: 'missing' } | { readonly state: 'not_a_date' };

// ── words ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_TA = ['ஜனவரி', 'பிப்ரவரி', 'மார்ச்', 'ஏப்ரல்', 'மே', 'ஜூன்', 'ஜூலை', 'ஆகஸ்ட்', 'செப்டம்பர்', 'அக்டோபர்', 'நவம்பர்', 'டிசம்பர்'];

/** "2026-12-02" → "2 December 2026" / "2 டிசம்பர் 2026"; anything else is said as it is. */
export function dayInWords(day: string, lang: 'en' | 'ta' = 'en'): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (m === null || Number(m[2]) < 1 || Number(m[2]) > 12) return day;
  return `${Number(m[3])} ${(lang === 'en' ? MONTHS_EN : MONTHS_TA)[Number(m[2]) - 1]} ${m[1]}`;
}

/** The export sheet's departments in Tamil (the same table, `STORE_DEPARTMENTS`). */
export const DEPARTMENT_TA: Readonly<Record<string, string>> = Object.freeze({
  'packaged-groceries': 'பொட்டல மளிகைப் பொருட்கள்',
  'other-packaged-foods': 'பால், குளிர்பதன, உறைந்த மற்றும் பிற பொட்டல உணவுகள்',
  'personal-care': 'தனிநபர் பராமரிப்பு',
  'household-general': 'வீட்டு மற்றும் பொதுப் பொருட்கள்',
  'loose-foods': 'தளர்வான உணவுகள் (எடை அல்லது எண்ணிக்கைப்படி)',
  'loose-general': 'தளர்வான உணவல்லாத பொருட்கள்',
});

const KIND_EN: Record<FileKind, string> = { barcodes: 'barcodes (EANCODE)', hsn: 'HSN and GST', purchases: 'prices (Product wise Detail)', stock: 'opening stock (Stock Report)' };
const KIND_TA: Record<FileKind, string> = { barcodes: 'பார்கோடுகள் (EANCODE)', hsn: 'HSN, GST', purchases: 'விலைகள் (Product wise Detail)', stock: 'தொடக்க இருப்பு (Stock Report)' };
const KINDS: readonly FileKind[] = ['barcodes', 'hsn', 'purchases', 'stock'];

const groupsOf = (files: readonly { name: string; kind: FileKind }[], names: Record<FileKind, string>): string =>
  KINDS.map((k) => ({ k, n: files.filter((f) => f.kind === k).map((f) => f.name) })).filter((g) => g.n.length > 0).map((g) => `${names[g.k]}: ${g.n.join(', ')}`).join(' · ');

const line = (id: CheckId, tone: CheckTone, en: string, ta: string, status?: number): ImportCheck => ({ id, tone, en, ta, ...(status === undefined ? {} : { status }) });

/** Red first (in the order found), then the rest in order; the headline. */
export function panelOf(checks: readonly ImportCheck[]): CheckPanel {
  const fails = checks.filter((c) => c.tone === 'fail').length;
  const warns = checks.filter((c) => c.tone === 'warn').length;
  return {
    checks: [...checks.filter((c) => c.tone === 'fail'), ...checks.filter((c) => c.tone !== 'fail')], fails, warns, allPassed: fails === 0,
    headline: fails === 0 ? { en: 'All checks passed', ta: 'எல்லாச் சோதனைகளும் சரி' } : { en: `${fails} ${fails === 1 ? 'thing' : 'things'} to fix`, ta: `சரிசெய்ய வேண்டியவை: ${fails}` },
  };
}

// ── the files, the reports, the backup day (both stages) ───────────────────────────────────────────────────────────

const NOTHING_READ_TA = 'எதுவும் படிக்கப்படவில்லை.';

function problemLine(f: FileSeen): ImportCheck {
  const p = f.problem!;
  switch (p.code) {
    case 'same_file': return line('files', 'fail', `${f.name} and ${p.sameAs} are the same file — choose each file once. Nothing was read.`,
      `${f.name}, ${p.sameAs} இரண்டும் ஒரே கோப்பு — ஒவ்வொரு கோப்பையும் ஒருமுறை மட்டும் தேர்ந்தெடுக்கவும். ${NOTHING_READ_TA}`, 400);
    case 'unreadable': return line('files', 'fail', `${f.name}: ${p.detail}. Nothing was read.`,
      `${f.name} கோப்பைப் படிக்க முடியவில்லை (${p.detail}). ${NOTHING_READ_TA}`, 422);
    case 'not_a_report': return line('files', 'fail', `${f.name} is not a report this page reads (its columns are: ${p.columns.join(', ') || 'none'}). Choose the barcode (EANCODE), HSN and Product wise Detail reports. Nothing was read.`,
      `${f.name} இந்தப் பக்கம் படிக்கும் அறிக்கை அல்ல (அதன் நெடுவரிசைகள்: ${p.columns.join(', ') || 'இல்லை'}). பார்கோடு (EANCODE), HSN, Product wise Detail அறிக்கைகளைத் தேர்ந்தெடுக்கவும். ${NOTHING_READ_TA}`, 422);
    case 'purchases_unreadable': return line('files', 'fail', `${f.name} looks like a purchase report but cannot give the prices: ${p.detail}. Nothing was read.`,
      `${f.name} கொள்முதல் அறிக்கை போலத் தெரிகிறது, ஆனால் விலைகளைத் தர முடியவில்லை: ${p.detail}. ${NOTHING_READ_TA}`, 422);
    case 'stock_unreadable': return line('stock-report', 'fail', `${f.name}: ${p.detail}. Nothing was read.`,
      `${f.name}: இருப்பு அறிக்கையைப் படிக்க முடியவில்லை (${p.detail}). ${NOTHING_READ_TA}`, 422);
  }
}

function fileAndReportLines(files: readonly FileSeen[], purchases: PurchaseFacts | undefined, stockLines: number | undefined): ImportCheck[] {
  const out: ImportCheck[] = [];
  const bad = files.filter((f) => f.problem !== undefined);
  const known = files.filter((f): f is FileSeen & { kind: FileKind } => f.kind !== undefined && f.problem === undefined);
  // a. every file recognised
  for (const f of bad.filter((x) => x.problem!.code !== 'stock_unreadable')) out.push(problemLine(f));
  if (bad.length === 0) out.push(line('files', 'pass', `Every file is recognised: ${groupsOf(known, KIND_EN)}.`, `எல்லாக் கோப்புகளும் அறியப்பட்டன: ${groupsOf(known, KIND_TA)}.`));
  else if (known.length > 0) out.push(line('files', 'info', `Recognised: ${groupsOf(known, KIND_EN)}.`, `அறியப்பட்டவை: ${groupsOf(known, KIND_TA)}.`));
  // b. reports A, B and C (the page cannot read without them), and D (the opening stock — not required, OB-950)
  const has = (k: FileKind): boolean => known.some((f) => f.kind === k) || bad.some((f) => f.kind === k);
  if (!has('barcodes')) out.push(line('reports', 'fail', 'The barcode report (EANCODE: Item Id, Item Name, EanCode) is not among the files chosen. Nothing was read.',
    `பார்கோடு அறிக்கை (EANCODE: Item Id, Item Name, EanCode) தேர்ந்தெடுத்த கோப்புகளில் இல்லை. ${NOTHING_READ_TA}`, 400));
  if (!has('hsn')) out.push(line('reports', 'fail', 'The HSN report (Item Id, Hsn Code, Gst %) is not among the files chosen. Nothing was read.',
    `HSN அறிக்கை (Item Id, Hsn Code, Gst %) தேர்ந்தெடுத்த கோப்புகளில் இல்லை. ${NOTHING_READ_TA}`, 400));
  if (!has('purchases') && !bad.some((f) => f.problem!.code === 'purchases_unreadable')) out.push(line('reports', 'fail', 'No Product wise Detail Report (Purc Date, Cost, NetCost, Selling, MRP) is among the files chosen — the prices come from it. Nothing was read.',
    `Product wise Detail அறிக்கை (Purc Date, Cost, NetCost, Selling, MRP) தேர்ந்தெடுத்த கோப்புகளில் இல்லை — விலைகள் அதிலிருந்தே வருகின்றன. ${NOTHING_READ_TA}`, 400));
  if (has('barcodes') && has('hsn') && has('purchases')) {
    const p = purchases === undefined ? undefined : { en: ` (${purchases.rows} purchase line(s)${purchases.from === undefined ? '' : `, ${dayInWords(purchases.from)} to ${dayInWords(purchases.to ?? purchases.from)}`})`, ta: ` (${purchases.rows} கொள்முதல் வரிகள்${purchases.from === undefined ? '' : `, ${dayInWords(purchases.from, 'ta')} முதல் ${dayInWords(purchases.to ?? purchases.from, 'ta')} வரை`})` };
    out.push(line('reports', 'pass', `Reports A, B and C are here: the barcodes, the HSN and GST rates, and the prices${p?.en ?? ''}.`, `A, B, C அறிக்கைகள் உள்ளன: பார்கோடுகள், HSN மற்றும் GST விகிதங்கள், விலைகள்${p?.ta ?? ''}.`));
  }
  const stocks = files.filter((f) => f.kind === 'stock');
  if (stocks.length > 1) {
    out.push(line('stock-report', 'fail', `${stocks.map((f) => f.name).join(' and ')} are all Stock Reports — choose ONE, the one taken on the evening the side-by-side run starts. Nothing was read.`,
      `${stocks.map((f) => f.name).join(', ')} எல்லாமே இருப்பு அறிக்கைகள் — இணை ஓட்டம் தொடங்கும் நாள் மாலை எடுத்த ஒன்றை மட்டும் தேர்ந்தெடுக்கவும். ${NOTHING_READ_TA}`, 400));
  } else if (stocks.length === 1 && stocks[0]!.problem !== undefined) {
    out.push(problemLine(stocks[0]!));
  } else if (stocks.length === 1) {
    out.push(line('stock-report', 'pass', `Report D, the Stock Report, is here: the opening stock${stockLines === undefined ? '' : ` (${stockLines} line(s))`}.`, `D அறிக்கை (இருப்பு அறிக்கை) உள்ளது: தொடக்க இருப்பு${stockLines === undefined ? '' : ` (${stockLines} வரிகள்)`}.`));
  } else {
    // OB-950 (decided under OB-801): the opening stock is not required by any rule — a load without it is allowed — so its
    // absence is amber, said plainly, never red.
    out.push(line('stock-report', 'warn', 'No Stock Report (report D) is among these files, so this import carries no opening stock. Take it on the evening the side-by-side run starts, after the last bill, and choose it with the others.',
      'இந்தக் கோப்புகளில் இருப்பு அறிக்கை (D) இல்லை; அதனால் இந்த இறக்குமதியில் தொடக்க இருப்பு இல்லை. இணை ஓட்டம் தொடங்கும் நாள் மாலை, கடைசி பில்லுக்குப் பிறகு அதை எடுத்து, மற்றவற்றுடன் சேர்த்துத் தேர்ந்தெடுக்கவும்.'));
  }
  return out;
}

function backupLine(b: BackupState): ImportCheck {
  if (b.state === 'missing') return line('backup', 'fail', 'First time only: give the day the old system\'s backup was restored on another PC and checked (MG-02). The page remembers it after this.',
    'முதல் முறை மட்டும்: பழைய முறையின் காப்பு நகல் வேறொரு கணினியில் மீட்டெடுத்துச் சரிபார்க்கப்பட்ட நாளைக் கொடுக்கவும் (MG-02). அதன் பிறகு இந்தப் பக்கம் அதை நினைவில் வைக்கும்.', 400);
  if (b.state === 'not_a_date') return line('backup', 'fail', 'The backup check day must be a date.', 'காப்பு நகல் சோதனை நாள் ஒரு தேதியாக இருக்க வேண்டும்.', 400);
  return line('backup', 'pass', `The old system's backup was restored and checked on ${dayInWords(b.day)} (MG-02).`, `பழைய முறையின் காப்பு நகல் ${dayInWords(b.day, 'ta')} அன்று மீட்டெடுத்துச் சரிபார்க்கப்பட்டது (MG-02).`);
}

// ── stage 1: the files as chosen ───────────────────────────────────────────────────────────────────────────────────

export interface ReadFacts {
  readonly files: readonly FileSeen[];
  readonly backup: BackupState;
  readonly purchases?: PurchaseFacts;
  readonly stockLines?: number;
  /** How many items the three reports name — undefined when they were not read (a file failed). */
  readonly items?: number;
}

/** The panel for the files as chosen. Any red line: nothing is read or kept. */
export function readChecks(facts: ReadFacts): CheckPanel {
  const checks = [...fileAndReportLines(facts.files, facts.purchases, facts.stockLines), backupLine(facts.backup)];
  if (facts.items === 0) checks.push(line('items', 'fail', 'No item was found in the reports. Is the HSN report the right one (Item Id, Hsn Code, Gst %)?', 'அறிக்கைகளில் எந்தப் பொருளும் கிடைக்கவில்லை. HSN அறிக்கை சரியானதா (Item Id, Hsn Code, Gst %)?', 422));
  return panelOf(checks);
}

// ── stage 2: an import as it stands ────────────────────────────────────────────────────────────────────────────────

export interface ImportSummaryFacts {
  readonly items: number; readonly ready: number; readonly loaded: number; readonly excluded: number;
  readonly byDepartment: Readonly<Record<string, { readonly ready: number; readonly loaded: number; readonly waiting: number }>>;
}

export interface ImportFacts {
  readonly files: readonly { readonly name: string; readonly kind: FileKind }[];
  readonly backupRestoredOn: string;
  readonly purchases?: PurchaseFacts;
  readonly summary: ImportSummaryFacts;
  readonly stock?: { readonly asAt?: string; readonly fromDate?: string; readonly summary: OpeningStockSummary; readonly lines: readonly OpeningStockLine[] };
  /** The shop's day now (India). */
  readonly today: string;
}

/** e. how a set-aside line is counted — the reasons grouped in the owner's words. */
const ASIDE_GROUP: Record<StockAsideCode, 'setup' | 'not_in_reports' | 'no_cost' | 'left_out' | 'qty_zero' | 'part' | 'unreadable'> = {
  set_up_elsewhere: 'setup', not_in_the_reports: 'not_in_reports', amount_not_above_zero: 'no_cost', left_out_of_the_load: 'left_out', qty_not_above_zero: 'qty_zero',
  part_quantity_in_pieces: 'part', kg_beyond_grams: 'part', item_waiting: 'part',
  no_item_id: 'unreadable', qty_unreadable: 'unreadable', amount_without_qty: 'unreadable', amount_unreadable: 'unreadable', mrp_unreadable: 'unreadable', selling_unreadable: 'unreadable',
};
const GROUP_WORDS: Record<(typeof ASIDE_GROUP)[StockAsideCode], { en: string; ta: string }> = {
  setup: { en: 'tobacco, medicines or gold', ta: 'புகையிலை, மருந்து அல்லது தங்கம்' },
  not_in_reports: { en: 'not in the item reports', ta: 'பொருள் அறிக்கைகளில் இல்லை' },
  // OB-958: an Amount of 0 now LOADS with its cost not known (its own line below); only a negative Amount is set aside here.
  no_cost: { en: 'a negative Amount in Bpal', ta: 'Bpal-இல் எதிர்மறைத் தொகை' },
  left_out: { en: 'item left out of the load', ta: 'ஏற்றத்திலிருந்து விலக்கிய பொருள்' },
  qty_zero: { en: 'zero or negative Qty', ta: 'பூஜ்யம் அல்லது எதிர்மறை அளவு' },
  part: { en: 'a part quantity of an item sold in pieces', ta: 'துண்டாக விற்கும் பொருளின் பகுதி அளவு' },
  unreadable: { en: 'a number that could not be read', ta: 'படிக்க முடியாத எண்' },
};

function itemsLine(s: ImportSummaryFacts): ImportCheck {
  const waiting = s.items - s.ready - s.loaded - s.excluded;
  if (s.ready === 0 && waiting > 0) return line('items', 'fail', 'No item is ready yet: every item still has a gap to fix. Fix them below, best sellers first.', 'இன்னும் எந்தப் பொருளும் ஏற்றத் தயாராக இல்லை: ஒவ்வொரு பொருளிலும் சரிசெய்ய வேண்டியது உள்ளது. கீழே, அதிகம் விற்பவை முதலில், சரிசெய்யவும்.');
  if (s.ready === 0) return line('items', 'pass', `Nothing is left to load: ${s.loaded} item(s) loaded${s.excluded > 0 ? `, ${s.excluded} left out` : ''}.`, `ஏற்ற எதுவும் மீதமில்லை: ${s.loaded} பொருட்கள் ஏற்றப்பட்டன${s.excluded > 0 ? `, ${s.excluded} விலக்கப்பட்டன` : ''}.`);
  const loaded = { en: s.loaded > 0 ? `; ${s.loaded} already loaded` : '', ta: s.loaded > 0 ? `; ஏற்கனவே ஏற்றப்பட்டவை ${s.loaded}` : '' };
  if (waiting === 0) return line('items', 'pass', `${s.ready} item(s) ready to load${loaded.en}.`, `ஏற்றத் தயார்: ${s.ready} பொருட்கள்${loaded.ta}.`);
  return line('items', 'warn', `${s.ready} item(s) ready to load${loaded.en}; ${waiting} wait for a fix (listed below, best sellers first) and go in a later load.`,
    `ஏற்றத் தயார்: ${s.ready} பொருட்கள்${loaded.ta}; ${waiting} பொருட்கள் திருத்தத்துக்குக் காத்திருக்கின்றன (கீழே, அதிகம் விற்பவை முதலில்) — அவை பின்னர் ஒரு ஏற்றத்தில் செல்லும்.`);
}

/**
 * c. Every department: the export sheet's table (`STORE_DEPARTMENTS`) is the list. No rule makes any of them required (the
 * shop alone knows which it sells), so a department not found is amber with what to do, never red (OB-950, OB-801).
 */
function departmentsLine(s: ImportSummaryFacts): ImportCheck {
  const count = (id: string): number => { const d = s.byDepartment[id]; return d === undefined ? 0 : d.ready + d.loaded + d.waiting; };
  const found = STORE_DEPARTMENTS.filter((d) => count(d.categoryId) > 0);
  const missing = STORE_DEPARTMENTS.filter((d) => count(d.categoryId) === 0);
  const unknown = count('not-known-yet');
  const en = `${found.length} of the ${STORE_DEPARTMENTS.length} departments found: ${found.map((d) => `${d.name} (${count(d.categoryId)})`).join(', ') || 'none'}`
    + `${unknown > 0 ? `; ${unknown} item(s) wait for their HSN before their department is known` : ''}.`
    + (missing.length === 0 ? '' : ` Not found in these files: ${missing.map((d) => d.name).join(', ')} — if the shop sells these, take reports A, B and C again with department All (a loose department appears once an item is marked "Sold loose").`);
  const ta = `${STORE_DEPARTMENTS.length} துறைகளில் ${found.length} கிடைத்தன: ${found.map((d) => `${DEPARTMENT_TA[d.categoryId]} (${count(d.categoryId)})`).join(', ') || 'எதுவுமில்லை'}`
    + `${unknown > 0 ? `; ${unknown} பொருட்களின் துறை அவற்றின் HSN முடிவானதும் தெரியும்` : ''}.`
    + (missing.length === 0 ? '' : ` இந்தக் கோப்புகளில் இல்லாதவை: ${missing.map((d) => DEPARTMENT_TA[d.categoryId]).join(', ')} — கடை இவற்றை விற்றால், A, B, C அறிக்கைகளை "All" துறையுடன் மீண்டும் எடுக்கவும் (ஒரு பொருள் "தளர்வாக விற்பனை" எனக் குறிக்கப்பட்டதும் தளர்வான துறை தோன்றும்).`);
  return line('departments', missing.length === 0 ? 'pass' : 'warn', en, ta);
}

/** d. The Stock Report's lines against its own total row — the value to the paisa (OB-940) and the Qty. */
function stockTotalLine(s: OpeningStockSummary): ImportCheck {
  const again = { en: 'Take the report again in Bpal (Stock Report → Stock Summary → Product Summary) and choose the files again.', ta: 'Bpal-இல் அறிக்கையை மீண்டும் எடுத்து (Stock Report → Stock Summary → Product Summary), கோப்புகளை மீண்டும் தேர்ந்தெடுக்கவும்.' };
  if (s.reportTotal?.amountMinor === undefined) {
    return line('stock-total', 'warn', `The Stock Report has no total row to agree with: its lines add up to ${rupeesText(s.readValueMinor)}. Compare this figure with Bpal's screen before preparing.`,
      `இருப்பு அறிக்கையில் ஒப்பிட மொத்த வரி இல்லை: அதன் வரிகளின் கூட்டுத்தொகை ${rupeesText(s.readValueMinor)}. தயாரிக்கும் முன் இந்தத் தொகையை Bpal திரையுடன் ஒப்பிடவும்.`);
  }
  if (s.agrees !== true) {
    const d = rupeesText(Math.abs(s.differenceMinor ?? 0));
    return line('stock-total', 'fail', `The Stock Report does not add up: its lines come to ${rupeesText(s.readValueMinor)}, but its total row says ${rupeesText(s.reportTotal.amountMinor)} — a difference of ${d}${s.unreadAmounts > 0 ? ` (${s.unreadAmounts} line(s) whose Amount could not be read are not in the lines' figure)` : ''}. ${again.en}`,
      `இருப்பு அறிக்கை கூடவில்லை: வரிகளின் கூட்டுத்தொகை ${rupeesText(s.readValueMinor)}, ஆனால் மொத்த வரி ${rupeesText(s.reportTotal.amountMinor)} என்கிறது — வேறுபாடு ${d}${s.unreadAmounts > 0 ? ` (தொகையைப் படிக்க முடியாத ${s.unreadAmounts} வரிகள் இதில் இல்லை)` : ''}. ${again.ta}`);
  }
  if (s.qtyAgrees === false) {
    const lines = { q: milliText(s.readQtyMilli ?? 0), t: milliText(s.reportTotal.qtyMilli ?? 0), d: milliText(Math.abs(s.qtyDifferenceMilli ?? 0)) };
    // A Qty that could not be read cannot be counted: the difference is said, amber — the line itself is set aside with its reason.
    const tone: CheckTone = (s.unreadQtys ?? 0) > 0 ? 'warn' : 'fail';
    return line('stock-total', tone, `The Stock Report's value adds up to ${rupeesText(s.readValueMinor)}, but its quantities do not: the lines come to Qty ${lines.q}, its total row says ${lines.t} — a difference of ${lines.d}${(s.unreadQtys ?? 0) > 0 ? ` (${s.unreadQtys} line(s) whose Qty could not be read are not in the lines' figure)` : ''}. ${again.en}`,
      `இருப்பு அறிக்கையின் மதிப்பு ${rupeesText(s.readValueMinor)} எனக் கூடுகிறது, ஆனால் அளவுகள் கூடவில்லை: வரிகளின் அளவு ${lines.q}, மொத்த வரி ${lines.t} என்கிறது — வேறுபாடு ${lines.d}${(s.unreadQtys ?? 0) > 0 ? ` (அளவைப் படிக்க முடியாத ${s.unreadQtys} வரிகள் இதில் இல்லை)` : ''}. ${again.ta}`);
  }
  const qty = s.qtyAgrees === true ? { en: ` and Qty ${milliText(s.readQtyMilli ?? 0)}`, ta: `, அளவு ${milliText(s.readQtyMilli ?? 0)}` } : { en: '', ta: '' };
  const noQty = s.qtyAgrees === undefined ? { en: ' (the total row gives no Qty to compare)', ta: ' (மொத்த வரியில் ஒப்பிட அளவு இல்லை)' } : { en: '', ta: '' };
  return line('stock-total', 'pass', `The Stock Report adds up: its lines come to ${rupeesText(s.readValueMinor)}${qty.en} — exactly its total row${noQty.en}.`,
    `இருப்பு அறிக்கை சரியாகக் கூடுகிறது: வரிகளின் கூட்டுத்தொகை ${rupeesText(s.readValueMinor)}${qty.ta} — அதன் மொத்த வரிக்குச் சரியாகச் சமம்${noQty.ta}.`);
}

/** e. Set-aside lines are expected (each with its reason, never dropped) — amber, counted by kind, never red (OB-950). */
function setAsideLine(lines: readonly OpeningStockLine[]): ImportCheck {
  const aside = lines.filter((l) => l.status === 'set_aside');
  const waiting = lines.filter((l) => l.status === 'waiting').length;
  const wait = { en: waiting > 0 ? ` ${waiting} more wait for their item's fix and load with it.` : '', ta: waiting > 0 ? ` மேலும் ${waiting} வரிகள் தங்கள் பொருளின் திருத்தத்துக்குக் காத்திருந்து அதனுடன் ஏறும்.` : '' };
  if (aside.length === 0) return line('set-aside', waiting > 0 ? 'warn' : 'pass', `Nothing in the Stock Report is set aside.${wait.en}`, `இருப்பு அறிக்கையில் எதுவும் ஒதுக்கி வைக்கப்படவில்லை.${wait.ta}`);
  const counts = new Map<keyof typeof GROUP_WORDS, number>();
  for (const l of aside) { const g = ASIDE_GROUP[l.code ?? 'no_item_id']; counts.set(g, (counts.get(g) ?? 0) + 1); }
  const order = (Object.keys(GROUP_WORDS) as (keyof typeof GROUP_WORDS)[]).filter((g) => counts.has(g)).sort((a, b) => counts.get(b)! - counts.get(a)!);
  return line('set-aside', 'warn',
    `${aside.length} Stock Report line(s) set aside: ${order.map((g) => `${counts.get(g)} ${GROUP_WORDS[g].en}`).join(', ')}. They do not load; each reason is in "Download the opening stock lines".${wait.en}`,
    `இருப்பு அறிக்கையின் ${aside.length} வரிகள் ஒதுக்கி வைக்கப்பட்டன: ${order.map((g) => `${GROUP_WORDS[g].ta} ${counts.get(g)}`).join(', ')}. அவை ஏறாது; ஒவ்வொரு காரணமும் "தொடக்க இருப்பு வரிகளைப் பதிவிறக்கு" கோப்பில் உள்ளது.${wait.ta}`);
}

/**
 * OB-958 B (owner, 8 Dec 2026): the lines that load with their cost NOT KNOWN (Bpal's Amount is 0) — counted, amber (the
 * owner chose to load them; never red), with what it means and where the list is. Absent when there is none.
 */
function costNotKnownLine(lines: readonly OpeningStockLine[]): ImportCheck | undefined {
  const n = lines.filter((l) => l.costNotKnown === true && l.status !== 'set_aside').length;
  if (n === 0) return undefined;
  return line('cost-not-known', 'warn',
    `${n} item line(s) load with cost not known — type their cost on the office screen “Opening stock cost” (Stock & counts); a second person approves it. Bpal gives them no cost (Amount 0), so their quantity loads and their cost stays "not known" — never zero — and they are left out of every stock value until a person types it. The list: "Show: Cost not known" below.`,
    `${n} பொருள் வரிகள் அடக்க விலை தெரியாமல் ஏறும் — அவற்றின் விலையை அலுவலகத் திரை “தொடக்க இருப்பின் விலை” (சரக்கும் எண்ணிக்கையும்) இல் பதியவும்; இன்னொருவர் ஒப்புக்கொள்வார். Bpal-இல் அவற்றுக்கு அடக்க விலை இல்லை (தொகை 0); அளவு ஏறும், அடக்க விலை "தெரியாது" என்றே இருக்கும் — ஒருபோதும் பூஜ்யம் அல்ல — ஒருவர் பதியும் வரை எந்த இருப்பு மதிப்பிலும் சேராது. பட்டியல்: கீழே "காட்டு: விலை தெரியாதவை".`);
}

/** f. The "as at" day — said in words beside today's, never judged (OB-940: no rule refuses an older report). */
function asAtLine(asAt: string | undefined, fromDate: string | undefined, today: string): ImportCheck {
  const at = asAt === undefined ? { en: 'not given', ta: 'கொடுக்கப்படவில்லை' } : { en: dayInWords(asAt), ta: dayInWords(asAt, 'ta') };
  return line('as-at', 'info',
    `The opening stock is as at ${at.en} — the Stock Report's To Date${fromDate === undefined ? '' : ` (From Date ${dayInWords(fromDate)})`}. Today's shop date is ${dayInWords(today)}. Take the report on the evening the side-by-side run starts, after the last bill.`,
    `தொடக்க இருப்பு ${at.ta} அன்றையது — இருப்பு அறிக்கையின் To Date${fromDate === undefined ? '' : ` (From Date ${dayInWords(fromDate, 'ta')})`}. இன்றைய கடை நாள் ${dayInWords(today, 'ta')}. இணை ஓட்டம் தொடங்கும் நாள் மாலை, கடைசி பில்லுக்குப் பிறகு அறிக்கையை எடுக்கவும்.`);
}

/** The panel for an import as it stands now. */
export function importChecks(facts: ImportFacts): CheckPanel {
  const files: FileSeen[] = facts.files.map((f) => ({ name: f.name, kind: f.kind }));
  const checks: ImportCheck[] = [...fileAndReportLines(files, facts.purchases, facts.stock?.summary.lines), backupLine({ state: 'known', day: facts.backupRestoredOn }), itemsLine(facts.summary), departmentsLine(facts.summary)];
  if (facts.stock !== undefined) {
    const noCost = costNotKnownLine(facts.stock.lines);
    checks.push(stockTotalLine(facts.stock.summary), setAsideLine(facts.stock.lines), ...(noCost === undefined ? [] : [noCost]), asAtLine(facts.stock.asAt, facts.stock.fromDate, facts.today));
  }
  return panelOf(checks);
}

/** The kind of each file an import kept, from the role head office recorded ("ean-1", "hsn-1", "purchases-2", "stock-1"). */
export function fileKindOfRole(role: string): FileKind | undefined {
  const k = role.replace(/-\d+$/, '');
  return k === 'ean' ? 'barcodes' : k === 'hsn' ? 'hsn' : k === 'purchases' ? 'purchases' : k === 'stock' ? 'stock' : undefined;
}

// ── MG-06: what the one Accept records ─────────────────────────────────────────────────────────────────────────────

const MARK: Record<CheckTone, string> = { pass: '✓', warn: '!', fail: '✗', info: 'i' };

/**
 * The statement the second person's Accept records at head office: the check panel exactly as they were shown it, line by
 * line, and their own note when they add one. Refused (undefined) while any line is red — a red panel is never accepted.
 */
export function acceptanceStatement(panel: CheckPanel, loadId: string, items: number, note: string): string | undefined {
  if (!panel.allPassed) return undefined;
  const n = note.trim();
  return `Accepted load ${loadId} (${items} item(s)) on the Import page after reading its check panel: ${panel.headline.en}. `
    + panel.checks.map((c) => `${MARK[c.tone]} ${c.en}`).join(' ')
    + (n === '' ? '' : ` My note: ${n}`);
}
