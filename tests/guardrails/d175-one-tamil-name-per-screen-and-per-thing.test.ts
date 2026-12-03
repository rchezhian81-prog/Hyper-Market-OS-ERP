import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ERP_NAVIGATION } from '../../apps/web-erp/src/navigation';

/**
 * **D-175 (option C, 3 Dec 2026) — one Tamil name for one thing.** Found while writing the guides: a Tamil reader met the
 * same screen or the same person under two Tamil names, or one Tamil word for two different things.
 *
 *   1. A screen's Tamil title is its Tamil menu label: every word list that names a menu item's English label as a page
 *      `title` also carries that item's Tamil label as a `title` (14 screens said something else; the menu's word — the
 *      one the help sheets use — was kept, decided under OB-801).
 *   2. "Price list" is விலைப் பட்டியல் (the Price lists menu's word); விலைப்பட்டியல் is the invoice's word across the
 *      product, so no word that says "price list" in English uses it in Tamil.
 *   3. The chartered accountant is பட்டயக் கணக்காளர் (the role's own Tamil name): never தணிக்கையாளர் (the auditor's
 *      word), never a bare கணக்காளர் (the accountant's word) — and the approval that gives the CA's role carries one name,
 *      the Platform screen's button, on Approvals and on the sheets.
 */

const TAMIL = /[\u0B80-\u0BFF]/;
const SRC = 'apps/web-erp/src';
const WEB = 'apps/web-erp/web';
const wordFiles = (): { file: string; text: string }[] => [
  ...readdirSync(SRC).filter((f) => f.endsWith('.ts')).map((f) => join(SRC, f)),
  ...readdirSync(WEB).filter((f) => f.endsWith('.js') && !f.includes('bundle') && f !== 'sw.js').map((f) => join(WEB, f)),
].map((file) => ({ file, text: readFileSync(file, 'utf8') }));
const FILES = wordFiles();
const quoted = (s: string): string => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const titleRe = (s: string): RegExp => new RegExp(`\\btitle:\\s*${quoted(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

/** Every `key: 'value'` of a word list, by key, in file order; an English and a Tamil value of one key are a pair when the
 *  key has as many of each (a word list's en and ta halves) — otherwise the key is not judged (no false alarm). */
function pairs(text: string): { key: string; en: string; ta: string }[] {
  const byKey = new Map<string, string[]>();
  for (const m of text.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*'((?:\\.|[^'\\])*)'/g)) {
    const list = byKey.get(m[1]!) ?? [];
    list.push(m[2]!.replace(/\\'/g, "'"));
    byKey.set(m[1]!, list);
  }
  const out: { key: string; en: string; ta: string }[] = [];
  for (const [key, values] of byKey) {
    const en = values.filter((v) => !TAMIL.test(v));
    const ta = values.filter((v) => TAMIL.test(v));
    if (ta.length === 0 || en.length !== ta.length) continue;
    en.forEach((e, i) => out.push({ key, en: e, ta: ta[i]! }));
  }
  return out;
}

describe('D-175 — one Tamil name per screen and per thing', () => {
  it('a screen\'s Tamil title is its Tamil menu label', () => {
    let judged = 0;
    const wrong: string[] = [];
    for (const item of ERP_NAVIGATION) {
      if (item.labelTa === undefined) continue;
      for (const { file, text } of FILES) {
        if (!titleRe(item.label).test(text)) continue;
        // only a word list that carries Tamil titles at all is judged (an English-only helper is not a word list)
        if (![...text.matchAll(/\btitle:\s*'((?:\\.|[^'\\])*)'/g)].some((m) => TAMIL.test(m[1]!))) continue;
        judged += 1;
        if (!titleRe(item.labelTa).test(text)) wrong.push(`${item.id}: ${file} titles the page "${item.label}" but not "${item.labelTa}"`);
      }
    }
    expect(wrong).toEqual([]);
    expect(judged, 'most screens are judged, so the rule cannot pass by finding nothing').toBeGreaterThan(140);
  });

  it('"price list" is விலைப் பட்டியல் — never விலைப்பட்டியல், the invoice\'s word', () => {
    expect(ERP_NAVIGATION.find((n) => n.id === 'price-lists')?.labelTa).toBe('விலைப் பட்டியல்கள்');
    const wrong: string[] = [];
    let judged = 0;
    for (const { file, text } of FILES) {
      for (const p of pairs(text)) {
        if (!/price[- ]?lists?\b/i.test(p.en)) continue;
        judged += 1;
        // the invoice's word may stand only for an invoice the English names (a sentence can name both)
        const invoiceTa = (p.ta.match(/விலைப்பட்டிய/g) ?? []).length;
        const invoiceEn = (p.en.match(/invoice|proforma/gi) ?? []).length;
        if (invoiceTa > invoiceEn) wrong.push(`${file} ${p.key}: "${p.en}" → "${p.ta}"`);
      }
    }
    expect(wrong).toEqual([]);
    expect(judged).toBeGreaterThan(10);
  });

  it('a GST return is ரிட்டர்ன் (the GST returns menu\'s word) — never வருமானம், which reads as "income"', () => {
    const wrong: string[] = [];
    let judged = 0;
    for (const { file, text } of FILES) {
      for (const p of pairs(text)) {
        if (!/\breturns?\b/i.test(p.en) || /income|revenue|earn/i.test(p.en)) continue;
        judged += 1;
        if (p.ta.includes('வருமான')) wrong.push(`${file} ${p.key}: "${p.en}" → "${p.ta}"`);
      }
    }
    expect(wrong).toEqual([]);
    expect(judged).toBeGreaterThan(10);
    const sheet = readFileSync('docs/sop/sop-15-accountant-guide.ta.md', 'utf8');
    expect(sheet).not.toMatch(/ஆண்டு வருமானங்கள்|ஒவ்வொரு வருமானமும்/);
  });

  it('the chartered accountant is பட்டயக் கணக்காளர் — never the auditor\'s or the accountant\'s word', () => {
    const wrong: string[] = [];
    let judged = 0;
    for (const { file, text } of FILES) {
      for (const p of pairs(text)) {
        if (!/\bCA\b|chartered accountant/i.test(p.en)) continue;
        judged += 1;
        if (p.ta.includes('தணிக்கையாளர')) wrong.push(`${file} ${p.key}: auditor's word for the CA — "${p.ta}"`);
        const bareTa = (p.ta.match(/(?<!பட்டயக் )கணக்காளர/g) ?? []).length;
        const accountantEn = (p.en.match(/(?<!chartered )accountant/gi) ?? []).length;
        if (bareTa > accountantEn) wrong.push(`${file} ${p.key}: accountant's word for the CA — "${p.en}" → "${p.ta}"`);
      }
    }
    expect(wrong).toEqual([]);
    expect(judged).toBeGreaterThan(20);
  });

  it('the approval that gives the CA\'s role has one Tamil name: the Platform screen\'s button, on Approvals and on the sheets', () => {
    const tamilOf = (file: string, key: string): string => {
      const values = [...readFileSync(file, 'utf8').matchAll(new RegExp(`\\b${key}:\\s*'((?:\\\\.|[^'\\\\])*)'`, 'g'))].map((m) => m[1]!).filter((v) => TAMIL.test(v));
      expect(values, `${file} ${key}`).toHaveLength(1);
      return values[0]!;
    };
    const button = tamilOf(join(SRC, 'w5-platform-session.ts'), 'caH');
    expect(button).toBe('பட்டயக் கணக்காளர் பங்கைக் கொடு');
    expect(tamilOf(join(SRC, 'approvals-session.ts'), 'kindCaRoleGrant')).toBe(`${button} (IT பொறுப்பாளர் ஒப்புதல்)`);
    for (const sheet of readdirSync('docs/sop').filter((f) => f.endsWith('.ta.md'))) {
      const text = readFileSync(join('docs/sop', sheet), 'utf8').replace(/\s+/g, ' ');
      expect(text, sheet).not.toContain('தனி உள்நுழைவு வழங்குதல்');
    }
  });
});
