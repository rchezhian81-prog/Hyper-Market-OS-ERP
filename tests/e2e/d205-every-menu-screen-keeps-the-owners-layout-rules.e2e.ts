import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser } from 'playwright-core';
import { startOfficeShop, PEOPLE, type OfficeShop } from './lib/office-shop';
import { ERP_NAVIGATION } from '../../apps/web-erp/src/navigation';
import { measureLayout, breaches, type LayoutMeasure } from './lib/layout-rules';

/**
 * **D-205 (owner's own finding, 12 Dec 2026, HIGH): the screens waste space and the layout is not tidy — the shared
 * design rules, on every menu screen, at 1366, 1600 and 1920 px wide.**
 *
 * The REAL store computer fed by the REAL head office; every menu screen it serves (the device shells excepted), opened
 * as the owner (and, for the three screens no owner may open, as the one role that may), at three desk widths. On each,
 * the owner's twelve rules are measured (tests/e2e/lib/layout-rules.ts). A screen that breaks a rule fails here unless it
 * is on `STILL_BREAKS` below, each with the reason the owner was given; a screen on that list that no longer breaks its
 * rule fails too, so the list stays honest. Rule 4's "lower half" is counted across all screens at 1366×768: fewer than 20.
 *
 * `D205_OUT` (a folder), when set: every measurement is written there as JSON (the before and after evidence), and the
 * seven screens the owner judges by eye are photographed at 1366 and 1920 px.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const OUT = process.env['D205_OUT'];
const WIDTHS = [{ width: 1366, height: 768 }, { width: 1600, height: 900 }, { width: 1920, height: 1080 }] as const;
/** `D205_ONLY` (comma-separated screen ids), when set: only those screens, for a quick look while working. */
const ONLY = process.env['D205_ONLY']?.split(',');
const OFFICE = ERP_NAVIGATION.filter((i) => (i.served ?? 'box') === 'box' && i.group !== 'Devices' && (ONLY === undefined || ONLY.includes(i.id)));
const OTHER_ROLE: Readonly<Record<string, string>> = { 'posh-committee': 'u-ic', partners: 'u-partner', 'developer-docs': 'u-partner' };
/** The seven screens the owner judges by eye. */
const SEVEN = ['dashboard', 'cash-office', 'buying', 'products', 'supplier-bills', 'settings', 'finance-close'];

/** Screens that still break a rule, and why (told to the owner). Key: `<screen id> <rule>`. */
const STILL_BREAKS: Readonly<Record<string, string>> = {
  // Rule 12 — a till has no list of names to pick from yet (head office keeps tills by id only): the next step builds one.
  'cash-office R12': 'Till id: there is no list of tills by name to pick from yet — the next step builds that list',
  'fleet R12': 'Device id (a till\'s lane id): there is no list of tills by name to pick from yet — the next step',
  'compliance-registers R12': 'Licences: the person\'s sign-in id and their name are typed side by side; picking them by name needs that page changed',
  // Rule 5 — two headers whose own words are long.
  'dashboard R5': 'Today keeps the trading day and who is running the shop beside its name; at 1366 px they take a second line (76 px)',
  'posh-committee R5': 'the committee\'s long page name ("Committee: make the annual report") takes two lines',
  // Rule 4 — two reading pages whose form comes after what they show.
  'payroll-legal R4': 'a reading page: the CA\'s legal figures come first, the employer\'s details form after them',
  'facilities R4': 'the store\'s equipment summary comes before the first field',
  // Rule 6 — a screen deep in a long workspace: the menu scrolls to it and cuts a row at its edge.
  'ai-drafts R6': 'the menu scrolls to this screen deep in its workspace; 11 rows show whole, a 12th is cut at the edge',
  'dock-diary R6': 'as ai-drafts', 'ess R6': 'as ai-drafts', 'order-refunds R6': 'as ai-drafts', 'production-costs R6': 'as ai-drafts',
  'return-governance R6': 'as ai-drafts', 'service R6': 'as ai-drafts',
  // Rule 8 — the page itself writes the same sentence twice: a change on that page.
  'checklist R8': 'the page writes "There are no checklists for today" twice', 'finance R8': 'the page writes the takings note twice',
  'rostering R8': 'the page writes "No gaps — every required role on every shift is covered" twice', 'waste-analytics R8': 'the page writes its window line and "Nothing was lost" twice',
  // Rule 9 — a page's own block above its work.
  'merchandising R9': 'the page\'s own 110 px block sits above its work (not one of the shared notices)',
  // Rule 10 — a page's own layout puts a button or a label right under a field.
  'concessions R10': 'its own layout: "Show them" 6 px under the sale number', 'goods-receipt R10': 'its own layout: "Save correction" right under its field',
  'space-setup R10': 'its own grid of shelf fields', 'supplier-scorecard R10': 'its own layout: "Ask for approval" right under the lead time',
};

describe.skipIf(!existsSync(CHROMIUM))('D-205: every menu screen keeps the owner\'s layout rules at 1366, 1600 and 1920 px', () => {
  let browser: Browser;
  let shop: OfficeShop;
  const all: LayoutMeasure[] = [];
  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    shop = await startOfficeShop(browser, {
      seed: async (_ok, h, T) => { await h.provisionRole(T, 'u-ic', 'internal_committee', ['S1']); await h.provisionRole(T, 'u-partner', 'platform_admin', 'all'); },
    });
    if (OUT !== undefined) mkdirSync(OUT, { recursive: true });
  }, 300_000);
  afterAll(async () => { await shop?.stop(); await browser?.close(); });

  it.each(WIDTHS)('at $width px: every menu screen keeps every rule (or is on the list, with its reason)', async (vp) => {
    const found = new Set<string>();
    const lines: string[] = [];
    const measured: LayoutMeasure[] = [];
    let lowerHalf = 0;
    for (const who of [PEOPLE.owner, ...new Set(Object.values(OTHER_ROLE))]) {
      const items = OFFICE.filter((i) => (OTHER_ROLE[i.id] ?? PEOPLE.owner) === who);
      const s = await shop.asPerson(who, { viewport: vp, deviceScaleFactor: 1 });
      try {
        for (const item of items) {
          await s.page.goto(`${shop.base}${item.path}`, { waitUntil: 'load' });
          await s.page.waitForFunction('globalThis.sreChrome !== undefined').catch(() => {});
          await s.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
          await s.page.waitForTimeout(300);
          const m = await measureLayout(s.page);
          measured.push({ ...m, path: item.id } as LayoutMeasure);
          if (OUT !== undefined && (SEVEN.includes(item.id) || ONLY !== undefined) && vp.width !== 1600) await s.page.screenshot({ path: join(OUT, `${item.id}-${vp.width}.png`), fullPage: false });
          for (const b of breaches(m)) {
            if (b.rule === 'R4half') { if (vp.width === 1366) lowerHalf += 1; continue; }
            const key = `${item.id} ${b.rule}`;
            found.add(key);
            if (STILL_BREAKS[key] === undefined) lines.push(`${item.id} ${b.rule}: ${b.detail}`);
          }
        }
      } finally { await s.context.close(); }
    }
    all.push(...measured);
    if (OUT !== undefined) { writeFileSync(join(OUT, `layout-${vp.width}.json`), JSON.stringify(measured, null, 1)); writeFileSync(join(OUT, `breaches-${vp.width}.txt`), `${lines.join('\n')}\n`); }
    const fixed = ONLY === undefined ? Object.keys(STILL_BREAKS).filter((k) => !found.has(k) && vp.width === 1366) : [];
    expect(lines, `rule breaches at ${vp.width}px`).toEqual([]);
    expect(fixed, 'on the list but no longer broken — take them off it').toEqual([]);
    if (vp.width === 1366 && ONLY === undefined) expect(lowerHalf, 'screens whose work starts in the lower half at 1366×768').toBeLessThan(20);
  }, 1_800_000);

  it('bites: a page with a wide field, a tall tile, a repeated sentence and a third button height is reported', async () => {
    const s = await shop.asPerson(PEOPLE.owner, { viewport: WIDTHS[2], deviceScaleFactor: 1 });
    try {
      await s.page.goto(`${shop.base}/customers`, { waitUntil: 'load' });
      await s.page.waitForFunction('globalThis.sreChrome !== undefined');
      await s.page.evaluate(`(() => { const m = document.querySelector('main');
        const i = document.createElement('input'); i.setAttribute('aria-label', 'Till id'); i.style.width = '900px'; i.style.maxWidth = 'none'; i.style.display = 'block'; m.prepend(i);
        for (let n = 0; n < 2; n++) { const p = document.createElement('p'); p.textContent = 'No over/shorts to account for today'; m.append(p); }
        for (const h of [46, 52, 56]) { const b = document.createElement('button'); b.textContent = 'B' + h; b.style.cssText = 'height:' + h + 'px;min-height:' + h + 'px'; m.append(b); } })()`);
      const rules = breaches(await measureLayout(s.page)).map((b) => b.rule);
      expect(rules).toEqual(expect.arrayContaining(['R2', 'R8', 'R11', 'R12']));
    } finally { await s.context.close(); }
  });
});
