import { describe, it, expect } from 'vitest';
import { OWNER_GUIDE_PARTS } from '../../packages/workforce/src/sop-library.generated';
import { OWNER_GUIDE_TITLES_TA, ownerGuideTitleTa } from '../../packages/workforce/src/owner-guide-titles-ta';
import { proposedCurricula } from '../../packages/workforce/src/adoption-gate';

/**
 * **D-189 (outside usability audit, 11 Dec 2026 · OB-967): the owner's training items are named in Tamil.**
 *
 * The audit found 21 English lines on the Tamil Training and adoption screen: the owner's curriculum lists Parts 12 to 32
 * of the owner's guide, whose titles were English. Each part now has a Tamil title, written for the guide's current
 * English title; a part whose English title changes falls back to English (never a stale Tamil) and fails this test.
 */

const TAMIL = /[஀-௿]/;
/** A Latin word that is not a reference (OB-…), an abbreviation the shop uses (PIN, GSTIN, ERP) or a code with a hyphen. */
const ENGLISH_WORD = /\b(?!OB\b|PIN\b|GSTIN\b|ERP\b)[A-Za-z]{2,}\b(?!-)/;

describe('D-189: the owner guide parts in the curriculum have Tamil titles', () => {
  it('every part the curriculum lists has a Tamil title, written for its current English title', () => {
    expect(OWNER_GUIDE_PARTS.length).toBeGreaterThan(10);
    for (const p of OWNER_GUIDE_PARTS) {
      const t = OWNER_GUIDE_TITLES_TA[p.part];
      expect(t, `Part ${p.part} has a Tamil title`).toBeDefined();
      expect(t!.en, `Part ${p.part}: the Tamil was written for the guide's current title`).toBe(p.title);
      expect(t!.ta).toMatch(TAMIL);
      expect(t!.ta, `Part ${p.part}: no English word left`).not.toMatch(ENGLISH_WORD);
    }
  });

  it('the owner\'s proposed curriculum carries the Tamil titles', () => {
    const owner = proposedCurricula([], OWNER_GUIDE_PARTS).get('owner') ?? [];
    expect(owner.length).toBe(OWNER_GUIDE_PARTS.length);
    for (const item of owner) {
      expect(item.titleTa).toMatch(/^உரிமையாளர் வழிகாட்டி, பகுதி \d+ — /);
      expect(item.titleTa!.split(' — ').slice(1).join(' — '), item.itemId).not.toMatch(ENGLISH_WORD);
    }
  });

  it('a part whose English title changed shows English until its Tamil is written again (never stale)', () => {
    expect(ownerGuideTitleTa(12, 'A changed title')).toBe('A changed title');
    expect(ownerGuideTitleTa(999, 'A new part')).toBe('A new part');
  });
});
