import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser } from 'playwright-core';
import { startOfficeShop, PEOPLE, type OfficeShop } from './lib/office-shop';
import { ERP_NAVIGATION } from '../../apps/web-erp/src/navigation';
import { measureDesign, designBreaches, type DesignMeasure } from './lib/design-rules';

/**
 * **D-208 (outside audit of d0f4a21, 16 Dec 2026, MEDIUM): the sizes are right; the screens did not follow ONE look.**
 *
 * The REAL store computer fed by the REAL head office; every office menu screen it serves (the device screens excepted),
 * opened as the owner (and, for the three screens no owner may open, as the one role that may), at 1366, 1600 and 1920 px.
 * On each, the owner's twelve design rules are measured (tests/e2e/lib/design-rules.ts): one start line, one field look,
 * one button shape and two button text styles, five type sizes and two weights, one h2 and one h3, one card, one spacing
 * scale, fields and buttons level in a row, explanations at most about 720 px wide, calm "nothing to do" messages, Today's
 * four top cards one compact row, one label style. A screen that breaks a rule fails here unless it is on `STILL_BREAKS`,
 * each with the reason the owner was given; a screen on that list that no longer breaks it fails too, so the list stays
 * honest. D-205's and D-207's rules are kept by their own test (d205-every-menu-screen-keeps-the-owners-layout-rules).
 *
 * `D208_OUT` (a folder), when set: every measurement is written there as JSON, the breaches as text, and the five screens
 * the owner judges by eye (Today, Cash over / short, Supplier bills, Users, Price lists) are photographed at 1366 and 1920.
 * `D208_ONLY` (comma-separated screen ids): only those screens, for a quick look while working.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const OUT = process.env['D208_OUT'];
const WIDTHS = [{ width: 1366, height: 768 }, { width: 1600, height: 900 }, { width: 1920, height: 1080 }] as const;
const ONLY = process.env['D208_ONLY']?.split(',');
const OFFICE = ERP_NAVIGATION.filter((i) => (i.served ?? 'box') === 'box' && i.group !== 'Devices' && (ONLY === undefined || ONLY.includes(i.id)));
const OTHER_ROLE: Readonly<Record<string, string>> = { 'posh-committee': 'u-ic', partners: 'u-partner', 'developer-docs': 'u-partner' };
/** The five screens the owner judges by eye. */
const FIVE = ['dashboard', 'cash-office', 'supplier-bills', 'users', 'price-lists'];

/** Screens that still break a design rule, and why (told to the owner). Key: `<screen id> <rule>`. */
const STILL_BREAKS: Readonly<Record<string, string>> = {};

describe.skipIf(!existsSync(CHROMIUM))('D-208: every office screen follows one look at 1366, 1600 and 1920 px', () => {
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

  it.each(WIDTHS)('at $width px: every office screen keeps every design rule (or is on the list, with its reason)', async (vp) => {
    const found = new Set<string>();
    const lines: string[] = [];
    const measured: DesignMeasure[] = [];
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
          const m = await measureDesign(s.page);
          measured.push({ ...m, path: item.id });
          if (OUT !== undefined && (FIVE.includes(item.id) || ONLY !== undefined) && vp.width !== 1600) await s.page.screenshot({ path: join(OUT, `${item.id}-${vp.width}.png`), fullPage: false });
          for (const b of designBreaches(m)) {
            const key = `${item.id} ${b.rule}`;
            found.add(key);
            perRule[b.rule] = (perRule[b.rule] ?? 0) + 1;
            if (STILL_BREAKS[key] === undefined) lines.push(`${item.id} ${b.rule}: ${b.detail}`);
          }
        }
      } finally { await s.context.close(); }
    }
    if (OUT !== undefined) {
      writeFileSync(join(OUT, `design-${vp.width}.json`), JSON.stringify(measured, null, 1));
      writeFileSync(join(OUT, `breaches-${vp.width}.txt`), `${Object.entries(perRule).sort().map(([r, n]) => `${r}: ${n} screens`).join('\n')}\n\n${lines.join('\n')}\n`);
    }
    const fixed = ONLY === undefined ? Object.keys(STILL_BREAKS).filter((k) => !found.has(k) && vp.width === 1366) : [];
    expect(lines, `design rule breaches at ${vp.width}px`).toEqual([]);
    expect(fixed, 'on the list but no longer broken — take them off it').toEqual([]);
  }, 1_800_000);

  it('bites: a field with other corners, a square button, a 15 px line, a loud "nothing to do" and a centred block are reported', async () => {
    const s = await shop.asPerson(PEOPLE.owner, { viewport: WIDTHS[2], deviceScaleFactor: 1 });
    try {
      await s.page.goto(`${shop.base}/customers`, { waitUntil: 'load' });
      await s.page.waitForFunction('globalThis.sreChrome !== undefined');
      await s.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
      const plant = `(() => { const m = document.querySelector('main');
        const w = document.createElement('div'); w.style.cssText = 'margin:0 auto !important;max-width:600px !important';
        const i = document.createElement('input'); i.setAttribute('aria-label', 'Bite'); i.style.cssText = 'border-radius:3px !important;height:52px !important';
        const b = document.createElement('button'); b.textContent = 'Square'; b.style.cssText = 'border-radius:0 !important;background:#eee !important;font-size:17px !important';
        const p = document.createElement('p'); p.textContent = 'A fifteen pixel line of words'; p.style.cssText = 'font-size:15px !important';
        const n = document.createElement('p'); n.textContent = 'No over/shorts to account for today'; n.style.cssText = 'color:#9c4f17 !important;font-size:16px !important';
        w.append(i, b, p, n); [...m.children].forEach((c) => c.remove()); m.append(w); })()`;
      const rules = designBreaches(await measureDesign(s.page, plant)).map((b) => b.rule);
      expect(rules).toEqual(expect.arrayContaining(['C1', 'C2', 'C3', 'C4', 'C10']));
    } finally { await s.context.close(); }
  });
});
