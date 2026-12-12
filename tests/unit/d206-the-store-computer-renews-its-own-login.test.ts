import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { main } from '../../scripts/lib/store-computer.mjs';
// @ts-expect-error — plain .mjs script module, imported for its pure helpers.
import { STORE_TOKEN_HOURS, storeTokenMinter } from '../../scripts/install-till.mjs';
import {
  LOGIN_LOG, LOGIN_RENEW_REQUEST_FILE, LOGIN_RENEW_REQUEST_KIND, LOGIN_STATUS_FILE, RENEW_BEFORE_DAYS, checkLoginRequest, loginClaims,
} from '../../scripts/lib/store-pc-login-renewal.mjs';
import { settingsIn } from '../support/store-pc-windows';
import { installedPc, type Pc } from '../support/store-pc-installed';

/**
 * **D-206 option A (owner, 12 Dec 2026, in writing: "Have the store computer renew its login automatically") · OB-989.**
 *
 * The till service's own login to the books lasts 30 days and nothing renewed it. Now the updater's 5-minute task (as
 * Windows itself) renews it when 7 days or fewer are left, or when the owner pressed "Renew now" with his PIN — and only
 * with every till shift closed, then restarts the till service so it is used. Every renewal, wait and refusal is written
 * down (append-only); the login itself never is. Driven on a pretend Windows — nothing here is real Windows.
 */

const DAY = 24 * 60 * 60_000;
const TILL_ENV = 'C:\\SRE-data\\till\\till.env';
const REQUEST = `C:\\SRE-data\\till\\edge-data\\${LOGIN_RENEW_REQUEST_FILE}`;
const env = (pc: Pc): Record<string, string> => Object.fromEntries(pc.d.fs.readFileSync(TILL_ENV, 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const status = (pc: Pc): Record<string, unknown> => JSON.parse(pc.d.fs.readFileSync(`C:\\SRE-data\\status\\${LOGIN_STATUS_FILE}`, 'utf8'));
const logged = (pc: Pc): Record<string, unknown>[] => pc.d.fs.existsSync(`C:\\SRE-data\\updates\\${LOGIN_LOG}`)
  ? pc.d.fs.readFileSync(`C:\\SRE-data\\updates\\${LOGIN_LOG}`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
const said = (pc: Pc): string => pc.w.said.join('\n');

/** The store computer connected to its books for store br-1 `daysAgo` days ago (a real login, made the installer's way). */
function connected(pc: Pc, daysAgo: number, storeId = 'br-1'): string {
  const made = (storeTokenMinter as (e: Record<string, string>, n: number) => (s: string) => { token: string })(settingsIn(pc.d.fs), pc.d.now().getTime() - daysAgo * DAY)(storeId);
  pc.d.fs.writeFileSync(TILL_ENV, `${pc.d.fs.readFileSync(TILL_ENV, 'utf8')}EDGE_STORE_ID=${storeId}\nCLOUD_API_TOKEN=${made.token}\n`);
  return made.token;
}
const ownerPresses = (pc: Pc, over: Record<string, unknown> = {}): void => {
  pc.d.fs.writeFileSync(REQUEST, JSON.stringify({ kind: LOGIN_RENEW_REQUEST_KIND, requestedAt: pc.d.now().toISOString(), requestedBy: 'owner-01', ...over }));
};
const tillRestarts = (pc: Pc): number => pc.win.started.filter((n) => n === 'SRE-Till').length;

describe('D-206: the store computer renews its own login before the 30 days end', () => {
  it(`with more than ${RENEW_BEFORE_DAYS} days left nothing changes — the page is told until when it is valid`, async () => {
    const pc = await installedPc();
    const token = connected(pc, 10);
    const restarts = tillRestarts(pc);
    expect(await main(['apply-update'], pc.d)).toBe(0);
    expect(env(pc)['CLOUD_API_TOKEN']).toBe(token);
    expect(status(pc)).toMatchObject({ kind: 'sre-store-pc-login-v1', state: 'valid', renewBeforeDays: 7 });
    expect(Date.parse(String(status(pc)['expiresAt']))).toBe(loginClaims(token)!.exp * 1000);
    expect(tillRestarts(pc)).toBe(restarts);
    expect(logged(pc)).toEqual([]);
  });

  it('with 5 days left and no till shift open: a new 30-day login for the same shop and store, the till service restarted, written down', async () => {
    const pc = await installedPc();
    const old = connected(pc, 25);
    const restarts = tillRestarts(pc);
    const before = pc.d.fs.readFileSync(TILL_ENV, 'utf8');
    expect(await main(['apply-update'], pc.d)).toBe(0);
    const fresh = env(pc)['CLOUD_API_TOKEN']!;
    expect(fresh).not.toBe(old);
    const c = loginClaims(fresh)!;
    const o = loginClaims(old)!;
    expect([c['sub'], c['tenant_id'], c['branch_id'], c['iss'], c['aud']]).toEqual([o['sub'], o['tenant_id'], 'br-1', o['iss'], o['aud']]);
    expect(c.exp - (c['iat'] as number)).toBe((STORE_TOKEN_HOURS as number) * 3600);
    expect(c['jti']).not.toBe(o['jti']);
    // Signed with the shop's own key — the one head office verifies with.
    const s = settingsIn(pc.d.fs);
    const [h, p, sig] = fresh.split('.');
    expect(createHmac('sha256', s['IDP_SIGNING_KEY']!).update(`${h}.${p}`).digest('base64url')).toBe(sig);
    // Every other line of till.env exactly as it was.
    expect(pc.d.fs.readFileSync(TILL_ENV, 'utf8').replace(fresh, 'X')).toBe(before.replace(old, 'X'));
    expect(tillRestarts(pc)).toBe(restarts + 1);
    expect(status(pc)).toMatchObject({ state: 'renewed' });
    expect(said(pc)).toMatch(/login was renewed/);
    expect(logged(pc)).toEqual([expect.objectContaining({ outcome: 'renewed', because: '5 day(s) are left', oldId: o['jti'], newId: c['jti'], store: 'br-1' })]);
    // The login itself is never written down or said.
    const all = `${JSON.stringify(logged(pc))}${JSON.stringify(status(pc))}${said(pc)}`;
    for (const t of [old, fresh]) expect(all).not.toContain(t.split('.')[2]);
  });

  it('an ended login is renewed too (the till\'s sales were queued meanwhile, never lost)', async () => {
    const pc = await installedPc();
    connected(pc, 31);
    expect(await main(['apply-update'], pc.d)).toBe(0);
    expect(logged(pc)[0]).toMatchObject({ outcome: 'renewed', because: 'it has ended' });
    expect(loginClaims(env(pc)['CLOUD_API_TOKEN'])!.exp * 1000).toBeGreaterThan(pc.d.now().getTime() + 29 * DAY);
  });

  it('due, but a till shift is open: it WAITS — nothing changed, nothing restarted, written down once, done when the shift closes', async () => {
    const pc = await installedPc();
    const old = connected(pc, 25);
    pc.how.open = ['till-2'];
    const restarts = tillRestarts(pc);
    for (let i = 0; i < 3; i += 1) expect(await main(['apply-update'], pc.d)).toBe(0);
    expect(env(pc)['CLOUD_API_TOKEN']).toBe(old);
    expect(tillRestarts(pc)).toBe(restarts);
    expect(status(pc)).toMatchObject({ state: 'waiting' });
    expect(String(status(pc)['said'])).toMatch(/a till shift is open \(till-2\)/);
    expect(logged(pc).map((l) => l['outcome'])).toEqual(['waiting']);
    pc.how.open = [];
    expect(await main(['apply-update'], pc.d)).toBe(0);
    expect(env(pc)['CLOUD_API_TOKEN']).not.toBe(old);
    expect(logged(pc).map((l) => l['outcome'])).toEqual(['waiting', 'renewed']);
  });

  it('due, but the till service does not say whether a shift is open: "not known" is never "closed" — it waits', async () => {
    const pc = await installedPc();
    const old = connected(pc, 25);
    pc.how.open = 'silent';
    expect(await main(['apply-update'], pc.d)).toBe(0);
    expect(env(pc)['CLOUD_API_TOKEN']).toBe(old);
    expect(String(status(pc)['said'])).toMatch(/did not say whether any till shift is open/);
  });

  it('a store computer not yet connected to its books has nothing to renew — and the update pass carries on as before', async () => {
    const pc = await installedPc();
    expect(await main(['apply-update'], pc.d)).toBe(0);
    expect(said(pc)).toBe('Nothing to do — no update was asked for.');
    expect(status(pc)).toMatchObject({ state: 'not-connected', expiresAt: null });
    expect(logged(pc)).toEqual([]);
  });

  it('a login naming another store than the till settings is never renewed (OB-54: a store computer speaks for its own store)', async () => {
    const pc = await installedPc();
    const old = connected(pc, 25, 'br-1');
    pc.d.fs.writeFileSync(TILL_ENV, pc.d.fs.readFileSync(TILL_ENV, 'utf8').replace('EDGE_STORE_ID=br-1', 'EDGE_STORE_ID=br-2'));
    expect(await main(['apply-update'], pc.d)).toBe(0);
    expect(env(pc)['CLOUD_API_TOKEN']).toBe(old);
    expect(status(pc)).toMatchObject({ state: 'problem' });
    expect(logged(pc)[0]!['outcome']).toMatch(/^not renewed: the login names store br-1 but the till settings name store br-2/);
  });
});

describe('D-206: "Renew now" — the owner\'s request, made on the Software update page with his PIN', () => {
  it('renewed at once (no shift open) even with 20 days left; the request is taken and kept, never deleted', async () => {
    const pc = await installedPc();
    const old = connected(pc, 10);
    ownerPresses(pc);
    expect(await main(['apply-update'], pc.d)).toBe(0);
    expect(env(pc)['CLOUD_API_TOKEN']).not.toBe(old);
    expect(pc.d.fs.existsSync(REQUEST)).toBe(false);
    const kept = pc.d.fs.readdirSync('C:\\SRE-data\\updates\\login-renewals');
    expect(kept).toHaveLength(1);
    expect(JSON.parse(pc.d.fs.readFileSync(`C:\\SRE-data\\updates\\login-renewals\\${kept[0]}`, 'utf8'))).toMatchObject({ requestedBy: 'owner-01' });
    expect(logged(pc).map((l) => l['outcome'])).toEqual(['request taken: renewing', 'renewed']);
    expect(logged(pc)[1]).toMatchObject({ because: 'the owner (owner-01) pressed Renew now' });
  });

  it('with a shift open the request waits (left in place) and is done when the shift closes within the hour', async () => {
    const pc = await installedPc();
    const old = connected(pc, 10);
    ownerPresses(pc);
    pc.how.open = ['till-1'];
    expect(await main(['apply-update'], pc.d)).toBe(0);
    expect(pc.d.fs.existsSync(REQUEST)).toBe(true);
    expect(env(pc)['CLOUD_API_TOKEN']).toBe(old);
    pc.how.open = [];
    expect(await main(['apply-update'], pc.d)).toBe(0);
    expect(env(pc)['CLOUD_API_TOKEN']).not.toBe(old);
  });

  it('a request older than an hour is taken, kept and refused by name — nothing renewed', async () => {
    const pc = await installedPc();
    const old = connected(pc, 10);
    ownerPresses(pc, { requestedAt: new Date(pc.d.now().getTime() - 2 * 60 * 60_000).toISOString() });
    expect(await main(['apply-update'], pc.d)).toBe(0);
    expect(env(pc)['CLOUD_API_TOKEN']).toBe(old);
    expect(pc.d.fs.existsSync(REQUEST)).toBe(false);
    expect(status(pc)).toMatchObject({ state: 'refused' });
    expect(logged(pc)[0]!['outcome']).toMatch(/^request refused: the request was made at .* more than 60 minutes ago/);
  });

  it('the request\'s shape is checked: kind, who, when', () => {
    const now = new Date('2026-12-12T10:00:00Z');
    expect(checkLoginRequest({ kind: 'x', requestedBy: 'o', requestedAt: now.toISOString() }, now).refuse).toMatch(/not one this PC understands/);
    expect(checkLoginRequest({ kind: LOGIN_RENEW_REQUEST_KIND, requestedBy: ' ', requestedAt: now.toISOString() }, now).refuse).toMatch(/who made it/);
    expect(checkLoginRequest({ kind: LOGIN_RENEW_REQUEST_KIND, requestedBy: 'o', requestedAt: 'soon' }, now).refuse).toMatch(/when it was made/);
    expect(checkLoginRequest({ kind: LOGIN_RENEW_REQUEST_KIND, requestedBy: 'o', requestedAt: '2026-12-12T11:00:00Z' }, now).refuse).toMatch(/in the future/);
    expect(checkLoginRequest({ kind: LOGIN_RENEW_REQUEST_KIND, requestedBy: 'o', requestedAt: now.toISOString() }, now).request).toBeDefined();
  });
});
