import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { FINDING_KIND_WORDS, FINDING_KINDS, kindWords, kindTodo } from '../../apps/web-erp/src/findings-session';

/**
 * **D-189 (outside usability audit, 11 Dec 2026 · OB-967): every finding head office raises on a bill has a plain-words
 * name and a "what to do", in English AND Tamil.**
 *
 * The audit found the Bill findings page headed its groups with head office's raw codes (`cashier_not_verified_at_store`,
 * `product_not_in_catalogue`) — on the English screen and the Tamil one. The codes are listed from the code that produces
 * them: the `SaleExceptionKind` union in services/pos/src/sale-intake.ts (the sale intake's checks, the till vouchers'
 * coupon and gift-card findings, the resend check's receipt and loyalty findings). A kind added there without words here
 * fails this test.
 */

const TAMIL = /[஀-௿]/;
const RAW_CODE = /[a-z]+_[a-z0-9_]+/;

/** Every kind the sale intake's union names, read from its source. */
function unionKinds(): string[] {
  const src = readFileSync('services/pos/src/sale-intake.ts', 'utf8');
  const start = src.indexOf('export type SaleExceptionKind =');
  const end = src.indexOf(';', src.indexOf("| 'sold_on_an_unsupported_app_version'", start));
  expect(start, 'the SaleExceptionKind union is found').toBeGreaterThan(-1);
  return [...src.slice(start, end).matchAll(/\|\s*'([a-z0-9_]+)'/g)].map((m) => m[1]!);
}

/** Kinds the other producers raise straight into the findings stream (they must also be in the union). */
function otherProducerKinds(): string[] {
  const files = ['services/customer/src/till-vouchers.ts', 'services/pos/src/index.ts'];
  return files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/kind:\s*(?:overLimit \? )?'([a-z_]+)'(?:\s*:\s*'([a-z_]+)')?,\s*severity:/g)].flatMap((m) => [m[1]!, ...(m[2] ? [m[2]] : [])]));
}

describe('D-189: every bill finding has plain words in English and Tamil', () => {
  const kinds = unionKinds();

  it('the union is read (there are many kinds), and the other producers raise only kinds of the union', () => {
    expect(kinds.length).toBeGreaterThanOrEqual(40);
    expect(kinds).toContain('cashier_not_verified_at_store');
    expect(kinds).toContain('product_not_in_catalogue');
    const others = otherProducerKinds();
    expect(others.length).toBeGreaterThan(0);
    for (const k of others) expect(kinds, k).toContain(k);
  });

  it('every kind of the union has a name and a "what to do" in both languages — plain words, never a code', () => {
    const missing = kinds.filter((k) => !(FINDING_KINDS as readonly string[]).includes(k));
    expect(missing, 'kinds with no words on the Bill findings page').toEqual([]);
    for (const k of kinds) {
      const w = (FINDING_KIND_WORDS as Record<string, { en: string; ta: string; todoEn: string; todoTa: string }>)[k]!;
      for (const [part, text] of Object.entries(w)) {
        expect(text.trim(), `${k}.${part}`).not.toBe('');
        expect(text, `${k}.${part} is plain words, not a code`).not.toMatch(RAW_CODE);
      }
      expect(w.ta, `${k}: Tamil name`).toMatch(TAMIL);
      expect(w.todoTa, `${k}: Tamil what to do`).toMatch(TAMIL);
      expect(w.en, `${k}: English name`).not.toMatch(TAMIL);
      expect(w.todoEn, `${k}: English what to do`).not.toMatch(TAMIL);
      expect(kindWords('en', k)).toBe(w.en);
      expect(kindWords('ta', k)).toBe(w.ta);
      expect(kindTodo('ta', k)).toBe(w.todoTa);
    }
  });

  it('the two kinds the audit saw read in plain words', () => {
    expect(kindWords('en', 'cashier_not_verified_at_store')).toBe('Not confirmed as signed in at a till');
    expect(kindWords('ta', 'cashier_not_verified_at_store')).toBe('கல்லாவில் உள்நுழைந்தவர் என உறுதிசெய்யப்படவில்லை');
    expect(kindWords('en', 'product_not_in_catalogue')).toBe('Sold an item head office does not have');
    expect(kindWords('ta', 'product_not_in_catalogue')).toMatch(TAMIL);
  });

  it('a kind this page does not know yet is named in plain words, never by its code; it has no "what to do" of the page\'s own', () => {
    expect(kindWords('en', 'a_new_rule')).not.toMatch(RAW_CODE);
    expect(kindWords('ta', 'a_new_rule')).toMatch(TAMIL);
    expect(kindTodo('ta', 'a_new_rule')).toBeNull();
  });
});
