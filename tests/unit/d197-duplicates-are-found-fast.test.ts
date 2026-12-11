import { describe, it, expect } from 'vitest';
import { detectDuplicateProducts, normaliseName, normalisePackSize, type DuplicateCandidate, type DuplicatePair } from '../../packages/product/src/duplicates';

/**
 * **D-197 (outside audit 11 Dec 2026, item 8) — the possible duplicates are found quickly in a 10,000-item catalogue, with
 * exactly the answer every-pair comparison gave.** Products drew its "Possible duplicates" by comparing every pair of items
 * (50 million comparisons at 10,000 items — minutes). Now only the pairs that can match are compared; this proves the
 * answer is the same pair for pair, in the same order, as the old every-pair rule (kept here as the reference), over random
 * catalogues with shared barcodes, repeated names, brands, pack sizes, empty names and every kind of threshold.
 */

/** The rule as it was: every pair, in order. */
function everyPair(products: readonly DuplicateCandidate[], threshold = 7_500): DuplicatePair[] {
  const overlapBp = (a: string, b: string): number => {
    const l = new Set(normaliseName(a).split(' ').filter(Boolean)); const r = new Set(normaliseName(b).split(' ').filter(Boolean));
    if (l.size === 0 || r.size === 0) return 0;
    let shared = 0; for (const t of l) if (r.has(t)) shared += 1;
    return Math.round((shared * 10_000) / Math.min(l.size, r.size));
  };
  const out: DuplicatePair[] = [];
  for (let i = 0; i < products.length; i += 1) {
    for (let j = i + 1; j < products.length; j += 1) {
      const a = products[i]!; const b = products[j]!;
      const code = (a.barcodes ?? []).find((c) => (b.barcodes ?? []).includes(c));
      if (code !== undefined) { out.push({ productIds: [a.productId, b.productId], signal: 'shared_barcode', confidence: 'near_certain', evidence: `both carry barcode ${code}` }); continue; }
      const sameName = normaliseName(a.name) === normaliseName(b.name);
      const sameBrand = a.brand !== undefined && b.brand !== undefined ? normaliseName(a.brand) === normaliseName(b.brand) : false;
      const samePack = a.packSize !== undefined && b.packSize !== undefined ? normalisePackSize(a.packSize) === normalisePackSize(b.packSize) : false;
      if (sameName && sameBrand) {
        out.push({ productIds: [a.productId, b.productId], signal: 'same_name_and_brand', confidence: samePack ? 'likely' : 'possible', evidence: samePack ? `same name, brand and pack size ("${a.name}", ${a.packSize ?? ''})` : `same name and brand ("${a.name}"), but different pack size` });
        continue;
      }
      const o = overlapBp(a.name, b.name);
      if (o >= threshold && (sameBrand || a.brand === undefined || b.brand === undefined)) out.push({ productIds: [a.productId, b.productId], signal: 'similar_name', confidence: 'possible', evidence: `names overlap ${(o / 100).toFixed(0)}% ("${a.name}" / "${b.name}")` });
    }
  }
  return out;
}

/** A small deterministic random source, so a failure is the same failure next time. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1_664_525 + 1_013_904_223) >>> 0; return s / 2 ** 32; };
}
const WORDS = ['rice', 'ponni', 'basmati', 'atta', 'aashirvaad', 'oil', 'sunflower', 'gold', '1', '5', 'kg', 'ltr', '500g', 'dal', 'toor', 'milk', 'toned', 'soap', 'lux', 'pack', 'of', '2', 'AASHIRVAAD', 'Atta-5kg'];
function catalogue(seed: number, n: number): DuplicateCandidate[] {
  const r = random(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  return Array.from({ length: n }, (_, i) => {
    const len = Math.floor(r() * 5); // 0..4 words; 0 is an empty name
    const name = Array.from({ length: len }, () => pick(WORDS)).join(r() < 0.5 ? ' ' : '  ');
    const c: { productId: string; name: string; brand?: string; packSize?: string; barcodes?: string[] } = { productId: `p${i}`, name };
    if (r() < 0.5) c.brand = pick(['Lux', 'lux', 'Gold', 'Aashirvaad', 'Fortune']);
    if (r() < 0.4) c.packSize = pick(['5 kg', '5KG', '1 L', '500 g']);
    if (r() < 0.6) c.barcodes = Array.from({ length: 1 + Math.floor(r() * 2) }, () => `89${Math.floor(r() * 40)}`);
    return c;
  });
}

describe('D-197 — possible duplicates: the same answer as every-pair comparison, quickly', () => {
  it('gives exactly the every-pair answer, in the same order, over random catalogues and every kind of threshold', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const items = catalogue(seed, 60 + (seed % 5) * 20);
      for (const threshold of [7_500, 0, -1, 1, 3_333, 5_000, 6_667, 9_999, 10_000, 12_000]) {
        expect(detectDuplicateProducts(items, threshold), `seed ${seed}, threshold ${threshold}`).toEqual(everyPair(items, threshold));
      }
      expect(detectDuplicateProducts(items)).toEqual(everyPair(items));
    }
  }, 120_000);

  it('finds the duplicates among 10,000 items in well under a second (every pair took minutes)', () => {
    // A shop-like catalogue: brand, kind, the item's own words and pack size ("Brand17 atta bcd kqm 500 g"), each its own barcode.
    const own = (i: number): string => 'x' + [...i.toString(26)].map((c) => String.fromCharCode(97 + parseInt(c, 26))).join('');
    const kinds = ['atta', 'rice', 'oil', 'dal', 'soap', 'biscuit', 'tea', 'sugar', 'salt', 'shampoo'];
    const sizes = ['500 g', '1 kg', '5 kg', '1 L', '200 ml'];
    const items: DuplicateCandidate[] = Array.from({ length: 10_000 }, (_, i) => ({
      productId: `P${i}`, name: `Brand${i % 97} ${kinds[i % 10]} ${own(i)} ${own(i + 20_000)} ${sizes[i % 5]}`, barcodes: [`29${String(i).padStart(11, '0')}`],
    }));
    // Three real duplicates hidden in the 10,000: a shared barcode, a repeated name, a near-identical name.
    items.push({ productId: 'DUP-BARCODE', name: 'Another name entirely', barcodes: ['2900000009876'] });
    items.push({ productId: 'DUP-NAME', name: `BRAND70 SOAP ${own(1234).toUpperCase()} ${own(21_234).toUpperCase()} 200ML` });
    items.push({ productId: 'DUP-SIMILAR', name: `Brand53 rice ${own(4321)} ${own(24_321)} 1 kg family` });
    const started = performance.now();
    const pairs = detectDuplicateProducts(items);
    const ms = performance.now() - started;
    expect(ms).toBeLessThan(1_000);
    expect(pairs.map((p) => [...p.productIds, p.signal])).toEqual(expect.arrayContaining([
      ['P1234', 'DUP-NAME', 'similar_name'],
      ['P4321', 'DUP-SIMILAR', 'similar_name'],
      ['P9876', 'DUP-BARCODE', 'shared_barcode'],
    ]));
    expect(pairs).toHaveLength(3);
  });
});
