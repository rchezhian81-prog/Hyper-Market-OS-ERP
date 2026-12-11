import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser } from 'playwright-core';
import { auditPage } from './lib/a11y-audit';
import { startOfficeShop, PEOPLE, type OfficeShop } from './lib/office-shop';

/**
 * **D-190, part 2 (outside audit, 11 Dec 2026): the audit's two accessibility faults, reproduced exactly as it found them.**
 *
 * The owner sent the audit's two faults, found with `auditPage` (this repository's in-browser audit, its defaults: the
 * 44×44 bar, a tick box measured by the label round it) on commit b60762f — a DESK, 1280×800, English, the in-memory
 * office shop, each page opened with waitUntil 'networkidle':
 *   1. /product-categories (owner and store manager): the regulatory tick boxes (#reg-food … #reg-liquor) and the
 *      "required" tick boxes of the attribute rows (#at-required-0 …) — each label 222×30 px.
 *   2. /partner-webhooks (owner only; the manager has no door): two inputs with no id, 146×28 and 143×28 px.
 * The phone sweep (d190-every-control-on-a-phone…) did not see them: it opened every screen at 360 px with touch, where
 * the D-190 rule already made every tick box 44×44 — the fault is at DESK size, where the rule did not reach.
 * This test is the audit's own case, kept: same shop, same size, same people, same waiting, same audit, no options.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const DESK = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };

describe.skipIf(!existsSync(CHROMIUM))('D-190: the audit\'s two faults at desk size (1280×800, English, after the page has loaded)', () => {
  let browser: Browser;
  let shop: OfficeShop;
  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    shop = await startOfficeShop(browser);
  }, 300_000);
  afterAll(async () => { await shop?.stop(); await browser?.close(); });

  const cases: readonly (readonly [string, string])[] = [
    ['/product-categories', PEOPLE.owner],
    ['/product-categories', PEOPLE.manager],
    ['/partner-webhooks', PEOPLE.owner],
    ['/partner-webhooks', PEOPLE.manager],
  ];
  for (const [path, who] of cases) {
    it(`${path} as ${who}: no accessibility finding`, async () => {
      const s = await shop.asPerson(who, DESK);
      try {
        await s.page.goto(`${shop.base}${path}`, { waitUntil: 'networkidle' });
        const findings = (await auditPage(s.page)).map((f) => `${f.rule} ${f.selector} ${f.detail}`);
        expect(findings).toEqual([]);
        expect(s.errors).toEqual([]);
      } finally { await s.context.close(); }
    }, 120_000);
  }
});
