import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startOfficeShop, PEOPLE, type OfficeShop } from './lib/office-shop';

/**
 * **D-200 (outside audit, 11 Dec 2026, item 4; owner: "/old-system has 95 fields and is 11,000px tall; /settings 7,760px;
 * /adoption 7,084px; /data-io 5,701px; /setup 5,407px. Break each into tabs or steps, and hide rarely used fields until
 * asked for.")**
 *
 * Measured on the base before the change, as the owner at 1280 × 800: Old system checks 10,973 px, Settings 8,188 px,
 * Training and adoption 6,880 px, Import & export 4,753 px, Store setup 5,549 px. Now each opens on its first tab or step,
 * at most 2,500 px tall; every tab / step opens and shows its fields; one rarely used field (OB-975) stays out of sight
 * until "More …" is pressed; the tab tiles are the shared ones (`#tabs` → `.sre-tab`), at least 44 px on a 360 px phone,
 * in English and Tamil, with no sideways scroll; and a #link to a part of the page opens the tab that holds it.
 */
const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const DESK = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };
const BOUND = 2_500;
const SHOTS = process.env['D200_SHOTS'];

interface Screen {
  readonly name: string; readonly path: string;
  /** what is pressed, in order, to show the rarely used field (its tab, then its "More …"), and the field */
  readonly more: readonly string[]; readonly rare: string;
  /** a #link to a part on a later tab, and that part */
  readonly hash: string;
  /** what a person does first so the field is a rarely used one (Import: a load that is not financial) */
  readonly first?: (page: Page) => Promise<unknown>;
}
const ALL: readonly Screen[] = [
  { name: 'Old system checks', path: '/old-system', more: ['#tab-source', '#src-more > summary'], rare: '#src-owner', hash: 'retire' },
  { name: 'Settings', path: '/settings', more: ['#more-settings > summary'], rare: '#more-rows > li', hash: 'working-time' },
  { name: 'Training and adoption', path: '/adoption', more: ['#tab-cur', '#cur-roles details > summary'], rare: '#cur-roles details input[type="checkbox"]', hash: 'prod' },
  { name: 'Import & export', path: '/data-io', more: ['#tab-in', '#import-more > summary'], rare: '#import-total', hash: 'import-panel',
    // a financial load (supplier bills) opens its declared total by itself; any other load keeps it under More options
    first: async (page) => page.selectOption('#import-template', (await page.getAttribute('#import-template option:not([data-financial])', 'value'))!) },
  { name: 'Store setup', path: '/setup', more: ['#tab-defaults'], rare: '#view-defaults input, #view-defaults select', hash: 'prefixes' },
];
/** One screen at a time while working on it (D200_ONLY=/settings); all five otherwise. */
const SCREENS = ALL.filter((s) => (process.env['D200_ONLY'] || s.path) === s.path);

async function open(page: Page, url: string, lang: 'en' | 'ta'): Promise<void> {
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('globalThis.sreChrome !== undefined');
  const now = await page.getAttribute('html', 'lang');
  if ((now ?? 'en').startsWith('ta') !== (lang === 'ta')) {
    await page.click('#lang');
    await page.waitForFunction(`document.documentElement.lang.startsWith('${lang}')`);
  }
  await page.waitForTimeout(1_500); // the page's reads from head office and the chrome's late paints
}

const measure = (page: Page): Promise<{ height: number; scrollX: number }> => page.evaluate(() => {
  const d = (globalThis as unknown as { document: { documentElement: { scrollHeight: number; scrollWidth: number; clientWidth: number } } }).document.documentElement;
  return { height: d.scrollHeight, scrollX: d.scrollWidth - d.clientWidth };
});

/** The tab tiles a person can press, in order: id, words, height. */
const tiles = (page: Page): Promise<Array<{ id: string; words: string; height: number }>> => page.evaluate(() => {
  const d = (globalThis as unknown as { document: { querySelectorAll(q: string): ArrayLike<{ id: string; textContent: string | null; hidden: boolean; classList: { contains(c: string): boolean }; getBoundingClientRect(): { height: number } }> } }).document;
  return Array.from(d.querySelectorAll('#tabs button')).filter((b) => !b.hidden && b.classList.contains('sre-tab')).map((b) => ({ id: b.id, words: (b.textContent ?? '').trim(), height: b.getBoundingClientRect().height }));
});

/** Something a person can fill in or press, shown on the screen inside the tab's own part. */
const shownFieldIn = (page: Page, tabId: string): Promise<number> => page.evaluate((id) => {
  type E = { hidden: boolean; getAttribute(n: string): string | null; querySelectorAll(q: string): ArrayLike<{ getBoundingClientRect(): { width: number; height: number } }> };
  const d = (globalThis as unknown as { document: { getElementById(i: string): E | null } }).document;
  const tab = d.getElementById(id)!;
  const view = d.getElementById(tab.getAttribute('aria-controls') ?? `view-${id.slice(4)}`);
  if (view === null || view.hidden) return -1;
  return Array.from(view.querySelectorAll('input, select, textarea, button, summary')).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).length;
}, tabId);

describe.skipIf(!existsSync(CHROMIUM))('D-200: five long screens open in tabs or steps', () => {
  let browser: Browser;
  let shop: OfficeShop;
  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    shop = await startOfficeShop(browser, {});
    if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  }, 300_000);
  afterAll(async () => { await shop?.stop(); await browser?.close(); });

  for (const lang of ['en', 'ta'] as const) {
    it(`at 1280 each opens at most ${BOUND} px tall; every tab opens and shows its fields; a rare field waits until asked (${lang})`, async () => {
      const { context, page, errors } = await shop.asPerson(PEOPLE.owner, DESK);
      try {
        const tall: string[] = [];
        expect(SCREENS.length, 'D200_ONLY names one of the five').toBeGreaterThan(0);
        for (const s of SCREENS) {
          await open(page, `${shop.base}${s.path}`, lang);
          const m = await measure(page);
          console.log(`D-200 ${lang} ${s.name}: ${m.height} px on open`);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/desk-1280-${lang}-${s.path.slice(1)}.png` });
          if (m.height > BOUND) tall.push(`${s.name} ${m.height} px`);
          expect(m.scrollX, `${s.name}: no sideways scroll`).toBeLessThanOrEqual(0);
          const strip = await tiles(page);
          expect(strip.length, `${s.name}: split into tabs or steps (the shared tiles)`).toBeGreaterThanOrEqual(3);
          if (lang === 'ta') expect(strip.every((x) => /[஀-௿]/.test(x.words)), `${s.name}: the tiles in Tamil: ${strip.map((x) => x.words).join(' | ')}`).toBe(true);
          // the rarely used field is out of sight on open, and shown when asked for
          for (const press of s.more.slice(0, -1)) await page.locator(press).first().click();
          await s.first?.(page);
          expect(await page.locator(s.rare).first().isVisible(), `${s.name}: ${s.rare} hidden until asked`).toBe(false);
          await page.locator(s.more.at(-1)!).first().click();
          await expect.poll(() => page.locator(s.rare).first().isVisible(), { message: `${s.name}: ${s.rare} shown when asked` }).toBe(true);
          // every tab opens, shows its own part with its fields, and is the current one
          for (const tile of strip) {
            await page.click(`#${tile.id}`);
            expect(await page.getAttribute(`#${tile.id}`, 'aria-current'), `${s.name}: ${tile.id} is current`).toBe('page');
            expect(await shownFieldIn(page, tile.id), `${s.name}: ${tile.id} shows its fields`).toBeGreaterThan(0);
          }
        }
        expect(tall, `screens taller than ${BOUND} px on open at 1280`).toEqual([]);
        expect(errors).toEqual([]);
      } finally { await context.close(); }
    }, 300_000);
  }

  it('a #link to a part on a later tab opens that tab', async () => {
    const { context, page } = await shop.asPerson(PEOPLE.owner, DESK);
    try {
      for (const s of SCREENS) {
        await open(page, `${shop.base}${s.path}#${s.hash}`, 'en');
        await expect.poll(() => page.locator(`#${s.hash}`).isVisible(), { message: `${s.name}: #${s.hash} opened` }).toBe(true);
      }
    } finally { await context.close(); }
  }, 200_000);

  it('a field marked with an error opens the step — and the "More …" — that holds it (P-08: an error is never out of sight)', async () => {
    const { context, page } = await shop.asPerson(PEOPLE.owner, DESK);
    try {
      await open(page, `${shop.base}/old-system`, 'en');
      expect(await page.isVisible('#map-version')).toBe(false); // step 2, under More options
      // the shared form fields mark a refused value this way (sre-chrome.js); the page's own check may too
      await page.evaluate(() => (globalThis as unknown as { document: { getElementById(i: string): { setAttribute(n: string, v: string): void } } }).document.getElementById('map-version').setAttribute('aria-invalid', 'true'));
      await expect.poll(() => page.isVisible('#map-version')).toBe(true);
      expect(await page.getAttribute('#tab-codes', 'aria-current')).toBe('page');
    } finally { await context.close(); }
  }, 120_000);

  for (const lang of ['en', 'ta'] as const) {
    it(`on a 360 px phone: no sideways scroll, each tile at least 44 px, each tab opens (${lang})`, async () => {
      const { context, page } = await shop.asPerson(PEOPLE.owner, PHONE);
      try {
        for (const s of SCREENS) {
          await open(page, `${shop.base}${s.path}`, lang);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-360-${lang}-${s.path.slice(1)}.png` });
          const strip = await tiles(page);
          expect(strip.length, `${s.name}: tabs`).toBeGreaterThanOrEqual(3);
          for (const tile of strip) {
            expect(tile.height, `${s.name}: ${tile.id} at least 44 px`).toBeGreaterThanOrEqual(44);
            await page.click(`#${tile.id}`);
            expect(await shownFieldIn(page, tile.id), `${s.name}: ${tile.id} shows its fields`).toBeGreaterThan(0);
            expect((await measure(page)).scrollX, `${s.name}: ${tile.id} no sideways scroll`).toBeLessThanOrEqual(0);
          }
        }
      } finally { await context.close(); }
    }, 300_000);
  }
});
