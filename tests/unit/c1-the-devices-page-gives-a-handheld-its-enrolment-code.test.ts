import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  issueEnrolmentCode, offersEnrolmentCode, fleetEnrolmentPort, enrolmentRefusal, enrolmentExpiry, enrolmentPath,
  ENROLMENT_WORDS, type EnrolmentIssue,
} from '../../apps/web-erp/src/fleet-enrolment-code';
import { deviceRegistryRoutes } from '../../services/platform/src/device-registry';

/**
 * **C1 · D-171 · OB-947 — the Devices page gives a handheld its one-time enrolment code (SP-3a · ADR-0019 · hard rule #4).**
 *
 * Before this, the code came from a technical step (an API call by hand). Now a person who already holds
 * `platform.device.manage` presses "Give an enrolment code" on the handheld's row. The page adds no rule of its own: it asks
 * head office's existing route (no body — its own one-day default), with a fresh key per press, and words every answer. The
 * button is offered only where the route would answer: the word held, a registered handheld or phone. The code is never
 * written to storage, the outbox or a log by the page, and head office's reply is never kept for a replay (`shownOnce`).
 */

const CODE = 'ABCDE-FGHJK-LMNPQ-RS234';
type Sent = { method: string; path: string; key?: string; body?: string };
const fake = (status: number, body: unknown, sent: Sent[] = []) => (async (url: string, init?: RequestInit) => {
  sent.push({ method: init?.method ?? 'GET', path: String(url), key: (init?.headers as Record<string, string>)['idempotency-key'], body: String(init?.body) });
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}) as unknown as typeof globalThis.fetch;
const err = (code: string, whatHappened = 'x') => ({ error: { code, whatHappened } });

describe('C1 · the Devices page gives a handheld its enrolment code (D-171)', () => {
  it('asks head office\'s own route as the person, with no body of its own (the one-day default) and a fresh key per press', async () => {
    const sent: Sent[] = [];
    let n = 0;
    const answer = { deviceId: 'hh 7', code: CODE, expiresAt: '2026-12-04T05:00:00.000Z', issuedAt: '2026-12-03T05:00:00.000Z' };
    const a = await issueEnrolmentCode('hh 7', fake(201, answer, sent), () => `k-${(n += 1)}`);
    const b = await issueEnrolmentCode('hh 7', fake(201, answer, sent), () => `k-${(n += 1)}`);
    expect(a).toEqual({ state: 'issued', deviceId: 'hh 7', code: CODE, expiresAt: '2026-12-04T05:00:00.000Z' });
    expect(b.state).toBe('issued');
    expect(sent).toEqual([
      { method: 'POST', path: '/v1/platform/devices/hh%207/enrolment', key: 'k-1', body: '{}' },
      { method: 'POST', path: '/v1/platform/devices/hh%207/enrolment', key: 'k-2', body: '{}' },
    ]);
    expect(enrolmentPath('a/b')).toBe('/v1/platform/devices/a%2Fb/enrolment');
  });

  it('every refusal is said in words, none of them shows a code; a replayed (withheld) answer is "not known", never a code', async () => {
    const cases: [number, unknown, EnrolmentIssue['state']][] = [
      [503, {}, 'unreachable'], [401, err('unauthenticated'), 'sign_in_needed'], [403, err('forbidden'), 'not_permitted'],
      [404, err('device_not_registered'), 'not_registered'], [409, err('device_not_active'), 'not_active'],
      [422, err('device_kind_cannot_enrol'), 'kind_cannot_enrol'], [403, err('branch_out_of_scope', 'Not your store.'), 'refused'],
      [201, { code: 'withheld — it was shown once, to the person who asked', expiresAt: '2026-12-04T05:00:00.000Z' }, 'not_known'],
      [201, { code: CODE }, 'not_known'],
    ];
    for (const [status, body, state] of cases) {
      const r = await issueEnrolmentCode('hh-7', fake(status, body));
      expect(r.state, `${status} ${JSON.stringify(body)}`).toBe(state);
      for (const lang of ['en', 'ta'] as const) {
        const said = enrolmentRefusal(lang, r)!;
        expect(said.length).toBeGreaterThan(10);
        expect(said).not.toContain(CODE);
      }
    }
    const thrown = (async () => { throw new Error('socket closed'); }) as unknown as typeof globalThis.fetch;
    expect(await issueEnrolmentCode('hh-7', thrown)).toEqual({ state: 'unreachable' });
    expect(enrolmentRefusal('en', { state: 'unreachable' })).toBe('Head office cannot be reached, so no code was made. Try again when the internet is back. Nothing was changed.');
    expect(enrolmentRefusal('en', { state: 'refused', status: 403, said: 'Not your store.' })).toBe('Head office refused: Not your store.');
  });

  it('the button is offered only where the route would answer: the word held, a registered handheld or phone', () => {
    const word = ['platform.health.read', 'platform.device.manage'];
    expect(offersEnrolmentCode(word, { kind: 'handheld', status: 'registered' })).toBe(true);
    expect(offersEnrolmentCode(word, { kind: 'mobile', status: 'registered' })).toBe(true);
    expect(offersEnrolmentCode(['platform.health.read'], { kind: 'handheld', status: 'registered' })).toBe(false);
    expect(offersEnrolmentCode(word, { kind: 'pos_lane', status: 'registered' })).toBe(false);
    expect(offersEnrolmentCode(word, { kind: 'printer', status: 'registered' })).toBe(false);
    expect(offersEnrolmentCode(word, { kind: 'handheld', status: 'blocked' })).toBe(false);
    expect(offersEnrolmentCode(word, { kind: 'handheld', status: 'retired' })).toBe(false);
    expect(offersEnrolmentCode(word, undefined)).toBe(false);
  });

  it('the port asks nothing for a row it would not offer', async () => {
    const sent: Sent[] = [];
    const rows = [{ deviceId: 'hh-1', kind: 'handheld', status: 'registered' }, { deviceId: 'lane-1', kind: 'pos_lane', status: 'registered' }];
    const reader = fleetEnrolmentPort({ permissions: ['platform.health.read'], rows: () => rows, fetch: fake(201, {}, sent) });
    expect(reader.offers('hh-1')).toBe(false);
    expect(await reader.issue('hh-1')).toEqual({ state: 'not_permitted' });
    const mgr = fleetEnrolmentPort({ permissions: ['platform.device.manage'], rows: () => rows, fetch: fake(201, { code: CODE, expiresAt: '2026-12-04T05:00:00.000Z' }, sent) });
    expect(mgr.offers('lane-1')).toBe(false);
    expect(await mgr.issue('lane-1')).toEqual({ state: 'not_permitted' });
    expect(sent).toEqual([]);
    expect(mgr.offers('hh-1')).toBe(true);
    expect((await mgr.issue('hh-1')).state).toBe('issued');
    expect(sent.map((s) => s.path)).toEqual(['/v1/platform/devices/hh-1/enrolment']);
  });

  it('the expiry is said on the shop\'s clock, in the reader\'s language; every word is in Tamil too', () => {
    expect(enrolmentExpiry('en', '2026-12-04T05:00:00.000Z')).toMatch(/4 December 2026.*10:30/);
    expect(enrolmentExpiry('ta', '2026-12-04T05:00:00.000Z')).toMatch(/டிசம்பர்/);
    expect(Object.keys(ENROLMENT_WORDS.ta).sort()).toEqual(Object.keys(ENROLMENT_WORDS.en).sort());
    for (const k of Object.keys(ENROLMENT_WORDS.en) as (keyof typeof ENROLMENT_WORDS.en)[]) {
      expect(ENROLMENT_WORDS.ta[k]).not.toBe(ENROLMENT_WORDS.en[k]);
      expect(ENROLMENT_WORDS.ta[k]).toMatch(/[஀-௿]/);
    }
  });

  it('head office\'s route keeps no copy of the code for a replay (shownOnce), and the page never stores or logs it', () => {
    const route = deviceRegistryRoutes({ fleet: () => [], recordDeviceEvent: () => undefined, now: () => '2026-12-03T05:00:00.000Z' })
      .find((r) => r.path === '/v1/platform/devices/:deviceId/enrolment')!;
    expect(route.permission).toBe('platform.device.manage');
    expect(route.shownOnce).toEqual(['code']);
    const page = readFileSync('apps/web-erp/web/fleet.js', 'utf8');
    const section = page.slice(page.indexOf('// ── C1 · D-171'), page.indexOf('// ── end C1'));
    expect(section.length).toBeGreaterThan(500);
    expect(section).not.toMatch(/localStorage|sessionStorage|indexedDB|console\.|history\.|location\.|requestDeviceChange|fleetOutbox/);
    expect(section).toMatch(/sreOffice|office\(\)/);
    expect(section).toMatch(/pagehide/);
  });
});
