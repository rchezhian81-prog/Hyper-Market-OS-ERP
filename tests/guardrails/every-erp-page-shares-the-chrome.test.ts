import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * **The ERP's forty-seven pages are one product (Stage G slice 5a · design system §1 rules 4 · 6 · 7, §5, §7; the
 * forty-seventh, Suppliers, arrived at SP-7d).**
 *
 * Before this slice one page in forty-six had a sync badge, the language toggle carried two different labels,
 * every page drew its own "served from cache" strip, and forty-four had no heading. Now `sre-chrome.js` is the one
 * badge, strip and toggle, loaded after each page's own script; the foundation's `h1.who` is the one heading; and
 * every word a page shows has a Tamil twin. This file keeps all of that true for a forty-seventh page too.
 */

const WEB = 'apps/web-erp/web';
const PAGES = readdirSync(WEB).filter((f) => f.endsWith('.html')).sort();
const SCRIPTS = readdirSync(WEB).filter((f) => f.endsWith('.js') && !f.endsWith('.bundle.js') && !['sw.js', 'sre-chrome.js', 'sre-icons.js', 'sre-faces.js'].includes(f)).sort();
const read = (f: string): string => readFileSync(join(WEB, f), 'utf8');
const CHROME = read('sre-chrome.js');
const SW = read('sw.js');
const styleOf = (html: string): string => html.slice(html.indexOf('<style>'), html.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
const code = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

describe('every page carries the one chrome', () => {
  it('finds the sixty pages (round 8: Returned goods to decide, Customer cases, Assistant drafts; round 10: Organisation, Delegation; round 12: Month-end, Supplier bills, Count plans, Transfers, Incidents and recovery drills; round 26: Store computers; R2 C20: Committee annual report; R3 A17: Input tax credit; R3 D-9: Staff schedule; R4 B20–B22: EPR registers; R4 Lane 3: Customers, Bought together, Store events, Morning brief; R4 Lane 2: Online store, App content; R4 D-10: Supplier scorecard; R4 D-13: Shelf compliance by bay; OB-288 gates lane: Quality gates; Lane 2 P1: Recalls and trace; P3: Requisitions and quotes; OB-288 lane 1 · P1: Approval rules, Access review; OB-288 fulfilment & delivery: Dispatch; wave 3: Loyalty, Order refunds, Campaigns)', () => {
    expect(PAGES.length).toBe(169); // CR-01 OI-12: + Auto-approve limits. OB-960: + Opening stock cost.
    // (earlier:) // U6 (1): + Electronic shelf labels (D14-FR-05 · M05). U6 (3b): + Stock ledger, Quarantine, Adjust a quantity (M07–M10). U6 (4): + Bank reconciliation, Payables and receivables (M23). U6 (6): + Keys and credentials (M33). U6 (2): + Requests for quotation (M06-FR-02 · M24-FR-01), + Supplier claims (M07-FR-03 · M24-FR-02). U6 (3): + Compensation, Customer satisfaction, Check consent (M21-FR-03/04 · M16-FR-02). // W5 (2): + Licences, controls and findings (M34-FR-03/04 · OB-331), + Payroll legal figures (OB-684). W4 (2): + Production costs (M11-FR-02), Failed jobs (M35-FR-03). Wave 3 (20): + Training checks (QG-02 · OB-675); customers + Customer data requests, Customer value, Message queue, Compensation limits, Gift cards; security + Emergency access, Safety incidents, Operational alerts, Document retention, Sales commission; money + Card, UPI and bank; online + Online orders, Delivery area and slots; partners + Partner webhooks, Partners and sandboxes, Developer guide, Shelf labels and floor devices, Shop name and colours; + Old system checks; Round 4d: + Accounts and Tally names, Facilities set-up, Recipes; Wave 2: + Set up shelves and floor plan, Supplier display space, Store groups and seasons, Product checks; Round 4c's eight (Users & roles, Audit log, Staff list and shifts, Settings and their history, Committee: the annual report, Open and close branches, Do not contact, CERT-In reports and capacity); Round 4a: + Product details, Categories, Duplicates and merges, GST and cess rates, Price lists, Offer results; OB-609: + Bill findings and attendance flags; round 8: + Staff certificates; round 7: + Shelf tags, Quotations; round 6: + Scrap and recycling, Packaging and crates, Compare side by side; QG-02 · OB-404: + Supplier rebates; OB-391: − the retired erasure page; QG-02 lane 1 R4: + Dock diary, Standing orders, Supplier offer funding, Feature switches; OB-288 P5: + Tally files; P2: + Floor heat map; fulfilment & delivery: + Dispatch; wave 3: + Loyalty, Order refunds, Campaigns; LP/workforce: + Help, Training and adoption, Appointment letters, Related parties; commercial desks: + Business customers, Supplier submissions, Concessions; owner reporting: + Owner alerts; SaaS and rollout: + Trial switches
  });

  it('loads sre-chrome.js AFTER its own script, so the page\'s words come first and the chrome finishes the frame', () => {
    for (const page of PAGES) {
      const html = read(page);
      const chrome = html.lastIndexOf('<script type="module" src="./sre-chrome.js"></script>');
      expect(chrome, `${page} does not load the chrome`).toBeGreaterThan(-1);
      const own = [...html.matchAll(/<script (?:type="module" src="\.\/(?!sre-chrome)[^"]+"|src="\.\/(?!sre-chrome)[^"]+" type="module")><\/script>/g)];
      expect(own.length, `${page} has no script of its own`).toBeGreaterThan(0);
      for (const m of own) expect(m.index!, `${page} loads the chrome before ${m[0]}`).toBeLessThan(chrome);
    }
  });

  it('the service worker precaches the chrome with the shell, so a cached page keeps its badge and strip', () => {
    expect(SW).toMatch(/const SHELL = \[[^\]]*'\.\/sre-chrome\.js'/);
  });

  it('has exactly one h1 — the header line, styled as the line it is by the foundation', () => {
    for (const page of PAGES) {
      const html = read(page);
      expect((html.match(/<h1\b/g) ?? []).length, `${page} h1 count`).toBe(1);
    }
    expect(readFileSync('packages/ui/web/sre-foundation.css', 'utf8')).toMatch(/h1\.who \{ margin:0; font-size:17px; \}/);
  });

  it('keeps no language-toggle override, no 40px control, no red strip, and no white words on the signal red', () => {
    for (const page of PAGES) {
      const style = styleOf(read(page));
      expect(style, `${page} overrides .lang`).not.toMatch(/\.lang\s*\{/);
      expect(style, `${page} keeps a 40px control`).not.toMatch(/min-height:\s*40px/);
      expect(style, `${page} paints the nobody strip red`).not.toMatch(/\.nobody\s*\{[^}]*var\(--danger\)/);
      expect(style, `${page} writes white on the signal red`).not.toMatch(/background:\s*var\(--danger\);\s*color:\s*#fff/);
    }
  });

  it('draws the strip and the badge ONCE — no page keeps its own copy', () => {
    for (const script of SCRIPTS) {
      const src = code(read(script));
      expect(src, `${script} still draws its own cache strip`).not.toMatch(/function paintStale/);
      expect(src, `${script} still carries its own strip words`).not.toMatch(/staleShell/);
      expect(src, `${script} still polls the sync status itself`).not.toMatch(/lane\/sync-status/);
    }
  });
});

describe('the chrome itself', () => {
  it('asks the store computer at the address the page was served from — never a guessed one — read-only and bounded', () => {
    expect(CHROME).toMatch(/typeof window\.laneWriteBase === 'string' \? window\.laneWriteBase : null/);
    expect(CHROME).not.toMatch(/127\.0\.0\.1|localhost|:8090/);
    // Batch 17 (D-069 · OB-858): the till's socket AND the store computer's own answer on the page's address, each a
    // bounded read-only GET (8 s); one slow answer is not "not answering"
    expect(CHROME).toMatch(/askStatus\(`\$\{base\}\/lane\/sync-status`\)/);
    expect(CHROME).toMatch(/window\.sreBoxStatusPath\.startsWith\('\/'\)/);
    expect(CHROME).toMatch(/fetch\(url, \{ cache: 'no-store', signal: ctl\.signal \}\)/);
    expect(CHROME).toMatch(/setTimeout\(\(\) => ctl\.abort\(\), 8000\)/);
    expect(CHROME).not.toMatch(/method: 'POST'/);
  });

  it('has a word in both languages for every state it can show, and every word it names is shown', () => {
    const en = CHROME.slice(CHROME.indexOf('    en: {'), CHROME.indexOf('    ta: {'));
    const ta = CHROME.slice(CHROME.indexOf('    ta: {'), CHROME.indexOf('  };'));
    const keys = [...en.matchAll(/(\w+): '/g)].map((m) => m[1]!);
    expect(keys.length).toBeGreaterThanOrEqual(11);
    for (const key of keys) {
      expect(ta, `no Tamil for ${key}`).toMatch(new RegExp(`\\b${key}: '`));
      expect(CHROME, `${key} is never shown`).toContain(`t('${key}')`);
    }
  });

  it('repaints when the page changes the language, however it changes it', () => {
    expect(CHROME).toMatch(/new MutationObserver\(repaint\)\.observe\(document\.documentElement, \{ attributes: true, attributeFilter: \['lang'\] \}\)/);
  });

  it('lets a page keep sharper strip wording on the element — and the manager does, about closing the day', () => {
    expect(CHROME).toMatch(/strip\.dataset\[lang\(\)\]/);
    const manager = read('index.html');
    expect(manager).toMatch(/id="stale" hidden role="status" data-en="[^"]*do not close the day on it[^"]*" data-ta="[^"]+"/);
  });

  it('says the time at the SHOP\'s clock, never the reader\'s device clock (OB-607)', () => {
    expect(CHROME).toMatch(/window\.sreShopDay\?\.dateTimeOf\(at\)/);
    expect(CHROME).not.toMatch(/new Date\(at\)\.toLocaleString\(\)/);
  });
});

describe('the one menu (Stage G slice 5b · §27 role surfaces · P-07 · P-04)', () => {
  it('is drawn ONLY from what the store computer injected — the chrome hard-codes no path and no screen name', () => {
    expect(CHROME).toMatch(/window\.sreNavigation && typeof window\.sreNavigation === 'object'/);
    expect(CHROME).not.toMatch(/href\s*=\s*['"`]\//);
    expect(CHROME).not.toMatch(/['"`]\/(?:manager|counts|catalogue|admin|finance|reporting|buying)\//);
    expect(CHROME).toMatch(/link\.href = item\.path/);
  });

  it('draws nothing when the page was opened off the box, and the stated reason when the box could offer nothing', () => {
    expect(CHROME).toMatch(/const nav = navigation\(\);\n\s+if \(!nav\) return;/);
    expect(CHROME).toMatch(/nav\.why === 'no_roles' \? t\('noRoles'\) : t\('noUser'\)/);
  });

  it('is a real menu: a button that says what it opens, a nav landmark named differently from the in-page tabs, Escape to close, focus returned', () => {
    expect(CHROME).toMatch(/button\.setAttribute\('aria-expanded', 'false'\)/);
    expect(CHROME).toMatch(/button\.setAttribute\('aria-controls', 'sre-menu'\)/);
    expect(CHROME).toMatch(/document\.createElement\('nav'\)/);
    expect(CHROME).toMatch(/panel\.setAttribute\('aria-label', t\('screens'\)\)/);
    expect(CHROME).not.toMatch(/'Sections'/); // the in-page tabs' label; two landmarks with one name would be a lie
    expect(CHROME).toMatch(/event\.key === 'Escape'/);
    expect(CHROME).toMatch(/button\.focus\(\)/);
    expect(CHROME).toMatch(/link\.setAttribute\('aria-current', 'page'\)/);
  });

  it('opens the tab a menu link asked for, on a page that has it, without fighting a page that already did', () => {
    expect(CHROME).toMatch(/new URLSearchParams\(window\.location\.search\)\.get\('tab'\)/);
    expect(CHROME).toMatch(/byId\(`tab-\$\{wanted\}`\)/);
    expect(CHROME).toMatch(/tab\.getAttribute\('aria-current'\) !== 'page'\) tab\.click\(\)/);
  });

  it('no page draws a cross-page link of its own — the menu is the one way between screens', () => {
    for (const page of PAGES) {
      expect(read(page), `${page} links to another page itself`).not.toMatch(/href="(?:\.\/[a-z-]+\.html|\/[a-z])/);
    }
    for (const script of SCRIPTS) {
      expect(code(read(script)), `${script} builds a cross-page link itself`).not.toMatch(/\.href = ['"`]\.?\/[a-z-]+(?:\.html|\/)/);
    }
  });

  it('draws the menu as the rail of the owner\'s look (OB-13 · UX-1a): the page wrapped once, the rail first in <body>, open at a desk, a ☰ drawer on a phone', () => {
    expect(CHROME).toMatch(/page\.id = 'sre-page'/);
    expect(CHROME).toMatch(/document\.body\.classList\.add\('sre-shell'\)/);
    expect(CHROME).toMatch(/if \(child === panel \|\| child\.tagName === 'SCRIPT'\) continue;/);
    expect(CHROME).toMatch(/window\.matchMedia\('\(min-width: 1000px\)'\)/);
    expect(CHROME).toMatch(/if \(desk\.matches\) \{\n\s+panel\.hidden = false;\n\s+button\.hidden = true;/);
    expect(CHROME).toMatch(/what\.textContent = own\?\.name \? t\('workspace'\) : t\('productLine'\)/); // batch 12: the shop's own brand keeps its words; the SRE look says Retail OS's line
    expect(CHROME).toMatch(/el\.setAttribute\('aria-label', t\('closeScreens'\)\)/);
    const css = readFileSync('packages/ui/web/sre-foundation.css', 'utf8');
    expect(css).toMatch(/body\.sre-shell \{ display: grid; grid-template-columns: var\(--rail-width\) minmax\(0, 1fr\);/);
    expect(css).toMatch(/\.sre-page \{ min-width: 0; display: flex; flex-direction: column; min-height: 100dvh; \}/);
    expect(css).toMatch(/@media \(max-width: 999px\) \{\n\s+body\.sre-shell \{ display: block; \}/);
    expect(css).toMatch(/\.sre-menu :focus-visible \{ outline-color: var\(--rail-accent\); \}/);
  });

  it('says when a deploy has reached this browser and offers the reload — never a silent swap, never a silent stale (RL-1)', () => {
    expect(CHROME).toMatch(/navigator\.serviceWorker\.addEventListener\('controllerchange'/);
    expect(CHROME).toMatch(/if \(hadController\) \{ updateReady = true; paintUpdate\(\); \}/); // the first install is not news
    expect(CHROME).toMatch(/strip\.id = 'sre-update'/);
    expect(CHROME).toMatch(/strip\.setAttribute\('role', 'status'\)/);
    expect(CHROME).toMatch(/button\.addEventListener\('click', \(\) => window\.location\.reload\(\)\)/);
    expect(CHROME).toMatch(/t\('newVersion'\)/);
    expect(CHROME).toMatch(/t\('reload'\)/);
    const css = readFileSync('packages/ui/web/sre-foundation.css', 'utf8');
    expect(css).toMatch(/\.sre-update \{ display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; \}/);
  });

  it('the foundation styles the menu at the touch target, and the copies agree', () => {
    const css = readFileSync('packages/ui/web/sre-foundation.css', 'utf8');
    expect(css).toMatch(/\.sre-menu-button \{ min-height: var\(--tap\); min-width: var\(--tap\);/);
    expect(css).toMatch(/\.sre-menu a \{ display: flex; align-items: center; min-height: var\(--tap\);/);
    expect(css).toMatch(/\.sre-menu a\[aria-current="page"\]/);
    expect(read('sre-foundation.css')).toBe(css);
  });
});

/** Every `en: {` block in a source, paired with the `ta: {` block that follows it, as key lists. */
function bilingualBlocks(source: string): { en: string[]; ta: string[]; at: number }[] {
  const blocks: { en: string[]; ta: string[]; at: number }[] = [];
  const grab = (from: number): { keys: string[]; end: number } => {
    let depth = 0; let i = from;
    for (; i < source.length; i++) {
      if (source[i] === '{') depth++;
      else if (source[i] === '}') { depth--; if (depth === 0) break; }
    }
    const body = source.slice(from, i + 1);
    return { keys: [...body.matchAll(/(?:^|[{,]\s*)([A-Za-z_]\w*):\s*(?:['"`]|\w)/gm)].map((m) => m[1]!), end: i };
  };
  const re = /\ben:\s*\{/g;
  for (const m of source.matchAll(re)) {
    const en = grab(m.index! + m[0].length - 1);
    const taAt = source.indexOf('ta:', en.end);
    if (taAt < 0) continue;
    const taBrace = source.indexOf('{', taAt);
    const ta = grab(taBrace);
    blocks.push({ en: en.keys, ta: ta.keys, at: m.index! });
  }
  return blocks;
}

describe('every word on every page has a Tamil twin (design system §1 rule 6 · NFR-08)', () => {
  /** Pages whose words live in a tested session model rather than the page script. */
  const SESSION_WORDS: Record<string, string> = {
    'payroll.js': 'apps/web-erp/src/payroll-session.ts',
    // U6 (§27 label/ESL): the Electronic shelf labels page's words live in its tested session.
    'esl.js': 'apps/web-erp/src/esl-session.ts',
    // U6 (§27 CRM rows): the Compensation, Customer satisfaction and Check consent pages' words live in their tested sessions.
    'compensation.js': 'apps/web-erp/src/compensation-session.ts',
    'satisfaction.js': 'apps/web-erp/src/satisfaction-session.ts',
    'consent-check.js': 'apps/web-erp/src/consent-check-session.ts',
    'payroll-payslip.js': 'apps/web-erp/src/payroll-ess-session.ts',
    // Round 12: the Month-end page's words live in its tested session model.
    'finance-close.js': 'apps/web-erp/src/finance-close-session.ts',
    'count-plans.js': 'apps/web-erp/src/count-plans-session.ts',
    'transfers.js': 'apps/web-erp/src/transfers-session.ts',
    'incidents.js': 'apps/web-erp/src/incidents-session.ts',
    'store-computers.js': 'apps/web-erp/src/store-computers-session.ts',
    'scales.js': 'apps/web-erp/src/scales-session.ts',
    // OB-154: the store-operations pages share one tested session model.
    'food-safety.js': 'apps/web-erp/src/store-ops-session.ts',
    'price-integrity.js': 'apps/web-erp/src/store-ops-session.ts',
    'store-tasks.js': 'apps/web-erp/src/store-ops-session.ts',
    'my-tasks.js': 'apps/web-erp/src/store-ops-session.ts',
    'waste-analytics.js': 'apps/web-erp/src/store-ops-session.ts',
    // R3 D-9: the Staff schedule page's words are in its tested session model.
    'schedule.js': 'apps/web-erp/src/schedule-session.ts',
    // R4 Lane 3: the insight pages' words are in their tested session models.
    'customers.js': 'apps/web-erp/src/customers-session.ts',
    'basket-affinity.js': 'apps/web-erp/src/basket-affinity-session.ts',
    'demand-events.js': 'apps/web-erp/src/demand-events-session.ts',
    'morning-brief.js': 'apps/web-erp/src/morning-brief-session.ts',    // R4 D-10: the Supplier scorecard page's words are in its tested session model.
    'supplier-scorecard.js': 'apps/web-erp/src/supplier-scorecard-session.ts',
    // P3: the Requisitions and quotes page's words are in its tested session model.
    'requisitions.js': 'apps/web-erp/src/requisitions-session.ts',
    // R4 D-13: the Shelf compliance by bay page's words are in its tested session model.
    'planogram-compliance.js': 'apps/web-erp/src/planogram-bays-session.ts',
    // OB-288 gates lane (QG-12): the Quality gates page's words are in its tested session model.
    'gates.js': 'apps/web-erp/src/gates-session.ts',
    // OB-288 lane 1 · P1: the Approval rules page's words are in its tested session model.
    'approval-rules.js': 'apps/web-erp/src/approval-rules-session.ts',
    'access-review.js': 'apps/web-erp/src/access-review-session.ts',
    // OB-288 P5 (OB-293): the Tally files page's words are in its tested session model.
    'tally-files.js': 'apps/web-erp/src/tally-files-session.ts',
    // OB-288 P2 (OB-308): the Floor heat map page's words are in its tested session model.
    'floor-heat-map.js': 'apps/web-erp/src/floor-heat-map-session.ts',
    'dispatch.js': 'apps/web-erp/src/dispatch-session.ts',
    // OB-288 wave 3 (OB-329 · OB-295): the Loyalty page's words are in its tested session model.
    'loyalty.js': 'apps/web-erp/src/loyalty-desk-session.ts',
    'order-refunds.js': 'apps/web-erp/src/order-refunds-session.ts',
    'campaigns.js': 'apps/web-erp/src/campaigns-session.ts',
    // OB-288 LP/workforce package: each page's (or add-on script's) words are in its tested session model.
    'help.js': 'apps/web-erp/src/help-session.ts',
    'adoption.js': 'apps/web-erp/src/adoption-session.ts',
    'appointment-letters.js': 'apps/web-erp/src/appointment-letters-session.ts',
    'related-parties.js': 'apps/web-erp/src/related-parties-session.ts',
    'lp-records.js': 'apps/web-erp/src/lp-signals-session.ts',
    'facilities-office.js': 'apps/web-erp/src/facilities-office-session.ts',
    'write-off-queue.js': 'apps/web-erp/src/write-off-queue-session.ts',
    'relabel.js': 'apps/web-erp/src/relabel-session.ts',
    // OB-288 commercial desks: each page's words are in its tested session model.
    'b2b.js': 'apps/web-erp/src/b2b-desk-session.ts',
    'supplier-submissions.js': 'apps/web-erp/src/supplier-submissions-session.ts',
    'concessions.js': 'apps/web-erp/src/concession-session.ts',
    // OB-288 lane 4 · P2: the owner alerts and schedules page's words are in its tested session model.
    'owner-alerts.js': 'apps/web-erp/src/owner-alerts-session.ts',
    // OB-288 P4: the Trial switches and shop account page's words are in its tested session model.
    'rollout.js': 'apps/web-erp/src/rollout-session.ts',
    // QG-02 lane 1 R4: the four new pages' words are in their tested session models.
    'dock-diary.js': 'apps/web-erp/src/dock-diary-session.ts',
    'blanket-orders.js': 'apps/web-erp/src/blanket-orders-session.ts',
    'promotion-funding.js': 'apps/web-erp/src/promotion-funding-session.ts',
    'switches.js': 'apps/web-erp/src/switches-session.ts',
    // QG-02 · OB-404: the Supplier rebates page's words are in its tested session model.
    'rebates.js': 'apps/web-erp/src/rebates-session.ts',
    // Round 6: the three new pages' words are in their tested session models.
    'scrap.js': 'apps/web-erp/src/scrap-session.ts',
    'packaging.js': 'apps/web-erp/src/packaging-session.ts',
    'branch-compare.js': 'apps/web-erp/src/branch-compare-session.ts',
    // Round 7 (R7-C): the Shelf tags and Quotations pages' words are in their tested session models.
    'shelf-tags.js': 'apps/web-erp/src/shelf-tags-session.ts',
    'quotations.js': 'apps/web-erp/src/quotations-session.ts',
    // Round 8 (R8-C · OB-522): the Staff certificates page's words are in its tested session model.
    'certificates.js': 'apps/web-erp/src/certificates-session.ts',
    // OB-609: the Bill findings and attendance flags page's words are in its tested session model.
    'findings.js': 'apps/web-erp/src/findings-session.ts',
    // Round 4c (people and administration): the eight new pages' words are in their tested session models.
    'users.js': 'apps/web-erp/src/users-session.ts',
    // CR-01 step 4c-2 (ADR-0034): "Change what a role may do" — its words are in its tested session.
    'users-role-change.js': 'apps/web-erp/src/role-change-session.ts',
    'audit-log.js': 'apps/web-erp/src/audit-log-session.ts',
    'staff.js': 'apps/web-erp/src/staff-session.ts',
    'settings.js': 'apps/web-erp/src/settings-session.ts',
    'posh-committee.js': 'apps/web-erp/src/posh-committee-session.ts',
    'branches.js': 'apps/web-erp/src/branches-session.ts',
    'do-not-contact.js': 'apps/web-erp/src/do-not-contact-session.ts',
    'cert-in.js': 'apps/web-erp/src/cert-in-capacity-session.ts',
    // Round 4d (money, facilities and production): each new page's words are in its tested session model.
    'posting-map.js': 'apps/web-erp/src/posting-map-session.ts',
    'facilities-setup.js': 'apps/web-erp/src/facilities-setup-session.ts',
    'online-orders.js': 'apps/web-erp/src/online-orders-session.ts',
    'delivery-area.js': 'apps/web-erp/src/delivery-area-session.ts',
    'production-recipes.js': 'apps/web-erp/src/production-recipes-session.ts',
    // W3 (migration controls): the Old system checks page's words are in its tested session model.
    'old-system.js': 'apps/web-erp/src/old-system-session.ts',
    'old-system-evidence.js': 'apps/web-erp/src/cutover-evidence-session.ts', // W5 (MG-10 · MG-11 · OD-05 · GT-02)
    'production-repack.js': 'apps/web-erp/src/production-repack-session.ts',
    // W4 (M11): the plan and trace sections and the Production costs page — their words are in their tested session models.
    'production-plan.js': 'apps/web-erp/src/production-plan-session.ts',
    'production-costs.js': 'apps/web-erp/src/production-costs-session.ts',
    // W3 (catalogue and pricing): each new section's words are in its tested session model.
    'catalogue-rule.js': 'apps/web-erp/src/markdown-session.ts',
    'expiry-markdown.js': 'apps/web-erp/src/markdown-session.ts',
    'product-tobacco.js': 'apps/web-erp/src/tobacco-warning-session.ts',
    'range-gaps.js': 'apps/web-erp/src/range-gaps-session.ts',
    'concession-invoices.js': 'apps/web-erp/src/concession-invoices-session.ts',
    // W3 (M22-FR-04): finance's queue of payments customers say they sent, on the Business customers page.
    'b2b-payments.js': 'apps/web-erp/src/b2b-transfer-notes-session.ts',
    'b2b-notes.js': 'apps/web-erp/src/b2b-notes-session.ts',
    // W3 (customers): each new page's words are in its tested session model.
    'data-requests.js': 'apps/web-erp/src/data-requests-session.ts',
    'customer-value.js': 'apps/web-erp/src/customer-value-session.ts',
    'message-queue.js': 'apps/web-erp/src/message-queue-session.ts',
    'compensation-limits.js': 'apps/web-erp/src/compensation-limits-session.ts',
    'auto-approve.js': 'apps/web-erp/src/auto-approve-session.ts',
    'gift-cards.js': 'apps/web-erp/src/gift-cards-session.ts',
    // W5 (route audit bundle 8): the sections on twelve customer, privacy, service and online-order pages.
    'customer-desk-sections.js': 'apps/web-erp/src/customer-desk-sections-session.ts',
    // Wave 3 (security, people and operations): each new page's words are in its tested session model.
    'emergency-access.js': 'apps/web-erp/src/emergency-access-session.ts',
    'safety-incidents.js': 'apps/web-erp/src/safety-incidents-session.ts',
    'ops-alerts.js': 'apps/web-erp/src/ops-alerts-session.ts',
    'failed-jobs.js': 'apps/web-erp/src/failed-jobs-session.ts', // W4 (M35-FR-03)
    'document-retention.js': 'apps/web-erp/src/document-retention-session.ts',
    'sales-commission.js': 'apps/web-erp/src/sales-commission-session.ts',
    // W3 (OB-675 · QG-02): the Training checks page's words are in its tested session model.
    'training-checks.js': 'apps/web-erp/src/training-checks-session.ts',
    // W3 (money): each new page's words are in its tested session model.
    'settlement.js': 'apps/web-erp/src/settlement-bank-session.ts',
    // W4 (finance · WF-05): the after-match sections' words are in their tested session model.
    'supplier-bills-check.js': 'apps/web-erp/src/supplier-bills-to-the-books-session.ts',
    'day-book-payables.js': 'apps/web-erp/src/supplier-bills-to-the-books-session.ts',
    'tally-files-ap.js': 'apps/web-erp/src/supplier-bills-to-the-books-session.ts',
    // W4 (M07-FR-03 · WF-04): the Goods receipts decisions section's words are in its tested session model.
    'goods-receipt-decisions.js': 'apps/web-erp/src/goods-receipt-session.ts',
    // W5 (compliance, risk, EPR and audit registers): each new page's and section's words are in its tested session model.
    'compliance-registers.js': 'apps/web-erp/src/compliance-registers-session.ts',
    'epr-records.js': 'apps/web-erp/src/epr-records-session.ts',
    'audit-log-holds.js': 'apps/web-erp/src/legal-holds-session.ts',
    // W5 (route audit bundle 2): the GST and tax desk's words are in its tested session model.
    'gst-returns-desk.js': 'apps/web-erp/src/gst-desk-session.ts',
    // W5 (books and commercial ledgers): each new section's words are in its tested session model.
    'finance-close-books.js': 'apps/web-erp/src/books-postings-session.ts',
    'posting-map-classes.js': 'apps/web-erp/src/account-classes-session.ts',
    'b2b-books.js': 'apps/web-erp/src/b2b-books-session.ts',
    'concession-tags.js': 'apps/web-erp/src/concession-tags-session.ts',
    'buying-related-party.js': 'apps/web-erp/src/related-party-order-session.ts',
    'supplier-payments.js': 'apps/web-erp/src/supplier-payment-session.ts',
    'supplier-portal-watch.js': 'apps/web-erp/src/supplier-portal-watch-session.ts',
    // W5: the people, payroll and HR register sections' words live in their tested sessions.
    'payroll-statutory.js': 'apps/web-erp/src/payroll-statutory-session.ts', 'payroll-legal.js': 'apps/web-erp/src/payroll-statutory-session.ts', 'posh-register.js': 'apps/web-erp/src/posh-register-session.ts',
    'settings-working-time.js': 'apps/web-erp/src/working-time-session.ts', 'staff-registers.js': 'apps/web-erp/src/working-time-session.ts', 'schedule-roster.js': 'apps/web-erp/src/working-time-session.ts',
    // W5 (store operations): the sections drawn on ten pages — their words are in their tested section models.
    'w5-sections.js': 'apps/web-erp/src/w5-store-ops-sections.ts',
    // W5: the platform, access, approvals and data-import sections' words are in their tested session model.
    'w5-platform.js': 'apps/web-erp/src/w5-platform-session.ts',
    // U6 (UI/UX gap audit §27 Purchase): the Requests for quotation and Supplier claims pages' words are in their tested session models.
    'rfq.js': 'apps/web-erp/src/rfq-session.ts',
    'supplier-claims.js': 'apps/web-erp/src/supplier-claims-session.ts',
    // U6 (UI/UX gap audit, 7 Nov 2026 · §27 Inventory): the three stock screens' words are in their tested session models.
    'stock-ledger.js': 'apps/web-erp/src/stock-ledger-session.ts',
    'quarantine.js': 'apps/web-erp/src/quarantine-session.ts',
    'stock-adjustments.js': 'apps/web-erp/src/stock-adjustments-session.ts',
    // OB-960: the Opening stock cost page's words are in its tested session model.
    'opening-stock-cost.js': 'apps/web-erp/src/opening-stock-cost-session.ts',
    // U6 (M23-FR-01 · M23-FR-03 · lane 3): the bank reconciliation's and the accounts' words are in their tested sessions.
    'bank-reconciliation.js': 'apps/web-erp/src/bank-reconciliation-session.ts',
    'payables-receivables.js': 'apps/web-erp/src/payables-receivables-session.ts',
    // U6 (M32-FR-03 · §27 Admin/Security keys): the Keys and credentials page's words are in its tested session.
    'keys.js': 'apps/web-erp/src/keys-session.ts',
    // Batch 18c: Return to supplier (S1) and Correct a saved receipt (R2) — their words are in their tested session models.
    'shelf-return.js': 'apps/web-erp/src/shelf-return-session.ts',
    'receipt-correction.js': 'apps/web-erp/src/receipt-correction-session.ts',
    // Batch 20b: earlier write-offs, earlier counts, the empty shelves' cost, suggested transfers — words in their tested session.
    'stock-history.js': 'apps/web-erp/src/stock-history-session.ts',
  };
  // No page is English-only any more: the company report joined the toggle in slice 5c.
  for (const script of SCRIPTS) {
    it(`${script}: every English key has a Tamil key`, () => {
      const source = script in SESSION_WORDS ? readFileSync(SESSION_WORDS[script]!, 'utf8') : read(script);
      const blocks = bilingualBlocks(source);
      expect(blocks.length, `${script} has no en/ta word table`).toBeGreaterThan(0);
      for (const b of blocks) {
        const missing = b.en.filter((k) => !b.ta.includes(k));
        expect(missing, `${script} block at ${b.at}: no Tamil for`).toEqual([]);
        expect(b.en.length).toBeGreaterThan(0);
      }
    });
  }

  it('tripwire — the pairing detector reports a missing twin', () => {
    const [b] = bilingualBlocks("const W = { en: { a: 'x', b: 'y' }, ta: { a: 'எ' } };");
    expect(b!.en).toEqual(['a', 'b']);
    expect(b!.ta).toEqual(['a']);
  });
});

// Batch 17 · OB-855 (owner, 19 Nov 2026): ONE language at a time. Batch 12 drew every menu row's name in the other language
// under it (`data-twin`), and Today wrote "English / தமிழ்" titles, card names, headings and status words. This keeps it gone,
// and keeps the switch remembered — the browser test (batch17-…e2e.ts) proves that pressing தமிழ் shows Tamil only.
describe('one language at a time (OB-855 · D-067)', () => {
  const APP = read('app.js');
  const CSS = readFileSync('packages/ui/web/sre-foundation.css', 'utf8');
  it('the menu draws no second line in the other language', () => {
    expect(CHROME).not.toMatch(/dataset\.twin|sre-twin/);
    expect(CSS).not.toMatch(/attr\(data-twin\)|\.sre-twin/);
  });
  it('Today writes no word in the other language beside the reader\'s', () => {
    expect(APP).not.toMatch(/lang === 'ta' \? 'en' : 'ta'/);
    expect(APP).not.toMatch(/twinLabel|who-twin/);
    expect(read('index.html')).not.toMatch(/who-twin|\/ இன்று/);
  });
  it('the switch is remembered on the device — only a person\'s own press — and applied by pressing the page\'s own switch', () => {
    expect(CHROME).toMatch(/const LANG_KEY = 'sre\.lang';/);
    expect(CHROME).toMatch(/if \(!e\.isTrusted \|\| !\(e\.target instanceof Element\) \|\| e\.target\.closest\('#lang'\) === null\) return;/);
    expect(CHROME).toMatch(/if \(toggle && !toggle\.disabled\) toggle\.click\(\);/);
    const update = readFileSync('packages/ui/web/sre-update.js', 'utf8');
    expect(update).toMatch(/sre\.lang\.screen\./);
    expect(update).toMatch(/!e\.isTrusted/);
  });
  it('a part the store computer writes in both languages shows only the page\'s one language', () => {
    expect(CSS).toMatch(/html:not\(\[lang="ta"\]\) \[data-one-lang="ta"\], html\[lang="ta"\] \[data-one-lang="en"\] \{ display: none !important; \}/);
  });
  it('tripwire — the twin detector sees batch 12\'s line', () => {
    expect("link.dataset.twin = other; link.classList.add('sre-twin');").toMatch(/dataset\.twin|sre-twin/);
  });
});
