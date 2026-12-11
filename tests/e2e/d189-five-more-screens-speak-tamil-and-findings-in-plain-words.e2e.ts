import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startOfficeShop, PEOPLE, type OfficeShop } from './lib/office-shop';

/**
 * **D-189 (outside usability audit, 11 Dec 2026 · OB-967): five more office screens speak Tamil, and the bill findings
 * are named in plain words.**
 *
 * The audit opened every office screen in Tamil and counted the visible lines that stayed English: /adoption 79,
 * /findings 54, /data-io 50, /payroll-legal 29, /posting-map 20. On /findings the headline of a group was head office's raw
 * code (`cashier_not_verified_at_store`, `product_not_in_catalogue`).
 *
 * This test opens each of the five screens on the REAL store computer fed by the REAL head office, as the role that opens
 * it, with Tamil as the stored language choice (as a person who chose Tamil on another page finds it), and reads every
 * visible line of the page — the chrome too. A line is English when it has a Latin word that is not on the small allow-list
 * below. The assertion is zero English lines per screen; on /findings no raw code is shown at all, in either language.
 *
 * Screenshots (desk 1280 English and Tamil, phone 360 Tamil) go to SRE_SCREENSHOT_DIR when it is set; the English lines per
 * screen go to D189_REPORT_DIR when it is set. Synthetic data only. Without a browser binary it SKIPS.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const DESK = { viewport: { width: 1280, height: 900 } };
const PHONE = { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true };
const SHOTS = process.env['SRE_SCREENSHOT_DIR'];
const REPORT = process.env['D189_REPORT_DIR'];

const SCREENS: readonly { path: string; who: string }[] = [
  { path: '/adoption', who: PEOPLE.manager },
  { path: '/findings', who: PEOPLE.manager },
  { path: '/data-io', who: PEOPLE.owner },
  { path: '/payroll-legal', who: PEOPLE.owner },
  { path: '/posting-map', who: PEOPLE.accountant },
];

/**
 * The ONLY Latin words a Tamil screen may show — kept explicit and small (compared ignoring case):
 *   • the brand: SRE and the product's name "Retail OS … ERP" (the menu's own brand line), and the store's name as the
 *     owner typed it (SRE Hyper Market / SRE Retail);
 *   • codes a person types or must match against a paper or another program: GST, CGST, SGST, IGST, GSTIN, HSN, PAN, UPI, PIN, MRP, TDS, PF,
 *     EPF, ESI, UAN (statutory numbers), CSV, Excel and Tally (the programs whose files and names the pages match — Tally's
 *     own "Journal" voucher type among them), AI (the shop's word for the assistant), and bill / sale / staff / product
 *     codes (any word with a digit or a hyphen in it: R-12, S-oct, u-mgr, p-milk, MILK-500, lane-1, owner-guide-12);
 *   • product names from data: the one product the shop is seeded with;
 *   • the language switch's "English" (it names the other language in that language).
 * Anything else — a whole English sentence, or one English word in a Tamil line — is a fragment.
 */
const ALLOWED_WORDS = new Set(['SRE', 'HYPER', 'MARKET', 'RETAIL', 'OS', 'ERP', 'GST', 'CGST', 'SGST', 'IGST', 'GSTIN', 'HSN', 'PAN', 'UPI', 'PIN', 'MRP', 'TDS', 'PF', 'EPF', 'ESI', 'UAN', 'CSV', 'EXCEL', 'TALLY', 'JOURNAL', 'AI', 'ENGLISH']);
const PRODUCT_NAMES = ['Toned milk 500 ml'];
const RAW_CODE = /\b[a-z]+(?:_[a-z0-9]+){2,}\b/; // a head-office code such as cashier_not_verified_at_store

/** Is this visible line English (one Latin word not allowed)? */
export function englishLine(line: string): boolean {
  let rest = line.replace(/https?:\/\/\S+/g, ' ');
  for (const name of PRODUCT_NAMES) rest = rest.split(name).join(' ');
  const words = rest.match(/[A-Za-z][A-Za-z0-9.@_'-]*/g) ?? [];
  return words.some((w) => {
    const core = w.replace(/[.'-]+$/, '');
    if (core.length < 2) return false;
    if (/[0-9-]/.test(core) || core.includes('@')) return false; // a code: a bill, sale, staff or product code, an email
    return !ALLOWED_WORDS.has(core.toUpperCase());
  });
}

async function visibleLines(page: Page): Promise<string[]> {
  const text = await page.evaluate<string>('document.body.innerText');
  return text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l !== '');
}

async function settle(page: Page): Promise<void> {
  await page.waitForFunction('globalThis.sreChrome !== undefined');
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(800);
}

describe.skipIf(!existsSync(CHROMIUM))('D-189: five more screens speak Tamil, and bill findings are in plain words', () => {
  let browser: Browser;
  let shop: OfficeShop;
  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    shop = await startOfficeShop(browser);
    if (SHOTS !== undefined) mkdirSync(SHOTS, { recursive: true });
  }, 300_000);
  afterAll(async () => { await shop?.stop(); await browser?.close(); });

  const open = async (path: string, who: string, lang: 'en' | 'ta', device = DESK) => {
    const s = await shop.asPerson(who, device);
    await s.context.addInitScript(`try { localStorage.setItem('sre.lang', '${lang}'); } catch {}`);
    await s.page.goto(`${shop.base}${path}`, { waitUntil: 'load' });
    await settle(s.page);
    return s;
  };

  it('each of the five screens, opened in Tamil, shows no English line', async () => {
    const found: Record<string, string[]> = {};
    for (const screen of SCREENS) {
      const s = await open(screen.path, screen.who, 'ta');
      expect(await s.page.getAttribute('html', 'lang'), screen.path).toBe('ta');
      const english = [...new Set((await visibleLines(s.page)).filter(englishLine))];
      if (english.length > 0) found[screen.path] = english;
      if (SHOTS !== undefined) await s.page.screenshot({ path: join(SHOTS, `ta-desk${screen.path.replace(/\W/g, '_')}.png`), fullPage: true });
      expect(s.errors, `${screen.path}: script errors`).toEqual([]);
      await s.context.close();
    }
    if (REPORT !== undefined) { mkdirSync(REPORT, { recursive: true }); writeFileSync(join(REPORT, 'english-lines.json'), JSON.stringify(found, null, 2)); }
    const counts = SCREENS.map((s) => `${s.path}: ${found[s.path]?.length ?? 0}`).join(', ');
    const sample = Object.entries(found).map(([p, l]) => `${p}: ${l.slice(0, 8).map((x) => JSON.stringify(x)).join(' | ')}`).join('\n');
    expect(Object.keys(found), `English lines on the Tamil screens (${counts}):\n${sample}`).toEqual([]);
  }, 600_000);

  it('/findings names every finding in plain words, never by its raw code, in English and in Tamil', async () => {
    for (const lang of ['en', 'ta'] as const) {
      const s = await open('/findings', PEOPLE.manager, lang);
      await s.page.waitForSelector('#s-groups section.group');
      const headings = await s.page.$$eval('#s-groups section.group h4, #s-kinds .sre-summary-card', (ns) => ns.map((n) => (n.textContent ?? '').trim()));
      expect(headings.length, lang).toBeGreaterThan(0);
      for (const h of headings) expect(h, `${lang}: a raw code in a heading`).not.toMatch(RAW_CODE);
      const raw = (await visibleLines(s.page)).filter((l) => RAW_CODE.test(l));
      expect(raw, `${lang}: raw codes shown`).toEqual([]);
      // the plain words name the two kinds the audit saw
      const text = (await visibleLines(s.page)).join('\n');
      if (lang === 'en') expect(text).toContain('Not confirmed as signed in at a till');
      else expect(text).toContain('கல்லாவில் உள்நுழைந்தவர் என உறுதிசெய்யப்படவில்லை');
      if (SHOTS !== undefined) await s.page.screenshot({ path: join(SHOTS, `${lang}-desk_findings-plain-words.png`), fullPage: true });
      await s.context.close();
    }
  }, 300_000);

  it('screenshots: English on the desk, Tamil on a 360px phone', async () => {
    if (SHOTS === undefined) return;
    for (const screen of SCREENS) {
      const en = await open(screen.path, screen.who, 'en');
      await en.page.screenshot({ path: join(SHOTS, `en-desk${screen.path.replace(/\W/g, '_')}.png`), fullPage: true });
      await en.context.close();
      const ta = await open(screen.path, screen.who, 'ta', PHONE);
      await ta.page.screenshot({ path: join(SHOTS, `ta-phone${screen.path.replace(/\W/g, '_')}.png`), fullPage: true });
      await ta.context.close();
    }
  }, 600_000);
});
