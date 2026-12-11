import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser } from 'playwright-core';
import { auditPage } from './lib/a11y-audit';
import { startOfficeShop, PEOPLE, S1, type OfficeShop } from './lib/office-shop';
import { ERP_NAVIGATION } from '../../apps/web-erp/src/navigation';

/**
 * **D-190 (outside audit, 11 Dec 2026): every control on every office screen is at least 44×44 px on a phone.**
 *
 * The audit opened every office screen in a real browser at 360px as the owner and found 47 screens with a control under
 * 44px (worst: Adoption 51, Keys 32, Space set-up 22, Product checks 19, Product categories 18, Payroll legal 18, Store
 * computers 17). This is that sweep, kept: the REAL store computer fed by the REAL head office, every menu screen it
 * serves (the device shells excepted — they are held by the-handhelds-meet-the-spec), opened on a 360px touch phone as the
 * owner — and, for the three screens no owner may open, as the one role that may (the internal committee; the platform
 * partner). On each, the in-browser accessibility audit (tests/e2e/lib/a11y-audit.ts) at the audit's own bar, 44×44
 * (WCAG 2.5.8 asks 24; design system §3 asks 44; this codebase's --tap is 48), and every other rule it holds (contrast,
 * names, labels, one h1, no sideways scroll) — the audit's two accessibility faults included.
 *
 * The one exemption, WCAG 2.5.8's own: a link INSIDE A SENTENCE (displayed inline, words of its own paragraph around it)
 * is sized by the line of text it sits in. Nothing else is exempt — not a link styled as a button, not a link alone on
 * its line, not a tick box. As the audit measured it, a tick box or radio is held to 44×44 by ITS OWN box: a 13px box
 * squeezed beside long words in a tall label is what a thumb has to find.
 *
 * Per-screen counts go to `D190_OUT` (a folder) when set: the before (main) and after are kept as evidence.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const DESK = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };
const PHONE = { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
const OFFICE = ERP_NAVIGATION.filter((i) => (i.served ?? 'box') === 'box' && i.group !== 'Devices');
const COMMITTEE = 'u-ic';
const PARTNER = 'u-partner';
/** Screens the owner has no door to: opened as the one role that may. */
const OTHER_ROLE: Readonly<Record<string, string>> = { 'posh-committee': COMMITTEE, partners: PARTNER, 'developer-docs': PARTNER };

describe.skipIf(!existsSync(CHROMIUM))('D-190: every office screen on a 360px phone — every control at least 44×44', () => {
  let browser: Browser;
  let shop: OfficeShop;
  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
    shop = await startOfficeShop(browser, {
      seed: async (_ok, h, tenantId) => {
        await h.provisionRole(tenantId, COMMITTEE, 'internal_committee', [S1]);
        await h.provisionRole(tenantId, PARTNER, 'platform_admin', 'all');
      },
    });
  }, 300_000);
  afterAll(async () => { await shop?.stop(); await browser?.close(); });

  it(`all ${OFFICE.length} office screens: no control under 44×44, and the rest of the audit clean`, async () => {
    expect(OFFICE.length).toBe(172);
    const small: Record<string, string[]> = {};
    const other: string[] = [];
    for (const item of OFFICE) {
      const who = OTHER_ROLE[item.id] ?? PEOPLE.owner;
      const s = await shop.asPerson(who, PHONE);
      try {
        await s.page.goto(`${shop.base}${item.path}`, { waitUntil: 'load' });
        await s.page.waitForFunction('globalThis.sreChrome !== undefined').catch(() => {});
        await s.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
        await s.page.waitForTimeout(300);
        const audit = await auditPage(s.page, { minTarget: 44, exemptInlineLinks: true, tickBoxesBySelf: true });
        const tiny = audit.filter((f) => f.rule === '2.5.8').map((f) => `${f.selector} ${f.detail}`);
        if (tiny.length > 0) small[item.id] = tiny;
        for (const f of audit.filter((x) => x.rule !== '2.5.8')) other.push(`${item.id}: ${f.rule} ${f.selector} ${f.detail.slice(0, 120)}`);
        for (const e of s.errors) other.push(`${item.id}: script error ${e.slice(0, 120)}`);
      } finally { await s.context.close(); }
    }
    const counts = Object.entries(small).map(([id, list]) => [id, list.length] as const).sort((a, b) => b[1] - a[1]);
    const out = process.env['D190_OUT'];
    if (out !== undefined) {
      await mkdir(out, { recursive: true });
      const lines = [
        `${counts.length} of ${OFFICE.length} screens have a control under 44px; ${counts.filter(([, n]) => n > 5).length} have more than five.`,
        ...counts.map(([id, n]) => `${String(n).padStart(4)}  /${id}`),
        '', 'Other accessibility findings:', ...other,
        '', 'Every small control:', ...Object.entries(small).flatMap(([id, list]) => list.map((l) => `${id}: ${l}`)),
      ];
      await writeFile(`${out}/counts.txt`, `${lines.join('\n')}\n`, 'utf8');
    }
    expect(other).toEqual([]);
    expect(counts).toEqual([]);
  }, 1_200_000);

  // D-190 part 2 (the audit's two faults, 11 Dec 2026): the audit measured at a DESK too — 1280×800, English, waitUntil
  // 'networkidle', auditPage with its defaults (a tick box measured by the label round it). The phone pass above did not
  // see a 30px label round a 24px tick box at desk size: on a phone the D-190 rule had already made the box 44px. So every
  // screen again at desk size, as the owner and as the store manager, with the audit's own defaults.
  it(`all ${OFFICE.length} office screens at a 1280px desk, as the owner and the store manager: the audit's defaults, no finding`, async () => {
    const found: string[] = [];
    const perScreen: Record<string, number> = {};
    for (const who of [PEOPLE.owner, PEOPLE.manager]) {
      const s = await shop.asPerson(who, DESK);
      try {
        for (const item of OFFICE) {
          const as = OTHER_ROLE[item.id] !== undefined && who === PEOPLE.owner ? OTHER_ROLE[item.id]! : who;
          const page = as === who ? s.page : (await shop.asPerson(as, DESK)).page;
          try {
            const before = s.errors.length;
            await page.goto(`${shop.base}${item.path}`, { waitUntil: 'networkidle', timeout: 30_000 }).catch(() => page.waitForLoadState('load'));
            const audit = await auditPage(page);
            for (const f of audit) { found.push(`${who} ${item.id}: ${f.rule} ${f.selector} ${f.detail.slice(0, 120)}`); perScreen[`${who} /${item.id}`] = (perScreen[`${who} /${item.id}`] ?? 0) + 1; }
            for (const e of s.errors.slice(before)) found.push(`${who} ${item.id}: script error ${e.slice(0, 120)}`);
          } finally { if (page !== s.page) await page.context().close(); }
        }
      } finally { await s.context.close(); }
    }
    const out = process.env['D190_OUT'];
    if (out !== undefined) {
      await mkdir(out, { recursive: true });
      const counts = Object.entries(perScreen).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${String(n).padStart(4)}  ${k}`);
      await writeFile(`${out}/desk-counts.txt`, `${Object.keys(perScreen).length} screen openings (of ${OFFICE.length * 2}) have a finding at desk 1280px.\n${counts.join('\n')}\n\nEvery finding:\n${found.join('\n')}\n`, 'utf8');
    }
    expect(found).toEqual([]);
  }, 1_800_000);

  it('bites: a 30px button, a lone small link and a 16px tick box in a tall label are reported; a link inside a sentence is not', async () => {
    const s = await shop.asPerson(PEOPLE.owner, PHONE);
    try {
      await s.page.goto(`${shop.base}/customers/`, { waitUntil: 'load' });
      await s.page.waitForFunction('globalThis.sreChrome !== undefined');
      await s.page.evaluate(`(() => {
        const m = document.querySelector('main');
        const b = document.createElement('button'); b.className = 'd190-probe'; b.textContent = 'Tiny'; b.style.cssText = 'min-height:0;min-width:0;height:30px;width:60px;padding:0'; m.append(b);
        const lone = document.createElement('a'); lone.href = '#x'; lone.className = 'd190-lone'; lone.textContent = 'Alone'; lone.style.cssText = 'display:inline-block;min-height:0;min-width:0;font-size:14px;line-height:1'; m.append(lone);
        const l = document.createElement('label'); l.style.cssText = 'display:flex;min-height:48px;align-items:center'; l.innerHTML = '<input type="checkbox" class="d190-tick" style="width:16px;height:16px;min-width:0;min-height:0"> A long tick-box label'; m.append(l);
        const p = document.createElement('p'); p.innerHTML = 'Read the <a href="#y" class="d190-inline">guide</a> before you start the day.'; m.append(p);
      })()`);
      const tiny = (await auditPage(s.page, { minTarget: 44, exemptInlineLinks: true, tickBoxesBySelf: true })).filter((f) => f.rule === '2.5.8').map((f) => f.selector);
      expect(tiny.some((t) => t.includes('d190-probe'))).toBe(true);
      expect(tiny.some((t) => t.includes('d190-lone'))).toBe(true);
      expect(tiny.some((t) => t.includes('d190-tick'))).toBe(true);
      expect(tiny.some((t) => t.includes('d190-inline'))).toBe(false);
    } finally { await s.context.close(); }
  }, 60_000);
});
