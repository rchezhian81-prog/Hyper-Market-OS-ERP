// Data import & export console — the view layer (M30, API-03, ADR-0024). Every rule lives in the TESTED session model
// (apps/web-erp/src/data-io-session.ts), attached as window.dataIoSession. This file only draws what the session
// hands it: the EXPORT panel (domains, which columns are sensitive, an Export button, the recent-exports log)
// and the IMPORT panel (template, file, Check → preview; a name and a reason, then Ask for approval; then Load it,
// once a DIFFERENT person has approved it on their Approvals page; and the uploader's own requests with where each
// stands). Every write — export, ask, load — runs ONLY on an explicit click, never on load; reading the uploader's
// own requests is a GET. No prompt/confirm/alert. No approver's name is ever typed here.

const el = (id) => document.getElementById(id);
let lang = 'en';

/** A stand-in with the same surface as the bundled session, so the shell always opens (and says so). */
function sampleSession() {
  const CHROME = {
    en: {
      title: 'Import & export', langName: 'தமிழ்', lead: 'Sample view. Connect the store computer to work with your own data.',
      exportHeading: 'Take data out', exportLead: 'Every export is logged; sensitive columns are hidden unless you may see them.', exportBtn: 'Export', sensitiveTag: 'sensitive', noExport: 'You do not have permission to export data.',
      recentHeading: 'Recent exports', recentEmpty: 'No exports yet.', rowsLabel: 'rows', redactedLabel: 'hidden columns',
      importHeading: 'Bring data in', importLead: 'Check a file, ask for approval, and load it once a second person (not you) approves it.', templateLabel: 'What are you loading', fileLabel: 'The file', filePlaceholder: 'sku,name,price', totalLabel: 'Declared total (paise)', validateBtn: 'Check the file',
      jobLabel: 'A name for this load', whyLabel: 'Why this load is needed', whyPlaceholder: 'For example: September price list.', askBtn: 'Ask for approval', commitBtn: 'Load it', noImport: 'You do not have permission to import data.',
      previewValid: 'ready to load', previewErrors: 'rows with a problem', previewReady: 'This file is ready.', previewNotReady: 'This file is not ready — fix the problems and check again.',
      requestsHeading: 'Your requests to load', requestsEmpty: 'You have not asked for any load to be approved.', requestsLostLink: 'Could not read your requests just now — no connection.', requestIdLabel: 'Request', askedAtLabel: 'Asked',
      sampleData: 'Sample data — this is not your shop.', nobodyNamed: '',
    },
    ta: {
      title: 'தரவு இறக்கம் மற்றும் ஏற்றம்', langName: 'English', lead: 'மாதிரிக் காட்சி. உங்கள் சொந்தத் தரவுடன் வேலை செய்ய கடை கணினியை இணைக்கவும்.',
      exportHeading: 'தரவை வெளியே எடு', exportLead: 'ஒவ்வொரு ஏற்றுமதியும் பதிவு செய்யப்படும்; உணர்திறன் நெடுவரிசைகள் அனுமதி இருந்தால் மட்டுமே காட்டப்படும்.', exportBtn: 'ஏற்றுமதி', sensitiveTag: 'உணர்திறன்', noExport: 'ஏற்றுமதி செய்ய அனுமதி இல்லை.',
      recentHeading: 'சமீபத்திய ஏற்றுமதிகள்', recentEmpty: 'இதுவரை இல்லை.', rowsLabel: 'வரிசைகள்', redactedLabel: 'மறைக்கப்பட்டவை',
      importHeading: 'தரவை உள்ளே கொண்டு வா', importLead: 'கோப்பைச் சரிபார்த்து, அனுமதி கேட்டு, இரண்டாம் நபர் (நீங்கள் அல்ல) அனுமதித்ததும் ஏற்றுங்கள்.', templateLabel: 'எதை ஏற்றுகிறீர்கள்', fileLabel: 'கோப்பு', filePlaceholder: 'sku,name,price', totalLabel: 'அறிவிக்கப்பட்ட மொத்தம் (பைசா)', validateBtn: 'கோப்பைச் சரிபார்',
      jobLabel: 'இந்த ஏற்றத்திற்கு ஒரு பெயர்', whyLabel: 'இந்த ஏற்றம் ஏன் தேவை', whyPlaceholder: 'உதாரணம்: செப்டம்பர் விலைப் பட்டியல்.', askBtn: 'அனுமதி கேள்', commitBtn: 'ஏற்று', noImport: 'இறக்குமதி செய்ய அனுமதி இல்லை.',
      previewValid: 'ஏற்றத் தயார்', previewErrors: 'சிக்கல் உள்ள வரிசைகள்', previewReady: 'கோப்பு தயார்.', previewNotReady: 'தயாராக இல்லை — சிக்கல்களைச் சரிசெய்து மீண்டும் சரிபார்க்கவும்.',
      requestsHeading: 'ஏற்றுவதற்கான உங்கள் கோரிக்கைகள்', requestsEmpty: 'எந்த ஏற்றத்திற்கும் நீங்கள் அனுமதி கேட்கவில்லை.', requestsLostLink: 'உங்கள் கோரிக்கைகளை இப்போது படிக்க முடியவில்லை — இணைப்பு இல்லை.', requestIdLabel: 'கோரிக்கை', askedAtLabel: 'கேட்டது',
      sampleData: 'மாதிரித் தகவல் — இது உங்கள் கடை அல்ல.', nobodyNamed: '',
    },
  };
  const NO_LINK = {
    en: 'No connection — nothing was sent. This is a sample view.',
    ta: 'இணைப்பு இல்லை — எதுவும் அனுப்பப்படவில்லை. இது மாதிரிக் காட்சி.',
  };
  const tone = (r, ok) => ({ tone: r === ok ? 'ok' : r === 'lost_link' ? 'degraded' : 'error', icon: r === ok ? '✓' : r === 'lost_link' ? '⚠' : '✕', label: '', announcement: '', needsAttention: r !== ok });
  const noLink = (l) => ({ tone: 'degraded', icon: '⚠', label: NO_LINK[l] ?? NO_LINK.en, announcement: NO_LINK[l] ?? NO_LINK.en, needsAttention: true });
  return {
    text: (l, key) => CHROME[l]?.[key] ?? CHROME.en[key] ?? key,
    exportPanel: () => ({
      screenState: { tone: 'ok', icon: '✓', label: '', announcement: '', needsAttention: false }, mayExport: true,
      domains: [{ domain: 'products', columns: [{ name: 'sku', sensitive: false }, { name: 'cost', sensitive: true }], sensitiveCount: 1 }],
      recent: [{ domain: 'products', userId: 'demo', at: '', rowCount: 120, redactedColumns: ['cost'] }],
    }),
    importPanel: () => ({ mayImport: true, mayCommit: true, templates: [{ id: 'products-basic', label: 'Products (SKU, name, price)', financial: false }], nobodyNamed: false }),
    runExport: async () => ({ kind: 'lost_link' }),
    validate: async () => 'lost_link',
    askForApproval: async () => ({ kind: 'lost_link' }),
    commit: async () => ({ kind: 'lost_link' }),
    importRequests: async (l) => ({
      state: 'read',
      rows: [{
        requestId: 'sample-areq-1', jobId: 'sept-prices', summary: 'Load 120 rows (Products (SKU, name, price)) as "sept-prices"',
        reason: l === 'ta' ? 'செப்டம்பர் விலைப் பட்டியல்' : 'September price list', askedAt: '',
        status: { tone: 'degraded', icon: '…', label: l === 'ta' ? 'இரண்டாம் நபருக்காகக் காத்திருக்கிறது' : 'Waiting for a second person', announcement: '', needsAttention: true },
      }],
    }),
    presentExportResult: (l, r) => tone(r.kind, 'exported'),
    presentValidateResult: (l, r) => tone(r, '__never__'),
    presentAskOutcome: (l) => noLink(l),
    presentLoadOutcome: (l) => noLink(l),
    loads: async () => ({ state: 'read', rows: [] }),
    askToUndo: async () => ({ kind: 'lost_link' }),
    undo: async () => ({ kind: 'lost_link' }),
    presentUndoOutcome: (l) => noLink(l),
    presentChanges: () => [],
  };
}

let session = window.dataIoSession ?? sampleSession();
const t = (key) => session.text(lang, key);
/** The exportable records and the import templates by name in the reader's language (OB-699); the code is shown beside. */
const DOMAIN_WORDS = {
  en: { priceLists: 'Price lists', promotions: 'Offers', goodsReceipts: 'Goods receipts', supplierInvoices: 'Supplier bills', returns: 'Returns', stockMovements: 'Stock movements', transfers: 'Transfers', stockCounts: 'Stock counts', tillShifts: 'Till shifts', cashMovements: 'Cash movements', writeOffs: 'Write-offs', wasteRecords: 'Waste records', serviceCases: 'Customer cases', attendance: 'Attendance', purchaseOrders: 'Purchase orders', customers: 'Customers', loyaltyWallets: 'Loyalty wallets', orders: 'Online orders', payslips: 'Payslips', sales: 'Bills', stockOnHand: 'Stock on hand', suppliers: 'Suppliers', ledgerJournals: 'Ledger journals', products: 'Products', importCommits: 'Imports loaded' },
  ta: { priceLists: 'விலைப் பட்டியல்கள்', promotions: 'சலுகைகள்', goodsReceipts: 'சரக்கு வரவுகள்', supplierInvoices: 'விநியோகஸ்தர் பில்கள்', returns: 'திருப்பங்கள்', stockMovements: 'சரக்கு நகர்வுகள்', transfers: 'மாற்றங்கள்', stockCounts: 'சரக்கு எண்ணிக்கைகள்', tillShifts: 'கல்லா ஷிப்ட்கள்', cashMovements: 'பண நகர்வுகள்', writeOffs: 'தள்ளுபடிகள்', wasteRecords: 'கழிவுப் பதிவுகள்', serviceCases: 'வாடிக்கையாளர் வழக்குகள்', attendance: 'வருகை', purchaseOrders: 'கொள்முதல் ஆணைகள்', customers: 'வாடிக்கையாளர்கள்', loyaltyWallets: 'விசுவாசப் பணப்பைகள்', orders: 'ஆன்லைன் ஆர்டர்கள்', payslips: 'சம்பளச் சீட்டுகள்', sales: 'பில்கள்', stockOnHand: 'கையிருப்பு', suppliers: 'விநியோகஸ்தர்கள்', ledgerJournals: 'பேரேட்டுப் பதிவுகள்', products: 'பொருட்கள்', importCommits: 'ஏற்றப்பட்ட இறக்குமதிகள்' },
};
const TEMPLATE_WORDS = {
  en: { supplierInvoiceV1: 'Supplier invoices (one row per invoice line)', productV1: 'New products (one row per product)', productUpdateV1: 'Change existing products (one row per product; a blank cell keeps what is there)', supplierV1: 'New suppliers (one row per supplier; each arrives proposed, for finance to approve)', priceListV1: 'Store selling prices (one row per product and store; never above MRP, never below cost or the store\'s margin floor)', openingStockV1: 'Opening stock (one row per product, place and batch — the first stock fact at that place, at its cost)', customerV1: 'Customers from the old system (one row per customer; only with their recorded yes to loyalty — the number is never kept)', loyaltyOpeningV1: 'Opening loyalty points (one row per member — the first fact on their points; the number is never kept)' },
  ta: { supplierInvoiceV1: 'விநியோகஸ்தர் பில்கள் (ஒரு பில் வரிக்கு ஒரு வரி)', productV1: 'புதிய பொருட்கள் (ஒரு பொருளுக்கு ஒரு வரி)', productUpdateV1: 'இருக்கும் பொருட்களை மாற்று (ஒரு பொருளுக்கு ஒரு வரி; காலி கட்டம் இருப்பதை வைத்திருக்கும்)', supplierV1: 'புதிய விநியோகஸ்தர்கள் (ஒருவருக்கு ஒரு வரி; ஒவ்வொன்றும் முன்மொழிவாக வந்து நிதித்துறை ஒப்புதலுக்குக் காத்திருக்கும்)', priceListV1: 'கடை விற்பனை விலைகள் (ஒரு பொருள்-கடைக்கு ஒரு வரி; MRP-க்கு மேல் இல்லை, செலவுக்கும் கடையின் லாப வரம்புக்கும் கீழ் இல்லை)', openingStockV1: 'தொடக்கச் சரக்கு (ஒரு பொருள், இடம், தொகுதிக்கு ஒரு வரி — அந்த இடத்தின் முதல் சரக்கு உண்மை, அதன் செலவில்)', customerV1: 'பழைய அமைப்பிலிருந்து வாடிக்கையாளர்கள் (ஒருவருக்கு ஒரு வரி; விசுவாசத்திற்குப் பதிவான சம்மதத்துடன் மட்டும் — எண் ஒருபோதும் வைக்கப்படாது)', loyaltyOpeningV1: 'தொடக்க விசுவாசப் புள்ளிகள் (ஒரு உறுப்பினருக்கு ஒரு வரி — அவர்களின் புள்ளிகளின் முதல் உண்மை; எண் ஒருபோதும் வைக்கப்படாது)' },
};
const wordKey = (id) => id.replace(/[-._](\w)/g, (_, c) => c.toUpperCase()); // 'price-lists' → priceLists (the tables' bare keys)
const domainName = (id) => DOMAIN_WORDS[lang]?.[wordKey(id)] ?? DOMAIN_WORDS.en[wordKey(id)] ?? id;
const templateName = (tpl) => TEMPLATE_WORDS[lang]?.[wordKey(tpl.id)] ?? tpl.label;

/** The uploader's own requests, as last read (a GET). Kept so a language switch repaints them without a new read. */
let lastRequests = null;

/** The loads already applied, as last read (a GET) — M30 round 8. */
let lastLoads = null;
/** The reason typed for each load's undo, kept across a repaint. */
const undoWhy = new Map();

/** The days chosen for each dated domain (SF-10), kept across a repaint so a refresh never resets them. */
const periodChosen = new Map();

function line(text, cls) { const s = document.createElement('small'); if (cls) s.className = cls; s.textContent = text; return s; }

function paintExport() {
  const view = session.exportPanel(lang);
  el('export-heading').textContent = t('exportHeading');
  el('export-lead').textContent = t('exportLead');
  el('recent-heading').textContent = t('recentHeading');

  const locked = el('export-locked');
  locked.hidden = view.mayExport;
  locked.textContent = view.mayExport ? '' : t('noExport');
  el('export-domains').hidden = !view.mayExport;

  el('export-domains').replaceChildren(...view.domains.map((d) => {
    const li = document.createElement('li'); li.className = 'row';
    const what = document.createElement('span'); what.className = 'what';
    const name = document.createElement('strong'); name.textContent = domainName(d.domain);
    // U5 · G13: "n sensitive" as the chrome's chip (tone + icon), never a page-own pill
    if (d.sensitiveCount > 0) { const o = window.sreOffice; const words = `${d.sensitiveCount} ${t('sensitiveTag')}`; const tag = o && typeof o.chip === 'function' ? o.chip('degraded', words) : document.createElement('span'); if (!tag.classList.contains('sre-chip')) tag.textContent = words; tag.classList.add('sensitive'); name.append(' ', tag); }
    // The file's column names (and the record's code) are codes the file carries: shown as code, one press away under
    // "Columns in the file (n)" — D-189: the line a person reads is the record's name in their language, never the codes.
    const cols = document.createElement('details'); cols.className = 'cols';
    const colsSummary = document.createElement('summary'); colsSummary.textContent = `${t('columnsLabel')} (${d.columns.length})`;
    const colLine = line(''); const code = document.createElement('code'); code.className = 'domain-code'; code.textContent = d.domain;
    const colCode = document.createElement('code'); colCode.textContent = d.columns.map((c) => c.name).join(', ');
    colLine.append(code, document.createTextNode(': '), colCode);
    cols.append(colsSummary, colLine);
    what.append(name, cols);
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'act small export-btn sre-btn'; btn.textContent = t('exportBtn'); btn.dataset.domain = d.domain;
    if (d.period) {
      // A dated domain (attendance): From / To, defaulting to the last 7 days ending yesterday in the shop's calendar.
      const chosen = periodChosen.get(d.domain) ?? { from: d.period.defaultFrom, to: d.period.defaultTo };
      periodChosen.set(d.domain, chosen);
      const span = document.createElement('div'); span.className = 'period';
      const field = (key, cls) => {
        const wrap = document.createElement('div');
        const id = `period-${cls}-${d.domain}`;
        const lab = document.createElement('label'); lab.htmlFor = id; lab.textContent = t(key === 'from' ? 'periodFrom' : 'periodTo');
        const input = document.createElement('input'); input.type = 'date'; input.id = id; input.className = `period-${cls}`; input.value = chosen[key];
        input.addEventListener('change', () => { chosen[key] = input.value; });
        wrap.append(lab, input);
        return wrap;
      };
      span.append(field('from', 'from'), field('to', 'to'));
      what.append(line(d.period.hint, 'hint'), span);
      btn.addEventListener('click', () => { void runPeriodExport(d.domain); });
    } else {
      btn.addEventListener('click', () => { void runExport(d.domain); });
    }
    li.append(what, btn);
    return li;
  }));

  const recent = el('recent-exports');
  if (view.recent.length === 0) { recent.replaceChildren(); const li = document.createElement('li'); li.className = 'row'; li.append(line(t('recentEmpty'))); recent.append(li); }
  else recent.replaceChildren(...view.recent.map((e) => {
    const li = document.createElement('li'); li.className = 'row';
    const what = document.createElement('span'); what.className = 'what';
    const name = document.createElement('strong'); name.textContent = `${domainName(e.domain)} — ${e.rowCount} ${t('rowsLabel')}`; // D-189: by name
    what.append(name, line(`${e.userId} · ${e.at}${e.redactedColumns.length > 0 ? ` · ${e.redactedColumns.length} ${t('redactedLabel')}` : ''}`));
    li.append(what);
    return li;
  }));
}

function paintImport() {
  const view = session.importPanel();
  el('import-heading').textContent = t('importHeading');
  el('import-lead').textContent = t('importLead');
  el('nobody').hidden = !view.nobodyNamed;
  el('nobody').textContent = view.nobodyNamed ? t('nobodyNamed') : '';

  const locked = el('import-locked');
  locked.hidden = view.mayImport;
  locked.textContent = view.mayImport ? '' : t('noImport');
  el('import-form').hidden = !view.mayImport;
  if (!view.mayImport) return;

  el('template-label').textContent = t('templateLabel');
  el('file-label').textContent = t('fileLabel');
  el('import-file').setAttribute('aria-label', t('fileLabel'));
  el('import-file').placeholder = t('filePlaceholder');
  el('total-label').textContent = t('totalLabel');
  el('import-total').setAttribute('aria-label', t('totalLabel'));
  el('validate').textContent = t('validateBtn');
  el('job-label').textContent = t('jobLabel');
  el('import-job').setAttribute('aria-label', t('jobLabel'));
  el('why-label').textContent = t('whyLabel');
  el('import-why').setAttribute('aria-label', t('whyLabel'));
  el('import-why').placeholder = t('whyPlaceholder');
  el('ask').textContent = t('askBtn');
  el('commit').textContent = t('commitBtn');
  const chosen = el('import-template').value;
  el('import-template').replaceChildren(...view.templates.map((tpl) => { const o = document.createElement('option'); o.value = tpl.id; o.textContent = templateName(tpl); if (tpl.financial) o.dataset.financial = '1'; return o; }));
  if (chosen && view.templates.some((tpl) => tpl.id === chosen)) el('import-template').value = chosen;
  paintRequests();
}

/** The uploader's own load requests, with where each stands (waiting / approved until … / rejected by X: why …). */
function paintRequests() {
  const heading = el('requests-heading');
  const list = el('my-requests');
  const view = session.importPanel();
  if (!view.mayCommit || lastRequests === null) { heading.hidden = true; list.hidden = true; return; }
  heading.hidden = false; list.hidden = false;
  heading.textContent = t('requestsHeading');
  list.setAttribute('aria-label', t('requestsHeading'));
  if (lastRequests.state !== 'read' || lastRequests.rows.length === 0) {
    const li = document.createElement('li'); li.className = 'row';
    li.append(line(lastRequests.state === 'read' ? t('requestsEmpty') : t('requestsLostLink')));
    list.replaceChildren(li);
    return;
  }
  list.replaceChildren(...lastRequests.rows.map((r) => {
    const li = document.createElement('li'); li.className = `row tone-${r.status.tone}`; li.dataset.requestId = r.requestId;
    const what = document.createElement('span'); what.className = 'what';
    const name = document.createElement('strong'); name.textContent = r.jobId;
    const chip = document.createElement('span'); chip.className = 'chip';
    const icon = document.createElement('span'); icon.className = 'icon'; icon.setAttribute('aria-hidden', 'true'); icon.textContent = r.status.icon;
    const words = document.createElement('span'); words.textContent = r.status.label;
    chip.append(icon, words);
    chip.setAttribute('aria-label', r.status.announcement || r.status.label);
    what.append(name, chip, line(r.summary), line(`${t('askedAtLabel')}: ${r.askedAt || '—'} · ${t('requestIdLabel')}: ${r.requestId}`));
    li.append(what);
    return li;
  }));
}

// D-200 · OB-975: the page's three tabs and its "More options", in the reader's language.
const D200_WORDS = {
  en: { out: 'Take data out', in: 'Bring data in', check: 'Check a file (a dry run)', more: 'More options — declared total (financial loads only)' },
  ta: { out: 'தரவை வெளியே எடு', in: 'தரவை உள்ளே கொண்டு வா', check: 'ஒரு கோப்பைச் சோதி (ஒத்திகை)', more: 'மேலும் விருப்பங்கள் — அறிவிக்கப்பட்ட மொத்தம் (நிதி ஏற்றங்களுக்கு மட்டும்)' },
};
/** A financial load needs its declared total: its "More options" opens by itself, so the field is never out of sight for it. */
const totalNeeded = () => el('import-template').selectedOptions[0]?.dataset.financial === '1' || el('import-total').value.trim() !== '';
function openTotalWhenFinancial() { if (totalNeeded()) el('import-more').open = true; }
function paint() {
  const w = D200_WORDS[lang] ?? D200_WORDS.en;
  el('tab-out').textContent = w.out; el('tab-in').textContent = w.in; el('tab-check').textContent = w.check; el('import-more-h').textContent = w.more;
  el('title').textContent = t('title');
  el('lead').textContent = t('lead');
  el('whoami').textContent = window.dataIoData?.userId ?? '';
  el('lang').textContent = t('langName');
  paintExport();
  paintImport();
  openTotalWhenFinancial();
}
el('import-template').addEventListener('change', () => { el('import-more').open = totalNeeded(); }); // another load: shown only when it needs it

function paintResult(id, presentation) {
  const box = el(id);
  if (!box) return;
  box.hidden = false;
  box.className = `result tone-${presentation.tone}`;
  el(`${id}-icon`).textContent = presentation.icon;
  el(`${id}-text`).textContent = presentation.label;
  box.setAttribute('aria-label', presentation.announcement || presentation.label);
}

function declaredTotal() {
  const raw = el('import-total').value.trim();
  if (raw === '') return undefined;
  const n = Number(raw);
  return Number.isInteger(n) ? n : undefined;
}

function renderPreview(preview, changes) {
  const box = el('preview');
  box.hidden = false;
  box.className = `preview ${preview.commitReady ? 'ready' : 'notready'}`;
  box.replaceChildren();
  box.append(line(`${preview.validCount} ${t('previewValid')} · ${preview.errorRowCount} ${t('previewErrors')}`));
  for (const e of preview.errors.slice(0, 20)) box.append(line(`line ${e.line}: ${e.column} — ${e.message}`, 'errline'));
  // M30 round 8: a file that changes existing records says what each row changes, from → to, before anyone is asked.
  const lines = Array.isArray(changes) && typeof session.presentChanges === 'function' ? session.presentChanges(lang, changes) : [];
  if (lines.length > 0) {
    box.append(line(t('changesHeading')));
    for (const c of lines.slice(0, 50)) box.append(line(c, 'changeline'));
  }
  box.append(line(preview.commitReady ? t('previewReady') : t('previewNotReady')));
}

/** M30 round 8 — the loads already applied, each in place or undone; one this person may undo carries a reason box, "Ask to
 *  undo" and "Undo it". Both are explicit clicks; the list itself is a GET.
 *  U7 (OB-726): the list is the chrome's register, read ONE page at a time from head office (its loader) — search and sort
 *  at head office, newest first. A row is drawn in the reader's language when it is drawn; "Undo it" opens the confirm
 *  sheet (it puts records back) before anything is sent. */
let loadsTable = null; let loadsDenied = false;
const loadsPair = (k) => ({ en: session.text('en', k), ta: session.text('ta', k) });
function paintLoads() {
  const heading = el('loads-heading');
  const host = el('my-loads-host');
  if (lastLoads === null) { heading.hidden = true; host.hidden = true; return; }
  heading.hidden = false; host.hidden = false;
  heading.textContent = t('loadsHeading');
  const o = window.sreOffice;
  if (!o || typeof o.table !== 'function') return; // the chrome's parts arrive after this script (sre:chrome)
  if (loadsTable !== null && loadsTable.connected()) { loadsTable.repaint(); return; }
  loadsTable = o.table(host, {
    id: 'loads', label: loadsPair('loadsHeading'), pageSize: 10, sortable: true, bodyId: 'my-loads', loader: pageOfLoads,
    rowKey: (j) => j.jobId, rowData: (j) => ({ jobId: j.jobId }),
    columns: [
      { key: 'when', label: { en: 'When', ta: 'எப்போது' }, value: (j) => session.presentLoad(lang, j).line, render: loadCell },
      { key: 'job', label: loadsPair('loadCol'), value: (j) => j.jobId, render: (j) => { const n = document.createElement('strong'); n.textContent = j.jobId; return n; } },
      { key: 'undo', label: loadsPair('undoCol'), sort: false, value: (j) => (session.presentLoad(lang, j).mayUndo ? t('undoBtn') : null), render: undoCell },
    ],
    empty: { title: loadsPair('loadsEmpty') },
  });
}

/** U7: the register's loader — one page of loads from head office, or the register's words for why there is none. */
async function pageOfLoads(ask) {
  if (typeof session.loadsPage !== 'function') return { state: 'offline', stateOpts: { title: loadsPair('loadsLostLink') } };
  const page = await session.loadsPage(ask);
  if (page.state === 'read') return { rows: page.jobs, total: page.total };
  // A person who may not read the loads is not shown the list at all (as before) — never an empty "nothing loaded".
  if (page.state === 'not_allowed') { loadsDenied = true; lastLoads = null; paintLoads(); return { state: 'denied' }; }
  if (page.state === 'refused') return { state: 'denied' };
  return { state: 'offline', stateOpts: { title: loadsPair('loadsLostLink') } };
}

/** The load's line and its chip (in place / undone — by whom, why), in the reader's language now. */
function loadCell(j) {
  const r = session.presentLoad(lang, j);
  const what = document.createElement('span'); what.className = `what tone-${r.status.tone}`;
  const chip = document.createElement('span'); chip.className = 'chip load-status';
  const icon = document.createElement('span'); icon.className = 'icon'; icon.setAttribute('aria-hidden', 'true'); icon.textContent = r.status.icon;
  const words = document.createElement('span'); words.textContent = r.status.label;
  chip.append(icon, words);
  chip.setAttribute('aria-label', r.status.announcement || r.status.label);
  what.append(chip, line(r.line));
  return what;
}

/** One load's undo: the reason box, "Ask to undo" and "Undo it" (behind the confirm sheet), and what came of it. */
function undoCell(j) {
  const r = session.presentLoad(lang, j);
  if (!r.mayUndo) return null;
  const box = document.createElement('div'); box.className = 'undo';
  const id = `undo-why-${r.jobId}`;
  const lab = document.createElement('label'); lab.htmlFor = id; lab.textContent = t('undoWhyLabel');
  const input = document.createElement('input'); input.type = 'text'; input.id = id; input.className = 'undo-why'; input.maxLength = 300; input.autocomplete = 'off';
  input.value = undoWhy.get(r.jobId) ?? '';
  input.addEventListener('input', () => { undoWhy.set(r.jobId, input.value); });
  const actions = document.createElement('div'); actions.className = 'actions';
  const ask = document.createElement('button'); ask.type = 'button'; ask.className = 'act small ask-undo sre-btn'; ask.textContent = t('askUndoBtn'); ask.dataset.job = r.jobId;
  const go = document.createElement('button'); go.type = 'button'; go.className = 'act primary undo-btn sre-btn sre-btn-primary'; go.textContent = t('undoBtn'); go.dataset.job = r.jobId;
  const result = document.createElement('p'); result.className = 'result undo-result'; result.hidden = true; result.setAttribute('role', 'status'); result.setAttribute('aria-live', 'polite');
  const show = (presentation) => {
    result.hidden = false; result.className = `result undo-result tone-${presentation.tone}`;
    result.textContent = `${presentation.icon} ${presentation.label}`;
    result.setAttribute('aria-label', presentation.announcement || presentation.label);
  };
  ask.addEventListener('click', () => {
    void (async () => {
      ask.disabled = true;
      try {
        const o = await session.askToUndo(lang, { jobId: r.jobId, why: input.value });
        show(typeof session.presentUndoAskOutcome === 'function' ? session.presentUndoAskOutcome(lang, o) : session.presentAskOutcome(lang, o));
        if (o.kind === 'asked') await readRequests();
      } finally { ask.disabled = false; }
    })();
  });
  go.addEventListener('click', () => {
    void (async () => {
      // Undoing puts records back — the confirm sheet first (OB-698): the load, how many rows, and that nothing is deleted.
      // The chrome's consequence sheet (sreOffice.confirm) — a page sheet with "Go back", never the browser's dialog.
      const office = window.sreOffice;
      const consequenceSheet = office && typeof office.confirm === 'function' ? office.confirm.bind(office) : null;
      if (consequenceSheet !== null) {
        const fillIn = (l) => session.text(l, 'undoSheetTitle').replace('{job}', r.jobId).replace('{rows}', String(j.rowsApplied)).replace('{rowWord}', session.text(l, j.rowsApplied === 1 ? 'rowOne' : 'rowMany'));
        const asked = await consequenceSheet({
          title: { en: fillIn('en'), ta: fillIn('ta') }, detail: loadsPair('undoSheetDetail'),
          authority: loadsPair('undoSheetAuthority'), confirmLabel: loadsPair('undoBtn'), tone: 'danger',
        });
        if (!asked.ok) return;
      }
      go.disabled = true;
      try {
        const o = await session.undo({ jobId: r.jobId, why: input.value });
        const presentation = session.presentUndoOutcome(lang, o);
        if (o.kind !== 'undone') { show(presentation); return; }
        // Undone: the page is read again (the row now says who undid it and why) and the answer is said on that row.
        undoWhy.delete(r.jobId);
        await readLoads();
        const row = el('my-loads')?.querySelector(`tr[data-job-id="${CSS.escape(r.jobId)}"]`);
        const note = document.createElement('p'); note.className = `result undo-result tone-${presentation.tone}`; note.setAttribute('role', 'status');
        note.textContent = `${presentation.icon} ${presentation.label}`;
        (row?.lastElementChild ?? row)?.append(note);
      } finally { go.disabled = false; }
    })();
  });
  actions.append(ask, go);
  box.append(lab, input, actions, result);
  return box;
}

/** Show the loads list and have the register read page 1 from head office again (after a load or an undo). */
async function readLoads() {
  if (typeof session.loadsPage !== 'function' && typeof session.loads !== 'function') return;
  const drawn = loadsTable !== null && loadsTable.connected();
  if (lastLoads === null && !loadsDenied) lastLoads = { state: 'read' };
  paintLoads();
  if (drawn) await loadsTable.reload();
}
document.addEventListener('sre:chrome', () => { paintLoads(); });

/** What the import form currently says — the same four facts the approval and the load are bound to. */
function importInput() {
  return {
    templateId: el('import-template').value, text: el('import-file').value,
    jobId: el('import-job').value, declaredTotalMinor: declaredTotal(),
  };
}

/** Keep a write button from being pressed twice while its request is in flight. */
async function busy(id, work) {
  const btn = el(id);
  btn.disabled = true;
  try { await work(); } finally { btn.disabled = false; }
}

// The writes — export, ask for approval, load — each run ONLY from an explicit click, never on load. Checking a file
// is a read (it writes nothing) and also runs only on its click.
// An export that came back with a file hands it to the browser to save — head office's own CSV, unchanged. One that
// came back with no file says so; the page never says "Exported" for nothing.
function saveFile(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([file.content], { type: file.mime }));
  a.download = file.fileName;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}
async function runExport(domain) {
  const r = await session.runExport(domain);
  if (r.kind === 'exported' && r.file) saveFile(r.file);
  paintResult('export-result', session.presentExportResult(lang, r));
  if (r.kind === 'exported') await refresh();
}

// SF-10: a dated export sends the chosen days; head office decides whether the period is allowed and the page says
// its answer in plain words — the rows taken and what was hidden, or why nothing was taken.
async function runPeriodExport(domain) {
  if (typeof session.runPeriodExport !== 'function') return;
  const chosen = periodChosen.get(domain) ?? { from: '', to: '' };
  const r = await session.runPeriodExport(domain, { from: chosen.from, to: chosen.to });
  if (r.kind === 'exported' && r.file) saveFile(r.file);
  if (r.kind === 'exported') await refresh();
  paintResult('export-result', session.presentExportReply(lang, domain, r));
}

el('validate').addEventListener('click', () => {
  void (async () => {
    const r = await session.validate(el('import-template').value, el('import-file').value, declaredTotal());
    if (r === 'refused' || r === 'lost_link') { paintResult('validate-result', session.presentValidateResult(lang, r)); el('preview').hidden = true; return; }
    el('validate-result').hidden = true;
    renderPreview(r.preview, r.changes);
  })();
});

// Ask for approval — the uploader's OWN request, in their own session, for this job and this exact file.
el('ask').addEventListener('click', () => {
  void busy('ask', async () => {
    const outcome = await session.askForApproval(lang, { ...importInput(), why: el('import-why').value });
    paintResult('ask-result', session.presentAskOutcome(lang, outcome));
    el('commit-result').hidden = true;
    if (outcome.kind === 'asked') { el('import-why').value = ''; await readRequests(); }
  });
});

// Load it — names the uploader's own APPROVED request for this job and file; never a typed approver.
el('commit').addEventListener('click', () => {
  void busy('commit', async () => {
    const outcome = await session.commit(importInput());
    paintResult('commit-result', session.presentLoadOutcome(lang, outcome));
    if (outcome.kind === 'committed') {
      el('import-file').value = ''; el('import-job').value = ''; el('import-why').value = ''; el('preview').hidden = true; el('ask-result').hidden = true;
    }
    if (outcome.kind !== 'lost_link') await readRequests();
    if (outcome.kind === 'committed') await readLoads();
  });
});

el('lang').addEventListener('click', () => {
  lang = lang === 'en' ? 'ta' : 'en'; document.documentElement.lang = lang;
  void (async () => { paint(); await readRequests(); await readLoads(); })();
});

el('sample').hidden = window.dataIoSession !== undefined;
el('sample').textContent = t('sampleData');
paint();

/** Read the uploader's own load requests (a GET — read only) and draw them. */
async function readRequests() {
  if (typeof session.importRequests !== 'function') return;
  const view = await session.importRequests(lang);
  lastRequests = view.state === 'not_allowed' ? null : view;
  paintRequests();
}

// Read the export catalogue + log live (GETs — read-only). Offline it keeps the current view.
async function refresh() {
  const api = window.dataIo;
  if (!api || typeof api.refresh !== 'function') return;
  const live = await api.refresh();
  if (live) { session = api.present(live); paint(); }
}
void readRequests();
void readLoads();
refresh();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* the screen still opens; it just will not be there without a network */ });
}
