import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { ERP_NAVIGATION, navigationFor } from '../../apps/web-erp/src/navigation';
import { ROLE_CATALOGUE } from '../../services/api/src/roles';
import { AccessControl } from '../../packages/rbac/src/rbac';

// Owner, 2 Dec 2026: "the user guide and operation guide for each requirement and feature" (M25-FR-04, QG-09). A screen
// nobody explains is a screen a person meets alone; a requirement the index forgets is one nobody can check. So:
//   1. every screen of the office menu that a person can reach (served on the store computer or at head office) is named,
//      by its own on-screen name, in at least one guide sheet (docs/sop/*.en.md);
//   2. every role that has a guide reads, in ITS OWN sheet(s), the name of every screen that role may open;
//   3. docs/guides/coverage.md lists every screen id, every requirement id docs/requirements/index.md lists (M01–M36,
//      D01–D14, WF-01–WF-20) and every module requirement (M##-FR-##) of the module files, each with a status.

const SOP_DIR = 'docs/sop';
const COVERAGE = 'docs/guides/coverage.md';
const flat = (s: string): string => s.split(/\s+/).join(' ').toLowerCase();

/** Each English sheet, keyed by its id (SOP-05 …), its words on one line so a name broken across lines still counts. */
const sheets: ReadonlyMap<string, string> = new Map(
  readdirSync(SOP_DIR).filter((f) => /^sop-\d+-.+\.en\.md$/.test(f)).sort().map((f) => {
    const body = readFileSync(`${SOP_DIR}/${f}`, 'utf8');
    return [/\*\*Sheet id:\*\*\s*(SOP-\d+)/.exec(body)![1]!, flat(body)] as const;
  }),
);

/** The guide sheets each role reads (the role guides of 2 Dec 2026; SOP-18 carries the committee member's block). */
const ROLE_SHEETS: Readonly<Record<string, readonly string[]>> = {
  owner: ['SOP-16', 'SOP-17', 'SOP-18'],
  store_manager: ['SOP-07', 'SOP-08', 'SOP-09'],
  cashier: ['SOP-05', 'SOP-06'],
  accountant: ['SOP-15'],
  chartered_accountant: ['SOP-15'],
  purchase_user: ['SOP-12'],
  purchase_approver: ['SOP-12'],
  receiver_qc: ['SOP-10', 'SOP-11'],
  warehouse_user: ['SOP-10', 'SOP-11'],
  picker: ['SOP-13'],
  delivery_driver: ['SOP-14'],
  platform_admin: ['SOP-19'],
  security_reviewer: ['SOP-19'],
  internal_committee: ['SOP-18'],
};

const reachable = ERP_NAVIGATION.filter((i) => (i.served ?? 'box') === 'box');
const named = (label: string, ids: readonly string[]): boolean => ids.some((id) => (sheets.get(id) ?? '').includes(flat(label)));

describe('guardrail: every screen has a guide, and the coverage index misses nothing', () => {
  it('every reachable screen of the office menu is named in at least one guide sheet', () => {
    expect(reachable.length).toBeGreaterThan(100);
    const missing = reachable.filter((i) => !named(i.label, [...sheets.keys()])).map((i) => `${i.id} ("${i.label}")`);
    expect(missing, 'screens no guide sheet names — add a short block to the sheet of a role that opens it').toEqual([]);
  });

  it('every role with a guide finds every screen it may open named in its own sheet(s)', () => {
    const access = new AccessControl(ROLE_CATALOGUE, Object.keys(ROLE_SHEETS).map((roleId) => ({ userId: `u-${roleId}`, roleId, branchScope: ['store-1'] })));
    const gaps: string[] = [];
    for (const [roleId, ids] of Object.entries(ROLE_SHEETS)) {
      expect(ROLE_CATALOGUE.some((r) => r.id === roleId), roleId).toBe(true);
      for (const id of ids) expect(sheets.has(id), `${roleId}: ${id}`).toBe(true);
      const screens = navigationFor(access, { userId: `u-${roleId}`, branchId: 'store-1' }).flatMap((g) => g.items);
      for (const s of screens) if ((s.served ?? 'box') === 'box' && !named(s.label, ids)) gaps.push(`${roleId}: ${s.id} ("${s.label}") not in ${ids.join(', ')}`);
    }
    expect(gaps).toEqual([]);
  });

  it('docs/guides/coverage.md lists every screen id', () => {
    expect(existsSync(COVERAGE), `${COVERAGE} is missing`).toBe(true);
    const coverage = readFileSync(COVERAGE, 'utf8');
    const missing = ERP_NAVIGATION.filter((i) => !coverage.includes(`| \`${i.id}\` |`)).map((i) => i.id);
    expect(missing).toEqual([]);
  });

  it('docs/guides/coverage.md lists every requirement id the index lists, each with a status', () => {
    expect(existsSync(COVERAGE), `${COVERAGE} is missing`).toBe(true);
    const coverage = readFileSync(COVERAGE, 'utf8');
    const index = readFileSync('docs/requirements/index.md', 'utf8');
    const ids = [
      ...[...index.matchAll(/^\| (M\d\d|D\d\d|WF-\d\d) \|/gm)].map((m) => m[1]!),
      ...readdirSync('docs/requirements').filter((f) => /^M\d\d\.md$/.test(f)).sort()
        .flatMap((f) => [...readFileSync(`docs/requirements/${f}`, 'utf8').matchAll(/^## (M\d\d-FR-\d\d) — /gm)].map((m) => m[1]!)),
    ];
    expect(ids.filter((i) => /^M\d\d$/.test(i))).toHaveLength(36);
    expect(ids.filter((i) => /^D\d\d$/.test(i))).toHaveLength(14);
    expect(ids.filter((i) => /^WF-\d\d$/.test(i))).toHaveLength(20);
    expect(ids.filter((i) => /-FR-/.test(i)).length).toBeGreaterThanOrEqual(144);
    const STATUS = /\| (Explained|Runs by itself|Not in use yet|Not explained yet \(gap\)) \|/;
    const missing = ids.filter((id) => {
      const row = coverage.split('\n').find((l) => l.startsWith(`| ${id} |`));
      // A module row (M01) carries its requirements' tally; every other row carries one status.
      return row === undefined || (!/^M\d\d$/.test(id) && !STATUS.test(row));
    });
    expect(missing, 'requirement ids with no row (or no status) in docs/guides/coverage.md').toEqual([]);
  });
});
