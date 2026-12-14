// W5 · OB-684 (owner, 3 Nov 2026) · C15 · C16 · C19 · OB-208 — the "Payroll legal figures" page: the CA's legal figures and
// nothing else. The session (createPayrollLegalSession in apps/web-erp/src/payroll-statutory-session.ts, in the bundle as
// window.payrollLegal) does every call and every rule, and carries no payslip, no month's check and no total — so nobody's
// pay can be reached from here. Payroll rule: online-first — read live from head office as the page opens, nothing cached or
// kept in the browser. Every word has a Tamil twin.

const $ = (id) => document.getElementById(id);
const api = window.payrollLegal ?? null;
const session = api?.session ?? null;
const may = session?.may ?? { named: false, legalRead: false, legalSet: false };
let current = document.documentElement.lang === 'ta' ? 'ta' : 'en';
const lang = () => current;
const t = (k) => (api === null ? k : api.words(lang(), k));
const money = (m) => (api === null ? String(m) : api.rupees(m));
const icon = (name) => (typeof window.sreIcon === 'function' ? window.sreIcon(name, 18) : null);
function el(tag, attrs = {}, ...kids) { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'text') n.textContent = v; else if (k === 'cls') n.className = v; else n.setAttribute(k, v); } n.append(...kids); return n; }
function btn(id, words, iconName) { const b = el('button', { type: 'button', id }); const i = icon(iconName); if (i !== null) b.append(i); b.append(el('span', { text: words })); return b; }
function field(id, words, attrs = {}) { return el('label', { for: id }, el('span', { text: words }), el('input', { id, autocomplete: 'off', ...attrs })); }
function statusLine(id) { return el('p', { id, cls: 'muted', role: 'status', 'aria-live': 'polite' }); }
const val = (id) => $(id)?.value ?? '';
const say = (id, out, okWords = '') => { $(id).textContent = out.result === 'ok' ? okWords : api.outcomeWords(lang(), out); };

let legal = null;

// D-189: the figures, units, gaps and payslip particulars in the reader's language (head office sends them in English).
const figureLabel = (f) => (typeof api?.legalFigureLabel === 'function' ? api.legalFigureLabel(lang(), f) : f.label);
const unitOf = (u) => (typeof api?.legalUnitWords === 'function' ? api.legalUnitWords(lang(), u) : u);
const missingOf = (m) => (typeof api?.legalMissingWords === 'function' ? api.legalMissingWords(lang(), m) : m);
const particularOf = (p) => (typeof api?.particularLabel === 'function' ? api.particularLabel(lang(), p) : p.label ?? p.key);

function legalNode() {
  const box = el('div', { id: 'pl-legal' }, el('h3', { text: t('legalH') }), el('p', { cls: 'lead', text: t('legalLead') }), statusLine('pl-legal-status'));
  if (legal === null) return box;
  const rows = el('div', { cls: 'depts', id: 'pl-figures' });
  // D-207 rule 8 (outside re-audit, 14 Dec 2026): what a "not confirmed" figure still needs is said once, above the
  // figures, when every such figure needs the same — each figure then says only "not confirmed" (a figure that needs
  // something else still says what, on its own line)
  const open = (legal.figures ?? []).filter((f) => f.status !== 'confirmed' && f.missing);
  const common = open.length > 1 && open.every((f) => f.missing === open[0].missing) ? open[0].missing : null;
  if (common !== null) box.append(el('p', { cls: 'muted', id: 'pl-figures-need', text: `${t('not_confirmed')} — ${missingOf(common)}` }));
  for (const f of legal.figures ?? []) rows.append(el('div', { cls: 'row', 'data-figure': f.key, 'data-state': f.status }, el('span', { text: figureLabel(f) }), el('span', { text: f.status === 'confirmed' ? `${f.value} ${unitOf(f.unit)} · ${t('confirmed')}` : `${t('not_confirmed')}${f.missing && f.missing !== common ? ` — ${missingOf(f.missing)}` : ''}` })));
  box.append(rows, el('p', { cls: 'muted', text: t('overtimeFloor') }));
  const classes = el('div', { cls: 'depts', id: 'pl-classes' });
  if ((legal.minimumWages ?? []).length === 0) classes.append(el('div', { cls: 'row', text: t('noClasses') }));
  for (const c of legal.minimumWages ?? []) classes.append(el('div', { cls: 'row', 'data-class': c.classId, 'data-state': c.status }, el('span', { text: `${c.label} (${c.roles.join(', ')})` }), el('span', { text: `${money(c.monthlyMinor)} · ${t(c.status)}` })));
  box.append(el('h3', { text: t('minWageH') }), classes);
  const parts = el('div', { id: 'pl-particulars', cls: 'depts', 'data-state': legal.particulars?.status ?? 'not_confirmed' });
  const chosen = new Set(legal.particulars?.particulars ?? []);
  for (const p of legal.particulars?.catalogue ?? []) {
    const cb = el('input', { type: 'checkbox', id: `pl-part-${p.key}`, value: p.key }); cb.checked = chosen.has(p.key); cb.disabled = !may.legalSet;
    parts.append(el('label', { cls: 'row', for: `pl-part-${p.key}` }, el('span', { text: particularOf(p) }), cb));
  }
  box.append(el('h3', { text: `${t('particularsH')} · ${t(legal.particulars?.status ?? 'not_confirmed')}` }), parts);
  if (may.legalSet) {
    const pick = el('select', { id: 'pl-fig-key' });
    for (const f of legal.figures ?? []) pick.append(el('option', { value: f.key, text: figureLabel(f) }));
    box.append(el('div', { cls: 'actions' }, el('label', { for: 'pl-fig-key' }, el('span', { text: t('figure') }), pick), field('pl-fig-value', t('value'), { inputmode: 'numeric' }),
      field('pl-fig-source', t('source')), field('pl-fig-conf', t('confirmation')), btn('pl-fig-save', t('save'), 'check')), statusLine('pl-fig-status'));
    box.append(el('div', { cls: 'actions' }, field('pl-mw-id', t('classId')), field('pl-mw-label', t('classLabel')), field('pl-mw-roles', t('classRoles')), field('pl-mw-monthly', t('monthly'), { inputmode: 'decimal' }),
      field('pl-mw-source', t('source')), field('pl-mw-conf', t('confirmation')), btn('pl-mw-save', t('save'), 'check')), statusLine('pl-mw-status'));
    box.append(el('div', { cls: 'actions' }, field('pl-pt-source', t('source')), field('pl-pt-conf', t('confirmation')), btn('pl-pt-save', t('particularsSave'), 'check')), statusLine('pl-pt-status'));
  }
  return box;
}

// Keep what a person typed across a repaint (a language switch or an answer).
function keep(fn) { const typed = {}; for (const n of $('legal-figures').querySelectorAll('input:not([type=checkbox]), select')) typed[n.id] = n.value; fn(); for (const [id, v] of Object.entries(typed)) { const n = $(id); if (n !== null) n.value = v; } }

function paint() {
  $('title-text').textContent = t('legalPageH'); $('page-h').textContent = t('legalPageH'); $('lead').textContent = t('legalPageLead');
  $('whoami').textContent = window.payrollLegalData?.userId ?? '';
  $('lang').textContent = current === 'en' ? 'தமிழ்' : 'English';
  if (!may.named) { $('page-status').textContent = t('nobody'); return; }
  if (!may.legalRead) { $('page-status').textContent = t('cannotReadLegal'); return; }
  keep(() => { $('legal-figures').replaceChildren(legalNode()); wire(); });
}

async function loadLegal() {
  $('pl-legal-status').textContent = t('reading');
  const out = await session.legalSettings();
  legal = out.result === 'ok' ? out.value : null;
  paint(); if (out.result !== 'ok') say('pl-legal-status', out);
}

function wire() {
  const on = (id, f) => { const b = $(id); if (b !== null) b.addEventListener('click', f); };
  on('pl-fig-save', async () => { const out = await session.setFigure(val('pl-fig-key'), { value: val('pl-fig-value'), source: val('pl-fig-source'), confirmation: val('pl-fig-conf') }); if (out.result === 'ok') { legal = out.value; paint(); } say('pl-fig-status', out, t('saved')); });
  on('pl-mw-save', async () => { const out = await session.setMinimumWage({ classId: val('pl-mw-id'), label: val('pl-mw-label'), roles: val('pl-mw-roles'), monthlyRupees: val('pl-mw-monthly'), source: val('pl-mw-source'), confirmation: val('pl-mw-conf') }); if (out.result === 'ok') { legal = out.value; paint(); } say('pl-mw-status', out, t('saved')); });
  on('pl-pt-save', async () => {
    const list = [...$('legal-figures').querySelectorAll('#pl-particulars input[type=checkbox]')].filter((c) => c.checked).map((c) => c.value);
    const out = await session.setParticulars(list, { source: val('pl-pt-source'), confirmation: val('pl-pt-conf') }); if (out.result === 'ok') { legal = out.value; paint(); } say('pl-pt-status', out, t('saved'));
  });
}

// The language toggle works even when the page's words could not load (the page still switches, and says what it can).
$('lang').addEventListener('click', () => { current = current === 'en' ? 'ta' : 'en'; document.documentElement.lang = current; if (api !== null) paint(); else $('lang').textContent = current === 'en' ? 'தமிழ்' : 'English'; });
if (api !== null) {
  if (may.named && may.legalRead) $('legal-figures').hidden = false;
  paint();
  if (may.named && may.legalRead) void loadLegal();
}
