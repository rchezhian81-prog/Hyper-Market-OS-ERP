import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright-core';
import { PEOPLE as BOX_PEOPLE, startOfficeBox } from '../support/office-box';
import { startOfficeShop, S1, type OfficeShop } from './lib/office-shop';
import { ROLE_CATALOGUE } from '../../services/api/src/roles';

/**
 * The owner's access decisions of 2 Dec 2026, in writing ("1 A, 2 A, 3 A, 4 A"), in real Chromium:
 *   • OB-942 — on the store computer with the office PIN on, a cashier types their own staff ID and PIN at the front door,
 *     lands on My tasks, opens My payslip and Help and procedures — and the Users & roles screen still refuses them;
 *   • OB-941 — on the office test shop (the real head office and the real store computer), a Receiver/QC opens Help and
 *     procedures, sees the sheet written for their role, and presses "I have read this" — recorded at head office as theirs;
 *   • OB-943 — a Purchase user opens Buying → Reorder and sees the stock: head office's proposal on the stored settings,
 *     with what is on hand — no "Your role cannot read stock." any more.
 * And the owner's two further decisions of 3 Dec 2026, in writing ("picker A, approver A"):
 *   • OB-945 — a picker types their own staff ID and PIN at the store computer's front door and lands on My payslip (the
 *     first of their own screens); Help opens; My tasks (not their role's) and Users & roles refuse them;
 *   • OB-946 — a Purchase approver opens Buying → Reorder and sees the stock, as the Purchase user does.
 * Screens in English and Tamil are kept for the owner. Synthetic data only.
 */

const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const SHOTS = process.env['ACCESS_SHOTS_DIR'];
const SHEET = { title: 'Receiving: check the seal first', titleTa: 'பெறுதல்: முதலில் முத்திரையைச் சரிபாருங்கள்', version: 1, forRoles: ['receiver_qc'], category: 'procedure', bodyEn: '1. Check the seal. 2. Count the cases. 3. Note any damage.', bodyTa: '1. முத்திரையைச் சரிபாருங்கள். 2. பெட்டிகளை எண்ணுங்கள். 3. சேதத்தைக் குறியுங்கள்.' };

const says = async (page: Page, selector: string, expected: RegExp): Promise<void> => {
  try {
    await page.waitForFunction(([sel, source]) => new RegExp(source!).test((globalThis as unknown as { document: { querySelector(x: string): { textContent: string | null } | null } }).document.querySelector(sel!)?.textContent ?? ''), [selector, expected.source], { timeout: 15_000 });
  } catch (e) {
    throw new Error(`${selector} never said ${String(expected)} — it says "${await page.locator(selector).first().textContent()}"`, { cause: e });
  }
};
const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS === undefined) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
};
const tamil = async (page: Page): Promise<void> => {
  await page.click('#lang');
  await page.waitForFunction('document.documentElement.lang === "ta"');
};

describe.skipIf(!existsSync(CHROMIUM))('the owner\'s access decisions (OB-941, OB-942, OB-943) in a real browser', () => {
  let browser: Browser;
  const stops: (() => Promise<void>)[] = [];
  beforeAll(async () => {
    execFileSync('node', ['scripts/build-app.mjs', 'web-erp'], { stdio: 'ignore' });
    execFileSync('node', ['scripts/build-app.mjs', 'pos'], { stdio: 'ignore' });
    browser = await chromium.launch({ headless: true, executablePath: CHROMIUM });
  }, 240_000);
  afterAll(async () => { await browser?.close(); });
  afterEach(async () => { for (const stop of stops.splice(0).reverse()) await stop(); });

  it('OB-942: a cashier signs in at the store computer\'s front door and opens My payslip and Help — Users & roles still refuses them', async () => {
    const box = await startOfficeBox({ rolePermissions: { cashier: ROLE_CATALOGUE.find((r) => r.id === 'cashier')!.permissions } });
    stops.push(() => box.stop());
    const context = await browser.newContext({ viewport: { width: 1366, height: 860 }, serviceWorkers: 'block' });
    stops.push(() => context.close());
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${box.base}/office/`, { waitUntil: 'load' });
    await page.fill('#office-staff', BOX_PEOPLE.cashier.userId);
    await page.fill('#office-pin', BOX_PEOPLE.cashier.pin);
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('#office-submit')]);
    expect(new URL(page.url()).pathname).toMatch(/^\/my-tasks\/?$/);
    await says(page, '#title-text', /^My tasks$/);
    await shot(page, 'ob942-cashier-my-tasks-en');

    const payslip = await page.goto(`${box.base}/my-payslip/`, { waitUntil: 'load' });
    expect(payslip?.status()).toBe(200);
    await says(page, '#title', /^My payslip$/);
    await shot(page, 'ob942-cashier-my-payslip-en');
    await tamil(page);
    await shot(page, 'ob942-cashier-my-payslip-ta');

    const help = await page.goto(`${box.base}/help/`, { waitUntil: 'load' });
    expect(help?.status()).toBe(200);
    await says(page, '#title-text', /Help and procedures|உதவி/);
    await shot(page, 'ob942-cashier-help');

    const users = await page.goto(`${box.base}/users/`, { waitUntil: 'load' });
    expect(users?.status()).toBe(403);
    expect(await page.locator('#office-heading [lang="en"]').innerText()).toBe('Cashier Person may not open this screen');
    const offered = await page.locator('#office-allowed a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(offered.every((href) => /^\/(pos|my-tasks|my-payslip|ess|help)\b/.test(href ?? '')), JSON.stringify(offered)).toBe(true);
    await shot(page, 'ob942-cashier-users-refused-en');
    await page.click('label[for="sl-lang-ta"]');
    await shot(page, 'ob942-cashier-users-refused-ta');
    expect(errors).toEqual([]);
  }, 180_000);

  it('OB-945: a picker signs in at the store computer\'s front door and lands on My payslip — Help opens; My tasks and Users & roles refuse them', async () => {
    const box = await startOfficeBox({ rolePermissions: { picker: ROLE_CATALOGUE.find((r) => r.id === 'picker')!.permissions } });
    stops.push(() => box.stop());
    const context = await browser.newContext({ viewport: { width: 1366, height: 860 }, serviceWorkers: 'block' });
    stops.push(() => context.close());
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${box.base}/office/`, { waitUntil: 'load' });
    await page.fill('#office-staff', BOX_PEOPLE.picker.userId);
    await page.fill('#office-pin', BOX_PEOPLE.picker.pin);
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('#office-submit')]);
    expect(new URL(page.url()).pathname).toMatch(/^\/my-payslip\/?$/);
    await says(page, '#title', /^My payslip$/);
    await shot(page, 'ob945-picker-my-payslip-en');
    await tamil(page);
    await shot(page, 'ob945-picker-my-payslip-ta');

    const help = await page.goto(`${box.base}/help/`, { waitUntil: 'load' });
    expect(help?.status()).toBe(200);
    await says(page, '#title-text', /Help and procedures|உதவி/);
    await shot(page, 'ob945-picker-help');

    for (const path of ['/my-tasks/', '/users/']) {
      const refused = await page.goto(`${box.base}${path}`, { waitUntil: 'load' });
      expect(refused?.status(), path).toBe(403);
      expect(await page.locator('#office-heading [lang="en"]').innerText(), path).toBe('Picker Person may not open this screen');
      const offered = await page.locator('#office-allowed a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
      expect(offered.every((href) => /^\/(pos|my-payslip|ess|help)\b/.test(href ?? '')), JSON.stringify(offered)).toBe(true);
    }
    await shot(page, 'ob945-picker-users-refused-en');
    await page.click('label[for="sl-lang-ta"]');
    await shot(page, 'ob945-picker-users-refused-ta');
    expect(errors).toEqual([]);
  }, 180_000);

  describe('on the office test shop', () => {
    let shop: OfficeShop;
    beforeAll(async () => {
      shop = await startOfficeShop(browser, {
        seed: async (ok, h, T) => {
          await h.provisionRole(T, 'u-recv', 'receiver_qc', [S1]);
          await h.provisionRole(T, 'u-buy', 'purchase_user', [S1]);
          await h.provisionRole(T, 'u-appr', 'purchase_approver', [S1]);
          await ok('/v1/hr/workforce/help/sops/SOP-RECV', 'u-owner', SHEET);
          // The receiver on the shop's staff list with their role — the store computer's help page shows the sheets for it.
          await ok('/v1/hr/workforce/employees/u-recv', 'u-owner', { name: 'Ravi', branchId: S1, roles: ['receiver_qc'], active: true, hourlyRateMinor: 12_500 });
          // Stock on hand for the milk, and the buyer's own reorder settings for it.
          await ok('/v1/inventory/movements', 'u-owner', { movementId: 'm-milk-in', productId: 'p-milk', locationId: S1, kind: 'received', quantityMinor: 3, uom: 'ea', occurredAt: new Date(Date.now() - 3_600_000).toISOString(), enteredBy: 'u-owner', unitCostMinor: 2_500 });
          const set = await h.request({ method: 'POST', path: `/v1/replenishment/parameters/${S1}/p-milk`, userId: 'u-buy', tenantId: T, branchId: S1, idempotencyKey: 'ob943-milk', body: { maxLevel: 40, reorderPoint: 10, reason: 'weekly sales' } });
          if (set.status >= 300) throw new Error(`reorder setting: ${set.status} ${JSON.stringify(set.body)}`);
        },
      });
      // The store computer pulls its work feeds — the help library among them — as it does on its own timer.
      await shop.edge.refreshWorkFeeds!();
    }, 240_000);
    afterAll(async () => { await shop?.stop(); });

    it('OB-941: a Receiver/QC opens Help and procedures and acknowledges the sheet for their role', async () => {
      const { context, page, errors } = await shop.asPerson('u-recv', { viewport: { width: 1366, height: 860 } });
      try {
        await page.goto(`${shop.base}/help/`, { waitUntil: 'load' });
        const ack = page.locator('#sops article[data-sop="SOP-RECV"] button[data-act="ack"]');
        await ack.waitFor({ timeout: 15_000 }).catch(async (e: unknown) => { throw new Error(`no sheet: ${await page.locator('main').innerText()}`, { cause: e }); });
        await shot(page, 'ob941-receiver-help-en');
        await ack.click();
        await says(page, '#ack-status', /Saved/);
        await says(page, '#sops article[data-sop="SOP-RECV"]', /You have read this version/);
        await tamil(page);
        await shot(page, 'ob941-receiver-help-ta');
        // The store computer carries it to head office (its own sync), where it is booked as the receiver's own.
        let booked = false;
        for (let i = 0; i < 10 && !booked; i += 1) {
          await shop.edge.syncOnce!();
          const help = (await shop.h.request({ method: 'GET', path: '/v1/hr/workforce/help', userId: 'u-recv', tenantId: shop.tenantId, branchId: S1 })).body as { sops: { sopId: string; upToDate: boolean }[] };
          booked = help.sops.find((s) => s.sopId === 'SOP-RECV')?.upToDate === true;
          if (!booked) await page.waitForTimeout(300);
        }
        expect(booked).toBe(true);
        expect(errors).toEqual([]);
      } finally { await context.close(); }
    }, 120_000);

    it('OB-943: a Purchase user opens Buying → Reorder and sees the stock — no "cannot read stock"', async () => {
      const { context, page, errors } = await shop.asPerson('u-buy', { viewport: { width: 1366, height: 900 } });
      try {
        await page.goto(`${shop.base}/buying/`, { waitUntil: 'load' });
        await page.click('#tab-reorder');
        await page.fill('#reorder-store', S1);
        await page.click('#reorder-read');
        const row = page.locator('#reorder-proposal tr[data-product="p-milk"]');
        await row.waitFor({ timeout: 15_000 });
        expect(await page.locator('#reorder-status').textContent()).not.toMatch(/cannot read stock/);
        // The stock on hand is shown (the shop's seed sold more milk than it received, so it reads below zero).
        expect(await row.innerText()).toMatch(/^\s*p-milk\s+-?\d+\s+10\s+\d+ · /);
        await shot(page, 'ob943-buyer-reorder-en');
        await tamil(page);
        await says(page, '#reorder-title', /^மறு ஆணை$/);
        await shot(page, 'ob943-buyer-reorder-ta');
        expect(errors).toEqual([]);
      } finally { await context.close(); }
    }, 120_000);

    it('OB-946: a Purchase approver opens Buying → Reorder and sees the stock, as the Purchase user does', async () => {
      const { context, page, errors } = await shop.asPerson('u-appr', { viewport: { width: 1366, height: 900 } });
      try {
        await page.goto(`${shop.base}/buying/`, { waitUntil: 'load' });
        await page.click('#tab-reorder');
        await page.fill('#reorder-store', S1);
        await page.click('#reorder-read');
        const row = page.locator('#reorder-proposal tr[data-product="p-milk"]');
        await row.waitFor({ timeout: 15_000 });
        expect(await page.locator('#reorder-status').textContent()).not.toMatch(/cannot read stock/);
        // The stock on hand is shown (the shop's seed sold more milk than it received, so it reads below zero).
        expect(await row.innerText()).toMatch(/^\s*p-milk\s+-?\d+\s+10\s+\d+ · /);
        await shot(page, 'ob946-approver-reorder-en');
        await tamil(page);
        await says(page, '#reorder-title', /^மறு ஆணை$/);
        await shot(page, 'ob946-approver-reorder-ta');
        expect(errors).toEqual([]);
      } finally { await context.close(); }
    }, 120_000);
  });
});
