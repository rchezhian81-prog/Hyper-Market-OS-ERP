// The one chrome every ERP page carries (Stage G slice 5a · OB-13 UX-1a · design system §1 rules 4 and 6, §7 · P-08).
//
// Forty-nine pages, one product. Before this each page drew its own header line, its own "served from cache"
// strip, its own language toggle with one of two labels — and most of them had no sync badge at all, so a manager
// could work a page for an hour with no word on whether the store computer was even reachable (design system §1
// rule 4: EVERY screen shows connection state and last-sync freshness). This file is that badge, that strip and
// that toggle, once, loaded after each page's own script so the page's words come first and the chrome finishes
// the frame. Since OB-13 it is also the back office's shell: the rail down the left of every page.
//
// What it owns:
//   • the sync badge — the store computer's own account of itself (`GET /lane/sync-status` at the address the
//     page was served from; never a guessed one), in words as well as a dot, every ten seconds;
//   • the "served from this device's cache, at …" strip (the service worker stamps `window.shellCachedAt`);
//   • the language toggle's label and name — the OTHER language, so the button says what you get;
//   • the menu — the screens THIS person may open on THIS store computer, as the box worked them out from its
//     role register (`window.sreNavigation`, Stage G slice 5b · §27 role surfaces · P-07) — drawn as the RAIL of
//     the owner's look (OB-13): on a desk it stands open down the left of the page; on a phone it is a drawer the
//     ☰ button opens and Escape closes. Nothing when a page was opened off the box, and a stated reason when the
//     box could name nobody or holds no register;
//   • opening the tab a menu link asked for (`?tab=…`) on a page that has that tab;
//   • the icons beside the chrome's words (OB-201): which shape of the ONE set (sre-icons.js) fits each workspace,
//     each screen on the rail and each control — always with its word, never instead of it;
//   • repainting all of it whenever `<html lang>` changes, however the page changed it.
// What it does not own: the page's words. A page keeps its own `en` / `ta` tables and its own toggle handler.
//
// Framework-free and static (§19), like every shell in this folder: it opens with the shop's wifi down.

(() => {
  const WORDS = {
    en: {
      staleShell: 'No connection to the store computer. This page is what it was last told, at',
      notConnected: 'Not connected to the store computer', checkingBox: 'Checking the store computer…',
      connected: 'Connected', boxNotAnswering: 'Store computer not answering',
      tillNotRunning: 'Till service not running on this computer', tillLinkDown: 'Store computer on, but its till service did not answer this page',
      boxSlow: 'Store computer slow to answer — checking again', boxRefused: 'Store computer refused the check ({n})',
      figuresNotKnown: 'Store computer connected — some figures on this page are not known',
      noCloud: 'Head office cannot be reached — working from the store computer',
      cloudLoginRefused: 'This store computer\'s head office login needs renewing', cloudNotSetUp: 'No head office link on this store computer', cloudUnknown: 'Head office not checked yet',
      lastContact: 'last contact', switchLanguage: 'Switch language', otherLanguage: 'தமிழ்',
      screens: 'Screens', screensFor: 'Screens for', workspace: 'Store workspace', closeScreens: 'Close the screens list',
      newVersion: 'A newer version of this screen has arrived. Reload when you are ready.', reload: 'Reload',
      noUser: 'Nobody is named on this screen, so no other screens can be offered.',
      noRoles: 'This store computer has no role register, so no screens can be offered.',
      inList: '{n} in the list',
      workspaceWord: 'Workspace', branchWorkspace: 'Branch workspace', findScreen: 'Find a screen', noScreenMatches: 'No screen matches',
      findScreenHint: 'Find a screen — type a word like cash, GST or expiry', matchesOne: '1 screen matches', matchesMany: '{n} screens match',
      pinned: 'Pinned', recent: 'Recently opened', pinPage: 'Pin this page', unpinPage: 'Unpin this page',
      more: 'More',
      simpleShopOn: 'Simple shop is on — {n} screens hidden.', simpleShopShowAll: 'Show all', simpleShopAsk: 'Ask the owner to switch it off on Settings.', // OB-972
      notices: 'Notices', noticesAll: 'Show all ({n})', noticesOne: 'Show', noticesHide: 'Hide', // D-205
      signOut: 'Sign out', productLine: 'Tamil Nadu hypermarket ERP', account: 'Your account', signedInAs: 'Signed in as',
      storeAlarm: 'The store computer needs you',
      storeCopy: 'These figures are the store computer\'s copy of head office\'s records, as head office last sent it at {at} ({age}). Anything changed at head office since then is not shown yet.',
      storeCopyNone: 'Head office has not sent this store computer its records yet, so this page shows only what the store computer itself knows.',
      ageJustNow: 'just now', ageMinutes: '{n} minute(s) old', ageHours: '{n} hour(s) old', ageDays: '{n} day(s) old',
      sampleNotSent: 'Head office has not sent this page\'s part of the store setup to the store computer, so the figures here are a sample — not your shop\'s. Its buttons are switched off, because nothing can be saved from a sample.',
      sampleOffBox: 'This page was not opened from the store computer, so the figures here are a sample — not your shop\'s. Its buttons are switched off, because nothing can be saved from a sample.',
    },
    ta: {
      staleShell: 'கடை கணினியுடன் இணைப்பு இல்லை. இந்தப் பக்கம் கடைசியாகச் சொல்லப்பட்டது:',
      notConnected: 'கடை கணினியுடன் இணைப்பு இல்லை', checkingBox: 'கடை கணினியைச் சரிபார்க்கிறது…',
      connected: 'இணைப்பில்', boxNotAnswering: 'கடை கணினி பதிலளிக்கவில்லை',
      tillNotRunning: 'இந்தக் கணினியில் விற்பனை முனையச் சேவை இயங்கவில்லை', tillLinkDown: 'கடைக் கணினி இயங்குகிறது, ஆனால் அதன் விற்பனை முனையச் சேவை இந்தப் பக்கத்துக்குப் பதிலளிக்கவில்லை',
      boxSlow: 'கடைக் கணினி பதில் தர தாமதமாகிறது — மீண்டும் சரிபார்க்கிறது', boxRefused: 'கடைக் கணினி சரிபார்ப்பை மறுத்தது ({n})',
      figuresNotKnown: 'கடைக் கணினி இணைப்பில் உள்ளது — இந்தப் பக்கத்தின் சில எண்கள் தெரியவில்லை',
      noCloud: 'தலைமை அலுவலகத்தை அடைய முடியவில்லை — கடை கணினியிலிருந்து வேலை',
      cloudLoginRefused: 'இந்தக் கடை கணினியின் தலைமை அலுவலக உள்நுழைவைப் புதுப்பிக்க வேண்டும்', cloudNotSetUp: 'இந்தக் கடை கணினியில் தலைமை அலுவலக இணைப்பு இல்லை', cloudUnknown: 'தலைமை அலுவலகம் இன்னும் சரிபார்க்கப்படவில்லை',
      lastContact: 'கடைசித் தொடர்பு', switchLanguage: 'மொழியை மாற்று', otherLanguage: 'English',
      screens: 'திரைகள்', screensFor: 'இவருக்கான திரைகள்', workspace: 'கடை பணியிடம்', closeScreens: 'திரைகள் பட்டியலை மூடு',
      newVersion: 'இந்தத் திரையின் புதிய பதிப்பு வந்துள்ளது. தயாரானதும் மீண்டும் ஏற்றவும்.', reload: 'மீண்டும் ஏற்று',
      noUser: 'இந்தத் திரையில் யாரும் பெயரிடப்படவில்லை, எனவே வேறு திரைகள் வழங்க முடியாது.',
      noRoles: 'இந்தக் கடை கணினியில் பங்கு பதிவேடு இல்லை, எனவே திரைகள் வழங்க முடியாது.',
      inList: 'பட்டியலில் {n}',
      workspaceWord: 'பணியிடம்', branchWorkspace: 'கிளைப் பணியிடம்', findScreen: 'ஒரு திரையைத் தேடு', noScreenMatches: 'பொருந்தும் திரை இல்லை',
      findScreenHint: 'திரையைத் தேடு — பணம், ஜிஎஸ்டி, காலாவதி போன்ற சொல்லைத் தட்டச்சு செய்க', matchesOne: '1 திரை பொருந்துகிறது', matchesMany: '{n} திரைகள் பொருந்துகின்றன',
      pinned: 'மேலே வைத்தவை', recent: 'சமீபத்தில் திறந்தவை', pinPage: 'இந்தப் பக்கத்தை மேலே வை', unpinPage: 'மேலிருந்து எடு',
      more: 'மேலும்',
      simpleShopOn: 'எளிய கடை இயக்கத்தில் உள்ளது — {n} திரைகள் மறைக்கப்பட்டுள்ளன.', simpleShopShowAll: 'அனைத்தையும் காட்டு', simpleShopAsk: 'அமைப்புகளில் அதை அணைக்க உரிமையாளரைக் கேளுங்கள்.', // OB-972
      notices: 'அறிவிப்புகள்', noticesAll: 'அனைத்தையும் காட்டு ({n})', noticesOne: 'காட்டு', noticesHide: 'மறை', // D-205
      signOut: 'வெளியேறு', productLine: 'தமிழ்நாடு ஹைப்பர் மார்க்கெட் ERP', account: 'உங்கள் கணக்கு', signedInAs: 'உள்நுழைந்தவர்',
      storeAlarm: 'கடை கணினிக்கு உங்கள் கவனம் தேவை',
      storeCopy: 'இந்த எண்கள் தலைமை அலுவலகப் பதிவுகளின் கடைக் கணினி நகல் — தலைமை அலுவலகம் கடைசியாக {at} அன்று அனுப்பியது ({age}). அதன் பிறகு தலைமை அலுவலகத்தில் மாறியவை இன்னும் காட்டப்படவில்லை.',
      storeCopyNone: 'தலைமை அலுவலகம் தன் பதிவுகளை இந்தக் கடைக் கணினிக்கு இன்னும் அனுப்பவில்லை, எனவே இந்தப் பக்கம் கடைக் கணினிக்குத் தெரிந்ததை மட்டுமே காட்டுகிறது.',
      ageJustNow: 'இப்போதுதான்', ageMinutes: '{n} நிமிடம் பழையது', ageHours: '{n} மணி நேரம் பழையது', ageDays: '{n} நாள் பழையது',
      sampleNotSent: 'இந்தப் பக்கத்துக்கான கடை அமைப்புப் பகுதியைத் தலைமை அலுவலகம் கடைக் கணினிக்கு அனுப்பவில்லை, எனவே இங்குள்ள எண்கள் மாதிரி — உங்கள் கடையுடையவை அல்ல. இதன் பொத்தான்கள் அணைக்கப்பட்டுள்ளன: மாதிரியிலிருந்து எதையும் சேமிக்க முடியாது.',
      sampleOffBox: 'இந்தப் பக்கம் கடைக் கணினியிலிருந்து திறக்கப்படவில்லை, எனவே இங்குள்ள எண்கள் மாதிரி — உங்கள் கடையுடையவை அல்ல. இதன் பொத்தான்கள் அணைக்கப்பட்டுள்ளன: மாதிரியிலிருந்து எதையும் சேமிக்க முடியாது.',
    },
  };
  const lang = () => (document.documentElement.lang === 'ta' ? 'ta' : 'en');
  const t = (key) => WORDS[lang()][key] ?? WORDS.en[key];
  const byId = (id) => document.getElementById(id);
  /** Batch 18a: the box's Sign out bar once it has been moved into the menu (the menu is redrawn on a language switch). */
  let keptOfficeBar = null;

  // ── The badge's place in the header: reuse what a page already has, create what it lacks ──────────
  function badgeElements() {
    const header = document.querySelector('header');
    if (!header) return null;
    let sync = header.querySelector('.sync');
    if (!sync) {
      sync = document.createElement('span');
      sync.className = 'sync';
      header.append(sync);
    }
    let dot = byId('conn-dot');
    if (!dot) {
      dot = document.createElement('span');
      dot.className = 'dot';
      dot.id = 'conn-dot';
      dot.title = 'Store link';
      sync.prepend(dot);
    }
    let text = byId('conn-text');
    if (!text) {
      text = document.createElement('span');
      text.id = 'conn-text';
      dot.after(text);
    }
    // OB-201: the dot and its words are one chip in the state's tone — the dot carries the state's shape from the one
    // icon set, the words stay exactly the words. Same elements, same ids; they are only held together.
    let badge = byId('sre-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.id = 'sre-badge';
      badge.className = 'sre-badge';
      dot.before(badge);
      badge.append(dot, text);
    }
    if (window.sreIcon && typeof window.sreIcon.statusDot === 'function') window.sreIcon.statusDot(dot);
    // The toggle belongs beside the badge, as it does on the till and the handhelds.
    const toggle = byId('lang');
    if (toggle && toggle.parentElement !== sync) sync.append(toggle);
    return { dot, text, badge };
  }

  // ── The sync badge — connection · freshness, from the store computer (rule 4) ──────────────────────
  let box = { asked: false, reachable: false, status: null };
  const laneBase = () => (typeof window.laneWriteBase === 'string' ? window.laneWriteBase : null);
  // OB-607: the badge's time of day is the SHOP's clock (the page's shop's day, in the zone the store computer served) —
  // never this device's. The page's bundle runs before this chrome (module scripts run in order).
  const clock = (iso) => window.sreShopDay?.timeOf(iso) ?? '';

  function paintBadge() {
    const els = badgeElements();
    if (!els) return;
    const { dot, text, badge } = els;
    dot.classList.remove('unknown', 'degraded', 'error', 'idle');
    paintBadgeWords(dot, text);
    // the chip's tone follows the dot's class — the one fact, said once, in the dot, the shape, the colour and the words
    const tone = dot.classList.contains('error') ? 'error' : dot.classList.contains('idle') ? 'idle'
      : dot.classList.contains('unknown') || dot.classList.contains('degraded') ? 'degraded' : 'ok';
    if (badge.dataset.tone !== tone) badge.dataset.tone = tone;
  }
  function paintBadgeWords(dot, text) {
    // A page that could not read its own registers says so first — the link to the store is one fact. Batch 17 (D-069): but
    // when the store computer itself answers, the link is not what is missing — it says the figures are not known instead.
    if (window.sreBlind === true && !(box.asked && box.reachable)) { dot.classList.add('unknown'); text.textContent = t('notConnected'); return; }
    if (window.sreBlind === true) { dot.classList.add('degraded'); text.textContent = t('figuresNotKnown'); return; }
    if (laneBase() === null) { dot.classList.add('idle'); text.textContent = t('notConnected'); return; }
    if (!box.asked) { dot.classList.add('idle'); text.textContent = t('checkingBox'); return; }
    // Batch 17 (D-069): what did not answer, in plain words — the till service not running at all, the till's socket not
    // answering while the store computer is on, a refusal with its code, or only a slow answer (amber, asked again).
    if (!box.reachable) {
      if (box.why === 'slow') { dot.classList.add('degraded'); text.textContent = t('boxSlow'); return; }
      dot.classList.add('error');
      text.textContent = box.why === 'down' ? t('tillNotRunning') : box.why === 'refused' ? t('boxRefused').replace('{n}', String(box.code ?? '')) : t('boxNotAnswering');
      return;
    }
    if (box.laneDown) { dot.classList.add('error'); text.textContent = t('tillLinkDown'); return; }
    const s = box.status;
    const when = s.lastContactAt ? ` · ${t('lastContact')} ${clock(s.lastContactAt)}` : '';
    if (s.cloud === 'online') { text.textContent = `${t('connected')}${when}`; return; }
    dot.classList.add(s.cloud === 'unknown' || s.cloud === 'starting' ? 'idle' : 'degraded');
    text.textContent = `${s.cloud === 'offline' ? t('noCloud') : s.cloud === 'login_refused' ? t('cloudLoginRefused') : s.cloud === 'not_configured' ? t('cloudNotSetUp') : t('cloudUnknown')}${when}`;
  }

  /** One status read: its answer, or why there was none — 'slow' (no answer in time), 'down' (no connection), 'refused' (a code). */
  async function askStatus(url) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(url, { cache: 'no-store', signal: ctl.signal });
      if (!res.ok) return { ok: false, why: 'refused', code: res.status };
      return { ok: true, status: await res.json() };
    } catch (e) {
      return { ok: false, why: e && e.name === 'AbortError' ? 'slow' : 'down' };
    } finally {
      clearTimeout(timer);
    }
  }
  let slowChecks = 0;
  async function refreshBadge() {
    const base = laneBase();
    if (base === null) { paintBadge(); return; }
    // Batch 17 (D-069): the till's socket (another port on this computer) AND, where the store computer serves it, its own
    // answer on this page's address — so "not answering" is said only when it is true, and says which part did not answer.
    const own = typeof window.sreBoxStatusPath === 'string' && window.sreBoxStatusPath.startsWith('/') ? window.sreBoxStatusPath : null;
    const [lane, mine] = await Promise.all([askStatus(`${base}/lane/sync-status`), own === null ? Promise.resolve(null) : askStatus(own)]);
    if (lane.ok) { slowChecks = 0; box = { asked: true, reachable: true, status: lane.status }; }
    else if (mine !== null && mine.ok) { slowChecks = 0; box = { asked: true, reachable: true, status: mine.status, laneDown: lane.why }; }
    else {
      const why = mine !== null && mine.why !== 'slow' ? mine.why : lane.why;
      const code = why === 'refused' ? (mine !== null && mine.why === 'refused' ? mine.code : lane.code) : undefined;
      // one slow answer is not "not answering": the last answer stands, and two in a row are said as slow (amber)
      if (why === 'slow' && slowChecks === 0 && box.reachable) { slowChecks += 1; return; }
      slowChecks += why === 'slow' ? 1 : 0;
      box = { asked: true, reachable: false, status: null, why, ...(code === undefined ? {} : { code }) };
    }
    paintBadge();
    paintStoreComputer();
  }

  // ── The store computer's own red light (audit row 6 · P-08 · P-03) ───────────────────────────────
  // The store computer checks itself every 15 minutes (store-computer status: the last backup, the till's queue, the
  // disk, the database) and its box hands the answer over with the sync status. Anything wrong is a RED banner at the
  // top of every office page — the manager's and owner's home included — in the reader's language, with the words, the
  // shape and the colour. It does not fade and it cannot be dismissed: it goes when the store computer says it is fixed.
  // No banner when the box reports no store-computer check (a box that is not the shop's store computer).
  function paintStoreComputer() {
    let strip = byId('sre-store-alarm');
    const sc = box.reachable && box.status && typeof box.status.storeComputer === 'object' ? box.status.storeComputer : null;
    const alerts = sc && Array.isArray(sc.alerts) ? sc.alerts : [];
    if (alerts.length === 0) { if (strip) strip.hidden = true; return; }
    if (!strip) {
      strip = document.createElement('div');
      strip.id = 'sre-store-alarm';
      strip.className = 'sre-alarm';
      strip.setAttribute('role', 'alert');
      (byId('sre-page') ?? document.body).prepend(strip);
    }
    strip.hidden = false;
    const title = t('storeAlarm');
    const words = alerts.map((a) => (lang() === 'ta' ? a.ta : a.en) || a.en || '');
    const key = `${lang()}|${words.join('|')}`;
    if (strip.dataset.key === key) return;
    strip.dataset.key = key;
    const head = document.createElement('strong');
    const mark = icon('triangle-alert', 22);
    if (mark) head.append(mark);
    head.append(document.createTextNode(title));
    const list = document.createElement('ul');
    for (const w of words) { const li = document.createElement('li'); li.textContent = w; list.append(li); }
    strip.replaceChildren(head, list);
  }

  // ── The "served from this device's cache" strip (P-08) ──────────────────────────────────────────
  // A page may carry its own sharper wording on the element (`data-en` / `data-ta`) — the manager's says
  // "do not close the day on it". Otherwise the one wording. The time is the reader's own local clock.
  function paintStale() {
    let strip = byId('stale');
    if (!strip) {
      strip = document.createElement('p');
      strip.className = 'stale';
      strip.id = 'stale';
      strip.hidden = true;
      strip.setAttribute('role', 'status');
      (byId('sre-page') ?? document.body).prepend(strip);
    }
    const at = window.shellCachedAt;
    strip.hidden = at === undefined;
    if (at === undefined) return;
    const own = strip.dataset[lang()];
    // the words, with the one set's "history" shape before them (OB-201) — the words alone are the message
    let words = strip.querySelector(':scope > .sre-words');
    if (!words) {
      strip.replaceChildren();
      const mark = icon(CHROME_ICONS.stale, 20);
      if (mark) strip.append(mark);
      words = document.createElement('span');
      words.className = 'sre-words';
      strip.append(words);
    }
    setText(words, `${own ?? t('staleShell')} ${window.sreShopDay?.dateTimeOf(at) ?? ''}`); // OB-607: the shop's clock
  }

  // ── Round A (P-08): "the store computer's copy, as head office last sent it at …, N old" ──────────────────
  // Only on a page that asks for it with a `#store-copy` element — a page whose figures come from head office's store
  // setup on the box. The box injects `window.storeCopy` ({ shownAt, ageMinutes } in the shop's clock, or null when head
  // office has sent nothing yet); a page opened off the box gets no injection and the line stays hidden.
  function paintStoreCopy() {
    const strip = byId('store-copy');
    if (!strip || window.storeCopy === undefined) return;
    const copy = window.storeCopy;
    strip.hidden = false;
    if (copy === null || typeof copy !== 'object') { setText(strip, t('storeCopyNone')); return; }
    const n = Math.max(0, Math.floor(Number(copy.ageMinutes) || 0));
    const age = n < 1 ? t('ageJustNow') : n < 60 ? t('ageMinutes').replace('{n}', String(n))
      : n < 60 * 24 ? t('ageHours').replace('{n}', String(Math.floor(n / 60))) : t('ageDays').replace('{n}', String(Math.floor(n / (60 * 24))));
    setText(strip, t('storeCopy').replace('{at}', String(copy.shownAt ?? '')).replace('{age}', age));
  }

  // ── D-11 · D-10 (OB-773 · P-08): a page showing SAMPLE figures offers no action, and says one true thing ─────────
  // Every office page falls back to clearly-marked sample figures (`#sample`) when the store computer did not give it
  // its section. A sample must never carry a real action: so while the strip shows, every button in the page's `main`
  // is switched off — except the ones that only change what is LOOKED at (a filter, a column sort, a tab, "back to the
  // list", or a control the page marks `data-sample-ok`) — and the line under the strip says why, in words. And it says
  // ONE thing: a box-served page (the box injects `window.storeCopy`) says head office has not sent this page's part of
  // the setup; the "as head office last sent it … just now" freshness line is hidden, because the figures shown are not
  // head office's at all. When live figures arrive and the page hides the strip, the buttons come back.
  const SAMPLE_KEEP = '.filter, .sre-sort, [role="tab"], #tabs > button, #back, #back-to-items, [data-sample-ok]';
  const sampleShowing = () => { const s = byId('sample'); return !!s && !s.hidden; };
  function paintSample() {
    const on = sampleShowing();
    let why = byId('sre-sample-why');
    if (on) {
      if (!why) {
        why = document.createElement('p');
        why.id = 'sre-sample-why';
        why.className = 'sample sre-sample-why';
        why.setAttribute('role', 'status');
        byId('sample').after(why);
      }
      if (why.hidden) why.hidden = false;
      setText(why, window.storeCopy !== undefined ? t('sampleNotSent') : t('sampleOffBox'));
      const copy = byId('store-copy');
      if (copy && !copy.hidden) copy.hidden = true;
    } else if (why && !why.hidden) {
      why.hidden = true;
      paintStoreCopy();
    }
    const main = document.querySelector('main');
    if (!main) return;
    for (const b of main.querySelectorAll('button, input[type="submit"], input[type="button"]')) {
      if (on && !b.matches(SAMPLE_KEEP)) {
        if (!b.disabled) { b.disabled = true; b.dataset.sreSampleOff = '1'; }
      } else if (b.dataset.sreSampleOff === '1') {
        b.disabled = false;
        delete b.dataset.sreSampleOff;
      }
    }
  }

  // ── The header line in the reader's language (U0 · G1 of the UI/UX gap audit, 1 Nov 2026 · §1 rule 6) ───────────
  // Every page's header line (`h1.who`) was a text node written once in English: the page repaints its own `#title`
  // on the toggle, the header line stayed. The menu already carries the page's name in both languages, so when the
  // heading IS the menu's name (in either language) the chrome writes it in the reader's language — the same words the
  // rail shows for this screen. A page with its own heading (Today's store workspace line, a page that translates its
  // own h1) is left exactly as the page wrote it. The `#whoami` small and every other child stay where they are.
  function paintHeading() {
    const h1 = document.querySelector('header h1.who');
    if (!h1) return;
    const nav = navigation();
    const place = nav ? currentPlace(nav) : null;
    const label = place && place.item && typeof place.item.label === 'object' && place.item.label !== null ? place.item.label : null;
    if (!label) return;
    const en = String(label.en ?? '');
    const ta = String(label.ta ?? '');
    if (en === '') return;
    const slot = h1.querySelector('#title-text') ?? [...h1.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim() !== '') ?? null;
    if (!slot) return;
    const current = slot.textContent.replace(/\s+/g, ' ').trim();
    if (!(current === en || current === ta || h1.dataset.sreHeading === en)) return;
    h1.dataset.sreHeading = en;
    const want = word(label);
    const text = slot.nodeType === 3 ? `${want}${/\s$/.test(slot.textContent) ? ' ' : ''}` : want;
    if (slot.textContent !== text) slot.textContent = text;
  }

  // U2 (G16): the header's "who" small — a page writes the signed-in person's ID there (`u-mgr`); when the signed pack
  // names that person, the name is shown in its place. Only an id the directory really knows is replaced; anything
  // else stays exactly as the page wrote it (never a guess).
  function paintWhoAmI() {
    const small = document.querySelector('header h1.who #whoami, header #whoami');
    if (!small) return;
    const text = small.textContent ?? '';
    if (text.trim() === '') return;
    const d = directory();
    if (!d || !Array.isArray(d.people) || d.people.length === 0) return;
    const replaced = text.replace(/\bu-[A-Za-z0-9][A-Za-z0-9_.-]*\b/g, (id) => { const hit = d.people.find((p) => p.id === id); return hit ? hit.name : id; });
    if (replaced !== text) small.textContent = replaced;
  }

  // ── The toggle says what you get ─────────────────────────────────────────────────────────────────
  function paintToggle() {
    const toggle = byId('lang');
    if (!toggle) return;
    // OB-201: the globe from the one set before the word; the word is still the whole of the button's text.
    toggle.classList.add('sre-lang');
    const mark = icon(CHROME_ICONS.language, 18);
    if (mark) toggle.replaceChildren(mark, document.createTextNode(t('otherLanguage')));
    else toggle.textContent = t('otherLanguage');
    toggle.setAttribute('aria-label', t('switchLanguage'));
  }

  // ── The menu: what THIS person may open on THIS store computer (§27 role surfaces · P-07) ──────────
  // The box works the list out per request from its role register and the screen's named viewer, and injects it as
  // `window.sreNavigation` — this file only draws it. No injection means the page was opened off the box (a cached
  // shell, a test's static server): then there is no menu and no rail, because there is nothing honest to offer. An
  // empty list comes with its reason, and the reason is shown instead of a blank panel (P-08).
  const navigation = () => (window.sreNavigation && typeof window.sreNavigation === 'object' ? window.sreNavigation : null);
  const word = (pair) => (pair && typeof pair === 'object' ? (pair[lang()] ?? pair.en ?? '') : String(pair ?? ''));
  // A desk shows the rail open beside the page; a phone keeps it as a drawer behind the ☰ button (OB-13, UX-1a).
  const desk = window.matchMedia('(min-width: 1000px)');
  // U5 (G11): a phone — the header shows the page's name ONCE with the badge and the toggle; the breadcrumb goes, and
  // Find and Pin fold into the menu drawer so the first screenful is the page's first task.
  const phone = window.matchMedia('(max-width: 519px)');
  let topTools = null; // { line, where, pin, findWrap, count } — kept by reference: the menu's own repaint detaches them on a phone
  let drawerOpen = false;

  // The shell: the rail first in <body>, then the page — everything the page had in <body>, moved as one into
  // `.sre-page` so its own column layout is untouched (node identity, listeners and ids all survive a move).
  // Scripts stay where they are; anything fixed to the viewport (a sheet, a banner) is unaffected either way.
  function shell(panel) {
    let page = byId('sre-page');
    if (!page) {
      page = document.createElement('div');
      page.id = 'sre-page';
      page.className = 'sre-page';
      for (const child of [...document.body.children]) {
        if (child === panel || child.tagName === 'SCRIPT') continue;
        page.append(child);
      }
      document.body.prepend(page);
      document.body.classList.add('sre-shell');
    }
    if (panel.parentElement !== document.body || document.body.firstElementChild !== panel) document.body.prepend(panel);
    return page;
  }

  function menuElements() {
    const header = document.querySelector('header');
    if (!header) return null;
    let button = byId('sre-menu-button');
    let panel = byId('sre-menu');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.id = 'sre-menu-button';
      button.className = 'sre-menu-button';
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-controls', 'sre-menu');
      header.prepend(button);
    }
    if (!panel) {
      panel = document.createElement('nav');
      panel.id = 'sre-menu';
      panel.className = 'sre-menu';
      panel.hidden = true;
      shell(panel);
      button.addEventListener('click', () => toggleMenu());
      panel.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !desk.matches) { toggleMenu(false); button.focus(); }
      });
      desk.addEventListener('change', () => layout());
      phone.addEventListener('change', () => foldTopline());
    }
    return { button, panel };
  }

  // On a desk the rail is simply there: open, no button, nothing to dismiss. On a phone the button and the drawer
  // state decide, and a scrim behind the open drawer closes it on a tap, like Escape does.
  function layout() {
    const els = menuElements();
    if (!els) return;
    const { button, panel } = els;
    foldTopline(); // U5: the menu was just redrawn — Find and Pin go back where the width says
    if (desk.matches) {
      panel.hidden = false;
      button.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      scrim(false);
      return;
    }
    button.hidden = false;
    panel.hidden = !drawerOpen;
    button.setAttribute('aria-expanded', String(drawerOpen));
    scrim(drawerOpen);
  }

  function scrim(on) {
    let el = byId('sre-scrim');
    if (!on) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('button');
      el.type = 'button';
      el.id = 'sre-scrim';
      el.className = 'sre-scrim';
      el.addEventListener('click', () => { toggleMenu(false); const b = byId('sre-menu-button'); if (b) b.focus(); });
      document.body.append(el);
    }
    el.setAttribute('aria-label', t('closeScreens'));
  }

  function toggleMenu(open) {
    const els = menuElements();
    if (!els) return;
    if (desk.matches) return; // the rail stands open on a desk; there is nothing to toggle
    drawerOpen = open === undefined ? els.panel.hidden : open;
    layout();
    if (drawerOpen) {
      const first = els.panel.querySelector('a[aria-current="page"]') ?? els.panel.querySelector('a');
      if (first) first.focus();
    }
  }

  // The box says which items open the screen being served. Where several do — the admin screen has an item per
  // tab — the one whose `?tab=` matches the address is current, or the plain one when no tab was asked for.
  function isCurrent(item) {
    if (item.current !== true) return false;
    const asked = new URLSearchParams(window.location.search).get('tab');
    // D-207: a menu alias (Pricing) opens another page on its own tab (`opens`): that tab is the one it stands for
    const own = new URLSearchParams(String(item.opens ?? item.path).split('?')[1] ?? '').get('tab');
    if (asked !== own) return false;
    // D-207 (outside re-audit, 14 Dec 2026): several menu screens served by one page (Products, Pricing, Promotions) are
    // each "this page" — only the one whose own address is open is marked open; the first when none is.
    const same = (navigation()?.groups ?? []).flatMap((g) => g.items ?? []).filter((i) => i.current === true && new URLSearchParams(String(i.opens ?? i.path).split('?')[1] ?? '').get('tab') === own);
    if (same.length < 2) return true;
    const here = (path) => String(path).split('?')[0].replace(/\/+$/, '');
    const exact = same.find((i) => here(i.path) === here(window.location.pathname));
    return (exact ?? same[0]).path === item.path;
  }

  // W3 · M36-FR-02 (OB-321): the shop's own name and colours, as head office signed them into the pack this store computer
  // holds (`window.sreBrand`, no network). Absent → the menu keeps its own words; a colour is used only when it is a hex.
  function shopBrand() {
    const b = window.sreBrand;
    if (!b || typeof b !== 'object') return null;
    const hex = (v) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : null);
    const name = typeof b.productName === 'string' && b.productName.trim() !== '' ? b.productName.trim() : null;
    return { name, primary: hex(b.colours?.primary), onPrimary: hex(b.colours?.onPrimary) };
  }

  function brand() {
    const own = shopBrand();
    const block = document.createElement('div');
    block.className = 'brand';
    if (own) block.setAttribute('data-shop-brand', '');
    const mark = document.createElement('span');
    mark.className = 'mark';
    mark.setAttribute('aria-hidden', 'true');
    if (own?.name) {
      mark.textContent = own.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase();
      if (own.primary && own.onPrimary) { mark.style.background = own.primary; mark.style.color = own.onPrimary; }
    } else {
      // Batch 12 (the owner's look): the SRE gold hexagon with the basket — the stylesheet draws it (a mask in gold), no file to fetch (P-01).
      block.classList.add('sre-logo');
    }
    const words = document.createElement('span');
    const name = document.createElement('b');
    name.textContent = own?.name ?? 'Retail OS';
    const what = document.createElement('small');
    what.textContent = own?.name ? t('workspace') : t('productLine');
    words.append(name, what);
    block.append(mark, words);
    return block;
  }

  let menuDrawnOnce = false; // D-159: set by the first drawing of the menu on this page
  function paintMenu() {
    const nav = navigation();
    if (!nav) return;
    const els = menuElements();
    if (!els) return;
    const { button, panel } = els;
    // the one set's menu shape (OB-201) where the ☰ glyph was, then the word — the word is the button's name
    const menuMark = icon(CHROME_ICONS.menu, 20);
    if (menuMark) button.replaceChildren(menuMark, document.createTextNode(t('screens')));
    else button.textContent = `☰ ${t('screens')}`;
    panel.setAttribute('aria-label', t('screens'));
    // Batch 17 (D-068): where the person had scrolled the list to — this drawing's, or the last page's on this device.
    const keptScroll = panel.querySelector('.groups')?.scrollTop ?? railScroll();
    panel.replaceChildren(brand());
    const groups = Array.isArray(nav.groups) ? nav.groups : [];
    if (groups.length === 0) {
      const why = document.createElement('p');
      why.className = 'who-can';
      why.textContent = nav.why === 'no_roles' ? t('noRoles') : t('noUser');
      panel.append(why);
      layout();
      return;
    }
    // Batch 12 (the owner's look): the store's name stands at the foot of the rail, above the person — drawn below.
    // Batch 15: the store's town or city under its name, when store setup holds one; nothing when it does not.
    const branch = nav.branch && typeof nav.branch.name === 'string' && nav.branch.name !== '' ? branchCard(nav.branch.name, typeof nav.branch.town === 'string' ? nav.branch.town.trim() : '') : null;
    // The groups scroll on their own between the branch card and the person, so the person is always in view at the
    // foot however long the list (OB-16); the current link is scrolled into view.
    const scroller = document.createElement('div');
    scroller.className = 'groups';
    panel.append(scroller);
    noteVisit(nav);
    // W1: what this person keeps at the top (pinned) and what they opened last (recent) — this browser's own memory,
    // only ever screens the rail already offers them (a pin to a screen they lost is simply not drawn).
    const offered = new Map(groups.flatMap((g) => (g.items ?? []).map((item) => [item.id, item])));
    const pins = remembered('pins').filter((id) => offered.has(id));
    const here = currentPlace(nav)?.item.id ?? null;
    const recent = remembered('recent').filter((id) => offered.has(id) && id !== here && !pins.includes(id)).slice(0, 5);
    if (pins.length > 0) scroller.append(quickSection('pinned', t('pinned'), pins.map((id) => offered.get(id))));
    if (recent.length > 0) scroller.append(quickSection('recent', t('recent'), recent.map((id) => offered.get(id))));
    const quick = new Set([...pins, ...recent]);
    const total = groups.reduce((n, g) => n + (g.items ?? []).length, 0);
    const opened = rememberedObject('open');
    // D-027 / D-007: a person with a daily list sees THAT list open and every other screen they may open under one
    // closed "More" — nothing removed, no permission changed (the box still sends every screen the role opens). "More"
    // opens itself when the page being shown lives in it, or while a search finds something in it.
    // Batch 17 (D-068, owner 19 Nov 2026: "left side panel automatically closed and comes to the top"): once the person
    // opens "More" it STAYS open on every page they go to, on this device, until they close it — as each workspace does.
    const more = groups.some((g) => g.key === 'Daily') && groups.length > 1 ? moreSection() : null;
    if (more) {
      const inMore = groups.some((g) => g.key !== 'Daily' && (g.items ?? []).some((item) => isCurrent(item)));
      setMoreOpen(more.section, inMore || opened.More === true);
    }
    for (const [index, group] of groups.entries()) {
      const key = typeof group.key === 'string' ? group.key : `g${index}`;
      const section = document.createElement('div');
      section.className = 'group-section';
      section.dataset.key = key;
      const title = document.createElement('p');
      title.className = 'group';
      const list = document.createElement('ul');
      list.id = `sre-group-${index}`;
      // OB-201: on the rail each SCREEN carries its shape, so the workspace heading is words alone — one icon per row,
      // never two stacked. The workspace's own shape (GROUP_ICONS) is still the Today page's workspace tiles'.
      // W1: a short list stands open; a long one opens only the person's daily work, the workspace they are in and the
      // ones they opened themselves — every heading is a button that shows or hides its screens, so a long list is a
      // dozen plain headings instead of a hundred links.
      const isHere = (group.items ?? []).some((item) => isCurrent(item));
      const open = total <= 24 || key === 'Daily' || isHere || opened[key] === true;
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'group-toggle';
      toggle.setAttribute('aria-controls', list.id);
      toggle.append(document.createTextNode(word(group.group)));
      toggle.addEventListener('click', () => {
        const nowOpen = toggle.getAttribute('aria-expanded') !== 'true';
        const all = rememberedObject('open');
        all[key] = nowOpen;
        remember('open', all);
        setOpen(section, nowOpen);
        filterMenu(byId('sre-find')?.value ?? '');
      });
      title.append(toggle);
      for (const item of group.items ?? []) {
        if (quick.has(item.id)) continue; // D-205 rule 6: a pinned or recent screen is shown once, at the top
        const li = document.createElement('li');
        li.dataset.find = findText(item, group);
        li.append(railLink(item, true));
        list.append(li);
      }
      section.append(title, list);
      if (list.children.length === 0) continue; // every screen of it is pinned or recent, above
      setOpen(section, open);
      (more && key !== 'Daily' ? more.body : scroller).append(section);
    }
    if (more) scroller.append(more.section); // after the daily list, which the box always sends first
    // OB-972 (P-08 — nothing hidden silently): while "Simple shop" hides screens from this person's menu, its last line says
    // how many, and links to Settings where it is switched off (or, for someone who cannot open Settings, says whom to ask).
    const simple = nav.simpleShop && Number.isInteger(nav.simpleShop.hidden) && nav.simpleShop.hidden > 0 ? nav.simpleShop : null;
    if (simple) {
      const line = document.createElement('p');
      line.className = 'who-can sre-simple-shop';
      line.style.marginTop = '8px';
      line.append(document.createTextNode(`${t('simpleShopOn').replace('{n}', String(simple.hidden))} `));
      if (typeof simple.settingsPath === 'string' && simple.settingsPath.startsWith('/')) {
        const a = document.createElement('a');
        a.href = `${simple.settingsPath}#simple-shop`;
        a.textContent = t('simpleShopShowAll');
        a.style.cssText = 'color:var(--on-rail);text-decoration:underline;font-weight:600'; // inline: the shared CSS is another change's
        line.append(a);
      } else line.append(document.createTextNode(t('simpleShopAsk')));
      scroller.append(line);
    }
    if (branch) panel.append(branch);
    panel.append(personCard(nav));
    // Batch 18a: the box's Sign out bar moves into the menu, under the person — part of the menu, never floating over the
    // page (it used to sit fixed at the bottom right and covered the page's own boxes). On a phone the menu is a drawer and
    // the avatar at the top right offers the same Sign out (it presses this button).
    const boxBar = byId('sre-office-bar') ?? keptOfficeBar; // kept: the menu is redrawn (a language switch) and takes it along
    if (boxBar) {
      keptOfficeBar = boxBar;
      boxBar.removeAttribute('style');
      boxBar.classList.add('sre-office-bar-in-menu');
      boxBar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin:8px 0 0;padding:0 8px;color:var(--on-rail);font-size:14px';
      const name = boxBar.querySelector('span');
      if (name) name.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0';
      const press = boxBar.querySelector('button');
      if (press) { press.removeAttribute('style'); press.className = 'sre-sign-out'; press.style.cssText = 'color:var(--on-rail);border-color:var(--rail-line);flex:none'; }
      panel.append(boxBar);
    }
    // Round 4c: "Sign out" inside the product's own menu, under the person — where the box drew no Sign out bar of its
    // own (the hosted copy: the front signed the person in, and its door ends the session). A plain same-origin POST.
    const out = window.sreSignOut && typeof window.sreSignOut.action === 'string' && window.sreSignOut.action.startsWith('/') ? window.sreSignOut.action : null;
    if (out !== null && !byId('sre-office-bar')) {
      const form = document.createElement('form');
      form.method = 'post'; form.action = out; form.id = 'sre-sign-out';
      const b = document.createElement('button');
      b.type = 'submit'; b.className = 'sre-sign-out'; b.textContent = t('signOut');
      form.append(b);
      panel.append(form);
    }
    filterMenu(byId('sre-find')?.value ?? '');
    layout();
    // Batch 17 (D-068): the list stays where the person left it, and the page being shown is in view — moved only as far as
    // it takes to show it, never back to the top.
    scroller.scrollTop = keptScroll;
    scroller.addEventListener('scroll', () => { rememberRailScroll(scroller.scrollTop); }, { passive: true });
    // D-159 (owner, 1 Dec 2026): the page's link is brought into view on the page's FIRST drawing only. A redraw — Today
    // refreshes itself every 10 s on the store computer and redraws the chrome; a language switch; a pin — keeps the list
    // exactly where the person scrolled it: bringing Today's (first) link back into view pulled the list to the top.
    const firstDrawing = !menuDrawnOnce;
    menuDrawnOnce = true;
    const current = firstDrawing ? scroller.querySelector('.group-section a[aria-current="page"]') : null;
    if (current && current.offsetParent !== null) {
      const top = current.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      const bottom = top + current.getBoundingClientRect().height;
      if (top < 0 || bottom > scroller.clientHeight) {
        scroller.scrollTop = Math.max(0, scroller.scrollTop + (top < 0 ? top - 8 : bottom - scroller.clientHeight + 8));
      }
    }
    if (scroller.offsetParent !== null) rememberRailScroll(scroller.scrollTop); // a closed drawer (a phone) keeps the last place
  }
  // Batch 17 (D-068): the rail's scroll position, per person on this device (a convenience: none kept means the top).
  function railScroll() {
    try { const v = Number(window.localStorage.getItem(storeKey('scroll'))); return Number.isFinite(v) && v > 0 ? v : 0; } catch { return 0; }
  }
  let scrollSaveQueued = false;
  function rememberRailScroll(top) {
    if (scrollSaveQueued) return;
    scrollSaveQueued = true;
    setTimeout(() => {
      scrollSaveQueued = false;
      const list = byId('sre-menu')?.querySelector('.groups');
      if (list && list.offsetParent === null) return;
      try { window.localStorage.setItem(storeKey('scroll'), String(Math.round(list?.scrollTop ?? top))); } catch { /* a convenience only */ }
    }, 120);
  }

  // ── W1: the rail's own parts ─────────────────────────────────────────────────────────────────────────────────
  /** A rail link: the screen's shape from the one set, then its name (OB-201); the name alone is the link's text. */
  function railLink(item, main) {
    const link = document.createElement('a');
    link.href = item.path;
    const shape = itemIcon(item);
    if (shape) link.append(shape);
    link.append(document.createTextNode(word(item.label)));
    // Batch 17 · OB-855 (owner, 19 Nov 2026): ONE language at a time. The row says the screen's name in the reader's language
    // only — batch 12's second line in the other language is gone; the Tamil name is shown when Tamil is chosen.
    if (main && isCurrent(item)) link.setAttribute('aria-current', 'page');
    if (!main) link.className = 'sre-quick-link';
    return link;
  }
  function quickSection(key, heading, items) {
    const section = document.createElement('div');
    section.className = 'group-section sre-quick';
    section.dataset.key = key;
    const title = document.createElement('p');
    title.className = 'group sre-quick-title';
    title.textContent = heading;
    const list = document.createElement('ul');
    for (const item of items) {
      const li = document.createElement('li');
      li.dataset.find = findText(item, null);
      li.append(railLink(item, false));
      list.append(li);
    }
    section.append(title, list);
    return section;
  }
  /** D-027: the one closed "More" heading; every workspace that is not the daily list is drawn inside its body. */
  function moreSection() {
    const section = document.createElement('div');
    section.className = 'sre-more';
    section.dataset.key = 'More';
    const title = document.createElement('p');
    title.className = 'group';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'group-toggle sre-more-toggle';
    toggle.setAttribute('aria-controls', 'sre-more-body');
    toggle.textContent = t('more');
    const body = document.createElement('div');
    body.id = 'sre-more-body';
    body.className = 'sre-more-body';
    toggle.addEventListener('click', () => {
      const nowOpen = toggle.getAttribute('aria-expanded') !== 'true';
      // Batch 17 (D-068): remembered, like a workspace heading — it stays as the person left it on the next page.
      const all = rememberedObject('open');
      all.More = nowOpen;
      remember('open', all);
      setMoreOpen(section, nowOpen);
      filterMenu(byId('sre-find')?.value ?? '');
    });
    title.append(toggle);
    section.append(title, body);
    return { section, body };
  }
  function setMoreOpen(section, open) {
    const toggle = section.querySelector('.sre-more-toggle');
    const body = section.querySelector('.sre-more-body');
    if (toggle) toggle.setAttribute('aria-expanded', String(open));
    section.dataset.open = String(open);
    if (body) body.hidden = !open;
  }
  function setOpen(section, open) {
    const toggle = section.querySelector('.group-toggle');
    const list = section.querySelector('ul');
    if (toggle) toggle.setAttribute('aria-expanded', String(open));
    section.dataset.open = String(open);
    if (list) list.hidden = !open;
  }
  /** Everything a person might type to find a screen: its name and plain words in both languages, its workspace's name. */
  function findText(item, group) {
    const both = (pair) => (pair && typeof pair === 'object' ? `${pair.en ?? ''} ${pair.ta ?? ''}` : String(pair ?? ''));
    return `${both(item.label)} ${both(item.words)} ${group ? both(group.group) : ''}`.toLowerCase();
  }

  // This browser's memory of the rail (pins, recent, open workspaces) — per person, a convenience only: it may be empty
  // or refused (a private window), and the rail is whole without it. Never a fact anybody else relies on.
  const storeKey = (what) => `sre.rail.${what}.${String(navigation()?.userId ?? 'nobody')}`;
  function remembered(what) {
    try { const v = JSON.parse(window.localStorage.getItem(storeKey(what)) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
  }
  function rememberedObject(what) {
    try { const v = JSON.parse(window.localStorage.getItem(storeKey(what)) ?? '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
  }
  function remember(what, value) {
    try { window.localStorage.setItem(storeKey(what), JSON.stringify(value)); } catch { /* the rail works without it */ }
  }
  let visited = false;
  function noteVisit(nav) {
    if (visited) return;
    const place = currentPlace(nav);
    if (!place) return;
    visited = true;
    remember('recent', [place.item.id, ...remembered('recent').filter((id) => id !== place.item.id)].slice(0, 8));
  }
  function togglePin() {
    const place = currentPlace(navigation());
    if (!place) return;
    const pins = remembered('pins');
    remember('pins', pins.includes(place.item.id) ? pins.filter((id) => id !== place.item.id) : [...pins, place.item.id]);
    paintMenu();
    paintTopline();
  }


  // ── Icons (UX-2b · OB-201 "Icons A"): the ONE set, packages/ui/web/sre-icons.js (`window.sreIcon`), loaded before
  // every page's own script — thin line, 1.5px, 24 grid, inline SVG, no network (P-01). The chrome only says WHICH
  // shape fits what: a workspace (by its English name), a screen on the rail (by the catalogue's item id), and the
  // few figure names the Today page asks for. Every one is drawn beside its word, never instead of it; a name the set
  // does not know draws nothing and the word stands alone. tests/guardrails/every-icon-comes-from-the-one-set.test.ts
  // proves every name here is in the set and every item in apps/web-erp/src/navigation.ts has one.
  const GROUP_ICONS = Object.freeze({
    'Your daily work': 'calendar-check',
    'Today & approvals': 'layout-dashboard',
    'Products & prices': 'tag',
    'Buying from suppliers': 'shopping-cart',
    'Goods coming in': 'package-check',
    'Stock & counts': 'warehouse',
    'Waste, expiry & returns': 'trash',
    'Shelves & shop floor': 'store',
    'Customers & service': 'users',
    'Sales & service': 'receipt',
    'Online orders & delivery': 'truck',
    'Fresh food & café': 'chef-hat',
    'Cash, accounts & GST': 'wallet',
    'Staff, rota & tasks': 'clipboard-list',
    'My work & pay': 'user-round',
    'Checks & investigations': 'shield-alert',
    'Reports & figures': 'chart-column',
    'Setup, people & access': 'shield-check',
    'Tills, devices & connections': 'monitor',
    'Open a device screen': 'monitor-smartphone',
  });
  const ITEM_ICONS = Object.freeze({
    'dashboard': 'layout-dashboard',
    'approval-requests': 'badge-check',
    'products': 'package',
    'pricing': 'tag',
    'promotions': 'percent',
    'category-policy': 'layers',
    'product-publish-review': 'send',
    'data-quality': 'list-checks',
    'buying': 'shopping-cart',
    'suppliers': 'factory',
    'supplier-bills': 'file-text',
    'goods-receipt': 'package-check',
    'indents': 'clipboard-list',
    'counts': 'scan-barcode',
    'count-plans': 'calendar-check',
    'transfers': 'arrow-left-right',
    'stock-ledger': 'history',
    'quarantine': 'shield-alert',
    'stock-adjustments': 'sliders',
    'opening-stock-cost': 'indian-rupee',
    'waste': 'trash',
    'write-off-capture': 'package-minus',
    'stock-health': 'activity',
    'held-returns': 'rotate-ccw',
    'unsellable': 'search-x',
    'merchandising': 'layout-grid',
    'expiry': 'calendar-clock',
    'recall-trace': 'shield-alert',
    'production': 'chef-hat',
    'warehouse-supervisor': 'warehouse',
    'finance': 'landmark',
    'day-book': 'book-open',
    'finance-close': 'calendar-days',
    'company-report': 'building', // OB-391
    'reconciliation': 'git-compare-arrows',
    'gst-reconciliation': 'git-merge',
    'gst-returns': 'receipt-text',
    'itc-review': 'file-text',
    'epr': 'trash', // R4 Lane 1 (B20–B22): the EPR registers page — this one line only
    'online-store': 'receipt-text', // R4 Lane 2
    'product-content': 'package', // R4 Lane 2
    // Round 4a (products and prices): icons already in the set.
    'product-details': 'package', 'product-categories': 'layers', 'product-merges': 'git-merge', 'tax-rates': 'receipt', 'price-lists': 'indian-rupee', 'offer-results': 'chart-column',
    'payroll': 'banknote',
    'my-payslip': 'wallet',
    'ess': 'user-round',
    'rostering': 'calendar',
    'schedule': 'calendar-clock',
    // ── R4 Lane 3: the insight pages (existing icons only) ──
    'customers': 'users',
    'basket-affinity': 'shopping-basket',
    'demand-events': 'calendar-days',
    'morning-brief': 'book-open',
    'owner-alerts': 'shield-alert', // OB-288 lane 4 · P2 — an icon already in the set
    // ── end R4 Lane 3 ──
    // R4 Lane 4 — begin: the two new pages' menu icons, from icons already in the set (no restyle).
    'supplier-scorecard': 'list-checks',
    // QG-02 lane 1 R4: the four new pages' menu icons, from icons already in the set.
    'blanket-orders': 'files',
    'dock-diary': 'truck',
    'promotion-funding': 'banknote',
    'rebates': 'percent', // QG-02 · OB-404 — an icon already in the set
    'scrap': 'package-minus', // round 6 · M28-FR-02 — an icon already in the set
    'packaging': 'boxes', // round 6 · M28-FR-03 — an icon already in the set
    'branch-compare': 'chart-column', // round 6 · M29-FR-02 — an icon already in the set
    'shelf-tags': 'tag', // round 7 · OB-505 — an icon already in the set
    'esl': 'tag', // U6 · electronic shelf labels — the same shelf-label shape, an icon already in the set
    'quotations': 'file-text', // round 7 · OB-506 — an icon already in the set
    'certificates': 'badge-check', // round 8 · OB-522 — an icon already in the set
    'findings': 'clipboard-check', // OB-609 — an icon already in the set
    'staff': 'users', // Round 4c — an icon already in the set
    'posh-committee': 'book', // Round 4c — an icon already in the set
    'branches': 'store', // Round 4c — an icon already in the set
    'do-not-contact': 'message-circle', // Round 4c — an icon already in the set
    'posting-map': 'book-open', // Round 4d — an icon already in the set
    'settlement': 'banknote', // W3 — an icon already in the set
    'bank-reconciliation': 'banknote', // U6 — an icon already in the set
    'payables-receivables': 'book-open', // U6 — an icon already in the set
    'facilities-setup': 'wrench', // Round 4d — an icon already in the set
    'production-recipes': 'chef-hat', // Round 4d — an icon already in the set
    'production-costs': 'banknote', // W4 — an icon already in the set
    'data-requests': 'shield-check', // W3 — an icon already in the set
    'customer-value': 'chart-column', // W3 — an icon already in the set
    'message-queue': 'message-circle', // W3 — an icon already in the set
    'compensation-limits': 'banknote', // W3 — an icon already in the set
    'auto-approve': 'shield-check', // CR-01 OI-12 — an icon already in the set
    'compensation': 'banknote', // U6 — an icon already in the set
    'satisfaction': 'clipboard-check', // U6 — an icon already in the set
    'consent-check': 'shield-check', // U6 — an icon already in the set
    'gift-cards': 'ticket', // W3 — an icon already in the set
    'partner-webhooks': 'send', // Wave 3 — an icon already in the set
    'partners': 'key-round', // Wave 3 — an icon already in the set
    'keys': 'key-round', // U6 · keys and credentials — an icon already in the set
    'developer-docs': 'book-open', // Wave 3 — an icon already in the set
    'floor-devices': 'tag', // Wave 3 — an icon already in the set
    'branding': 'store', // Wave 3 — an icon already in the set
    'old-system': 'history', // W3 — an icon already in the set
    'cert-in': 'shield-check', // Round 4c — an icon already in the set
    'emergency-access': 'key-round', // Wave 3 — an icon already in the set
    'training-checks': 'badge-check', // Wave 3 · OB-675 — an icon already in the set
    'safety-incidents': 'shield-alert', // Wave 3 — an icon already in the set
    'ops-alerts': 'triangle-alert', // Wave 3 — an icon already in the set
    'failed-jobs': 'history', // W4 — an icon already in the set
    'compliance-registers': 'shield-check', // W5 — an icon already in the set
    'payroll-legal': 'scale', // W5 · OB-684 — an icon already in the set
    'document-retention': 'files', // Wave 3 — an icon already in the set
    'sales-commission': 'percent', // Wave 3 — an icon already in the set
    'space-setup': 'boxes', // Wave 2 — an icon already in the set
    'display-contracts': 'banknote', // Wave 2 — an icon already in the set
    'range-clusters': 'calendar-days', // Wave 2 — an icon already in the set
    'product-checks': 'clipboard-check', // Wave 2 — an icon already in the set
    'switches': 'history',
    'planogram-compliance': 'layout-grid',
    'floor-heat-map': 'layout-dashboard', // OB-288 P2 (OB-308) — an icon already in the set
    'requisitions': 'clipboard-list',
    // R4 Lane 4 — end
    'checklist': 'clipboard-check',
    'users': 'users-round',
    'organisation': 'building',
    'delegation': 'git-branch',
    'incidents': 'life-buoy',
    'store-computers': 'database',
    'scales': 'scale',
    'support-access': 'key-round',
    'fleet': 'monitor',
    'integration-health': 'plug',
    'facilities': 'wrench',
    'food-safety': 'thermometer',
    'price-integrity': 'barcode',
    'store-tasks': 'list-plus',
    'my-tasks': 'check-square',
    'waste-analytics': 'trending-down',
    'ai': 'sparkles',
    'migration': 'database-backup',
    'store-setup': 'settings',
    'document-templates': 'files',
    'settings': 'settings-2',
    'audit': 'history',
    'operations': 'shield-alert',
    'loss-prevention': 'fingerprint',
    'reporting': 'chart-column',
    'service': 'headphones',
    'stored-value': 'ticket',
    'service-desk': 'message-circle',
    'ai-drafts': 'message-square-plus',
    'substitution-exceptions': 'repeat',
    'return-governance': 'circle-dollar-sign',
    'cash-office': 'calculator',
    'risk-acceptance': 'hand',
    'gates': 'badge-check', // OB-288 gates lane (QG-12) — an icon already in the set
    'access-review': 'users-round', // OB-288 lane 1 · P1 — an icon already in the set
    'help': 'book-open', // OB-288 LP/workforce package — an icon already in the set
    'adoption': 'clipboard-check', // OB-288 LP/workforce package — an icon already in the set
    'appointment-letters': 'file-text', // OB-288 LP/workforce package — an icon already in the set
    'related-parties': 'shield-check', // OB-288 LP/workforce package — an icon already in the set
    'rollout': 'sliders', // OB-288 P4 — an icon already in the set
    'tally-files': 'book-open', // OB-288 P5 (OB-293) — an icon already in the set
    'dispatch': 'truck', // OB-288 fulfilment & delivery — an icon already in the set
    'loyalty-desk': 'badge-check', // OB-288 wave 3 (OB-329 · OB-295) — an icon already in the set
    'online-orders': 'package-check', // W3 (M18) — an icon already in the set
    'delivery-area': 'truck', // W3 (M18-FR-01/03) — an icon already in the set
    'order-refunds': 'indian-rupee', // OB-288 wave 3 (M18-FR-04) — an icon already in the set
    'campaigns': 'send', // OB-288 wave 3 (M21-FR-01) — an icon already in the set
    'b2b': 'building', // OB-288 commercial desks (M22) — an icon already in the set
    'supplier-submissions': 'package-check', // OB-288 commercial desks (M24) — an icon already in the set
    'rfq': 'send', // U6 (M06-FR-02 · M24-FR-01) — an icon already in the set
    'supplier-claims': 'package-minus', // U6 (M07-FR-03 · M24-FR-02) — an icon already in the set
    'concessions': 'store', // OB-288 commercial desks (M27) — an icon already in the set
    'approval-rules': 'sliders', // OB-288 lane 1 · P1 — an icon already in the set
    'day-reopen': 'lock',
    'data-io': 'arrow-up-down',
    'workforce': 'users',
    'till': 'scan-line',
    'owner-figures': 'chart-line',
    'warehouse-handheld': 'boxes',
    'picker-handheld': 'shopping-basket',
    'driver-handheld': 'navigation',
    'posh-report': 'book',
  });
  // The Today page's figure tiles (app.js) name their figure, not a shape.
  const FIGURE_ICONS = Object.freeze({ rupee: 'indian-rupee', check: 'circle-check', alert: 'triangle-alert', cloud: 'upload', list: 'list' });
  // The chrome's own controls.
  const CHROME_ICONS = Object.freeze({ menu: 'menu', find: 'search', language: 'globe', branch: 'store', update: 'refresh-cw', stale: 'history' });

  /** The set's name for what the chrome or a page asked for: a workspace, a figure, or a name already in the set. */
  const shapeFor = (name) => GROUP_ICONS[name] ?? FIGURE_ICONS[name] ?? name;
  function icon(name, size) {
    if (typeof window.sreIcon !== 'function') return null;
    return window.sreIcon(shapeFor(name), size);
  }
  const itemIcon = (item) => (item && typeof item.id === 'string' && ITEM_ICONS[item.id] ? icon(ITEM_ICONS[item.id], 18) : null);

  // ── The branch and the person (OB-16): the rail names the shop and the person, as head office named them ──
  // The pack carries the branch's name and, when head office sent one, the person's name and role. Without them the
  // rail still says WHO by id — never a blank, never an invented name.
  function branchCard(name, town) {
    const card = document.createElement('div');
    card.className = 'branch';
    const mark = document.createElement('span');
    mark.className = 'mark';
    mark.setAttribute('aria-hidden', 'true');
    const shop = icon(CHROME_ICONS.branch, 20);
    if (shop) mark.append(shop); else mark.textContent = '⌂';
    const words = document.createElement('span');
    const b = document.createElement('b');
    b.textContent = name;
    const small = document.createElement('small');
    small.textContent = t('branchWorkspace');
    words.append(b);
    if (town) { const place = document.createElement('small'); place.className = 'town'; place.textContent = town; words.append(place); }
    words.append(small);
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.setAttribute('aria-hidden', 'true');
    card.append(mark, words, dot);
    return card;
  }
  // D-189: the person's role in the language shown — the role catalogue's Tamil name when the box carries it.
  const personRole = (person) => (lang() === 'ta' && typeof person.roleTa === 'string' && person.roleTa !== '' ? person.roleTa : person.role);
  function personCard(nav) {
    const person = nav.person && typeof nav.person.name === 'string' && nav.person.name !== '' ? nav.person : null;
    if (!person) {
      const who = document.createElement('p');
      who.className = 'who-can';
      who.textContent = `${t('screensFor')} `;
      const name = document.createElement('b');
      name.textContent = String(nav.userId ?? '');
      who.append(name);
      return who;
    }
    const card = document.createElement('div');
    card.className = 'person';
    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = person.name.split(/\s+/).filter((w) => /^[A-Za-z\u0B80-\u0BFF]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '•';
    const words = document.createElement('span');
    const b = document.createElement('b');
    b.textContent = person.name;
    const small = document.createElement('small');
    small.textContent = personRole(person) ?? String(nav.userId ?? '');
    words.append(b, small);
    card.append(avatar, words);
    return card;
  }

  // ── The top line (OB-16): where you are, and a way to find any screen you may open ──────────────────────
  // The breadcrumb is read off the rail — the group and the item that are current — never typed on a page. The search
  // filters the rail's own links as you type (a screen you may not open is not in the rail, so it cannot be found);
  // Enter opens the first match; on a phone, typing opens the drawer so the matches are seen.
  function currentPlace(nav) {
    for (const group of nav?.groups ?? []) for (const item of group.items ?? []) if (isCurrent(item)) return { group, item };
    return null;
  }
  function filterMenu(query) {
    const panel = byId('sre-menu');
    if (!panel) return;
    const q = String(query ?? '').trim().toLowerCase();
    // W1: every word typed must be found — in the screen's name, its plain words ("cash", "salary", "expiry") or its
    // workspace's name, in either language. Searching looks in every workspace, open or not; clearing the field
    // puts the workspaces back as the person left them. Pinned and recent stand aside while searching (no doubles).
    const words = q.split(/\s+/).filter((w) => w !== '');
    let count = 0;
    for (const section of panel.querySelectorAll('.group-section')) {
      const quick = section.classList.contains('sre-quick');
      const list = section.querySelector('ul');
      if (q === '') {
        for (const li of section.querySelectorAll('li')) li.hidden = false;
        section.hidden = false;
        if (list && !quick) list.hidden = section.dataset.open === 'false';
        continue;
      }
      let hit = false;
      for (const li of section.querySelectorAll('li')) {
        const hay = li.dataset.find ?? li.textContent.toLowerCase();
        const match = !quick && words.every((w) => hay.includes(w));
        li.hidden = !match;
        if (match) { hit = true; count += 1; }
      }
      section.hidden = !hit;
      if (list && hit) list.hidden = false;
    }
    // D-027: the search looks under "More" too — its body shows while a search finds something there, and goes back
    // to the way the person left it when the field is cleared.
    for (const more of panel.querySelectorAll('.sre-more')) {
      const body = more.querySelector('.sre-more-body');
      if (!body) continue;
      body.hidden = q === '' ? more.dataset.open !== 'true' : body.querySelector('.group-section:not([hidden])') === null;
    }
    let none = byId('sre-find-none');
    if (q !== '' && count === 0) {
      if (!none) { none = document.createElement('p'); none.id = 'sre-find-none'; none.className = 'who-can'; (panel.querySelector('.groups') ?? panel).append(none); }
      setText(none, t('noScreenMatches'));
    } else if (none) none.remove();
    const said = byId('sre-find-count');
    if (said) setText(said, q === '' || count === 0 ? '' : count === 1 ? t('matchesOne') : t('matchesMany').replace('{n}', String(count)));
    if (q !== '' && !desk.matches && byId('sre-menu')?.hidden) toggleMenu(true);
  }
  function paintTopline() {
    const header = document.querySelector('header');
    if (!header) return;
    const nav = navigation();
    let line = byId('sre-topline');
    if (!line) {
      line = document.createElement('div');
      line.id = 'sre-topline';
      line.className = 'sre-topline';
      const crumbs = document.createElement('p');
      crumbs.id = 'sre-crumbs';
      crumbs.className = 'sre-crumbs';
      const find = document.createElement('input');
      find.type = 'search';
      find.id = 'sre-find';
      find.className = 'sre-find';
      find.autocomplete = 'off';
      // Batch 11 (owner's store PC, 17 Nov 2026): a browser's saved login filled the signed-in staff ID into this box,
      // which `autocomplete="off"` does not stop, and the menu then matched no screen. A field a browser may never fill:
      // not a login name, read-only until the person puts the cursor in it, and anything in it before then is wiped.
      find.name = 'sre-screen-search';
      find.readOnly = true;
      let touched = false; // the person has put the cursor in the box — only then is what is in it theirs
      const wipeUntouched = () => { if (!touched && find.value !== '') { find.value = ''; filterMenu(''); } };
      find.addEventListener('focus', () => { touched = true; find.readOnly = false; });
      find.addEventListener('input', () => { if (!touched) { wipeUntouched(); return; } filterMenu(find.value); });
      for (const ms of [0, 300, 1000, 2500]) setTimeout(wipeUntouched, ms);
      find.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { const first = byId('sre-menu')?.querySelector('.group-section:not([hidden]) ul:not([hidden]) li:not([hidden]) a'); if (first) { e.preventDefault(); first.click(); } }
        if (e.key === 'Escape') { find.value = ''; filterMenu(''); }
      });
      // the magnifier sits inside the field (OB-201); the field keeps its own name and its own hidden state
      const findWrap = document.createElement('span');
      findWrap.id = 'sre-find-wrap';
      findWrap.className = 'sre-find-wrap';
      const lens = icon(CHROME_ICONS.find, 18);
      if (lens) findWrap.append(lens);
      findWrap.append(find);
      // W1: how many screens the words found, said once for a screen reader as well as seen
      const count = document.createElement('span');
      count.id = 'sre-find-count';
      count.className = 'sre-find-count';
      count.setAttribute('role', 'status');
      count.setAttribute('aria-live', 'polite');
      // W1: keep this page at the top of the rail (this browser remembers it for this person)
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.id = 'sre-pin';
      pin.className = 'sre-btn sre-btn-quiet sre-pin';
      pin.addEventListener('click', () => togglePin());
      // D-191: the path and Pin are one short line above the search, so on a desk the page's name, the search and the
      // status words share one row under it (the header is two lines, not four)
      const where = document.createElement('div');
      where.className = 'sre-where';
      where.append(crumbs, pin);
      line.append(where, findWrap, count);
      header.prepend(line);
      topTools = { line, where, pin, findWrap, count };
    }
    foldTopline(); // the elements below are looked up by id: they must be in the document first
    const place = nav ? currentPlace(nav) : null;
    const parts = [t('workspaceWord')];
    if (place) {
      parts.push(word(place.group.group));
      const leaf = word(place.item.label);
      if (leaf !== parts[parts.length - 1]) parts.push(leaf);
    }
    setText(byId('sre-crumbs'), parts.join(' › '));
    const pin = byId('sre-pin');
    pin.hidden = place === null;
    if (place) {
      const pinned = remembered('pins').includes(place.item.id);
      const words = pinned ? t('unpinPage') : t('pinPage');
      if (pin.dataset.words !== words) {
        pin.dataset.words = words;
        const mark = icon(pinned ? 'check' : 'list-plus', 18);
        pin.replaceChildren(...(mark ? [mark] : []), document.createTextNode(words));
      }
      pin.setAttribute('aria-pressed', String(pinned));
    }
    const find = byId('sre-find');
    find.title = t('findScreenHint');
    find.setAttribute('aria-label', t('findScreen'));
    find.placeholder = t('findScreen');
    find.hidden = !nav || (nav.groups ?? []).length === 0;
    byId('sre-find-wrap').hidden = find.hidden;
    paintAccount(header, nav);
    foldTopline();
  }
  /**
   * Batch 12 (the owner's look): the avatar at the top right — the person head office named (never an invented one), and
   * the same Sign out the page already offers (the box's bar, or the menu's form). Nothing new is decided here: it only
   * presses a button that already exists. No person named → no avatar.
   */
  function paintAccount(header, nav) {
    const person = nav && nav.person && typeof nav.person.name === 'string' && nav.person.name !== '' ? nav.person : null;
    let box = byId('sre-account');
    if (!person) { if (box) box.remove(); return; }
    if (!box) {
      box = document.createElement('details');
      box.id = 'sre-account';
      box.className = 'sre-account';
      const summary = document.createElement('summary');
      summary.className = 'sre-account-face';
      const face = document.createElement('span');
      face.className = 'avatar';
      face.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.className = 'sr-only';
      summary.append(face, label);
      const panel = document.createElement('div');
      panel.className = 'sre-account-panel';
      box.append(summary, panel);
      box.addEventListener('keydown', (e) => { if (e.key === 'Escape' && box.open) { box.open = false; summary.focus(); } });
      document.addEventListener('click', (e) => { if (box.open && !box.contains(e.target)) box.open = false; });
    }
    // D-191: the avatar is the header's last thing — at the end of the row with the status words and the language
    // switch, and the last stop for Tab in the header (the eye reads it last too)
    if (header.lastElementChild !== box) header.append(box);
    const initials = person.name.split(/\s+/).filter((w) => /^[A-Za-z஀-௿]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '•';
    box.querySelector('.avatar').textContent = initials;
    box.querySelector('.sr-only').textContent = `${t('account')}: ${person.name}`;
    const panel = box.querySelector('.sre-account-panel');
    const who = document.createElement('p');
    who.className = 'sre-account-who';
    const b = document.createElement('b');
    b.textContent = person.name;
    const small = document.createElement('small');
    small.textContent = personRole(person) ?? String(nav.userId ?? '');
    who.append(document.createTextNode(`${t('signedInAs')} `), b, small);
    const parts = [who];
    const press = byId('sre-office-sign-out') ?? document.querySelector('#sre-sign-out button');
    if (press) {
      const out = document.createElement('button');
      out.type = 'button';
      out.className = 'sre-btn sre-account-out';
      out.textContent = t('signOut');
      out.addEventListener('click', () => press.click());
      parts.push(out);
    }
    panel.replaceChildren(...parts);
  }
  /** On a phone, Find and Pin live at the top of the menu drawer under "This page"; on anything wider, on the top line. */
  function foldTopline() {
    const panel = byId('sre-menu');
    if (!topTools || !panel) return;
    const { line, where, pin, findWrap, count } = topTools;
    if (phone.matches) {
      let tools = panel.querySelector(':scope > .sre-rail-tools');
      if (!tools) {
        tools = document.createElement('div');
        tools.className = 'sre-rail-tools';
        const brandEl = panel.querySelector(':scope > .brand');
        if (brandEl) brandEl.after(tools); else panel.prepend(tools);
      }
      let head = tools.querySelector(':scope > .sre-rail-tools-head');
      if (!head) { head = document.createElement('p'); head.className = 'sre-rail-tools-head'; tools.prepend(head); }
      setText(head, ow('thisPage'));
      if (findWrap.parentElement !== tools) tools.append(findWrap, count, pin);
    } else {
      panel.querySelector(':scope > .sre-rail-tools')?.remove();
      if (pin.parentElement !== where) where.append(pin);
      if (findWrap.parentElement !== line) line.append(findWrap, count);
    }
  }

  // ── A menu link may name a tab: /manager/?tab=approvals opens the manager on Approvals ─────────────
  // Only on a page that has that tab, and only if the page has not already opened it itself.
  function openAskedTab() {
    const wanted = new URLSearchParams(window.location.search).get('tab');
    if (!wanted) return;
    const tab = byId(`tab-${wanted}`);
    if (tab && tab.getAttribute('aria-current') !== 'page') tab.click();
  }

  // ── D-200 · OB-975: a page may hand its tab strip to the chrome — <nav id="tabs" data-sre-auto> ──────────────────────
  // The same tiles as every other tabbed page; a press shows that tab's section (`view-<name>`, or the one the button's
  // aria-controls names) and hides the others. A #hash, a field marked aria-invalid, or a page's own call to
  // `sreChrome.reveal(el)` opens the tab — and any closed "More options" (<details>) — that holds it, so a deep link or an
  // error is never left out of sight (P-08).
  const tabView = (button) => byId(button.getAttribute('aria-controls') || `view-${button.id.slice(4)}`);
  function wireAutoTabs() {
    const tabs = byId('tabs');
    if (!tabs || !tabs.hasAttribute('data-sre-auto') || tabs.dataset.sreWired === '1') return;
    tabs.dataset.sreWired = '1';
    const buttons = () => [...tabs.querySelectorAll('button[id^="tab-"]')].filter((b) => !b.hidden);
    // A page leaves out a tab whose parts this person may not see. If that leaves none (nobody named, or the page may
    // not be read), the strip is not left empty: every tab stays, as on every other tabbed page, and the page's own
    // status line says why there is nothing in it.
    if (buttons().length === 0) for (const b of tabs.querySelectorAll('button[id^="tab-"]')) b.hidden = false;
    const show = (pick) => {
      for (const b of tabs.querySelectorAll('button[id^="tab-"]')) {
        const on = b === pick;
        if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
        const view = tabView(b);
        if (view) view.hidden = !on;
      }
    };
    tabs.addEventListener('click', (e) => { const b = e.target instanceof Element ? e.target.closest('button[id^="tab-"]') : null; if (b && tabs.contains(b)) show(b); });
    show(buttons().find((b) => b.getAttribute('aria-current') === 'page') ?? buttons()[0] ?? null);
  }
  function reveal(el) {
    if (!(el instanceof Element)) return;
    const tabs = byId('tabs');
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (n.tagName === 'DETAILS' && !n.open && !(el.tagName === 'SUMMARY' && el.parentElement === n)) n.open = true;
      if (n.hidden && tabs) {
        const b = [...tabs.querySelectorAll('button[id^="tab-"]')].find((x) => tabView(x) === n);
        if (b) b.click();
      }
    }
  }
  function revealHash() {
    const id = decodeURIComponent(window.location.hash.slice(1));
    const el = id ? byId(id) : null;
    if (!el) return;
    reveal(el);
    el.scrollIntoView({ block: 'start' });
  }

  // ── A deploy reached this browser (RL-1, P-08): say so and offer the reload — never a silent swap, never a silent stale ──
  // The worker activates the new shell on the next visit; the page already open keeps the files it loaded. So when
  // the controller changes under an open page, a strip says a newer version has arrived and a button reloads it.
  // Only a CHANGE of controller counts: the first install, on a page that had none, is not news.
  let updateReady = false;
  function paintUpdate() {
    let strip = byId('sre-update');
    if (!updateReady) { if (strip) strip.remove(); return; }
    if (!strip) {
      strip = document.createElement('p');
      strip.id = 'sre-update';
      strip.className = 'stale sre-update';
      strip.setAttribute('role', 'status');
      const words = document.createElement('span');
      const mark = icon(CHROME_ICONS.update, 20);
      if (mark) words.append(mark);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sre-btn';
      button.addEventListener('click', () => window.location.reload());
      strip.append(words, button);
      (byId('sre-page') ?? document.body).prepend(strip);
    }
    // one span: the shape (if any) and the words as its own text, so the span's text is exactly the message
    const words = strip.firstElementChild;
    const shape = words.querySelector('svg');
    words.replaceChildren(...(shape ? [shape] : []), t('newVersion'));
    strip.lastElementChild.textContent = t('reload');
  }
  if ('serviceWorker' in navigator) {
    let hadController = navigator.serviceWorker.controller !== null;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) { updateReady = true; paintUpdate(); }
      hadController = true;
    });
  }

  // ── The page anatomy (OB-13 · UX-1c · OB-14): the head's eyebrow, the tab strip as subpage tiles, every table a register ──
  // Nothing moves and nothing is renamed. The chrome marks what the page already has — its title and purpose line
  // become the head with the module's name above them; its own tab buttons become tiles that say what each subpage
  // is for and how many things are in its list right now; its tables take the register look; its sheet opens as a
  // record drawer at a desk (the foundation does that part). The page's scripts keep writing the labels, the leads
  // and the rows; the chrome re-decorates whenever they do, and only writes what changed, so nothing loops.
  const visible = (el) => el !== null && el !== undefined && el.closest('[hidden]') === null;
  // D-199: a lead that begins with a list number ("1.", "2)", "a.", "(iv)") keeps it and is cut at its first REAL sentence
  // end — "1. See what an offer does to the margin." — never at the number alone. A decimal ("2.5 kg") has no space after
  // its point, so it is never a sentence end. Unit-tested from this file (tests/unit/d199-…).
  function firstSentence(text) {
    const all = text.trim();
    const marker = /^\(?(?:\d{1,3}|[a-z]|[ivxlc]{1,5})[.)]\s+/i.exec(all)?.[0] ?? '';
    const one = marker + (all.slice(marker.length).split(/(?<=[.!?।])\s/)[0] ?? '');
    return one.length > 90 ? `${one.slice(0, 88)}…` : one;
  }
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  function currentGroup() {
    const nav = navigation();
    if (!nav || !Array.isArray(nav.groups)) return null;
    const group = nav.groups.find((g) => (g.items ?? []).some((item) => isCurrent(item)));
    if (!group) return null;
    const label = group.group;
    return typeof label === 'object' && label !== null ? String(label[lang()] ?? label.en ?? '') : String(label ?? '');
  }
  function paintHead() {
    const main = document.querySelector('main');
    if (!main) return;
    const h2 = [...main.querySelectorAll('h2')].find((el) => visible(el) && el.closest('.sheet, .sre-sheet, [role="dialog"]') === null) ?? null;
    for (const old of main.querySelectorAll('.sre-eyebrow')) if (h2 === null || old.nextElementSibling !== h2) old.remove();
    for (const marked of main.querySelectorAll('[data-sre-head]')) if (h2 === null || marked !== h2.parentElement) marked.removeAttribute('data-sre-head');
    if (h2 === null) return;
    h2.parentElement.setAttribute('data-sre-head', '');
    // D-205 rule 8: a page's first heading that only repeats the page's name in the header is not said twice.
    const titleWords = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    const h1 = document.querySelector('header h1.who');
    const name = titleWords(h1?.querySelector('#title-text') ?? [...(h1?.childNodes ?? [])].find((n) => n.nodeType === 3 && n.textContent.trim() !== ''));
    const same = name !== '' && titleWords(h2) === name;
    if (same !== h2.hasAttribute('data-sre-same')) h2.toggleAttribute('data-sre-same', same);
    const group = currentGroup();
    const before = h2.previousElementSibling;
    let eyebrow = before && before.classList.contains('sre-eyebrow') ? before : null;
    if (!group) { if (eyebrow) eyebrow.remove(); return; }
    if (!eyebrow) { eyebrow = document.createElement('p'); eyebrow.className = 'sre-eyebrow'; h2.before(eyebrow); }
    setText(eyebrow, group);
  }
  // A subpage that is not open is hidden as a whole; its list still counts. Only a row hidden WITHIN the section is skipped.
  const shownWithin = (el, root) => { for (let n = el; n && n !== root; n = n.parentElement) if (n.hidden) return false; return true; };
  const countIn = (section) => (section ? [...section.querySelectorAll('tbody > tr, .rows > li, .sre-rows > li, .sre-row')].filter((row) => shownWithin(row, section)).length : 0);
  function paintTabs() {
    const tabs = byId('tabs');
    if (!tabs) return;
    tabs.classList.add('sre-tabs');
    for (const button of tabs.querySelectorAll('button')) {
      const section = button.id.startsWith('tab-') ? tabView(button) : null;
      let title = button.querySelector(':scope > .t');
      if (!title) {
        // a bare label: the page's first paint, or its own repaint (a language switch) — wrap it
        const label = button.textContent.trim();
        button.replaceChildren();
        title = document.createElement('span'); title.className = 't'; title.textContent = label;
        const d = document.createElement('span'); d.className = 'd'; d.id = `${button.id}-d`;
        const c = document.createElement('span'); c.className = 'c'; c.id = `${button.id}-c`;
        button.append(title, d, c);
        button.classList.add('sre-tab');
        button.setAttribute('aria-describedby', `${d.id} ${c.id}`);
      }
      // the accessible name stays exactly the label the page wrote — a test, a screen reader and a person agree
      if (button.getAttribute('aria-label') !== title.textContent) button.setAttribute('aria-label', title.textContent);
      const lead = section ? section.querySelector(':scope > p.lead') : null;
      const d = button.querySelector(':scope > .d');
      setText(d, lead ? firstSentence(lead.textContent) : '');
      d.hidden = d.textContent === '';
      const n = tabs.hasAttribute('data-sre-nocount') ? 0 : countIn(section); // D-200: a tab of forms counts nothing
      const c = button.querySelector(':scope > .c');
      setText(c, n > 0 ? t('inList').replace('{n}', String(n)) : '');
      c.hidden = n === 0;
    }
  }
  function paintRegisters() {
    for (const table of document.querySelectorAll('main table')) table.classList.add('sre-register');
  }
  // D-205 rule 9 (owner, 12 Dec 2026): the notices a page stacks above its work (sample data, stale figures, nobody
  // named, the clock's zone, …) become ONE slim line under the header — the first notice, cut to one line — and pressing
  // it (or "Show all") opens every one in full. Nothing is dropped (P-08): each notice keeps its own element, id and words,
  // moved as one into the line; the page still shows and hides them itself.
  function paintNotices() {
    const page = byId('sre-page');
    const main = page ? page.querySelector(':scope > main') : null;
    if (!page || !main) return;
    let box = byId('sre-notices');
    if (!box) {
      box = document.createElement('div');
      box.id = 'sre-notices';
      box.className = 'sre-notices';
      box.setAttribute('role', 'region');
      const list = document.createElement('div');
      list.className = 'sre-notice-list';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'sre-notice-toggle';
      toggle.setAttribute('aria-expanded', 'false');
      const flip = (open) => { box.classList.toggle('open', open); toggle.setAttribute('aria-expanded', String(open)); paintNotices(); };
      toggle.addEventListener('click', () => flip(!box.classList.contains('open')));
      list.addEventListener('click', (e) => { if (!box.classList.contains('open') && !(e.target instanceof Element && e.target.closest('a, button'))) flip(true); });
      box.append(list, toggle);
    }
    const list = box.firstElementChild;
    const toggle = box.lastElementChild;
    for (const el of [...page.children]) {
      if (el === main) break;
      if (el === box || el.tagName === 'HEADER' || el.tagName === 'NAV' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.id === 'tabs' || el.classList.contains('sre-tabs')) continue;
      if (['fixed', 'absolute', 'sticky'].includes(getComputedStyle(el).position) || el.matches('dialog, .sheet, .sre-sheet, .sre-banner')) continue;
      // a bar a person works in (a period to choose, a "Send now" to press) is work, not a notice: it stays in full view
      if (el.matches('input, select, textarea, button') || el.querySelector('input, select, textarea, button')) continue;
      list.append(el);
    }
    const header = page.querySelector(':scope > header');
    if (box.parentElement !== page) (header ?? main).after(box);
    if (box.parentElement === page && header && box.previousElementSibling !== header) header.after(box);
    const shown = [...list.children].filter((c) => !c.hidden && (c.textContent ?? '').trim() !== '');
    for (const c of list.children) { const first = c === shown[0]; if (first !== c.hasAttribute('data-sre-first')) c.toggleAttribute('data-sre-first', first); }
    const hide = shown.length === 0;
    if (box.hidden !== hide) box.hidden = hide;
    const tone = shown.some((c) => c.matches('.sample, .nobody, .warn, [data-tone="degraded"], [data-tone="error"]')) ? 'warn' : 'info';
    if (box.dataset.tone !== tone) box.dataset.tone = tone;
    if (box.getAttribute('aria-label') !== t('notices')) box.setAttribute('aria-label', t('notices'));
    const open = box.classList.contains('open');
    const label = open ? t('noticesHide') : shown.length > 1 ? t('noticesAll').replace('{n}', String(shown.length)) : t('noticesOne');
    if (toggle.textContent !== label) toggle.textContent = label;
    const first = shown[0];
    const needed = open || shown.length > 1 || (first !== undefined && first.scrollWidth > first.clientWidth + 1);
    if (toggle.hidden === needed) toggle.hidden = !needed;
  }
  // D-205 rule 8 (say it once): a "nothing here" state whose words the page has already shown on its own line (a count, a
  // status) is not drawn a second time as a box — the page's own line stays, the box is set aside until its words differ.
  function paintSaidOnce() {
    const main = document.querySelector('main');
    if (!main) return;
    const words = (el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    // a refusal, an error or a lost link is never set aside: those words must be seen where the list would be
    for (const box of main.querySelectorAll('.sre-empty.sre-state:not([data-state="error"]):not([data-state="offline"]):not([data-state="denied"])')) {
      const title = words(box.querySelector(':scope > strong') ?? box);
      const shownElsewhere = title.length >= 12 && [...main.querySelectorAll('p, span, div, strong, output')].some((el) => el !== box && !box.contains(el) && !el.contains(box) && el.children.length === 0 && !el.closest('[hidden]') && words(el) === title);
      if (shownElsewhere !== box.hasAttribute('data-sre-said')) box.toggleAttribute('data-sre-said', shownElsewhere);
    }
    // D-207 rule 8 (outside re-audit, 14 Dec 2026: "a sentence is still shown twice on about 16 screens"): a sentence of the
    // page's own (not a row of a list, a field's hint, a button or a screen-reader line) written a second time in the
    // same open view is shown once — the first stays where the page put it; the later copy is set aside (not deleted:
    // it comes back the moment its words differ).
    const seenSay = new Map();
    const INLINE = new Set(['B', 'STRONG', 'EM', 'I', 'A', 'CODE', 'SPAN', 'SMALL', 'BR', 'ABBR', 'TIME', 'BDI']);
    for (const el of main.querySelectorAll('p, div, span, small, strong, output, dd')) {
      if (el.closest('li, tr, .row, [data-row], .sre-datatable, label, button, a, select, summary, .sre-pick-row, .sre-field-hint, .sre-why, [hidden]')) continue;
      if ([...el.children].some((k) => !INLINE.has(k.tagName))) continue;
      if (INLINE.has(el.tagName) && el.parentElement && words(el.parentElement) === words(el)) continue; // the words of the box around it
      const said = words(el);
      // a line read out as it changes (a status) is always kept, and counts as the first saying
      if (el.closest('[role="status"], [aria-live]')) { if (said.length >= 40 && !seenSay.has(said)) seenSay.set(said, el); continue; }
      if (said.length < 40) { if (el.hasAttribute('data-sre-said-twice')) el.removeAttribute('data-sre-said-twice'); continue; }
      const r = el.getBoundingClientRect();
      if (!el.hasAttribute('data-sre-said-twice') && (r.width < 2 || r.height < 2)) continue; // a screen-reader line, or not on screen
      const first = seenSay.get(said);
      const twice = first !== undefined && !first.contains(el) && !el.contains(first);
      if (!twice) seenSay.set(said, el);
      if (twice !== el.hasAttribute('data-sre-said-twice')) el.toggleAttribute('data-sre-said-twice', twice);
    }
    // D-207 rule 8: an empty list's second line that only repeats the page's own lead line ("Newest first: …") is not
    // said twice — the box keeps its title, the lead stays where the page put it
    for (const d of main.querySelectorAll('.sre-empty .sre-state-detail')) {
      const said = words(d);
      const twice = said.length >= 20 && [...main.querySelectorAll('p, .lede, .lead')].some((p) => !p.closest('.sre-empty') && words(p) === said);
      if (twice !== d.hasAttribute('data-sre-said')) d.toggleAttribute('data-sre-said', twice);
    }
  }
  // D-205 rule 12 (owner, 12 Dec 2026: "Till, store, item and person ids must be picked from a list by name, as the buying
  // pages already do"): a typed-id box a page built itself — its label (or its own id) asks for a store, a person, a
  // product, a supplier or a customer by id or code — gets the shared "Choose…" beside it, which names what was picked.
  // Typing the code stays the fallback (P-01). A real code (HSN, coupon, GSTIN, barcode, batch, a bill's number) is left
  // alone. D-207: a till is picked by its name too, from head office's register of tills (Tills & devices).
  const ID_PICK_KINDS = [[/\b(till|lane)s?\b/i, 'till'], [/\b(stores?|branch(es)?)\b/i, 'store'], [/\bsuppliers?\b/i, 'supplier'], [/\bcustomers?\b/i, 'customer'], [/\b(items?|products?|sku)\b/i, 'product'], [/\b(person|people|staff|user|employee|cashier|sign-in)\b/i, 'person']];
  const REAL_CODE = /\b(hsn|sac|coupon|gstin|barcode|ean|batch|lot|invoice|bill|voucher|pin|otp|pan|ifsc)\b/i;
  function paintIdPickers() {
    const main = document.querySelector('main');
    if (!main || typeof officePickable !== 'function' || sampleShowing()) return; // sample figures offer no action (D-11)
    // a page whose own picker arrived after ours (its own "pickable" wraps the box inside our row): ours gives way, so the
    // page's button, its words and its ids are the only ones there
    for (const row of main.querySelectorAll('.sre-pick-row[data-sre-auto]')) {
      const input = row.querySelector('input');
      const pageRow = input && input.parentElement !== row ? input.parentElement : null;
      const pageBtn = input && [...row.querySelectorAll('button')].some((b) => !b.hasAttribute('data-sre-auto'));
      if (!input || (!pageRow && !pageBtn)) continue;
      adapterRepaints.delete(row.sreRepaint);
      row.replaceWith(pageRow ?? input);
      if (!pageRow) row.querySelectorAll('[data-sre-auto]').forEach((x) => x.remove());
      input.dataset.sreNoPick = '';
      delete input.dataset.sreAutoPick;
    }
    for (const f of main.querySelectorAll('input:not([type]), input[type="text"], input[type="search"]')) {
      if (f.dataset.sreAutoPick === '1' || f.dataset.pickable === 'on' || f.dataset.sreNoPick !== undefined || f.list || f.getAttribute('role') === 'combobox' || f.closest('.sre-sheet, .sheet, .sre-datatable, .sre-pick-row, li, tr')) continue; // a row of a list keeps its own buttons first
      const host = f.closest('label') ?? f;
      if (host.nextElementSibling?.matches('.pick-btn, .sre-pick-button') || f.nextElementSibling?.matches('.pick-btn, .sre-pick-button')) continue;
      const forLabel = f.id ? document.querySelector(`label[for="${CSS.escape(f.id)}"]`) : null;
      const label = `${(forLabel ?? f.closest('label'))?.textContent ?? ''} ${f.getAttribute('aria-label') ?? ''}`.replace(/\s+/g, ' ').trim();
      const own = `${f.id} ${f.name}`.replace(/[-_]/g, ' ');
      const asksId = /\b(id|code)\b/i.test(label) || /\b(id|code)\s*$/i.test(own);
      if (!asksId || REAL_CODE.test(label)) continue;
      // a box that names a COLUMN of a file ("their column for Item code") asks for a column title, never a record
      if (/\bcolumns?\b|நெடுவரிசை/i.test(label)) continue;
      // the page names its own "-pick" / "-name" companions (a typed name beside the id): those are the page's, not ours
      if (f.id && (byId(`${f.id}-pick`) || byId(`${f.id}-name`))) continue;
      const kind = (ID_PICK_KINDS.find(([re]) => re.test(label)) ?? ID_PICK_KINDS.find(([re]) => re.test(own)))?.[1];
      if (kind === undefined) continue;
      // a product's "code" is the code the tills charge from (its SKU), never the head-office record id
      f.dataset.sreAutoPick = '1';
      officePickable(f, kind, undefined, { auto: true, ...(kind === 'product' && /\bcode\b/i.test(label) ? { idOf: (p) => String(p.code ?? p.id ?? '') } : {}) });
    }
  }
  // D-207 rule 13 (outside re-audit, 14 Dec 2026: "one style everywhere"): every field's own label is marked, so the shared
  // design gives it the one look (15 px, semibold, ink) whatever the page wrote. A tick box's words are not a field label.
  function paintFieldLabels() {
    const main = document.querySelector('main');
    if (!main) return;
    for (const f of main.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea')) {
      const l = (f.id && document.querySelector(`label[for="${CSS.escape(f.id)}"]`)) || f.closest('label');
      if (!l || l.hasAttribute('data-sre-label') || l.querySelector('input[type="checkbox"], input[type="radio"]') || !main.contains(l)) continue;
      l.setAttribute('data-sre-label', '');
    }
    // fields the page set side by side (two or more field groups of one grid or row on one line, give or take the 12 px a
    // stacked field's gap adds) — that row is marked, so the shared design lines their labels up
    const groupOf = (f) => { let g = f.closest('label') ?? f; while (g.parentElement && g.parentElement !== main && g.parentElement.querySelectorAll('input:not([type="hidden"]), select, textarea').length === 1 && !g.parentElement.matches('section, form, fieldset, details')) g = g.parentElement; return g; };
    const rows = new Map();
    for (const f of main.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea')) {
      if (f.closest('table, .sre-datatable, .sre-sheet, li')) continue;
      const g = groupOf(f); let c = g.parentElement;
      while (c && c !== main && getComputedStyle(c).display === 'contents') c = c.parentElement; // a wrapper that draws no box
      if (!c || c === main || g.getClientRects().length === 0) continue;
      if (!rows.has(c)) rows.set(c, new Set());
      rows.get(c).add(g);
    }
    for (const [c, groups] of rows) {
      if (groups.size < 2) continue;
      const d = getComputedStyle(c);
      if (!/grid|flex/.test(d.display) || (d.display.includes('flex') && d.flexDirection.startsWith('column'))) continue;
      const list = [...groups];
      const tops = list.map((g) => g.getBoundingClientRect().top);
      const mates = list.filter((g, i) => tops.some((u, j) => j !== i && Math.abs(tops[i] - u) <= 16));
      if (mates.length === 0) continue;
      if (!c.hasAttribute('data-sre-field-row')) c.setAttribute('data-sre-field-row', '');
      for (const g of mates) if (!g.hasAttribute('data-sre-row-mate')) g.setAttribute('data-sre-row-mate', '');
    }
  }
  // D-207 rule 7 (owner, 14 Dec 2026: "size them to their content"): cards set side by side in one row are each as tall as
  // their own content — the chrome marks them (`data-sre-own-height`) once it sees them share a line.
  const CARD_LIKE = '.kpi, .card, .sre-card, .tile, .sre-tile, .sre-summary-card, section.panel';
  function paintCardRows() {
    const main = document.querySelector('main');
    if (!main) return;
    const parents = new Set([...main.querySelectorAll(CARD_LIKE)].map((c) => c.parentElement).filter((p) => p !== null));
    for (const p of parents) {
      const cards = [...p.children].filter((c) => c.matches(CARD_LIKE) && !c.hidden && c.getClientRects().length > 0);
      if (cards.length < 2) continue;
      const tops = cards.map((c) => Math.round(c.getBoundingClientRect().top));
      cards.forEach((c, i) => { const shares = tops.some((t, j) => j !== i && Math.abs(t - tops[i]) < 2); if (shares && !c.hasAttribute('data-sre-own-height')) c.setAttribute('data-sre-own-height', ''); });
    }
  }
  // D-207 rule 8: a chart whose card already carries the same heading does not say its title a second time on screen
  // (it stays the chart's name for a screen reader and in its table).
  function paintChartTitles() {
    const main = document.querySelector('main');
    if (!main) return;
    const words = (el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    for (const t of main.querySelectorAll('.sre-chart-title')) {
      const card = t.closest('section, article, .card');
      const head = card ? [...card.querySelectorAll('h2, h3, h4')].find((h) => !h.contains(t) && !t.contains(h)) : null;
      const same = head !== null && head !== undefined && words(head) === words(t);
      if (same !== t.hasAttribute('data-sre-said')) t.toggleAttribute('data-sre-said', same);
    }
  }
  // ── D-208 (outside audit of d0f4a21, 16 Dec 2026): ONE look on every office screen ──────────────────────────────────
  // The sizes were right; the screens did not follow one look, because each page's own <style> chose its own type sizes,
  // weights and gaps. The shared design file (packages/ui/web/sre-foundation.css, the D-208 block) draws the one look; here
  // the office's one chrome brings every page's own sizes onto the one scale — 14 · 16 · 18 · 22 · 26 px type, weights 400
  // and 600, gaps of 0 · 4 · 8 · 12 · 16 · 24 · 32 · 40 · 48 · 64 px — once per style sheet, and marks what the design file
  // draws: a page's cards (`data-sre-card`), its long explanations (`data-sre-prose`, at most about 720 px wide) and its
  // "nothing to do" lines (`data-sre-calm`, in neutral colours; amber and red stay for warnings and errors). Only the office
  // pages run this chrome: the till, the handhelds, the kiosks and the phones are untouched. The menu keeps its own sizes.
  // 15 px was a page's secondary words (a section's lead, a hint, a note): the scale's small size, not its body size
  // what a page draws to be printed (shelf tags in millimetres, a document's preview) keeps its own exact sizes
  const PRINT_AREA = '#sheet, #doc, [data-sre-print]';
  const TYPE_SCALE = (n) => (n <= 0 ? n : n <= 15.4 ? 14 : n <= 17 ? 16 : n <= 20 ? 18 : n <= 24 ? 22 : 26);
  const SPACE_SCALE = [0, 4, 8, 12, 16, 24, 32, 40, 48, 64];
  const SPACE = (n) => (n <= 0 || n > 64 ? n : SPACE_SCALE.reduce((best, s) => (Math.abs(s - n) < Math.abs(best - n) || (Math.abs(s - n) === Math.abs(best - n) && s > best) ? s : best), 0));
  const WEIGHT = (w) => (w < 550 ? 400 : 600);
  const toPx = (v) => { const m = /^(-?[\d.]+)(px|rem)$/.exec(String(v).trim()); return m === null ? null : Number(m[1]) * (m[2] === 'rem' ? 16 : 1); };
  const SNAPS = [['font-size', TYPE_SCALE], ['row-gap', SPACE], ['column-gap', SPACE], ['margin-top', SPACE], ['margin-bottom', SPACE]];
  function snapStyle(st) {
    for (const [prop, fn] of SNAPS) {
      const n = toPx(st.getPropertyValue(prop));
      if (n === null || n < 0) continue;
      const s = fn(n);
      if (s !== n) st.setProperty(prop, `${s}px`, st.getPropertyPriority(prop));
    }
    const w = st.getPropertyValue('font-weight').trim();
    const wn = w === 'bold' ? 700 : /^\d+$/.test(w) ? Number(w) : null;
    if (wn !== null && WEIGHT(wn) !== wn) st.setProperty('font-weight', String(WEIGHT(wn)), st.getPropertyPriority('font-weight'));
  }
  function snapRules(rules) {
    for (const r of rules) {
      if (r.type === 1) { // a style rule
        if (!/\.sre-menu|\.sre-rail|#sheet|#doc\b|\.tag\b|data-sre-print/.test(r.selectorText ?? '')) snapStyle(r.style);
        if (r.cssRules?.length) snapRules(r.cssRules); // nested rules
      } else if (r.cssRules) snapRules(r.cssRules); // @media, @supports, @layer
    }
  }
  const snappedSheets = new WeakSet();
  const snappedInline = new WeakMap();
  function paintOneLookScale() {
    for (const sheet of document.styleSheets) {
      if (snappedSheets.has(sheet)) continue;
      snappedSheets.add(sheet);
      try { snapRules(sheet.cssRules); } catch { /* a sheet from elsewhere cannot be read — none is (P-01) */ }
    }
    const main = document.querySelector('main');
    if (!main) return;
    for (const el of main.querySelectorAll('[style]')) {
      if (el.hasAttribute('data-sre-level') || el.closest(PRINT_AREA) !== null) continue; // a row's levelling (rule 8) is its own exact room; a printed sheet its own
      const was = el.getAttribute('style');
      if (snappedInline.get(el) === was) continue;
      snapStyle(el.style);
      snappedInline.set(el, el.getAttribute('style'));
    }
  }
  // what a page sizes by its words' size (em) or a sum (calc) is seen as drawn, once per element: its own words' size and
  // weight, the room above and below it, and the gaps of its row or grid come onto the scale
  const scaledOnce = new WeakSet();
  function paintOneLookComputed() {
    const main = document.querySelector('main');
    if (!main || !matchMedia('(min-width: 1000px)').matches) return;
    const page = document.querySelector('.sre-page') ?? document.body;
    const scope = [...page.querySelectorAll('.sre-page > :not(.sre-menu):not(main) *'), ...main.querySelectorAll('*')];
    for (const el of scope) {
      if (scaledOnce.has(el) || el.closest(`.sre-menu, svg, code, pre, kbd, ${PRINT_AREA}`) !== null) continue;
      scaledOnce.add(el);
      if (el.hasAttribute('data-sre-level')) continue;
      const s = getComputedStyle(el);
      if (s.display === 'none') { scaledOnce.delete(el); continue; } // looked at again once it is shown
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '') || el.matches('input, select, textarea, button');
      if (!own && el.children.length === 0) scaledOnce.delete(el); // an empty line a page fills later is looked at again
      if (own) {
        const fs = parseFloat(s.fontSize);
        if (fs > 0 && TYPE_SCALE(fs) !== Math.round(fs * 2) / 2) el.style.setProperty('font-size', `${TYPE_SCALE(fs)}px`, 'important');
        const w = parseInt(s.fontWeight, 10);
        if (WEIGHT(w) !== w) el.style.setProperty('font-weight', String(WEIGHT(w)), 'important');
      }
      if (el.closest('table, .sre-datatable, .sre-pick-row') !== null || el.matches('input, select, textarea, button, .sre-btn, option, br')) continue;
      if (/^inline/.test(s.display) && !/flex|grid/.test(s.display)) continue;
      // in a grid, or a column of blocks, the gap IS the space between them (rule 7: one spacing) — a block's own room
      // above or below it would add to the gap; room a page set to push a block to the far end (over 48 px) is kept
      const ps = el.parentElement && el.parentElement !== document.body ? getComputedStyle(el.parentElement) : null;
      const inGap = ps !== null && (ps.display.includes('grid') || (ps.display.includes('flex') && ps.flexDirection.startsWith('column'))) && (parseFloat(ps.rowGap) || 0) >= 8;
      for (const prop of ['margin-top', 'margin-bottom']) {
        const n = parseFloat(s.getPropertyValue(prop)) || 0;
        if (inGap && n > 0.5 && n <= 48) el.style.setProperty(prop, '0px', 'important');
        else if (n > 0.5 && SPACE(Math.round(n)) !== Math.round(n)) el.style.setProperty(prop, `${SPACE(Math.round(n))}px`, 'important');
      }
      if (/flex|grid/.test(s.display)) for (const prop of ['row-gap', 'column-gap']) {
        const n = parseFloat(s.getPropertyValue(prop)) || 0;
        if (n > 0.5 && SPACE(Math.round(n)) !== Math.round(n)) el.style.setProperty(prop, `${SPACE(Math.round(n))}px`, 'important');
      }
    }
  }
  // what is not a card: a control, a list and its rows, a table, a notice or a state line, a chip
  const NOT_CARD = 'input, select, textarea, button, a, label, .sre-btn, .sre-chip, .chip, .badge, .sre-badge, table, thead, tbody, tr, td, th, .sre-datatable, .sre-register, ul, ol, li, .sre-notice, .sre-notices, .sre-state, .sre-empty, .stale, .sample, .nobody, [role="alert"], [role="status"], .sre-pick-row, .sre-date, fieldset, code, pre, img, canvas, summary, progress, meter, hr, .bar, .track';
  const SKIP_SUBTREE = 'table, .sre-datatable, ul, ol, svg, .sre-pick-row, .sre-sheet, .sheet, dialog, select, #sheet, #doc, [data-sre-print]';
  const CALM_WORDS = /^(no\b|nothing\b|none\b|there (is|are) no\b|all clear|எதுவும் இல்லை|எதுவும் நிலுவையில் இல்லை)/i;
  const NOT_CALM_WORDS = /(connect|internet|network|offline|signal|permission|access|backup|fail|error|cannot|can't|overdue|missing|refus|block|not allowed|stale|expired|not sent|not known|not set|no key|sign(ed)? in|set (it|them|one|up)|in force|defined|schedule|barcode|nobody|ask )/i;
  const rgbOf = (c) => (String(c).match(/[\d.]+/g) ?? []).slice(0, 4).map(Number);
  // amber or red: a warm hue with real colour in it — the canvas's cream and the hairlines have almost none
  function warmColour(c, surface) {
    const [r, g, b, a] = rgbOf(c);
    if (r === undefined || a === 0) return false;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), ch = mx - mn;
    if (ch === 0) return false;
    let h = mx === r ? ((g - b) / ch) % 6 : mx === g ? (b - r) / ch + 2 : (r - g) / ch + 4;
    h = (h * 60 + 360) % 360;
    return (h <= 50 || h >= 330) && ch >= (surface ? 20 : 60);
  }
  const calmMarked = new Set();
  function paintOneLookMarks() {
    const main = document.querySelector('main');
    if (!main || !matchMedia('(min-width: 1000px)').matches) return;
    const pageBg = getComputedStyle(main).backgroundColor;
    const words = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_ELEMENT, { acceptNode: (n) => (n.matches(SKIP_SUBTREE) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let el = walker.nextNode(); el !== null; el = walker.nextNode()) {
      if (el.hasAttribute('data-sre-card') || el.matches(NOT_CARD) || el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 160 || r.height < 56) continue;
      const s = getComputedStyle(el);
      if (/^inline/.test(s.display) || s.display === 'none') continue;
      const edgeAll = ['Top', 'Right', 'Bottom', 'Left'].every((k) => parseFloat(s[`border${k}Width`]) > 0 && s[`border${k}Style`] !== 'none');
      const fill = s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent' && s.backgroundColor !== pageBg;
      if (!(edgeAll || (fill && parseFloat(s.borderTopLeftRadius) > 0))) continue;
      // a card holds things one above another; a row (a name and its value side by side) is a row of a list, not a card
      const shown = (n) => [...n.children].filter((x) => x.getClientRects().length > 0);
      let kids = shown(el);
      for (let i = 0; i < 3 && kids.length === 1; i++) kids = shown(kids[0]);
      if (kids.some((a) => kids.some((b) => a !== b && b.getBoundingClientRect().top >= a.getBoundingClientRect().bottom - 2))) el.setAttribute('data-sre-card', '');
    }
    // a heading a page draws across its card's whole width (pulled out by the card's old padding) is pulled out by the
    // one card padding, 16 px — never past the card's edge or the page's start line
    for (const card of main.querySelectorAll('[data-sre-card]')) {
      for (const k of card.children) {
        const ks = getComputedStyle(k);
        for (const side of ['left', 'right']) {
          const m = parseFloat(ks.getPropertyValue(`margin-${side}`));
          if (m < 0 && m !== -12) { k.style.setProperty(`margin-${side}`, '-12px', 'important'); k.style.setProperty(`padding-${side}`, '12px', 'important'); }
        }
      }
    }
    // a long explanation: the block that holds a line of 90 letters or more, when it runs past 740 px
    const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    for (let t = texts.nextNode(); t !== null; t = texts.nextNode()) {
      if (words(t.textContent).length < 40) continue;
      let host = t.parentElement;
      if (host === null || host.closest('table, .sre-datatable, pre, code, button, label, select, h1, h2, h3, h4, svg, header, .sre-tabs') !== null) continue;
      if (words([...host.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ')).length < 90) continue;
      while (host !== main && /^inline/.test(getComputedStyle(host).display)) host = host.parentElement;
      if (host === main || host.hasAttribute('data-sre-prose')) continue;
      if (host.tagName === 'LI' && host.parentElement !== main) host = host.parentElement;
      if (host.getBoundingClientRect().width > 740) host.setAttribute('data-sre-prose', '');
    }
    // an explanation set in a row that wraps (a page's form row) still takes the whole line: its words stay within about
    // 720 px, but no field moves up beside it into the room the narrower words left
    for (const el of main.querySelectorAll('p, .lead, .lede, .hint, .sre-hint, .note, [data-sre-prose]')) {
      const ps = el.parentElement ? getComputedStyle(el.parentElement) : null;
      const inRow = ps !== null && ps.display.includes('flex') && !ps.flexDirection.startsWith('column') && ps.flexWrap !== 'nowrap';
      if (inRow !== el.hasAttribute('data-sre-prose-line')) el.toggleAttribute('data-sre-prose-line', inRow);
    }
    // "nothing to do", said in amber or red: calm colours (and the mark comes off when the words change)
    for (const el of calmMarked) {
      if (el.isConnected && CALM_WORDS.test(words(el.textContent)) && !NOT_CALM_WORDS.test(words(el.textContent))) continue;
      el.removeAttribute('data-sre-calm'); el.removeAttribute('data-sre-calm-box'); calmMarked.delete(el);
    }
    const page = document.querySelector('.sre-page') ?? document.body;
    for (const el of page.querySelectorAll('main *, .sre-page > :not(header):not(.sre-menu):not(main) *')) {
      if (el.closest('.sre-menu, header, svg, select, option, table, .sre-datatable, label, button') !== null) continue;
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '')) continue;
      const t = words(el.textContent);
      if (!CALM_WORDS.test(t) || NOT_CALM_WORDS.test(t) || t.length > 160) continue;
      if (warmColour(getComputedStyle(el).color, false)) { el.setAttribute('data-sre-calm', ''); calmMarked.add(el); }
      for (let n = el, i = 0; n && n !== main && i < 4 && words(n.textContent) === t; n = n.parentElement, i++) {
        const s = getComputedStyle(n);
        if (warmColour(s.backgroundColor, true) || ['Left', 'Top'].some((k) => parseFloat(s[`border${k}Width`]) > 0 && s[`border${k}Style`] !== 'none' && warmColour(s[`border${k}Color`], false))) { n.setAttribute('data-sre-calm-box', ''); calmMarked.add(n); }
      }
    }
  }
  // D-208 rule 8: fields and buttons set side by side stand on one top line (and so one centre line, all being 44 px):
  // a field under a label of two lines, a date with its hint above its box, or a button beside a field with a label is
  // moved down to the lowest box of its row — by room above it, never by moving the others up. Undone and worked out again
  // on each pass, so a row that changes (a label in Tamil, a narrower window) is levelled afresh.
  const LEVEL_FIELD = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]), select:not([multiple]):not([size])';
  const LEVEL_BUTTON = 'button, .sre-btn, a.sre-btn, input[type="submit"], input[type="button"]';
  function paintLevelRows() {
    const main = document.querySelector('main');
    if (!main) return;
    for (const el of main.querySelectorAll('[data-sre-level]')) {
      for (const prop of el.dataset.sreLevel.split(' ')) { const was = el.dataset[`sreWas${prop.replace(/-./g, (x) => x[1].toUpperCase())}`]; if (was) el.style.setProperty(prop, was); else el.style.removeProperty(prop); }
      el.removeAttribute('data-sre-level');
    }
    if (!matchMedia('(min-width: 1000px)').matches) return;
    const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const anchorOf = (kid) => {
      if (kid.matches(LEVEL_FIELD) || kid.matches(LEVEL_BUTTON)) return kid;
      const fields = [...kid.querySelectorAll(LEVEL_FIELD)].filter(visible);
      if (kid.querySelector('textarea, table, .sre-datatable, [data-sre-card]') !== null) return null;
      // D-209: a group of fields already level in one line of its own (levelled first, as the deeper row) stands in the
      // outer row by its first field — on a wide screen it now sits beside fields it used to wrap below
      if (fields.length > 1) {
        const tops = fields.map((f) => f.getBoundingClientRect().top);
        return Math.max(...tops) - Math.min(...tops) <= 1 ? fields[0] : null;
      }
      if (fields.length === 1) return fields[0];
      const buttons = [...kid.querySelectorAll(LEVEL_BUTTON)].filter(visible);
      return buttons.length >= 1 && buttons.length <= 2 && kid.textContent.trim().length < 60 ? buttons[0] : null;
    };
    const rows = new Set();
    for (const c of main.querySelectorAll(`${LEVEL_FIELD}, ${LEVEL_BUTTON}`)) {
      if (c.closest(`table, .sre-datatable, .sre-tabs, li.row, tr, .sre-sheet, .sheet, dialog, ${PRINT_AREA}`) !== null || !visible(c)) continue;
      for (let n = c.parentElement, i = 0; n && n !== main && i < 5; n = n.parentElement, i++) {
        if (n.matches('.sre-pick-row, .sre-date-row, .pick-row')) continue;
        const d = getComputedStyle(n);
        if (/flex|grid/.test(d.display) && !(d.display.includes('flex') && d.flexDirection.startsWith('column'))) rows.add(n);
      }
    }
    const depth = (n) => { let k = 0; for (let x = n; x && x !== main; x = x.parentElement) k += 1; return k; };
    const keep = (el, prop, value) => {
      const key = `sreWas${prop.replace(/-./g, (x) => x[1].toUpperCase())}`;
      const props = new Set((el.dataset.sreLevel ?? '').split(' ').filter(Boolean));
      if (!props.has(prop)) { if (el.style.getPropertyValue(prop)) el.dataset[key] = el.style.getPropertyValue(prop); props.add(prop); }
      el.dataset.sreLevel = [...props].join(' ');
      el.style.setProperty(prop, value, 'important');
    };
    for (const row of [...rows].sort((a, b) => depth(b) - depth(a))) {
      // a wrapper that draws no box (display: contents) hands its children to the row
      const flat = (n) => [...n.children].flatMap((k) => (getComputedStyle(k).display === 'contents' ? flat(k) : [k]));
      // a box standing on the page (D-210, `data-sre-box`) keeps the one card padding: two cards side by side are two pieces of work
      const kids = flat(row).filter(visible).filter((k) => !k.hasAttribute('data-sre-box')).map((k) => ({ k, a: anchorOf(k) })).filter((x) => x.a !== null);
      if (kids.length < 2) continue;
      // one line of the row: the kids whose boxes overlap the first's from top to bottom
      const lines = [];
      for (const x of kids) {
        const r = x.k.getBoundingClientRect();
        const line = lines.find((l) => Math.min(l.bottom, r.bottom) - Math.max(l.top, r.top) > 8);
        if (line) { line.kids.push(x); line.top = Math.min(line.top, r.top); line.bottom = Math.max(line.bottom, r.bottom); } else lines.push({ top: r.top, bottom: r.bottom, kids: [x] });
      }
      for (const line of lines) {
        if (line.kids.length < 2) continue;
        for (const x of line.kids) keep(x.k, 'align-self', 'flex-start');
        const tops = line.kids.map((x) => x.a.getBoundingClientRect().top);
        const target = Math.max(...tops);
        line.kids.forEach((x, i) => {
          const delta = Math.round(target - tops[i]);
          if (delta < 1) return;
          if (x.k === x.a) keep(x.k, 'margin-top', `${parseFloat(getComputedStyle(x.k).marginTop) + delta}px`);
          else keep(x.k, 'padding-top', `${parseFloat(getComputedStyle(x.k).paddingTop) + delta}px`);
        });
        // …and their labels' last lines stand level too (D-207 rule 13): a label higher above its box than the others is
        // moved down to theirs, its box staying where it is
        const words = line.kids.map((x) => {
          if (x.k === x.a || [...x.k.querySelectorAll(LEVEL_FIELD)].filter(visible).length > 1) return null;
          const lab = (x.a.id && x.k.querySelector(`label[for="${CSS.escape(x.a.id)}"]`)) || x.a.closest('label');
          if (!lab || !x.k.contains(lab)) return null;
          const te = lab.contains(x.a) ? [...lab.children].find((c) => !c.contains(x.a) && c.textContent.trim() !== '' && c.getBoundingClientRect().bottom <= x.a.getBoundingClientRect().top) : lab;
          if (!te) return null;
          const rg = document.createRange(); rg.selectNodeContents(te);
          const rs = [...rg.getClientRects()].filter((r) => r.height > 0);
          return rs.length ? { te, bottom: Math.max(...rs.map((r) => r.bottom)) } : null;
        });
        const lowest = Math.max(...words.filter(Boolean).map((w) => w.bottom));
        for (const w of words) {
          if (!w) continue;
          const d = Math.round(lowest - w.bottom);
          if (d < 1) continue;
          const ts = getComputedStyle(w.te);
          if (/^inline/.test(ts.display)) keep(w.te, 'display', 'block');
          keep(w.te, 'margin-top', `${parseFloat(ts.marginTop) + d}px`);
          keep(w.te, 'margin-bottom', `${parseFloat(ts.marginBottom) - d}px`);
        }
      }
    }
  }
  // D-209 (owner, 18 Dec 2026, "still there is lot of empty space"): a form with room for a second column uses it.
  // Three or more fields one under another (each in its own wrapper: a label holding its box, or a block holding a label
  // and its box), in a space with room for another 560 px field beside them, flow into two columns, row by row, in the
  // page's own order; anything else in that space (a heading, an explanation, a button, a list) keeps a whole row. Nothing
  // is moved in the page: the space is drawn as a grid (sre-foundation.css, [data-sre-form-cols]). Measured afresh on every
  // paint, so a narrower window goes back to one column.
  const FORM_FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=range]):not([type=color]):not([type=submit]):not([type=button]), select, textarea';
  const FORM_SKIP = `table, [role=grid], [role=row], li, dialog, .sre-datatable, .sre-menu, header, .sre-tabs, .sre-sheet, .sheet, ${PRINT_AREA}`;
  const FORM_NOT_GROUP = 'h1, h2, h3, h4, h5, h6, legend, table, fieldset, textarea, ul, ol, [data-sre-form-cols], [data-sre-card]';
  const COLUMN_ROOM = 560 + 24;
  function paintWideForms() {
    const main = document.querySelector('main');
    if (!main) return;
    for (const el of main.querySelectorAll('[data-sre-form-cols]')) el.removeAttribute('data-sre-form-cols');
    for (const el of main.querySelectorAll('[data-sre-form-field]')) el.removeAttribute('data-sre-form-field');
    if (!matchMedia('(min-width: 1000px)').matches) return;
    const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const boxes = new Set();
    for (const c of main.querySelectorAll(FORM_FIELD)) {
      if (c.closest(FORM_SKIP) !== null || !shown(c)) continue;
      for (let g = c.parentElement, i = 0; g && g !== main && i < 4; g = g.parentElement, i++) if (g.parentElement) boxes.add(g.parentElement);
    }
    for (const box of boxes) {
      if (box === main || box.closest(FORM_SKIP) !== null || !main.contains(box)) continue;
      const d = getComputedStyle(box);
      if (!/block|flex|grid/.test(d.display)) continue;
      const group = (k) => {
        if (k.matches(FORM_FIELD) || k.matches(FORM_NOT_GROUP) || [...k.querySelectorAll(FORM_NOT_GROUP)].some(shown)) return null;
        const f = [...k.querySelectorAll(FORM_FIELD)].filter(shown);
        return f.length === 1 && k.getBoundingClientRect().height < 240 ? f[0] : null;
      };
      // the kids holding fields: one field (a group, which takes one column) or a row of them (which keeps a whole row)
      const holders = [...box.children].filter(shown).filter((k) => !k.matches(FORM_FIELD) && [...k.querySelectorAll(FORM_FIELD)].some(shown) && ![...k.querySelectorAll(FORM_NOT_GROUP)].some(shown));
      const groups = holders.map((k) => ({ k, f: group(k) })).filter((g) => g.f !== null);
      if (groups.length < 2) continue;
      // one under another: three holders in a row of the page's order start at one left edge, each below the last (a
      // space whose fields already stand side by side is left as it is)
      let run = 1, best = 1;
      for (let i = 1; i < holders.length; i++) {
        const a = holders[i - 1].getBoundingClientRect(), b = holders[i].getBoundingClientRect();
        run = Math.abs(a.left - b.left) <= 2 && b.top >= a.bottom - 1 ? run + 1 : 1;
        best = Math.max(best, run);
      }
      if (best < 3) continue;
      const r = box.getBoundingClientRect();
      const right = r.right - parseFloat(d.paddingRight) - parseFloat(d.borderRightWidth);
      const room = right - Math.max(...groups.map(({ f }) => f.getBoundingClientRect().right));
      if (room < COLUMN_ROOM) continue;
      // two columns, or three when each can still be 440 px wide; every field is put in its column in the page's order,
      // starting again at the left after anything that keeps a whole row
      const width = right - r.left - parseFloat(d.paddingLeft) - parseFloat(d.borderLeftWidth);
      const n = Math.min(3, Math.max(2, Math.floor((width + 24) / (440 + 24))));
      box.setAttribute('data-sre-form-cols', String(n));
      const isGroup = new Set(groups.map(({ k }) => k));
      let col = 0;
      for (const k of [...box.children].filter(shown)) {
        if (isGroup.has(k)) { col = (col % n) + 1; k.setAttribute('data-sre-form-field', String(col)); } else col = 0;
      }
    }
  }
  // D-210 (outside re-audit of 4949c24, update 1.0.2502, 25 Dec 2026): the one look's leftovers. D-208's marks missed a
  // label over a row of choices or a tick box, a box standing on the page that is a notice or a list's row, a quiet
  // button the page drew without an edge, a section left bare beside its page's cards, and the browser's own date box
  // (it writes the date the way the computer's language does — month first on an American English computer).
  const TICK_BOX = 'input[type="checkbox"], input[type="radio"]';
  const clearColour = (c) => c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(String(c));
  const edgedAll = (s) => ['Top', 'Right', 'Bottom', 'Left'].every((k) => parseFloat(s[`border${k}Width`]) > 0 && s[`border${k}Style`] !== 'none' && !clearColour(s[`border${k}Color`]));
  const shownEl = (el) => el.getClientRects().length > 0 && el.closest('[hidden]') === null;
  const LEFT_NOT_BOX = 'input, select, textarea, button, a, label, summary, .sre-btn, .sre-chip, .chip, .badge, .sre-badge, table, thead, tbody, tr, td, th, .sre-datatable, ul, ol, li, .sre-pick-row, .sre-pick, .sre-date, .sre-date-row, fieldset, code, pre, img, canvas, hr, progress, meter, .bar, .track, .sre-progress, .sre-tabs, .sre-segmented, [role="tablist"], [role="group"], .kpi, .kpis, [data-sre-head]';
  const SECTION_HEAD = ':scope > h2, :scope > h3, :scope > header > h2, :scope > .card-head > h2, :scope > .card-head > h3, :scope > div > h2';
  function paintLeftovers() {
    const main = document.querySelector('main');
    if (!main) return;
    // E1: every label has the one look — one over a row of choices, or set above its tick box, too; a tick box's own
    // words beside it stay body words
    for (const l of main.querySelectorAll('label:not([data-sre-label])')) {
      if (l.querySelector(TICK_BOX) || l.closest('table, tr, li.row, .sre-find-wrap') || !shownEl(l)) continue;
      const target = l.htmlFor ? document.getElementById(l.htmlFor) : null;
      if (target && target.matches(TICK_BOX) && shownEl(target)) {
        const a = l.getBoundingClientRect(), b = target.getBoundingClientRect();
        if (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0) continue;
      }
      l.setAttribute('data-sre-label', '');
    }
    // E9: the shop's day/month/year box, on any computer (its words follow the language toggle)
    paintShopDates(main);
    for (const b of main.querySelectorAll('[data-sre-shop-date]')) if (b.placeholder !== ow('datePlaceholder') && typeof b.sreRepaint === 'function') b.sreRepaint();
    if (!matchMedia('(min-width: 1000px)').matches) return;
    const pageBg = getComputedStyle(main).backgroundColor;
    const boxed = (el) => { const s = getComputedStyle(el); return edgedAll(s) || (!clearColour(s.backgroundColor) && s.backgroundColor !== pageBg && parseFloat(s.borderTopLeftRadius) > 0); };
    const inBox = (el) => { for (let n = el.parentElement; n && n !== main; n = n.parentElement) if (n.getBoundingClientRect().width >= 160 && boxed(n)) return true; return false; };
    // E3: a box at least 320 px wide standing on the page — a card, a notice's box, a list's row drawn as a box — has the
    // one card's corners and padding
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_ELEMENT, { acceptNode: (n) => (n.matches(SKIP_SUBTREE) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let el = walker.nextNode(); el !== null; el = walker.nextNode()) {
      if (el.hasAttribute('data-sre-box') || el.matches(LEFT_NOT_BOX) || el.closest('li, .kpis, [data-sre-print], #sheet, #doc') || !shownEl(el)) continue;
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (r.width < 320 || r.height < 40 || /^inline/.test(s.display) || parseFloat(s.borderTopLeftRadius) >= Math.min(r.height, r.width) / 2 - 1) continue;
      if (boxed(el) && !inBox(el)) el.setAttribute('data-sre-box', '');
    }
    // E7: a page's sections are drawn one way — when one block with its own heading is a card, so is each of the others
    let holder = main;
    for (let i = 0; i < 2; i++) { const k = [...holder.children].filter(shownEl); if (k.filter((e) => e.querySelector(SECTION_HEAD)).length >= 2) break; if (k.length === 1) holder = k[0]; else { holder = null; break; } }
    if (holder) {
      const head = (e) => e.matches('[data-sre-head], .page-head, .sre-page-head') || e.querySelector('[data-sre-head], .page-head') !== null;
      const blocks = [...holder.children].filter((e) => shownEl(e) && !head(e) && e.matches('section, div, form') && e.querySelector(SECTION_HEAD) !== null && e.getBoundingClientRect().height >= 56);
      if (blocks.some((e) => boxed(e))) for (const e of blocks) if (!boxed(e)) { e.setAttribute('data-sre-as-card', ''); e.setAttribute('data-sre-box', ''); }
    }
    // E8: a page's explanations are one size — the scale's small words (14 px), as OB-991 set its purpose line and a
    // section's lead; a paragraph a page left at the body size is brought to it
    for (const p of main.querySelectorAll('p')) {
      if (p.hasAttribute('data-sre-explain') || !shownEl(p) || ![...p.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '')) continue;
      if (p.closest('label, table, .sre-datatable, li, [role="alert"], [role="status"], .sre-notice, .kpi, .sre-summary-card, [class*="hint"], small, .sre-field, .sre-pick, figure, .sre-empty, [data-sre-print], #sheet, #doc') || p.matches('[class*="hint"], [class*="tone-"], [class*="note"], .sre-field-msg, .state, .stale, .sample, .freshness, .msg, .status')) continue;
      if (String(p.textContent).replace(/\s+/g, ' ').trim().length < 60) continue;
      const ps = getComputedStyle(p);
      if (Math.round(parseFloat(ps.fontSize)) === 14) continue;
      // its gaps stay as they were drawn (a 1em gap would shrink off the spacing scale with the words)
      const mt = ps.marginTop, mb = ps.marginBottom;
      p.setAttribute('data-sre-explain', '');
      p.style.marginTop = mt; p.style.marginBottom = mb;
    }
    // E6: a quiet button (no fill of its own on the surface under it) has an outline, like the other quiet buttons
    for (const b of main.querySelectorAll('button, .sre-btn, input[type="submit"], input[type="button"]')) {
      if (b.matches('.sre-tab, [role="tab"], [role="switch"], .sre-chip, summary, label') || b.closest('table, nav, .sre-sheet') || !shownEl(b) || b.hasAttribute('data-sre-quiet-edge')) continue;
      if (String(b.textContent || b.value || '').trim() === '') continue;
      const s = getComputedStyle(b);
      let under = 'rgba(0, 0, 0, 0)';
      for (let n = b.parentElement; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (!clearColour(c)) { under = c; break; } }
      if ((clearColour(s.backgroundColor) || s.backgroundColor === under) && !edgedAll(s)) b.setAttribute('data-sre-quiet-edge', '');
    }
  }
  // E9: a browser date box writes and reads the date the way the computer's language does (month first on an American
  // English computer), whatever the hint under it says. Each one in the work becomes the shop's box: the same element,
  // so its page keeps its id, its label, its listeners and its value — the page still writes and reads the day as
  // yyyy-mm-dd, while a person sees and types dd/mm/yyyy; a calendar beside it still picks the day.
  const NATIVE_VALUE = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  function paintShopDates(main) {
    for (const box of main.querySelectorAll('input[type="date"]:not(.sre-date-native)')) {
      if (box.closest('[data-sre-print], #sheet, #doc')) continue;
      const iso = NATIVE_VALUE.get.call(box);
      const min = box.getAttribute('min') ?? '';
      const max = box.getAttribute('max') ?? '';
      box.type = 'text';
      box.setAttribute('data-sre-shop-date', '');
      box.inputMode = 'numeric';
      box.autocomplete = 'off';
      box.placeholder = ow('datePlaceholder');
      box.dataset.min = min; box.dataset.max = max;
      box.removeAttribute('min'); box.removeAttribute('max');
      const show = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? '').trim()); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v ?? ''); };
      const read = () => { const text = NATIVE_VALUE.get.call(box).trim(); if (text === '') return ''; const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text); return m ? (parseShopDate(`${m[3]}/${m[2]}/${m[1]}`) ?? '') : (parseShopDate(text) ?? ''); };
      const check = () => {
        const text = NATIVE_VALUE.get.call(box).trim();
        const got = read();
        let problem = '';
        if (text !== '' && got === '') problem = ow('dateBad');
        else if (got !== '' && box.dataset.min && got < box.dataset.min) problem = fill(ow('dateTooEarly'), { d: dateWords(box.dataset.min) });
        else if (got !== '' && box.dataset.max && got > box.dataset.max) problem = fill(ow('dateTooLate'), { d: dateWords(box.dataset.max) });
        box.setCustomValidity(problem);
        if (problem === '') { box.removeAttribute('aria-invalid'); if (got !== '') box.dataset.iso = got; else delete box.dataset.iso; } else { box.setAttribute('aria-invalid', 'true'); delete box.dataset.iso; }
      };
      // the page's own reads and writes stay in yyyy-mm-dd, as a browser date box gave them
      Object.defineProperty(box, 'value', { configurable: true, get: () => (box.validity.customError ? '' : read()), set: (v) => { NATIVE_VALUE.set.call(box, show(v)); check(); } });
      NATIVE_VALUE.set.call(box, show(iso));
      check();
      box.addEventListener('input', check);
      box.addEventListener('blur', () => { const got = read(); if (got !== '' && !box.validity.customError) NATIVE_VALUE.set.call(box, show(got)); });
      box.form?.addEventListener('reset', () => setTimeout(() => { NATIVE_VALUE.set.call(box, show(NATIVE_VALUE.get.call(box))); check(); }, 0));
      // a calendar beside it, as on the shop's own date field: the browser's picker, only while it is open
      if (box.id && !document.getElementById(`${box.id}-calendar-open`)) {
        const cal = document.createElement('button');
        cal.type = 'button'; cal.id = `${box.id}-calendar-open`; cal.className = 'sre-date-calendar sre-btn sre-btn-quiet';
        cal.setAttribute('data-sample-ok', ''); // it only fills the box beside it; nothing is saved
        const labelText = () => { const l = document.querySelector(`label[for="${CSS.escape(box.id)}"]`) || box.closest('label'); return String(l?.textContent || box.getAttribute('aria-label') || '').trim(); };
        const calWords = () => { cal.textContent = `📅 ${ow('dateCalendar')}`; cal.setAttribute('aria-label', fill(ow('dateCalendarFor'), { label: labelText() })); };
        calWords();
        box.sreRepaint = () => { box.placeholder = ow('datePlaceholder'); calWords(); check(); };
        cal.addEventListener('click', () => {
          document.getElementById(`${box.id}-calendar`)?.remove();
          const native = document.createElement('input');
          native.type = 'date'; native.id = `${box.id}-calendar`; native.className = 'sre-date-native'; native.tabIndex = -1;
          native.setAttribute('aria-hidden', 'true');
          native.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;border:0;padding:0;margin:0;';
          native.value = box.dataset.iso ?? ''; native.min = box.dataset.min ?? ''; native.max = box.dataset.max ?? '';
          native.addEventListener('change', () => {
            if (native.value === '') return;
            box.value = native.value;
            box.dispatchEvent(new Event('input', { bubbles: true }));
            box.dispatchEvent(new Event('change', { bubbles: true }));
            native.remove(); box.focus();
          });
          native.addEventListener('blur', () => setTimeout(() => native.remove(), 0));
          cal.after(native);
          try { native.showPicker(); } catch { native.focus(); }
        });
        const row = document.createElement('span');
        row.className = 'sre-date-row';
        box.replaceWith(row);
        row.append(box, cal);
      }
    }
  }
  function paintAnatomy() { paintHead(); paintTabs(); paintRegisters(); paintNoChoice(); paintNotices(); paintSaidOnce(); paintIdPickers(); paintFieldLabels(); paintCardRows(); paintChartTitles(); paintWideForms(); paintOneLookScale(); paintOneLookComputed(); paintOneLookMarks(); paintLeftovers(); paintLevelRows(); }
  // U7 · the empty choice in a list reads a WORD, never a dash: an <option value=""> whose text is "—", "-", empty or the
  // chrome's own word in either language says "Choose…" / "தேர்வு செய்க" in the reader's language (P2's deferred item).
  // A page that names its empty choice itself ("All stores", "No reason") is left alone. Written only when it changes,
  // so the page's observer settles after one pass.
  const NO_CHOICE_FORMS = new Set(['', '—', '–', '-', 'Choose…', 'தேர்வு செய்க']);
  function paintNoChoice() {
    const main = document.querySelector('main');
    if (!main) return;
    const word = ow('noChoice');
    for (const o of main.querySelectorAll('option[value=""]')) {
      const t = (o.textContent ?? '').trim();
      if (!NO_CHOICE_FORMS.has(t) || t === word) continue;
      o.textContent = word;
      o.dataset.sreNoChoice = '1';
    }
  }
  let anatomyQueued = false;
  const scheduleAnatomy = () => { if (anatomyQueued) return; anatomyQueued = true; requestAnimationFrame(() => { anatomyQueued = false; paintAnatomy(); }); };

  // ── The office page components (W1 · P-07 · P-08 · design system §4.1) ───────────────────────────────────────────
  // One register, one set of states, one summary card, one chip and one form field for every office page, so a page
  // hands over its REAL rows and its words and gets search, filters, sort, paging, a column choice and a record drawer
  // — the same everywhere, in English and Tamil. A page reaches them as `window.sreOffice` (after the chrome loads; a
  // page that paints first listens for `sre:chrome`). Nothing here makes up a figure: a value the page does not have is
  // drawn as "Not known", and an empty list says "nothing yet" — never "all clear" (P-08).
  const OFFICE_WORDS = {
    en: {
      search: 'Search this list', filterAll: 'All', columns: 'Columns', columnsShown: 'Columns to show', open: 'Open', close: 'Close',
      showing: 'Showing {from}–{to} of {n}', showingNone: 'Showing 0 of {n}', previous: 'Previous page', next: 'Next page', page: 'Page {p} of {q}',
      sortBy: 'Sort by {c}', clear: 'Clear search and filters',
      // U5: the sort direction said in words beside the heading (never an arrow alone), the tax-class kind, the box fallback
      sortedAsc: 'low to high', sortedDesc: 'high to low', sortedAscText: 'A to Z', sortedDescText: 'Z to A', notSorted: 'tap to sort',
      'pick_tax-class': 'Which tax class?', 'pickHint_tax-class': 'An HSN code, or a product under it',
      taxClassRowOne: 'HSN {code} — 1 product', taxClassRowMany: 'HSN {code} — {n} products',
      pickFromBox: 'Head office cannot be reached — this list is from this store computer\'s copy of the catalogue (version {v}). A product published since is not in it.',
      thisPage: 'This page', datePlaceholder: 'dd/mm/yyyy', dateCalendar: 'Calendar', dateCalendarFor: 'Choose {label} on a calendar',
      loading: 'Reading the records…', loadingDetail: 'This takes a moment. Nothing is shown until it is read.',
      empty: 'Nothing here yet', emptyDetail: 'No records have been found for this list. An empty list does not mean everything is fine — it means there is nothing to show yet.',
      'pick_role': 'Which roles?', 'pickHint_role': 'A few letters of the role', 'pick_batch': 'Which batch?', 'pickHint_batch': 'The batch code, or its use-by day',
      'pick_case': 'Which case?', 'pickHint_case': 'The case number, or the customer', caseRow: '{id} — {kind} · {who}',
      useThese: 'Use these ({n})', batchRow: 'Batch {id} — use by {day}', pickBatchFirst: 'Choose the product first — the batches are listed for one product at a time. Or type the batch code.',
      noMatchServer: 'Head office found nothing matching this search. Clear the search to see the whole list.', noChoice: 'Choose…',
      noMatch: 'No rows match', noMatchDetail: 'Nothing in this list matches the search or filter. The list itself still has {n} row(s).',
      error: 'Could not read this list', errorDetail: 'Nothing was changed. Try again; if it keeps happening, tell the manager.',
      offline: 'Head office cannot be reached', offlineDetail: 'This list could not be read, so nothing here is current. Nothing was changed.',
      denied: 'Your role cannot open this', deniedDetail: 'Ask the owner or the manager if you need it.',
      notKnown: 'Not known', required: 'required', fillIn: 'Fill in "{f}".', fixFields: 'Some answers need fixing before this can be sent:', tryAgain: 'Try again',
      beforeThis: 'Before this is sent', goBack: 'Go back', confirm: 'Confirm', reasonShort: 'Say why in at least {n} letters.',
      pick_product: 'Which product?', pick_supplier: 'Which supplier?', pick_person: 'Which person?', pick_place: 'Which place?', pick_store: 'Which store?', pick_till: 'Which till?', pick_customer: 'Which customer?', pick_approval: 'Which approval?',
      pickSearch: 'Type a few letters of the name, or the code', pickHint: 'A name, a code or a barcode',
      pickHint_product: 'A name, an item code or a barcode', pickHint_supplier: 'A supplier\'s name or code', pickHint_person: 'A person\'s name', pickHint_place: 'A place or bin', pickHint_store: 'A store\'s name', pickHint_customer: 'A customer number', pickHint_approval: 'What was asked for',
      pickCount: '{n} found', pickMore: '{n} more — type more letters', pickRecent: 'Chosen recently on this computer', recentPick: 'recent',
      pickEmptyDetail: 'Head office holds nothing in this list yet, so there is nothing to pick from.', pickNoMatchDetail: 'Nothing in this list matches what was typed. The list has {n} to choose from.',
      pickUnknownDetail: 'The store computer has not been given this list, so it cannot be searched here.', pickCodeDetail: 'The list could not be read. If you know the code, type it below.',
      pickNoBarcode: 'No product carries that barcode at head office.',
      typeCodeInstead: 'Type the code instead', useThisCode: 'Use this code', choose: 'Choose…', clearPick: 'Clear', nothingChosen: 'Nothing chosen yet',
      dateHint: 'Day / month / year, for example 31/10/2026', dateBad: 'That is not a real date. Write it as day/month/year, for example 31/10/2026.', dateTooEarly: 'That is before {d}.', dateTooLate: 'That is after {d}.',
      refused: 'Head office refused:', refusedPlain: 'it did not accept what was sent', nothingChangedWord: 'Nothing was changed.', tryAgainTell: 'Try again; if it keeps happening, tell the manager.',
      // Batch 18b · B1: the list's download
      download: 'Download to Excel', downloadHint: 'Save exactly the rows shown here (your search and filters, every page) as a file Excel opens',
      downloaded: 'Downloaded {n} row(s) to {file}.', downloadRedacted: 'Personal data removed (you are not allowed to see it): {c}.',
      downloadRecorded: 'Head office has a record of this download.', downloadWaiting: 'Head office cannot be reached, so the record of this download is kept on this computer and sent when it answers ({n} waiting).',
      downloadRefused: 'Head office did not take the record of this download; it is kept on this computer ({n} waiting). Tell the manager.',
      downloadNotKept: 'This computer could not keep the record of this download. Tell the manager.',
      downloadNothing: 'There are no rows to download.', downloadNoRead: 'The list could not be read in full, so nothing was downloaded. Try again.',
    },
    ta: {
      search: 'இந்தப் பட்டியலில் தேடு', filterAll: 'அனைத்தும்', columns: 'நெடுவரிசைகள்', columnsShown: 'காட்ட வேண்டிய நெடுவரிசைகள்', open: 'திற', close: 'மூடு',
      showing: '{n} இல் {from}–{to} காட்டப்படுகிறது', showingNone: '{n} இல் 0 காட்டப்படுகிறது', previous: 'முந்தைய பக்கம்', next: 'அடுத்த பக்கம்', page: 'பக்கம் {p} / {q}',
      sortBy: '{c} படி வரிசைப்படுத்து', clear: 'தேடலையும் வடிகட்டியையும் அழி',
      sortedAsc: 'குறைவிலிருந்து அதிகம்', sortedDesc: 'அதிகத்திலிருந்து குறைவு', sortedAscText: 'அகரவரிசை', sortedDescText: 'எதிர் அகரவரிசை', notSorted: 'வரிசைப்படுத்தத் தட்டவும்',
      'pick_tax-class': 'எந்த வரி வகுப்பு?', 'pickHint_tax-class': 'HSN குறியீடு, அல்லது அதன் கீழுள்ள ஒரு பொருள்',
      taxClassRowOne: 'HSN {code} — 1 பொருள்', taxClassRowMany: 'HSN {code} — {n} பொருள்கள்',
      pickFromBox: 'தலைமை அலுவலகத்தை அடைய முடியவில்லை — இந்தப் பட்டியல் இந்தக் கடை கணினியின் பட்டியல் நகலிலிருந்து (பதிப்பு {v}). அதன் பின் வெளியிடப்பட்ட பொருள் இதில் இல்லை.',
      thisPage: 'இந்தப் பக்கம்', datePlaceholder: 'நா/மா/ஆண்டு', dateCalendar: 'நாள்காட்டி', dateCalendarFor: '{label} — நாள்காட்டியில் தேர்வு செய்யவும்',
      loading: 'பதிவுகளைப் படிக்கிறது…', loadingDetail: 'சிறிது நேரம் ஆகும். படிக்கும் வரை எதுவும் காட்டப்படாது.',
      empty: 'இன்னும் எதுவும் இல்லை', emptyDetail: 'இந்தப் பட்டியலுக்கு எந்தப் பதிவும் கிடைக்கவில்லை. காலியான பட்டியல் எல்லாம் சரி என்று பொருளல்ல — காட்ட இன்னும் எதுவும் இல்லை என்று பொருள்.',
      'pick_role': 'எந்தப் பணிப் பொறுப்புகள்?', 'pickHint_role': 'பொறுப்பின் சில எழுத்துகள்', 'pick_batch': 'எந்தத் தொகுதி?', 'pickHint_batch': 'தொகுதிக் குறியீடு, அல்லது பயன்படுத்தும் கடைசி நாள்',
      'pick_case': 'எந்த வழக்கு?', 'pickHint_case': 'வழக்கு எண், அல்லது வாடிக்கையாளர்', caseRow: '{id} — {kind} · {who}',
      useThese: 'இவற்றைப் பயன்படுத்து ({n})', batchRow: 'தொகுதி {id} — {day} வரை பயன்படுத்தலாம்', pickBatchFirst: 'முதலில் பொருளைத் தேர்வு செய்க: தொகுதிகள் ஒரு பொருளுக்கு ஒரு முறை பட்டியலிடப்படும். அல்லது தொகுதிக் குறியீட்டைத் தட்டச்சு செய்க.',
      noMatchServer: 'இந்தத் தேடலுக்குப் பொருந்துவது எதையும் தலைமை அலுவலகம் கண்டுபிடிக்கவில்லை. முழுப் பட்டியலைக் காண தேடலை அழிக்கவும்.', noChoice: 'தேர்வு செய்க',
      noMatch: 'பொருந்தும் வரிசை இல்லை', noMatchDetail: 'தேடலுக்கோ வடிகட்டிக்கோ இந்தப் பட்டியலில் எதுவும் பொருந்தவில்லை. பட்டியலில் இன்னும் {n} வரிசை(கள்) உள்ளன.',
      error: 'இந்தப் பட்டியலைப் படிக்க முடியவில்லை', errorDetail: 'எதுவும் மாற்றப்படவில்லை. மீண்டும் முயலவும்; தொடர்ந்தால் மேலாளரிடம் சொல்லவும்.',
      offline: 'தலைமை அலுவலகத்தை அடைய முடியவில்லை', offlineDetail: 'இந்தப் பட்டியலைப் படிக்க முடியவில்லை, எனவே இங்கு எதுவும் தற்போதையது அல்ல. எதுவும் மாற்றப்படவில்லை.',
      denied: 'உங்கள் பங்கால் இதைத் திறக்க முடியாது', deniedDetail: 'தேவையெனில் உரிமையாளர் அல்லது மேலாளரிடம் கேளுங்கள்.',
      notKnown: 'தெரியவில்லை', required: 'கட்டாயம்', fillIn: '"{f}" நிரப்பவும்.', fixFields: 'அனுப்பும் முன் சில பதில்களைச் சரிசெய்ய வேண்டும்:', tryAgain: 'மீண்டும் முயல்',
      beforeThis: 'இது அனுப்பப்படும் முன்', goBack: 'பின் செல்', confirm: 'உறுதிப்படுத்து', reasonShort: 'குறைந்தது {n} எழுத்துகளில் ஏன் என்று சொல்லவும்.',
      pick_product: 'எந்தப் பொருள்?', pick_supplier: 'எந்த விநியோகஸ்தர்?', pick_person: 'யார்?', pick_place: 'எந்த இடம்?', pick_store: 'எந்தக் கடை?', pick_till: 'எந்தக் கவுண்டர்?', pick_customer: 'எந்த வாடிக்கையாளர்?', pick_approval: 'எந்த அனுமதி?',
      pickSearch: 'பெயரின் சில எழுத்துகள், அல்லது குறியீடு', pickHint: 'பெயர், குறியீடு அல்லது பார்கோடு',
      pickHint_product: 'பெயர், பொருள் குறியீடு அல்லது பார்கோடு', pickHint_supplier: 'விநியோகஸ்தரின் பெயர் அல்லது குறியீடு', pickHint_person: 'ஒருவரின் பெயர்', pickHint_place: 'இடம் அல்லது தட்டு', pickHint_store: 'கடையின் பெயர்', pickHint_customer: 'வாடிக்கையாளர் எண்', pickHint_approval: 'என்ன கேட்கப்பட்டது',
      pickCount: '{n} கிடைத்தன', pickMore: 'இன்னும் {n} — மேலும் எழுத்துகளைத் தட்டச்சு செய்க', pickRecent: 'இந்தக் கணினியில் சமீபத்தில் தேர்ந்தவை', recentPick: 'சமீபம்',
      pickEmptyDetail: 'இந்தப் பட்டியலில் தலைமை அலுவலகத்தில் இன்னும் எதுவும் இல்லை, எனவே தேர்ந்தெடுக்க எதுவும் இல்லை.', pickNoMatchDetail: 'தட்டச்சு செய்ததற்கு இந்தப் பட்டியலில் எதுவும் பொருந்தவில்லை. பட்டியலில் {n} உள்ளன.',
      pickUnknownDetail: 'கடை கணினிக்கு இந்தப் பட்டியல் கொடுக்கப்படவில்லை, எனவே இங்கு தேட முடியாது.', pickCodeDetail: 'பட்டியலைப் படிக்க முடியவில்லை. குறியீடு தெரிந்தால் கீழே தட்டச்சு செய்யவும்.',
      pickNoBarcode: 'அந்தப் பார்கோடு கொண்ட பொருள் தலைமை அலுவலகத்தில் இல்லை.',
      typeCodeInstead: 'அதற்குப் பதிலாகக் குறியீட்டைத் தட்டச்சு செய்க', useThisCode: 'இந்தக் குறியீட்டைப் பயன்படுத்து', choose: 'தேர்ந்தெடு…', clearPick: 'அழி', nothingChosen: 'இன்னும் எதுவும் தேர்ந்தெடுக்கப்படவில்லை',
      dateHint: 'நாள் / மாதம் / ஆண்டு, எடுத்துக்காட்டாக 31/10/2026', dateBad: 'அது உண்மையான தேதி அல்ல. நாள்/மாதம்/ஆண்டு என எழுதவும், எடுத்துக்காட்டாக 31/10/2026.', dateTooEarly: 'அது {d} க்கு முன்.', dateTooLate: 'அது {d} க்குப் பின்.',
      refused: 'தலைமை அலுவலகம் மறுத்தது:', refusedPlain: 'அனுப்பியதை அது ஏற்கவில்லை', nothingChangedWord: 'எதுவும் மாற்றப்படவில்லை.', tryAgainTell: 'மீண்டும் முயலவும்; தொடர்ந்தால் மேலாளரிடம் சொல்லவும்.',
      download: 'Excel கோப்பாகப் பதிவிறக்கு', downloadHint: 'இங்கே காட்டப்படும் வரிசைகளை மட்டும் (உங்கள் தேடல், வடிகட்டி, எல்லாப் பக்கங்களும்) Excel திறக்கும் கோப்பாகச் சேமி',
      downloaded: '{n} வரிசை(கள்) {file} கோப்பில் பதிவிறக்கப்பட்டன.', downloadRedacted: 'தனிப்பட்ட தகவல் நீக்கப்பட்டது (பார்க்க உங்களுக்கு அனுமதி இல்லை): {c}.',
      downloadRecorded: 'இந்தப் பதிவிறக்கத்தின் பதிவு தலைமை அலுவலகத்தில் உள்ளது.', downloadWaiting: 'தலைமை அலுவலகத்தை அடைய முடியவில்லை, எனவே இந்தப் பதிவிறக்கத்தின் பதிவு இந்தக் கணினியில் வைக்கப்பட்டு, அது பதில் சொல்லும்போது அனுப்பப்படும் ({n} காத்திருக்கின்றன).',
      downloadRefused: 'இந்தப் பதிவிறக்கத்தின் பதிவைத் தலைமை அலுவலகம் ஏற்கவில்லை; அது இந்தக் கணினியில் வைக்கப்பட்டுள்ளது ({n} காத்திருக்கின்றன). மேலாளரிடம் சொல்லவும்.',
      downloadNotKept: 'இந்தப் பதிவிறக்கத்தின் பதிவை இந்தக் கணினியால் வைக்க முடியவில்லை. மேலாளரிடம் சொல்லவும்.',
      downloadNothing: 'பதிவிறக்க வரிசைகள் இல்லை.', downloadNoRead: 'பட்டியலை முழுமையாகப் படிக்க முடியவில்லை, எனவே எதுவும் பதிவிறக்கப்படவில்லை. மீண்டும் முயலவும்.',
    },
  };
  const ow = (key) => OFFICE_WORDS[lang()][key] ?? OFFICE_WORDS.en[key];
  const fill = (text, values) => Object.entries(values).reduce((s, [k, v]) => s.split(`{${k}}`).join(String(v)), text);
  /** A page's words: a plain string, or `{ en, ta }` drawn in the reader's language. */
  const said = (pair) => word(pair);
  const STATE_ICONS = Object.freeze({ loading: 'clock', empty: 'list', noMatch: 'search-x', error: 'circle-alert', offline: 'triangle-alert', denied: 'lock', unknown: 'circle-help' });

  /** A plain-language state in place of content: loading · empty ("nothing yet") · no match · error · offline · denied. */
  function officeState(host, kind, opts = {}) {
    const box = document.createElement('div');
    box.className = 'sre-empty sre-state';
    box.dataset.state = kind;
    box.setAttribute('role', kind === 'error' || kind === 'offline' ? 'alert' : 'status');
    const mark = icon(STATE_ICONS[kind] ?? 'circle-help', 32);
    if (mark) box.append(mark);
    const title = document.createElement('strong');
    title.textContent = opts.title !== undefined ? said(opts.title) : ow(kind === 'noMatch' ? 'noMatch' : kind);
    const detail = document.createElement('span');
    detail.className = 'sre-state-detail';
    detail.textContent = opts.detail !== undefined ? said(opts.detail) : fill(ow(`${kind}Detail`) ?? '', opts.values ?? {});
    box.append(title, detail);
    if (typeof opts.action === 'function') {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sre-btn';
      b.textContent = opts.actionLabel !== undefined ? said(opts.actionLabel) : ow('tryAgain');
      b.addEventListener('click', opts.action);
      box.append(b);
    }
    if (host) host.replaceChildren(box);
    return box;
  }

  /** A status chip: the tone's shape and its words (never colour alone). */
  function officeChip(tone, label) {
    const words = said(label);
    if (window.sreIcon && typeof window.sreIcon.chip === 'function') return window.sreIcon.chip({ tone, label: words });
    const span = document.createElement('span'); span.className = 'sre-chip'; span.dataset.tone = tone; span.textContent = words; return span;
  }

  // U5 (G13): a record's lifecycle state as the one chip — the tone's shape and the words of both languages, never a bare
  // pill, a two-tone colour or a ⚠/✓ character. A state the table does not know is shown as it was given, in the unknown
  // tone (said, never guessed). A page may pass its own words for the label and keep the state's tone.
  const RECORD_STATES = Object.freeze({
    draft: { tone: 'idle', en: 'Draft', ta: 'வரைவு' },
    proposed: { tone: 'pending', en: 'Proposed', ta: 'முன்மொழியப்பட்டது' },
    pending: { tone: 'pending', en: 'Waiting', ta: 'காத்திருக்கிறது' },
    waiting: { tone: 'pending', en: 'Waiting', ta: 'காத்திருக்கிறது' },
    submitted: { tone: 'pending', en: 'Sent for approval', ta: 'அனுமதிக்கு அனுப்பப்பட்டது' },
    approved: { tone: 'ok', en: 'Approved', ta: 'அனுமதிக்கப்பட்டது' },
    rejected: { tone: 'error', en: 'Rejected', ta: 'நிராகரிக்கப்பட்டது' },
    refused: { tone: 'error', en: 'Refused', ta: 'மறுக்கப்பட்டது' },
    open: { tone: 'pending', en: 'Open', ta: 'திறந்துள்ளது' },
    closed: { tone: 'idle', en: 'Closed', ta: 'மூடப்பட்டது' },
    done: { tone: 'ok', en: 'Done', ta: 'முடிந்தது' },
    completed: { tone: 'ok', en: 'Done', ta: 'முடிந்தது' },
    cancelled: { tone: 'idle', en: 'Cancelled', ta: 'ரத்து செய்யப்பட்டது' },
    active: { tone: 'ok', en: 'Active', ta: 'செயலில்' },
    inactive: { tone: 'idle', en: 'Not active', ta: 'செயலில் இல்லை' },
    archived: { tone: 'idle', en: 'Archived', ta: 'காப்பகப்படுத்தப்பட்டது' },
    held: { tone: 'pending', en: 'On hold', ta: 'நிறுத்தி வைக்கப்பட்டது' },
    released: { tone: 'ok', en: 'Released', ta: 'விடுவிக்கப்பட்டது' },
    sent: { tone: 'ok', en: 'Sent', ta: 'அனுப்பப்பட்டது' },
    unsent: { tone: 'pending', en: 'Not sent yet', ta: 'இன்னும் அனுப்பப்படவில்லை' },
    received: { tone: 'ok', en: 'Received', ta: 'பெறப்பட்டது' },
    partial: { tone: 'pending', en: 'Partly done', ta: 'பகுதி முடிந்தது' },
    failed: { tone: 'error', en: 'Failed', ta: 'தோல்வி' },
    error: { tone: 'error', en: 'Error', ta: 'பிழை' },
    overdue: { tone: 'error', en: 'Overdue', ta: 'தாமதம்' },
    due: { tone: 'pending', en: 'Due', ta: 'நிலுவை' },
    paid: { tone: 'ok', en: 'Paid', ta: 'செலுத்தப்பட்டது' },
    unpaid: { tone: 'pending', en: 'Not paid', ta: 'செலுத்தப்படவில்லை' },
    matched: { tone: 'ok', en: 'Matched', ta: 'பொருந்தியது' },
    unmatched: { tone: 'pending', en: 'Not matched', ta: 'பொருந்தவில்லை' },
    posted: { tone: 'ok', en: 'Posted', ta: 'பதிவிடப்பட்டது' },
    locked: { tone: 'idle', en: 'Locked', ta: 'பூட்டப்பட்டது' },
    expired: { tone: 'error', en: 'Expired', ta: 'காலாவதி' },
    recalled: { tone: 'error', en: 'Recalled', ta: 'திரும்பப் பெறப்பட்டது' },
    scheduled: { tone: 'pending', en: 'Scheduled', ta: 'திட்டமிடப்பட்டது' },
    running: { tone: 'pending', en: 'Running', ta: 'இயங்குகிறது' },
    stopped: { tone: 'idle', en: 'Stopped', ta: 'நிறுத்தப்பட்டது' },
    ok: { tone: 'ok', en: 'OK', ta: 'சரி' },
    warning: { tone: 'degraded', en: 'Needs attention', ta: 'கவனம் தேவை' },
    unknown: { tone: 'unknown', en: 'Not known', ta: 'தெரியவில்லை' },
  });
  function officeRecordChip(state, label) {
    const key = String(state ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-');
    const known = RECORD_STATES[key] ?? RECORD_STATES[key.replace(/-/g, '')] ?? null;
    const tone = known ? known.tone : 'unknown';
    const words = () => (label !== undefined ? said(label) : known ? said(known) : (key === '' ? ow('notKnown') : String(state)));
    const chip = officeChip(tone, words());
    chip.dataset.state = key;
    // the words follow the toggle while the chip is on the page; a chip the page has since replaced is let go
    adapterRepaints.add(() => {
      if (!chip.isConnected) throw new Error('gone');
      const text = [...chip.childNodes].reverse().find((n) => n.nodeType === 3 || (n.nodeType === 1 && n.tagName === 'SPAN' && !n.classList.contains('sre-icon')));
      if (text) text.textContent = words();
    });
    return chip;
  }

  /**
   * Summary cards: `{ label, value, note?, tone?, href?, icon? }` each. `value` null or undefined is "Not known" — never 0.
   * A number is drawn as the page gave it (a page formats money itself, from its own figures).
   * U7: `ids: { card, label, value }` keeps a page's own element ids on the card's parts (its tests and its toggle read them).
   */
  function officeCards(host, cards) {
    const list = document.createElement('div');
    list.className = 'sre-summary';
    for (const c of cards) {
      const card = document.createElement(c.href ? 'a' : 'div');
      card.className = 'sre-summary-card';
      if (c.href) card.href = c.href;
      if (c.tone) card.dataset.tone = c.tone;
      if (c.ids?.card) card.id = c.ids.card;
      const head = document.createElement('span');
      head.className = 'sre-summary-label';
      const mark = c.icon ? icon(c.icon, 18) : null;
      if (mark) head.append(mark);
      head.append(document.createTextNode(said(c.label)));
      const value = document.createElement('b');
      value.className = 'sre-summary-value';
      const known = c.value !== null && c.value !== undefined && c.value !== '';
      value.textContent = known ? String(c.value) : ow('notKnown');
      if (!known) value.classList.add('sre-unknown');
      if (c.ids?.label) head.id = c.ids.label;
      if (c.ids?.value) value.id = c.ids.value;
      card.append(head, value);
      if (c.note !== undefined && said(c.note) !== '') {
        const note = document.createElement('span');
        note.className = 'sre-summary-note';
        note.textContent = said(c.note);
        card.append(note);
      }
      list.append(card);
    }
    if (host) host.replaceChildren(list);
    return list;
  }

  /**
   * A form field: a visible label (the field's name), a required mark said in words for a screen reader, a hint, and a
   * message slot the checker fills in plain language. Returns the `<div class="sre-field">`; the control is its `input`.
   */
  function officeField({ id, label, type = 'text', required = false, hint, options, value, inputmode, autocomplete = 'off' }) {
    const wrap = document.createElement('div');
    wrap.className = 'sre-field';
    const lab = document.createElement('label');
    lab.htmlFor = id;
    lab.className = 'sre-field-label';
    lab.append(document.createTextNode(said(label)));
    if (required) {
      const mark = document.createElement('span');
      mark.className = 'sre-req';
      mark.textContent = ` (${ow('required')})`;
      lab.append(mark);
    }
    let control;
    if (type === 'select') {
      control = document.createElement('select');
      control.className = 'sre-select';
      for (const o of options ?? []) { const opt = document.createElement('option'); opt.value = o.value; opt.textContent = said(o.label); control.append(opt); }
    } else if (type === 'textarea') {
      control = document.createElement('textarea');
      control.className = 'sre-input';
      control.rows = 3;
    } else {
      control = document.createElement('input');
      control.type = type;
      control.className = 'sre-input';
      control.autocomplete = autocomplete;
      if (inputmode) control.inputMode = inputmode;
    }
    control.id = id;
    if (value !== undefined) control.value = value;
    if (required) { control.required = true; control.setAttribute('aria-required', 'true'); }
    const describedBy = [];
    if (hint !== undefined) {
      const h = document.createElement('span');
      h.className = 'sre-field-hint';
      h.id = `${id}-hint`;
      h.textContent = said(hint);
      describedBy.push(h.id);
      wrap.append(lab, h);
    } else wrap.append(lab);
    const msg = document.createElement('span');
    msg.className = 'sre-field-msg';
    msg.id = `${id}-msg`;
    msg.hidden = true;
    describedBy.push(msg.id);
    control.setAttribute('aria-describedby', describedBy.join(' '));
    wrap.append(control, msg);
    // the field's own words follow the toggle (U3 · NFR-08): the label, "(required)", the hint
    wrap.sreWords = { label, required, hint };
    adapterRepaints.add(() => { if (!wrap.isConnected) throw new Error('gone'); repaintFieldWords(wrap); });
    return wrap;
  }
  /** Rewrite a shared field's label, "(required)" mark and hint in the reader's language (the control keeps its value). */
  function repaintFieldWords(wrap) {
    const w = wrap.sreWords;
    if (!w) return;
    const lab = wrap.querySelector(':scope > .sre-field-label');
    if (lab && lab.firstChild && lab.firstChild.nodeType === 3) lab.firstChild.textContent = said(w.label);
    const req = lab ? lab.querySelector('.sre-req') : null;
    if (req) req.textContent = ` (${ow('required')})`;
    const hint = wrap.querySelector(':scope > .sre-field-hint');
    if (hint) hint.textContent = w.hint !== undefined ? said(w.hint) : (wrap.classList.contains('sre-date') ? ow('dateHint') : hint.textContent);
    if (typeof wrap.sreRepaint === 'function') wrap.sreRepaint();
  }

  /**
   * Check a form's fields before anything is sent: every required field filled in, every field's own browser rule kept.
   * Each wrong field says what to do beside it, the first one takes the focus, and the answer is true only when all are
   * right. A page sends nothing on false.
   */
  function officeCheck(form) {
    const bad = [];
    for (const field of form.querySelectorAll('.sre-field')) {
      // a pick field keeps its id in a hidden input; the words and the focus go to what the person sees (U2)
      const isPick = field.classList.contains('sre-pick');
      const control = isPick ? field.querySelector('input[type="hidden"]') : field.querySelector('input, select, textarea');
      const seen = isPick ? field.querySelector('.sre-pick-shown') : control;
      const landing = isPick ? field.querySelector('.sre-pick-choose') : control;
      const msg = field.querySelector('.sre-field-msg');
      if (!control || !msg) continue;
      const name = (field.querySelector('.sre-field-label')?.firstChild?.textContent ?? '').trim();
      let problem = '';
      if (control.required && String(control.value ?? '').trim() === '') problem = fill(ow('fillIn'), { f: name });
      else if (typeof control.checkValidity === 'function' && !control.checkValidity()) problem = control.validationMessage || fill(ow('fillIn'), { f: name });
      msg.hidden = problem === '';
      msg.textContent = problem;
      if (problem === '') seen.removeAttribute('aria-invalid'); else { seen.setAttribute('aria-invalid', 'true'); bad.push(landing); }
    }
    if (bad.length > 0) bad[0].focus();
    return bad.length === 0;
  }

  // ── The record drawer: one record, opened from a register row; Escape or Close shuts it and the focus goes back ──
  let drawerReturn = null;
  function officeDrawer({ title, body }) {
    let aside = byId('sre-drawer');
    if (!aside) {
      aside = document.createElement('aside');
      aside.id = 'sre-drawer';
      aside.className = 'sre-drawer';
      aside.setAttribute('role', 'dialog');
      aside.setAttribute('aria-modal', 'true');
      aside.setAttribute('aria-labelledby', 'sre-drawer-title');
      aside.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
      document.body.append(aside);
    }
    drawerReturn = document.activeElement;
    const head = document.createElement('div');
    head.className = 'sre-drawer-head';
    const h = document.createElement('h2');
    h.id = 'sre-drawer-title';
    h.textContent = said(title);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'sre-btn';
    close.id = 'sre-drawer-close';
    const x = icon('x', 18);
    if (x) close.append(x);
    close.append(document.createTextNode(ow('close')));
    close.addEventListener('click', () => closeDrawer());
    head.append(h, close);
    const inner = document.createElement('div');
    inner.className = 'sre-drawer-body';
    if (body) inner.append(body);
    aside.replaceChildren(head, inner);
    aside.hidden = false;
    close.focus();
    return aside;
  }
  function closeDrawer() {
    const aside = byId('sre-drawer');
    if (!aside || aside.hidden) return;
    aside.hidden = true;
    if (drawerReturn && typeof drawerReturn.focus === 'function' && document.contains(drawerReturn)) drawerReturn.focus();
    drawerReturn = null;
  }
  // ── The confirm sheet (OB-698, 2 Nov 2026 · design system §1.3 · §27.1): consequence, authority, then the person's
  // own word — BEFORE money, stock, a price or a privilege moves. `await sreOffice.confirm({ title, detail, authority,
  // confirmLabel, tone, reason? })` → `{ ok: true, reason? }` only on the confirm button; Go back, Escape, a tap on the
  // scrim, a second ask or leaving the page all answer `{ ok: false }`, and the page sends nothing on that. The safe
  // answer holds the focus; Enter never confirms unless the focus is on the confirm button itself. A required reason
  // refuses a blank with the message beside the field (the shared field rules). Never a browser dialog.
  let confirmOpen = null;
  function officeConfirm(spec) {
    if (confirmOpen) confirmOpen.finish(false);
    return new Promise((resolve) => {
      const opener = document.activeElement;
      const tone = spec.tone === 'danger' ? 'danger' : 'primary';
      const sheet = document.createElement('div');
      sheet.className = 'sre-sheet sre-confirm';
      sheet.id = 'sre-confirm';
      sheet.dataset.tone = tone;
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-modal', 'true');
      sheet.setAttribute('aria-labelledby', 'sre-confirm-title');
      sheet.setAttribute('aria-describedby', 'sre-confirm-detail');
      const inner = document.createElement('form');
      inner.className = 'sre-sheet-inner';
      inner.noValidate = true;
      inner.addEventListener('submit', (e) => { e.preventDefault(); });
      const kicker = document.createElement('p');
      kicker.className = 'sre-confirm-kicker';
      const h = document.createElement('h2');
      h.id = 'sre-confirm-title';
      const detail = document.createElement('p');
      detail.id = 'sre-confirm-detail';
      detail.className = 'sre-confirm-detail';
      const authority = document.createElement('p');
      authority.className = 'sre-confirm-authority';
      let reasonWrap = null;
      if (spec.reason) {
        reasonWrap = officeField({ id: 'sre-confirm-reason', label: spec.reason.label, type: 'textarea', required: spec.reason.required !== false, hint: spec.reason.hint });
      }
      const actions = document.createElement('div');
      actions.className = 'sre-confirm-actions';
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'sre-btn';
      back.id = 'sre-confirm-back';
      const go = document.createElement('button');
      go.type = 'button';
      go.className = `sre-btn ${tone === 'danger' ? 'sre-btn-danger' : 'sre-btn-primary'}`;
      go.id = 'sre-confirm-go';
      actions.append(back, go);
      inner.append(kicker, h, detail, authority);
      if (reasonWrap) inner.append(reasonWrap);
      inner.append(actions);
      sheet.append(inner);

      const paintWords = () => {
        kicker.textContent = ow('beforeThis');
        h.textContent = said(spec.title);
        detail.textContent = said(spec.detail);
        authority.textContent = spec.authority ? said(spec.authority) : '';
        authority.hidden = !spec.authority;
        back.textContent = ow('goBack');
        go.textContent = spec.confirmLabel ? said(spec.confirmLabel) : ow('confirm');
        if (reasonWrap) {
          const lab = reasonWrap.querySelector('.sre-field-label');
          if (lab) { lab.replaceChildren(document.createTextNode(said(spec.reason.label))); if (spec.reason.required !== false) { const mark = document.createElement('span'); mark.className = 'sre-req'; mark.textContent = ` (${ow('required')})`; lab.append(mark); } }
          const hint = reasonWrap.querySelector('.sre-field-hint');
          if (hint && spec.reason.hint) hint.textContent = said(spec.reason.hint);
        }
      };
      const observer = new MutationObserver(paintWords);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

      const focusables = () => [...inner.querySelectorAll('button, textarea, input, select, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.disabled && visible(el));
      const finish = (ok) => {
        if (confirmOpen !== me) return;
        let reason;
        if (ok && reasonWrap) {
          const control = reasonWrap.querySelector('textarea');
          const msg = reasonWrap.querySelector('.sre-field-msg');
          const text = String(control.value ?? '').trim();
          const min = spec.reason.minLength ?? 1;
          let problem = '';
          if (text === '' && spec.reason.required !== false) problem = fill(ow('fillIn'), { f: said(spec.reason.label) });
          else if (text !== '' && text.length < min) problem = fill(ow('reasonShort'), { n: min });
          msg.hidden = problem === '';
          msg.textContent = problem;
          if (problem !== '') { control.setAttribute('aria-invalid', 'true'); control.focus(); return; }
          control.removeAttribute('aria-invalid');
          reason = text;
        }
        confirmOpen = null;
        observer.disconnect();
        window.removeEventListener('pagehide', onLeave);
        sheet.remove();
        if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
        resolve(ok ? (reason === undefined ? { ok: true } : { ok: true, reason }) : { ok: false });
      };
      const onLeave = () => finish(false);
      const me = { finish };
      confirmOpen = me;
      window.addEventListener('pagehide', onLeave);
      back.addEventListener('click', () => finish(false));
      go.addEventListener('click', () => finish(true));
      sheet.addEventListener('click', (e) => { if (e.target === sheet) finish(false); });
      sheet.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); finish(false); return; }
        if (e.key === 'Enter' && e.target !== go && e.target !== back && !(e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); return; }
        if (e.key === 'Tab') {
          const list = focusables();
          if (list.length === 0) return;
          const first = list[0]; const last = list[list.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      });
      paintWords();
      document.body.append(sheet);
      back.focus();
    });
  }

  // ── U2 (G5 · G14 · G16): pick a thing by its NAME, a date a shop person reads, a name for an id, who is looking ──────
  //
  // A shop person knows "Toor dal", "Ravi" and "the back store", not `p-dal`, `u-ravi` and `S1-BACK`. The picker is one
  // sheet with a search box and a list; the lists come from the store computer's signed pack (people, places, the store —
  // there with head office down, P-01) or from head office's own routes in the person's session (products, suppliers,
  // customers, approvals) — never from a route the person may not read. When a list cannot be read the sheet SAYS so and,
  // where the page allows, offers "Type the code instead", so nothing is ever a dead end (P-08). The last ten picks per
  // kind are this browser's convenience only.
  const directory = () => (window.sreDirectory && typeof window.sreDirectory === 'object' ? window.sreDirectory : null);
  const PICK_KINDS = Object.freeze(['product', 'supplier', 'person', 'place', 'store', 'customer', 'approval', 'tax-class', 'role', 'batch', 'case', 'till']);
  const listCache = new Map(); // kind → { at, rows } for a minute: the person types, the list does not re-read on every key
  const LIST_TTL_MS = 60_000;
  const pickKey = (kind) => `sre.pick.${kind}.${String(navigation()?.userId ?? directory()?.me?.userId ?? 'nobody')}`;
  function recentPicks(kind) {
    try { const v = JSON.parse(window.localStorage.getItem(pickKey(kind)) ?? '[]'); return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string') : []; } catch { return []; }
  }
  function rememberPick(kind, row) {
    try {
      const kept = [{ id: row.id, name: row.name, ...(row.code === undefined ? {} : { code: row.code }) }, ...recentPicks(kind).filter((r) => r.id !== row.id)].slice(0, 10);
      window.localStorage.setItem(pickKey(kind), JSON.stringify(kept));
    } catch { /* a convenience only */ }
  }
  const asRow = (id, name, code, item) => ({ id: String(id), name: String(name ?? id), ...(code === undefined || code === null || code === '' ? {} : { code: String(code) }), item });
  /** Head office, in the person's own session — the same relative `/v1` read every office page makes. */
  async function readHeadOffice(path) {
    const res = await fetch(path, { credentials: 'same-origin', headers: { accept: 'application/json' }, cache: 'no-store' });
    if (res.status === 401 || res.status === 403) return { state: 'denied' };
    if (!res.ok) return { state: 'error' };
    try { return { state: 'ok', body: await res.json() }; } catch { return { state: 'error' }; }
  }
  /**
   * The rows of one kind: `{ state: 'ok', rows }` or `{ state: 'denied' | 'offline' | 'error' | 'unknown' }`.
   * `unknown` is a register the pack never held (said, not guessed).
   */
  async function listOf(kind, scope = {}) {
    const d = directory();
    if (kind === 'person') {
      if (d && d.known && d.known.people) return { state: 'ok', rows: d.people.map((p) => asRow(p.id, p.name, p.roleId ?? undefined, p)) };
      const got = await readHeadOffice('/v1/identity/people').catch(() => ({ state: 'offline' }));
      return got.state === 'ok' ? { state: 'ok', rows: (got.body.people ?? []).map((p) => asRow(p.userId, p.displayName, p.username, p)) } : got;
    }
    if (kind === 'place') {
      if (d && d.known && d.known.places) {
        const storeId = scope.storeId ?? d.store?.id;
        return { state: 'ok', rows: d.places.filter((p) => storeId === undefined || p.kind !== 'bin' || true).map((p) => asRow(p.id, p.name, p.kind, p)) };
      }
      return { state: 'unknown' };
    }
    if (kind === 'store') {
      const rows = d && d.store ? [asRow(d.store.id, d.store.name, 'store', d.store)] : [];
      const got = await readHeadOffice('/v1/org/nodes').catch(() => ({ state: 'offline' }));
      if (got.state === 'ok') {
        for (const n of got.body.nodes ?? []) if (n.kind === 'branch' && !rows.some((r) => r.id === n.nodeId)) rows.push(asRow(n.nodeId, n.name, n.gstin ?? undefined, n));
        return { state: 'ok', rows };
      }
      return rows.length > 0 ? { state: 'ok', rows } : got;
    }
    // U7: the roles the shop gives (the store's signed directory first, then the menu's own role list) — several may be
    // ticked at once (`multi`), e.g. who a procedure is for. Never a role the box does not know.
    if (kind === 'role') {
      const fromDir = d?.known?.roles === true && Array.isArray(d.roles) ? d.roles : null;
      const fromNav = Array.isArray(navigation()?.roles) ? navigation().roles : null;
      const list = fromDir ?? fromNav;
      if (!list) return { state: 'unknown' };
      return { state: 'ok', rows: list.filter((r) => r && typeof r.id === 'string').map((r) => asRow(r.id, lang() === 'ta' && typeof r.nameTa === 'string' && r.nameTa !== '' ? r.nameTa : (r.name ?? r.id), r.id, r)) };
    }
    // U7: the batches of one product at one place, with their use-by day — head office's batch directory. With no product
    // chosen yet the sheet says to choose it first (the typed batch code stays offered).
    if (kind === 'batch') {
      if (typeof scope.productId !== 'string' || scope.productId === '') return { state: 'ok', rows: [], emptyKey: 'pickBatchFirst' };
      const q = `productId=${encodeURIComponent(scope.productId)}${typeof scope.locationId === 'string' && scope.locationId !== '' ? `&locationId=${encodeURIComponent(scope.locationId)}` : ''}`;
      const got = await readHeadOffice(`/v1/inventory/batches?${q}`).catch(() => ({ state: 'offline' }));
      if (got.state !== 'ok') return got;
      return { state: 'ok', rows: (got.body.batches ?? []).map((b) => asRow(b.batchId, typeof b.expiry === 'string' && b.expiry !== '' ? fill(ow('batchRow'), { id: b.batchId, day: dateWords(b.expiry) }) : String(b.batchId), b.batchId, b)) };
    }
    // D-207 (owner, 14 Dec 2026: "build the list of tills by name"): the tills head office keeps in its device register
    // (Tills & devices), each by the name it was registered with — at the store the page names, else every store.
    if (kind === 'till') {
      const got = await readHeadOffice('/v1/platform/devices').catch(() => ({ state: 'offline' }));
      if (got.state !== 'ok') return got;
      const storeId = typeof scope.storeId === 'string' && scope.storeId !== '' ? scope.storeId : null;
      const tills = (got.body.devices ?? []).filter((t) => t && t.kind === 'pos_lane' && t.status !== 'retired' && (storeId === null || t.branchId === storeId));
      const rows = tills.map((t) => asRow(t.deviceId, String(t.label ?? t.deviceId), t.deviceId, t));
      listCache.set('till', { at: Date.now(), rows });
      return { state: 'ok', rows };
    }
    const cached = listCache.get(kind);
    if (cached && Date.now() - cached.at < LIST_TTL_MS) return { state: 'ok', rows: cached.rows };
    const paths = { product: '/v1/catalogue/products', supplier: '/v1/purchase/suppliers', customer: '/v1/customer/overview', approval: '/v1/approvals/requests', 'tax-class': '/v1/catalogue/products', case: '/v1/service/cases' };
    const got = await readHeadOffice(paths[kind]).catch(() => ({ state: 'offline' }));
    // U5 (P-01): a product can still be picked with head office down — from this store computer's own signed catalogue,
    // and the sheet SAYS so (a product published since is not in that copy). Any other list stays honest: unreadable.
    if (got.state !== 'ok' && kind === 'product') { const box = await productsFromBox(); if (box !== null) return box; }
    if (got.state !== 'ok') return got;
    let rows = [];
    if (kind === 'product') rows = (got.body.products ?? []).map((p) => asRow(p.productId, p.name, p.sku, p));
    else if (kind === 'tax-class') {
      // every HSN head office's products carry, with how many products stand under it — the same count the Tax rates page shows
      const counts = new Map();
      for (const p of got.body.products ?? []) { const c = typeof p.taxClass === 'string' ? p.taxClass.trim() : ''; if (c === '') continue; counts.set(c, (counts.get(c) ?? 0) + 1); }
      rows = [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([c, n]) => asRow(c, n === 1 ? fill(ow('taxClassRowOne'), { code: c }) : fill(ow('taxClassRowMany'), { code: c, n }), c, { hsnCode: c, products: n }));
      return { state: 'ok', rows }; // not cached: the words are in the reader's language
    }
    else if (kind === 'supplier') rows = (got.body.suppliers ?? []).map((s) => asRow(s.supplierId, s.name ?? s.supplierId, s.status, s));
    else if (kind === 'customer') rows = (got.body.customers ?? []).map((c) => asRow(c.customerRef, typeof c.name === 'string' && c.name.trim() !== '' ? c.name : c.customerRef, c.customerRef, c));
    // U7: a customer case by its number, what it is and whose — the service desk's own list (`service.case.read`)
    else if (kind === 'case') rows = (got.body.cases ?? []).map((c) => asRow(c.caseId, fill(ow('caseRow'), { id: c.caseId, kind: String(c.kind ?? '').replace(/_/g, ' '), who: nameOf('customer', c.customerRef) }), c.state, c));
    else if (kind === 'approval') rows = [...(got.body.waitingForMe ?? []), ...(got.body.mine ?? [])].map((a) => asRow(a.requestId, a.summary ?? a.label ?? a.requestId, a.status, a));
    listCache.set(kind, { at: Date.now(), rows });
    return { state: 'ok', rows };
  }
  /** The store computer's own signed catalogue (`/directory/products`, served from the pack on this box) — null when the box has none. */
  async function productsFromBox() {
    try {
      const res = await fetch(`${'/directory/products'}?limit=5000`, { credentials: 'same-origin', headers: { accept: 'application/json' }, cache: 'no-store' });
      if (!res.ok) return null;
      const body = await res.json();
      if (!body || body.known !== true || !Array.isArray(body.products)) return null;
      const rows = body.products.map((p) => asRow(p.id, p.name, p.code, p));
      return { state: 'ok', rows, source: 'box', version: body.version ?? null };
    } catch { return null; }
  }
  /** A product by its barcode — head office's own lookup, when the person typed digits that look like one. */
  async function productByBarcode(code) {
    const got = await readHeadOffice(`/v1/catalogue/barcodes/${encodeURIComponent(code)}`).catch(() => ({ state: 'offline' }));
    if (got.state !== 'ok' || !got.body.barcode) return null;
    const b = got.body.barcode;
    const productId = b.productId ?? b.product?.productId;
    if (typeof productId !== 'string') return null;
    const known = (listCache.get('product')?.rows ?? []).find((r) => r.id === productId);
    return known ?? asRow(productId, b.product?.name ?? b.name ?? productId, code, b);
  }
  const normalise = (s) => String(s ?? '').toLowerCase().normalize('NFC');
  /** Every word typed must be found in the name or the code — the same rule as the rail's search. */
  function matches(row, query) {
    const hay = `${normalise(row.name)} ${normalise(row.code)} ${normalise(row.id)}`;
    return normalise(query).split(/\s+/).filter((w) => w !== '').every((w) => hay.includes(w));
  }

  let pickOpen = null;
  function officePick(spec) {
    if (pickOpen) pickOpen.finish({ ok: false });
    const kind = PICK_KINDS.includes(spec.kind) ? spec.kind : 'product';
    const multi = spec.multi === true; // U7: several may be ticked; "Use these" finishes
    const ticked = new Map();
    return new Promise((resolve) => {
      const opener = document.activeElement;
      const sheet = document.createElement('div');
      sheet.className = 'sre-sheet sre-picker';
      sheet.id = 'sre-picker';
      sheet.dataset.kind = kind;
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-modal', 'true');
      sheet.setAttribute('aria-labelledby', 'sre-picker-title');
      const inner = document.createElement('form');
      inner.className = 'sre-sheet-inner';
      inner.noValidate = true;
      inner.addEventListener('submit', (e) => { e.preventDefault(); });
      const h = document.createElement('h2');
      h.id = 'sre-picker-title';
      const searchWrap = document.createElement('div');
      searchWrap.className = 'sre-field sre-picker-search';
      const searchLabel = document.createElement('label');
      searchLabel.htmlFor = 'sre-picker-q';
      searchLabel.className = 'sre-field-label';
      const search = document.createElement('input');
      search.type = 'search';
      search.id = 'sre-picker-q';
      search.className = 'sre-input';
      search.autocomplete = 'off';
      search.setAttribute('aria-describedby', 'sre-picker-count');
      const count = document.createElement('p');
      count.id = 'sre-picker-count';
      count.className = 'sre-picker-count';
      count.setAttribute('role', 'status');
      // U5: where the list came from when it is not head office — said once, in words, above the rows
      const source = document.createElement('p');
      source.id = 'sre-picker-source';
      source.className = 'sre-picker-source';
      source.setAttribute('role', 'status');
      source.hidden = true;
      searchWrap.append(searchLabel, search, count, source);
      const list = document.createElement('ul');
      list.className = 'sre-picker-list';
      list.id = 'sre-picker-list';
      list.setAttribute('aria-label', '');
      const stateHost = document.createElement('div');
      stateHost.className = 'sre-picker-state';
      const codeWrap = document.createElement('div');
      codeWrap.className = 'sre-picker-code';
      codeWrap.hidden = true;
      const codeField = officeField({ id: 'sre-picker-typed', label: { en: 'Type the code instead', ta: 'அதற்குப் பதிலாகக் குறியீட்டைத் தட்டச்சு செய்க' } });
      const useCode = document.createElement('button');
      useCode.type = 'button';
      useCode.className = 'sre-btn';
      useCode.id = 'sre-picker-use-code';
      codeWrap.append(codeField, useCode);
      const actions = document.createElement('div');
      actions.className = 'sre-confirm-actions';
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'sre-btn';
      back.id = 'sre-picker-back';
      actions.append(back);
      const useThese = document.createElement('button');
      useThese.type = 'button';
      useThese.className = 'sre-btn sre-btn-primary';
      useThese.id = 'sre-picker-use-these';
      useThese.hidden = !multi;
      if (multi) actions.append(useThese);
      inner.append(h, searchWrap, stateHost, list, codeWrap, actions);
      sheet.append(inner);

      let rows = null; // null until read
      let listState = 'loading';
      let listSource = null; // 'box' when the rows are this store computer's copy
      let emptyKey = null; // U7: a kind may say why its list is empty (the batch kind: "choose the product first")

      let shownRows = [];
      const MAX = 50;
      const paintWords = () => {
        h.textContent = said(spec.title ?? ow(`pick_${kind}`));
        source.hidden = listSource !== 'box';
        source.textContent = listSource === 'box' ? fill(ow('pickFromBox'), { v: sourceVersion ?? '?' }) : '';
        searchLabel.textContent = ow('pickSearch');
        search.placeholder = ow(`pickHint_${kind}`) ?? ow('pickHint');
        back.textContent = ow('goBack');
        useCode.textContent = ow('useThisCode');
        useThese.textContent = fill(ow('useThese'), { n: ticked.size });
        useThese.disabled = ticked.size === 0;
        const lab = codeField.querySelector('.sre-field-label');
        if (lab) lab.replaceChildren(document.createTextNode(ow('typeCodeInstead')));
        list.setAttribute('aria-label', said(spec.title ?? ow(`pick_${kind}`)));
        paintList();
      };
      const choose = (row) => { rememberPick(kind, row); finish({ ok: true, id: row.id, name: row.name, ...(row.code === undefined ? {} : { code: row.code }), item: row.item ?? null }); };
      const rowButton = (row, recent) => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sre-picker-row';
        b.dataset.id = row.id;
        const name = document.createElement('span');
        name.className = 'sre-picker-name';
        name.textContent = row.name;
        b.append(name);
        if (row.code !== undefined || recent) {
          const small = document.createElement('small');
          small.className = 'sre-picker-code-word';
          small.textContent = [row.code, recent ? ow('recentPick') : ''].filter((x) => x).join(' · ');
          b.append(small);
        }
        if (multi) {
          b.setAttribute('aria-pressed', ticked.has(row.id) ? 'true' : 'false');
          b.addEventListener('click', () => {
            if (ticked.has(row.id)) ticked.delete(row.id); else ticked.set(row.id, row);
            b.setAttribute('aria-pressed', ticked.has(row.id) ? 'true' : 'false');
            useThese.textContent = fill(ow('useThese'), { n: ticked.size });
            useThese.disabled = ticked.size === 0;
          });
        } else b.addEventListener('click', () => choose(row));
        li.append(b);
        return li;
      };
      const paintList = () => {
        stateHost.replaceChildren();
        list.replaceChildren();
        codeWrap.hidden = true;
        const q = search.value.trim();
        if (listState !== 'ok') {
          if (listState === 'loading') { stateHost.append(officeState(document.createElement('div'), 'loading')); count.textContent = ''; return; }
          const kindWord = listState === 'denied' ? 'denied' : listState === 'offline' ? 'offline' : listState === 'unknown' ? 'unknown' : 'error';
          const detail = listState === 'unknown' ? ow('pickUnknownDetail') : spec.allowCode ? ow('pickCodeDetail') : undefined;
          stateHost.append(officeState(document.createElement('div'), kindWord, { title: listState === 'unknown' ? ow('notKnown') : undefined, ...(detail === undefined ? {} : { detail }) }));
          count.textContent = '';
          codeWrap.hidden = !spec.allowCode;
          return;
        }
        const pool = (spec.filter ? rows.filter((r) => { try { return spec.filter(r.item ?? r); } catch { return true; } }) : rows);
        let hits;
        let recent = false;
        if (q === '') {
          const remembered = recentPicks(kind).map((r) => pool.find((p) => p.id === r.id) ?? { ...r, item: null }).filter((r) => pool.some((p) => p.id === r.id) || pool.length === 0);
          if (remembered.length > 0) { hits = remembered; recent = true; } else hits = pool.slice(0, MAX);
        } else hits = pool.filter((r) => matches(r, q));
        shownRows = hits.slice(0, MAX);
        if (pool.length === 0) { stateHost.append(officeState(document.createElement('div'), 'empty', { detail: ow(emptyKey ?? 'pickEmptyDetail') })); count.textContent = ''; codeWrap.hidden = !spec.allowCode; return; }
        if (hits.length === 0) {
          stateHost.append(officeState(document.createElement('div'), 'noMatch', { detail: fill(ow('pickNoMatchDetail'), { n: pool.length }) }));
          count.textContent = '';
          codeWrap.hidden = !spec.allowCode;
          return;
        }
        for (const r of shownRows) list.append(rowButton(r, recent));
        count.textContent = recent ? ow('pickRecent') : hits.length > MAX ? fill(ow('pickMore'), { n: hits.length - MAX }) : fill(ow('pickCount'), { n: hits.length });
        // the box's copy may be short of a product published since: the typed code stays offered beside it (never a dead end)
        codeWrap.hidden = !(spec.allowCode && listSource === 'box');
      };
      const observer = new MutationObserver(paintWords);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
      const finish = (answer) => {
        if (pickOpen !== me) return;
        pickOpen = null;
        observer.disconnect();
        window.removeEventListener('pagehide', onLeave);
        sheet.remove();
        if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
        resolve(answer);
      };
      const onLeave = () => finish({ ok: false });
      let sourceVersion = null;
      const me = { finish };
      pickOpen = me;
      window.addEventListener('pagehide', onLeave);
      back.addEventListener('click', () => finish({ ok: false }));
      useThese.addEventListener('click', () => {
        if (ticked.size === 0) return;
        const picked = [...ticked.values()];
        for (const r of picked) rememberPick(kind, r);
        finish({ ok: true, ids: picked.map((r) => r.id), names: picked.map((r) => r.name), id: picked.map((r) => r.id).join(','), name: picked.map((r) => r.name).join(', '), item: null });
      });
      useCode.addEventListener('click', () => {
        const typed = String(codeField.querySelector('input').value ?? '').trim();
        const msg = codeField.querySelector('.sre-field-msg');
        if (typed === '') { msg.hidden = false; msg.textContent = fill(ow('fillIn'), { f: ow('typeCodeInstead') }); codeField.querySelector('input').focus(); return; }
        finish({ ok: true, id: typed, name: typed, code: typed, item: null, typed: true });
      });
      sheet.addEventListener('click', (e) => { if (e.target === sheet) finish({ ok: false }); });
      sheet.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); finish({ ok: false }); return; }
        if (e.key === 'Enter' && e.target === search) {
          e.preventDefault();
          // Enter in the search box: a barcode or a code typed in full picks it; one hit picks it; otherwise nothing.
          const q = search.value.trim();
          if (shownRows.length === 1 && q !== '') { choose(shownRows[0]); return; }
          const exact = (rows ?? []).find((r) => r.id === q || r.code === q);
          if (exact) { choose(exact); return; }
          if (kind === 'product' && /^\d{8,14}$/.test(q)) { void productByBarcode(q).then((row) => { if (row && pickOpen === me) choose(row); else if (pickOpen === me) { count.textContent = ow('pickNoBarcode'); } }); }
          return;
        }
        if (e.key === 'Enter' && e.target !== back && e.target !== useCode && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); return; }
        if (e.key === 'Tab') {
          const items = [...inner.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.disabled && el.closest('[hidden]') === null);
          if (items.length === 0) return;
          const first = items[0]; const last = items[items.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      });
      search.addEventListener('input', () => {
        paintList();
        const q = search.value.trim();
        if (kind === 'product' && listState === 'ok' && /^\d{8,14}$/.test(q) && shownRows.length === 0) {
          void productByBarcode(q).then((row) => { if (row && pickOpen === me && search.value.trim() === q) { shownRows = [row]; list.replaceChildren(rowButton(row, false)); stateHost.replaceChildren(); count.textContent = fill(ow('pickCount'), { n: 1 }); } });
        }
      });
      paintWords();
      document.body.append(sheet);
      search.focus();
      void listOf(kind, spec.scope ?? {}).then((got) => {
        if (pickOpen !== me) return;
        listState = got.state;
        rows = got.state === 'ok' ? got.rows : [];
        listSource = got.source ?? null;
        sourceVersion = got.version ?? null;
        emptyKey = got.emptyKey ?? null;
        paintWords();
      }).catch(() => { if (pickOpen !== me) return; listState = 'error'; rows = []; paintList(); });
    });
  }

  /** A form field that holds a picked thing: "name (code)" shown, the id kept, "Choose…" ≥ 44px, "(required)" in words. */
  function officePickField({ id, label, kind, required = false, scope, filter, allowCode, hint, value }) {
    const wrap = document.createElement('div');
    wrap.className = 'sre-field sre-pick';
    wrap.dataset.kind = kind;
    const lab = document.createElement('label');
    lab.htmlFor = `${id}-shown`;
    lab.className = 'sre-field-label';
    lab.append(document.createTextNode(said(label)));
    if (required) { const mark = document.createElement('span'); mark.className = 'sre-req'; mark.textContent = ` (${ow('required')})`; lab.append(mark); }
    const row = document.createElement('div');
    row.className = 'sre-pick-row';
    const shown = document.createElement('input');
    shown.type = 'text';
    shown.id = `${id}-shown`;
    shown.className = 'sre-input sre-pick-shown';
    shown.readOnly = true;
    shown.placeholder = ow('nothingChosen');
    const hidden = document.createElement('input');
    hidden.type = 'hidden';
    hidden.id = id;
    hidden.name = id;
    if (required) { hidden.required = true; hidden.setAttribute('aria-required', 'true'); }
    const choose = document.createElement('button');
    choose.type = 'button';
    choose.className = 'sre-btn sre-pick-choose';
    choose.id = `${id}-choose`;
    choose.textContent = ow('choose');
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'sre-btn sre-btn-quiet sre-pick-clear';
    clear.id = `${id}-clear`;
    clear.textContent = ow('clearPick');
    clear.hidden = true;
    row.append(shown, choose, clear);
    const describedBy = [];
    if (hint !== undefined) { const hnt = document.createElement('span'); hnt.className = 'sre-field-hint'; hnt.id = `${id}-hint`; hnt.textContent = said(hint); describedBy.push(hnt.id); wrap.append(lab, hnt); } else wrap.append(lab);
    const msg = document.createElement('span');
    msg.className = 'sre-field-msg';
    msg.id = `${id}-msg`;
    msg.hidden = true;
    describedBy.push(msg.id);
    shown.setAttribute('aria-describedby', describedBy.join(' '));
    wrap.append(row, hidden, msg);
    const set = (picked) => {
      if (picked === null) { hidden.value = ''; shown.value = ''; delete wrap.dataset.name; delete wrap.dataset.code; clear.hidden = true; return; }
      hidden.value = picked.id;
      wrap.dataset.name = picked.name;
      if (picked.code !== undefined) wrap.dataset.code = picked.code; else delete wrap.dataset.code;
      shown.value = picked.code !== undefined && picked.code !== picked.name ? `${picked.name} (${picked.code})` : picked.name;
      clear.hidden = false;
      msg.hidden = true;
      shown.removeAttribute('aria-invalid');
      hidden.dispatchEvent(new Event('change', { bubbles: true }));
    };
    wrap.sreSet = set;
    wrap.sreWords = { label, required, hint };
    wrap.sreRepaint = () => { shown.placeholder = ow('nothingChosen'); choose.textContent = ow('choose'); clear.textContent = ow('clearPick'); };
    adapterRepaints.add(() => { if (!wrap.isConnected) throw new Error('gone'); repaintFieldWords(wrap); });
    const open = async () => {
      const picked = await officePick({ kind, title: { en: `${said(label)}?`, ta: `${said(label)}?` }, ...(scope === undefined ? {} : { scope }), ...(filter === undefined ? {} : { filter }), ...(allowCode === undefined ? {} : { allowCode }) });
      if (picked.ok) set(picked);
      choose.focus();
    };
    choose.addEventListener('click', () => { void open(); });
    shown.addEventListener('click', () => { void open(); });
    shown.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void open(); } });
    clear.addEventListener('click', () => { set(null); choose.focus(); });
    if (value) set(value);
    return wrap;
  }
  const pickedValue = (id) => { const el = byId(id); const v = el ? String(el.value ?? '').trim() : ''; return v === '' ? null : v; };
  const setPicked = (id, picked) => { const el = byId(id); const wrap = el ? el.closest('.sre-pick') : null; if (wrap && typeof wrap.sreSet === 'function') wrap.sreSet(picked); };

  // ── A date a shop person reads: dd/mm/yyyy (NFR-08), the shop's calendar; the page gets ISO ──────────────────────
  const TA_MONTHS = ['ஜன', 'பிப்', 'மார்', 'ஏப்', 'மே', 'ஜூன்', 'ஜூலை', 'ஆக', 'செப்', 'அக்', 'நவ', 'டிச'];
  const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // the calendar's own arithmetic — no Date, no clock, no zone: a date typed by a person is a date, not an instant
  const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const daysIn = (y, m) => [31, leap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  /** "31/10/2026" (also "31-10-2026", "31.10.2026", "31/10/26") → "2026-10-31", or null when it is not a real day. */
  function parseShopDate(text) {
    const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\s*$/.exec(String(text ?? ''));
    if (!m) return null;
    const d = Number(m[1]); const mo = Number(m[2]); const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo) || y < 1900 || y > 2200) return null;
    return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  function dateWords(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
    if (!m) return ow('notKnown');
    const months = lang() === 'ta' ? TA_MONTHS : EN_MONTHS;
    return `${Number(m[3])} ${months[Number(m[2]) - 1]} ${m[1]}`;
  }
  const shownDate = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
  function officeDateField({ id, label, required = false, min, max, hint, value }) {
    const wrap = officeField({ id, label, type: 'text', required, hint: hint ?? ow('dateHint'), inputmode: 'numeric', autocomplete: 'off' });
    wrap.classList.add('sre-date');
    wrap.sreWords = { label, required, hint }; // the chrome's own hint is re-said in the reader's language; a page's hint is `{ en, ta }`
    const control = wrap.querySelector('input');
    control.placeholder = ow('datePlaceholder');
    control.setAttribute('pattern', '\\s*\\d{1,2}[/.\\-]\\d{1,2}[/.\\-](\\d{2}|\\d{4})\\s*');
    control.dataset.min = min ?? '';
    control.dataset.max = max ?? '';
    const check = () => {
      const msg = wrap.querySelector('.sre-field-msg');
      const text = control.value.trim();
      if (text === '') { delete control.dataset.iso; control.setCustomValidity(''); msg.hidden = true; return; }
      const iso = parseShopDate(text);
      let problem = '';
      if (iso === null) problem = ow('dateBad');
      else if (control.dataset.min && iso < control.dataset.min) problem = fill(ow('dateTooEarly'), { d: dateWords(control.dataset.min) });
      else if (control.dataset.max && iso > control.dataset.max) problem = fill(ow('dateTooLate'), { d: dateWords(control.dataset.max) });
      if (problem === '') { control.dataset.iso = iso; control.setCustomValidity(''); msg.hidden = true; control.removeAttribute('aria-invalid'); }
      else { delete control.dataset.iso; control.setCustomValidity(problem); msg.hidden = false; msg.textContent = problem; control.setAttribute('aria-invalid', 'true'); }
    };
    control.addEventListener('input', check);
    control.addEventListener('blur', check);
    if (value) { control.value = shownDate(value); check(); }
    wrap.sreSetDate = (iso) => { control.value = shownDate(iso); check(); };
    // D-024: a calendar beside the box — the browser's own date picker, so nobody has to type the date. What is picked
    // is written into the dd/mm/yyyy box as if typed (the page reads it the same way); typing still works.
    const row = document.createElement('span');
    row.className = 'sre-date-row';
    control.replaceWith(row);
    const cal = document.createElement('button');
    cal.type = 'button';
    cal.id = `${id}-calendar-open`;
    cal.className = 'sre-date-calendar sre-btn';
    const calWords = () => { cal.textContent = `📅 ${ow('dateCalendar')}`; cal.setAttribute('aria-label', fill(ow('dateCalendarFor'), { label: said(label) })); };
    calWords();
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;position:relative;max-width:100%;min-width:0;';
    control.style.minWidth = '0';
    control.style.flex = '1 1 8rem';
    row.append(control, cal);
    // The browser's own picker lives only while it is open: made on the click, gone once a day is chosen or it closes —
    // so the page never carries a hidden, unlabelled box (a screen reader and a keyboard meet only the two above).
    const closePicker = () => { const n = byId(`${id}-calendar`); if (n) n.parentNode.removeChild(n); };
    cal.addEventListener('click', () => {
      closePicker();
      const native = document.createElement('input');
      native.type = 'date';
      native.id = `${id}-calendar`;
      native.className = 'sre-date-native';
      native.tabIndex = -1;
      native.setAttribute('aria-hidden', 'true');
      native.style.cssText = 'position:absolute;left:0;bottom:0;width:1px;height:1px;opacity:0;border:0;padding:0;margin:0;';
      native.value = control.dataset.iso ?? '';
      native.min = control.dataset.min ?? '';
      native.max = control.dataset.max ?? '';
      native.addEventListener('change', () => {
        if (native.value === '') return;
        control.value = shownDate(native.value);
        control.dispatchEvent(new Event('input', { bubbles: true }));
        control.dispatchEvent(new Event('change', { bubbles: true }));
        closePicker();
        control.focus();
      });
      native.addEventListener('blur', () => { setTimeout(closePicker, 0); });
      row.append(native);
      try { native.showPicker(); } catch { native.focus(); }
    });
    // on the toggle: the placeholder, and a problem already shown is said again in the new language
    wrap.sreWords = { label, required, hint };
    wrap.sreRepaint = () => { control.placeholder = ow('datePlaceholder'); calWords(); if (control.value.trim() !== '') check(); };
    return wrap;
  }
  const dateValue = (id) => { const el = byId(id); if (!el) return null; const iso = el.dataset.iso; return iso ? iso : (el.value.trim() === '' ? null : parseShopDate(el.value)); };
  const setShopDate = (id, iso) => { const el = byId(id); const wrap = el ? el.closest('.sre-date') : null; if (wrap && typeof wrap.sreSetDate === 'function') wrap.sreSetDate(iso); else if (el) { el.value = iso ? shownDate(iso) : ''; el.dispatchEvent(new Event('input', { bubbles: true })); } };

  // ── U5: the page-side adapters of U2/U2b, in the chrome ───────────────────────────────────────────────────────────
  // Thirteen page scripts carried the same six lines to put the picker on an input the page built itself, and the same
  // lines again to swap a typed date box for the shared field. Here once, for every page, repainted on the toggle.
  const adapterRepaints = new Set();
  function repaintAdapters() { for (const f of [...adapterRepaints]) { try { f(); } catch { adapterRepaints.delete(f); } } }
  /**
   * Put the picker on a page's own input (an element or its id): "Choose…" beside it (≥ 44px), the picked id lands in the
   * input and the NAME is shown beside it (`#<id>-name`); what a person typed stays the fallback. `extra`: `scope()`,
   * `filter(item)`, `kindOf()`, `titleOf()`, `idOf(picked)`, `append(input, id)`, `onPick(picked)`, `allowCode` (true).
   */
  function officePickable(target, kind, title, extra = {}) {
    const input = typeof target === 'string' ? byId(target) : target;
    // D-205: the chrome's own "Choose…" (put on a typed-id box by itself) gives way to the page's own, with its rules
    if (input && input.dataset.sreAutoPick === '1' && extra.auto !== true) {
      const was = input.closest('.sre-pick-row');
      if (was) { adapterRepaints.delete(was.sreRepaint); was.replaceWith(input); }
      delete input.dataset.sreAutoPick; delete input.dataset.pickable;
    }
    if (!input || input.dataset.pickable === 'on') return null;
    // the chrome's own (auto) picker leaves "pickable" unset and takes no ids, so a page's own picker can still arrive
    const auto = extra.auto === true;
    if (!auto) input.dataset.pickable = 'on';
    const row = document.createElement('div');
    row.className = 'sre-pick-row';
    if (auto) row.dataset.sreAuto = '';
    // moving a box someone is typing in must not lose their typing: its focus and caret come back with it
    const typing = document.activeElement === input;
    const caret = typing ? [input.selectionStart, input.selectionEnd] : null;
    input.replaceWith(row);
    row.append(input);
    if (typing) { input.focus({ preventScroll: true }); try { if (caret[0] !== null) input.setSelectionRange(caret[0], caret[1]); } catch { /* a box without a caret */ } }
    const btn = document.createElement('button');
    btn.type = 'button';
    if (input.id && !auto) btn.id = `${input.id}-pick`;
    if (auto) btn.dataset.sreAuto = '';
    btn.className = 'sre-btn sre-btn-quiet sre-pick-button';
    const name = document.createElement('span');
    if (input.id && !auto) name.id = `${input.id}-name`;
    if (auto) name.dataset.sreAuto = '';
    name.className = 'sre-pick-name';
    row.append(btn, name);
    const titleOf = () => { const t = typeof extra.titleOf === 'function' ? extra.titleOf() : title; return t && typeof t === 'object' ? t : { en: ow(`pick_${kind}`), ta: ow(`pick_${kind}`) }; };
    // U7: a kind may follow the form (a store price picks a store, a customer price a customer); `kindOf()` → null means no
    // list exists for what the form says now, so there is no "Choose…" button — the typed code is the way in.
    const kindNow = () => (typeof extra.kindOf === 'function' ? extra.kindOf() : kind);
    const paint = () => { btn.hidden = kindNow() === null; btn.textContent = ow('choose'); btn.setAttribute('aria-label', `${ow('choose')} — ${said(titleOf())}`); };
    paint();
    adapterRepaints.add(paint);
    row.sreRepaint = paint;
    btn.addEventListener('click', async () => {
      const k = kindNow();
      if (k === null) return;
      const picked = await officePick({ kind: k, title: titleOf(), allowCode: extra.allowCode !== false, ...(extra.multi === true ? { multi: true } : {}), ...(typeof extra.scope === 'function' ? { scope: extra.scope() } : {}), ...(typeof extra.filter === 'function' ? { filter: extra.filter } : {}) });
      if (!picked || picked.ok !== true) return;
      const id = typeof extra.idOf === 'function' ? extra.idOf(picked) : String(picked.id ?? '');
      if (typeof extra.append === 'function') extra.append(input, id); else input.value = id;
      // a page that recomputes as a person types hears the pick too (before the name is shown — `input` clears a stale one)
      input.dispatchEvent(new Event('input', { bubbles: true }));
      name.textContent = typeof picked.name === 'string' && picked.name !== id ? picked.name : '';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      if (typeof extra.onPick === 'function') extra.onPick(picked);
    });
    input.addEventListener('input', () => { name.textContent = ''; });
    return row;
  }
  /**
   * Swap a page's own date box for the shared dd/mm/yyyy field, keeping its id: a value already on it is carried over
   * (ISO as the page set it, or dd/mm/yyyy as a person typed it); the page reads ISO back with `dateOf(id)` and sets one
   * with `setShopDate(id, iso)`. `label` is `{ en, ta }` and follows the toggle. The page's own `<label for>` is hidden.
   */
  function officeShopDate(id, label, opts = {}) {
    const input = byId(id);
    if (!input || input.dataset.shopDate === 'on') return null;
    const typed = String(input.value ?? '').trim();
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(typed) ? typed : parseShopDate(typed);
    const field = officeDateField({ id, label, required: opts.required === true, ...(iso ? { value: iso } : {}), ...(opts.hint ? { hint: opts.hint } : {}), ...(opts.min ? { min: opts.min } : {}), ...(opts.max ? { max: opts.max } : {}) });
    const ownLabel = document.querySelector(`label[for="${CSS.escape(id)}"]`);
    // the page's own label is hidden and lets go of the field, so the shared field's label is the one that names it
    if (ownLabel && !ownLabel.contains(input)) { ownLabel.hidden = true; ownLabel.removeAttribute('for'); }
    (input.closest('label') ?? input).replaceWith(field);
    field.querySelector('input').dataset.shopDate = 'on';
    const paint = () => { const lab = field.querySelector('.sre-field-label'); if (lab && lab.firstChild) lab.firstChild.textContent = said(label); };
    adapterRepaints.add(paint);
    return field;
  }

  // ── A name for an id, and who is looking ─────────────────────────────────────────────────────────────────────
  const ZONE_WORDS = { 'Asia/Kolkata': { en: 'India time (Kolkata)', ta: 'இந்திய நேரம் (கொல்கத்தா)' }, 'Asia/Dubai': { en: 'Gulf time (Dubai)', ta: 'வளைகுடா நேரம் (துபாய்)' }, UTC: { en: 'UTC', ta: 'UTC' } };
  function nameOf(kind, id) {
    const key = String(id ?? '');
    if (key === '') return '';
    const d = directory();
    if (kind === 'person') {
      const hit = d?.people?.find((p) => p.id === key);
      if (hit) return hit.name;
      const session = window.sreOfficeSession;
      if (session && session.userId === key && session.displayName) return session.displayName;
      return key;
    }
    if (kind === 'store') return d?.store && d.store.id === key ? d.store.name : key;
    // Batch 15: a supplier by name from the pack's supplier master, when the box sent it.
    if (kind === 'supplier') { const hit = Array.isArray(d?.suppliers) ? d.suppliers.find((s) => s.id === key) : undefined; if (hit) return hit.name; }
    if (kind === 'place') { const hit = d?.places?.find((p) => p.id === key); return hit ? hit.name : (d?.store && d.store.id === key ? d.store.name : key); }
    if (kind === 'zone') return ZONE_WORDS[key] ? said(ZONE_WORDS[key]) : key;
    if (kind === 'role') { const r = navigation()?.roles?.find?.((x) => x.id === key); return r ? r.name : key; }
    const cached = listCache.get(kind)?.rows?.find((r) => r.id === key) ?? recentPicks(kind).find((r) => r.id === key);
    return cached ? cached.name : key;
  }
  function me() {
    const d = directory();
    const session = window.sreOfficeSession;
    const nav = navigation();
    const userId = d?.me?.userId ?? session?.userId ?? nav?.userId ?? null;
    const storeId = d?.store?.id ?? nav?.branch?.branchId ?? nav?.branchId ?? null;
    return {
      userId,
      name: userId === null ? null : nameOf('person', userId),
      storeId,
      storeName: storeId === null ? null : nameOf('store', storeId),
      roleIds: d?.me?.roleIds ?? [],
      permissions: d?.me?.permissions ?? [],
    };
  }
  /** The three-part refusal words, from the ONE source (`refusal-words.ts`, exposed by the bundle every page loads). */
  function officeRefusalWords(out) {
    const words = window.sreRefusalWords;
    if (words && typeof words.refusalWords === 'function') return words.refusalWords(lang(), out ?? {});
    const said = (out && typeof out.whatHappened === 'string' && out.whatHappened.trim() !== '' && !/^status \d{3}$/i.test(out.whatHappened)) ? out.whatHappened.trim() : ow('refusedPlain');
    return `${ow('refused')} ${said}${/[.!?।]$/.test(said) ? '' : '.'} ${ow('nothingChangedWord')} ${ow('tryAgainTell')}`;
  }
  /** A record's facts as a definition list, for the drawer: `[[label, value], …]`; a missing value is "Not known". */
  function officeFacts(pairs) {
    const dl = document.createElement('dl');
    dl.className = 'sre-facts';
    for (const [label, value] of pairs) {
      const row = document.createElement('div');
      const dt = document.createElement('dt'); dt.textContent = said(label);
      const dd = document.createElement('dd');
      if (value instanceof Node) dd.append(value);
      else if (value === null || value === undefined || value === '') { dd.textContent = ow('notKnown'); dd.className = 'sre-unknown'; } else dd.textContent = String(value);
      row.append(dt, dd);
      dl.append(row);
    }
    return dl;
  }

  // ── The register (data table) ────────────────────────────────────────────────────────────────────────────────
  // opts: { id, label, columns: [{ key, label, value?(row), render?(row) → Node|string, sort?: 'text'|'number',
  //         filter?: true, hidden?: true, align?: 'end' }], rows: [] | null, pageSize = 10, rowKey?(row),
  //         bodyId?: the tbody's id, rowData?(row) → { name: value } written on each row's dataset,
  //         drawer?: { title(row), body(row) → Node }, empty?: { title, detail } }
  // `rows: null` is "not read yet" (loading); `[]` is "nothing yet". `setState('error' | 'offline' | 'denied', opts)`
  // replaces the rows with that state. The search matches every shown column's words; filters are drawn from the
  // values the rows actually have; the column choice is this browser's own memory for this register.
  const liveTables = new Set();
  function officeTable(host, opts) {
    const id = opts.id;
    const state = { rows: opts.rows === undefined ? null : opts.rows, query: '', filters: {}, sort: null, dir: 1, page: 0, kind: null, kindOpts: {}, total: 0, seq: 0 };
    const pageSize = opts.pageSize ?? 10;
    // U7 · server paging: a page whose list can grow past a few hundred rows hands the register a LOADER instead of the
    // rows — `loader({ page, size, search, sort, dir })` → `{ rows, total }` (or `{ state, stateOpts }` when head office
    // did not answer). Search, sort and paging then go to head office; the register shows exactly one page of rows and
    // the count head office gives ("Showing 21–40 of 3,412"). Column filters are drawn from rows, so a loader-fed register
    // offers none (a page that needs one asks head office with its own field).
    const loader = typeof opts.loader === 'function' ? opts.loader : null;
    let searchTimer = null;
    async function load() {
      if (!loader) { paintBody(); return; }
      const seq = ++state.seq;
      state.rows = null; state.kind = null;
      paintBody();
      let res;
      try { res = await loader({ page: state.page, size: pageSize, search: state.query.trim(), sort: state.sort, dir: state.dir === 1 ? 'asc' : 'desc' }); }
      catch { res = { state: 'error' }; }
      if (seq !== state.seq) return; // a newer read is on its way: this answer is for a question nobody is asking now
      if (res && Array.isArray(res.rows)) {
        state.rows = res.rows;
        state.total = Number.isFinite(res.total) ? res.total : res.rows.length;
        state.kind = null;
      } else {
        state.kind = (res && typeof res.state === 'string') ? res.state : 'error';
        state.kindOpts = (res && res.stateOpts) || {};
      }
      paintBody();
    }
    // U5: `sortable: true` makes every column sortable (a column may say `sort: false`); `search: false` hides the search box
    const sortableCol = (col) => (col.sort !== undefined && col.sort !== null && col.sort !== false) || (opts.sortable === true && col.sort !== false);
    const showSearch = opts.search !== false;
    const valueOf = (col, row) => (typeof col.value === 'function' ? col.value(row) : row[col.key]);
    const textOf = (col, row) => { const v = valueOf(col, row); return v === null || v === undefined ? '' : said(v); };
    const hiddenKey = `sre.table.${id}.hidden`;
    const hidden = new Set((() => { try { const v = JSON.parse(window.localStorage.getItem(hiddenKey) ?? 'null'); return Array.isArray(v) ? v : opts.columns.filter((c) => c.hidden).map((c) => c.key); } catch { return opts.columns.filter((c) => c.hidden).map((c) => c.key); } })());
    const shown = () => opts.columns.filter((c) => !hidden.has(c.key));

    const root = document.createElement('div');
    root.className = 'sre-datatable';
    root.id = `${id}-table`;
    host.replaceChildren(root);
    // On a phone the rows stack and each cell names its column, so the head row is kept for a screen reader only — with
    // the one visually-hidden class (`sr-only`), set from the same width the stacking uses and kept in step on a turn.
    const stackQ = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 519px)') : null;
    const stacked = () => stackQ !== null && stackQ.matches;
    if (stackQ !== null && typeof stackQ.addEventListener === 'function') {
      stackQ.addEventListener('change', () => { const th = root.querySelector('table.sre-register > thead'); if (th) th.classList.toggle('sr-only', stacked()); });
    }

    function visibleRows() {
      const rows = state.rows ?? [];
      const words = state.query.trim().toLowerCase().split(/\s+/).filter((w) => w !== '');
      let out = rows.filter((row) => {
        for (const [key, want] of Object.entries(state.filters)) {
          if (want === '') continue;
          const col = opts.columns.find((c) => c.key === key);
          if (col && textOf(col, row) !== want) return false;
        }
        if (words.length === 0) return true;
        const hay = shown().map((c) => textOf(c, row)).join(' ').toLowerCase();
        return words.every((w) => hay.includes(w));
      });
      if (state.sort !== null) {
        const col = opts.columns.find((c) => c.key === state.sort);
        if (col) {
          const num = col.sort === 'number';
          out = [...out].sort((a, b) => {
            const x = valueOf(col, a); const y = valueOf(col, b);
            if (x === null || x === undefined) return 1;
            if (y === null || y === undefined) return -1;
            return (num ? Number(x) - Number(y) : said(x).localeCompare(said(y), lang() === 'ta' ? 'ta' : 'en', { numeric: true })) * state.dir;
          });
        }
      }
      return out;
    }

    function toolbar() {
      const bar = document.createElement('div');
      bar.className = 'sre-datatable-tools';
      if (showSearch) {
        const searchLabel = document.createElement('label');
        searchLabel.className = 'sre-datatable-search';
        const searchWord = document.createElement('span');
        searchWord.className = 'sre-datatable-search-word';
        searchWord.textContent = ow('search');
        const searchBox = document.createElement('span');
        searchBox.className = 'sre-datatable-search-box';
        const lens = icon('search', 18);
        if (lens) searchBox.append(lens);
        const search = document.createElement('input');
        search.type = 'search';
        search.id = `${id}-search`;
        search.className = 'sre-input';
        search.value = state.query;
        search.placeholder = ow('search');
        search.setAttribute('aria-label', `${ow('search')} — ${said(opts.label)}`);
        search.addEventListener('input', () => {
          state.query = search.value; state.page = 0;
          if (!loader) { paintBody(); return; }
          if (searchTimer !== null) clearTimeout(searchTimer);
          searchTimer = setTimeout(() => { searchTimer = null; void load(); }, 300);
        });
        searchBox.append(search);
        searchLabel.append(searchWord, searchBox);
        bar.append(searchLabel);
      }
      for (const col of loader ? [] : opts.columns.filter((c) => c.filter)) {
        const values = [...new Set((state.rows ?? []).map((r) => textOf(col, r)).filter((v) => v !== ''))].sort((a, b) => a.localeCompare(b));
        const wrap = document.createElement('label');
        wrap.className = 'sre-datatable-filter';
        const span = document.createElement('span');
        span.textContent = said(col.label);
        const select = document.createElement('select');
        select.className = 'sre-select';
        select.id = `${id}-filter-${col.key}`;
        const all = document.createElement('option'); all.value = ''; all.textContent = ow('filterAll'); select.append(all);
        for (const v of values) { const o = document.createElement('option'); o.value = v; o.textContent = v; select.append(o); }
        select.value = values.includes(state.filters[col.key] ?? '') ? state.filters[col.key] : '';
        select.addEventListener('change', () => { state.filters[col.key] = select.value; state.page = 0; paintBody(); });
        wrap.append(span, select);
        bar.append(wrap);
      }
      // the column choice: a disclosure with one tick box per column (at least one stays shown)
      const choose = document.createElement('details');
      choose.className = 'sre-datatable-columns';
      const sum = document.createElement('summary');
      sum.className = 'sre-btn sre-with-icon';
      const cols = icon('layout-grid', 18);
      if (cols) sum.append(cols);
      sum.append(document.createTextNode(ow('columns')));
      const box = document.createElement('fieldset');
      const legend = document.createElement('legend'); legend.textContent = ow('columnsShown'); box.append(legend);
      for (const col of opts.columns) {
        const l = document.createElement('label');
        l.className = 'sre-check';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.id = `${id}-col-${col.key}`;
        cb.checked = !hidden.has(col.key);
        cb.addEventListener('change', () => {
          if (!cb.checked && shown().length <= 1) { cb.checked = true; return; }
          if (cb.checked) hidden.delete(col.key); else hidden.add(col.key);
          try { window.localStorage.setItem(hiddenKey, JSON.stringify([...hidden])); } catch { /* a convenience only */ }
          paintBody();
        });
        l.append(cb, document.createTextNode(` ${said(col.label)}`));
        box.append(l);
      }
      choose.append(sum, box);
      bar.append(choose);
      // Batch 18b · B1 (M30-FR-02 · P-06 · NFR-12): ONE download for every list — exactly the rows this person sees (their
      // search and filters, every page), the columns they chose, in screen order. Built in this browser by the tested code
      // the bundle carries (`list-download.ts`), so it works with the internet off. Without that code: no button (never a
      // file that skipped the personal-data rule).
      if (window.sreListDownload && opts.download !== false) {
        const down = document.createElement('button');
        down.type = 'button';
        down.className = 'sre-btn sre-with-icon sre-datatable-download';
        down.id = `${id}-download`;
        const sheet = icon('file-text', 18);
        if (sheet) down.append(sheet);
        down.append(document.createTextNode(ow('download')));
        down.title = ow('downloadHint');
        down.addEventListener('click', () => { void downloadList(down); });
        bar.append(down);
      }
      const told = document.createElement('p');
      told.className = 'sre-datatable-download-status';
      told.id = `${id}-download-status`;
      told.setAttribute('role', 'status');
      told.textContent = saidNow();
      told.hidden = downloadSaid.length === 0;
      bar.append(told);
      return bar;
    }

    // ── Batch 18b · B1: the download ──────────────────────────────────────────────────────────────────────────────
    // What the download said, as word keys — redrawn in the reader's language when the page switches (OB-855).
    let downloadSaid = [];
    const saidNow = () => downloadSaid.map(([key, values]) => fill(ow(key), Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === 'number' ? new Intl.NumberFormat(lang() === 'ta' ? 'ta-IN' : 'en-IN').format(v) : v])))).join(' ');
    /** A cell exactly as the screen shows it: the drawn words where the column draws them, else its value. A button or
     *  a box in a cell is the page's action, not data — it is left out (and a column of only actions is not written). */
    function cellText(col, row) {
      if (typeof col.render === 'function') {
        const v = col.render(row);
        if (v instanceof Node) {
          const ACTIONS = 'button, input, select, textarea, details, a.sre-btn';
          if (v instanceof Element && v.matches(ACTIONS)) return { action: true, text: '' };
          const copy = v.cloneNode(true);
          let hadAction = false;
          if (copy instanceof Element || copy instanceof DocumentFragment) for (const c of copy.querySelectorAll(ACTIONS)) { hadAction = true; c.remove(); }
          const text = (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
          if (text === '' && hadAction) return { action: true, text: '' };
          return { action: false, text: text === '' ? ow('notKnown') : text };
        }
        if (v === null || v === undefined || v === '') return { action: false, text: ow('notKnown') };
        return { action: false, text: said(v) };
      }
      const t = textOf(col, row);
      return { action: false, text: t === '' ? ow('notKnown') : t };
    }
    /** Every row the person sees: a loader-fed list is read page by page from head office with the same search and sort. */
    async function rowsToWrite() {
      if (!loader) return visibleRows();
      const out = [];
      const size = 500;
      for (let page = 0; page < 200; page += 1) {
        let res;
        try { res = await loader({ page, size, search: state.query.trim(), sort: state.sort, dir: state.dir === 1 ? 'asc' : 'desc' }); } catch { res = null; }
        if (!res || !Array.isArray(res.rows)) return null;
        out.push(...res.rows);
        const total = Number.isFinite(res.total) ? res.total : out.length;
        if (out.length >= total || res.rows.length === 0) break;
      }
      return out;
    }
    async function downloadList(button) {
      const tool = window.sreListDownload;
      const say = (parts) => { downloadSaid = parts; const p = byId(`${id}-download-status`); if (p) { p.textContent = saidNow(); p.hidden = parts.length === 0; } };
      if (!tool) return;
      button.disabled = true;
      try {
        const rows = await rowsToWrite();
        if (rows === null) { say([['downloadNoRead', {}]]); return; }
        if (rows.length === 0) { say([['downloadNothing', {}]]); return; }
        const cols = shown();
        const cells = rows.map((row) => cols.map((col) => cellText(col, row)));
        const keep = cols.map((_, j) => !cells.every((r) => r[j].action));
        const columns = cols.filter((_, j) => keep[j]).map((col) => ({ key: col.key, label: said(col.label), personal: col.personal === true || tool.isPersonalKey(col.key) }));
        const lines = cells.map((r) => r.filter((_, j) => keep[j]).map((c) => c.text));
        const viewer = me();
        const file = tool.listFile(columns, lines, tool.maySeePersonal(viewer.permissions));
        const day = window.sreShopDay?.today?.() ?? '';
        const englishLabel = typeof opts.label === 'object' && opts.label !== null ? (opts.label.en ?? said(opts.label)) : said(opts.label);
        const name = tool.listFileName(englishLabel || id, day);
        const blob = new Blob([file.text], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.hidden = true;
        document.body.append(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        const parts = [['downloaded', { n: file.rowCount, file: name }]];
        if (file.redactedColumns.length > 0) parts.push(['downloadRedacted', { c: file.redactedColumns.join(', ') }]);
        say([...parts]);
        const record = {
          key: (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') ? globalThis.crypto.randomUUID() : `dl-${id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          screen: location.pathname, list: id, label: englishLabel || id, rowCount: file.rowCount,
          columns: columns.map((c) => c.label), redactedColumns: file.redactedColumns, downloadedAt: new Date().toISOString(),
        };
        let storage;
        try { storage = window.localStorage; } catch { storage = undefined; }
        const told = await tool.recordDownload(record, storage, typeof window.fetch === 'function' ? window.fetch.bind(window) : undefined);
        if (told.outcome === 'recorded' && told.waiting === 0) parts.push(['downloadRecorded', {}]);
        else if (!told.kept) parts.push(['downloadNotKept', {}]);
        else parts.push([told.outcome === 'refused' ? 'downloadRefused' : 'downloadWaiting', { n: told.waiting }]);
        say(parts);
        root.dataset.downloadRows = String(file.rowCount);
      } finally { button.disabled = false; }
    }

    function paintBody() {
      let body = root.querySelector(':scope > .sre-datatable-body');
      if (!body) { body = document.createElement('div'); body.className = 'sre-datatable-body'; root.append(body); }
      if (state.kind !== null) { officeState(body, state.kind, state.kindOpts); return; }
      if (state.rows === null) { officeState(body, 'loading'); return; }
      if (loader && state.total === 0) {
        if (state.query.trim() === '') { officeState(body, 'empty', opts.empty ?? {}); return; }
        officeState(body, 'noMatch', { detail: ow('noMatchServer'), action: () => { state.query = ''; state.page = 0; paint(); void load(); }, actionLabel: ow('clear') });
        return;
      }
      if (!loader && state.rows.length === 0) { officeState(body, 'empty', opts.empty ?? {}); return; }
      const rows = loader ? state.rows : visibleRows();
      if (!loader && rows.length === 0) {
        officeState(body, 'noMatch', { values: { n: state.rows.length }, action: () => { state.query = ''; state.filters = {}; state.page = 0; paint(); }, actionLabel: ow('clear') });
        return;
      }
      const total = loader ? state.total : rows.length;
      const pages = Math.max(1, Math.ceil(total / pageSize));
      state.page = Math.min(state.page, pages - 1);
      const from = state.page * pageSize;
      const slice = loader ? rows : rows.slice(from, from + pageSize);
      const scroll = document.createElement('div');
      scroll.className = 'sre-scroll-x';
      const table = document.createElement('table');
      table.className = 'sre-register';
      table.id = `${id}-grid`;
      const caption = document.createElement('caption');
      caption.className = 'sr-only';
      caption.textContent = said(opts.label);
      const thead = document.createElement('thead');
      if (stacked()) thead.className = 'sr-only';
      const hr = document.createElement('tr');
      for (const col of shown()) {
        const th = document.createElement('th');
        th.scope = 'col';
        if (col.align === 'end') th.className = 'sre-end';
        if (sortableCol(col)) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'sre-sort';
          b.dataset.col = col.key;
          b.textContent = said(col.label);
          b.title = fill(ow('sortBy'), { c: said(col.label) });
          const sorted = state.sort === col.key;
          th.setAttribute('aria-sort', sorted ? (state.dir === 1 ? 'ascending' : 'descending') : 'none');
          // U5: which way the list is sorted, said in words beside the heading — the arrow alone is not a message
          const dir = document.createElement('span');
          dir.className = 'sre-sort-dir';
          dir.textContent = sorted ? ow(col.sort === 'number' ? (state.dir === 1 ? 'sortedAsc' : 'sortedDesc') : (state.dir === 1 ? 'sortedAscText' : 'sortedDescText')) : '';
          dir.hidden = !sorted;
          b.append(dir);
          b.addEventListener('click', () => {
            if (state.sort === col.key) state.dir = -state.dir; else { state.sort = col.key; state.dir = 1; }
            state.page = 0;
            const refocus = () => root.querySelector(`.sre-sort[data-col="${col.key}"]`)?.focus();
            if (loader) void load().then(refocus); else { paintBody(); refocus(); }
          });
          th.append(b);
        } else th.textContent = said(col.label);
        hr.append(th);
      }
      if (opts.drawer) { const th = document.createElement('th'); th.scope = 'col'; th.className = 'sre-end'; const s = document.createElement('span'); s.className = 'sr-only'; s.textContent = ow('open'); th.append(s); hr.append(th); }
      thead.append(hr);
      const tbody = document.createElement('tbody');
      if (opts.bodyId) tbody.id = opts.bodyId;
      for (const row of slice) {
        const tr = document.createElement('tr');
        if (opts.rowKey) tr.dataset.key = String(opts.rowKey(row));
        if (typeof opts.rowData === 'function') for (const [k, v] of Object.entries(opts.rowData(row))) tr.dataset[k] = String(v);
        for (const col of shown()) {
          const td = document.createElement('td');
          if (col.align === 'end') td.className = 'sre-end';
          td.dataset.label = said(col.label); // U5: on a phone the rows stack and each cell says its column
          const v = typeof col.render === 'function' ? col.render(row) : valueOf(col, row);
          if (v instanceof Node) td.append(v);
          else if (v === null || v === undefined || v === '') { td.textContent = ow('notKnown'); td.classList.add('sre-unknown'); } else td.textContent = said(v);
          tr.append(td);
        }
        if (opts.drawer) {
          const td = document.createElement('td');
          td.className = 'sre-end';
          td.dataset.label = ow('open');
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'sre-btn sre-row-open';
          b.textContent = ow('open');
          b.setAttribute('aria-label', `${ow('open')} ${textOf(shown()[0], row)}`);
          b.addEventListener('click', () => officeDrawer({ title: opts.drawer.title(row), body: opts.drawer.body(row) }));
          td.append(b);
          tr.append(td);
        }
        tbody.append(tr);
      }
      table.append(caption, thead, tbody);
      scroll.append(table);
      const foot = document.createElement('div');
      foot.className = 'sre-datatable-foot';
      const count = document.createElement('p');
      count.className = 'sre-datatable-count';
      count.id = `${id}-count`;
      count.setAttribute('role', 'status');
      count.textContent = fill(ow('showing'), { from: from + 1, to: from + slice.length, n: new Intl.NumberFormat(lang() === 'ta' ? 'ta-IN' : 'en-IN').format(total) });
      count.hidden = opts.count === false;
      const nav = document.createElement('div');
      nav.className = 'sre-pager';
      const prev = document.createElement('button');
      prev.type = 'button'; prev.className = 'sre-btn'; prev.id = `${id}-prev`; prev.textContent = ow('previous'); prev.disabled = state.page === 0;
      prev.addEventListener('click', () => { state.page -= 1; if (loader) void load().then(() => byId(`${id}-prev`)?.focus()); else { paintBody(); byId(`${id}-prev`)?.focus(); } });
      const where = document.createElement('span'); where.className = 'sre-pager-where'; where.textContent = fill(ow('page'), { p: state.page + 1, q: pages });
      const next = document.createElement('button');
      next.type = 'button'; next.className = 'sre-btn'; next.id = `${id}-next`; next.textContent = ow('next'); next.disabled = state.page >= pages - 1;
      next.addEventListener('click', () => { state.page += 1; if (loader) void load().then(() => byId(`${id}-next`)?.focus()); else { paintBody(); byId(`${id}-next`)?.focus(); } });
      nav.append(prev, where, next);
      foot.append(count, nav);
      body.replaceChildren(scroll, foot);
    }

    function paint() {
      const focused = document.activeElement && root.contains(document.activeElement) ? document.activeElement.id : null;
      root.replaceChildren(toolbar());
      paintBody();
      if (focused) byId(focused)?.focus();
    }
    const controller = {
      // D-197: `{ firstPage: true }` — the rows are a new search's answer, so the list starts again on its first page.
      setRows(rows, how = {}) { if (how && how.firstPage === true) state.page = 0; if (loader) { void load(); return; } state.rows = rows; state.kind = null; paint(); },
      /** U7: read the current page again from head office (a loader-fed register) — after the page changed a record. */
      reload() { if (loader) { state.page = 0; return load(); } paint(); return Promise.resolve(); },
      total: () => (loader ? state.total : (state.rows ?? []).length),
      setState(kind, kindOpts = {}) { state.kind = kind; state.kindOpts = kindOpts; paint(); },
      rows: () => state.rows,
      shownRows: () => visibleRows(),
      repaint: paint,
      connected: () => root.isConnected,
    };
    liveTables.add(controller);
    paint();
    if (loader) void load();
    return controller;
  }

  /** The state for an answer that is not ok: no link → offline; refused for the role → denied; anything else → error. */
  function officeStateOf(out) {
    if (!out || out.result === 'lost_link') return 'offline';
    if (out.result === 'refused' && (out.status === 401 || out.status === 403)) return 'denied';
    return 'error';
  }

  // ── Batch 18a · B3 (roadmap §27.1 "no-result" state): a search box on a page whose list is not the shared register ─────
  // The same box, words and "No rows match" state as the register's own search (above), for a page that draws its own rows
  // (Goods receipt review, Suppliers, Waste & write-off, Approvals). It filters the rows already on the page by their words
  // — every word typed must be in the row — and follows the list when the page redraws it. It reads nothing and saves nothing.
  function officeListSearch(opts) {
    const lists = (opts.lists ?? []).filter((l) => l instanceof Element);
    if (lists.length === 0 || !(opts.before instanceof Element) || byId(`${opts.id}-search`)) return null;
    const label = document.createElement('label');
    label.className = 'sre-datatable-search sre-list-search';
    label.id = `${opts.id}-search-label`;
    const word = document.createElement('span');
    word.className = 'sre-datatable-search-word';
    const boxEl = document.createElement('span');
    boxEl.className = 'sre-datatable-search-box';
    const lens = icon('search', 18);
    if (lens) boxEl.append(lens);
    const input = document.createElement('input');
    input.type = 'search';
    input.id = `${opts.id}-search`;
    input.className = 'sre-input';
    input.autocomplete = 'off';
    boxEl.append(input);
    label.append(word, boxEl);
    const none = document.createElement('div');
    none.id = `${opts.id}-search-none`;
    none.hidden = true;
    opts.before.before(label);
    lists[lists.length - 1].after(none);
    const words = () => {
      word.textContent = ow('search');
      input.placeholder = typeof opts.placeholder === 'function' ? opts.placeholder() : ow('search');
      input.setAttribute('aria-label', input.placeholder);
    };
    let applying = false;
    const apply = () => {
      if (applying) return;
      applying = true;
      const want = input.value.trim().toLowerCase().split(/\s+/).filter((w) => w !== '');
      let rows = 0; let shownRows = 0;
      for (const list of lists) {
        for (const row of Array.from(list.children)) {
          rows += 1;
          const hit = want.length === 0 || want.every((w) => (row.textContent ?? '').toLowerCase().includes(w));
          row.toggleAttribute('data-search-hidden', !hit);
          row.style.display = hit ? '' : 'none';
          if (hit) shownRows += 1;
        }
      }
      none.hidden = !(want.length > 0 && rows > 0 && shownRows === 0);
      if (!none.hidden) officeState(none, 'noMatch', { detail: fill(ow('noMatchDetail'), { n: rows }), action: () => { input.value = ''; apply(); input.focus(); }, actionLabel: ow('clear') });
      applying = false;
    };
    input.addEventListener('input', apply);
    const watch = new MutationObserver(() => { if (input.value.trim() !== '') apply(); });
    for (const list of lists) watch.observe(list, { childList: true });
    words();
    new MutationObserver(() => { words(); apply(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    return { input, apply };
  }
  /** Batch 18a · B3: the four pages whose lists had no search — wired here, by the page's address, once its rows exist. */
  const LIST_SEARCHES = Object.freeze({
    // Batch 20a · R5: Goods receipt review has its own lookup (GRN number, order number or supplier, and the days received).
    suppliers: { before: 'register', lists: ['rows'] },
    waste: { before: 'rows', lists: ['rows'] },
    approvals: { before: 'waiting-heading', lists: ['waiting', 'orders', 'mine'] },
  });
  {
    const pageKey = (window.location.pathname.split('/').filter((p) => p !== '')[0] ?? '').replace(/\.html$/, '');
    const spec = LIST_SEARCHES[pageKey];
    if (spec !== undefined) officeListSearch({ id: `${pageKey}-list`, before: byId(spec.before), lists: spec.lists.map((l) => byId(l)) });
  }
  // Batch 18b · B1: a download recorded while head office could not be reached is sent once it answers (P-08; never dropped).
  setTimeout(() => {
    try {
      const tool = window.sreListDownload;
      if (tool && typeof window.fetch === 'function') void tool.flushPending(window.localStorage, window.fetch.bind(window));
    } catch { /* storage refused: the next download says so */ }
  }, 1500);

  window.sreOffice = Object.freeze({
    listSearch: officeListSearch,
    table: officeTable, state: officeState, cards: officeCards, chip: officeChip, field: officeField, check: officeCheck,
    drawer: officeDrawer, closeDrawer, facts: officeFacts, stateOf: officeStateOf, words: (key) => ow(key),
    // U2: pick a thing by its name, a date a shop person reads, a name for an id, who is looking, the three-part refusal
    pick: officePick, pickField: officePickField, pickedValue, setPicked, dateField: officeDateField, dateValue, dateWords, nameOf, me, refusalWords: officeRefusalWords, parseShopDate,
    confirm: officeConfirm,
    // U5: the adapters every page used to carry, the record chip, and a date box's ISO by its id
    pickable: officePickable, shopDate: officeShopDate, setShopDate, dateOf: dateValue, recordChip: officeRecordChip,
  });

  // a register that is still on the page is redrawn in the new language; one its page has since replaced is let go
  function repaintTables() { for (const table of [...liveTables]) { if (table.connected()) table.repaint(); else liveTables.delete(table); } }

  function repaint() { paintToggle(); paintHeading(); paintWhoAmI(); paintStale(); paintStoreCopy(); paintSample(); paintBadge(); paintStoreComputer(); paintMenu(); paintTopline(); paintUpdate(); repaintAdapters(); paintAnatomy(); }

  // ── Batch 17 · OB-855 (owner, 19 Nov 2026): ONE language at a time, by choice ─────────────────────────────────────
  // Every office page opens in English. The language switch shows the page in Tamil only; the choice is remembered on this
  // device (for the person signed in, and for the device as a whole) and the next page opens in it. A convenience kept in
  // this browser only: an empty or refused store simply means English.
  const LANG_KEY = 'sre.lang';
  const langKeyOf = () => { const who = navigation()?.userId ?? directory()?.me?.userId; return typeof who === 'string' && who !== '' ? `${LANG_KEY}.${who}` : null; };
  function chosenLanguage() {
    try {
      const mine = langKeyOf();
      const v = (mine === null ? null : window.localStorage.getItem(mine)) ?? window.localStorage.getItem(LANG_KEY);
      return v === 'ta' || v === 'en' ? v : null;
    } catch { return null; }
  }
  function rememberLanguage(v) {
    try { window.localStorage.setItem(LANG_KEY, v); const mine = langKeyOf(); if (mine !== null) window.localStorage.setItem(mine, v); } catch { /* a convenience only */ }
  }
  // Only a person's own press is remembered (the chrome's own press below is not), after the page has switched.
  document.addEventListener('click', (e) => {
    if (!e.isTrusted || !(e.target instanceof Element) || e.target.closest('#lang') === null) return;
    rememberLanguage(lang()); // the page's own switch ran first (it is on the button; this listens on the document)
    setTimeout(() => rememberLanguage(lang()), 0); // and once more, for a page that switches a moment later
  });
  function applyChosenLanguage(again) {
    const want = chosenLanguage();
    if (want === null || want === lang()) return;
    const toggle = byId('lang');
    if (toggle && !toggle.disabled) toggle.click(); // the page's own switch, so the page repaints its own words
    // a page that wires its switch only once its data has arrived is asked again when it has loaded
    if (lang() !== want && again) window.addEventListener('load', () => applyChosenLanguage(false), { once: true });
  }

  new MutationObserver(repaint).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  new MutationObserver(repaintTables).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  repaint();
  // the page paints its rows, switches its sections and rewrites its labels in its own time — follow it
  const mainEl = document.querySelector('main');
  if (mainEl) new MutationObserver(scheduleAnatomy).observe(mainEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  // D-208 rule 8: a row levelled at one width is levelled again at another (a label wraps, or stops wrapping)
  addEventListener('resize', scheduleAnatomy);
  // D-11: the sample rule follows the page — its strip shown or hidden, its buttons drawn, enabled or redrawn
  const sampleEl = byId('sample');
  if (sampleEl) {
    let sampleQueued = false;
    const scheduleSample = () => { if (sampleQueued) return; sampleQueued = true; queueMicrotask(() => { sampleQueued = false; paintSample(); }); };
    new MutationObserver(scheduleSample).observe(sampleEl, { attributes: true, attributeFilter: ['hidden'] });
    if (mainEl) new MutationObserver(scheduleSample).observe(mainEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  }
  const tabsEl = byId('tabs');
  if (tabsEl) new MutationObserver(scheduleAnatomy).observe(tabsEl, { childList: true, subtree: true });
  wireAutoTabs();
  openAskedTab();
  revealHash();
  window.addEventListener('hashchange', revealHash);
  if (mainEl) new MutationObserver((changes) => { for (const c of changes) if (c.target instanceof Element && c.target.getAttribute('aria-invalid') === 'true') reveal(c.target); })
    .observe(mainEl, { subtree: true, attributes: true, attributeFilter: ['aria-invalid'] });
  applyChosenLanguage(document.readyState !== 'complete');
  void refreshBadge();
  setInterval(() => { void refreshBadge(); }, 10_000);

  window.sreChrome = { repaint, reveal, icon, icons: { group: GROUP_ICONS, item: ITEM_ICONS, figure: FIGURE_ICONS, chrome: CHROME_ICONS }, badge: { refresh: refreshBadge, state: () => box }, menu: { toggle: toggleMenu, open: () => !byId('sre-menu')?.hidden } };
  // A page that paints before the chrome loaded (its own script runs first) may now take the icons: it listens for this.
  document.dispatchEvent(new Event('sre:chrome'));
})();
