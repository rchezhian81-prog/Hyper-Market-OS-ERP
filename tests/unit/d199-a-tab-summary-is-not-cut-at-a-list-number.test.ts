import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * **D-199 · the first-sentence rule of a tile's summary line (apps/web-erp/web/sre-chrome.js, outside audit 11 Dec 2026).**
 * The chrome puts the first sentence of a subpage's lead on its tile. A lead that begins with a list number ("1.", "2)",
 * "a.", "(iv)") is not cut at that number, and a decimal ("2.5 kg") is never a sentence end. The rule is the chrome's own
 * function, read from the shipped file and run here as it is.
 */

const text = readFileSync('apps/web-erp/web/sre-chrome.js', 'utf8');
const body = /function firstSentence\(text\) \{([\s\S]*?)\n {2}\}/.exec(text)?.[1];
const firstSentence = new Function('text', body ?? 'throw new Error("firstSentence not found in sre-chrome.js")') as (t: string) => string;

describe('the first sentence of a tile\'s summary', () => {
  it('is the chrome\'s one named rule', () => {
    expect(body).toBeDefined();
    expect(text).toContain('setText(d, lead ? firstSentence(lead.textContent) : \'\')');
  });

  it('a leading list number is not the end of the first sentence', () => {
    expect(firstSentence('1. See what an offer does to the margin. 2. Record its rule at head office. 3. Start it.')).toBe('1. See what an offer does to the margin.');
    expect(firstSentence('2) Count the shelf. 3) Write the count.')).toBe('2) Count the shelf.');
    expect(firstSentence('a. Pick the items. b. Pack them.')).toBe('a. Pick the items.');
    expect(firstSentence('(iv) Check the seal. Then sign.')).toBe('(iv) Check the seal.');
    expect(firstSentence('  10. Close the day! Then go home.')).toBe('10. Close the day!');
  });

  it('a decimal is never a sentence end', () => {
    expect(firstSentence('Weigh 2.5 kg of rice. Then print the label.')).toBe('Weigh 2.5 kg of rice.');
    expect(firstSentence('1. Weigh 2.5 kg of rice. 2. Print the label.')).toBe('1. Weigh 2.5 kg of rice.');
  });

  it('a number that ends a sentence still ends it', () => {
    expect(firstSentence('The shelf is in aisle 2. Count it today.')).toBe('The shelf is in aisle 2.');
  });

  it('Tamil reads the same way', () => {
    expect(firstSentence('1. சலுகையால் லாபத்தில் என்ன விளைவு என்று பாருங்கள். 2. அதன் விதியைத் தலைமை அலுவலகத்தில் பதிவு செய்யுங்கள்.'))
      .toBe('1. சலுகையால் லாபத்தில் என்ன விளைவு என்று பாருங்கள்.');
    expect(firstSentence('பொருட்களைப் பாருங்கள்। பிறகு எண்ணுங்கள்.')).toBe('பொருட்களைப் பாருங்கள்।');
  });

  it('a plain lead, a lone marker, an empty lead and a long sentence behave as before', () => {
    expect(firstSentence('Every item on sale. Search by name.')).toBe('Every item on sale.');
    expect(firstSentence('1.')).toBe('1.');
    expect(firstSentence('')).toBe('');
    const long = `1. ${'word '.repeat(30)}end. Next.`;
    const out = firstSentence(long);
    expect(out.length).toBe(89);
    expect(out.startsWith('1. word')).toBe(true);
    expect(out.endsWith('…')).toBe(true);
  });
});
