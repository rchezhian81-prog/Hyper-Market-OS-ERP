import { describe, it, expect } from 'vitest';
import {
  amountToPaise, costEach, exactCost, isStockReportHeader, matchOpeningStock, milliText, openingStockFile, openingStockSummary, quantityToMilli,
  readStockReport, rupeesText,
} from '../../packages/migration/src/bpal-stock-report';
import type { ResolvedItem } from '../../packages/migration/src/old-system-import';
import { stageSlice } from '../../packages/migration/src/slice-import';
import { validateBundle } from '../../packages/migration/src/load';
import { valueAtCost } from '../../packages/contracts/src/quantity';

/**
 * OB-940 (owner, 2 Dec 2026, in writing: "opening stock A") · D-165 — the opening stock is read from Bpal's Stock Report →
 * Stock Summary → Product Summary, as the owner's photo of it shows: Item Id · Item Name · MRP · Selling · Qty · Amount ·
 * Mrp Value · Selling Value, From/To Date (day first) above, a total row below, Indian grouping, and the SAME item on two
 * lines at two prices (1033 at MRP 210 selling 185 Qty 23, and MRP 210 selling 190 Qty 30). "Amount" is the value at cost:
 * 1008, Qty 23, Amount 2,021.71 → 87.90 each — which does NOT divide into whole paise, so the value is kept to the paisa
 * and the per-unit figure is only SHOWN rounded. Made-up names; the photo's item ids and figures.
 */

const HEADER = ['Item Id', 'Item Name', 'MRP', 'Selling', 'Qty', 'Amount', 'Mrp Value', 'Selling Value'];
const GRID: string[][] = [
  ['SRE HYPER MARKET'], ['Stock Summary - Product Summary'],
  ['From Date : 02/12/2026', '', 'To Date : 02/12/2026'],
  HEADER,
  ['1008', 'TEST TEA 250G', '100', '95', '23', '2,021.71', '2300', '2185'],
  ['1033', 'TEST OIL 1L', '210', '185', '23', '4,140.00', '4830', '4255'],
  ['1033', 'TEST OIL 1L', '210', '190', '30', '5,400.00', '6300', '5700'],
  ['1051', 'TEST GHEE 200ML', '185', '170', '10', '1,500.00', '1850', '1700'],
  ['1051', 'TEST GHEE 200ML', '185', '175', '5', '760.50', '925', '875'],
  ['1054', 'TEST HONEY 500G', '320', '300', '4', '1,100.00', '1280', '1200'],
  ['1054', 'TEST HONEY 500G', '320', '310', '2', '560.00', '640', '620'],
  ['1105', 'TEST CIGARETTES', '45', '40', '100', '3,500.00', '4500', '4000'],
  ['1105', 'TEST CIGARETTES', '45', '42', '50', '1,800.00', '2250', '2100'],
  ['2001', 'TEST SUGAR LOOSE', '48', '45', '12.345', '555.53', '592.56', '555.53'],
  ['3001', 'TEST NOT IN THE REPORTS', '60', '55', '2,000', '1,00,000.00', '120000', '110000'],
  ['4001', 'TEST ZERO', '10', '9', '0', '0', '0', '0'],
  ['4002', 'TEST NEGATIVE', '10', '9', '-2', '-100', '-20', '-18'],
  ['4003', 'TEST BAD QTY', '10', '9', 'abc', '10', '', ''],
  ['4004', 'TEST NO QTY', '10', '9', '', '250.00', '', ''],
  ['4005', 'TEST BAD AMOUNT', '10', '9', '3', '12.345', '', ''],
  ['Total : 16', '', '', '', '2,248.345', '1,21,497.74', '', ''],
];

const item = (itemId: string, over: Partial<ResolvedItem> = {}): ResolvedItem => ({
  itemId, name: `ITEM ${itemId}`, sold: 1, excluded: false, loaded: false, barcodes: ['8901234567890'], soldAs: 'pack', department: 'packaged-groceries',
  hsn: '09023020', gstBps: 500, price: { mrp: 10000, sell: 9500, cost: 8790 }, facts: {}, factsToRead: [], gaps: [], fixedBy: {}, ...over,
});
const ITEMS: ResolvedItem[] = [
  item('1008'),
  item('1033', { gaps: [{ kind: 'tax', why: 'two readings' }] }),
  item('1051', { loaded: true }),
  item('1054', { excluded: true }),
  item('1105', { gaps: [{ kind: 'setup', why: 'tobacco' }] }),
  item('2001', { soldAs: 'loose_kg', barcodes: [] }),
];

describe('OB-940: reading the numbers as Bpal writes them', () => {
  it('Indian grouping, the rupee sign and Excel\'s float noise read to the paisa; a third decimal is not paise', () => {
    expect(amountToPaise('1,10,57,948.54')).toBe(1_105_794_854);
    expect(amountToPaise('₹ 2,021.71')).toBe(202_171);
    expect(amountToPaise('2021.7100000000001')).toBe(202_171);
    expect(amountToPaise('12.345')).toBeUndefined();
    expect(amountToPaise('abc')).toBeUndefined();
    expect(quantityToMilli('12.345')).toBe(12_345);
    expect(quantityToMilli('1,250')).toBe(1_250_000);
    expect(quantityToMilli('1.2345')).toBeUndefined();
    expect(milliText(12_345)).toBe('12.345');
    expect(milliText(23_000)).toBe('23');
    expect(rupeesText(1_105_794_854)).toBe('₹1,10,57,948.54');
    expect(rupeesText(202_171)).toBe('₹2,021.71');
  });

  it('the Stock Report is told apart by its columns (any case or spacing), never the purchase report', () => {
    expect(isStockReportHeader(HEADER)).toBe(true);
    expect(isStockReportHeader(['ITEM ID', 'item name', 'mrp', 'SELLING', 'qty', 'AMOUNT'])).toBe(true);
    expect(isStockReportHeader(['Purc Date', 'Item Id', 'MRP', 'Selling', 'Qty', 'Amount'])).toBe(false);
    expect(isStockReportHeader(['Item Id', 'Item Name', 'EanCode'])).toBe(false);
  });
});

describe('OB-940: the Stock Report → its lines, each read or refused with its reason', () => {
  const report = readStockReport(GRID);

  it('reads the To Date (day first) as the day the stock is true at, and the From Date', () => {
    expect(report.problems).toEqual([]);
    expect(report.asAt).toBe('2026-12-02');
    expect(report.fromDate).toBe('2026-12-02');
  });

  it('keeps every good line — the same item at two prices stays two lines — and the total row as the total', () => {
    expect(report.lines.map((l) => l.itemId)).toEqual(['1008', '1033', '1033', '1051', '1051', '1054', '1054', '1105', '1105', '2001', '3001']);
    expect(report.lines.filter((l) => l.itemId === '1033').map((l) => [l.mrpMinor, l.sellMinor, l.qtyMilli, l.amountMinor])).toEqual([[21_000, 18_500, 23_000, 414_000], [21_000, 19_000, 30_000, 540_000]]);
    expect(report.lines[0]).toEqual({ line: 5, itemId: '1008', name: 'TEST TEA 250G', mrpMinor: 10_000, sellMinor: 9_500, qtyMilli: 23_000, amountMinor: 202_171 });
    expect(report.total).toEqual({ line: 21, items: 16, qtyMilli: 2_248_345, amountMinor: 12_149_774 });
  });

  it('refuses a zero or negative Qty, an unreadable number, and an Amount with no Qty — each said, never dropped', () => {
    expect(report.refused.map((r) => [r.itemId, r.code])).toEqual([
      ['4001', 'qty_not_above_zero'], ['4002', 'qty_not_above_zero'], ['4003', 'qty_unreadable'], ['4004', 'amount_without_qty'], ['4005', 'amount_unreadable'],
    ]);
    expect(report.refused.find((r) => r.itemId === '4004')!.reason).toBe('the report gives an Amount (250.00) but no Qty — a value with no quantity is not stock');
    expect(report.lines.length + report.refused.length).toBe(16);
  });

  it('a report whose To Date cannot be read is refused as a whole — the day is never guessed', () => {
    const r = readStockReport([['SRE HYPER MARKET'], HEADER, ['1008', 'TEST TEA', '100', '95', '23', '2021.71', '', '']]);
    expect(r.lines).toEqual([]);
    expect(r.problems.join(' ')).toContain('To Date could not be read');
    // The date in the next cell, or as Excel's own day number, reads too.
    expect(readStockReport([['From Date', '01/12/2026', 'To Date', '46358'], HEADER, ['1008', 'T', '1', '1', '1', '1', '', '']]).asAt).toBe('2026-12-02');
  });
});

describe('OB-940 MONEY: the line\'s value is kept to the paisa; the cost each is only shown rounded', () => {
  it('23 at ₹2,021.71 — the cost is carried as "₹2,021.71 for 23", so the receipt values it at exactly ₹2,021.71', () => {
    const cost = exactCost(202_171, 23, 'pcs');
    expect(cost).toEqual({ minor: 202_171, per: 23 });
    expect(valueAtCost(23, 'pcs', cost)).toBe(202_171);
    const each = costEach(202_171, 23, 'pcs');
    expect(each.eachMinor).toBe(8_790);
    expect(each.words).toBe('cost ₹87.90 a piece is shown rounded: 23 × ₹87.90 = ₹2,021.70, but the report says ₹2,021.71 — the receipt keeps ₹2,021.71 exactly (1 paise more than the rounded figure), nothing is lost or added');
  });

  it('a cost that divides evenly carries no "for so many"; kg is to the gram and still exact', () => {
    expect(exactCost(414_000, 23, 'pcs')).toEqual({ minor: 18_000 });
    expect(costEach(414_000, 23, 'pcs')).toEqual({ eachMinor: 18_000, exact: true });
    const kg = exactCost(55_553, 12_345, 'kg');
    expect(valueAtCost(12_345, 'kg', kg)).toBe(55_553);
    expect(costEach(55_553, 12_345, 'kg').eachMinor).toBe(4_500);
  });
});

describe('OB-940: each line\'s place against the import\'s items', () => {
  const lines = matchOpeningStock(readStockReport(GRID), ITEMS);
  const at = (line: number) => lines.find((l) => l.line === line)!;

  it('ready, waiting for its item, loaded with its item, or set aside with its reason', () => {
    expect(lines.map((l) => [l.line, l.itemId, l.status])).toEqual([
      [5, '1008', 'ready'], [6, '1033', 'waiting'], [7, '1033', 'waiting'], [8, '1051', 'loaded'], [9, '1051', 'loaded'],
      [10, '1054', 'set_aside'], [11, '1054', 'set_aside'], [12, '1105', 'set_aside'], [13, '1105', 'set_aside'], [14, '2001', 'ready'], [15, '3001', 'set_aside'],
      [16, '4001', 'set_aside'], [17, '4002', 'set_aside'], [18, '4003', 'set_aside'], [19, '4004', 'set_aside'], [20, '4005', 'set_aside'],
    ]);
    expect(at(6).reason).toBe('waits for item 1033: 1 gap(s) to fix on this page — its stock loads with it');
    expect(at(10).code).toBe('left_out_of_the_load');
    expect(at(12).reason).toContain('set up on the Products page (tobacco, medicines or gold are never loaded from the old system)');
    expect(at(15).reason).toBe('item 3001 is not in the barcode (EANCODE), HSN or purchase report, so it is not in this load — its stock is not loaded');
  });

  it('pieces for a pack, kg for an item sold by weight — the quantity in the ledger\'s own steps', () => {
    expect([at(5).uom, at(5).quantityMinor, at(5).cost, at(5).eachMinor]).toEqual(['pcs', 23, { minor: 202_171, per: 23 }, 8_790]);
    expect(at(5).roundingWords).toContain('₹2,021.71 exactly');
    expect([at(14).uom, at(14).quantityMinor]).toEqual(['kg', 12_345]);
    expect(valueAtCost(12_345, 'kg', at(14).cost!)).toBe(55_553);
  });

  it('a part quantity of an item sold in pieces is set aside, with what to do', () => {
    const part = matchOpeningStock({ lines: [{ line: 5, itemId: '1008', name: 'T', qtyMilli: 2_500, amountMinor: 20_000 }], refused: [] }, ITEMS);
    expect(part[0]!.status).toBe('set_aside');
    expect(part[0]!.reason).toContain('mark it "Sold loose" (by weight)');
  });

  it('the figures — lines, quantity per unit and value — and the report\'s total row agree to the paisa, or the difference is said', () => {
    const report = readStockReport(GRID);
    const s = openingStockSummary(lines, report);
    expect(s.byStatus.ready).toEqual({ lines: 2, pcs: 23, kgGrams: 12_345, otherMilli: 0, valueMinor: 257_724, costNotKnown: 0 });
    expect(s.byStatus.waiting).toEqual({ lines: 2, pcs: 53, kgGrams: 0, otherMilli: 0, valueMinor: 954_000, costNotKnown: 0 });
    expect(s.agrees).toBe(true);
    expect(s.words).toBe('The lines add up to ₹1,21,497.74 — exactly the report\'s total row (16 item line(s)).');
    expect(s.roundedLines).toBe(2); // 1008 (23 at ₹2,021.71) and the sugar (12.345 kg at ₹555.53)
    const off = openingStockSummary(lines, { asAt: report.asAt, total: { line: 21, amountMinor: 12_149_775 } });
    expect(off.agrees).toBe(false);
    expect(off.differenceMinor).toBe(1);
    expect(off.words).toContain('a difference of ₹0.01 (the total is more) — 1 line(s) whose Amount could not be read are not in the lines\' figure');
  });

  it('the lines going into a load → opening-stock.csv, one row per report line, as at the To Date', () => {
    const file = openingStockFile(lines.filter((l) => l.status === 'ready'), '2026-12-02');
    // OB-958: a ninth column, cost_not_known — blank for a line with its cost.
    expect(file).toBe('item_code,quantity,uom,value,mrp,selling_price,report_line,as_at,cost_not_known\r\n1008,23,pcs,2021.71,100.00,95.00,5,2026-12-02,\r\n2001,12.345,kg,555.53,48.00,45.00,14,2026-12-02,\r\n');
  });
});

describe('OB-940: the slice stages the opening stock of its own items only — exactly, two prices as two lines', () => {
  const DEPT = { categoryId: 'packaged-groceries', name: 'Packaged groceries', regulated: [] as never[] };
  const files = {
    'tax-classes.csv': 'hsn_code,effective_from,rate_percent\n09023020,2026-12-01,5\n',
    'products.csv': 'item_code,description,uom,category,hsn_code\n1008,TEST TEA,pcs,packaged-groceries,09023020\n1033,TEST OIL,pcs,packaged-groceries,09023020\n2001,TEST SUGAR,kg,packaged-groceries,09023020\n',
    'prices.csv': 'item_code,mrp,selling_price,cost_price\n1008,100,95,87.90\n1033,210,190,180\n2001,48,45,45\n',
    'opening-stock.csv': [
      'item_code,quantity,uom,value,mrp,selling_price,report_line,as_at',
      '1008,23,pcs,2021.71,100.00,95.00,5,2026-12-02',
      '1033,23,pcs,4140.00,210.00,185.00,6,2026-12-02',
      '1033,30,pcs,5400.00,210.00,190.00,7,2026-12-02',
      '2001,12.345,kg,555.53,48.00,45.00,14,2026-12-02',
      '9999,1,pcs,10.00,,,15,2026-12-02',
      '1008,1,kg,10.00,,,16,2026-12-02',
      '1008,1,pcs,10.00,,,17,2026-12-03',
      '1008,2.5,pcs,10.00,,,18,2026-12-02',
    ].join('\n'),
  };
  const staged = stageSlice({ department: DEPT, files });

  it('stages every good line with its value to the paisa and its MRP; the as-at day is the To Date', () => {
    expect(staged.openingStockAsAt).toBe('2026-12-02');
    expect(staged.bundle.openingStock).toEqual([
      { productId: '1008', quantityMinor: 23, uom: 'pcs', unitCostMinor: 202_171, unitCostPer: 23, mrpMinor: 10_000, reportLine: 5 },
      { productId: '1033', quantityMinor: 23, uom: 'pcs', unitCostMinor: 18_000, mrpMinor: 21_000, reportLine: 6 },
      { productId: '1033', quantityMinor: 30, uom: 'pcs', unitCostMinor: 18_000, mrpMinor: 21_000, reportLine: 7 },
      { productId: '2001', quantityMinor: 12_345, uom: 'kg', unitCostMinor: 55_553_000 / 5, unitCostPer: 12_345 / 5, mrpMinor: 4_800, reportLine: 14 },
    ]);
    const total = staged.bundle.openingStock.reduce((n, r) => n + valueAtCost(r.quantityMinor, r.uom, { minor: r.unitCostMinor, ...(r.unitCostPer === undefined ? {} : { per: r.unitCostPer }) }), 0);
    expect(total).toBe(202_171 + 414_000 + 540_000 + 55_553);
    expect(validateBundle(staged.bundle)).toEqual([]); // two lines of one item are two lines, not a double count
    expect(staged.counts['opening-stock.csv']).toEqual({ rows: 8, staged: 4, quarantined: 4 });
  });

  it('quarantines stock for an item not in the slice, in another unit, on another day, or a part of a piece — each with its reason', () => {
    expect(staged.exceptions.filter((e) => e.file === 'opening-stock.csv').map((e) => [e.line, e.sourceKey, e.code])).toEqual([
      [6, '9999', 'unknown_item'], [7, '1008', 'unit_differs'], [8, '1008', 'bad_value'], [9, '1008', 'bad_value'],
    ]);
  });

  it('a slice without opening-stock.csv stages no stock — and its digest is what it always was', () => {
    const rest: Partial<typeof files> = { ...files };
    delete rest['opening-stock.csv'];
    const without = stageSlice({ department: DEPT, files: rest });
    expect(without.bundle.openingStock).toEqual([]);
    expect(without.openingStockAsAt).toBeUndefined();
    expect(without.digest).not.toBe(staged.digest);
  });
});
