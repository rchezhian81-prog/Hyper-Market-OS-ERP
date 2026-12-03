import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdirSync } from 'node:fs';
import { HAVE_BROWSER, startBoxPageShop, says, type BoxPageShop } from './lib/r4c-box-page';
import { aBranch } from '../support/a-branch';
import { enrolmentCodeHash } from '../../packages/platform-admin/src/device-enrolment';

/**
 * **C1 · D-171 · OB-947 — Tills & devices gives a handheld its one-time enrolment code, in a real browser, on the store
 * computer, from head office's own route (SP-3a · ADR-0019 · hard rule #4).** Synthetic data only.
 *   • the store manager (who holds the device-management word) sees "Give an enrolment code" on a registered handheld's row
 *     only — not on a till, not on a blocked handheld; a person who only reads the fleet sees it nowhere;
 *   • the press opens the confirm sheet first; "Go back" sends nothing; "Make the code" asks head office once and shows the
 *     code with its expiry, in English and Tamil; head office's register holds only its fingerprint; the browser's storage
 *     never holds the code; "Done" wipes it, and a reload never shows it again;
 *   • with head office out of reach the page says no code was made; a person the box lets press it but head office does not
 *     (the security reviewer) is refused by head office (the rule is not widened) and no code is shown.
 */

const OWNER = 'u-owner'; const MGR = 'u-mgr'; const SEC = 'u-sec'; const READER = 'u-reader';
const FLEET_WORDS = ['platform.health.read', 'platform.device.manage'];
const CODE = /^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/;
const notTheFleetRead = (w: string): boolean => w !== 'POST /v1/platform/devices/fleet-health';
const SHOTS = process.env['C1_SHOTS'];

describe.skipIf(!HAVE_BROWSER)('Tills & devices: give a handheld its enrolment code (C1 · D-171)', () => {
  let shop: BoxPageShop;
  beforeAll(async () => {
    shop = await startBoxPageShop({
      name: 'enrol', pack: { fleetPolicy: { permissions: [] } },
      people: [{ userId: MGR, permissions: FLEET_WORDS }, { userId: SEC, permissions: FLEET_WORDS }, { userId: READER, permissions: ['platform.health.read'] }],
      seed: async (ho, T, store) => {
        await ho.seedOwner(T, OWNER);
        await aBranch(ho, T, OWNER, store);
        await ho.provisionRole(T, MGR, 'store_manager', [store]);
        // The security reviewer reads the fleet at head office but may not manage a device there.
        await ho.provisionRole(T, SEC, 'security_reviewer', [store]);
        // A manager at head office whom THIS computer lets only read the fleet: the page offers no button.
        await ho.provisionRole(T, READER, 'store_manager', [store]);
        const post = async (path: string, body: unknown) => {
          const r = await ho.request({ method: 'POST', path, userId: OWNER, tenantId: T, branchId: store, idempotencyKey: `seed-${path}`, body });
          if (r.status >= 300) throw new Error(`${path}: ${r.status} ${JSON.stringify(r.body)}`);
        };
        await post('/v1/platform/devices/hh-7/register', { branchId: store, kind: 'handheld', label: 'Dock handheld', appVersion: '2.1.0' });
        await post('/v1/platform/devices/hh-8/register', { branchId: store, kind: 'handheld', label: 'Lost handheld', appVersion: '2.1.0' });
        await post('/v1/platform/devices/hh-8/status', { status: 'blocked', reason: 'lost on the floor (synthetic)' });
        await post('/v1/platform/devices/lane-1/register', { branchId: store, kind: 'pos_lane', label: 'Till 1', appVersion: '2.1.0' });
        await post('/v1/platform/version-policy', { policy: { currentVersion: '2.1.0', previousVersion: '2.0.0', minimumSupportedVersion: '2.0.0' } });
      },
    });
  }, 240_000);
  afterAll(async () => { await shop?.stop(); });

  it('the manager confirms, sees the code once with its expiry (English and Tamil); Done wipes it; a reload never shows it', async () => {
    const m = await shop.open(MGR, '/fleet/');
    try {
      await says(m.page, '#health-text', /^The fleet as head office holds it\.$/);
      await m.page.waitForSelector('#enrol-hh-7');
      await says(m.page, '#enrol-hh-7', /^Give an enrolment code$/);
      expect(await m.page.locator('#enrol-lane-1').count()).toBe(0); // a till never enrols
      expect(await m.page.locator('#enrol-hh-8').count()).toBe(0); // a blocked handheld gets no code

      // The confirm sheet comes first; "Go back" sends nothing.
      await m.page.click('#enrol-hh-7');
      await says(m.page, '#sre-confirm-title', /^Give Dock handheld a one-time enrolment code\?$/);
      await says(m.page, '#sre-confirm-detail', /works once, for one day/);
      await m.page.click('#sre-confirm-back');
      expect(m.writes.filter(notTheFleetRead)).toEqual([]);
      expect(await m.page.isHidden('#enrol')).toBe(true);

      await m.page.click('#enrol-hh-7');
      await says(m.page, '#sre-confirm-go', /^Make the code$/);
      await m.page.click('#sre-confirm-go');
      await says(m.page, '#enrol-h', /^Enrolment code for Dock handheld$/);
      const code = (await m.page.textContent('#enrol-code'))!.trim();
      expect(code).toMatch(CODE);
      await says(m.page, '#enrol-device', /^Device id: hh-7$/);
      await says(m.page, '#enrol-until', /^Works once, until \d{1,2} [A-Z][a-z]+ 20\d\d/);
      await says(m.page, '#enrol-lead', /shown only this once/);
      expect(m.writes.filter(notTheFleetRead)).toEqual(['POST /v1/platform/devices/hh-7/enrolment']);

      // Head office holds only its fingerprint; the browser's storage never holds the code.
      const fleet = (await shop.call('GET', '/v1/platform/devices', OWNER)).body as { devices: { deviceId: string; enrolment?: { codeHash: string } }[] };
      expect(fleet.devices.find((d) => d.deviceId === 'hh-7')?.enrolment?.codeHash).toBe(enrolmentCodeHash(code));
      const stored = await m.page.evaluate(() => JSON.stringify({ l: { ...localStorage }, s: { ...sessionStorage } }));
      expect(stored).not.toContain(code);
      expect(stored).not.toContain(code.replace(/-/g, ''));
      if (SHOTS !== undefined) { mkdirSync(SHOTS, { recursive: true }); await m.page.screenshot({ path: `${SHOTS}/c1-code-shown-en.png`, fullPage: true }); }

      await m.page.click('#lang');
      await says(m.page, '#enrol-h', /^Dock handheld-க்கான பதிவுக் குறியீடு$/);
      await says(m.page, '#enrol-until', /வரை வேலை செய்யும்\.$/);
      await says(m.page, '#enrol-hide', /^முடிந்தது — குறியீட்டை மறை$/);
      await says(m.page, '#enrol-hh-7', /^பதிவுக் குறியீடு கொடு$/);
      expect((await m.page.textContent('#enrol-code'))!.trim()).toBe(code);
      if (SHOTS !== undefined) await m.page.screenshot({ path: `${SHOTS}/c1-code-shown-ta.png`, fullPage: true });
      await m.page.click('#lang');

      await m.page.click('#enrol-hide');
      expect(await m.page.isHidden('#enrol')).toBe(true);
      expect(await m.page.content()).not.toContain(code);

      await m.page.reload({ waitUntil: 'load' });
      await m.page.waitForSelector('#enrol-hh-7');
      expect(await m.page.isHidden('#enrol')).toBe(true);
      expect(await m.page.content()).not.toContain(code);
      expect(m.errors).toEqual([]);
    } finally { await m.close(); }
  });

  it('the confirm sheet in Tamil; with head office out of reach the page says no code was made', async () => {
    const m = await shop.open(MGR, '/fleet/');
    try {
      await m.page.waitForSelector('#enrol-hh-7');
      await m.page.click('#lang');
      await m.page.click('#enrol-hh-7');
      await says(m.page, '#sre-confirm-title', /^Dock handheld-க்கு ஒருமுறைப் பதிவுக் குறியீடு கொடுக்கவா\?$/);
      if (SHOTS !== undefined) await m.page.screenshot({ path: `${SHOTS}/c1-confirm-ta.png`, fullPage: true });
      await m.page.click('#sre-confirm-back');
      await m.page.click('#lang');
      await m.page.click('#enrol-hh-7');
      if (SHOTS !== undefined) await m.page.screenshot({ path: `${SHOTS}/c1-confirm-en.png`, fullPage: true });
      await m.page.route('**/v1/platform/devices/*/enrolment', (route) => route.abort('connectionrefused'));
      await m.page.click('#sre-confirm-go');
      await says(m.page, '#enrol-said', /^Head office cannot be reached, so no code was made\. Try again when the internet is back\. Nothing was changed\.$/);
      expect(await m.page.isHidden('#enrol-shown')).toBe(true);
      await m.page.click('#lang');
      await says(m.page, '#enrol-said', /^தலைமை அலுவலகத்தை அடைய முடியவில்லை/);
      expect(m.errors).toEqual([]);
    } finally { await m.close(); }
  });

  it('a person the box lets press it but head office does not is refused — no code; a fleet reader is offered no button', async () => {
    const c = await shop.open(SEC, '/fleet/');
    try {
      await c.page.waitForSelector('#enrol-hh-7');
      await c.page.click('#enrol-hh-7');
      await c.page.click('#sre-confirm-go');
      await says(c.page, '#enrol-said', /^Head office does not let your role give enrolment codes\. No code was made\.$/);
      expect(await c.page.isHidden('#enrol-shown')).toBe(true);
      expect(c.writes.filter(notTheFleetRead)).toEqual(['POST /v1/platform/devices/hh-7/enrolment']);
    } finally { await c.close(); }

    const r = await shop.open(READER, '/fleet/');
    try {
      await says(r.page, '#rows', /Dock handheld/);
      expect(await r.page.locator('.act-enrol').count()).toBe(0);
      expect(r.errors).toEqual([]);
    } finally { await r.close(); }
  });
});
