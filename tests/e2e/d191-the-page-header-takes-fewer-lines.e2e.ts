import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startOfficeShop, PEOPLE, type OfficeShop } from './lib/office-shop';

/**
 * **D-191 (outside audit, 11 Dec 2026; owner: "At 1280px the path, search box, title and status take about a quarter of
 * the screen height. Put them on fewer lines.")**
 *
 * Every office page's header held the path and the search on one line, then the page's name with its own small lines
 * under it (Today: the trading day, then "Running as …"), then the status chip and the language switch beside it — 136 to
 * 170 px of an 800 px desk screen before the page's own content began. Now the path is a short line on its own and the
 * page's name, the search, the status words, the language switch and the avatar share ONE row under it, so the header
 * ends at 120 px or less at 1280 × 800 — in English and in Tamil.
 *
 * Kept: the page's name is still the page's one h1; Tab still goes through the header left to right, top to bottom; the
 * search is there and takes a word; the status words are on the screen, never hidden (P-08); in Tamil nothing overlaps,
 * nothing is cut off and the page never scrolls sideways; on a 360 px phone the header may stack, but never spills over.
 */
const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const DESK = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };
const TARGET = 120; // px from the top of the page to the top of the page's own content, at 1280 × 800
const PAGES: ReadonlyArray<readonly [string, string]> = [
  ['Today', '/manager/'],
  ['Supplier bills', '/supplier-bills'],
  ['Month-end', '/finance-close'],
  ['Stock health', '/stock-health'],
  ['Stock ledger', '/stock-ledger'],
  ['Settings', '/settings'],
];
const SHOTS = process.env['D191_SHOTS'];

interface Box { readonly name: string; readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
interface Header {
  readonly height: number; readonly h1s: number; readonly h1InHeader: boolean; readonly scrollX: number; readonly headerSpill: number;
  readonly boxes: readonly Box[]; readonly header: Box; readonly clipped: readonly string[];
  readonly tabOrder: readonly Box[]; readonly status: string; readonly statusShown: boolean; readonly findShown: boolean; readonly crumbs: string;
}

/** What the header looks like: its height, the boxes of the things in it, what Tab goes through in it, in that order. */
const readHeader = (page: Page): Promise<Header> => page.evaluate(() => {
  type El = { getBoundingClientRect(): { left: number; top: number; right: number; bottom: number; width: number; height: number }; id: string; className: unknown; tagName: string; textContent: string | null; scrollWidth: number; clientWidth: number; scrollHeight: number; clientHeight: number; matches(q: string): boolean; closest(q: string): El | null; querySelectorAll(q: string): ArrayLike<El> };
  const d = (globalThis as unknown as { document: { querySelector(q: string): El | null; querySelectorAll(q: string): ArrayLike<El>; documentElement: { scrollWidth: number; clientWidth: number } }; getComputedStyle(e: El): { visibility: string; display: string; overflow: string; textOverflow: string } }).document;
  const style = (e: El) => (globalThis as unknown as { getComputedStyle(e: El): { visibility: string; display: string; overflowX: string; overflowY: string; textOverflow: string } }).getComputedStyle(e);
  const header = d.querySelector('header')!;
  const seen = (e: El | null): e is El => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && style(e).visibility !== 'hidden'; };
  const box = (name: string, e: El): Box => { const r = e.getBoundingClientRect(); return { name, left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
  const named: Array<[string, string]> = [['path', '#sre-crumbs'], ['title', 'header h1'], ['pin', '#sre-pin'], ['search', '#sre-find-wrap'], ['status', '#sre-badge'], ['language', '#lang'], ['account', '#sre-account > summary'], ['screens', '#sre-menu-button']];
  const boxes = named.map(([n, q]) => [n, d.querySelector(q)] as const).filter((p): p is readonly [string, El] => seen(p[1])).map(([n, e]) => box(n, e));
  // cut off: a word box wider or taller than it shows, or a box outside the header or the screen
  const clipped: string[] = [];
  const hr = header.getBoundingClientRect();
  const vw = d.documentElement.clientWidth;
  for (const b of boxes) {
    if (b.left < hr.left - 1 || b.right > hr.right + 1 || b.top < hr.top - 1 || b.bottom > hr.bottom + 1) clipped.push(`${b.name} outside the header`);
    if (b.left < -1 || b.right > vw + 1) clipped.push(`${b.name} outside the screen`);
  }
  for (const e of Array.from(header.querySelectorAll('*'))) {
    if (!seen(e) || e.tagName === 'svg' || e.closest('svg') || e.closest('.sre-account-panel') || e.closest('.sr-only')) continue;
    const s = style(e);
    const hides = s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.textOverflow === 'ellipsis';
    if (hides && e.tagName !== 'INPUT' && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)) clipped.push(`${e.tagName.toLowerCase()}#${e.id} cut off (${e.scrollWidth}×${e.scrollHeight} in ${e.clientWidth}×${e.clientHeight})`);
  }
  // the search box's own words ("Find a screen") fit the box, in either language
  const find = d.querySelector('#sre-find') as unknown as (El & { placeholder: string; ownerDocument: { createElement(t: string): El & { textContent: string; style: Record<string, string> }; body: { append(e: unknown): void } } }) | null;
  if (find && seen(find)) {
    const cs = (globalThis as unknown as { getComputedStyle(e: unknown): { font: string; paddingLeft: string; paddingRight: string } }).getComputedStyle(find);
    const probe = find.ownerDocument.createElement('span');
    probe.textContent = find.placeholder; probe.style['font'] = cs.font; probe.style['position'] = 'absolute'; probe.style['whiteSpace'] = 'pre'; probe.style['visibility'] = 'hidden';
    find.ownerDocument.body.append(probe);
    const room = find.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (probe.getBoundingClientRect().width > room + 1) clipped.push(`the search's words cut off (${Math.round(probe.getBoundingClientRect().width)} px in ${Math.round(room)} px)`);
    (probe as unknown as { remove(): void }).remove();
  }
  const focusable = Array.from(header.querySelectorAll('a[href], button, input, summary, select, textarea, [tabindex]'))
    .filter((e) => seen(e) && !e.matches('[disabled], [tabindex="-1"]') && !e.closest('.sre-account-panel'));
  const badge = d.querySelector('#sre-badge');
  const findWrap = d.querySelector('#sre-find-wrap');
  return {
    height: hr.bottom, h1s: d.querySelectorAll('h1').length, h1InHeader: d.querySelector('header h1') !== null,
    scrollX: d.documentElement.scrollWidth - d.documentElement.clientWidth,
    headerSpill: Math.max(header.scrollWidth - header.clientWidth, hr.right - vw),
    boxes, header: box('header', header), clipped,
    tabOrder: focusable.map((e) => box(String(e.id || e.tagName.toLowerCase()), e)),
    status: (badge?.textContent ?? '').trim(), statusShown: badge === null || seen(badge),
    findShown: seen(findWrap), crumbs: (d.querySelector('#sre-crumbs')?.textContent ?? '').trim(),
  };
});

/** Two boxes overlap when they share more than a pixel each way. */
const overlaps = (boxes: readonly Box[]): string[] => {
  const out: string[] = [];
  for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
    const a = boxes[i]!; const b = boxes[j]!;
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(`${a.name} × ${b.name}`);
  }
  return out;
};

/** Tab goes the way the eye reads: row by row from the top, left to right inside a row. */
const outOfReadingOrder = (order: readonly Box[]): string[] => {
  const out: string[] = [];
  for (let i = 1; i < order.length; i += 1) {
    const a = order[i - 1]!; const b = order[i]!;
    const sameRow = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0;
    if (sameRow ? b.left < a.left - 1 : b.top < a.top - 1) out.push(`${a.name} → ${b.name}`);
  }
  return out;
};

async function open(page: Page, base: string, path: string, lang: 'en' | 'ta'): Promise<void> {
  await page.goto(`${base}${path}`, { waitUntil: 'load' });
  await page.waitForFunction('globalThis.sreChrome !== undefined');
  const now = await page.getAttribute('html', 'lang');
  if ((now ?? 'en').startsWith('ta') !== (lang === 'ta')) {
    await page.click('#lang');
    await page.waitForFunction(`document.documentElement.lang.startsWith('${lang}')`);
  }
  await page.waitForTimeout(400); // the chrome's own late paints (the badge's words, the avatar)
  await page.evaluate(() => (globalThis as unknown as { scrollTo(x: number, y: number): void }).scrollTo(0, 0));
}

describe.skipIf(!existsSync(CHROMIUM))('D-191: the page header takes fewer lines', () => {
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
    it(`at 1280 × 800 the header ends by ${TARGET} px, one h1, nothing hidden, overlapping or cut off (${lang})`, async () => {
      const { context, page, errors } = await shop.asPerson(PEOPLE.owner, DESK);
      try {
        const tall: string[] = [];
        for (const [name, path] of PAGES) {
          await open(page, shop.base, path, lang);
          const h = await readHeader(page);
          console.log(`D-191 ${lang} ${name}: header ends at ${Math.round(h.height)} px`);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/desk-1280-${lang}-${path.replace(/\W+/g, '') || 'today'}.png` });
          if (h.height > TARGET) tall.push(`${name} ${Math.round(h.height)} px`);
          expect(h.h1s, `${name}: one h1`).toBe(1);
          expect(h.h1InHeader, `${name}: the h1 is the header's`).toBe(true);
          expect(h.crumbs, `${name}: the path is shown`).not.toBe('');
          expect(h.boxes.map((b) => b.name), `${name}: path, title and search on the screen`).toEqual(expect.arrayContaining(['path', 'title', 'search']));
          expect(h.findShown, `${name}: the search is on the screen`).toBe(true);
          expect(h.statusShown, `${name}: the status words are on the screen`).toBe(true);
          expect(overlaps(h.boxes), `${name}: nothing in the header overlaps`).toEqual([]);
          expect(h.clipped, `${name}: nothing in the header is cut off`).toEqual([]);
          expect(h.scrollX, `${name}: no sideways scroll`).toBeLessThanOrEqual(0);
          expect(outOfReadingOrder(h.tabOrder), `${name}: Tab goes the way the eye reads`).toEqual([]);
        }
        expect(tall, `pages whose header is taller than ${TARGET} px at 1280 × 800`).toEqual([]);
        // Today's status words are there to read (P-08), in the reader's language
        await open(page, shop.base, '/manager/', lang);
        const today = await readHeader(page);
        expect(today.status).not.toBe('');
        expect(today.boxes.map((b) => b.name)).toContain('status');
        expect(errors).toEqual([]);
      } finally { await context.close(); }
    }, 240_000);
  }

  it('the search is reached by Tab from the top of the page and finds a screen', async () => {
    const { context, page } = await shop.asPerson(PEOPLE.owner, DESK);
    try {
      await open(page, shop.base, '/supplier-bills', 'en');
      let reached = false;
      for (let i = 0; i < 40 && !reached; i += 1) {
        await page.keyboard.press('Tab');
        reached = await page.evaluate(() => (globalThis as unknown as { document: { activeElement: { id: string } | null } }).document.activeElement?.id === 'sre-find');
      }
      expect(reached).toBe(true);
      await page.keyboard.type('month');
      await page.waitForTimeout(200);
      expect(await page.textContent('#sre-find-count')).toMatch(/\d|screen/i);
      expect(await page.isVisible('#sre-menu a[href="/finance-close"]')).toBe(true);
    } finally { await context.close(); }
  }, 120_000);

  for (const lang of ['en', 'ta'] as const) {
    it(`on a 360 px phone the header may stack but never spills over (${lang})`, async () => {
      const { context, page } = await shop.asPerson(PEOPLE.owner, PHONE);
      try {
        for (const [name, path] of PAGES) {
          await open(page, shop.base, path, lang);
          const h = await readHeader(page);
          if (SHOTS && (path === '/manager/' || path === '/supplier-bills')) await page.screenshot({ path: `${SHOTS}/phone-360-${lang}-${path.replace(/\W+/g, '') || 'today'}.png` });
          expect(h.h1s, `${name}: one h1`).toBe(1);
          expect(h.boxes.map((b) => b.name), `${name}: the title is on the screen`).toContain('title');
          expect(h.statusShown, `${name}: the status words are on the screen`).toBe(true);
          expect(overlaps(h.boxes), `${name}: nothing in the header overlaps`).toEqual([]);
          expect(h.clipped, `${name}: nothing in the header is cut off`).toEqual([]);
          // the page under the header is not this item's (Today in Tamil scrolls sideways by its own tiles on a phone)
          expect(h.headerSpill, `${name}: the header never spills sideways`).toBeLessThanOrEqual(0);
        }
      } finally { await context.close(); }
    }, 240_000);
  }
});
