import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startOfficeShop, PEOPLE, type OfficeShop } from './lib/office-shop';

/**
 * **D-159 (owner, 1 Dec 2026): "office pages menu, while scrolling down it's automatically coming to the top of the panel."**
 *
 * Today — the owner's and the manager's home — refreshes itself (every 10 s on the store computer, every 60 s otherwise)
 * and each refresh redraws the chrome, the menu included (`window.sreChrome.repaint()`). The redraw kept the list's place
 * (D-068) but then brought the CURRENT page's link back into view — on Today that is the first link, so the list jumped
 * to the top under the person's hand every few seconds. Bringing the page's link into view is for the page's FIRST
 * drawing only; a redraw keeps the list exactly where the person scrolled it.
 *
 * Here: the owner opens Today, opens "More", scrolls the list to the bottom; Today's refresh redraws the chrome (and a
 * language switch twice, which redraws it the same way); the list is where it was. Opening a page still shows that
 * page's link (D-068 unchanged).
 */
const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const DESK = { viewport: { width: 1366, height: 768 } }; // the store PC's screen

const listTop = (page: Page): Promise<number> => page.evaluate(() => (globalThis as unknown as { document: { querySelector(q: string): { scrollTop: number } | null } }).document.querySelector('#sre-menu .groups')?.scrollTop ?? -1);

describe.skipIf(!existsSync(CHROMIUM))('D-159: the office menu stays where it was scrolled', () => {
  let browser: Browser;
  let shop: OfficeShop;
  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    shop = await startOfficeShop(browser, {});
  }, 300_000);
  afterAll(async () => { await shop?.stop(); await browser?.close(); });

  it('Today refreshing itself does not pull the scrolled menu back to the top', async () => {
    const { context, page } = await shop.asPerson(PEOPLE.owner, DESK);
    try {
      await page.goto(`${shop.base}/manager/`, { waitUntil: 'load' });
      await page.waitForFunction('globalThis.sreChrome !== undefined');
      expect(await page.getAttribute('#sre-menu a[aria-current="page"]', 'href')).toMatch(/\/manager\/?$/);
      await page.click('#sre-menu .sre-more-toggle');
      for (const b of await page.$$('#sre-menu .sre-more-body .group-toggle')) {
        if (await b.isVisible() && (await b.getAttribute('aria-expanded')) !== 'true') await b.click();
      }
      await page.evaluate(() => { const g = (globalThis as unknown as { document: { querySelector(q: string): { scrollTop: number; scrollHeight: number } } }).document.querySelector('#sre-menu .groups'); g.scrollTop = g.scrollHeight; });
      const scrolled = await listTop(page);
      expect(scrolled).toBeGreaterThan(500);

      // Today's own refresh (app.js renderHome → window.sreChrome.repaint()), three times as on the store computer.
      for (let i = 0; i < 3; i += 1) {
        await page.evaluate(() => (globalThis as unknown as { sreChrome: { repaint(): void } }).sreChrome.repaint());
        await page.waitForTimeout(150);
        expect(await listTop(page)).toBe(scrolled);
      }
      // A redraw by a same-language write of the page's lang (the chrome watches it) keeps the place too.
      await page.evaluate(() => { const d = (globalThis as unknown as { document: { documentElement: { getAttribute(n: string): string | null; setAttribute(n: string, v: string): void } } }).document.documentElement; d.setAttribute('lang', d.getAttribute('lang') ?? 'en'); });
      await page.waitForTimeout(150);
      expect(await listTop(page)).toBe(scrolled);
    } finally { await context.close(); }
  }, 120_000);

  it('opening a page still shows that page in the menu (D-068 unchanged)', async () => {
    const { context, page } = await shop.asPerson(PEOPLE.owner, DESK);
    try {
      await page.goto(`${shop.base}/manager/`, { waitUntil: 'load' });
      await page.waitForFunction('globalThis.sreChrome !== undefined');
      await page.click('#sre-menu .sre-more-toggle');
      for (const b of await page.$$('#sre-menu .sre-more-body .group-toggle')) {
        if (await b.isVisible() && (await b.getAttribute('aria-expanded')) !== 'true') await b.click();
      }
      // a page far down the list, opened by its address: its link is in view on arrival
      const far = await page.$$eval('#sre-menu .sre-more-body a', (as) => as.map((a) => (a as unknown as { getAttribute(n: string): string | null }).getAttribute('href') ?? '').filter((h) => h.startsWith('/') && !/picker|warehouse-app|driver|till|pos|handheld/.test(h)));
      const target = far[far.length - 3]!;
      await page.evaluate(() => { (globalThis as unknown as { document: { querySelector(q: string): { scrollTop: number } } }).document.querySelector('#sre-menu .groups').scrollTop = 0; });
      await page.waitForTimeout(300);
      await page.goto(`${shop.base}${target}`, { waitUntil: 'load' });
      await page.waitForFunction('globalThis.sreChrome !== undefined');
      const seen = await page.evaluate(() => {
        const d = (globalThis as unknown as { document: { querySelector(q: string): { getBoundingClientRect(): { top: number; bottom: number } } | null } }).document;
        const a = d.querySelector('#sre-menu a[aria-current="page"]'); const g = d.querySelector('#sre-menu .groups');
        if (!a || !g) return false;
        const r = a.getBoundingClientRect(); const s = g.getBoundingClientRect();
        return r.top >= s.top - 1 && r.bottom <= s.bottom + 1;
      });
      expect(seen).toBe(true);
    } finally { await context.close(); }
  }, 120_000);
});
