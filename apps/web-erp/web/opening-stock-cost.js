// Opening stock cost — the view layer (OB-960, owner 8 Dec 2026, in writing: "1 B" · D-184). Every word and every request
// live in the TESTED session model (apps/web-erp/src/opening-stock-cost-session.ts, window.openingCostSession); this file
// draws what it is told on the shared office parts (window.sreOffice: the list with its Excel download, U5, and the confirm
// sheet, OB-698) and sends a person's click through it, then reads head office again.

const $ = (id) => document.getElementById(id);
const session = window.openingCostSession ?? null;
let lang = 'en';
const t = (k) => (session === null ? k : session.words(lang, k));
const both = (k) => (session === null ? { en: k, ta: k } : { en: session.words('en', k), ta: session.words('ta', k) });
const office = () => (window.sreOffice && typeof window.sreOffice.table === 'function' ? window.sreOffice : null);
const money = (m) => `₹${(m / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const person = (id) => { const o = window.sreOffice; const n = o && typeof o.nameOf === 'function' ? o.nameOf('person', id) : null; return n && n !== id ? n : id; };
const qty = (r) => (r.uom === 'kg' ? `${(r.quantityMinor / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg` : String(r.quantityMinor));

let data = null; // { rows, done } | 'lost_link' | 'refused'
let announced = null; // the last outcome, kept on the status line until the person acts again

function say(out) {
  announced = out;
  const good = out.kind === 'proposed' || out.kind === 'approved' || out.kind === 'refused_done';
  $('status').className = `status ${good ? 'good' : 'err'}`;
  $('status').textContent = session.outcomeWords(lang, out);
}
async function confirmFirst(spec) {
  const o = window.sreOffice;
  if (!o || typeof o.confirm !== 'function') return 'unavailable';
  const answer = await o.confirm(spec);
  return answer && answer.ok === true ? answer : null;
}
const sheetLine = (r, cost, approving) => ({ en: session.confirmWords('en', r, r.name, cost, approving), ta: session.confirmWords('ta', r, r.name, cost, approving) });

async function typeTheCost(r, input) {
  const typed = input.value;
  // The session's own check first: nothing is sent and no sheet is opened for 0, a word or a blank.
  const probe = session.check(typed);
  if (probe !== null) { say(probe); return; }
  const cost = session.paiseOf(typed);
  const answer = await confirmFirst({ title: both('sheetType'), detail: sheetLine(r, cost, false), confirmLabel: both('confirmType'), tone: 'primary' });
  if (answer === 'unavailable') { $('status').className = 'status err'; $('status').textContent = t('confirmUnavailable'); return; }
  if (answer === null) return;
  say(await session.propose(r, typed));
  await load();
}

async function decide(r, decision) {
  const approving = decision === 'approve';
  const spec = {
    title: both(approving ? 'sheetApprove' : 'sheetRefuse'), detail: sheetLine(r, r.costMinor, approving),
    confirmLabel: both(approving ? 'confirmApprove' : 'confirmRefuse'), tone: approving ? 'primary' : 'danger',
    reason: { label: both(approving ? 'approverWhy' : 'reasonLabel'), required: !approving },
  };
  const answer = await confirmFirst(spec);
  if (answer === 'unavailable') { $('status').className = 'status err'; $('status').textContent = t('confirmUnavailable'); return; }
  if (answer === null) return;
  say(await session.decide(r.proposalId, decision, answer.reason ?? ''));
  await load();
}

function stateText(r) {
  if (r.state === 'waiting') return `${session.stateWords(lang, 'waiting')} · ${money(r.costMinor)} ${t('each')} · ${t('typedBy')} ${person(r.proposedBy)}`;
  if (r.state === 'refused') return `${session.stateWords(lang, 'refused')} · ${money(r.costMinor)} ${t('refusedBy')} ${person(r.refusedBy)}: “${r.reason}”`;
  return session.stateWords(lang, 'not_typed');
}

function actionCell(r) {
  const box = document.createElement('div'); box.className = 'inline';
  if (!session.may) { const s = document.createElement('span'); s.className = 'meta'; s.textContent = t('notPermitted'); box.append(s); return box; }
  if (r.state === 'waiting') {
    if (r.byYou) { const s = document.createElement('span'); s.className = 'meta'; s.textContent = t('yourOwn'); box.append(s); return box; }
    const yes = document.createElement('button'); yes.type = 'button'; yes.className = 'sre-btn sre-btn-primary'; yes.textContent = t('approve'); yes.dataset.act = 'approve';
    const no = document.createElement('button'); no.type = 'button'; no.className = 'sre-btn sre-btn-quiet'; no.textContent = t('refuse'); no.dataset.act = 'refuse';
    yes.addEventListener('click', () => { void decide(r, 'approve'); });
    no.addEventListener('click', () => { void decide(r, 'refuse'); });
    box.append(yes, no);
    return box;
  }
  const input = document.createElement('input');
  input.className = 'sre-input oc-cost'; input.inputMode = 'decimal'; input.autocomplete = 'off'; input.placeholder = '0.00';
  input.setAttribute('aria-label', `${t('costLabel')}: ${r.name}`);
  const go = document.createElement('button'); go.type = 'button'; go.className = 'sre-btn'; go.textContent = t('type'); go.dataset.act = 'type';
  go.addEventListener('click', () => { void typeTheCost(r, input); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); void typeTheCost(r, input); } });
  box.append(input, go);
  return box;
}

function paintList() {
  const o = office();
  const host = $('list'); const doneHost = $('done');
  if (session === null || session.nobody) { host.replaceChildren(); doneHost.replaceChildren(); return; }
  if (data === null) { host.replaceChildren(); if (o !== null) o.state(host, 'loading', { title: t('loading') }); return; }
  if (data === 'lost_link' || data === 'refused') {
    host.replaceChildren(); doneHost.replaceChildren();
    $('status').className = 'status err'; $('status').textContent = data === 'lost_link' ? t('lost') : session.outcomeWords(lang, { kind: 'not_permitted' });
    return;
  }
  if (o === null) return;
  if (announced !== null) say(announced);
  o.table(host, {
    id: 'opening-cost', label: both('listHeading'), rows: data.rows, pageSize: 25, sortable: true,
    rowKey: (r) => r.key, rowData: (r) => ({ line: r.key, state: r.state, product: r.productId }),
    columns: [
      { key: 'name', label: both('item'), sort: 'text', value: (r) => (r.name === r.productId ? r.productId : `${r.name} (${r.productId})`) },
      { key: 'receiptNumber', label: both('receipt'), sort: 'text' },
      { key: 'quantityMinor', label: both('quantity'), align: 'end', sort: 'number', value: (r) => qty(r) },
      { key: 'cost', label: both('cost'), sort: false, value: () => t('costNotKnown') },
      { key: 'state', label: both('state'), sort: 'text', value: (r) => stateText(r), render: (r) => {
        const wrap = document.createElement('span'); wrap.className = 'sre-chips';
        wrap.append(o.recordChip(r.state === 'waiting' ? 'pending' : r.state === 'refused' ? 'refused' : 'draft', stateText(r)));
        return wrap;
      } },
      { key: 'action', label: both('action'), sort: false, value: () => '', render: (r) => actionCell(r) },
    ],
    empty: { title: t('empty') },
  });
  o.table(doneHost, {
    id: 'opening-cost-done', label: both('doneHeading'), rows: data.done, pageSize: 25, sortable: true,
    rowKey: (d) => d.key, rowData: (d) => ({ line: d.key }),
    columns: [
      { key: 'name', label: both('item'), sort: 'text', value: (d) => (d.name === d.productId ? d.productId : `${d.name} (${d.productId})`) },
      { key: 'receiptNumber', label: both('receipt'), sort: 'text' },
      { key: 'quantityMinor', label: both('quantity'), align: 'end', sort: 'number', value: (d) => qty(d) },
      { key: 'costMinor', label: both('cost'), align: 'end', sort: 'number', value: (d) => `${money(d.costMinor)} ${t('each')}` },
      { key: 'valueMinor', label: both('value'), align: 'end', sort: 'number', value: (d) => money(d.valueMinor) },
      { key: 'who', label: both('state'), sort: 'text', value: (d) => `${t('typedBy')} ${person(d.proposedBy)} · ${t('approvedBy')} ${person(d.approvedBy)}` },
    ],
    empty: { title: t('doneEmpty') },
  });
}

async function load() {
  if (session === null || session.nobody) return;
  data = await session.load();
  paintList();
}

function paintWords() {
  document.title = `SRE ${t('heading')}`;
  for (const [id, k] of [['who', 'heading'], ['page-h', 'heading'], ['lede', 'lede'], ['cost-help', 'costHelp'], ['list-h', 'listHeading'], ['done-h', 'doneHeading']]) {
    const el = $(id); if (el) el.textContent = t(k);
  }
  const nobody = $('nobody');
  nobody.hidden = !(session === null || session.nobody);
  nobody.textContent = t('nobody');
}

if (session !== null) {
  $('lang').addEventListener('click', () => { lang = lang === 'en' ? 'ta' : 'en'; document.documentElement.lang = lang; paintWords(); paintList(); });
}
paintWords();
document.addEventListener('sre:chrome', () => { paintList(); void load(); }, { once: true });

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    // No offline copy this time; the screen still works online.
  });
}
