import { describe, it, expect } from 'vitest';
import { figuresOf, matchOpeningStock, openingStockFile, openingStockSummary, readStockReport } from '../../packages/migration/src/bpal-stock-report';
import { importSummary, type ResolvedItem } from '../../packages/migration/src/old-system-import';
import { importChecks, type CheckPanel } from '../../packages/migration/src/import-checks';
import { stageSlice } from '../../packages/migration/src/slice-import';
import { planLoad, validateBundle, type ExtractBundle, type LoadPlanOk, type LoadRequest } from '../../packages/migration/src/load';
import { notValuedWords } from '../../packages/stock/src/valuation';

/**
 * OB-958 (owner, 8 Dec 2026, in writing: "My answer is B: load the quantity with its cost 'not known' until a person types
 * it. Never load it at zero cost. Show me on the Import page how many lines were loaded this way, and give me a list of
 * them so the cost can be typed.") · D-182 — changes OB-944 A (a line with Qty above zero and Amount 0 was set aside).
 *
 *   Qty 5, Amount 0     → LOADS: its quantity, its cost NOT KNOWN — never 0, never a guess, never the MRP or selling price.
 *   Qty 3, Amount −10   → set aside (a negative value is not "no cost" — decided under OB-801).
 *   the check panel     → one amber line: how many lines load with their cost not known.
 *   the slice / load    → the row says "cost not known"; the opening receipt line carries `costNotKnown`, never a 0 cost.
 *   a value             → never counts such a line as zero: it is left out and said.
 * Made-up names.
 */

const head = [['SRE HYPER MARKET'], ['From Date : 01/12/2026', '', 'To Date : 08/12/2026'], ['Item Id', 'Item Name', 'MRP', 'Selling', 'Qty', 'Amount', 'Mrp Value', 'Selling Value']];
const LINES = [
  ['1008', 'TEST TEA 250G', '100', '95', '23', '2,021.71', '2300', '2185'],
  ['6001', 'TEST FREE GIFT SOAP', '30', '28', '5', '0', '150', '140'], // Bpal holds no cost: Amount 0
  ['6002', 'TEST MINUS', '40', '38', '3', '-10', '120', '114'], // a negative Amount
  ['6003', 'TEST LOOSE DAL', '120', '110', '2.5', '0.00', '300', '275'], // Amount 0, sold by weight
];
const TOTAL = ['Total : 4', '', '', '', '33.5', '2,011.71', '', ''];
const item = (itemId: string, over: Partial<ResolvedItem> = {}): ResolvedItem => ({
  itemId, name: `ITEM ${itemId}`, sold: 1, excluded: false, loaded: false, barcodes: ['8901234567890'], soldAs: 'pack', department: 'packaged-groceries',
  hsn: '09023020', gstBps: 500, price: { mrp: 10000, sell: 9500, cost: 8790 }, facts: {}, factsToRead: [], gaps: [], fixedBy: {}, ...over,
});
const ITEMS: ResolvedItem[] = [item('1008'), item('6001'), item('6002'), item('6003', { soldAs: 'loose_kg', barcodes: [], department: 'loose-foods' })];
const report = readStockReport([...head, ...LINES, TOTAL]);
const lines = matchOpeningStock(report, ITEMS);
const at = (id: string) => lines.find((l) => l.itemId === id)!;

function panel(items: ResolvedItem[] = ITEMS): CheckPanel {
  const ls = matchOpeningStock(report, items);
  return importChecks({
    files: [{ name: 'EANCODE.xlsx', kind: 'barcodes' }, { name: 'HSN.xlsx', kind: 'hsn' }, { name: 'P1.xlsx', kind: 'purchases' }, { name: 'Stock.xlsx', kind: 'stock' }],
    backupRestoredOn: '2026-12-07', purchases: { rows: 10, from: '2025-12-08', to: '2026-12-07' }, summary: importSummary(items), today: '2026-12-08',
    stock: { asAt: report.asAt!, summary: openingStockSummary(ls, report), lines: ls },
  });
}

describe('OB-958: reading the Stock Report — Amount 0 is a cost NOT KNOWN; a negative Amount stays set aside', () => {
  it('Qty 5 / Amount 0 is read as a line (never refused), its cost not known; Amount −10 is refused with its reason', () => {
    expect(report.problems).toEqual([]);
    expect(report.lines.map((l) => [l.itemId, l.qtyMilli, l.amountMinor, l.costNotKnown ?? false])).toEqual([
      ['1008', 23_000, 202_171, false], ['6001', 5_000, 0, true], ['6003', 2_500, 0, true],
    ]);
    expect(report.refused.map((r) => [r.itemId, r.code])).toEqual([['6002', 'amount_not_above_zero']]);
    expect(report.refused[0]!.reason).toBe('the Amount is -₹10.00 — a negative value at cost is for the old ERP to correct; it is never loaded');
  });

  it('the line goes to the load with its quantity and NO cost — no cost basis, no cost each, never ₹0', () => {
    expect(at('6001')).toMatchObject({ status: 'ready', uom: 'pcs', quantityMinor: 5, costNotKnown: true });
    expect(at('6001').cost).toBeUndefined();
    expect(at('6001').eachMinor).toBeUndefined();
    expect(at('6003')).toMatchObject({ status: 'ready', uom: 'kg', quantityMinor: 2_500, costNotKnown: true });
    expect(at('6002')).toMatchObject({ status: 'set_aside', code: 'amount_not_above_zero' });
    expect(at('1008').costNotKnown).toBeUndefined();
  });

  it('the figures: a cost not known is counted and left OUT of the value (never as zero); the total row still agrees', () => {
    expect(figuresOf(lines.filter((l) => l.status === 'ready'))).toEqual({ lines: 3, pcs: 28, kgGrams: 2_500, otherMilli: 0, valueMinor: 202_171, costNotKnown: 2 });
    const s = openingStockSummary(lines, report);
    expect(s.agrees).toBe(true); // 2,021.71 + 0 + (−10.00) + 0 = 2,011.71 — Bpal's own total row
    expect(s.qtyAgrees).toBe(true);
  });

  it('opening-stock.csv: the value is BLANK and cost_not_known is "yes" — never a value of 0', () => {
    expect(openingStockFile(lines.filter((l) => l.status === 'ready'), '2026-12-08')).toBe([
      'item_code,quantity,uom,value,mrp,selling_price,report_line,as_at,cost_not_known',
      '1008,23,pcs,2021.71,100.00,95.00,4,2026-12-08,',
      '6001,5,pcs,,30.00,28.00,5,2026-12-08,yes',
      '6003,2.5,kg,,120.00,110.00,7,2026-12-08,yes',
    ].join('\r\n') + '\r\n');
  });
});

describe('OB-958: the check panel says how many lines load with their cost not known — amber, never red', () => {
  it('one amber line with the count, English and Tamil; the panel still passes', () => {
    const p = panel();
    expect(p.allPassed).toBe(true);
    const line = p.checks.find((c) => c.id === 'cost-not-known')!;
    expect(line.tone).toBe('warn');
    expect(line.en).toBe('2 item line(s) load with cost not known — type their cost on the office screen “Opening stock cost” (Stock & counts); a second person approves it. Bpal gives them no cost (Amount 0), so their quantity loads and their cost stays "not known" — never zero — and they are left out of every stock value until a person types it. The list: "Show: Cost not known" below.');
    expect(line.ta).toBe('2 பொருள் வரிகள் அடக்க விலை தெரியாமல் ஏறும் — அவற்றின் விலையை அலுவலகத் திரை “தொடக்க இருப்பின் விலை” (சரக்கும் எண்ணிக்கையும்) இல் பதியவும்; இன்னொருவர் ஒப்புக்கொள்வார். Bpal-இல் அவற்றுக்கு அடக்க விலை இல்லை (தொகை 0); அளவு ஏறும், அடக்க விலை "தெரியாது" என்றே இருக்கும் — ஒருபோதும் பூஜ்யம் அல்ல — ஒருவர் பதியும் வரை எந்த இருப்பு மதிப்பிலும் சேராது. பட்டியல்: கீழே "காட்டு: விலை தெரியாதவை".');
    // The negative Amount is still counted with the set-aside lines, in its own words.
    expect(p.checks.find((c) => c.id === 'set-aside')!.en).toBe('1 Stock Report line(s) set aside: 1 a negative Amount in Bpal. They do not load; each reason is in "Download the opening stock lines".');
  });

  it('no line without a cost → no such line on the panel', () => {
    const plain = readStockReport([...head, LINES[0]!, ['Total : 1', '', '', '', '23', '2,021.71', '', '']]);
    const ls = matchOpeningStock(plain, ITEMS);
    const p = importChecks({
      files: [{ name: 'Stock.xlsx', kind: 'stock' }, { name: 'EANCODE.xlsx', kind: 'barcodes' }, { name: 'HSN.xlsx', kind: 'hsn' }, { name: 'P1.xlsx', kind: 'purchases' }],
      backupRestoredOn: '2026-12-07', summary: importSummary(ITEMS), today: '2026-12-08', stock: { asAt: plain.asAt!, summary: openingStockSummary(ls, plain), lines: ls },
    });
    expect(p.checks.some((c) => c.id === 'cost-not-known')).toBe(false);
  });

  it('a line whose item is set aside is counted with the set-aside lines, not as loading', () => {
    const p = panel(ITEMS.map((i) => (i.itemId === '6001' ? { ...i, excluded: true } : i)));
    expect(p.checks.find((c) => c.id === 'cost-not-known')!.en.startsWith('1 item line(s) load with cost not known')).toBe(true);
  });
});

describe('OB-958: the slice stages it as cost NOT KNOWN; a value of 0 without the mark is still refused', () => {
  const DEPT = { categoryId: 'packaged-groceries', name: 'Packaged groceries', regulated: [] as never[] };
  const files = {
    'tax-classes.csv': 'hsn_code,effective_from,rate_percent\n09023020,2026-12-01,5\n',
    'products.csv': 'item_code,description,uom,category,hsn_code\n1008,TEST TEA,pcs,packaged-groceries,09023020\n6001,TEST SOAP,pcs,packaged-groceries,09023020\n6004,TEST OTHER,pcs,packaged-groceries,09023020\n6005,TEST MORE,pcs,packaged-groceries,09023020\n',
    'prices.csv': 'item_code,mrp,selling_price,cost_price\n1008,100,95,87.90\n6001,30,28,20\n6004,30,28,20\n6005,30,28,20\n',
    'opening-stock.csv': [
      'item_code,quantity,uom,value,mrp,selling_price,report_line,as_at,cost_not_known',
      '1008,23,pcs,2021.71,100.00,95.00,4,2026-12-08,',
      '6001,5,pcs,,30.00,28.00,5,2026-12-08,yes',
      '6004,2,pcs,0,30.00,28.00,6,2026-12-08,', // a value of 0 without the mark: refused — a cost is never loaded as zero
      '6005,2,pcs,40.00,30.00,28.00,7,2026-12-08,yes', // a value AND "not known": refused — it cannot be both
    ].join('\n'),
  };
  const staged = stageSlice({ department: DEPT, files });

  it('stages the row with no cost and the mark; quarantines a bare 0 and a contradiction, each said', () => {
    expect(staged.bundle.openingStock).toEqual([
      { productId: '1008', quantityMinor: 23, uom: 'pcs', unitCostMinor: 202_171, unitCostPer: 23, mrpMinor: 10_000, reportLine: 4 },
      { productId: '6001', quantityMinor: 5, uom: 'pcs', unitCostMinor: 0, costNotKnown: true, mrpMinor: 3_000, reportLine: 5 },
    ]);
    expect(staged.exceptions.filter((e) => e.file === 'opening-stock.csv').map((e) => [e.line, e.sourceKey, e.code, e.reason])).toEqual([
      [4, '6004', 'bad_value', 'the value "0" is not an amount in rupees above zero — a cost is never loaded as zero (leave the value blank and write "yes" under cost_not_known when the old ERP has no cost)'],
      [5, '6005', 'bad_value', 'the row gives a value (40.00) AND says its cost is not known — it is one or the other'],
    ]);
    expect(validateBundle(staged.bundle)).toEqual([]);
  });

  it('the load: a 0 cost without the mark is refused; the receipt line carries costNotKnown and no cost of its own', () => {
    const bundle: ExtractBundle = { ...staged.bundle, suppliers: [], customers: [] };
    expect(validateBundle({ ...bundle, openingStock: [{ productId: '6001', quantityMinor: 5, uom: 'pcs', unitCostMinor: 0 }] }))
      .toContain('opening stock row 1 (6001): a unit cost of 0 is never loaded — a stock line with no cost is marked "cost not known" (OB-958)');
    expect(validateBundle({ ...bundle, openingStock: [{ productId: '6001', quantityMinor: 5, uom: 'pcs', unitCostMinor: 100, costNotKnown: true }] }))
      .toContain('opening stock row 1 (6001): a line whose cost is not known carries no cost (OB-958)');
    const req: LoadRequest = {
      target: { targetId: 'rehearsal-1', tenantId: 'ab000000-0000-4000-8000-000000000042', kind: 'rehearsal', label: 'rehearsal tenant' },
      tenantId: 'ab000000-0000-4000-8000-000000000042', demoTenantIds: [], operator: 'u-owner', targetProductCount: 0, extractSealed: true,
      blockingExceptionsOpen: 0, loadId: 'load-2026-12-08', stockLocationId: 'STORE-MAIN', receivedOnDate: '2026-12-08', currency: 'INR',
    };
    const plan = planLoad(bundle, req) as LoadPlanOk;
    expect(plan.ok).toBe(true);
    const receipt = plan.steps.find((s) => s.path === '/v1/inventory/goods-receipt/opening-load-2026-12-08')!;
    const ls = (receipt.body as { lines: Record<string, unknown>[] }).lines;
    expect(ls[1]).toMatchObject({ productId: '6001', countedMinor: 5, costNotKnown: true, unitCost: { minor: 0, currency: 'INR' } });
    expect(ls[0]!['costNotKnown']).toBeUndefined();
  });
});

describe('OB-958: a stock value never counts stock with no cost as zero — it says so', () => {
  const row = (productId: string, minor: number, unvaluedMinor: number) => ({ productId, value: { minor, currency: 'INR' as const }, unvaluedMinor });
  it('the total excludes it and says "N items have no cost yet"', () => {
    expect(notValuedWords([row('1008', 202_171, 0), row('6001', 0, 5), row('6003', 0, 2_500)])).toEqual({ items: 2, words: '₹2,021.71 — 2 items have no cost yet (not in this value)' });
    expect(notValuedWords([row('1008', 202_171, 0), row('6001', 0, 5)])!.words).toBe('₹2,021.71 — 1 item has no cost yet (not in this value)');
    expect(notValuedWords([row('1008', 202_171, 0)])).toBeUndefined();
  });
});
