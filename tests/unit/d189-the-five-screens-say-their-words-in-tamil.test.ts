import { describe, it, expect } from 'vitest';
import { gateReasons, type GateRead } from '../../apps/web-erp/src/adoption-session';
import { legalFigureLabel, legalMissingWords, legalUnitWords, particularLabel } from '../../apps/web-erp/src/payroll-statutory-session';
import { ACCOUNT_WORDS, accountWords } from '../../apps/web-erp/src/posting-map-session';
import { PAYROLL_FIGURES, PAYROLL_FIGURE_KEYS, PAYSLIP_PARTICULAR_KEYS, PAYSLIP_PARTICULARS, figureStatuses, UNSET_PAYROLL_LEGAL_SETTINGS } from '../../packages/payroll/src/legal-settings';
import { DEFAULT_RETAIL_POSTING_MAP } from '../../packages/finance/src/day-book';
import { SUGGESTED_ACCOUNT_CLASSES } from '../../services/finance/src/period-books';
import { adoptionGate } from '../../packages/workforce/src/adoption-gate';

/**
 * **D-189 (outside usability audit, 11 Dec 2026 · OB-967): the words head office sends in English on three of the five
 * screens are said in Tamil by the page** — the adoption gate's reasons, the payroll legal figures and payslip particulars,
 * and the posting map's accounts. Each list is held to the source that produces the English, so a new key fails here.
 */

const TAMIL = /[஀-௿]/;
/** An English word left in a Tamil line (abbreviations and codes the shop reads in English are allowed). */
const ENGLISH_WORD = /\b(?!(?:EPF|ESI|PF|UAN|GST|CGST|SGST|IGST|UPI|ERP)\b)[A-Za-z]{2,}\b(?!-)/;

describe('D-189: the five screens say head office\'s words in Tamil', () => {
  it('the adoption gate: one Tamil line for each of head office\'s lines, from its own readings', () => {
    const gate = adoptionGate({
      roles: ['cashier', 'store_manager', 'accountant'],
      curricula: new Map([['store_manager', { roleId: 'store_manager', version: 1, approvedBy: 'u-owner', approvedAt: '2026-12-01T00:00:00Z', items: [{ itemId: 'SOP-01', title: 'x', source: 'SOP-01' }] }],
        ['accountant', { roleId: 'accountant', version: 1, approvedBy: 'u-owner', approvedAt: '2026-12-01T00:00:00Z', items: [] }]]) as never,
      peopleOf: (r: string) => (r === 'store_manager' ? [{ employeeId: 'e1', name: 'Meena', branchId: 'S1', roles: ['store_manager'], active: true }] : []) as never,
      training: [], sops: [{ sopId: 'SOP-02', version: 1, forRoles: ['store_manager'] }] as never, acknowledgements: [],
      departments: [{ departmentId: 'd1', name: 'Dairy' }], champions: new Map(), activeStaff: [],
    }) as unknown as GateRead;
    expect(gate.why.length).toBeGreaterThanOrEqual(3);
    const ta = gateReasons('ta', gate, (id) => `[${id}]`);
    expect(ta.length).toBe(gate.why.length);
    for (const line of ta) { expect(line).toMatch(TAMIL); expect(line.replace(/\[[a-z_]+\]/g, '').replace(/\([^)]*\)/g, ''), line).not.toMatch(/\b(?!SOP\b|Meena\b|Dairy\b)[A-Za-z]{3,}\b(?!-)/); }
    expect(gateReasons('en', gate, (id) => id)).toEqual(gate.why);
  });

  it('the payroll legal figures, their units and gaps, and every payslip particular have Tamil words', () => {
    for (const key of PAYROLL_FIGURE_KEYS) {
      const ta = legalFigureLabel('ta', { key, label: PAYROLL_FIGURES[key].label });
      expect(ta, key).toMatch(TAMIL); expect(ta, key).not.toMatch(ENGLISH_WORD);
      expect(legalUnitWords('ta', PAYROLL_FIGURES[key].unit), key).toMatch(TAMIL);
    }
    for (const f of figureStatuses(UNSET_PAYROLL_LEGAL_SETTINGS)) {
      const ta = legalMissingWords('ta', f.missing!);
      expect(ta).toMatch(TAMIL); expect(ta).not.toMatch(ENGLISH_WORD);
    }
    expect(legalMissingWords('ta', 'needs a rate of at least 200% (overtime below 2×)')).toMatch(TAMIL);
    for (const key of PAYSLIP_PARTICULAR_KEYS) {
      const ta = particularLabel('ta', { key, label: PAYSLIP_PARTICULARS[key].label });
      expect(ta, key).toMatch(TAMIL); expect(ta, key).not.toMatch(ENGLISH_WORD);
    }
    expect(legalFigureLabel('en', { key: 'pfEmployeeRateBps', label: 'L' })).toBe('L');
  });

  it('every account the suggested map and the books name has a plain name in both languages; the code stays the key', () => {
    const accounts = new Set([...Object.keys(SUGGESTED_ACCOUNT_CLASSES), ...DEFAULT_RETAIL_POSTING_MAP.rules.flatMap((r) => r.legs.map((l) => l.account))]);
    expect(accounts.size).toBeGreaterThan(20);
    for (const a of accounts) {
      expect(ACCOUNT_WORDS[a], a).toBeDefined();
      expect(accountWords('ta', a)).toMatch(TAMIL);
      expect(accountWords('ta', a), a).not.toMatch(ENGLISH_WORD);
      expect(accountWords('en', a)).not.toMatch(/_/);
    }
    expect(accountWords('ta', 'my_own_account')).toBe('my_own_account');
  });
});
