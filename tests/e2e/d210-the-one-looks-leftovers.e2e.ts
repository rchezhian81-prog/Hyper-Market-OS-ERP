import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser } from 'playwright-core';
import { startOfficeShop, PEOPLE, type OfficeShop } from './lib/office-shop';
import { ERP_NAVIGATION } from '../../apps/web-erp/src/navigation';
import { measureLeftovers, leftoverBreaches, type LeftoverMeasure } from './lib/leftover-rules';

/**
 * **D-210 (outside re-audit of 4949c24, update 1.0.2502, 25 Dec 2026, LOW): the one look holds; a few screens were left.**
 *
 * The REAL store computer fed by the REAL head office; every office menu screen it serves (the device screens excepted),
 * opened as the owner (and, for the three screens no owner may open, as the one role that may), at 1366, 1600 and 1920 px.
 * On each, the nine leftover rules (tests/e2e/lib/leftover-rules.ts) are measured: every label one look, every field
 * 12 px corners, every card one corner and padding, controls in a row level (a list's tool row too), Today's top cards one
 * height that fits and its Purchase to shelf tiles filling their row, quiet buttons outlined, a page's sections one way,
 * a page's explanations one size, and no browser date box. A screen that breaks a rule fails here unless it is on
 * `STILL_BREAKS`, with the reason the owner was given; one on that list that no longer breaks it fails too.
 * D-208's twelve rules are kept by their own test (d208-every-office-screen-follows-one-look).
 *
 * `D210_OUT` (a folder), when set: every measurement is written there as JSON, the breaches as text, and Today and
 * Supplier bills are photographed at 1366 and 1920. `D210_ONLY` (comma-separated screen ids): only those screens.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const OUT = process.env['D210_OUT'];
const WIDTHS = [{ width: 1366, height: 768 }, { width: 1600, height: 900 }, { width: 1920, height: 1080 }] as const;
const ONLY = process.env['D210_ONLY']?.split(',');
const OFFICE = ERP_NAVIGATION.filter((i) => (i.served ?? 'box') === 'box' && i.group !== 'Devices' && (ONLY === undefined || ONLY.includes(i.id)));
const OTHER_ROLE: Readonly<Record<string, string>> = { 'posh-committee': 'u-ic', partners: 'u-partner', 'developer-docs': 'u-partner' };
/** The two screens the owner judges by eye. */
const TWO = ['dashboard', 'supplier-bills'];

/** Screens that still break a leftover rule, and why (told to the owner). Key: `<screen id> <rule>`. */
const STILL_BREAKS: Readonly<Record<string, string>> = {};

describe.skipIf(!existsSync(CHROMIUM))('D-210: the one look\'s leftovers, on every office screen at 1366, 1600 and 1920 px', () => {
  let browser: Browser;
  let shop: OfficeShop;
  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    shop = await startOfficeShop(browser, {
      seed: async (_ok, h, T) => { await h.provisionRole(T, 'u-ic', 'internal_committee', ['S1']); await h.provisionRole(T, 'u-partner', 'platform_admin', 'all'); },
    });
    if (OUT !== undefined) mkdirSync(OUT, { recursive: true });
  }, 300_000);
  afterAll(async () => { await shop?.stop(); await browser?.close(); });

  it.each(WIDTHS)('at $width px: every office screen keeps every leftover rule (or is on the list, with its reason)', async (vp) => {
    const found = new Set<string>();
    const lines: string[] = [];
    const measured: LeftoverMeasure[] = [];
    const perRule: Record<string, number> = {};
    for (const who of [PEOPLE.owner, ...new Set(Object.values(OTHER_ROLE))]) {
      const items = OFFICE.filter((i) => (OTHER_ROLE[i.id] ?? PEOPLE.owner) === who);
      const s = await shop.asPerson(who, { viewport: vp, deviceScaleFactor: 1 });
      try {
        for (const item of items) {
          await s.page.goto(`${shop.base}${item.path}`, { waitUntil: 'load' });
          await s.page.waitForFunction('globalThis.sreChrome !== undefined').catch(() => {});
          await s.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
          await s.page.waitForTimeout(300);
          const m = await measureLeftovers(s.page);
          measured.push({ ...m, path: item.id });
          if (OUT !== undefined && (TWO.includes(item.id) || ONLY !== undefined) && vp.width !== 1600) await s.page.screenshot({ path: join(OUT, `${item.id}-${vp.width}.png`), fullPage: false });
          for (const b of leftoverBreaches(m)) {
            const key = `${item.id} ${b.rule}`;
            found.add(key);
            perRule[b.rule] = (perRule[b.rule] ?? 0) + 1;
            if (STILL_BREAKS[key] === undefined) lines.push(`${item.id} ${b.rule}: ${b.detail}`);
          }
        }
      } finally { await s.context.close(); }
    }
    if (OUT !== undefined) {
      writeFileSync(join(OUT, `leftovers-${vp.width}.json`), JSON.stringify(measured, null, 1));
      writeFileSync(join(OUT, `breaches-${vp.width}.txt`), `${Object.entries(perRule).sort().map(([r, n]) => `${r}: ${n} screens`).join('\n')}\n\n${lines.join('\n')}\n`);
    }
    const fixed = ONLY === undefined ? Object.keys(STILL_BREAKS).filter((k) => !found.has(k) && vp.width === 1366) : [];
    expect(lines, `leftover rule breaches at ${vp.width}px`).toEqual([]);
    expect(fixed, 'on the list but no longer broken — take them off it').toEqual([]);
  }, 1_800_000);

  it('a date box shows day/month/year on a computer set to American English, and the page still reads the day it means', async () => {
    const s = await shop.asPerson(PEOPLE.owner, { viewport: WIDTHS[0], deviceScaleFactor: 1, locale: 'en-US' });
    try {
      await s.page.goto(`${shop.base}/goods-receipt`, { waitUntil: 'load' });
      await s.page.waitForFunction('globalThis.sreChrome !== undefined');
      await s.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
      const box = s.page.locator('#lookup-from');
      await expect.poll(() => box.getAttribute('type')).toBe('text');
      const shown = (): Promise<string> => s.page.evaluate("Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').get.call(document.getElementById('lookup-from'))") as Promise<string>;
      type Box = { value: string; validity: { valid: boolean } };
      // the page writes the day it means (ISO), as it always did: the box shows it day first
      await box.evaluate((el) => { (el as unknown as Box).value = '2026-12-01'; });
      expect(await shown()).toBe('01/12/2026');
      expect(await box.getAttribute('placeholder')).toBe('dd/mm/yyyy');
      // a person types day first: the page reads the day meant, not the 12th of January
      await box.fill('25/12/2026');
      expect(await box.evaluate((el) => (el as unknown as Box).value)).toBe('2026-12-25');
      // a day that does not exist is refused in the box, and the page reads nothing
      await box.fill('31/02/2026');
      expect(await box.evaluate((el) => (el as unknown as Box).value)).toBe('');
      expect(await box.evaluate((el) => (el as unknown as Box).validity.valid)).toBe(false);
      // the calendar beside it still picks a day
      expect(await s.page.locator('#lookup-from-calendar-open').isVisible()).toBe(true);
    } finally { await s.context.close(); }
  });

  it('bites: a grey label, a 10 px field, a 14 px card, an outline-less quiet button, a bare section, two text sizes and a browser date box are reported', async () => {
    const s = await shop.asPerson(PEOPLE.owner, { viewport: WIDTHS[2], deviceScaleFactor: 1 });
    try {
      await s.page.goto(`${shop.base}/customers`, { waitUntil: 'load' });
      await s.page.waitForFunction('globalThis.sreChrome !== undefined');
      await s.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
      const plant = `(() => { const m = document.querySelector('main'); [...m.children].forEach((c) => c.remove());
        const a = document.createElement('section'); a.style.cssText = 'border:1px solid #ccc !important;border-radius:14px !important;padding:16px !important';
        a.innerHTML = '<h2>One</h2><label style="font-weight:400 !important;color:#5c5646 !important">Kind of loss</label><div role="group">x</div><input aria-label="Ten" style="border-radius:10px !important"><button class="sre-btn sre-btn-quiet" style="border-color:transparent !important">Show more</button>';
        const b = document.createElement('section'); b.style.cssText = 'border:0 !important;background:transparent !important;padding:0 !important'; b.innerHTML = '<h2>Two</h2><p style="font-size:14px !important">A paragraph of explanation that runs long enough to count as words.</p><p style="font-size:16px !important">Another paragraph of explanation that runs long enough to count as words.</p><input type="date" aria-label="Day">';
        m.append(a, b); })()`;
      const rules = leftoverBreaches(await measureLeftovers(s.page, plant)).map((b) => b.rule);
      expect(rules).toEqual(expect.arrayContaining(['E1', 'E2', 'E3', 'E6', 'E7', 'E8', 'E9']));
    } finally { await s.context.close(); }
  });
});
