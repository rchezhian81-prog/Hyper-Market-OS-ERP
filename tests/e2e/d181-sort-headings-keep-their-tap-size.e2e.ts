import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright-core';

/**
 * D-181 — a list's sortable column headings keep their tap size when the list is squeezed.
 *
 * Found by the month-edge sweep (D-178–D-180), on an ordinary day: the Weighing scales register at 1280 px has eight
 * sortable columns; a short heading ("Store", "Set by") was squeezed to 43 px wide — under the 44 px floor (WCAG 2.5.8
 * and the design system's --tap) — with its word and arrow stacked. It depended on the font the machine had, so it
 * failed on one machine and passed on another. Here the list is squeezed on purpose (a narrow box, long cells), with the
 * shared stylesheet itself and the page rule that let it happen (`td, th { overflow-wrap: anywhere }`, which many pages
 * carry so a long code never widens the page — a heading word then broke mid-word, "Sto|re"), so the result never
 * depends on the fonts installed: every heading button is at least 44 px wide and 44 px tall, and no heading word is
 * broken in the middle ("S/t/o/r/e" down the column was the real sight on the page).
 */
const CHROMIUM = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ?? '/opt/pw-browsers/chromium';
const CSS = join(process.cwd(), 'packages/ui/web/sre-foundation.css');

describe.skipIf(!existsSync(CHROMIUM))('D-181: sortable headings keep their tap size in a squeezed list', () => {
  let browser: Browser;
  beforeAll(async () => { browser = await chromium.launch({ headless: true, executablePath: CHROMIUM }); });
  afterAll(async () => { await browser?.close(); });

  it('every sort button is at least 44×44 px, short headings included, in English and Tamil', async () => {
    const css = await readFile(CSS, 'utf8');
    const heads = {
      en: ['Scale', 'Store', 'Tills', 'Last stamped', 'Stamp valid to', 'Certificate', 'Stamp', 'Set by'],
      ta: ['தராசு', 'கடை', 'கவுண்டர்', 'கடைசி முத்திரை', 'முத்திரை செல்லுபடி', 'சான்றிதழ்', 'முத்திரை', 'அமைத்தவர்'],
    };
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    try {
      for (const [lang, names] of Object.entries(heads)) {
        const th = names.map((n) => `<th scope="col" aria-sort="none"><button type="button" class="sre-sort">${n}<span class="sre-sort-dir" hidden></span></button></th>`).join('');
        const cell = '<td>LM/VC/2025/0042-LONG-CERTIFICATE-NUMBER</td>';
        // One wide column that cannot shrink (a status line with its buttons, as a register row has) takes most of the
        // width, so the sortable columns are left with less than their headings need — the squeeze seen on the page.
        const wide = '<td><div style="width:980px">Due soon — book the re-verification</div></td>';
        await page.setContent(`<!doctype html><html lang="${lang}"><head><style>${css}</style><style>td, th { text-align: left; overflow-wrap: anywhere; }</style></head><body>`
          + `<div style="width:1014px"><div class="sre-scroll-x"><table class="sre-register"><thead><tr>${th}<th scope="col">Status</th></tr></thead>`
          + `<tbody><tr>${cell.repeat(names.length)}${wide}</tr></tbody></table></div></div></body></html>`);
        const sizes = await page.$$eval('button.sre-sort', (bs) => bs.map((b) => {
          const r = b.getBoundingClientRect();
          // how many lines the heading's words take: never more lines than words (a word is never broken in the middle)
          type Doc = { createRange(): { selectNodeContents(n: unknown): void; getClientRects(): ArrayLike<{ top: number }> } };
          const range = (globalThis as unknown as { document: Doc }).document.createRange(); range.selectNodeContents(b.firstChild);
          const lines = new Set(Array.from(range.getClientRects()).map((q) => Math.round(q.top))).size;
          return { name: b.textContent ?? '', w: r.width, h: r.height, lines, words: (b.textContent ?? '').trim().split(/\s+/).length };
        }));
        expect(sizes).toHaveLength(names.length);
        const small = sizes.filter((s) => s.w < 44 - 0.5 || s.h < 44 - 0.5).map((s) => `${s.name} ${Math.round(s.w)}×${Math.round(s.h)}`);
        expect(small, `${lang}: headings under 44×44 px`).toEqual([]);
        const broken = sizes.filter((s) => s.lines > s.words).map((s) => `${s.name}: ${s.lines} lines for ${s.words} word(s)`);
        expect(broken, `${lang}: headings broken in the middle of a word`).toEqual([]);
      }
    } finally { await page.close(); }
  });
});
