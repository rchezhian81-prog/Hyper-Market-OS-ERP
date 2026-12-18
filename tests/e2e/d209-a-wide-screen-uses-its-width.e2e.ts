import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startOfficeShop, PEOPLE, type OfficeShop } from './lib/office-shop';
import { ERP_NAVIGATION } from '../../apps/web-erp/src/navigation';
import { MEASURE_WIDTH, widthBreaches, type WidthMeasure } from './lib/width-rules';

/**
 * **D-209 (owner's own finding, 18 Dec 2026, on store PC update 1.0.2497, with pictures of Today and Receive: "still there
 * is lot of empty space"): a wide screen's width is used.**
 *
 * The REAL store computer fed by the REAL head office; every office menu screen it serves (the device screens excepted),
 * and Today's Receive, Count and Close-the-day tabs, opened as the owner (and, for the three screens no owner may open, as
 * the one role that may), at 1366, 1600 and 1920 px. On each: W1 the working area fills the width beside the menu; W2 a
 * form with room for a second column does not stack three or more fields one under another; W3 a field put in a column
 * is never squeezed under 400 px (tests/e2e/lib/width-rules.ts).
 * A screen that breaks a rule fails here unless it is on `STILL_BREAKS`, with the reason the owner was given; a screen on
 * that list that no longer breaks it fails too.
 *
 * `D209_OUT` (a folder), when set: the measurements as JSON and the breaches as text; Today and its Receive tab are
 * photographed at 1366 and 1920 (the pictures the owner judges by eye). `D209_ONLY` (comma-separated screen ids, `receive`,
 * `count` and `close` for Today's tabs): only those, for a quick look while working.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const OUT = process.env['D209_OUT'];
const WIDTHS = [{ width: 1366, height: 768 }, { width: 1600, height: 900 }, { width: 1920, height: 1080 }] as const;
const ONLY = process.env['D209_ONLY']?.split(',');
const OFFICE = ERP_NAVIGATION.filter((i) => (i.served ?? 'box') === 'box' && i.group !== 'Devices' && (ONLY === undefined || ONLY.includes(i.id)));
const OTHER_ROLE: Readonly<Record<string, string>> = { 'posh-committee': 'u-ic', partners: 'u-partner', 'developer-docs': 'u-partner' };
/** Today's own tabs: the work the owner photographed (Receive) is one of them. */
const TABS = ['receive', 'count', 'close'].filter((t) => ONLY === undefined || ONLY.includes(t));
const PICTURES = ['dashboard', 'receive'];

/** Screens that still break a width rule, and why (told to the owner). Key: `<screen id> <rule>`. */
const STILL_BREAKS: Readonly<Record<string, string>> = {};

async function open(page: Page, url: string, tab?: string): Promise<void> {
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('globalThis.sreChrome !== undefined').catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
  if (tab !== undefined) { await page.click(`#tab-${tab}`); await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {}); }
  await page.waitForTimeout(300);
}

describe.skipIf(!existsSync(CHROMIUM))('D-209: a wide screen uses its width, at 1366, 1600 and 1920 px', () => {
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

  it.each(WIDTHS)('at $width px: every office screen and Today\'s tabs use the width (or are on the list, with the reason)', async (vp) => {
    const found = new Set<string>();
    const lines: string[] = [];
    const measured: WidthMeasure[] = [];
    const check = async (page: Page, id: string): Promise<void> => {
      const m = (await page.evaluate(MEASURE_WIDTH)) as WidthMeasure;
      measured.push(m);
      if (OUT !== undefined && PICTURES.includes(id) && vp.width !== 1600) await page.screenshot({ path: join(OUT, `${id}-${vp.width}.png`), fullPage: false });
      for (const b of widthBreaches(m)) {
        const key = `${id} ${b.rule}`;
        found.add(key);
        if (STILL_BREAKS[key] === undefined) lines.push(`${id} ${b.rule}: ${b.detail}`);
      }
    };
    for (const who of [PEOPLE.owner, ...new Set(Object.values(OTHER_ROLE))]) {
      const items = OFFICE.filter((i) => (OTHER_ROLE[i.id] ?? PEOPLE.owner) === who);
      const s = await shop.asPerson(who, { viewport: vp, deviceScaleFactor: 1 });
      try {
        for (const item of items) { await open(s.page, `${shop.base}${item.path}`); await check(s.page, item.id); }
        if (who === PEOPLE.owner) for (const tab of TABS) { await open(s.page, `${shop.base}/manager/`, tab); await check(s.page, tab); }
      } finally { await s.context.close(); }
    }
    if (OUT !== undefined) {
      writeFileSync(join(OUT, `width-${vp.width}.json`), JSON.stringify(measured, null, 1));
      writeFileSync(join(OUT, `breaches-${vp.width}.txt`), `${lines.join('\n')}\n`);
    }
    const fixed = ONLY === undefined ? Object.keys(STILL_BREAKS).filter((k) => !found.has(k) && vp.width === 1920) : [];
    expect(lines, `width rule breaches at ${vp.width}px`).toEqual([]);
    expect(fixed, 'on the list but no longer broken — take them off it').toEqual([]);
  }, 1_800_000);

  it('bites: a capped working area, three fields stacked beside empty room and a squeezed column are reported', async () => {
    const s = await shop.asPerson(PEOPLE.owner, { viewport: WIDTHS[2], deviceScaleFactor: 1 });
    try {
      await open(s.page, `${shop.base}/customers`);
      const plant = `(() => { const m = document.querySelector('main'); m.style.setProperty('max-width', '900px', 'important');
        const w = document.createElement('div'); w.style.cssText = 'display:block !important';
        for (const t of ['One', 'Two', 'Three']) { const f = document.createElement('div'); const l = document.createElement('label'); l.textContent = t; l.htmlFor = 'bite-' + t;
          const i = document.createElement('input'); i.id = 'bite-' + t; i.style.cssText = 'width:200px !important;max-width:200px !important'; f.append(l, i); w.append(f); }
        [...m.children].forEach((c) => c.remove()); m.append(w); })(); `;
      const rules = widthBreaches((await s.page.evaluate(plant + MEASURE_WIDTH)) as WidthMeasure).map((b) => b.rule);
      expect(rules).toEqual(expect.arrayContaining(['W1', 'W2']));
      const squeeze = `(() => { const m = document.querySelector('main'); const w = document.createElement('div'); w.setAttribute('data-sre-form-cols', '2');
        w.style.cssText = 'display:grid !important;grid-template-columns:560px 560px 120px'; for (const c of [1, 2, 3]) { const f = document.createElement('div');
        f.setAttribute('data-sre-form-field', String(c)); f.style.cssText = 'grid-column:' + c + ' !important'; const i = document.createElement('input'); i.setAttribute('aria-label', 'Squeezed ' + c); f.append(i); w.append(f); }
        [...m.children].forEach((k) => k.remove()); m.append(w); })(); `;
      expect(widthBreaches((await s.page.evaluate(squeeze + MEASURE_WIDTH)) as WidthMeasure).map((b) => b.rule)).toContain('W3');
    } finally { await s.context.close(); }
  });
});
