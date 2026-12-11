// Store setup — the view layer. Every RULE lives in tested code: the read model
// (apps/web-erp/src/setup-session.ts, window.setupSession) and the editing logic
// (apps/web-erp/src/setup-editing.ts, window.setupEditing). This file only renders and wires.
//
// A retailer edits and saves its own configuration from this one page. Each field validates as the
// engine would, saves against its version (so a stale save is refused, not silently overwritten),
// queues offline, and shows loading / saved / queued / failed / conflict. Completeness recomputes
// after a save. No setup value is a secret; none is logged. No prompt/confirm/alert.

// OB-607: a moment is shown at the SHOP's clock (its zone, as the store computer told the page) — never this device's.
const shopWhen = (value) => window.sreShopDay?.dateTimeOf(value) ?? '';
const el = (id) => document.getElementById(id);

const WORDS = {
  en: {
    title: 'Store setup',
    sampleData: 'Sample data — this is not your shop.',
    ready: 'Setup is complete — the store can open.',
    notReady: 'Almost there — a few settings are still needed before the store can open.',
    progress: 'settings chosen; the rest run on safe defaults',
    stillNeeded: 'Still needed to open:',
    give_now: 'Set these for your store',
    check_default: 'These have safe defaults — change only if you want',
    already_set: 'Already decided',
    // D-200 · OB-975: the setup in four steps
    stepNow: '1 · Set these for your store', stepDefaults: '2 · Safe defaults', stepDecided: '3 · Already decided', stepNumbers: '4 · Bill numbers and till prefixes',
    yourChoice: 'your choice',
    usingDefault: 'default',
    needed: 'needed to open',
    now: 'Now',
    none: '(none)',
    on: 'on',
    off: 'off',
    save: 'Save',
    saving: 'Saving…',
    saved: 'Saved ✓',
    queued: 'Saved here — it will sync when the line is back.',
    failed: 'Could not save:',
    notAccepted: 'Not accepted:',
    retry: 'Try again',
    conflict: 'Someone changed this since you opened the page.',
    reload: 'Reload',
    unsaved: 'Unsaved change',
    unsavedWarn: 'You have unsaved changes. Leave the page and lose them?',
    changedBy: 'last set by',
    readOnly: 'You are viewing this — an administrator can change it.',
    noSetup: 'This screen has not been told this store’s setup yet.',
  },
  ta: {
    title: 'கடை அமைப்பு',
    sampleData: 'மாதிரித் தகவல் — இது உங்கள் கடை அல்ல.',
    ready: 'அமைப்பு முடிந்தது — கடையைத் திறக்கலாம்.',
    notReady: 'கிட்டத்தட்ட முடிந்துவிட்டது — கடையைத் திறக்க முன் சில அமைப்புகள் தேவை.',
    progress: 'அமைப்புகள் தேர்ந்தெடுக்கப்பட்டன; மற்றவை பாதுகாப்பான இயல்புநிலையில் இயங்கும்',
    stillNeeded: 'திறக்கத் தேவையானவை:',
    give_now: 'உங்கள் கடைக்கு இவற்றை அமைக்கவும்',
    check_default: 'இவற்றுக்குப் பாதுகாப்பான இயல்புநிலை உள்ளது — விரும்பினால் மட்டும் மாற்றவும்',
    already_set: 'ஏற்கனவே முடிவு செய்யப்பட்டது',
    stepNow: '1 · உங்கள் கடைக்கு இவற்றை அமையுங்கள்', stepDefaults: '2 · பாதுகாப்பான இயல்பு மதிப்புகள்', stepDecided: '3 · ஏற்கனவே முடிவு செய்யப்பட்டவை', stepNumbers: '4 · பில் எண்களும் கல்லா முன்னொட்டுகளும்',
    yourChoice: 'உங்கள் தேர்வு',
    usingDefault: 'இயல்புநிலை',
    needed: 'திறக்கத் தேவை',
    now: 'இப்போது',
    none: '(எதுவும் இல்லை)',
    on: 'இயக்கம்',
    off: 'அணைப்பு',
    save: 'சேமி',
    saving: 'சேமிக்கிறது…',
    saved: 'சேமிக்கப்பட்டது ✓',
    queued: 'இங்கே சேமிக்கப்பட்டது — இணைப்பு வந்தவுடன் ஒத்திசைக்கும்.',
    failed: 'சேமிக்க முடியவில்லை:',
    notAccepted: 'ஏற்கப்படவில்லை:',
    retry: 'மீண்டும் முயற்சி',
    conflict: 'நீங்கள் பக்கத்தைத் திறந்த பிறகு யாரோ இதை மாற்றியுள்ளனர்.',
    reload: 'மீண்டும் ஏற்று',
    unsaved: 'சேமிக்கப்படாத மாற்றம்',
    unsavedWarn: 'சேமிக்கப்படாத மாற்றங்கள் உள்ளன. பக்கத்தை விட்டு அவற்றை இழக்கவா?',
    changedBy: 'கடைசியாக அமைத்தவர்',
    readOnly: 'நீங்கள் இதைப் பார்க்கிறீர்கள் — ஒரு நிர்வாகி இதை மாற்றலாம்.',
    noSetup: 'இந்தக் கடையின் அமைப்பு இந்தத் திரைக்கு இன்னும் சொல்லப்படவில்லை.',
  },
};
let lang = 'en';
// D-174: the page reads head office before it draws (below), so its language switch is wired HERE, first — the chrome
// presses it as the page opens to show the language last chosen on this device (OB-855), and a switch wired only after
// head office answered missed that press and opened in English. Until the page is drawn a press only records the language;
// the first paint then uses it.
let drawn = false;
el('lang').addEventListener('click', () => {
  lang = lang === 'en' ? 'ta' : 'en';
  document.documentElement.lang = lang;
  if (liveKit !== null && !drawn) el('live-state').textContent = liveWords().reading;
  if (!drawn) return;
  paintChrome();
  paintLiveState();
});
const t = (key) => WORDS[lang][key] ?? WORDS.en[key];
// U3 (OB-699): a setup question is the product's own word — head office carries it in both languages; the Tamil shows on a Tamil screen.
const questionWords = (item) => (lang === 'ta' && typeof item.questionTa === 'string' && item.questionTa !== '' ? item.questionTa : item.question);

function readable(value) {
  if (Array.isArray(value)) return value.length === 0 ? t('none') : value.join(', ');
  if (typeof value === 'boolean') return value ? t('on') : t('off');
  return String(value);
}

function sampleSession() {
  return {
    headline: () => ({
      complete: false, answered: 0, total: 2, progressBp: 0,
      blocking: [{ key: 'tax.default_bps', question: 'What default GST rate applies until a category sets its own?' }],
      sentence: '',
    }),
    groups: () => [
      {
        group: 'give_now',
        items: [
          { key: 'tax.default_bps', label: 'Default GST rate', question: 'What default GST rate applies until a category sets its own?', required: true, state: 'blocking', value: 0, isDefault: true, version: 0 },
          { key: 'trading_day.cutoff', label: 'Trading-day cut-off', question: 'When does one trading day end and the next begin?', required: false, state: 'using_default', value: '00:00', isDefault: true, version: 0 },
        ],
      },
    ],
    canEdit: () => false,
  };
}

// OB-380: served by the store computer, the setup is head office's — read live before anything is drawn, never a sample.
const liveKit = window.setupSession === undefined ? (window.setupLive ?? null) : null;
const liveWords = () => (liveKit === null ? {} : liveKit.words[document.documentElement.lang === 'ta' ? 'ta' : 'en']);
if (liveKit !== null) { el('live-state').hidden = false; el('live-state').textContent = liveWords().reading; }
const liveLoad = liveKit === null ? null : await liveKit.load();
if (liveLoad !== null && liveLoad.ok) {
  window.setupData = liveLoad.data;
  window.setupSession = liveLoad.session;
  window.setupEditing = liveLoad.editing;
  if (liveLoad.prefixes !== null) window.receiptPrefixSession = liveLoad.prefixes;
}
const headOfficeDown = liveLoad !== null && !liveLoad.ok;
function paintLiveState() {
  if (liveLoad === null) return;
  const w = liveWords();
  el('live-state').hidden = liveLoad.ok;
  el('live-state').textContent = liveLoad.ok ? '' : liveLoad.why === 'refused' ? `${w.refused} ${liveLoad.detail ?? ''}`.trim() : w[liveLoad.why];
  // Nothing of the setup is drawn when head office did not answer: no sample, no defaults read as the shop's own.
  // (style, not the hidden attribute: the headline's own display rule would otherwise win over [hidden].)
  for (const id of ['headline', 'blocking', 'tabs', 'groups', 'view-numbers', 'change-note']) if (headOfficeDown) { el(id).hidden = true; el(id).style.display = 'none'; }
}

const editing = window.setupEditing || null;
let session = window.setupSession || sampleSession();
const canEdit = Boolean(editing) && session.canEdit();

function emptyLine(text) {
  const p = document.createElement('p');
  p.className = 'empty';
  p.textContent = text;
  return p;
}

// ── Per-field editing ─────────────────────────────────────────────────────────

function rawOf(control, kind) {
  return kind === 'toggle' ? control.checked : control.value;
}

function initialValue(control, kind, value) {
  if (kind === 'toggle') control.checked = value === true;
  else if (kind === 'list') control.value = Array.isArray(value) ? value.join('\n') : '';
  else control.value = String(value);
}

function makeControl(item) {
  const spec = editing.editorFor(item.key);
  let control;
  if (spec.kind === 'select') {
    control = document.createElement('select');
    for (const opt of spec.options || []) {
      const o = document.createElement('option');
      o.value = opt.id;
      o.textContent = opt.label;
      control.append(o);
    }
  } else if (spec.kind === 'list') {
    control = document.createElement('textarea');
    control.rows = 2;
  } else if (spec.kind === 'toggle') {
    control = document.createElement('input');
    control.type = 'checkbox';
    control.className = 'toggle';
  } else {
    control = document.createElement('input');
    control.type = spec.kind === 'number' || spec.kind === 'decimal' ? 'number'
      : spec.kind === 'time' ? 'time' : 'text';
    if (spec.kind === 'decimal') control.step = 'any';
    // The catalogue's declared range (the same numbers the engine's rule checks) bounds the number editor.
    if (spec.min !== undefined) control.min = String(spec.min);
    if (spec.max !== undefined) control.max = String(spec.max);
    if (spec.step !== undefined) control.step = String(spec.step);
  }
  control.id = `f-${item.key}`;
  control.setAttribute('aria-labelledby', `q-${item.key}`);
  initialValue(control, spec.kind, item.value);
  return { control, kind: spec.kind };
}

function paintField(key) {
  const fs = editing.controller.state(key);
  const msg = el(`m-${key}`);
  const saveBtn = el(`s-${key}`);
  const retryBtn = el(`r-${key}`);
  if (!msg || !saveBtn) return;

  msg.className = 'fieldmsg';
  retryBtn.hidden = true;
  if (fs.error) {
    // The engine's own words, introduced in the reader's language.
    msg.textContent = `${t('notAccepted')} ${fs.error}`;
    msg.classList.add('bad');
  } else if (fs.status === 'saving') {
    msg.textContent = t('saving');
  } else if (fs.status === 'saved') {
    msg.textContent = t('saved');
    msg.classList.add('good');
  } else if (fs.status === 'queued') {
    msg.textContent = t('queued');
    msg.classList.add('good');
  } else if (fs.status === 'failed') {
    msg.textContent = `${t('failed')} ${fs.message || ''}`;
    msg.classList.add('bad');
    retryBtn.hidden = false;
    retryBtn.textContent = t('retry');
  } else if (fs.status === 'conflict') {
    msg.textContent = t('conflict');
    msg.classList.add('bad');
    retryBtn.hidden = false;
    retryBtn.textContent = t('reload');
  } else if (fs.dirty) {
    msg.textContent = t('unsaved');
  } else {
    msg.textContent = '';
  }
  // Save is possible only for a clean, changed, not-in-flight draft.
  saveBtn.disabled = fs.status === 'saving' || !fs.dirty || Boolean(fs.error);
  whyDisabled(saveBtn, fs.status === 'saving' ? { en: 'Saving…', ta: 'சேமிக்கிறது…' } : fs.error ? { en: 'Fix the refused value first.', ta: 'மறுக்கப்பட்ட மதிப்பை முதலில் சரிசெய்யவும்.' } : !fs.dirty ? { en: 'Nothing changed yet.', ta: 'இன்னும் எதுவும் மாறவில்லை.' } : '');
  saveBtn.textContent = t('save');
}

function onSave(key) {
  const begun = editing.controller.beginSave(key);
  paintField(key);
  if (!begun.ok) return;
  editing.save(key, begun.value, begun.ifVersion).then((result) => {
    editing.controller.onResult(key, result);
    paintField(key);
    if (result.kind === 'saved' || result.kind === 'queued') {
      editing.reload().then((fresh) => {
        if (fresh) updateReadouts(editing.present(fresh));
      });
    }
  });
}

function onRetry(key) {
  const fs = editing.controller.state(key);
  editing.controller.retry(key);
  if (fs.status === 'conflict') {
    editing.reload().then((fresh) => {
      if (fresh) { session = editing.present(fresh); render(); }
    });
  } else {
    paintField(key);
  }
}

// ── Rendering ──────────────────────────────────────────────────────────────────

function renderHeadline(h) {
  const box = el('headline');
  box.className = `headline ${h.complete ? 'good' : 'warn'}`;
  el('headline-text').textContent = h.complete ? t('ready') : t('notReady');
  el('headline-sub').textContent = `${h.answered} / ${h.total} ${t('progress')}`;
  el('bar-fill').style.width = `${Math.round(h.progressBp / 100)}%`;

  const blocking = el('blocking');
  if (h.blocking.length === 0) {
    blocking.hidden = true;
    el('blocking-list').replaceChildren();
  } else {
    blocking.hidden = false;
    el('blocking-title').textContent = t('stillNeeded');
    el('blocking-list').replaceChildren(...h.blocking.map((b) => {
      const li = document.createElement('li');
      li.textContent = questionWords(b);
      return li;
    }));
  }
}

/** Update the headline, block list and each row's read-outs after a save — without dropping editors. */
function updateReadouts(freshSession) {
  renderHeadline(freshSession.headline());
  for (const group of freshSession.groups()) {
    for (const item of group.items) {
      const valueEl = el(`v-${item.key}`);
      const tagEl = el(`t-${item.key}`);
      if (valueEl) valueEl.textContent = `${t('now')}: ${readable(item.value)}`;
      if (tagEl) tagEl.textContent = item.state === 'blocking' ? t('needed') : item.isDefault ? t('usingDefault') : t('yourChoice');
    }
  }
}

function itemRow(item) {
  const row = document.createElement('div');
  const kind = item.state === 'blocking' ? 'blocked' : item.isDefault ? 'default' : 'answered';
  row.className = `row ${kind}`;

  const what = document.createElement('div');
  what.className = 'what';
  const question = document.createElement('strong');
  question.id = `q-${item.key}`;
  question.textContent = questionWords(item);
  const value = document.createElement('small');
  value.id = `v-${item.key}`;
  value.textContent = `${t('now')}: ${readable(item.value)}`;
  what.append(question, value);
  if (item.changedBy) {
    const audit = document.createElement('small');
    audit.textContent = `${t('changedBy')} ${item.changedBy}${item.changedAt ? ` · ${shopWhen(item.changedAt)}` : ''}`;
    what.append(audit);
  }

  const side = document.createElement('div');
  side.className = 'side';
  // U5 · G13: the setting's state as the chrome's chip — needed to open (error), the default (idle), your choice (ok)
  const tagWords = item.state === 'blocking' ? t('needed') : item.isDefault ? t('usingDefault') : t('yourChoice');
  const tagTone = item.state === 'blocking' ? 'error' : item.isDefault ? 'idle' : 'ok';
  const o = window.sreOffice;
  const tag = o && typeof o.chip === 'function' ? o.chip(tagTone, tagWords) : document.createElement('span');
  if (!tag.classList.contains('sre-chip')) { tag.className = 'sre-chip'; tag.dataset.tone = tagTone; tag.textContent = tagWords; }
  tag.id = `t-${item.key}`;
  side.append(tag);

  if (canEdit) {
    editing.controller.seed(item.key, item.version);
    const { control, kind: editorKind } = makeControl(item);
    const edit = document.createElement('div');
    edit.className = 'edit';

    const saveBtn = document.createElement('button');
    saveBtn.id = `s-${item.key}`;
    saveBtn.type = 'button';
    saveBtn.className = 'primary sre-btn sre-btn-primary';
    saveBtn.textContent = t('save');
    saveBtn.disabled = true;

    const retryBtn = document.createElement('button'); retryBtn.classList.add('sre-btn');
    retryBtn.id = `r-${item.key}`;
    retryBtn.type = 'button';
    retryBtn.hidden = true;

    const msg = document.createElement('small');
    msg.id = `m-${item.key}`;
    msg.className = 'fieldmsg';
    msg.setAttribute('role', 'status');
    msg.setAttribute('aria-live', 'polite');

    const onInput = () => { editing.controller.edit(item.key, rawOf(control, editorKind)); paintField(item.key); };
    control.addEventListener('input', onInput);
    control.addEventListener('change', onInput);
    if (editorKind !== 'list' && editorKind !== 'toggle') {
      control.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); onSave(item.key); } });
    }
    saveBtn.addEventListener('click', () => onSave(item.key));
    retryBtn.addEventListener('click', () => onRetry(item.key));

    edit.append(control, saveBtn, retryBtn, msg);
    what.append(edit);
  } else {
    const ro = document.createElement('small');
    ro.className = 'fieldmsg';
    ro.textContent = t('readOnly');
    what.append(ro);
  }

  row.append(what, side);
  return row;
}

function render() {
  renderHeadline(session.headline());
  const groups = session.groups();
  // D-200 · OB-975: each group is a step of its own (the shared tab tiles); a step with nothing in it is left out.
  const STEP = { give_now: ['now', 'stepNow'], check_default: ['defaults', 'stepDefaults'], already_set: ['decided', 'stepDecided'] };
  for (const [step, words] of Object.values(STEP)) { el(`view-${step}`).replaceChildren(); el(`tab-${step}`).textContent = t(words); el(`tab-${step}`).hidden = true; }
  el('tab-numbers').textContent = t('stepNumbers');
  if (groups.length === 0) { el('view-now').append(emptyLine(t('noSetup'))); el('tab-now').hidden = false; }
  for (const group of groups) {
    const [step] = STEP[group.group] ?? ['now'];
    const wrap = document.createElement('section');
    const heading = document.createElement('h3');
    heading.textContent = t(group.group);
    wrap.append(heading);
    for (const item of group.items) wrap.append(itemRow(item));
    el(`view-${step}`).append(wrap);
    el(`tab-${step}`).hidden = false;
  }
  // the step on show is never one left out: the first step that has something takes its place
  const current = document.querySelector('#tabs button[aria-current="page"]');
  if (current !== null && current.hidden) document.querySelector('#tabs button:not([hidden])')?.click();
  // Repaint any field state (e.g. after a language switch re-render).
  if (canEdit) for (const group of groups) for (const item of group.items) paintField(item.key);
}

// ── Till bill-number prefixes (OB-81) ─────────────────────────────────────────────────────────────────────────
// Every rule is in apps/web-erp/src/receipt-prefix-session.ts (window.receiptPrefixSession); head office judges each issue.

const prefixes = window.receiptPrefixSession || null;
const pw = (key) => (prefixes ? prefixes.words(lang)[key] : '');
const rowKey = (r) => `${r.storeId}__${r.tillId}${r.financialYear ? `__${r.financialYear}` : ''}`;

function prefixMessage(msgEl, text, tone) {
  msgEl.textContent = text;
  msgEl.className = `fieldmsg${tone ? ` ${tone}` : ''}`;
}

/** Wire one prefix editor: check as typed (head office's rule), show the numbers it would make, save to head office. */
function wirePrefix(input, button, msgEl, target, done) {
  const paint = () => {
    const v = input.value;
    if (v === '') { prefixMessage(msgEl, '', ''); button.disabled = true; whyDisabled(button, { en: 'Type the prefix first.', ta: 'முதலில் முன்னொட்டைத் தட்டச்சு செய்யவும்.' }); return; }
    const why = prefixes.check(v);
    if (why) { prefixMessage(msgEl, `${pw('refused')} ${why}`, 'bad'); button.disabled = true; whyDisabled(button, `${pw('refused')} ${why}`); return; }
    prefixMessage(msgEl, `${pw('numbers')}: ${prefixes.preview(v)}`, '');
    button.disabled = false; whyDisabled(button, '');
  };
  input.addEventListener('input', paint);
  button.addEventListener('click', async () => {
    const { storeId, tillId, financialYear } = target();
    if (!storeId || !tillId) return;
    button.disabled = true;
    prefixMessage(msgEl, pw('saving'), '');
    // A2: a prefix FOR a financial year when one is chosen; '' is the till's one prefix for every year.
    const result = await prefixes.save(storeId, tillId, input.value, financialYear || undefined);
    if (result.kind === 'saved') {
      renderPrefixes();
      const m = el(`pm-${rowKey({ storeId, tillId, financialYear })}`);
      if (m) prefixMessage(m, pw('saved'), 'good');
      if (done) done();
      return;
    }
    prefixMessage(msgEl, `${result.kind === 'refused' ? pw('refused') : pw('failed')} ${result.words}`, 'bad');
    button.disabled = false;
  });
  paint();
}

function prefixRow(r) {
  const row = document.createElement('div');
  row.className = `row ${r.flagged ? 'flagged' : r.prefix ? 'answered' : 'default'}`;
  row.id = `pr-${rowKey(r)}`;
  const what = document.createElement('div');
  what.className = 'what';
  const title = document.createElement('strong');
  title.textContent = `${pw('store')} ${r.storeId} · ${pw('till')} ${r.tillId}${r.financialYear ? ` · ${pw('year')} ${r.financialYear}` : ''}`;
  const now = document.createElement('small');
  now.id = `pv-${rowKey(r)}`;
  now.textContent = r.prefix ? `${pw('prefix')}: ${r.prefix} — ${pw('numbers')} ${r.range}` : pw('none');
  what.append(title, now);
  if (r.setBy) {
    const who = document.createElement('small');
    who.textContent = `${pw('setBy')} ${r.setBy}${r.setAt ? ` · ${shopWhen(r.setAt)}` : ''}${r.earlier.length > 0 ? ` · ${pw('earlier')}: ${r.earlier.join(', ')}` : ''}`;
    what.append(who);
  }
  if (r.why) {
    const why = document.createElement('small');
    why.textContent = r.why;
    what.append(why);
  }
  if (prefixes.canEdit) {
    const edit = document.createElement('div');
    edit.className = 'edit';
    const input = document.createElement('input');
    input.type = 'text';
    input.id = `px-${rowKey(r)}`;
    input.maxLength = 16;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', `${pw('prefix')} ${r.storeId} ${r.tillId}`);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'primary sre-btn sre-btn-primary';
    button.id = `pb-${rowKey(r)}`;
    button.textContent = r.prefix ? pw('change') : pw('issue');
    const msg = document.createElement('small');
    msg.id = `pm-${rowKey(r)}`;
    msg.className = 'fieldmsg';
    msg.setAttribute('role', 'status');
    msg.setAttribute('aria-live', 'polite');
    edit.append(input, button, msg);
    what.append(edit);
    wirePrefix(input, button, msg, () => ({ storeId: r.storeId, tillId: r.tillId, financialYear: r.financialYear }));
  } else {
    const ro = document.createElement('small');
    ro.className = 'fieldmsg';
    ro.textContent = pw('readOnly');
    what.append(ro);
  }
  const side = document.createElement('div');
  side.className = 'side';
  // U5 · G13: the prefix's state as the chrome's chip — flagged (degraded), set (ok), none yet (idle)
  const pWords = r.flagged ? pw('flagged') : r.prefix ? `v${r.version}` : pw('none');
  const pTone = r.flagged ? 'degraded' : r.prefix ? 'ok' : 'idle';
  const po = window.sreOffice;
  const tag = po && typeof po.chip === 'function' ? po.chip(pTone, pWords) : document.createElement('span');
  if (!tag.classList.contains('sre-chip')) { tag.className = 'sre-chip'; tag.dataset.tone = pTone; tag.textContent = pWords; }
  if (r.flagged) tag.classList.add('flag');
  side.append(tag);
  row.append(what, side);
  return row;
}

function renderPrefixes() {
  const box = el('prefixes');
  if (!prefixes) { box.hidden = true; return; }
  box.hidden = false;
  el('prefixes-title').textContent = pw('heading');
  el('prefixes-lead').textContent = pw('lead');
  el('prefixes-stores').textContent = prefixes.multiStore() ? pw('manyStores') : pw('oneStore');
  el('prefixes-years').textContent = pw('yearLead');
  const rows = prefixes.rows();
  el('prefixes-rows').replaceChildren(...(rows.length === 0 ? [emptyLine(pw('noTills'))] : rows.map(prefixRow)));
  const add = el('prefixes-new');
  add.hidden = !prefixes.canEdit;
  el('prefixes-new-title').textContent = pw('newTill');
  // U0: the three fields carry a visible label in the reader's language (a placeholder is not a label, §4.1).
  el('pn-store-label').textContent = pw('store');
  el('pn-till-label').textContent = pw('till');
  el('pn-prefix-label').textContent = pw('prefix');
  el('pn-prefix').placeholder = 'S2L1-';
  el('pn-save').textContent = pw('issue');
  // A2: the year a new prefix is for — every year, this year or next year.
  const year = el('pn-year');
  const chosen = year.value;
  year.setAttribute('aria-label', pw('year'));
  year.replaceChildren(...prefixes.yearChoices().map((y) => {
    const o = document.createElement('option');
    o.value = y;
    o.textContent = y === '' ? pw('everyYear') : `${pw('year')} ${y}`;
    return o;
  }));
  if ([...year.options].some((o) => o.value === chosen)) year.value = chosen;
}

if (prefixes && prefixes.canEdit) {
  wirePrefix(el('pn-prefix'), el('pn-save'), el('pn-msg'), () => ({ storeId: el('pn-store').value.trim(), tillId: el('pn-till').value.trim(), financialYear: el('pn-year').value }));
}

// ── Document numbers (OB-847 · OB-844 A) ─────────────────────────────────────────────────────────────────────
// Read-only: every number is made automatically. Shows each till's code, each range's last number and what is left this
// financial year — and, from 90,000, the warning (P-03: only a range running out is flagged).
const DOCNO_WORDS = {
  en: {
    title: 'Document numbers', lead: 'Every bill, return and document gets its number automatically, in the form PREFIX/YY-YY/NNNNN (at most 16 characters). The count starts again on 1 April. Nobody types a number.',
    tills: 'Tills', till: 'Till', code: 'Code', ranges: 'Ranges this year', range: 'Range', last: 'Last number', left: 'Left this year', none: 'No document has been numbered yet.',
  },
  ta: {
    title: 'ஆவண எண்கள்', lead: 'ஒவ்வொரு பில், திருப்பம், ஆவணத்துக்கும் எண் தானாக வழங்கப்படுகிறது — PREFIX/YY-YY/NNNNN (அதிகபட்சம் 16 எழுத்துகள்). ஏப்ரல் 1 அன்று எண்ணிக்கை மீண்டும் தொடங்கும். யாரும் எண்ணைத் தட்டச்சு செய்வதில்லை.',
    tills: 'கவுண்டர்கள்', till: 'கவுண்டர்', code: 'குறியீடு', ranges: 'இந்த ஆண்டின் வரிசைகள்', range: 'வரிசை', last: 'கடைசி எண்', left: 'இந்த ஆண்டு மீதம்', none: 'இன்னும் எந்த ஆவணத்துக்கும் எண் வழங்கப்படவில்லை.',
  },
};
function renderDocumentNumbers() {
  const read = window.setupData?.documentNumbers;
  if (!read) { el('docnumbers').hidden = true; return; }
  const w = DOCNO_WORDS[lang === 'ta' ? 'ta' : 'en'];
  el('docnumbers').hidden = false;
  el('docnumbers-title').textContent = w.title;
  el('docnumbers-lead').textContent = w.lead;
  el('docnumbers-warnings').replaceChildren(...read.warnings.map((x) => { const li = document.createElement('li'); li.className = 'bad'; li.textContent = x; return li; }));
  const table = (head, rows) => {
    const t = document.createElement('table'); t.className = 'docnumbers';
    const tr = document.createElement('tr');
    for (const h of head) { const th = document.createElement('th'); th.scope = 'col'; th.textContent = h; tr.append(th); }
    const thead = document.createElement('thead'); thead.append(tr);
    const body = document.createElement('tbody');
    for (const r of rows) {
      const row = document.createElement('tr'); if (r.warn) row.className = 'warn';
      for (const c of r.cells) { const td = document.createElement('td'); td.textContent = c; row.append(td); }
      body.append(row);
    }
    t.append(thead, body);
    return t;
  };
  const lanes = read.tills.flatMap((s) => s.lanes.map((l) => ({ cells: [l.laneId, l.code], warn: false })));
  el('docnumbers-tills').replaceChildren(...(lanes.length === 0 ? [] : [table([w.till, w.code], lanes)]));
  const rows = [
    ...read.tills.flatMap((s) => s.ranges.map((r) => ({ cells: [r.head.slice(0, -1), r.lastNumber, r.remaining.toLocaleString('en-IN')], warn: r.warn }))),
    ...read.ranges.map((r) => ({ cells: [`${r.words} — ${r.prefix}/${r.yearLabel}`, r.lastNumber, r.remaining.toLocaleString('en-IN')], warn: r.warn })),
  ];
  el('docnumbers-ranges').replaceChildren(rows.length === 0 ? emptyLine(w.none) : table([w.range, w.last, w.left], rows));
}

function paintChrome() {
  el('who').firstChild.textContent = `${t('title')} `;
  el('whoami').textContent = window.setupData?.userId ?? '';
  el('sample').textContent = t('sampleData');
  render();
  renderPrefixes();
  renderDocumentNumbers();
  el('tab-numbers').hidden = el('docnumbers').hidden && el('prefixes').hidden; // D-200: the fourth step only when it has something
}

// The language switch is wired at the top (D-174); the stale strip is repainted in the reader's new language on a switch.

// Nothing is lost silently: warn before leaving with an unsaved edit.
window.addEventListener('beforeunload', (e) => {
  if (canEdit && editing.controller.hasUnsavedChanges()) {
    e.preventDefault();
    e.returnValue = t('unsavedWarn');
  }
});

// ── Boot ────────────────────────────────────────────────────────────────────

el('sample').hidden = window.setupSession !== undefined || headOfficeDown;
paintChrome();
paintLiveState();
drawn = true;
// D-200: the page draws after head office answered — a #link (/setup#prefixes) opens its step now that the step is drawn
{ const asked = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (asked !== null) { window.sreChrome?.reveal(asked); asked.scrollIntoView({ block: 'start' }); } }

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    /* the screen still opens; it just will not be there without a network */
  });
}

/** A greyed button says why (U1 · G3 · design system §4 "disabled state explains why"): the reason is the button's tooltip
 *  and the words beside it, in the reader's language. `why` is 'role' (your role may not), 'offline' (head office cannot
 *  be reached), a page's own { en, ta } pair or sentence; '' takes the words away. */
function whyWords() {
  return {
  role: { en: 'Your role may not do this.', ta: 'உங்கள் பங்குக்கு இதைச் செய்ய அனுமதி இல்லை.' },
  offline: { en: 'Head office cannot be reached, so this cannot be done now.', ta: 'தலைமை அலுவலகத்தை அடைய முடியவில்லை, எனவே இப்போது இதைச் செய்ய முடியாது.' },
  };
}
function whyDisabled(btn, why) {
  const tongue = document.documentElement.lang === 'ta' ? 'ta' : 'en';
  const words = why === '' || why === undefined || why === null ? '' : typeof why === 'string' ? (whyWords()[why]?.[tongue] ?? why) : (why[tongue] ?? why.en);
  let note = btn.nextElementSibling;
  if (!(note && note.classList.contains('sre-why'))) {
    note = document.createElement('small'); note.className = 'sre-why';
    note.id = `${btn.id || `b${Math.random().toString(36).slice(2, 7)}`}-why`;
    btn.after(note);
  }
  note.textContent = words; note.hidden = words === '';
  if (words === '') { btn.removeAttribute('title'); btn.removeAttribute('aria-describedby'); } else { btn.title = words; btn.setAttribute('aria-describedby', note.id); }
}
