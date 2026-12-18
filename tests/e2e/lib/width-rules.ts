/**
 * D-209 (owner's own finding, 18 Dec 2026, on store PC update 1.0.2497: "still there is lot of empty space"): a wide
 * screen's width is used. Measured in a real browser on one open page.
 *
 *  W1 the working area fills the width beside the menu — nothing empty to its right but the page's own edge
 *     (D-205's rule 3 now says the same, tests/e2e/lib/layout-rules.ts)
 *  W2 a form does not stack three or more fields one under another, each at most 560 px wide, when the space it sits in
 *     has room for a second column beside them (560 px and a 24 px gap): the fields flow into two columns instead
 *
 *  W3 a field the frame puts in a column is at least 400 px wide (never squeezed into a narrow strip)
 *
 * Kept from D-205 and D-208: no single-line field wider than 560 px, explanations at most 720 px wide.
 */
import type { Page } from 'playwright-core';
import { WORK_GAP } from './layout-rules';

export interface WidthMeasure {
  readonly path: string;
  readonly vw: number;
  readonly workWidth: number;
  readonly workGap: number;
  /** Each run of fields stacked one under another with room for a second column: its labels and the room beside it. */
  readonly stacked: readonly { readonly fields: readonly string[]; readonly room: number }[];
  /** W3: fields in a column narrower than 400 px, with their width. */
  readonly squeezed: readonly string[];
}

/** The room a second column needs: one field and the gap before it. */
export const COLUMN_ROOM = 560 + 24;

export const MEASURE_WIDTH = String.raw`(() => {
  const R = (el) => el.getBoundingClientRect();
  const vis = (el) => { const r = R(el); if (r.width < 1 || r.height < 1) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && el.closest('[hidden], .sheet, .sre-sheet, dialog:not([open]), details:not([open]) > :not(summary)') === null; };
  const page = document.querySelector('.sre-page') || document.body;
  const main = page.querySelector('main') || page;
  const ms = getComputedStyle(main);
  const workWidth = Math.round(R(main).width - parseFloat(ms.paddingLeft) - parseFloat(ms.paddingRight));
  const workGap = Math.round(document.documentElement.clientWidth - (R(main).right - parseFloat(ms.paddingRight)));
  const words = (t) => (t || '').replace(/\s+/g, ' ').trim();
  const labelOf = (f) => words((f.labels && f.labels[0] && f.labels[0].textContent) || f.getAttribute('aria-label') || f.placeholder || f.id || f.name).slice(0, 40);
  const controls = [...main.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=range]):not([type=color]):not([type=submit]):not([type=button]), select, textarea')]
    .filter(vis)
    .filter((c) => !c.closest('table, [role=grid], [role=row], li, dialog, #sheet, #doc, [data-sre-print], .sre-datatable, .sre-menu, header'));
  const runs = []; let cur = [];
  for (const c of controls) {
    const r = R(c); const last = cur[cur.length - 1];
    if (last && Math.abs(last.r.left - r.left) <= 2 && r.top >= last.r.bottom && r.top - last.r.bottom < 160) cur.push({ c, r });
    else { if (cur.length >= 3) runs.push(cur); cur = [{ c, r }]; }
  }
  if (cur.length >= 3) runs.push(cur);
  const stacked = [];
  for (const run of runs) {
    let box = run[0].c.parentElement;
    while (box && box !== main && !run.every(({ c }) => box.contains(c))) box = box.parentElement;
    box = box || main;
    const bs = getComputedStyle(box);
    const right = R(box).right - parseFloat(bs.paddingRight) - parseFloat(bs.borderRightWidth);
    const room = Math.round(right - Math.max(...run.map(({ r }) => r.right)));
    if (room >= ${COLUMN_ROOM}) stacked.push({ fields: run.map(({ c }) => labelOf(c)), room });
  }
  const squeezed = [...main.querySelectorAll('[data-sre-form-field]')].filter(vis).filter((k) => R(k).width < 400).map((k) => { const f = k.querySelector('input, select, textarea'); return (f ? labelOf(f) : words(k.textContent).slice(0, 40)) + ' ' + Math.round(R(k).width) + 'px'; });
  return { path: location.pathname + location.hash, vw: innerWidth, workWidth, workGap, stacked, squeezed };
})()`;

export async function measureWidth(page: Page): Promise<WidthMeasure> {
  return (await page.evaluate(MEASURE_WIDTH)) as WidthMeasure;
}

export function widthBreaches(m: WidthMeasure): { rule: 'W1' | 'W2' | 'W3'; detail: string }[] {
  const b: { rule: 'W1' | 'W2' | 'W3'; detail: string }[] = [];
  if (m.workGap > WORK_GAP) b.push({ rule: 'W1', detail: `working area ${m.workWidth}px wide, ${m.workGap}px empty at its right` });
  for (const s of m.stacked) b.push({ rule: 'W2', detail: `${s.fields.length} fields in one column with ${s.room}px free beside them: ${s.fields.slice(0, 3).join(' / ')}` });
  if (m.squeezed.length > 0) b.push({ rule: 'W3', detail: `${m.squeezed.length} fields in a column narrower than 400px: ${m.squeezed.slice(0, 3).join('; ')}` });
  return b;
}
