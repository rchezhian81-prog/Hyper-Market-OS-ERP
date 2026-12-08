import { describe, it, expect } from 'vitest';
import { matchOpeningStock, openingStockSummary, readStockReport } from '../../packages/migration/src/bpal-stock-report';
import { importSummary, type ResolvedItem } from '../../packages/migration/src/old-system-import';
import {
  acceptanceStatement, dayInWords, fileKindOfRole, importChecks, readChecks, type CheckPanel, type FileSeen, type ImportFacts,
} from '../../packages/migration/src/import-checks';

/**
 * OB-950 (owner, 3 Dec 2026, in writing: "Make the Bpal Import page automatic (option A)") · D-176 ("the Import page made the
 * person read several lists to know if the files were right") — the ONE check panel, from the rules the page already had:
 * every file recognised, reports A B C (and D), every department of the export sheet, the Stock Report against its own
 * total row (value to the paisa, and Qty), set-aside lines counted by kind, the "as at" day in words. Red blocks; amber and
 * the "as at" day do not. Data as on the owner's photo of Bpal's Stock Report: Indian grouping, an item at two MRPs, a
 * total row. Made-up names.
 */

const FILES = [{ name: 'EANCODE.xlsx', kind: 'barcodes' }, { name: 'HSN.xlsx', kind: 'hsn' }, { name: 'P1.xlsx', kind: 'purchases' }, { name: 'P2.xlsx', kind: 'purchases' }, { name: 'Stock.xlsx', kind: 'stock' }] as const;
const item = (itemId: string, over: Partial<ResolvedItem> = {}): ResolvedItem => ({
  itemId, name: `ITEM ${itemId}`, sold: 1, excluded: false, loaded: false, barcodes: ['8901234567890'], soldAs: 'pack', department: 'packaged-groceries',
  hsn: '09023020', gstBps: 500, price: { mrp: 10000, sell: 9500, cost: 8790 }, facts: {}, factsToRead: [], gaps: [], fixedBy: {}, ...over,
});
// Every department of the export sheet, one item each — and tobacco, set up on the Products page.
const ITEMS: ResolvedItem[] = [
  item('1008'), item('1033'), item('1105', { department: 'household-general', gaps: [{ kind: 'setup', why: 'tobacco' }] }),
  item('5001', { department: 'other-packaged-foods' }), item('5002', { department: 'personal-care' }), item('5003', { department: 'household-general' }),
  item('5004', { department: 'loose-foods', soldAs: 'loose_kg', barcodes: [] }), item('5005', { department: 'loose-general', soldAs: 'loose_count', barcodes: [] }),
];
const head = [['SRE HYPER MARKET'], ['From Date : 01/12/2026', '', 'To Date : 02/12/2026'], ['Item Id', 'Item Name', 'MRP', 'Selling', 'Qty', 'Amount', 'Mrp Value', 'Selling Value']];
const LINES = [
  ['1008', 'TEST TEA 250G', '100', '95', '23', '2,021.71', '2300', '2185'],
  ['1033', 'TEST OIL 1L', '210', '185', '23', '4,140.00', '4830', '4255'], // the same item at two prices: two lines
  ['1033', 'TEST OIL 1L', '210', '190', '30', '5,400.00', '6300', '5700'],
  ['5001', 'TEST CURD 400G', '40', '38', '1,000', '35,000.00', '40000', '38000'],
];
// 2,021.71 + 4,140 + 5,400 + 35,000 = 46,561.71 · Qty 23 + 23 + 30 + 1,000 = 1,076
const grid = (lines: string[][], total: string[] | undefined): string[][] => [...head, ...lines, ...(total === undefined ? [] : [total])];

function panelFor(rows: string[][], total: string[] | undefined, items: ResolvedItem[] = ITEMS, today = '2026-12-02'): CheckPanel {
  const report = readStockReport(grid(rows, total));
  expect(report.problems).toEqual([]);
  const lines = matchOpeningStock(report, items);
  const facts: ImportFacts = {
    files: FILES, backupRestoredOn: '2026-12-01', purchases: { rows: 412, from: '2025-12-03', to: '2026-12-01' }, summary: importSummary(items), today,
    stock: { asAt: report.asAt!, ...(report.fromDate === undefined ? {} : { fromDate: report.fromDate }), summary: openingStockSummary(lines, report), lines },
  };
  return importChecks(facts);
}
const byId = (p: CheckPanel, id: string) => p.checks.find((c) => c.id === id)!;
const tones = (p: CheckPanel) => Object.fromEntries(p.checks.map((c) => [c.id, c.tone]));

describe('OB-950: the days are said in words, English and Tamil', () => {
  it('day first as the owner reads it', () => {
    expect(dayInWords('2026-12-02')).toBe('2 December 2026');
    expect(dayInWords('2026-12-02', 'ta')).toBe('2 டிசம்பர் 2026');
    expect(dayInWords('not a day')).toBe('not a day');
    expect([fileKindOfRole('ean-1'), fileKindOfRole('hsn-2'), fileKindOfRole('purchases-5'), fileKindOfRole('stock-1'), fileKindOfRole('other-1')]).toEqual(['barcodes', 'hsn', 'purchases', 'stock', undefined]);
  });
});

describe('OB-950: the files as chosen (nothing is read while a line is red)', () => {
  const ok: FileSeen[] = [...FILES];
  const known = { state: 'known', day: '2026-12-01' } as const;

  it('every file recognised, A B C and D here, the backup day known → All checks passed', () => {
    const p = readChecks({ files: ok, backup: known, purchases: { rows: 412, from: '2025-12-03', to: '2026-12-01' }, stockLines: 6, items: 8 });
    expect(p.allPassed).toBe(true);
    expect(p.headline).toEqual({ en: 'All checks passed', ta: 'எல்லாச் சோதனைகளும் சரி' });
    expect(p.checks.map((c) => [c.id, c.tone])).toEqual([['files', 'pass'], ['reports', 'pass'], ['stock-report', 'pass'], ['backup', 'pass']]);
    expect(byId(p, 'files').en).toBe('Every file is recognised: barcodes (EANCODE): EANCODE.xlsx · HSN and GST: HSN.xlsx · prices (Product wise Detail): P1.xlsx, P2.xlsx · opening stock (Stock Report): Stock.xlsx.');
    expect(byId(p, 'reports').en).toBe('Reports A, B and C are here: the barcodes, the HSN and GST rates, and the prices (412 purchase line(s), 3 December 2025 to 1 December 2026).');
    expect(byId(p, 'stock-report').en).toBe('Report D, the Stock Report, is here: the opening stock (6 line(s)).');
    expect(byId(p, 'backup').ta).toBe('பழைய முறையின் காப்பு நகல் 1 டிசம்பர் 2026 அன்று மீட்டெடுத்துச் சரிபார்க்கப்பட்டது (MG-02).');
  });

  it('a file the page cannot tell is RED, named with its columns — first in the panel; the others are still said', () => {
    const p = readChecks({ files: [...ok, { name: 'Distributor Invoice.xlsx', problem: { code: 'not_a_report', columns: ['Grn No', 'Item Id', 'Purchase Qty'] } }], backup: known });
    expect(p.allPassed).toBe(false);
    expect(p.headline).toEqual({ en: '1 thing to fix', ta: 'சரிசெய்ய வேண்டியவை: 1' });
    expect(p.checks[0]).toEqual({ id: 'files', tone: 'fail', status: 422,
      en: 'Distributor Invoice.xlsx is not a report this page reads (its columns are: Grn No, Item Id, Purchase Qty). Choose the barcode (EANCODE), HSN and Product wise Detail reports. Nothing was read.',
      ta: 'Distributor Invoice.xlsx இந்தப் பக்கம் படிக்கும் அறிக்கை அல்ல (அதன் நெடுவரிசைகள்: Grn No, Item Id, Purchase Qty). பார்கோடு (EANCODE), HSN, Product wise Detail அறிக்கைகளைத் தேர்ந்தெடுக்கவும். எதுவும் படிக்கப்படவில்லை.' });
    expect(p.checks.find((c) => c.id === 'files' && c.tone === 'info')!.en).toContain('Recognised: barcodes (EANCODE): EANCODE.xlsx');
  });

  it('the same file twice, a file that cannot be opened, a purchase report without prices — each named, all at once', () => {
    const p = readChecks({ files: [...ok, { name: 'P1 copy.xlsx', problem: { code: 'same_file', sameAs: 'P1.xlsx' } }, { name: 'broken.xlsx', problem: { code: 'unreadable', detail: 'not an Excel file' } },
      { name: 'Purchases old.xlsx', problem: { code: 'purchases_unreadable', detail: 'no MRP column' } }], backup: known });
    expect(p.fails).toBe(3);
    expect(p.headline.en).toBe('3 things to fix');
    expect(p.checks.slice(0, 3).map((c) => c.en)).toEqual([
      'P1 copy.xlsx and P1.xlsx are the same file — choose each file once. Nothing was read.',
      'broken.xlsx: not an Excel file. Nothing was read.',
      'Purchases old.xlsx looks like a purchase report but cannot give the prices: no MRP column. Nothing was read.',
    ]);
  });

  it('reports A, B or C missing are red; report D missing is amber — the opening stock is not required (OB-801)', () => {
    const noHsn = readChecks({ files: ok.filter((f) => f.kind !== 'hsn'), backup: known });
    expect(noHsn.checks[0]!.en).toBe('The HSN report (Item Id, Hsn Code, Gst %) is not among the files chosen. Nothing was read.');
    expect(noHsn.checks[0]!.status).toBe(400);
    const noStock = readChecks({ files: ok.filter((f) => f.kind !== 'stock'), backup: known, items: 8 });
    expect(noStock.allPassed).toBe(true);
    expect(byId(noStock, 'stock-report')).toMatchObject({ tone: 'warn', en: 'No Stock Report (report D) is among these files, so this import carries no opening stock. Take it on the evening the side-by-side run starts, after the last bill, and choose it with the others.' });
    const none = readChecks({ files: [], backup: known });
    expect(none.checks.filter((c) => c.tone === 'fail').map((c) => c.id)).toEqual(['reports', 'reports', 'reports']);
  });

  it('two Stock Reports, a Stock Report whose To Date cannot be read, the backup day not given, no item at all — red', () => {
    const two = readChecks({ files: [...ok, { name: 'Stock old.xlsx', kind: 'stock' }], backup: known });
    expect(two.checks[0]!.en).toBe('Stock.xlsx and Stock old.xlsx are all Stock Reports — choose ONE, the one taken on the evening the side-by-side run starts. Nothing was read.');
    const noDate = readChecks({ files: [...ok.filter((f) => f.kind !== 'stock'), { name: 'Stock.xlsx', kind: 'stock', problem: { code: 'stock_unreadable', detail: 'the report\'s To Date could not be read' } }], backup: known });
    expect(noDate.checks[0]).toMatchObject({ id: 'stock-report', tone: 'fail', en: 'Stock.xlsx: the report\'s To Date could not be read. Nothing was read.' });
    const firstTime = readChecks({ files: ok, backup: { state: 'missing' } });
    expect(firstTime.checks[0]).toMatchObject({ id: 'backup', tone: 'fail', status: 400 });
    expect(firstTime.checks[0]!.en).toContain('First time only');
    expect(readChecks({ files: ok, backup: { state: 'not_a_date' } }).checks[0]!.en).toBe('The backup check day must be a date.');
    expect(readChecks({ files: ok, backup: known, items: 0 }).checks[0]!.en).toBe('No item was found in the reports. Is the HSN report the right one (Item Id, Hsn Code, Gst %)?');
  });
});

describe('OB-950: an import as it stands', () => {
  it('the photo-like report adds up to the paisa and in Qty, every department found → All checks passed (amber and the day do not block)', () => {
    const p = panelFor(LINES, ['Total : 4', '', '', '', '1,076', '46,561.71', '', '']);
    expect(p.allPassed).toBe(true);
    expect(tones(p)).toEqual({ files: 'pass', reports: 'pass', 'stock-report': 'pass', backup: 'pass', items: 'warn', departments: 'pass', 'stock-total': 'pass', 'set-aside': 'pass', 'as-at': 'info' });
    expect(byId(p, 'stock-total').en).toBe('The Stock Report adds up: its lines come to ₹46,561.71 and Qty 1076 — exactly its total row.');
    expect(byId(p, 'stock-total').ta).toBe('இருப்பு அறிக்கை சரியாகக் கூடுகிறது: வரிகளின் கூட்டுத்தொகை ₹46,561.71, அளவு 1076 — அதன் மொத்த வரிக்குச் சரியாகச் சமம்.');
    expect(byId(p, 'departments').en).toBe('6 of the 6 departments found: Packaged groceries (2), Dairy, chilled, frozen and other packed foods (1), Personal care (1), Household and general goods (2), Loose foods (by weight or by count) (1), Loose non-food goods (1).');
    // The tobacco waits (Set up on the Products page): amber — the ready ones load now.
    expect(byId(p, 'items').en).toBe('7 item(s) ready to load; 1 wait for a fix (listed below, best sellers first) and go in a later load.');
    expect(byId(p, 'as-at').en).toBe('The opening stock is as at 2 December 2026 — the Stock Report\'s To Date (From Date 1 December 2026). Today\'s shop date is 2 December 2026. Take the report on the evening the side-by-side run starts, after the last bill.');
    expect(byId(p, 'as-at').ta).toContain('தொடக்க இருப்பு 2 டிசம்பர் 2026 அன்றையது');
  });

  it('the "as at" day is said, never judged: an older report is info, not red (OB-940: no rule refuses it)', () => {
    const p = panelFor(LINES, ['Total : 4', '', '', '', '1,076', '46,561.71', '', ''], ITEMS, '2026-12-09');
    expect(byId(p, 'as-at').tone).toBe('info');
    expect(byId(p, 'as-at').en).toContain('Today\'s shop date is 9 December 2026');
    expect(p.allPassed).toBe(true);
  });

  it('the total row off by ₹0.01 is RED, with the difference and what to do', () => {
    const p = panelFor(LINES, ['Total : 4', '', '', '', '1,076', '46,561.72', '', '']);
    expect(p.allPassed).toBe(false);
    expect(p.checks[0]).toEqual({ id: 'stock-total', tone: 'fail',
      en: 'The Stock Report does not add up: its lines come to ₹46,561.71, but its total row says ₹46,561.72 — a difference of ₹0.01. Take the report again in Bpal (Stock Report → Stock Summary → Product Summary) and choose the files again.',
      ta: 'இருப்பு அறிக்கை கூடவில்லை: வரிகளின் கூட்டுத்தொகை ₹46,561.71, ஆனால் மொத்த வரி ₹46,561.72 என்கிறது — வேறுபாடு ₹0.01. Bpal-இல் அறிக்கையை மீண்டும் எடுத்து (Stock Report → Stock Summary → Product Summary), கோப்புகளை மீண்டும் தேர்ந்தெடுக்கவும்.' });
    expect(p.headline.en).toBe('1 thing to fix');
  });

  it('Indian grouping in the total (₹1,10,57,948.54 against lines that make it) agrees; the Qty off by one is RED', () => {
    const big = [...LINES, ['5003', 'TEST BUCKET', '120', '110', '1,00,000', '1,10,11,387.83', '', '']];
    expect(panelFor(big, ['Total : 5', '', '', '', '1,01,076', '1,10,57,949.54', '', '']).checks.find((c) => c.id === 'stock-total')!.en)
      .toBe('The Stock Report adds up: its lines come to ₹1,10,57,949.54 and Qty 101076 — exactly its total row.');
    const qty = panelFor(LINES, ['Total : 4', '', '', '', '1,077', '46,561.71', '', '']);
    expect(qty.checks[0]).toMatchObject({ id: 'stock-total', tone: 'fail' });
    expect(qty.checks[0]!.en).toBe('The Stock Report\'s value adds up to ₹46,561.71, but its quantities do not: the lines come to Qty 1076, its total row says 1077 — a difference of 1. Take the report again in Bpal (Stock Report → Stock Summary → Product Summary) and choose the files again.');
  });

  it('a total row without a Qty is compared on value alone; no total row at all is amber', () => {
    expect(byId(panelFor(LINES, ['Total', '', '', '', '', '46,561.71', '', '']), 'stock-total').en).toBe('The Stock Report adds up: its lines come to ₹46,561.71 — exactly its total row (the total row gives no Qty to compare).');
    const none = panelFor(LINES, undefined);
    expect(byId(none, 'stock-total')).toMatchObject({ tone: 'warn', en: 'The Stock Report has no total row to agree with: its lines add up to ₹46,561.71. Compare this figure with Bpal\'s screen before preparing.' });
    expect(none.allPassed).toBe(true);
  });

  it('set-aside lines of each kind are counted by kind — amber, never red; they still count in the total row', () => {
    const rows = [...LINES,
      ['1105', 'TEST CIGARETTES', '45', '40', '100', '3,500.00', '', ''], ['1105', 'TEST CIGARETTES', '45', '42', '50', '1,800.00', '', ''], // tobacco
      ['3001', 'TEST NOT IN THE REPORTS', '60', '55', '5', '250.00', '', ''], ['3002', 'TEST NOT IN THE REPORTS 2', '60', '55', '1', '50.00', '', ''],
      ['4001', 'TEST NO COST', '10', '9', '3', '0', '', ''], // no cost in Bpal: OB-958 B loads it with its cost not known — item 4001 is not in the item reports, so set aside for THAT
      ['4006', 'TEST MINUS AMOUNT', '10', '9', '1', '-5', '', ''], // a negative Amount: set aside (OB-958, decided under OB-801)
      ['4002', 'TEST NEGATIVE', '10', '9', '-2', '-100', '', ''],
      ['4005', 'TEST BAD AMOUNT', '10', '9', '3', '12.345', '', ''],
      ['1008', 'TEST TEA 250G', '100', '95', '2.5', '200.00', '', ''], // a part of a piece item
    ];
    // value: 46,561.71 + 3,500 + 1,800 + 250 + 50 + 0 − 5 − 100 + 200 = 52,256.71 (the unreadable 12.345 is not in it)
    // Qty: 1,076 + 100 + 50 + 5 + 1 + 3 + 1 − 2 + 3 + 2.5 = 1,239.5
    const p = panelFor(rows, ['Total : 13', '', '', '', '1,239.5', '52,256.71', '', '']);
    expect(byId(p, 'set-aside')).toEqual({ id: 'set-aside', tone: 'warn',
      en: '9 Stock Report line(s) set aside: 3 not in the item reports, 2 tobacco, medicines or gold, 1 a negative Amount in Bpal, 1 zero or negative Qty, 1 a part quantity of an item sold in pieces, 1 a number that could not be read. They do not load; each reason is in "Download the opening stock lines".',
      ta: 'இருப்பு அறிக்கையின் 9 வரிகள் ஒதுக்கி வைக்கப்பட்டன: பொருள் அறிக்கைகளில் இல்லை 3, புகையிலை, மருந்து அல்லது தங்கம் 2, Bpal-இல் எதிர்மறைத் தொகை 1, பூஜ்யம் அல்லது எதிர்மறை அளவு 1, துண்டாக விற்கும் பொருளின் பகுதி அளவு 1, படிக்க முடியாத எண் 1. அவை ஏறாது; ஒவ்வொரு காரணமும் "தொடக்க இருப்பு வரிகளைப் பதிவிறக்கு" கோப்பில் உள்ளது.' });
    // Set-asides are expected: with the total row agreeing (the unreadable Amount is not in either figure), nothing is red.
    expect(byId(p, 'stock-total').tone).toBe('pass');
    expect(p.allPassed).toBe(true);
    // An Amount that could not be read, while the total row disagrees, is said in the red line.
    const off = panelFor(rows, ['Total : 13', '', '', '', '1,239.5', '52,269.06', '', '']);
    expect(byId(off, 'stock-total').tone).toBe('fail');
    expect(byId(off, 'stock-total').en).toContain('a difference of ₹12.35 (1 line(s) whose Amount could not be read are not in the lines\' figure)');
  });

  it('a department of the export sheet not in these files is amber, named, with what to do (no rule makes one required)', () => {
    const fewer = ITEMS.filter((i) => i.department !== 'personal-care' && i.department !== 'loose-general');
    const p = panelFor(LINES, ['Total : 4', '', '', '', '1,076', '46,561.71', '', ''], [...fewer, item('7001', { department: undefined, hsn: undefined, gaps: [{ kind: 'tax', why: 'no HSN' }] })]);
    expect(byId(p, 'departments')).toMatchObject({ tone: 'warn' });
    expect(byId(p, 'departments').en).toBe('4 of the 6 departments found: Packaged groceries (2), Dairy, chilled, frozen and other packed foods (1), Household and general goods (2), Loose foods (by weight or by count) (1); 1 item(s) wait for their HSN before their department is known. Not found in these files: Personal care, Loose non-food goods — if the shop sells these, take reports A, B and C again with department All (a loose department appears once an item is marked "Sold loose").');
    expect(byId(p, 'departments').ta).toContain('இந்தக் கோப்புகளில் இல்லாதவை: தனிநபர் பராமரிப்பு, தளர்வான உணவல்லாத பொருட்கள்');
    expect(p.allPassed).toBe(true);
  });

  it('no item ready is RED (the prepare rule); everything loaded is green', () => {
    const waiting = ITEMS.map((i) => ({ ...i, gaps: [{ kind: 'price' as const, why: 'no price' }] }));
    const p = panelFor(LINES, ['Total : 4', '', '', '', '1,076', '46,561.71', '', ''], waiting);
    expect(p.checks[0]).toMatchObject({ id: 'items', tone: 'fail', en: 'No item is ready yet: every item still has a gap to fix. Fix them below, best sellers first.' });
    const done = panelFor(LINES, ['Total : 4', '', '', '', '1,076', '46,561.71', '', ''], ITEMS.map((i) => ({ ...i, loaded: i.itemId !== '1105', excluded: i.itemId === '1105' })));
    expect(byId(done, 'items')).toMatchObject({ tone: 'pass', en: 'Nothing is left to load: 7 item(s) loaded, 1 left out.' });
  });

  it('an import read without a Stock Report shows no stock lines and is not red for it', () => {
    const p = importChecks({ files: FILES.filter((f) => f.kind !== 'stock'), backupRestoredOn: '2026-12-01', summary: importSummary(ITEMS), today: '2026-12-02' });
    expect(p.checks.map((c) => c.id)).toEqual(['files', 'reports', 'stock-report', 'backup', 'items', 'departments']);
    expect(byId(p, 'stock-report').tone).toBe('warn');
    expect(p.allPassed).toBe(true);
  });
});

describe('OB-950 · MG-06: the one Accept records the panel it was shown', () => {
  it('every line, with its mark, and the person\'s own note; never over a red panel', () => {
    const green = panelFor(LINES, ['Total : 4', '', '', '', '1,076', '46,561.71', '', '']);
    const s = acceptanceStatement(green, 'bpal-1-load-1', 7, '  Compared three items with Bpal  ')!;
    expect(s.startsWith('Accepted load bpal-1-load-1 (7 item(s)) on the Import page after reading its check panel: All checks passed. ✓ Every file is recognised:')).toBe(true);
    expect(s).toContain('! 7 item(s) ready to load; 1 wait for a fix');
    expect(s).toContain('✓ The Stock Report adds up: its lines come to ₹46,561.71 and Qty 1076 — exactly its total row.');
    expect(s).toContain('i The opening stock is as at 2 December 2026');
    expect(s.endsWith(' My note: Compared three items with Bpal')).toBe(true);
    expect(acceptanceStatement(green, 'x', 1, '')!.includes('My note')).toBe(false);
    const red = panelFor(LINES, ['Total : 4', '', '', '', '1,076', '46,561.72', '', '']);
    expect(acceptanceStatement(red, 'bpal-1-load-1', 7, 'please')).toBeUndefined();
  });
});
