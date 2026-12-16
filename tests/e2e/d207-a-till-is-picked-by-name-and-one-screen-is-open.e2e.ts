import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser } from 'playwright-core';
import { startOfficeShop, PEOPLE, S1, type OfficeShop } from './lib/office-shop';

/**
 * **D-207 (outside re-audit of 2ecbde7, 14 Dec 2026)** — the points a person sees on one screen at a time; the measured
 * rules on every screen are in d205-every-menu-screen-keeps-the-owners-layout-rules.e2e.ts.
 *
 * - Rule 12: "build the list of tills by name so Till id can be picked on /cash-office and Tills & devices" — the tills
 *   head office keeps in its device register are offered by the name they were registered with; the till's id lands in
 *   the box, and typing it stays the fallback (P-01).
 * - The side menu marks only the screen that is open: /products marks Products, /pricing marks Pricing — never the three.
 * - Today: the cards are each as tall as their own content, and "no earlier day to compare with" is said once.
 */
const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const DESK = { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 };

describe.skipIf(!existsSync(CHROMIUM))('D-207: a till is picked by its name; one screen is open in the menu; Today says it once', () => {
  let browser: Browser;
  let shop: OfficeShop;
  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    shop = await startOfficeShop(browser, {
      seed: async (ok) => {
        await ok('/v1/platform/devices/LANE-01/register', PEOPLE.owner, { branchId: S1, kind: 'pos_lane', label: 'Front till 1' });
        await ok('/v1/platform/devices/LANE-02/register', PEOPLE.owner, { branchId: S1, kind: 'pos_lane', label: 'Express till' });
        await ok('/v1/platform/devices/HH-01/register', PEOPLE.owner, { branchId: S1, kind: 'handheld', label: 'Shelf handheld' });
      },
    });
  }, 300_000);
  afterAll(async () => { await shop?.stop(); await browser?.close(); });

  it.each(['/cash-office', '/fleet'])('%s: a till box offers "Choose…", which lists the tills by name (never a handheld) and puts the till id in the box', async (path) => {
    const s = await shop.asPerson(PEOPLE.owner, DESK);
    try {
      await s.page.goto(`${shop.base}${path}`, { waitUntil: 'load' });
      const box = path === '/cash-office' ? '#w5-leg-till' : '#reg-id';
      const choose = s.page.locator(`.sre-pick-row:has(> ${box}) .sre-pick-button`);
      await choose.waitFor({ timeout: 15_000 });
      await choose.click();
      const sheet = s.page.locator('.sre-picker');
      await sheet.waitFor();
      await expect.poll(async () => sheet.locator('.sre-picker-list').textContent(), { timeout: 10_000 }).toContain('Front till 1');
      const listed = (await sheet.locator('.sre-picker-list').textContent()) ?? '';
      expect(listed).toContain('Express till');
      expect(listed).not.toContain('Shelf handheld');
      await sheet.locator('.sre-picker-list').getByText('Front till 1').first().click();
      await expect.poll(async () => s.page.inputValue(box)).toBe('LANE-01');
      expect(await s.page.locator(`.sre-pick-row:has(> ${box}) .sre-pick-name`).textContent()).toBe('Front till 1');
      expect(s.errors).toEqual([]);
    } finally { await s.context.close(); }
  }, 60_000);

  it.each([['/products', 'Products'], ['/pricing', 'Pricing'], ['/promotions', 'Promotions']])('%s: the menu marks only %s as open', async (path, name) => {
    const s = await shop.asPerson(PEOPLE.owner, DESK);
    try {
      await s.page.goto(`${shop.base}${path}`, { waitUntil: 'load' });
      await s.page.locator('.sre-menu a[aria-current="page"]').first().waitFor();
      const open = await s.page.locator('.sre-menu a[aria-current="page"]').allTextContents();
      expect(open.map((t) => t.trim())).toEqual([name]);
    } finally { await s.context.close(); }
  }, 60_000);

  // D-208 rule 11 (owner, 16 Dec 2026) replaced "each card as tall as its content" for Today's four top cards: they now
  // share ONE compact height, in one row.
  it('Today: the four top cards share one compact height in one row, and "no earlier day to compare with" is said once, under the cards', async () => {
    const s = await shop.asPerson(PEOPLE.owner, { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    try {
      await s.page.goto(`${shop.base}/manager/`, { waitUntil: 'load' });
      await s.page.locator('#kpis .kpi').first().waitFor();
      await s.page.waitForLoadState('networkidle').catch(() => {});
      const found = await s.page.evaluate(`(() => {
        const cards = [...document.querySelectorAll('#kpis .kpi')];
        const heights = cards.slice(0, 4).map((c) => Math.round(c.getBoundingClientRect().height));
        const tops = cards.slice(0, 4).map((c) => Math.round(c.getBoundingClientRect().top));
        const text = document.querySelector('main').innerText;
        return { heights, tops, inCards: cards.filter((c) => /No (previous|earlier) day/.test(c.textContent)).length, said: (text.match(/No earlier day to compare with yet/g) || []).length };
      })()`) as { heights: number[]; tops: number[]; inCards: number; said: number };
      expect(Math.max(...found.tops) - Math.min(...found.tops), 'one row').toBeLessThanOrEqual(1);
      expect(Math.max(...found.heights) - Math.min(...found.heights), 'one height').toBeLessThanOrEqual(1);
      expect(Math.max(...found.heights), 'compact').toBeLessThanOrEqual(176);
      expect(found.inCards).toBe(0);
      expect(found.said).toBe(1);
    } finally { await s.context.close(); }
  }, 60_000);
});
