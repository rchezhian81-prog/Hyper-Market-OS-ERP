import { it, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser } from 'playwright-core';
import { startOfficeShop, PEOPLE, type OfficeShop } from './lib/office-shop';
let browser: Browser; let shop: OfficeShop;
beforeAll(async () => { browser = await chromium.launch({ headless: true, executablePath: '/opt/pw-browsers/chromium' }); shop = await startOfficeShop(browser, {}); }, 300_000);
afterAll(async () => { await shop?.stop(); await browser?.close(); });
it('dbg', async () => {
  const { context, page } = await shop.asPerson(PEOPLE.owner, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await page.goto(`${shop.base}${process.env['P']}`, { waitUntil: 'load' }); await page.waitForTimeout(2000);
  console.log(await page.evaluate(`(() => { const vw = document.documentElement.clientWidth; const out=['vw='+vw+' sw='+document.documentElement.scrollWidth]; for (const e of document.querySelectorAll('body *')) { const r = e.getBoundingClientRect(); if (r.right > vw + 1 && r.width>0) out.push(e.tagName+'#'+e.id+'.'+String(e.className).slice(0,40)+' r='+Math.round(r.right)+' w='+Math.round(r.width)); } return out.slice(0,25).join('\\n'); })()`));
  await context.close();
}, 200_000);
