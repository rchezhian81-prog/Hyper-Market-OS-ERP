import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';

/**
 * **D-198 · Stock health says the negative-stock explanation once (outside audit, 11 Dec 2026, item 9).**
 * The owner: "On Stock health, say the negative-stock explanation once, not under every item." Every line below zero
 * carried head office's same long sentence ("The shelf cannot hold less than nothing, … Count the line — do not adjust it
 * to zero …") in its own "What to do" cell. Here, in a real browser, with several lines below zero, in English AND Tamil:
 *   • the sentence is on the page exactly once, in the summary above the list (P-08: still visible, never hidden);
 *   • each row shows only what differs per item — the item @ place and how many — and no "What to do" column when the
 *     action is the same for every line;
 *   • where one line's action really differs, that line alone keeps its own action (the common sentence stays once).
 * Synthetic data only. Skips where no browser binary is present.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const HAVE_BROWSER = existsSync(CHROMIUM);
const WEB_DIR = 'apps/web-erp/web';
const SHOTS = process.env['D198_SHOTS'];
const AT = '2026-12-11T08:30:00.000Z';

/** Head office's own sentence for a line below zero (services/inventory/src/index.ts), and its Tamil (the session's). */
const SAID_EN = 'The shelf cannot hold less than nothing, so something was sold that was never received or received against the wrong code. Count the line — do not adjust it to zero, which hides whichever of those it was.';
const SAID_TA_START = 'அலமாரியில் ஒன்றுமில்லாததற்கும் குறைவாக இருக்க முடியாது';
const OTHER_ACTION = 'Ask the receiving desk for the missing delivery note';

const negativeLine = (productId: string, name: string, onHandMinor: number, ownerAction = SAID_EN) =>
  ({ productId, locationId: 'S1', onHandMinor, detail: 'on-hand is below zero', ownerAction, name, uom: 'ea' });
const LINES = [
  negativeLine('BISC', 'Marie biscuits 200 g', -4),
  negativeLine('SOAP', 'Bath soap 100 g', -2),
  negativeLine('OIL', 'Sunflower oil 1 L', -7),
  negativeLine('DAL', 'Toor dal 1 kg', -1),
];

function cloud(negative: readonly unknown[]) {
  return {
    availability: { rows: [{ productId: 'RICE', locationId: 'S1', onHandMinor: 4200 }], asAt: AT },
    exceptions: { negative, asAt: AT },
    valuation: { rows: [{ productId: 'RICE', value: { minor: 500_00, currency: 'INR' } }], totalValueMinor: 500_00, method: 'weighted_average', asAt: AT },
    ageing: { rows: [], totalValue: { minor: 500_00, currency: 'INR' }, oldestBucketValue: { minor: 0, currency: 'INR' }, unvaluedMinor: 0, method: 'weighted_average', asAt: AT },
    performance: { turns: { kind: 'ratio', bp: 25_000 }, daysOfCover: { kind: 'ratio', bp: 1_460 }, gmroi: { kind: 'ratio', bp: 12_000 }, method: 'weighted_average', asAt: AT },
  };
}

/** The stock-health page as the store computer serves it, and a stand-in head office answering its five reads. */
async function serve(negative: readonly unknown[]): Promise<{ base: string; stop: () => Promise<void> }> {
  const answers = cloud(negative);
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const [path = '/'] = (req.url ?? '/').split('?');
      if (path.startsWith('/v1/inventory/')) {
        const key = path.slice('/v1/inventory/'.length) as keyof typeof answers;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(answers[key] ?? {}));
        return;
      }
      if (path.startsWith('/v1/') || path.startsWith('/directory/')) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{}'); return; }
      const file = path === '/' || path === '/stock-health' ? 'stock-health.html' : path.replace(/^\//, '');
      try {
        const buf = await readFile(join(WEB_DIR, file));
        const type = file.endsWith('.html') ? 'text/html' : file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'application/octet-stream';
        let body: string | Buffer = buf;
        if (file.endsWith('.html')) {
          const inject = `<script>window.stockHealthData = ${JSON.stringify({ userId: 'u-mgr', permissions: ['inventory.availability.read'] })};</script>`;
          body = buf.toString('utf8').replace('<!--SCREEN-DATA-->', inject);
        }
        res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
        res.end(body);
      } catch { res.writeHead(404); res.end('not found'); }
    })();
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const a = server.address();
      resolve({ base: `http://127.0.0.1:${typeof a === 'object' && a !== null ? a.port : 0}`, stop: () => new Promise((done) => { server.close(() => done()); server.closeAllConnections(); }) });
    });
  });
}

type Doc = { document: { body: { innerText: string }; querySelectorAll(s: string): ArrayLike<{ innerText: string }> } };
/** How many times `needle` is on the page as the person reads it (visible text only). */
const timesOnPage = (page: Page, needle: string): Promise<number> =>
  page.evaluate((n) => (globalThis as unknown as Doc).document.body.innerText.split(n).length - 1, needle);
const rowsOf = (page: Page): Promise<string[]> =>
  page.$$eval('#negative-lines tbody tr', (els) => els.map((e) => (e as unknown as { innerText: string }).innerText.replace(/\s+/g, ' ').trim()));
const headersOf = (page: Page): Promise<string> =>
  page.$$eval('#negative-lines thead th', (els) => els.map((e) => (e as unknown as { innerText: string }).innerText.trim()).join(' | '));

describe.skipIf(!HAVE_BROWSER)('D-198: Stock health says the negative-stock explanation once', () => {
  let browser: Browser;
  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  }, 120_000);
  afterAll(async () => { await browser?.close(); });

  async function open(negative: readonly unknown[], viewport = { width: 1280, height: 900 }) {
    const srv = await serve(negative);
    const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${srv.base}/stock-health`, { waitUntil: 'load' });
    await page.waitForFunction((n) => (globalThis as unknown as Doc).document.querySelectorAll('#negative-lines tbody tr').length === n, negative.length, { timeout: 15_000 });
    return { page, errors, close: async () => { await context.close(); await srv.stop(); } };
  }
  const toTamil = async (page: Page): Promise<void> => {
    await page.click('#lang');
    await page.waitForFunction(() => /எதிர்மறை/.test((globalThis as unknown as Doc).document.body.innerText));
    await page.locator('#negative-lines thead th', { hasText: 'எவ்வளவு' }).waitFor({ timeout: 10_000 });
  };

  it('four lines below zero, the same action for each: the sentence once above the list, rows carry only item, place and how many', async () => {
    const { page, errors, close } = await open(LINES);
    try {
      expect(await timesOnPage(page, SAID_EN), 'the explanation is on the page exactly once').toBe(1);
      expect(await page.locator('#negative-explainer').isVisible(), 'the explanation is visible above the list (P-08)').toBe(true);
      expect(await page.textContent('#negative-explainer')).toContain(SAID_EN);
      expect(await page.textContent('#rows')).toContain('4 lines below zero');
      const rows = await rowsOf(page);
      expect(rows).toHaveLength(4);
      for (const r of rows) expect(r, 'a row carries no repeated explanation').not.toMatch(/shelf cannot hold|Count the line/);
      expect(rows.join(' | ')).toContain('Marie biscuits 200 g @');
      expect(rows.join(' | ')).toMatch(/−4/);
      expect(await headersOf(page), 'no "What to do" column when the action is the same for every line').not.toContain('What to do');
      if (SHOTS) await page.screenshot({ path: join(SHOTS, 'stock-health-desk-en.png'), fullPage: true });

      await toTamil(page);
      expect(await timesOnPage(page, SAID_TA_START), 'in Tamil too: the explanation exactly once').toBe(1);
      expect(await timesOnPage(page, SAID_EN)).toBe(0);
      expect(await page.textContent('#negative-explainer')).toContain(SAID_TA_START);
      for (const r of await rowsOf(page)) expect(r).not.toContain(SAID_TA_START);
      expect(await headersOf(page)).not.toContain('என்ன செய்ய வேண்டும்');
      if (SHOTS) await page.screenshot({ path: join(SHOTS, 'stock-health-desk-ta.png'), fullPage: true });
      expect(errors).toEqual([]);
    } finally { await close(); }
  }, 120_000);

  it('on a phone (360 px) the explanation is said once too', async () => {
    const { page, errors, close } = await open(LINES, { width: 360, height: 740 });
    try {
      expect(await timesOnPage(page, SAID_EN)).toBe(1);
      expect(await page.locator('#negative-explainer').isVisible()).toBe(true);
      if (SHOTS) await page.screenshot({ path: join(SHOTS, 'stock-health-phone-en.png'), fullPage: true });
      expect(errors).toEqual([]);
    } finally { await close(); }
  }, 120_000);

  it('one line whose action differs keeps only its own action; the common sentence stays once above', async () => {
    const lines = [...LINES, negativeLine('TEA', 'Tea dust 250 g', -3, OTHER_ACTION)];
    const { page, errors, close } = await open(lines);
    try {
      expect(await timesOnPage(page, SAID_EN)).toBe(1);
      expect(await timesOnPage(page, OTHER_ACTION), 'the line that differs says its own action').toBe(1);
      const rows = await rowsOf(page);
      expect(rows.filter((r) => r.includes(OTHER_ACTION))).toHaveLength(1);
      expect(rows.find((r) => r.includes(OTHER_ACTION))).toContain('Tea dust 250 g');
      for (const r of rows) expect(r).not.toMatch(/shelf cannot hold/);
      await toTamil(page);
      expect(await timesOnPage(page, SAID_TA_START)).toBe(1);
      expect(await timesOnPage(page, OTHER_ACTION), 'a sentence the session does not know is shown as head office sent it').toBe(1);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }, 120_000);
});
