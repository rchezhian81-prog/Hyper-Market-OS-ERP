import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { STORE_DEPARTMENTS } from '../../packages/migration/src/bpal-slice';

/**
 * Owner's pending list (27 Nov 2026), item E10: "Give me ONE list of every export I must take from Bpal, department by
 * department, with the exact report name, the format, and how to check the backup (MG-02). Write it so store staff can
 * follow it."
 *
 * The staff list is docs/runbooks/bpal-full-load-export-sheet.md. Bpal's exports carry no department: the store PC works
 * each item's department out of its HSN code (STORE_DEPARTMENTS, OB-800). So the list must name EVERY department the
 * store PC uses — a department added to the code and missing from the staff list would leave staff not knowing what to
 * take for it — and say, for each, the three reports by their exact names and the file format. It must start with the
 * backup check, and it must say plainly where a report's name is not yet confirmed on the Bpal screen (never a guess).
 */
const SHEET = readFileSync('docs/runbooks/bpal-full-load-export-sheet.md', 'utf8');
const section = (heading: RegExp): string => {
  const at = SHEET.search(heading);
  if (at < 0) return '';
  const rest = SHEET.slice(at + 1);
  const next = rest.search(/\n### /);
  return next < 0 ? rest : rest.slice(0, next);
};

describe('the Bpal export list for staff (E10)', () => {
  const byDept = section(/\n### 2\. /);

  it('has a department-by-department section naming every department the store PC loads into', () => {
    expect(byDept).not.toBe('');
    for (const d of STORE_DEPARTMENTS) expect(byDept, `department "${d.name}" is missing from the staff list`).toContain(d.name);
  });

  it('names the goods that never load from Bpal (tobacco, medicines, gold and silver)', () => {
    for (const w of ['Tobacco', 'Medicines', 'Gold']) expect(byDept).toContain(w);
  });

  it('gives each report by its exact name and the file format', () => {
    for (const r of ['EANCODE', 'HSN', 'Product wise Detail Report']) expect(byDept).toContain(r);
    expect(byDept).toContain('Excel (.xlsx)');
  });

  it('starts with the backup check (MG-02), before any export', () => {
    expect(SHEET.indexOf('backup check (MG-02)')).toBeGreaterThan(-1);
    expect(SHEET.indexOf('backup check (MG-02)')).toBeLessThan(SHEET.search(/\n### 2\. /));
  });

  it('marks a report name not yet seen on the Bpal screen as "confirm on the Bpal screen", never a guess', () => {
    const daily = section(/\n### 3\. /);
    expect(daily).toContain('item-wise sales report');
    expect(daily).toContain('bill-wise');
    expect(daily).toContain('confirm on the Bpal screen');
  });
});
