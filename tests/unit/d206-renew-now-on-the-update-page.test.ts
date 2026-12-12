import { describe, it, expect } from 'vitest';
import {
  LOGIN_RENEW_REQUEST_FILE, LOGIN_RENEW_REQUEST_KIND, LOGIN_STATUS_FILE, OWNER_ROLE, UPDATE_AUTHORITY, loginEndsAt, readStoreLogin, requestLoginRenewal, updatePage,
  type StoreLoginView, type UpdateDeps,
} from '../../edge/store-edge/src/update-page';
import {
  LOGIN_RENEW_REQUEST_FILE as UPDATER_REQUEST_FILE, LOGIN_RENEW_REQUEST_KIND as UPDATER_REQUEST_KIND, LOGIN_STATUS_FILE as UPDATER_STATUS_FILE, LOGIN_STATUS_KIND, RENEW_BEFORE_DAYS,
} from '../../scripts/lib/store-pc-login-renewal.mjs';

/**
 * **D-206 option A · OB-989: the store computer's login on the Software update page.** The page says until when the
 * store computer's own login to its books is valid and that it renews itself; the owner may press "Renew now" — by the
 * same rules as an update: only the owner, his own PIN again, a login to renew, no till shift open, written down BEFORE
 * the answer. An accepted request is left for the updater (which does the renewing). The login itself is never shown.
 */

const NOW = '2026-12-12T10:00:00.000Z';
const ENDS = '2026-12-30T10:00:00.000Z'; // 18 days on
const login = (over: Partial<StoreLoginView> = {}): StoreLoginView => ({ endsAt: ENDS, status: undefined, waitingSince: undefined, now: NOW, ...over });

function deps(over: Partial<UpdateDeps> & { pinOk?: boolean; open?: number; failRecord?: boolean } = {}) {
  const records: Record<string, unknown>[] = [];
  const left: Record<string, unknown>[] = [];
  const pinAsked: { userId: string; pin: string; authority: string }[] = [];
  const d: UpdateDeps = {
    check: () => undefined,
    openShifts: async () => Array.from({ length: over.open ?? 0 }, (_, i) => ({ tillId: `lane-${i + 1}`, custodian: `u-cash${i + 1}`, openedAt: '2026-12-12T08:00:00.000Z' })),
    rolesOf: (u) => (u === 'u-owner' ? [OWNER_ROLE] : u === 'u-mgr' ? ['store_manager'] : null),
    verifyPin: async (userId, pin, authority) => { pinAsked.push({ userId, pin, authority }); return over.pinOk === false ? { ok: false, laneMessage: 'Wrong PIN. 4 tries left.' } : { ok: true }; },
    record: async (e) => { if (over.failRecord) throw new Error('disk full'); records.push(e); },
    leaveRequest: async () => { throw new Error('not this one'); },
    leaveLoginRequest: async (r) => { left.push(r); },
    login: () => login(),
    now: () => NOW,
    ...over,
  };
  return { d, records, left, pinAsked };
}

describe('"Renew now": only the owner, his own PIN, no till shift open', () => {
  it('REQUESTED — written down first, then left for the updater in the form the updater reads', async () => {
    const { d, records, left, pinAsked } = deps();
    const a = await requestLoginRenewal(d, { userId: 'u-owner' }, '123456');
    expect(a.ok).toBe(true);
    expect(a.en).toMatch(/^Renewing the store computer's login is requested, in your name\. It is done within 5 minutes/);
    expect(pinAsked).toEqual([{ userId: 'u-owner', pin: '123456', authority: UPDATE_AUTHORITY }]);
    expect(records).toEqual([{ kind: 'login_renew_request', at: NOW, userId: 'u-owner', outcome: 'requested' }]);
    expect(left).toEqual([{ kind: LOGIN_RENEW_REQUEST_KIND, requestedAt: NOW, requestedBy: 'u-owner' }]);
    // The page and the updater speak the same request and the same status file.
    expect([LOGIN_RENEW_REQUEST_KIND, LOGIN_RENEW_REQUEST_FILE, LOGIN_STATUS_FILE]).toEqual([UPDATER_REQUEST_KIND, UPDATER_REQUEST_FILE, UPDATER_STATUS_FILE]);
    expect(JSON.stringify(records)).not.toContain('123456');
  });

  it.each([
    ['nobody signed in', null, {}, 'not_signed_in'],
    ['the store manager', { userId: 'u-mgr' }, {}, 'not_the_owner'],
    ['a wrong PIN', { userId: 'u-owner' }, { pinOk: false }, 'pin_not_confirmed'],
    ['a till shift open', { userId: 'u-owner' }, { open: 1 }, 'shift_open'],
    ['no login yet (not connected to its books)', { userId: 'u-owner' }, { login: () => login({ endsAt: null }) }, 'no_login'],
  ] as const)('refused: %s — written down, nothing left for the updater', async (_n, who, over, why) => {
    const { d, records, left } = deps(over as Partial<UpdateDeps>);
    const a = await requestLoginRenewal(d, who, '123456');
    expect(a).toMatchObject({ ok: false, refusedBecause: why });
    expect(records.at(-1)).toMatchObject({ kind: 'login_renew_request', outcome: `refused:${why}` });
    expect(left).toEqual([]);
  });

  it('nothing is requested when it cannot be written down first', async () => {
    const { d, left } = deps({ failRecord: true });
    expect(await requestLoginRenewal(d, { userId: 'u-owner' }, '123456')).toMatchObject({ ok: false, refusedBecause: 'not_recorded' });
    expect(left).toEqual([]);
  });
});

describe('the page says until when the login is valid — never the login itself', () => {
  const page = (over: Parameters<typeof updatePage>[0] extends infer V ? Partial<V> : never = {}) => updatePage({ check: undefined, isOwner: true, displayName: 'Owner', openShifts: [], updaterPending: false, login: login(), ...over });

  it('valid: the date, the days left, that it renews itself 7 days before; the owner gets Renew now with his PIN', () => {
    const html = page();
    expect(html).toContain('Valid until 2026-12-30 (18 days left). It renews itself 7 days before that, at a time no till shift is open.');
    expect(html).toContain('id="login-renew"');
    expect(html).toContain('id="login-pin"');
    expect(RENEW_BEFORE_DAYS).toBe(7);
  });

  it('not the owner: no button, said why; a till shift open: the button is there but cannot be pressed', () => {
    expect(page({ isOwner: false })).toContain('Only the owner may renew it by hand.');
    expect(page({ isOwner: false })).not.toContain('id="login-renew"');
    expect(page({ openShifts: [{ tillId: 'lane-1', custodian: 'u-c', openedAt: NOW }] })).toMatch(/id="login-renew" disabled/);
  });

  it('ended, waiting, or the updater\'s word — each said plainly', () => {
    expect(page({ login: login({ endsAt: '2026-12-10T10:00:00.000Z' }) })).toContain('It ended on 2026-12-10. Till sales are kept and wait');
    expect(page({ login: login({ waitingSince: NOW }) })).toContain(`Renew now was asked for at ${NOW}`);
    expect(page({ login: login({ waitingSince: NOW }) })).not.toContain('id="login-renew"');
    const said = 'The store computer\'s login is due for renewal (5 day(s) are left) and waits because a till shift is open (lane-1).';
    const status = readStoreLogin(JSON.stringify({ kind: LOGIN_STATUS_KIND, checkedAt: NOW, state: 'waiting', said }));
    expect(page({ login: login({ status }) })).toContain(said.replace("'", '&#39;'));
    expect(page({ login: login({ endsAt: null }) })).toContain('not connected to its books yet');
  });

  it('the end date is read from the login; anything that is not a login is "no login" — never made up', () => {
    const b = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    expect(loginEndsAt(`${b({ alg: 'HS256' })}.${b({ exp: Date.parse(ENDS) / 1000 })}.sig`)).toBe(ENDS);
    for (const t of [undefined, '', 'not-a-login', `${b({})}.${b({ exp: 'soon' })}.x`]) expect(loginEndsAt(t)).toBeNull();
    expect(readStoreLogin('{"kind":"other"}')).toBeUndefined();
  });
});
