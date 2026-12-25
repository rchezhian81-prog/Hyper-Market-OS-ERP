import type { Page } from 'playwright-core';
import { LOOK } from './design-rules';

/**
 * **D-210 (outside re-audit of 4949c24, update 1.0.2502, 25 Dec 2026, LOW): the one look's leftovers.** D-208's twelve
 * rules (design-rules.ts) hold; the re-audit found what they did not look at. Nine more rules, measured in the real
 * browser on one screen; `leftoverBreaches()` turns a measurement into the rules it breaks, each with what was measured.
 *
 *   E1 every label in the work has the one label look (14 px, 600, ink) — a label over a row of choices or over a tick
 *      box too; only a tick box's own words beside it keep the body look
 *   E2 every field has 12 px corners — a disabled one and a colour box too
 *   E3 every card has the one card's corners and padding (16 px, 12 px): a box at least 320 px wide standing on the page
 *      (an edge all round, or its own fill with corners) — a notice's box and a list row drawn as a box too; a box inside a
 *      card, a list's item, a control or a pill is not a card
 *   E4 controls in one row are level — the list's own tool row (search, filters, Columns) too, and the same line of two
 *      forms set side by side
 *   E5 Today: the four top cards share one height, the tallest card fits its content and none is over 140 px; Purchase
 *      to shelf's tiles fill their row and share one height
 *   E6 a quiet button has an outline
 *   E7 a page's sections are drawn one way — all cards, when one is
 *   E8 a page's explanations are one size
 *   E9 a date box shows day/month/year whatever the computer's language: no browser date box is left in the work
 */
export const LEFT = { label: LOOK.label, fieldRadius: LOOK.fieldRadius, cardRadius: LOOK.cardRadius, cardPad: LOOK.cardPad, todayMax: 140 } as const;

export interface LeftoverMeasure {
  readonly path: string;
  readonly labels: readonly string[];
  readonly fields: readonly string[];
  readonly cards: readonly string[];
  readonly rows: readonly string[];
  readonly today: readonly string[];
  readonly quiet: readonly string[];
  readonly sections: readonly string[];
  readonly explain: readonly string[];
  readonly dates: readonly string[];
}

const MEASURE = String.raw`((LEFT) => {
  const R = (el) => el.getBoundingClientRect();
  const vis = (el) => { const r = R(el); if (r.width < 2 || r.height < 2) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0' && el.closest('[hidden], .sheet, .sre-sheet, dialog:not([open]), details:not([open]) > :not(summary), [aria-hidden="true"]') === null; };
  const page = document.querySelector('.sre-page') || document.body;
  const main = page.querySelector('main') || page;
  const out = (el) => el.closest('.sre-menu, header, .sre-tabs, svg, .sre-sheet, .sheet, dialog, .sre-toast, .sre-banner') !== null;
  const words = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const say = (el) => words(el.getAttribute('aria-label') || el.textContent || el.value || el.name || el.id || el.className).slice(0, 28);
  const px = (v) => Math.round(parseFloat(v) || 0);
  const add = (list, s) => { if (!list.includes(s)) list.push(s); };
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '');
  const shown = [...main.querySelectorAll('*')].filter((el) => !out(el) && vis(el));
  const clear = (c) => c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
  const TICK = 'input[type="checkbox"], input[type="radio"]';

  // E1 — every label has the one look; a tick box's own words beside it are body text
  const labels = [];
  for (const l of shown.filter((el) => el.tagName === 'LABEL')) {
    if (l.closest('table, tr, li.row, .sre-find-wrap') || l.querySelector(TICK)) continue;
    const target = l.htmlFor ? document.getElementById(l.htmlFor) : null;
    if (target && target.matches(TICK) && vis(target)) { const a = R(l), b = R(target); if (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0) continue; } // words beside their box
    const t = [...l.childNodes].find((n) => (n.nodeType === 3 && n.textContent.trim() !== '') || (n.nodeType === 1 && !n.matches('input, select, textarea, .sre-pick-row, .sre-date, .sre-date-row, div, small, .hint, [class*="hint"], [class*="req"], button') && words(n.textContent) !== ''));
    if (!t) continue;
    const te = t.nodeType === 1 ? t : l;
    const s = getComputedStyle(te);
    const key = px(s.fontSize) + 'px ' + s.fontWeight + ' ' + s.color;
    if (key !== LEFT.label) add(labels, key + ' (' + words(te.textContent).slice(0, 24) + ')');
  }

  // E2 — every field's corners, a disabled one and a colour box too
  const fields = [];
  for (const f of shown.filter((el) => (el.tagName === 'INPUT' && !['checkbox', 'radio', 'hidden', 'file', 'range', 'submit', 'button', 'reset', 'image'].includes(el.type)) || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA')) {
    if (f.closest('.sre-datatable-tools') === null && f.closest('table, .sre-datatable')) continue;
    const r = px(getComputedStyle(f).borderTopLeftRadius);
    if (r !== LEFT.fieldRadius) add(fields, 'corners ' + r + 'px (' + say(f) + (f.disabled ? ', disabled' : '') + (f.type === 'color' ? ', colour' : '') + ')');
  }

  // E3 — every card: a box (an edge all round, or its own fill with corners) holding the page's content, a list's row
  // drawn as a box too — not a control, a notice, a pill, a table or its cells, a chart's drawing
  const pageBg = getComputedStyle(main).backgroundColor;
  const NOT_CARD = 'input, select, textarea, button, a, label, summary, .sre-btn, .sre-chip, .chip, .badge, .sre-badge, table, thead, tbody, tr, td, th, .sre-datatable, .sre-datatable *, ul, ol, li, .sre-pick-row, .sre-pick, .sre-date, .sre-date-row, fieldset, code, pre, img, canvas, hr, progress, meter, .bar, .track, .sre-progress, .sre-tabs, .sre-segmented, [role="tablist"], [role="group"], .kpi';
  const boxed = (el) => { const s = getComputedStyle(el); const edgeAll = ['Top', 'Right', 'Bottom', 'Left'].every((k) => px(s['border' + k + 'Width']) > 0 && s['border' + k + 'Style'] !== 'none' && !clear(s['border' + k + 'Color'])); const fill = !clear(s.backgroundColor) && s.backgroundColor !== pageBg; return edgeAll || (fill && px(s.borderTopLeftRadius) > 0); };
  // a box inside another box (a fact or a row inside a card) is part of that card, not a card of its own
  const inBox = (el) => { for (let n = el.parentElement; n && n !== main; n = n.parentElement) if (boxed(n) && R(n).width >= 160) return true; return false; };
  const cards = [];
  for (const c of shown) {
    if (c.matches(NOT_CARD) || c.closest('table, .sre-datatable, .sre-pick-row, li, svg, pre, .kpis') !== null) continue;
    const s = getComputedStyle(c); const r = R(c);
    if (r.width < 320 || r.height < 40 || /^inline/.test(s.display) || px(s.borderTopLeftRadius) >= Math.min(r.height, r.width) / 2 - 1) continue;
    if (!boxed(c) || inBox(c)) continue;
    const name = (typeof c.className === 'string' && c.className.trim() ? '.' + c.className.trim().split(/\s+/)[0] : c.tagName.toLowerCase() + (c.id ? '#' + c.id : '')) + ' ' + say(c.querySelector('h2, h3, h4, b, strong') || c).slice(0, 20);
    if (px(s.borderTopLeftRadius) !== LEFT.cardRadius) add(cards, 'corners ' + px(s.borderTopLeftRadius) + 'px ' + name);
    const pads = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(px);
    if (pads.some((p) => p !== LEFT.cardPad)) add(cards, 'padding ' + pads.join('/') + ' ' + name);
  }

  // E4 — controls in one row are level: one top line and one centre line; a list's tool row too
  const rows = [];
  const isBtn = (el) => el.matches('button, .sre-btn, input[type="submit"], input[type="button"], summary.sre-btn') && !el.matches('.sre-tab, [role="tab"], [role="switch"], .sre-chip, label');
  const isField = (el) => (el.tagName === 'INPUT' && !['checkbox', 'radio', 'hidden', 'range', 'submit', 'button', 'reset', 'image'].includes(el.type)) || (el.tagName === 'SELECT' && !el.multiple && !(el.size > 1));
  const ctl = shown.filter((el) => (isField(el) || (isBtn(el) && R(el).height <= 60))).filter((el) => el.closest('.sre-datatable-tools') !== null || el.closest('table, .sre-datatable, .sre-tabs, li.row, tr') === null);
  const near = (a, b) => { for (let n = a.parentElement, i = 0; n && i < 5; n = n.parentElement, i++) if (n.contains(b)) return true; return false; };
  const box = (el) => el.closest('[data-sre-card], .card, .sre-card, section, form, fieldset, details, .sre-datatable-tools');
  for (let i = 0; i < ctl.length; i++) for (let j = i + 1; j < ctl.length; j++) {
    const a = R(ctl[i]), b = R(ctl[j]);
    const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (overlap < Math.min(a.height, b.height) / 2) continue;
    const gapX = Math.max(a.left, b.left) - Math.min(a.right, b.right);
    if (gapX < -1 || gapX > 64) continue;
    const bi = box(ctl[i]), bj = box(ctl[j]);
    // two forms side by side (siblings, tops level): a control meant for the same line in each — within 12 px of the
    // same place in its form — stands level with the other
    const twins = bi && bj && bi !== bj && bi.parentElement === bj.parentElement && Math.abs(R(bi).top - R(bj).top) <= 2 && Math.abs((a.top - R(bi).top) - (b.top - R(bj).top)) <= 12;
    if (!twins && (!near(ctl[i], ctl[j]) || bi !== bj)) continue;
    const dt = Math.abs(a.top - b.top), dc = Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2);
    if (dt > 2 || dc > 2) add(rows, say(ctl[i]) + ' / ' + say(ctl[j]) + ' top ' + Math.round(dt) + 'px, centre ' + Math.round(dc) + 'px');
  }

  // E5 — Today's top cards and its Purchase to shelf tiles
  const today = [];
  if (location.pathname.startsWith('/manager')) {
    const k = [...main.querySelectorAll('#kpis > *')].filter(vis).slice(0, 4);
    if (k.length === 4) {
      const hs = k.map((x) => Math.round(R(x).height));
      // what a card's content needs: from its top edge to the bottom of its last shown child, then its padding and edge
      const need = k.map((x) => { const s = getComputedStyle(x); const kids = [...x.children].filter(vis); const bottom = kids.length ? Math.max(...kids.map((c) => R(c).bottom)) : R(x).top; return Math.round(bottom - R(x).top + parseFloat(s.paddingBottom) + parseFloat(s.borderBottomWidth)); });
      if (Math.max(...hs) - Math.min(...hs) > 1) today.push('top cards not one height: ' + hs.join('/'));
      if (Math.max(...hs) - Math.max(...need) > 2) today.push('top cards taller than their tallest content: ' + Math.max(...hs) + 'px for ' + Math.max(...need) + 'px');
      if (Math.max(...hs) > LEFT.todayMax) today.push('top cards ' + Math.max(...hs) + 'px tall (at most ' + LEFT.todayMax + ')');
    } else today.push(k.length + ' top cards');
    const flow = main.querySelector('#flow');
    const tiles = flow ? [...flow.children].filter(vis) : [];
    if (tiles.length > 0) {
      const fr = R(flow); const top = Math.round(R(tiles[0]).top); const row = tiles.filter((x) => Math.abs(R(x).top - top) <= 1);
      const used = Math.max(...row.map((x) => R(x).right)) - fr.left;
      if (row.length === tiles.length && fr.width - used > 2) today.push('Purchase to shelf tiles leave ' + Math.round(fr.width - used) + 'px of their row empty');
      const th = tiles.map((x) => Math.round(R(x).height));
      if (Math.max(...th) - Math.min(...th) > 1) today.push('Purchase to shelf tiles not one height: ' + th.join('/'));
    }
  }

  // E6 — a quiet button (no fill of its own) has an outline
  const quiet = [];
  for (const b of shown.filter((el) => isBtn(el) && !el.matches('summary') && words(el.textContent || el.value) !== '' && el.closest('table, .sre-datatable tbody, nav') === null)) {
    const s = getComputedStyle(b);
    if (!clear(s.backgroundColor) && s.backgroundColor !== pageBg) continue;
    const edge = ['Top', 'Right', 'Bottom', 'Left'].every((k) => px(s['border' + k + 'Width']) > 0 && s['border' + k + 'Style'] !== 'none' && !clear(s['border' + k + 'Color']));
    if (!edge) add(quiet, 'no outline (' + say(b) + ')');
  }

  // E7 — a page's sections (a block of the work that carries its own heading) are drawn one way: all cards when one is
  const sections = [];
  const isCard = (el) => { const s = getComputedStyle(el); return ['Top', 'Right', 'Bottom', 'Left'].every((k) => px(s['border' + k + 'Width']) > 0 && s['border' + k + 'Style'] !== 'none' && !clear(s['border' + k + 'Color'])) || (!clear(s.backgroundColor) && s.backgroundColor !== pageBg && px(s.borderTopLeftRadius) > 0); };
  const container = (() => { let m = main; for (let i = 0; i < 2; i++) { const k = [...m.children].filter(vis); const blocks = k.filter((e) => e.querySelector(':scope > h2, :scope > h3, :scope > header > h2, :scope > .card-head > h2, :scope > .card-head > h3, :scope > div > h2')); if (blocks.length >= 2) return m; if (k.length === 1) m = k[0]; else break; } return m; })();
  const head = (e) => e.matches('[data-sre-head], .page-head, .sre-page-head') || e.querySelector('[data-sre-head], .page-head') !== null;
  const blocks = [...container.children].filter((e) => vis(e) && !head(e) && e.matches('section, div, form') && e.querySelector(':scope > h2, :scope > h3, :scope > header > h2, :scope > .card-head > h2, :scope > .card-head > h3, :scope > div > h2') !== null && R(e).height >= 56);
  const drawn = blocks.filter(isCard), bare = blocks.filter((e) => !isCard(e));
  if (drawn.length > 0 && bare.length > 0) for (const e of bare) add(sections, 'not a card: ' + say(e.querySelector('h2, h3')));

  // E8 — a page's explanations are one size: its paragraphs of words (not a field's hint, a notice or a list)
  const explain = [];
  const sizes = new Map();
  for (const p of shown.filter((el) => el.tagName === 'P' && ownText(el))) {
    if (p.closest('label, table, .sre-datatable, li, [role="alert"], [role="status"], .sre-notice, .kpi, .sre-summary-card, [class*="hint"], small, .sre-field, .sre-pick, figure, .sre-empty') || p.matches('[class*="hint"], [class*="tone-"], [class*="note"], .sre-field-msg, .state, .stale, .sample, .freshness, .msg, .status')) continue;
    if (words(p.textContent).length < 60) continue;
    const z = px(getComputedStyle(p).fontSize);
    if (!sizes.has(z)) sizes.set(z, say(p));
  }
  if (sizes.size > 1) add(explain, [...sizes].map(([z, t]) => z + 'px (' + t + ')').join(' · '));

  // E9 — no browser date box (it writes the date the way the computer's language does); the shop's box is dd/mm/yyyy
  const dates = [];
  for (const d of shown.filter((el) => el.matches('input[type="date"]'))) add(dates, 'browser date box (' + say(d) + ')');
  for (const d of shown.filter((el) => el.matches('input[data-sre-shop-date], .sre-date input[type="text"]'))) if (!/^(dd\/mm\/yyyy|நா\/மா\/ஆஆஆஆ|\S+\/\S+\/\S+)$/i.test(words(d.placeholder))) add(dates, 'no day/month/year hint in the box (' + say(d) + ')');

  return { path: location.pathname, labels, fields, cards, rows, today, quiet, sections, explain, dates };
})`;

/** Measures one screen. `plant`: a script run in the same breath (the test that the rules bite). */
export async function measureLeftovers(page: Page, plant = ''): Promise<LeftoverMeasure> {
  await page.evaluate('window.scrollTo(0, 0)');
  return (await page.evaluate(`(() => { ${plant}; return ${MEASURE}(${JSON.stringify(LEFT)}); })()`)) as LeftoverMeasure;
}

export type LeftoverRule = 'E1' | 'E2' | 'E3' | 'E4' | 'E5' | 'E6' | 'E7' | 'E8' | 'E9';

export function leftoverBreaches(m: LeftoverMeasure): { rule: LeftoverRule; detail: string }[] {
  const b: { rule: LeftoverRule; detail: string }[] = [];
  const list = (rule: LeftoverRule, xs: readonly string[]): void => { if (xs.length > 0) b.push({ rule, detail: `${xs.length}: ${xs.slice(0, 4).join('; ')}` }); };
  list('E1', m.labels); list('E2', m.fields); list('E3', m.cards); list('E4', m.rows); list('E5', m.today);
  list('E6', m.quiet); list('E7', m.sections); list('E8', m.explain); list('E9', m.dates);
  return b;
}
