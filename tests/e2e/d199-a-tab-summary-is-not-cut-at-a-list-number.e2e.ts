import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startOfficeShop, PEOPLE, type OfficeShop } from './lib/office-shop';

/**
 * **D-199 · a tab's summary is no longer cut at a list number (outside audit, 11 Dec 2026).**
 * The page's tiles (the chrome's `.sre-tab`) carry the first sentence of each subpage's lead as a summary line. On
 * Products the Offer tab's lead is "1. See what an offer does to the margin. 2. …" and the tile said only "1." — the
 * first-sentence cut stopped at the list number. Here, on the REAL store computer fed by the REAL head office, as the
 * owner: on /products every tile's summary is a meaningful line (not a number, not one word), in English AND Tamil, and
 * the Offer tile says its whole first step; the same check over every other office screen with tiles that this box serves.
 * Skips where no browser binary is present.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const DESK = { viewport: { width: 1280, height: 860 } };
const PHONE = { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true };
const SHOTS = process.env['D199_SHOTS'];

/** The screens this box serves that carry tiles (`#tabs`), besides Products. */
const TILED = ['/manager/', '/admin/', '/ai/', '/buying/', '/expiry/', '/finance/', '/merchandising/', '/migration/', '/recall-trace/', '/reporting/', '/service/'];

type Tile = { id: string; summary: string };
const tiles = (page: Page): Promise<Tile[]> => page.$$eval('#tabs .sre-tab', (els) => els.map((b) => {
  const d = b.querySelector(':scope > .d') as { textContent: string | null; hidden: boolean } | null;
  return { id: (b as unknown as { id: string }).id, summary: d === null || d.hidden ? '' : (d.textContent ?? '').trim() };
}));
const toggle = (page: Page): Promise<void> => page.evaluate(() => { (globalThis as unknown as { document: { getElementById(id: string): { click(): void } } }).document.getElementById('lang').click(); });
const langIs = (page: Page, l: string): Promise<unknown> => page.waitForFunction(`document.documentElement.lang === '${l}'`);

/** A summary that is only a list marker, or a single word, says nothing about the subpage. */
const LIST_MARKER_ONLY = /^\(?(?:\d{1,3}|[a-z]|[ivxlc]{1,5})[.)]?$/i;
const meaningless = (all: Tile[]): Tile[] => all.filter((x) => x.summary !== '' && (LIST_MARKER_ONLY.test(x.summary) || x.summary.split(/\s+/).length < 2));

describe.skipIf(!existsSync(CHROMIUM))('D-199: a tab\'s summary is no longer cut at a list number', () => {
  let browser: Browser;
  let shop: OfficeShop;
  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    shop = await startOfficeShop(browser);
    if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  }, 300_000);
  afterAll(async () => { await shop?.stop(); await browser?.close(); });

  const open = async (path: string, device: Record<string, unknown> = DESK) => {
    const s = await shop.asPerson(PEOPLE.owner, device as never);
    await s.page.goto(`${shop.base}${path}`, { waitUntil: 'load' });
    await s.page.waitForSelector('#tabs .sre-tab', { state: 'attached' });
    return s;
  };

  it('on Products every tile says a meaningful line; the Offer tile says its first step whole, in English and Tamil', async () => {
    const { context, page, errors } = await open('/products');
    await page.waitForFunction(`(document.getElementById('tab-promo-d')?.textContent ?? '').length > 0`);
    const en = await tiles(page);
    expect(en.length).toBeGreaterThanOrEqual(5);
    expect(meaningless(en)).toEqual([]);
    expect(en.find((x) => x.id === 'tab-promo')?.summary).toBe('1. See what an offer does to the margin.');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/products-desk-en.png`, fullPage: false });
    await toggle(page);
    await langIs(page, 'ta');
    await page.waitForFunction(`/[\u0B80-\u0BFF]/.test(document.querySelector('#tab-promo > .t')?.textContent ?? '')`);
    await page.waitForTimeout(150);
    const ta = await tiles(page);
    expect(meaningless(ta)).toEqual([]);
    expect(ta.find((x) => x.id === 'tab-promo')?.summary).toBe('1. சலுகையால் லாபத்தில் என்ன விளைவு என்று பாருங்கள்.');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/products-desk-ta.png`, fullPage: false });
    expect(errors).toEqual([]);
    await context.close();

    const phone = await open('/products', PHONE);
    await phone.page.waitForFunction(`(document.getElementById('tab-promo-d')?.textContent ?? '').length > 0`);
    expect((await tiles(phone.page)).find((x) => x.id === 'tab-promo')?.summary).toBe('1. See what an offer does to the margin.');
    if (SHOTS) {
      await phone.page.locator('#tab-promo').scrollIntoViewIfNeeded();
      await phone.page.screenshot({ path: `${SHOTS}/products-phone-en.png`, fullPage: false });
    }
    await phone.context.close();
  });

  it('every other office screen with tiles says a meaningful line on each, in English and Tamil', async () => {
    const bad: { path: string; lang: string; tiles: Tile[] }[] = [];
    let seen = 0;
    for (const path of TILED) {
      const { context, page } = await open(path);
      const en = await tiles(page);
      seen += en.filter((x) => x.summary !== '').length;
      if (meaningless(en).length > 0) bad.push({ path, lang: 'en', tiles: meaningless(en) });
      await toggle(page);
      await langIs(page, 'ta');
      await page.waitForTimeout(150);
      const ta = await tiles(page);
      if (meaningless(ta).length > 0) bad.push({ path, lang: 'ta', tiles: meaningless(ta) });
      await context.close();
    }
    expect(bad).toEqual([]);
    expect(seen).toBeGreaterThan(10);
  }, 120_000);
});
