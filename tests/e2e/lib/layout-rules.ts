/**
 * The owner's twelve layout rules (owner's own finding, 12 Dec 2026, D-205), measured in a real browser on one open page.
 * `measureLayout(page)` returns the raw numbers; `breaches(m, viewport)` turns them into the rule breaches a person would
 * see. The same numbers feed the before/after report the owner judged by eye.
 *
 *  1 tab tiles: compact, every tile ≤ 56 px tall, equal height, no description inside a tile, none cut off at the bar's
 *    edge (a page with more tiles than one line holds wraps them to a second line rather than hide one)
 *  2 field width: no single-line field wider than 560 px
 *  3 one content width: the working area at most about 1,200 px wide — D-209 (owner, 18 Dec 2026, "still there is lot of
 *    empty space"): the rule's other half, "use the extra width", now holds — the working area fills the width beside the
 *    menu (nothing to its right but the page's own edge); fields stay ≤ 560 px and explanations ≤ 720 px, and a form with
 *    room for two columns uses them (tests/e2e/lib/width-rules.ts)
 *  4 where the work starts: the first field, button or table on the first screen (and in the top half on most screens)
 *  5 page header about 64 px (at most 72)
 *  6 side menu: rows at most 44 px (the 44 px touch rule of #1025 stays), at least 12 rows on a 768 px screen, each
 *    screen once
 *  7 cards sized to their content (no card with a large empty part); on Today the status tiles wide enough for one line
 *  8 say it once: no sentence twice on a screen (a hint under its own field may repeat)
 *  9 notices above the work: at most one, one slim line
 * 10 spacing: an even gap above every label and every button that follows a field
 * 11 buttons: two heights only
 * 12 pick by name: no typed till, store, item or person id
 *
 * D-207 (outside re-audit of 2ecbde7, 14 Dec 2026) tightened four rules and added three:
 *  1 at most two lines of tiles; 4 the first field, button or table (the tab strip is not the work); 7 cards side by side
 *    are not stretched to the tallest; 8 a short sentence counts too, and two cards saying the same is said twice
 * 13 field labels: one style on a screen (weight, colour, size), and the labels of fields in one row on one line
 * 14 "Choose…" looks like a button (an outline or a fill), as the other quiet buttons do
 * 15 the side menu marks one screen as open, never two
 */
import type { Page } from 'playwright-core';

export interface LayoutMeasure {
  readonly path: string;
  readonly vw: number;
  readonly vh: number;
  readonly tabs: { readonly max: number; readonly uneven: boolean; readonly descInside: boolean; readonly rows: number; readonly cut: number };
  readonly wideFields: readonly string[];
  readonly fieldCount: number;
  readonly workWidth: number;
  /** D-209: the empty width between the working area's content and the page's right edge. */
  readonly workGap: number;
  readonly firstWorkTop: number | null;
  readonly firstWork: string;
  readonly headerHeight: number;
  readonly menu: { readonly rowMax: number; readonly rowsOnScreen: number; readonly rowsRoom: number; readonly total: number; readonly duplicates: readonly string[] };
  readonly emptyCards: readonly string[];
  readonly narrowTiles: readonly string[];
  readonly repeated: readonly string[];
  readonly notices: { readonly count: number; readonly tallest: number };
  readonly tightGaps: readonly string[];
  readonly buttonHeights: readonly number[];
  readonly typedIds: readonly string[];
  readonly labels: { readonly styles: readonly string[]; readonly offLine: readonly string[] };
  readonly plainPicks: readonly string[];
  readonly menuOpen: readonly string[];
}

const MEASURE = String.raw`(() => {
  const VW = innerWidth, VH = innerHeight;
  const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && el.closest('[hidden], .sheet, .sre-sheet, dialog:not([open]), details:not([open]) > :not(summary)') === null; };
  const R = (el) => el.getBoundingClientRect();
  const top = (el) => R(el).top + scrollY;
  const page = document.querySelector('.sre-page') || document.body;
  const main = page.querySelector('main') || page;
  const out = (el) => el.closest('.sre-menu, header, .sre-tabs') !== null;
  const words = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const labelOf = (f) => { const l = (f.id && document.querySelector('label[for="' + CSS.escape(f.id) + '"]')) || f.closest('label'); return words((l && l.textContent) || f.getAttribute('aria-label') || f.name || f.id).slice(0, 60); };

  // 1 — tab tiles
  const tabs = [...document.querySelectorAll('.sre-tab')].filter(vis);
  const th = tabs.map((t) => Math.round(R(t).height));
  const tabTops = new Set(tabs.map((t) => Math.round(R(t).top)));
  const tabsM = { max: th.length ? Math.max(...th) : 0, uneven: th.length > 1 && Math.max(...th) - Math.min(...th) > 2, descInside: tabs.some((t) => [...t.querySelectorAll('.d')].some(vis)), rows: tabTops.size, cut: tabs.filter((t) => { const bar = t.closest('.sre-tabs'); return bar !== null && R(t).right > R(bar).right + 1; }).length };

  // 2 — field width (single-line fields only)
  const SKIP = new Set(['checkbox', 'radio', 'hidden', 'file', 'range', 'color', 'submit', 'button', 'reset', 'image']);
  const fields = [...document.querySelectorAll('input, select')].filter(vis).filter((f) => !SKIP.has(f.type) && !f.closest('.sre-menu, header'));
  const wideFields = fields.filter((f) => R(f).width > 560).map((f) => labelOf(f) + ' ' + Math.round(R(f).width) + 'px');

  // 3 — the working area's width (main's content box)
  const ms = getComputedStyle(main);
  const workWidth = Math.round(R(main).width - parseFloat(ms.paddingLeft) - parseFloat(ms.paddingRight));
  const workGap = Math.round(document.documentElement.clientWidth - (R(main).right - parseFloat(ms.paddingRight)));

  // 4 — where the work starts (document position, the page scrolled to the top)
  const WORK = 'input:not([type=hidden]), select, textarea, button, a.sre-btn, [role=button], table, [role=grid], .sre-datatable, ul.rows, ol.rows, .sre-rows, [role=list]';
  const work = [...page.querySelectorAll(WORK)].filter(vis).filter((el) => !out(el) && el.id !== 'lang' && !el.closest('.sre-notices, .stale, .sample, .nobody, .sre-banner'));
  let first = null; for (const el of work) if (first === null || top(el) < top(first)) first = el;

  // 5 — page header
  const header = page.querySelector('header');
  const headerHeight = header && vis(header) ? Math.round(R(header).height) : 0;

  // 6 — side menu
  const links = [...document.querySelectorAll('.sre-menu a, .sre-menu .group-toggle, .sre-menu .sre-quick-title')].filter(vis);
  const rowMax = links.length ? Math.max(...links.map((a) => Math.round(R(a).height))) : 0;
  const scroller = document.querySelector('.sre-menu .groups');
  const sr = scroller ? R(scroller) : { top: 0, bottom: VH };
  const half = (a) => { const r = R(a); return Math.min(r.bottom, VH, sr.bottom) - Math.max(r.top, sr.top, 0) >= r.height / 2; };
  const rowsOnScreen = links.filter(half).length;
  const rowsRoom = Math.floor((Math.min(VH, sr.bottom) - Math.max(0, sr.top)) / 44);
  const seen = new Map();
  for (const a of document.querySelectorAll('.sre-menu a[href]')) { if (!vis(a)) continue; const u = new URL(a.href, location.href); const h = u.pathname.replace(/\/$/, '') + u.search; seen.set(h, (seen.get(h) || 0) + 1); }
  const duplicates = [...seen].filter(([, n]) => n > 1).map(([h]) => h);

  // 7 — cards sized to their content; Today's status tiles
  const emptyCards = [];
  for (const c of [...main.querySelectorAll('.card, .sre-card, section.panel, .tile, .sre-tile')].filter(vis)) {
    const kids = [...c.children].filter(vis);
    if (kids.length === 0) continue;
    const bottom = Math.max(...kids.map((k) => R(k).bottom));
    const blank = R(c).bottom - parseFloat(getComputedStyle(c).paddingBottom) - bottom;
    if (blank > 48) emptyCards.push(words(c.querySelector('h2, h3, h4, b, strong')?.textContent || c.className).slice(0, 40) + ' ' + Math.round(blank) + 'px empty');
  }
  // D-207: a card (a box with its own border or fill) set side by side with others in a grid or a row is as tall as its
  // own content — not stretched to the tallest of its row with a large empty part.
  const boxed = (el) => { const s = getComputedStyle(el); return (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none') || (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== getComputedStyle(main).backgroundColor); };
  for (const row of main.querySelectorAll('*')) {
    const d = getComputedStyle(row).display;
    if (!/grid|flex/.test(d) || out(row) || row.closest('.sre-tabs, table, .sre-datatable, header')) continue;
    const kids = [...row.children].filter(vis).filter((k) => k.tagName !== 'BUTTON' && !k.matches('input, select, textarea, label, a, .sre-btn'));
    if (kids.length < 2) continue;
    for (const k of kids) {
      // D-208 rule 11 (owner, 16 Dec 2026): Today's four top cards share one compact height — the shorter ones are meant to stretch
      if (!boxed(k) || R(k).height < 80 || k.closest('#kpis') !== null) continue;
      const mates = kids.filter((o) => o !== k && Math.abs(R(o).top - R(k).top) < 2);
      if (mates.length === 0) continue;
      const inner = [...k.children].filter(vis);
      if (inner.length === 0) continue;
      const blank = R(k).bottom - parseFloat(getComputedStyle(k).paddingBottom) - Math.max(...inner.map((x) => R(x).bottom));
      const name = words(k.querySelector('h2, h3, h4, b, strong')?.textContent || k.className).slice(0, 40) + ' ' + Math.round(blank) + 'px empty';
      if (blank > 48 && !emptyCards.includes(name)) emptyCards.push(name);
    }
  }
  const narrowTiles = location.pathname.startsWith('/manager') ? [...main.querySelectorAll('.tiles > *, .status-tiles > *, .sre-stat, .stat')].filter(vis).filter((t) => R(t).width < 160).map((t) => words(t.textContent).slice(0, 30) + ' ' + Math.round(R(t).width) + 'px') : [];

  // 8 — say it once (a hint or error under its own field may repeat; rows of a list repeat by design)
  const BLOCK = 'p, h2, h3, h4, li, div, span, small, strong, em, b, output, td, th, label, legend, figcaption, dd, dt';
  const texts = new Map();
  for (const el of page.querySelectorAll(BLOCK)) {
    if (out(el) || !vis(el)) continue;
    if (el.closest('li.row, tr, .row, [data-row], .sre-datatable, .sre-register, select, option, label, .hint, .sre-hint, .field-hint, .sre-why, .sre-field, .field, button, a, summary')) continue;
    if ([...el.children].some((k) => k.matches(BLOCK) && vis(k) && words(k.textContent).length > 0)) continue;
    // a note that belongs to one field (its group holds the field) may repeat under each field
    if ([el.parentElement, el.parentElement?.parentElement].some((g) => g && g !== main && main.contains(g) && g.querySelector('input, select, textarea'))) continue;
    // a line inside one of a set of like items (a tile, a card, a row of a list) repeats by design, as a table's cells do
    let inSet = false;
    for (let n = el.parentElement; n && n !== main && !inSet; n = n.parentElement) {
      const p = n.parentElement; if (!p || (n.className === '' && !['LI', 'ARTICLE', 'DT', 'DD', 'DETAILS'].includes(n.tagName))) continue;
      inSet = [...p.children].filter((k) => k !== n && k.tagName === n.tagName && k.className === n.className).length > 0;
    }
    const t = words(el.textContent);
    // D-207: a status sentence two cards both say ("No previous day yet …") is said twice, set or not; a short value is not
    if (inSet && !(el.closest('.kpi, .card, .sre-card, .tile, .sre-tile, .sre-summary-card') !== null && !el.closest('li, tr') && t.length >= 20 && /[a-z\u0B80-\u0BFF]{3,}.*\s.*[a-z\u0B80-\u0BFF]{3,}/i.test(t) && /\b(no|not|nothing|yet|none|until)\b/i.test(t))) continue;
    if (t.length < 15 || !/\s/.test(t)) continue;
    texts.set(t, (texts.get(t) || 0) + 1);
  }
  const repeated = [...texts].filter(([, n]) => n > 1).map(([t, n]) => n + '× "' + t.slice(0, 70) + '"');

  // 9 — notices above the work: the page's own blocks between the top and <main>, not the header or the tab strip
  const above = [];
  if (main !== page) for (const el of page.querySelectorAll('*')) {
    if (el === main || main.contains(el)) continue;
    if (!(el.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    if (el.closest('header, .sre-tabs, .sre-menu, script, style')) continue;
    if (el.parentElement !== page) continue;
    // a bar a person works in (a period to choose and "Show", a "Send now") is work, not a notice — as the chrome keeps it
    if (el.matches("input, select, textarea, button") || el.querySelector("input, select, textarea, button:not(.sre-notice-toggle)")) { if (!el.matches(".sre-notices")) continue; }
    if (!vis(el) || ['fixed', 'absolute', 'sticky'].includes(getComputedStyle(el).position)) continue;
    above.push(Math.round(R(el).height));
  }

  // 10 — spacing: the thing straight below a field (overlapping it sideways) is a label or a button → at least 8 px apart
  const tightGaps = [];
  const things = [...main.querySelectorAll('input, select, textarea, label, button, .sre-btn')].filter(vis).filter((el) => !out(el) && !(el.matches('input[type=checkbox], input[type=radio]')));
  for (const f of things.filter((el) => el.matches('input, select, textarea'))) {
    const fr = R(f); let best = null; let gap = Infinity;
    for (const o of things) {
      if (o === f || o.contains(f) || f.contains(o) || o.matches('input, select, textarea')) continue;
      const orr = R(o);
      if (orr.left >= fr.right || orr.right <= fr.left) continue;
      const g = orr.top - fr.bottom;
      if (g < -1 || g >= gap) continue;
      gap = g; best = o;
    }
    if (best !== null && gap < 8 && gap > -1.5) tightGaps.push(labelOf(f) + ' → ' + words(best.textContent).slice(0, 30) + ' ' + Math.round(gap) + 'px');
  }

  // 11 — button heights (2 px buckets)
  const heights = new Set([...main.querySelectorAll('button, .sre-btn, a.btn')].filter(vis).filter((b) => !out(b) && !b.closest('.sre-datatable thead') && R(b).height < 60).map((b) => Math.round(R(b).height / 2) * 2));

  // 12 — typed ids: a free-typing field whose label asks for a till, store, item, product or person id
  const IDWORD = /\b(till|lane|store|branch|item|product|sku|person|staff|user|employee|cashier|customer|supplier|sign-in)\b[^.]{0,30}\b(id|code)\b|\b(id|code) of the (till|store|item|person|product)/i;
  const REAL_CODE = /\b(hsn|sac|coupon|gstin|pin|barcode|ean|pan|ifsc|postal|pincode|otp|voucher|batch|lot|invoice|bill|document)\b/i;
  const picked = (f) => f.dataset.pickable === 'on' || [f.nextElementSibling, f.closest('label')?.nextElementSibling].some((n) => n?.matches?.('.pick-btn, .sre-pick-button'));
  const typedIds = fields.filter((f) => f.tagName === 'INPUT' && f.type !== 'number' && !f.list && f.getAttribute('role') !== 'combobox' && !picked(f)).map(labelOf).filter((l) => IDWORD.test(l) && !REAL_CODE.test(l) && !/\b(in a day|how many|up to|at most|₹)\b/i.test(l));

  // 13 — field labels: one style, and the labels of fields side by side on one line
  const labelEl = (f) => (f.id && document.querySelector('label[for="' + CSS.escape(f.id) + '"]')) || f.closest('label');
  const styles = new Map();
  const placed = [];
  for (const f of [...main.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=color]), select, textarea')].filter(vis)) {
    if (out(f) || f.closest('table, .sre-datatable, li.row, tr, [role=dialog], .sre-sheet, .sheet, .sre-find-wrap')) continue;
    const l = labelEl(f);
    if (!l || !vis(l) || R(l).width < 3 || l.contains(f) && words(l.textContent).length === 0) continue;
    const t = [...l.childNodes].find((n) => (n.nodeType === 3 && n.textContent.trim() !== '') || (n.nodeType === 1 && !n.matches('input, select, textarea, .sre-pick-row, .sre-date, div') && words(n.textContent) !== ''));
    const te = t && t.nodeType === 1 ? t : l;
    const s = getComputedStyle(te);
    const key = s.fontWeight + ' ' + s.fontSize + ' ' + s.color;
    if (!styles.has(key)) styles.set(key, words(te.textContent).slice(0, 30));
    const tr = (t && t.nodeType === 1 ? t : l).getBoundingClientRect();
    if (f.tagName === 'TEXTAREA') continue; // a text box is taller by nature: it stands on its own line
    placed.push({ box: f.closest('.card, .sre-card, section, form, fieldset, details'), name: words(te.textContent).slice(0, 30), lt: tr.top, lb: tr.bottom, ft: R(f).top, fb: R(f).bottom, fl: R(f).left, above: tr.bottom <= R(f).top + 2, hint: R(f).top - tr.bottom > 16 });
  }
  const offLine = [];
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
    const a = placed[i], b = placed[j];
    if (!a.above || !b.above || Math.abs(a.fl - b.fl) < 4 || a.box !== b.box) continue; // two cards side by side are two forms
    if (Math.min(a.fb, b.fb) - Math.max(a.ft, b.ft) < 10) continue; // not in one row
    // one line: the labels of fields side by side stand level — their tops, or (a label of two lines beside one of one)
    // their last lines (the audit's case: "Store id" 14 px higher than "Till id")
    if (Math.abs(a.lt - b.lt) > 3 && Math.abs(a.lb - b.lb) > 3) offLine.push(a.name + ' / ' + b.name + ' ' + Math.round(Math.abs(a.lt - b.lt)) + 'px');
  }
  const labels = { styles: [...styles].map(([k, n]) => k + ' (' + n + ')'), offLine };

  // 14 — "Choose…" looks like a button: an outline or a fill
  const plainPicks = [...main.querySelectorAll('button, .sre-btn')].filter(vis).filter((b) => !out(b) && (b.matches('.sre-pick-button, .pick-btn, .sre-pick-choose') || /^(Choose|தேர்வு செய்க|தேர்ந்தெடு)/.test(words(b.textContent)))).filter((b) => {
    const s = getComputedStyle(b);
    const edge = parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none' && !/rgba\(.*, 0\)$/.test(s.borderTopColor) && s.borderTopColor !== 'transparent';
    const fill = s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent';
    return !edge && !fill;
  }).map((b) => words(b.textContent).slice(0, 20));

  // 15 — the side menu marks one screen as open
  const menuOpen = [...document.querySelectorAll('.sre-menu a[aria-current="page"]')].filter(vis).map((a) => words(a.textContent).slice(0, 30));

  return {
    labels, plainPicks, menuOpen,
    path: location.pathname, vw: VW, vh: VH, tabs: tabsM, wideFields, fieldCount: fields.length, workWidth, workGap,
    firstWorkTop: first === null ? null : Math.round(top(first)), firstWork: first === null ? '' : (first.tagName.toLowerCase() + ' ' + words(first.textContent || labelOf(first)).slice(0, 30)),
    headerHeight, menu: { rowMax, rowsOnScreen, rowsRoom, total: links.length, duplicates }, emptyCards, narrowTiles, repeated,
    notices: { count: above.length, tallest: above.length ? Math.max(...above) : 0 }, tightGaps, buttonHeights: [...heights].sort((a, b) => a - b), typedIds,
  };
})()`;

export async function measureLayout(page: Page): Promise<LayoutMeasure> {
  await page.evaluate('window.scrollTo(0, 0)');
  return (await page.evaluate(MEASURE)) as LayoutMeasure;
}

/** D-209: the most the working area may leave empty at its right — the page's own edge and no more. */
export const WORK_GAP = 48;

export type Rule = 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7' | 'R8' | 'R9' | 'R10' | 'R11' | 'R12' | 'R13' | 'R14' | 'R15';

/** Each rule a page breaks, with what was measured. `R4half` (in the lower half) is counted, not failed, per screen. */
export function breaches(m: LayoutMeasure): { rule: Rule | 'R4half'; detail: string }[] {
  const b: { rule: Rule | 'R4half'; detail: string }[] = [];
  if (m.tabs.max > 56 || m.tabs.uneven || m.tabs.descInside || m.tabs.cut > 0 || m.tabs.rows > 2) b.push({ rule: 'R1', detail: `tiles ${m.tabs.max}px tall${m.tabs.uneven ? ', uneven' : ''}${m.tabs.descInside ? ', description inside' : ''}${m.tabs.cut > 0 ? `, ${m.tabs.cut} cut off at the edge` : ''}${m.tabs.rows > 2 ? `, on ${m.tabs.rows} lines` : ''}` });
  if (m.wideFields.length > 0) b.push({ rule: 'R2', detail: `${m.wideFields.length} fields wider than 560px: ${m.wideFields.slice(0, 3).join('; ')}` });
  if (m.workGap > WORK_GAP) b.push({ rule: 'R3', detail: `working area ${m.workWidth}px wide, ${m.workGap}px left empty at its right` });
  if (m.firstWorkTop === null) { /* a page with nothing to do on it — nothing to start */ }
  else if (m.firstWorkTop > m.vh) b.push({ rule: 'R4', detail: `the work starts at ${m.firstWorkTop}px, below the first screen (${m.vh}px): ${m.firstWork}` });
  else if (m.firstWorkTop > m.vh / 2) b.push({ rule: 'R4half', detail: `the work starts at ${m.firstWorkTop}px (lower half): ${m.firstWork}` });
  if (m.headerHeight > 72) b.push({ rule: 'R5', detail: `header ${m.headerHeight}px` });
  if (m.menu.rowMax > 44 || (m.vh <= 800 && m.menu.total > 0 && (m.menu.rowsRoom < 12 || m.menu.rowsOnScreen < Math.min(12, m.menu.total))) || m.menu.duplicates.length > 0) b.push({ rule: 'R6', detail: `menu rows ${m.menu.rowMax}px, ${m.menu.rowsOnScreen} on screen (room for ${m.menu.rowsRoom})${m.menu.duplicates.length ? `, twice: ${m.menu.duplicates.join(' ')}` : ''}` });
  if (m.emptyCards.length > 0 || m.narrowTiles.length > 0) b.push({ rule: 'R7', detail: [...m.emptyCards, ...m.narrowTiles.map((t) => `tile ${t}`)].slice(0, 4).join('; ') });
  if (m.repeated.length > 0) b.push({ rule: 'R8', detail: m.repeated.slice(0, 3).join('; ') });
  if (m.notices.count > 1 || m.notices.tallest > 48) b.push({ rule: 'R9', detail: `${m.notices.count} notices above the work, tallest ${m.notices.tallest}px` });
  if (m.tightGaps.length > 0) b.push({ rule: 'R10', detail: m.tightGaps.slice(0, 3).join('; ') });
  if (m.buttonHeights.length > 2) b.push({ rule: 'R11', detail: `button heights ${m.buttonHeights.join(', ')}px` });
  if (m.typedIds.length > 0) b.push({ rule: 'R12', detail: `typed ids: ${m.typedIds.join('; ')}` });
  if (m.labels.styles.length > 1 || m.labels.offLine.length > 0) b.push({ rule: 'R13', detail: `${m.labels.styles.length} label styles: ${m.labels.styles.slice(0, 3).join('; ')}${m.labels.offLine.length ? `; off the line: ${m.labels.offLine.slice(0, 2).join('; ')}` : ''}` });
  if (m.plainPicks.length > 0) b.push({ rule: 'R14', detail: `${m.plainPicks.length} "Choose…" drawn as plain words` });
  if (m.menuOpen.length > 1) b.push({ rule: 'R15', detail: `the menu marks ${m.menuOpen.length} screens open: ${m.menuOpen.join(', ')}` });
  return b;
}
