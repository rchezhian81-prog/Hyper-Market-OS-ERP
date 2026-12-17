import type { Page } from 'playwright-core';

/**
 * **D-208 (outside audit of d0f4a21, 16 Dec 2026, MEDIUM): one look on every office screen.** The sizes were right
 * (D-205, D-207); the screens did not follow ONE look. The owner's twelve design rules, measured in the real browser on
 * one screen. `breaches()` turns a measurement into the rules it breaks, each with what was measured.
 *
 * The one look (decided under OB-801 as OB-991; the owner judges the pictures before the merge):
 *   field   — white, a 1 px edge in the field-line colour, 12 px corners, 44 px tall (a text box is taller by nature)
 *   button  — the pill (OB-728), text 16 px or 14 px, weight 600 — the file chooser's button too
 *   type    — 14 small · 16 body · 18 section heading · 22 heading (the page's name) · 26 figure; weights 400 and 600
 *   h2 / h3 — 18 px 600 ink / 16 px 600 ink
 *   card    — 16 px corners, 16 px padding
 *   spacing — 0 · 4 · 8 · 12 · 16 · 24 · 32 · 40 · 48 · 64 px
 *   text    — an explanation line at most about 720 px wide
 *   calm    — "nothing to do" in neutral colours; amber and red only for warnings and errors
 *   label   — 14 px 600 ink
 */
export const LOOK = {
  fieldBg: 'rgb(255, 255, 255)', fieldEdge: '1px rgb(138, 128, 109)', fieldRadius: 12, fieldHeight: 44,
  buttonText: ['16px 600', '14px 600'], sizes: [14, 16, 18, 22, 26], weights: [400, 600],
  h2: '18px 600 rgb(23, 51, 40)', h3: '16px 600 rgb(23, 51, 40)', label: '14px 600 rgb(23, 51, 40)',
  cardRadius: 16, cardPad: 12, spacing: [0, 4, 8, 12, 16, 24, 32, 40, 48, 64], textWidth: 740,
  calm: String.raw`^(no\b|nothing\b|none\b|there (is|are) no\b|all clear)`,
  notCalm: String.raw`(connect|internet|network|offline|signal|permission|access|backup|fail|error|cannot|can't|overdue|missing|refus|block|not allowed|stale|expired|not sent|not known|not set|no key|sign(ed)? in|set (it|them|one|up)|in force|defined|schedule|barcode|nobody|ask )`,
} as const;

export interface DesignMeasure {
  readonly path: string;
  readonly vw: number;
  readonly startLine: { readonly title: number; readonly content: number; readonly first: string };
  readonly fields: readonly string[];
  readonly buttons: readonly string[];
  readonly type: readonly string[];
  readonly headings: readonly string[];
  readonly cards: readonly string[];
  readonly spacing: readonly string[];
  readonly rows: readonly string[];
  readonly wideText: readonly string[];
  readonly loudCalm: readonly string[];
  readonly today: readonly string[];
  readonly labels: readonly string[];
}

const MEASURE = String.raw`((LOOK) => {
  const VW = innerWidth;
  const R = (el) => el.getBoundingClientRect();
  const vis = (el) => { const r = R(el); if (r.width < 2 || r.height < 2) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0' && el.closest('[hidden], .sheet, .sre-sheet, dialog:not([open]), details:not([open]) > :not(summary), [aria-hidden="true"]') === null; };
  const page = document.querySelector('.sre-page') || document.body;
  const main = page.querySelector('main') || page;
  const header = page.querySelector('header');
  const out = (el) => el.closest('.sre-menu, header, .sre-tabs, svg, .sre-sheet, .sheet, dialog, .sre-toast, .sre-banner') !== null;
  const words = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const say = (el) => words(el.getAttribute('aria-label') || el.textContent || el.value || el.name || el.id || el.className).slice(0, 28);
  const px = (v) => Math.round(parseFloat(v) || 0);
  const add = (list, s) => { if (!list.includes(s)) list.push(s); };
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '');
  const inMain = [...main.querySelectorAll('*')].filter((el) => !out(el));
  const shown = inMain.filter(vis);
  const NOT_TEXT_FIELD = ['checkbox', 'radio', 'hidden', 'file', 'range', 'color', 'submit', 'button', 'reset', 'image'];
  const isField = (el) => (el.tagName === 'INPUT' && !NOT_TEXT_FIELD.includes(el.type)) || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA';
  const isButton = (el) => el.matches('button, .sre-btn, a.sre-btn, [role="button"], input[type="submit"], input[type="button"], input[type="reset"]') && !el.matches('.sre-tab, [role="tab"], [role="switch"], summary, .sre-chip, label') && el.closest('th, .sre-datatable thead') === null;

  // 1 — one start line: the screen's content starts on the left line of its page title
  const titleEl = header && (header.querySelector('#title-text') || header.querySelector('h1'));
  let title = 0;
  if (titleEl) { const rg = document.createRange(); rg.selectNodeContents(titleEl); const rs = [...rg.getClientRects()].filter((r) => r.width > 0); title = Math.round(rs.length ? Math.min(...rs.map((r) => r.left)) : R(titleEl).left); }
  let content = Infinity, first = '';
  for (const el of shown) { const s = getComputedStyle(el); if (s.position === 'absolute' || s.position === 'fixed' || el.closest('.sre-datatable .scroll, [data-scroll]')) continue; const r = R(el); if (r.width < 8 || r.height < 8) continue; if (r.left < content - 0.5) { content = r.left; first = el.tagName.toLowerCase() + ' ' + say(el); } }
  const startLine = { title, content: content === Infinity ? title : Math.round(content), first };

  // 2 — one field look
  const fields = [];
  for (const f of shown.filter(isField)) {
    if (f.disabled) continue;
    const s = getComputedStyle(f);
    const edge = px(s.borderTopWidth) + 'px ' + s.borderTopColor;
    if (s.backgroundColor !== LOOK.fieldBg) add(fields, 'background ' + s.backgroundColor + ' (' + say(f) + ')');
    if (edge !== LOOK.fieldEdge || px(s.borderBottomWidth) !== px(s.borderTopWidth) || px(s.borderLeftWidth) !== px(s.borderTopWidth)) add(fields, 'edge ' + edge + ' (' + say(f) + ')');
    if (px(s.borderTopLeftRadius) !== LOOK.fieldRadius) add(fields, 'corners ' + px(s.borderTopLeftRadius) + 'px (' + say(f) + ')');
    const single = f.tagName !== 'TEXTAREA' && !(f.tagName === 'SELECT' && (f.multiple || f.size > 1));
    if (single && Math.abs(R(f).height - LOOK.fieldHeight) > 1) add(fields, 'height ' + Math.round(R(f).height) + 'px (' + say(f) + ')');
  }

  // 3 — one button shape (the pill) and two text styles; the file chooser's button too
  const buttons = [];
  const boxedControl = (s) => (px(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none' && !/, 0\)$/.test(s.borderTopColor)) || (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent');
  for (const b of shown.filter(isButton)) {
    const s = getComputedStyle(b); const r = R(b);
    if (boxedControl(s) && parseFloat(s.borderTopLeftRadius) < Math.min(r.height, r.width) / 2 - 1) add(buttons, 'corners ' + px(s.borderTopLeftRadius) + 'px (' + say(b) + ')');
    if (words(b.textContent || b.value) !== '' && !LOOK.buttonText.includes(px(s.fontSize) + 'px ' + s.fontWeight)) add(buttons, 'text ' + s.fontSize + ' ' + s.fontWeight + ' (' + say(b) + ')');
  }
  for (const f of shown.filter((el) => el.matches('input[type="file"]'))) {
    const s = getComputedStyle(f, '::file-selector-button');
    const h = R(f).height;
    if (!boxedControl(s) || parseFloat(s.borderTopLeftRadius) < Math.min(h, 40) / 2 - 1) add(buttons, 'file chooser not a pill button (' + say(f) + ')');
    if (!LOOK.buttonText.includes(px(s.fontSize) + 'px ' + s.fontWeight)) add(buttons, 'file chooser text ' + s.fontSize + ' ' + s.fontWeight);
    if (Math.abs(h - LOOK.fieldHeight) > 1) add(buttons, 'file chooser ' + Math.round(h) + 'px tall');
  }

  // 4 — five type sizes, two weights (the page's own words: the header and the work, not the menu or a chart's drawing)
  const type = [];
  for (const el of [...page.querySelectorAll('*')].filter((e) => !e.closest('.sre-menu, svg, script, style, code, pre, kbd, .sre-icon') && vis(e))) {
    if (!ownText(el) && !isField(el) && !el.matches('button, input[type="submit"], input[type="button"]')) continue;
    const s = getComputedStyle(el); const size = Math.round(parseFloat(s.fontSize) * 2) / 2; const w = parseInt(s.fontWeight, 10);
    if (size === 0) continue; // words kept for a screen reader only (Pin's name on the header band)
    if (!LOOK.sizes.includes(size)) add(type, size + 'px (' + say(el) + ')');
    if (!LOOK.weights.includes(w)) add(type, 'weight ' + w + ' (' + say(el) + ')');
  }

  // 5 — one section heading (h2) and one sub-heading (h3)
  const headings = [];
  for (const h of shown.filter((el) => el.matches('h2, h3'))) {
    const s = getComputedStyle(h); const key = px(s.fontSize) + 'px ' + s.fontWeight + ' ' + s.color;
    if (key !== (h.tagName === 'H2' ? LOOK.h2 : LOOK.h3)) add(headings, h.tagName.toLowerCase() + ' ' + key + ' (' + say(h) + ')');
  }

  // 6 — one card: a box (an edge all round or its own fill) holding the page's content, not a control, a list or a notice
  const pageBg = getComputedStyle(main).backgroundColor;
  const NOT_CARD = 'input, select, textarea, button, a, label, .sre-btn, .sre-chip, .chip, .badge, .sre-badge, table, thead, tbody, tr, td, th, .sre-datatable, .sre-datatable *, .sre-register, ul, ol, li, .sre-notice, .sre-notices, .sre-state, .sre-empty, .stale, .sample, .nobody, [role="alert"], [role="status"], .sre-pick-row, .sre-date, fieldset, code, pre, img, canvas, details > summary, .sre-progress, progress, meter, hr, .bar, .track';
  const cards = [];
  // a card holds things one above another: two of its children (or of its one child's) stand one under the other
  const stacked = (el) => { let k = [...el.children].filter(vis); for (let i = 0; i < 3 && k.length === 1; i++) k = [...k[0].children].filter(vis); return k.some((a) => k.some((b) => a !== b && R(b).top >= R(a).bottom - 2)); };
  for (const c of shown) {
    if (c.matches(NOT_CARD) || c.closest('table, .sre-datatable, li, .sre-pick-row') !== null) continue;
    const s = getComputedStyle(c); const r = R(c);
    if (r.width < 160 || r.height < 56 || /^inline/.test(s.display)) continue;
    const edgeAll = ['Top', 'Right', 'Bottom', 'Left'].every((k) => px(s['border' + k + 'Width']) > 0 && s['border' + k + 'Style'] !== 'none');
    const fill = s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent' && s.backgroundColor !== pageBg;
    if (!edgeAll && !(fill && px(s.borderTopLeftRadius) > 0)) continue;
    if (!stacked(c)) continue; // a row (a name and its value side by side) is a row of a list, not a card
    const name = (c.className && typeof c.className === 'string' ? '.' + c.className.trim().split(/\s+/)[0] : c.tagName.toLowerCase()) + ' ' + say(c.querySelector('h2, h3, h4, b, strong') || c).slice(0, 20);
    if (px(s.borderTopLeftRadius) !== LOOK.cardRadius) add(cards, 'corners ' + px(s.borderTopLeftRadius) + 'px ' + name);
    const pads = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(px);
    if (pads.some((p) => p !== LOOK.cardPad)) add(cards, 'padding ' + pads.join('/') + ' ' + name);
  }

  // 7 — one spacing scale: the gaps between blocks, the gaps of rows and grids; and no 2 px indent of an intro line
  const spacing = [];
  const mainS = getComputedStyle(main);
  const mainLeft = R(main).left + parseFloat(mainS.paddingLeft) + parseFloat(mainS.borderLeftWidth);
  for (const el of shown) {
    if (el.closest('table, .sre-datatable, .sre-pick-row') || el.matches('input, select, textarea, button, .sre-btn, option, br')) continue;
    if (el.closest('[data-sre-level]') !== null) continue; // rule 8's exact room that sets a row's boxes and names level
    const s = getComputedStyle(el);
    if (/^inline/.test(s.display) && !/flex|grid/.test(s.display)) continue;
    const vals = [['margin-top', s.marginTop], ['margin-bottom', s.marginBottom]];
    if (/flex|grid/.test(s.display) && [...el.children].filter(vis).length > 1) { vals.push(['row-gap', s.rowGap === 'normal' ? '0' : s.rowGap]); vals.push(['column-gap', s.columnGap === 'normal' ? '0' : s.columnGap]); }
    for (const [k, v] of vals) { const n = Math.abs(parseFloat(v) || 0); const rn = Math.round(n); if (n > 0.5 && !LOOK.spacing.includes(rn)) add(spacing, k + ' ' + rn + 'px'); }
    if (ownText(el) && el.tagName === 'P') { const d = R(el).left - mainLeft; if (d > 0.5 && d < 4) add(spacing, 'intro indented ' + Math.round(d) + 'px (' + say(el) + ')'); }
  }

  // 8 — fields and buttons in one row share one top line and one centre line
  const rows = [];
  const ctl = shown.filter((el) => (isField(el) && el.tagName !== 'TEXTAREA' && !(el.tagName === 'SELECT' && (el.multiple || el.size > 1))) || (isButton(el) && R(el).height <= 60) || el.matches('input[type="file"]')).filter((el) => !el.closest('table, .sre-datatable, .sre-tabs, li.row, tr'));
  const near = (a, b) => { for (let n = a.parentElement, i = 0; n && i < 5; n = n.parentElement, i++) if (n.contains(b)) return true; return false; };
  for (let i = 0; i < ctl.length; i++) for (let j = i + 1; j < ctl.length; j++) {
    const a = R(ctl[i]), b = R(ctl[j]);
    const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (overlap < Math.min(a.height, b.height) / 2) continue;
    const gapX = Math.max(a.left, b.left) - Math.min(a.right, b.right);
    // two cards (or two forms) set side by side are two separate pieces of work, each stacked on its own
    const box = (el) => el.closest('[data-sre-card], .card, .sre-card, section, form, fieldset, details');
    if (gapX < -1 || gapX > 64 || !near(ctl[i], ctl[j]) || box(ctl[i]) !== box(ctl[j])) continue;
    const dt = Math.abs(a.top - b.top), dc = Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2);
    if (dt > 2 || dc > 2) add(rows, say(ctl[i]) + ' / ' + say(ctl[j]) + ' top ' + Math.round(dt) + 'px, centre ' + Math.round(dc) + 'px');
  }

  // 9 — an explanation runs at most about 720 px wide
  const wideText = [];
  for (const el of shown) {
    if (!ownText(el) || el.closest('table, .sre-datatable, pre, code, button, label, select, h1, h2, h3, h4')) continue;
    const t = words([...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' '));
    if (t.length < 90) continue;
    const rg = document.createRange(); rg.selectNodeContents(el);
    const w = Math.max(0, ...[...rg.getClientRects()].map((r) => r.width));
    if (w > LOOK.textWidth) add(wideText, Math.round(w) + 'px (' + t.slice(0, 40) + ')');
  }

  // 10 — "nothing to do" is said in calm, neutral colours; amber and red are for warnings and errors only
  const rgb = (c) => { const m = String(c).match(/[\d.]+/g); return m ? m.slice(0, 4).map(Number) : [0, 0, 0, 0]; };
  const warm = (c, surface) => { const [r, g, b, a] = rgb(c); if (a === 0 || String(c) === 'transparent') return false; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), ch = mx - mn; if (ch === 0) return false; let h = mx === r ? ((g - b) / ch) % 6 : mx === g ? (b - r) / ch + 2 : (r - g) / ch + 4; h = (h * 60 + 360) % 360; return (h <= 50 || h >= 330) && ch >= (surface ? 20 : 60); };
  // the same words the chrome reads (sre-chrome.js D-208 CALM / NOT_CALM): "nothing to do" — and not a gap to fill
  const CALM = new RegExp(LOOK.calm, 'i');
  const ALARM = new RegExp(LOOK.notCalm, 'i');
  const loudCalm = [];
  for (const el of [...page.querySelectorAll('*')].filter((e) => !e.closest('.sre-menu, header, svg, select, option, table, .sre-datatable, label, button') && vis(e))) {
    if (!ownText(el)) continue;
    const t = words(el.textContent);
    if (!CALM.test(t) || ALARM.test(t) || t.length > 160) continue;
    // its own words' colour, and the fill or edge of each box round it that holds nothing but this line
    let loud = warm(getComputedStyle(el).color, false) ? 'words ' + getComputedStyle(el).color : '';
    for (let n = el, i = 0; n && n !== main && n !== page && i < 4 && !loud && words(n.textContent) === t; n = n.parentElement, i++) {
      const s = getComputedStyle(n);
      if (warm(s.backgroundColor, true)) loud = 'fill ' + s.backgroundColor;
      else if (['Left', 'Top'].some((k) => px(s['border' + k + 'Width']) > 0 && s['border' + k + 'Style'] !== 'none' && warm(s['border' + k + 'Color'], false))) loud = 'edge ' + s.borderLeftColor;
    }
    if (loud) add(loudCalm, loud + ' (' + t.slice(0, 40) + ')');
  }

  // 11 — Today: the four top cards in one row, one compact height
  const today = [];
  if (location.pathname.startsWith('/manager')) {
    const k = [...main.querySelectorAll('#kpis > *')].filter(vis).slice(0, 4);
    if (k.length === 4) {
      const tops = k.map((x) => Math.round(R(x).top)), hs = k.map((x) => Math.round(R(x).height));
      if (Math.max(...tops) - Math.min(...tops) > 1) today.push('not one row: tops ' + tops.join('/'));
      if (Math.max(...hs) - Math.min(...hs) > 1) today.push('heights ' + hs.join('/'));
      // compact: the name, the figure, one line and (on one card) a 44 px link, 16 px padding — about 176 px
      if (Math.max(...hs) > 176) today.push('not compact: ' + Math.max(...hs) + 'px');
    } else today.push(k.length + ' top cards');
  }

  // 12 — one label style
  const labels = [];
  const labelEl = (f) => (f.id && document.querySelector('label[for="' + CSS.escape(f.id) + '"]')) || f.closest('label');
  for (const f of shown.filter((el) => isField(el) || el.matches('input[type="file"]'))) {
    if (f.closest('table, .sre-datatable, li.row, tr, .sre-find-wrap')) continue;
    const l = labelEl(f);
    if (!l || !vis(l)) continue;
    const t = [...l.childNodes].find((n) => (n.nodeType === 3 && n.textContent.trim() !== '') || (n.nodeType === 1 && !n.matches('input, select, textarea, .sre-pick-row, .sre-date, div, small, .hint') && words(n.textContent) !== ''));
    if (!t) continue;
    const te = t.nodeType === 1 ? t : l;
    const s = getComputedStyle(te);
    const key = px(s.fontSize) + 'px ' + s.fontWeight + ' ' + s.color;
    if (key !== LOOK.label) add(labels, key + ' (' + words(te.textContent).slice(0, 24) + ')');
  }

  return { path: location.pathname, vw: VW, startLine, fields, buttons, type, headings, cards, spacing, rows, wideText, loudCalm, today, labels };
})`;

/** Measures one screen. `plant` (the test that the rules bite): a script run in the same breath, before the chrome's next
 *  pass could bring what it planted onto the one look. */
export async function measureDesign(page: Page, plant = ''): Promise<DesignMeasure> {
  await page.evaluate('window.scrollTo(0, 0)');
  return (await page.evaluate(`(() => { ${plant}; return ${MEASURE}(${JSON.stringify(LOOK)}); })()`)) as DesignMeasure;
}

export type DesignRule = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7' | 'C8' | 'C9' | 'C10' | 'C11' | 'C12';

/** Each of the owner's twelve design rules a screen breaks (C1 = his rule 1 … C12 = his rule 12), with what was measured. */
export function designBreaches(m: DesignMeasure): { rule: DesignRule; detail: string }[] {
  const b: { rule: DesignRule; detail: string }[] = [];
  const list = (rule: DesignRule, xs: readonly string[]): void => { if (xs.length > 0) b.push({ rule, detail: `${xs.length}: ${xs.slice(0, 4).join('; ')}` }); };
  if (Math.abs(m.startLine.content - m.startLine.title) > 2) b.push({ rule: 'C1', detail: `content starts at ${m.startLine.content}px, the title at ${m.startLine.title}px (${m.startLine.first})` });
  list('C2', m.fields);
  list('C3', m.buttons);
  list('C4', m.type);
  list('C5', m.headings);
  list('C6', m.cards);
  list('C7', m.spacing);
  list('C8', m.rows);
  list('C9', m.wideText);
  list('C10', m.loudCalm);
  list('C11', m.today);
  list('C12', m.labels);
  return b;
}
