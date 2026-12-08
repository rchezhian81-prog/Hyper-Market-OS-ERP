import { describe, it, expect } from 'vitest';
import {
  GO_BACK_REQUEST_KIND, OWNER_ROLE, REFUSAL_WORDS, UPDATE_AUTHORITY, readGoBack, readUpdateProgress, requestGoBack, requestUpdate, updatePage,
  type GoBackView, type UpdateCheckView, type UpdateDeps, type UpdateRefusal,
} from '../../edge/store-edge/src/update-page';
import { GO_BACK_KIND, GO_BACK_REQUEST_KIND as UPDATER_GO_BACK_REQUEST_KIND, PROGRESS_KIND } from '../../scripts/lib/store-pc-updater.mjs';

/**
 * **D-172 · OB-948: the owner's "Go back to <previous version>" on the store PC's Software update page.**
 *
 *   The same rules as the Update button (OB-718 · OB-719): only the owner, with his own PIN again (holding the setup
 *   authority), the licence as for an update, never while a till shift is open, never over a request that waits or an
 *   update that runs. Offered only when status\go-back.json says the earlier version is kept whole AND can read the shop's
 *   data as it is now, for the version this PC runs; otherwise the page says why and offers nothing. A confirm sheet
 *   names both versions; the request carries the version the owner confirmed, and a change since is refused. Every
 *   request and refusal is written down BEFORE the answer; an accepted one is left for the updater.
 */

const UP_TO_DATE: UpdateCheckView = { checkedAt: '2026-12-03T03:00:00.000Z', running: '1.0.2012', state: 'up-to-date', latest: '1.0.2012', said: 'up to date' };
const AVAILABLE: GoBackView = { checkedAt: '2026-12-03T03:00:00.000Z', state: 'available', running: '1.0.2012', previous: '1.0.2005', said: 'version 1.0.2005 is kept whole on this PC and can run on the shop\'s data as it is now' };

function deps(over: Partial<UpdateDeps> & { pinOk?: boolean; open?: number; failRecord?: boolean } = {}) {
  const records: Record<string, unknown>[] = [];
  const left: Record<string, unknown>[] = [];
  const pinAsked: { userId: string; pin: string; authority: string }[] = [];
  const d: UpdateDeps = {
    check: () => UP_TO_DATE,
    openShifts: async () => Array.from({ length: over.open ?? 0 }, (_, i) => ({ tillId: `lane-${i + 1}`, custodian: `u-cash${i + 1}`, openedAt: '2026-12-03T02:00:00.000Z' })),
    rolesOf: (u) => (u === 'u-owner' ? [OWNER_ROLE] : u === 'u-mgr' ? ['store_manager'] : null),
    verifyPin: async (userId, pin, authority) => { pinAsked.push({ userId, pin, authority }); return over.pinOk === false ? { ok: false, laneMessage: 'Wrong PIN. 4 tries left.' } : { ok: true }; },
    record: async (e) => { if (over.failRecord) throw new Error('disk full'); records.push(e); },
    leaveRequest: async (r) => { left.push(r); },
    now: () => '2026-12-03T04:00:00.000Z',
    goBack: () => AVAILABLE,
    running: () => '1.0.2012',
    busy: () => false,
    ...over,
  };
  return { d, records, left, pinAsked };
}

describe('who may go back: only the owner, with his own PIN again', () => {
  it('the owner, his PIN, nothing open, an earlier version that can read the data: REQUESTED — written down, then left for the updater', async () => {
    const { d, records, left, pinAsked } = deps();
    const a = await requestGoBack(d, { userId: 'u-owner' }, '123456', '1.0.2005');
    expect(a).toMatchObject({ ok: true, version: '1.0.2005' });
    expect((a as { en: string }).en).toBe('Going back from version 1.0.2012 to version 1.0.2005 is requested, in your name. The store computer starts within 5 minutes: it backs up first, and puts 1.0.2012 back by itself if anything fails.');
    expect(pinAsked).toEqual([{ userId: 'u-owner', pin: '123456', authority: UPDATE_AUTHORITY }]);
    expect(records).toEqual([{ kind: 'go_back_request', at: '2026-12-03T04:00:00.000Z', userId: 'u-owner', outcome: 'requested', version: '1.0.2005', from: '1.0.2012' }]);
    expect(left).toEqual([{ kind: GO_BACK_REQUEST_KIND, requestedAt: '2026-12-03T04:00:00.000Z', requestedBy: 'u-owner', version: '1.0.2005', from: '1.0.2012' }]);
    expect(GO_BACK_REQUEST_KIND).toBe(UPDATER_GO_BACK_REQUEST_KIND); // the page and the updater speak the same request
    expect(JSON.stringify(records)).not.toContain('123456');
  });

  it.each([
    ['nobody signed in', null, 'not_signed_in'],
    ['the store manager', { userId: 'u-mgr' }, 'not_the_owner'],
    ['someone the store setup does not know', { userId: 'u-x' }, 'not_the_owner'],
  ] as const)('refused: %s — written down; the PIN is never asked', async (_n, who, why) => {
    const { d, records, left, pinAsked } = deps();
    const a = await requestGoBack(d, who, '123456', '1.0.2005');
    expect(a).toMatchObject({ ok: false, refusedBecause: why, en: REFUSAL_WORDS[why].en });
    expect(records).toEqual([expect.objectContaining({ kind: 'go_back_request', outcome: `refused:${why}` })]);
    expect(left).toHaveLength(0);
    expect(pinAsked).toHaveLength(0);
  });

  it('a wrong PIN: refused with the PIN register\'s own words', async () => {
    const { d, records, left } = deps({ pinOk: false });
    expect(await requestGoBack(d, { userId: 'u-owner' }, '000000', '1.0.2005')).toMatchObject({ ok: false, refusedBecause: 'pin_not_confirmed', detail: 'Wrong PIN. 4 tries left.' });
    expect(records[0]).toMatchObject({ outcome: 'refused:pin_not_confirmed' });
    expect(left).toHaveLength(0);
  });
});

describe('the same conditions as an update, and never risk data', () => {
  it.each<[string, Partial<UpdateDeps> & { open?: number }, UpdateRefusal]>([
    ['a till shift is open (OB-718)', { open: 1 }, 'shift_open'],
    // OB-959 (8 Dec 2026, changes OB-951 A): reduced mode no longer refuses going back by itself — see the OB-959 block.
    ['reduced mode, and the earlier version would not keep it (OB-959)', { licenceAllowsUpdates: () => false, goBack: () => ({ ...AVAILABLE, licence: 'not-kept' as const }) }, 'licence_not_kept'],
    ['a request already waits, or an update runs', { busy: () => true }, 'busy'],
    ['this PC has not looked for an earlier version', { goBack: () => undefined }, 'go_back_not_known'],
    ['what was looked at was for another version than the one running', { running: () => '1.0.2020' }, 'go_back_not_known'],
    ['nothing earlier kept', { goBack: () => ({ ...AVAILABLE, state: 'none', previous: null, said: 'no earlier version is kept on this PC' }) }, 'no_previous'],
    ['the data has moved on in a way the earlier version cannot read', { goBack: () => ({ ...AVAILABLE, state: 'not-safe', said: 'the database step 0001 differs' }) }, 'data_moved_on'],
  ])('refused: %s — nothing left for the updater', async (_n, over, why) => {
    const { d, records, left } = deps(over);
    const a = await requestGoBack(d, { userId: 'u-owner' }, '123456', '1.0.2005');
    expect(a).toMatchObject({ ok: false, refusedBecause: why, en: REFUSAL_WORDS[why].en, ta: REFUSAL_WORDS[why].ta });
    expect(records[0]).toMatchObject({ outcome: `refused:${why}` });
    expect(left).toHaveLength(0);
  });

  it('the version the confirm sheet named is no longer the one that can be gone back to: refused', async () => {
    const { d, left } = deps();
    expect(await requestGoBack(d, { userId: 'u-owner' }, '123456', '1.0.2001')).toMatchObject({ ok: false, refusedBecause: 'go_back_changed' });
    expect(await requestGoBack(d, { userId: 'u-owner' }, '123456', undefined)).toMatchObject({ ok: false, refusedBecause: 'go_back_changed' });
    expect(left).toHaveLength(0);
  });

  it('P-08: the log cannot be written — NOT RECORDED, nothing left', async () => {
    const { d, left } = deps({ failRecord: true });
    expect(await requestGoBack(d, { userId: 'u-owner' }, '123456', '1.0.2005')).toMatchObject({ ok: false, refusedBecause: 'not_recorded' });
    expect(left).toHaveLength(0);
  });

  it('every refusal has words in English and Tamil', () => {
    for (const [k, w] of Object.entries(REFUSAL_WORDS)) {
      expect(w.en, k).not.toBe('');
      expect(w.ta, k).toMatch(/[஀-௿]/);
    }
  });
});

describe('the page: the button, its confirm sheet naming both versions, or why there is none', () => {
  const view = { check: UP_TO_DATE, isOwner: true, displayName: 'The Owner', openShifts: [], updaterPending: false, goBack: AVAILABLE, running: '1.0.2012' };

  it('the owner: "Go back to 1.0.2005", and a hidden confirm sheet naming both versions, the PIN and one act', () => {
    const html = updatePage(view);
    expect(html).toMatch(/<button type="button" class="second" id="go-back-button"><span lang="en">Go back to 1\.0\.2005<\/span><span lang="ta">/);
    expect(html).toMatch(/<form id="go-back-sheet" class="sheet" autocomplete="off" hidden data-version="1\.0\.2005">/);
    expect(html).toContain('Go back from version 1.0.2012 to version 1.0.2005?');
    expect(html).toContain('A backup is taken to the backup drive first. No backup, no going back.');
    expect(html).toContain('Every till must be closed.');
    expect(html).toContain('id="go-back-pin"');
    expect(html).toContain('Yes, go back to 1.0.2005');
    expect(html).toContain("fetch('/update/go-back'");
  });

  it('a till shift open: the button is there but cannot be pressed', () => {
    expect(updatePage({ ...view, openShifts: [{ tillId: 'lane-1', custodian: 'u-c', openedAt: 'x' }] })).toMatch(/id="go-back-button" disabled/);
  });

  it.each([
    ['not the owner', { isOwner: false }, 'go-back-owner-only', 'Only the owner may go back to it.'],
    ['nothing kept', { goBack: { ...AVAILABLE, state: 'none' as const, previous: null } }, 'go-back-none', 'There is no earlier version kept on this PC to go back to.'],
    ['the data has moved on', { goBack: { ...AVAILABLE, state: 'not-safe' as const } }, 'go-back-not-safe', 'Going back is refused so that no data is at risk.'],
    ['not looked yet', { goBack: undefined }, 'go-back-unknown', 'This PC has not yet looked for an earlier version to go back to.'],
    ['looked for another version', { running: '1.0.2020' }, 'go-back-unknown', 'This PC has not yet looked for an earlier version to go back to.'],
  ])('%s: no button, the reason in plain words', (_n, over, id, words) => {
    const html = updatePage({ ...view, ...over });
    expect(html).not.toContain('id="go-back-button"');
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain(words);
  });

  it('while a request waits or an update runs, there is nothing to press', () => {
    expect(updatePage({ ...view, waitingSince: '2026-12-03T04:00:00.000Z', waitingFor: 'go-back' })).not.toContain('id="go-back-button"');
    expect(updatePage({ ...view, waitingSince: '2026-12-03T04:00:00.000Z', waitingFor: 'go-back' })).toContain('Going back was asked for at 2026-12-03T04:00:00.000Z');
    const working = readUpdateProgress(JSON.stringify({ kind: PROGRESS_KIND, at: 'x', version: '1.0.2005', from: '1.0.2012', state: 'working', act: 'go-back', said: 's' }));
    expect(updatePage({ ...view, progress: working })).not.toContain('id="go-back-button"');
  });

  it('a page with no go-back knowledge at all (an older box) shows no Go back part', () => {
    expect(updatePage({ check: UP_TO_DATE, isOwner: true, displayName: 'O', openShifts: [], updaterPending: false })).not.toContain('go-back');
  });

  it.each([
    ['gone-back', 'Went back: 1.0.2005', 'green'],
    ['working', 'Going back now: 1.0.2005', 'amber'],
    ['refused', 'Going back was not started: 1.0.2005', 'amber'],
    ['rolled-back', 'Going back did not work — the version you had was put back by itself', 'amber'],
    ['rollback-failed', 'GOING BACK FAILED AND THE VERSION YOU HAD COULD NOT BE PUT BACK — call for help now', 'red'],
  ])('the updater\'s word about going back: %s', (state, words, tone) => {
    const p = readUpdateProgress(JSON.stringify({ kind: PROGRESS_KIND, at: '2026-12-03T04:10:00.000Z', version: '1.0.2005', from: '1.0.2012', state, act: 'go-back', said: 'what it said' }));
    const html = updatePage({ ...view, progress: p });
    expect(html).toContain(words);
    expect(html).toMatch(new RegExp(`<h2 class="${tone}" id="progress">`));
  });
});

describe('OB-959 · D-183: in licence reduced mode the owner may go back (owner, 8 Dec 2026: "My answer is B") — every other rule stays', () => {
  const KEPT_LICENCE: GoBackView = { ...AVAILABLE, licence: 'kept' };
  const reducedDeps = (over: Partial<UpdateDeps> & { pinOk?: boolean; open?: number } = {}) => deps({ licenceAllowsUpdates: () => false, goBack: () => KEPT_LICENCE, ...over });

  it('the owner, his own PIN, nothing open: REQUESTED — the record and the request say it was in reduced mode', async () => {
    const { d, records, left } = reducedDeps();
    const a = await requestGoBack(d, { userId: 'u-owner' }, '123456', '1.0.2005');
    expect(a).toMatchObject({ ok: true, version: '1.0.2005' });
    expect(records).toEqual([{ kind: 'go_back_request', at: '2026-12-03T04:00:00.000Z', userId: 'u-owner', outcome: 'requested', version: '1.0.2005', from: '1.0.2012', licenceReduced: true }]);
    expect(left).toEqual([{ kind: GO_BACK_REQUEST_KIND, requestedAt: '2026-12-03T04:00:00.000Z', requestedBy: 'u-owner', version: '1.0.2005', from: '1.0.2012', licenceReduced: true }]);
  });

  it.each<[string, { who: { userId: string } | null } & Partial<UpdateDeps> & { pinOk?: boolean; open?: number }, UpdateRefusal]>([
    ['the store manager', { who: { userId: 'u-mgr' } }, 'not_the_owner'],
    ['a wrong PIN', { who: { userId: 'u-owner' }, pinOk: false }, 'pin_not_confirmed'],
    ['a till shift open', { who: { userId: 'u-owner' }, open: 1 }, 'shift_open'],
    ['nothing earlier kept', { who: { userId: 'u-owner' }, goBack: () => ({ ...KEPT_LICENCE, state: 'none', previous: null }) }, 'no_previous'],
    ['the data has moved on', { who: { userId: 'u-owner' }, goBack: () => ({ ...KEPT_LICENCE, state: 'not-safe' }) }, 'data_moved_on'],
    ['a request already waits', { who: { userId: 'u-owner' }, busy: () => true }, 'busy'],
    ['the earlier version would not keep the licence (another key, none, or no licence check)', { who: { userId: 'u-owner' }, goBack: () => ({ ...AVAILABLE, licence: 'not-kept' }) }, 'licence_not_kept'],
    ['the store-computer tool has not said whether it would (an older go-back.json)', { who: { userId: 'u-owner' }, goBack: () => AVAILABLE }, 'licence_not_kept'],
  ])('still refused in reduced mode: %s — written down as in reduced mode, nothing left', async (_n, { who, ...over }, why) => {
    const { d, records, left } = reducedDeps(over);
    const a = await requestGoBack(d, who, '123456', '1.0.2005');
    expect(a).toMatchObject({ ok: false, refusedBecause: why, en: REFUSAL_WORDS[why].en });
    expect(records).toEqual([expect.objectContaining({ outcome: `refused:${why}`, licenceReduced: true })]);
    expect(left).toHaveLength(0);
  });

  it('outside reduced mode the licence is not asked about, and nothing new is written', async () => {
    const { d, records, left } = deps({ licenceAllowsUpdates: () => true, goBack: () => ({ ...AVAILABLE, licence: 'not-kept' }) });
    expect(await requestGoBack(d, { userId: 'u-owner' }, '123456', '1.0.2005')).toMatchObject({ ok: true });
    expect(records[0]).not.toHaveProperty('licenceReduced');
    expect(left[0]).not.toHaveProperty('licenceReduced');
  });

  it('an UPDATE in reduced mode is still refused with its own words', async () => {
    const { d, records, left } = reducedDeps({ check: () => ({ ...UP_TO_DATE, state: 'available', latest: '1.0.2020', commit: 'a'.repeat(40), sha256: 'b'.repeat(64) }) });
    expect(await requestUpdate(d, { userId: 'u-owner' }, '123456')).toMatchObject({ ok: false, refusedBecause: 'licence_reduced', en: REFUSAL_WORDS.licence_reduced.en });
    expect(records[0]).toMatchObject({ kind: 'update_request', outcome: 'refused:licence_reduced' });
    expect(left).toHaveLength(0);
  });

  const view = { check: { ...UP_TO_DATE, state: 'available' as const, latest: '1.0.2020' }, isOwner: true, displayName: 'The Owner', openShifts: [], updaterPending: false, goBack: KEPT_LICENCE, running: '1.0.2012', licenceReduced: true };

  it('the page: "Go back to 1.0.2005" offered with the same words; Update replaced by the reduced-mode words (English and Tamil)', () => {
    const html = updatePage(view);
    expect(html).toMatch(/<button type="button" class="second" id="go-back-button"><span lang="en">Go back to 1\.0\.2005<\/span>/);
    expect(html).toContain('Go back from version 1.0.2012 to version 1.0.2005?');
    expect(html).not.toContain('id="update-button"');
    expect(html).toContain('id="update-licence-reduced"');
    expect(html).toContain(REFUSAL_WORDS.licence_reduced.en);
    const ta = html; // both languages are in the page; the toggle shows one at a time
    expect(ta).toContain(REFUSAL_WORDS.licence_reduced.ta);
    expect(ta).toContain('1.0.2005-க்குத் திரும்பவும்');
  });

  it('the page: in reduced mode, an earlier version that would not keep the licence is named but not offered', () => {
    const html = updatePage({ ...view, goBack: { ...AVAILABLE, licence: 'not-kept' } });
    expect(html).not.toContain('id="go-back-button"');
    expect(html).toContain('id="go-back-licence-not-kept"');
    expect(html).toContain('Version 1.0.2005 is kept on this PC, but the licence is in reduced mode and that version would not keep it');
  });

  it('every new word has Tamil', () => {
    expect(REFUSAL_WORDS.licence_not_kept.ta).toMatch(/[஀-௿]/);
  });
});

describe('status\\go-back.json, read', () => {
  it('OB-959: what it says about the licence is carried; an unknown word is dropped, never made up', () => {
    expect(readGoBack(JSON.stringify({ kind: GO_BACK_KIND, ...AVAILABLE, licence: 'kept', problems: [] }))).toEqual({ ...AVAILABLE, licence: 'kept' });
    expect(readGoBack(JSON.stringify({ kind: GO_BACK_KIND, ...AVAILABLE, licence: 'not-kept', problems: [] }))).toEqual({ ...AVAILABLE, licence: 'not-kept' });
    expect(readGoBack(JSON.stringify({ kind: GO_BACK_KIND, ...AVAILABLE, licence: 'maybe', problems: [] }))).toEqual(AVAILABLE);
  });

  it('a good one; anything unreadable is "not known" — never a made-up offer', () => {
    expect(readGoBack(JSON.stringify({ kind: GO_BACK_KIND, ...AVAILABLE, problems: [] }))).toEqual(AVAILABLE);
    expect(readGoBack(undefined)).toBeUndefined();
    expect(readGoBack('not json')).toBeUndefined();
    expect(readGoBack(JSON.stringify({ kind: GO_BACK_KIND, ...AVAILABLE, state: 'maybe' }))).toBeUndefined();
    expect(readGoBack(JSON.stringify({ kind: GO_BACK_KIND, ...AVAILABLE, previous: '<script>' }))).toBeUndefined();
    expect(readGoBack(JSON.stringify({ kind: 'other', ...AVAILABLE }))).toBeUndefined();
  });
});
