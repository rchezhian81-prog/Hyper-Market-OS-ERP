// Waste & write-off review — the view layer. Every rule lives in the TESTED session model
// (apps/web-erp/src/waste-review-session.ts), attached as window.wasteSession, built on packages/ui + the
// tested packages/waste loss-type vocabulary. This file only draws what the session hands it: the day's
// losses, the material ones (which needed a second approval) first, each with a status that is never a bare
// colour (an icon + a word ride with it), the value, and whether evidence is on file. Read-only — nothing
// here records a write-off. No prompt/confirm/alert.

const el = (id) => document.getElementById(id);
// U5 · G17: the chrome's shared parts (window.sreOffice) may load after this page — each part is drawn once it is there,
// and the page keeps its words meanwhile. States are the chrome's chips and state boxes, never a ✓/⚠ character.
const sreO = () => window.sreOffice ?? null;
const onChrome = (fn) => { if (!window.sreOffice) document.addEventListener('sre:chrome', fn, { once: true }); };
/** The chrome's state kind for a screen state's tone: an error is an error, a doubt is "not known", the rest is "nothing yet". */
const stateKindOf = (tone) => (tone === 'error' ? 'error' : tone === 'degraded' ? 'unknown' : 'empty');
/** A state as the chrome's chip (the tone's shape and the words) — never a ✓/⚠ character; the words alone until the chrome is there. */
function fillStatus(holder, tone, label) { const o = sreO(); holder.replaceChildren(o ? o.chip(tone, label) : label); }
/** The screen's one state box — the chrome's state part with the page's own words. */
function paintState(host, screenState) {
  const o = sreO(); host.dataset.tone = screenState.tone;
  host.setAttribute('aria-label', screenState.announcement || screenState.label);
  if (!o) { host.textContent = screenState.label; return; }
  const box = o.state(host, stateKindOf(screenState.tone), { title: screenState.label, detail: '' });
  const strong = box.querySelector('strong'); if (strong) strong.id = 'state-text';
}
let lang = 'en';

/** A stand-in with the same surface as the bundled session, so the shell always opens (and says so). */
function sampleSession() {
  const CHROME = {
    en: { title: 'Waste & write-off', lead: 'Sample losses. Connect the store computer to see your own.', langName: 'தமிழ்',
      attentionCount: 'needed approval', allClear: 'No material losses — nothing needed a second approval.', totalLoss: 'Total loss recorded',
      sampleData: 'Sample data — this is not your shop.', nobodyNamed: '' },
    ta: { title: 'வீணானவை மற்றும் தள்ளுபடி', lead: 'மாதிரி இழப்புகள். உங்கள் சொந்தவற்றைப் பார்க்க கடை கணினியை இணைக்கவும்.', langName: 'English',
      attentionCount: 'ஒப்புதல் தேவைப்பட்டது', allClear: 'பெரிய இழப்புகள் இல்லை.', totalLoss: 'பதிவான மொத்த இழப்பு',
      sampleData: 'மாதிரித் தகவல் — இது உங்கள் கடை அல்ல.', nobodyNamed: '' },
  };
  const row = (productId, tone, icon, statusLabel, quantity, value, needsAttention, evidenceLabel) => ({
    id: productId, productId, status: { tone, icon, label: statusLabel, announcement: `${productId}: ${statusLabel}`, needsAttention },
    needsAttention, quantity, value, neededApproval: needsAttention, hasEvidence: needsAttention, evidenceLabel,
  });
  const rows = (l) => l === 'ta'
    ? [row('அரிசி 5kg', 'error', '✖', 'சேதம்', '4', '₹2,400.00', true, 'ஆதாரம் உள்ளது'),
       row('பால்', 'degraded', '⌛', 'காலாவதி', '6', '₹300.00', false, 'ஆதாரம் இல்லை')]
    : [row('Rice 5kg', 'error', '✖', 'Damage', '4', '₹2,400.00', true, 'Evidence on file'),
       row('Milk', 'degraded', '⌛', 'Expired', '6', '₹300.00', false, 'No evidence')];
  return {
    text: (l, key) => CHROME[l]?.[key] ?? CHROME.en[key] ?? key,
    view: (l) => {
      const r = rows(l);
      return { screenState: { tone: 'ok', icon: '✓', label: '', announcement: '', needsAttention: false },
        rows: r, attentionCount: r.filter((x) => x.needsAttention).length, total: r.length, totalValue: '₹2,700.00', nobodyNamed: false };
    },
  };
}

const real = window.wasteSession;
const session = real ?? sampleSession();
const t = (key) => session.text(lang, key);
let attentionOnly = false;
const VIEW_WORDS = { en: { filterAll: 'Show all', filterAttention: 'Only the material ones' }, ta: { filterAll: 'அனைத்தையும் காட்டு', filterAttention: 'பெரியவை மட்டும்' } };
const vw = (key) => VIEW_WORDS[lang]?.[key] ?? VIEW_WORDS.en[key] ?? key;

function rowNode(r) {
  const li = document.createElement('li');
  li.className = `row tone-${r.status.tone}`;

  const head = document.createElement('div');
  head.className = 'head';
  const prod = document.createElement('span'); prod.className = 'prod'; prod.textContent = r.productId;
  const val = document.createElement('span'); val.className = 'val'; val.textContent = r.value;
  head.append(prod, val);
  li.append(head);

  const status = document.createElement('div');
  status.className = 'status';
  fillStatus(status, r.status.tone, r.status.label);
  status.setAttribute('aria-label', r.status.announcement || r.status.label);
  li.append(status);

  const meta = document.createElement('div');
  meta.className = 'meta';
  const q = document.createElement('span'); q.textContent = r.quantity; meta.append(q);
  if (r.raisedBy) { const b = document.createElement('span'); b.textContent = r.raisedBy; meta.append(b); }
  li.append(meta);

  const badges = document.createElement('div');
  badges.className = 'badges';
  if (r.neededApproval) { const b = document.createElement('b'); b.className = 'warn'; b.textContent = t('neededApproval'); badges.append(b); }
  const ev = document.createElement('b'); ev.className = r.hasEvidence ? '' : 'muted'; ev.textContent = r.evidenceLabel; badges.append(ev);
  if (badges.childNodes.length > 0) li.append(badges);

  return li;
}

function paint() {
  const view = session.view(lang);

  el('title').textContent = t('title');
  el('lead').textContent = t('lead');
  el('whoami').textContent = window.wasteData?.userId ?? '';
  el('lang').textContent = t('langName');
  el('filter').textContent = attentionOnly ? vw('filterAll') : vw('filterAttention');
  el('filter').setAttribute('aria-pressed', attentionOnly ? 'true' : 'false');

  // Round A (P-08): the session words the line — "nothing recorded yet" or "not given" for an empty page, never "all clear".
  el('attention-count').textContent = typeof view.summaryLine === 'string' ? view.summaryLine
    : view.total === 0 ? '' : view.attentionCount === 0 ? t('allClear') : `${view.attentionCount} ${t('attentionCount')}`;
  el('total').innerHTML = '';
  el('total').append(document.createTextNode(`${t('totalLoss')}: `));
  const b = document.createElement('b'); b.textContent = view.totalValue; el('total').append(b);

  const nobody = el('nobody');
  nobody.hidden = !view.nobodyNamed;
  nobody.textContent = view.nobodyNamed ? t('nobodyNamed') : '';

  const shown = attentionOnly ? view.rows.filter((r) => r.needsAttention) : view.rows;
  el('rows').replaceChildren(...shown.map(rowNode));

  const state = el('state');
  if (shown.length === 0) {
    state.hidden = false;
    paintState(state, view.screenState);
  } else {
    state.hidden = true;
  }
}

el('lang').addEventListener('click', () => { lang = lang === 'en' ? 'ta' : 'en'; document.documentElement.lang = lang; paint(); });
el('filter').addEventListener('click', () => { attentionOnly = !attentionOnly; paint(); });

el('sample').hidden = real !== undefined;
el('sample').textContent = t('sampleData');
paint();
onChrome(() => paint());

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    /* the screen still opens; it just will not be there without a network */
  });
}
