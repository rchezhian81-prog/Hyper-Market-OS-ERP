// The socket every screen is served from — ADR-0004, §31, P-01.
//
// Every screen in this product reads a global at boot (`window.managerData` and its siblings) and
// nothing ever set one. They were built to be told the truth by something, and this is the
// something.
//
// ── Loopback, exactly as the lane socket is, and for a harder reason ────────
//
// This binds to `127.0.0.1`. **The bind address is the entire security control**, and here it is
// carrying more than the lane socket does: the manager's payload names today's exceptions, the
// owner's carries the day's takings and margin, and the customer's carries the price list. Bound
// to the shop network, any phone on the wifi could read the day's takings by opening a URL.
//
// A token would be theatre for the same reason it is on the lane socket: whoever can reach loopback
// is already running code on this machine.
//
// ── Why the payload is injected rather than fetched ─────────────────────────
//
// Each shell loads its bundle as a module, and the bundle reads its global while it evaluates. A
// screen that fetched its data afterwards would render once with nothing — and "nothing" on these
// screens means *not known*, so every screen would flash "this box has told me nothing" before
// correcting itself. On the manager's screen that flash says the day cannot be closed.
//
// So the box serves the shell with the payload already in it, at a marked point above the bundle
// script. The marker is explicit and greppable rather than a guessed position in the file, and a
// guardrail checks every shell still carries one.

import { periodFromUrl } from './report-period';
import { createServer, type Server, type ServerResponse, type IncomingMessage } from 'node:http';
import { allowedHostNames, hostAllowed, NOT_THIS_COMPUTER } from './host-allow-list';
import { readableAddress, UNREADABLE_ADDRESS } from './request-address';
import { readFile } from 'node:fs/promises';
import { join, normalize } from 'node:path';
import { GLOBAL_FOR, SCREENS, payloadFor, catalogueFreshness, screenBrand, catalogueForViewer, posReceiptTemplate, posLanePayload, posRefundPolicyPayload, type ScreenInput, type ScreenName } from './screen-data';
import { packTimeZone } from './shop-zone'; // OB-606
import { wallClockIn } from '../../../packages/calendar/src/trading-day'; // Round A: the copy's time in the shop's clock
import { navigationPayload, type NavigationPayload, asSignedInPerson, permissionsOf } from './screen-navigation';
import { directoryPayload } from './screen-directory'; // U2: who and where, from the signed pack
import { ERP_NAVIGATION, permissionsOpening } from '../../../apps/web-erp/src/navigation';
import {
  SIGN_OUT_BAR, notAllowedPage, officeCookie, officeTokenOf, readSignInForm, safeNext, signInPage, signedInGlobals,
  OWN_SCREENS, ownScreenCallAllowed,
  type OfficeCheck, type OfficeSignIn, type OfficePersonCheck, type OfficeScope,
} from './office-sign-in';
import { asPhoneHolder } from './handheld-sign-in';
import { isHandheldSource } from '../../../packages/sync/src/device-relay';
import type { EveningCheckBox } from './evening-check-box';
import { counterLabelFor, readCounterLabelRequest } from './store-work';
import { TILL_SHELL_SCREENS, CUSTOMER_FACING_SCREENS, customerFacingGlobals } from './self-checkout-screens'; // OB-288 P6
import { HEAD_OFFICE_PAGE_SHELLS, isHeadOfficeCall, isHeadOfficePage } from './head-office-pages'; // OB-380
import { HEAD_OFFICE_CALL_MAX_BYTES, headOfficeCallRefusal, headOfficeSignInPage, type HeadOfficeCallRefusal, type HeadOfficeLink } from './head-office-link'; // OB-388
import { OFFICE_SESSION_MINUTES, rolesAtThisStore, FRONT_DOOR, tillOnlyPage, SIGN_IN_FONTS_PATH } from './office-sign-in';
import { signInFontFile, SIGN_IN_FONT_HEADERS } from '../../../packages/ui/src/sign-in-style';
import { bodyAsTheApiReadsIt, officeCallKey, sealOfficeCall } from '../../../packages/identity/src/office-call-seal'; // audit C-1 · ADR-0033 am. 3
import { peopleFrom } from './screen-navigation';
import { HANDHELD_SEAL_PATHS, handheldSealPage, handheldSealPanel, type HandheldSealSource } from './handheld-seal'; // OB-424
import { ABOUT_PATH, aboutPage, type AboutFacts } from './about-page'; // CR-01 step 2d (OI-03)
import { OWNER_ROLE, UPDATE_PATHS, openShiftsAnswer, requestGoBack, requestLoginRenewal, requestUpdate, updatePage, type UpdateDeps, type UpdateProgressView } from './update-page'; // CR-01 step 3c/3d (OI-05) · D-172 going back
import { LICENCE_PATHS, LICENCE_POST_MAX_BYTES, licenceNotice, licencePage, requestLicenceLoad, withLicenceNotice, type LicenceDeps } from './licence-page'; // CR-01 step 5 (OI-10)
import { PRIVILEGE_BODY_MAX_BYTES, PRIVILEGE_PATHS, officeUsersView, privilegeAct, privilegeDoorOf, type PrivilegeDeps } from './office-privilege'; // CR-01 step 4a/4b-1 (OI-06 · ADR-0033)
import {
  REMOTE_DECIDE_REFUSED_KINDS, REMOTE_DOOR_HOST, REMOTE_SCREENS, REMOTE_WORDS, allowedRemotely, remotePathOf, remotePersonOf, remoteRefusalJson, remoteRefusalPage,
  type RemoteAccess, type RemoteLinkView, type RemotePerson, type RemoteRefusal,
} from './remote-door'; // OB-840 · ADR-0035

/**
 * OB-263: the evening check's doors on the migration screen — the only other writes this socket takes. Each is for the
 * person signed in with their own PIN (OB-259), from a page this box served, as JSON; the box decides the rest.
 */
export const EVENING_CHECK_PATHS = Object.freeze({
  day: '/migration/evening-check/day',
  mapping: '/migration/evening-check/mapping',
  load: '/migration/evening-check/load',
  reasons: '/migration/evening-check/reasons',
  sign: '/migration/evening-check/sign',
});
/** The two files of a day, with their JSON quoting, fit inside this; anything larger is refused unread. */
export const EVENING_CHECK_LOAD_MAX_BYTES = 12 * 1024 * 1024;

/**
 * OB-288 lane 2 · M11-FR-03 ("labelling/packing works at the counter offline"): the production screen's counter-label door.
 * The box renders the label from what IT holds — the run (head office's board, or a run captured on this screen), the
 * recipe's shelf life, the catalogue's name and price, the shop's barcode rule — and refuses, by name, anything it cannot
 * vouch for. It records nothing and asks head office nothing, so it works with the cable out.
 */
export const PRODUCTION_LABEL_PATH = '/production/label';
/**
 * U5 (7 Nov 2026 · UI/UX gap audit G5 · P-01): the store computer's own signed catalogue for the office pages' product
 * picker when head office cannot be reached — the same products the till sells from, by name, code or barcode, with
 * the pack's version so the sheet can say how old the copy is. Read only; nothing personal; nothing invented: a box whose
 * pack holds no catalogue answers `known: false`.
 */
export const DIRECTORY_PRODUCTS_PATH = '/directory/products';
const DIRECTORY_PRODUCTS_MAX = 5000;
export function directoryProducts(pack: ScreenInput['pack'], query: string, limit: number): { readonly known: boolean; readonly version: number; readonly receivedAt: string | null; readonly count: number; readonly products: readonly { readonly id: string; readonly name: string; readonly nameTa?: string; readonly code?: string; readonly barcodes: readonly string[] }[] } {
  // the till's slice when the box holds it (names in both languages, barcodes); else the master records an office box
  // holds (M03) with the warehouse's barcode register beside them; else nothing — said, never a thin list as if whole
  const skuOf = new Map<string, string>();
  if (pack.productMaster.known) for (const m of pack.productMaster.value) if (typeof m?.productId === 'string' && typeof m.sku === 'string' && m.sku !== '') skuOf.set(m.productId, m.sku);
  const barcodesOf = new Map<string, string[]>();
  if (pack.warehouse.known) for (const b of pack.warehouse.value?.barcodes ?? []) if (typeof b?.productId === 'string' && typeof b.barcode === 'string') barcodesOf.set(b.productId, [...(barcodesOf.get(b.productId) ?? []), b.barcode]);
  const source: readonly { readonly productId: string; readonly name: string; readonly nameTa?: string; readonly barcodes?: readonly string[] }[] =
    pack.products.known ? pack.products.value : pack.productMaster.known ? pack.productMaster.value : [];
  if (!pack.products.known && !pack.productMaster.known) return { known: false, version: pack.version, receivedAt: pack.receivedAt, count: 0, products: [] };
  const words = query.trim().toLowerCase().split(/\s+/).filter((w) => w !== '');
  const rows = source
    .filter((p) => typeof p?.productId === 'string' && typeof p.name === 'string')
    .map((p) => ({ id: p.productId, name: p.name, ...(typeof p.nameTa === 'string' && p.nameTa !== '' ? { nameTa: p.nameTa } : {}), ...(skuOf.has(p.productId) ? { code: skuOf.get(p.productId)! } : {}), barcodes: [...new Set([...(Array.isArray(p.barcodes) ? p.barcodes.filter((b) => typeof b === 'string') : []), ...(barcodesOf.get(p.productId) ?? [])])] }))
    .filter((r) => words.length === 0 || words.every((w) => `${r.name} ${r.nameTa ?? ''} ${r.code ?? ''} ${r.id} ${r.barcodes.join(' ')}`.toLowerCase().includes(w)));
  const n = Math.max(1, Math.min(DIRECTORY_PRODUCTS_MAX, Number.isFinite(limit) ? Math.floor(limit) : 500));
  return { known: true, version: pack.version, receivedAt: pack.receivedAt, count: rows.length, products: rows.slice(0, n) };
}

/**
 * The address this listens on unless told otherwise — loopback, so on a shop PC nothing on the shop network
 * can read the day's takings. Named so a test can assert on it. The ONE reason to widen it is a container
 * on a private compose network with the public reverse proxy in front (ADR-0018): `EDGE_SCREEN_HOST` names
 * the address explicitly, the boot log says so out loud, and no host port is ever published for it.
 */
/** Audit 27 Nov 2026 item 4: the words when a request could not be answered because of a problem on this box. */
export const SCREEN_REQUEST_FAILED = 'This page could not be answered because of a problem on this store computer. Check whether what you did went through before doing it again, and tell the manager if it keeps happening.';
export const SCREEN_HOST = '127.0.0.1';

/** The marker each shell carries where its payload belongs. */
export const DATA_MARKER = '<!--SCREEN-DATA-->';

/**
 * Where each screen's shell lives.
 *
 * `dir` is the folder under `apps/`; `file` is the page served for the bare route. They are
 * separate because **two screens can share one app**: the manager and the buyer are both `web-erp`
 * and both load `web-erp.bundle.js`, but they are different jobs for different people, so they get
 * different pages rather than one page with a mode switch on it (P-07). One build, two shells.
 */
export interface AppShell {
  readonly dir: string;
  readonly file: string;
}

export const APP_SHELL: Readonly<Record<ScreenName, AppShell>> = Object.freeze({
  pos: { dir: 'pos', file: 'index.html' },
  manager: { dir: 'web-erp', file: 'index.html' },
  owner: { dir: 'owner-app', file: 'index.html' },
  picker: { dir: 'picker-app', file: 'index.html' },
  driver: { dir: 'delivery-app', file: 'index.html' },
  customer: { dir: 'customer-app', file: 'index.html' },
  buying: { dir: 'web-erp', file: 'buying.html' },
  catalogue: { dir: 'web-erp', file: 'catalogue.html' },
  merchandising: { dir: 'web-erp', file: 'merchandising.html' },
  reporting: { dir: 'web-erp', file: 'reporting.html' },
  service: { dir: 'web-erp', file: 'service.html' },
  expiry: { dir: 'web-erp', file: 'expiry.html' },
  finance: { dir: 'web-erp', file: 'finance.html' },
  'gst-reconciliation': { dir: 'web-erp', file: 'gst-reconciliation.html' },
  'category-policy': { dir: 'web-erp', file: 'category-policy.html' },
  'gst-returns': { dir: 'web-erp', file: 'gst-returns.html' },
  waste: { dir: 'web-erp', file: 'waste.html' },
  'write-off-capture': { dir: 'web-erp', file: 'write-off-capture.html' },
  counts: { dir: 'web-erp', file: 'counts.html' },
  fleet: { dir: 'web-erp', file: 'fleet.html' },
  'product-publish-review': { dir: 'web-erp', file: 'product-publish-review.html' },
  'data-quality': { dir: 'web-erp', file: 'data-quality.html' },
  'operations': { dir: 'web-erp', file: 'operations.html' },
  'loss-prevention': { dir: 'web-erp', file: 'loss-prevention.html' },
  'substitution-exceptions': { dir: 'web-erp', file: 'substitution-exceptions.html' },
  'day-book': { dir: 'web-erp', file: 'day-book.html' },
  'document-templates': { dir: 'web-erp', file: 'document-templates.html' },
  'return-governance': { dir: 'web-erp', file: 'return-governance.html' },
  'cash-office': { dir: 'web-erp', file: 'cash-office.html' },
  'risk-acceptance': { dir: 'web-erp', file: 'risk-acceptance.html' },
  'day-reopen': { dir: 'web-erp', file: 'day-reopen.html' },
  'stock-health': { dir: 'web-erp', file: 'stock-health.html' },
  'stored-value': { dir: 'web-erp', file: 'stored-value.html' },
  'integration-health': { dir: 'web-erp', file: 'integration-health.html' },
  'goods-receipt': { dir: 'web-erp', file: 'goods-receipt.html' },
  suppliers: { dir: 'web-erp', file: 'suppliers.html' },
  indents: { dir: 'web-erp', file: 'indents.html' },
  unsellable: { dir: 'web-erp', file: 'unsellable.html' },
  'data-io': { dir: 'web-erp', file: 'data-io.html' },
  'workforce': { dir: 'web-erp', file: 'workforce.html' },
  ess: { dir: 'web-erp', file: 'ess.html' },
  rostering: { dir: 'web-erp', file: 'rostering.html' },
  checklist: { dir: 'web-erp', file: 'checklist.html' },
  production: { dir: 'web-erp', file: 'production.html' },
  facilities: { dir: 'web-erp', file: 'facilities.html' },
  admin: { dir: 'web-erp', file: 'admin.html' },
  ai: { dir: 'web-erp', file: 'ai.html' },
  migration: { dir: 'web-erp', file: 'migration.html' },
  warehouse: { dir: 'warehouse-app', file: 'index.html' },
  'warehouse-supervisor': { dir: 'web-erp', file: 'warehouse.html' },
  approvals: { dir: 'web-erp', file: 'approvals.html' },
  'held-returns': { dir: 'web-erp', file: 'held-returns.html' },
  'recall-trace': { dir: 'web-erp', file: 'recall-trace.html' }, // OB-288 integration follow-up
  help: { dir: 'web-erp', file: 'help.html' }, // OB-288 LP/workforce package (M25-FR-04)
  'service-desk': { dir: 'web-erp', file: 'service-desk.html' },
  'ai-drafts': { dir: 'web-erp', file: 'ai-drafts.html' },
  // OB-288 P6 (R8-3 · D14-FR-02): the self-checkout lane and the price kiosk, each its own app.
  'self-checkout': { dir: 'self-checkout', file: 'index.html' },
  'price-kiosk': { dir: 'price-kiosk', file: 'index.html' },
  // OB-380 (26 Oct 2026): the office pages head office answers, each its own web-erp page (head-office-pages.ts).
  ...HEAD_OFFICE_PAGE_SHELLS,
});

export interface ScreenServer {
  readonly port: number;
  /** The address the socket is bound to (`SCREEN_HOST` unless a deployment named another). */
  readonly host: string;
  /** OB-840 · ADR-0035: the remote door's port on this PC's loopback, when it is open. */
  readonly remotePort?: number;
  stop(): Promise<void>;
}

const TYPES: Readonly<Record<string, string>> = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  // The one shared stylesheet every screen links (Stage G slice 1). A browser in standards mode refuses a
  // stylesheet served as anything but text/css, so the type is named here rather than sniffed.
  '.css': 'text/css; charset=utf-8',
  // OB-728: the self-hosted faces every screen carries (fonts/*.woff2), named so no browser second-guesses them.
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
});

/**
 * Escape a payload for embedding in a `<script>` element.
 *
 * `</script>` inside a JSON string ends the element early and everything after it becomes markup.
 * That is not a theoretical worry here: a product name is customer-visible text that came from a
 * spreadsheet somebody typed, and it reaches this payload verbatim. Escaping `<` is sufficient and
 * leaves the JSON valid.
 */
export function embed(payload: unknown): string {
  return JSON.stringify(payload).replace(/</g, '\\u003c');
}

/**
 * Put a screen's payload into its shell at the marked point.
 *
 * `extra` globals ride the same script and are injected on EVERY screen, even one whose own payload
 * is `null` — the pack-age badge (SYNC-01) belongs on a screen that has nothing else to show just as
 * much as on one that does. When there is nothing at all to inject, the marker is left untouched and
 * the shell handles being told nothing.
 */
export function injectPayload(
  html: string, global: string, payload: unknown, extra: Readonly<Record<string, unknown>> = {},
): string {
  // Each global in its OWN <script> tag, so a reader (a shell, or a test) can pull one out without
  // the others in the way — the same one-tag shape the screen global has always had.
  const tags: string[] = [];
  if (payload !== null) tags.push(`<script>window.${global} = ${embed(payload)};</script>`);
  for (const [name, value] of Object.entries(extra)) tags.push(`<script>window.${name} = ${embed(value)};</script>`);
  if (tags.length === 0) return html; // nothing to say; the shell already handles being told nothing
  return html.replace(DATA_MARKER, tags.join(''));
}

const send = (res: ServerResponse, status: number, type: string, body: string | Buffer): void => {
  res.writeHead(status, {
    'content-type': type,
    'content-length': String(Buffer.byteLength(body)),
    // Nothing may frame these screens or read them from another origin.
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cache-control': 'no-store',
  });
  res.end(body);
};

/**
 * `/manager/app.js` → `{ screen: 'manager', file: 'app.js' }`, or null if it is not a screen path.
 *
 * A bare route resolves to that screen's own shell, which is **not** always `index.html` — the
 * buyer's page shares the manager's app folder and would otherwise silently serve the manager's
 * screen to somebody who asked for the buyer's.
 */
export function routeOf(url: string): { readonly screen: ScreenName; readonly file: string } | null {
  const [path] = url.split('?');
  const parts = (path ?? '').split('/').filter((p) => p !== '');
  const name = parts[0];
  if (name === undefined || !(SCREENS as readonly string[]).includes(name)) return null;
  const screen = name as ScreenName;
  const file = parts.slice(1).join('/');
  return { screen, file: file === '' ? APP_SHELL[screen].file : file };
}

/**
 * `/pos` must become `/pos/` before anything else happens.
 *
 * **Without the trailing slash every relative URL in the page resolves one level too high.** The
 * shell asks for `./pos.bundle.js`; from `/pos` a browser resolves that against `/`, asks this box
 * for `/pos.bundle.js`, and gets a 404 — so the page opens with no bundle, no view and no service
 * worker registered, which is a blank screen with nothing anywhere saying why. Served happily and
 * broken, which is the worst of the three possible outcomes.
 *
 * Returns the location to redirect to, or `null` when the path is already fine.
 */
/**
 * Menu aliases (P-07): nav paths that are NOT their own screen but open an existing one on a tab.
 *
 * "Products", "Pricing" and "Promotions" are three menu items (navigation.ts) for the ONE built and
 * browser-verified "Products and prices" screen (`catalogue`, M03/M05 — its tabs are items/price/promo).
 * Rather than duplicate that tested screen three times, each menu item opens it on the right tab, so the
 * menu never offers a dead link the box would 404. The catalogue shell reads `?tab=` and shows that tab.
 */
export const SCREEN_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  products: '/catalogue/',
  pricing: '/catalogue/?tab=price',
  promotions: '/catalogue/?tab=promo',
});

/** D-207: the address a menu alias really opens (`/pricing` → `/catalogue/?tab=price`), or undefined for any other path. */
export function aliasTargetOf(path: string): string | undefined {
  const parts = path.split('?')[0]!.split('/').filter((p) => p !== '');
  return parts.length === 1 ? SCREEN_ALIASES[parts[0]!] : undefined;
}

export function redirectFor(url: string): string | null {
  const [path, query] = url.split('?');
  const parts = (path ?? '').split('/').filter((p) => p !== '');
  if (parts.length !== 1) return null;
  const name = parts[0]!;
  // A menu alias opens its target screen on the right tab (/pricing → /catalogue/?tab=price). Checked
  // before the trailing-slash rule so both /pricing and /pricing/ land there without a redirect loop.
  const alias = SCREEN_ALIASES[name];
  if (alias !== undefined) return alias;
  if (!(SCREENS as readonly string[]).includes(name)) return null;
  if ((path ?? '').endsWith('/')) return null;
  return `/${name}/${query === undefined ? '' : `?${query}`}`;
}

/** Which screen a menu path opens on this box — through its redirects — or null when it opens nothing here. */
/**
 * The public prefix this box is mounted under, when a front says so (`X-Forwarded-Prefix: /store` — the hosted demo's
 * relay, ADR-0016). A page's menu is drawn with the box's own paths; through such a front the browser must be sent to
 * `/store/counts/`, not `/counts/`, so the prefix is put on every link the menu offers (RL-2, 4 Oct 2026). Only a plain
 * absolute path segment counts — nothing with a scheme, a host, a query, a dot or a second slash — and an absent or
 * malformed header means no prefix, exactly as in a store.
 */
/** The person the relay says signed in — one plain id, or null for anything else (absent, several, odd characters). */
export function forwardedUser(header: string | string[] | undefined): string | null {
  if (typeof header !== 'string') return null;
  const id = header.trim();
  return /^[A-Za-z0-9][A-Za-z0-9._@-]{0,127}$/.test(id) ? id : null;
}

export function forwardedPrefix(header: string | string[] | undefined): string {
  const raw = Array.isArray(header) ? header[0] : header;
  if (raw === undefined) return '';
  const value = raw.trim().replace(/\/+$/, '');
  return /^\/[a-z0-9-]+$/.test(value) ? value : '';
}

/**
 * U6 · OB-701 (owner, 7 Nov 2026, decision 4 = B): the office pages the owner's phone LINKS to — the audit trail, the store
 * computers' health and the side-by-side compare — under the public prefix when the box is served behind the front. The
 * phone never carries a copy of those pages; it opens the office's own, where the office's rights apply.
 */
export function officeLinksFor(prefix: string): { readonly auditLog: string; readonly storeComputers: string; readonly compare: string } {
  return { auditLog: `${prefix}/audit-log`, storeComputers: `${prefix}/store-computers`, compare: `${prefix}/branch-compare` };
}

/** The menu with every link under the public prefix; untouched when there is none. */
export function withPublicPrefix(navigation: NavigationPayload, prefix: string): NavigationPayload {
  if (prefix === '') return navigation;
  const simpleShop = navigation.simpleShop === undefined ? {} // OB-972: the note's Settings link, under the same prefix
    : { simpleShop: { ...navigation.simpleShop, settingsPath: navigation.simpleShop.settingsPath === null ? null : `${prefix}${navigation.simpleShop.settingsPath}` } };
  return { ...navigation, groups: navigation.groups.map((g) => ({ ...g, items: g.items.map((item) => ({ ...item, path: `${prefix}${item.path}` })) })), ...simpleShop };
}

export function screenOfPath(path: string): ScreenName | null {
  const target = redirectFor(path) ?? path;
  const route = routeOf(target);
  // Only a screen's own door counts: `/admin/users` would name the admin screen and a file that does not exist.
  if (route === null || route.file !== APP_SHELL[route.screen].file) return null;
  return route.screen;
}

/**
 * Refuse anything that tries to climb out of the screen's own folder.
 *
 * `..%2f..%2fetc%2fpasswd` is the oldest request in the book and this server reads files from disk
 * by name. Normalised first, then checked — checking the raw string first is how `..%2f` gets past,
 * because it is not `..` until it has been decoded.
 */
export function safeFile(file: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(file);
  } catch {
    return null;
  }
  const clean = normalize(decoded);
  if (clean.startsWith('..') || clean.startsWith('/') || clean.includes('\0')) return null;
  return clean;
}

/**
 * Round A (screen gap audit 31 Oct 2026 · P-08): how old this box's copy of head office's store setup is — the time head
 * office's setup reached this box (in the shop's own clock) and its age in whole minutes. `null` when this box has no setup
 * from head office at all (the pages then say they were not told, section by section).
 */
export function storeCopyOf(snap: Pick<ScreenInput, 'pack' | 'now'>): { readonly receivedAt: string; readonly shownAt: string; readonly ageMinutes: number } | null {
  const at = snap.pack.receivedAt;
  if (at === null || Number.isNaN(Date.parse(at)) || Number.isNaN(Date.parse(snap.now))) return null;
  return { receivedAt: at, shownAt: wallClockIn(at, packTimeZone(snap.pack)).replace('T', ' '), ageMinutes: Math.max(0, Math.floor((Date.parse(snap.now) - Date.parse(at)) / 60_000)) };
}

/** The screens that stay open with no office sign-in: the till alone — its cashier signs in at the till itself. */
export const OPEN_SCREENS: readonly ScreenName[] = Object.freeze(['pos', ...CUSTOMER_FACING_SCREENS]);

/** The permission a screen's own menu item asks for (apps/web-erp/src/navigation.ts), or null when no item opens it. */
export function permissionForScreen(screen: ScreenName): string | null {
  const item = ERP_NAVIGATION.find((i) => screenOfPath(i.path.split('?')[0] ?? i.path) === screen);
  return item === undefined ? null : item.requires;
}

/**
 * R10-A · OB-543: every word that opens a screen — its menu item's `requires` and any narrower `alsoOpenedWith` (the
 * accountant's `inventory.goodsreceipt.read` for the goods-receipt screen) — or null when no item opens it.
 */
export function permissionsForScreen(screen: ScreenName): readonly string[] | null {
  // U0 (UI/UX gap audit, 1 Nov 2026): EVERY item that opens this screen — a screen with several menu doors (the Admin
  // screen's tabs, the catalogue's Products / Pricing / Promotions) was gated on its first item's word alone, so the
  // menu offered "Pricing" to a pricing-only person and "Audit log" to the accountant, and the box refused the link.
  const items = ERP_NAVIGATION.filter((i) => screenOfPath(i.path.split('?')[0] ?? i.path) === screen);
  return items.length === 0 ? null : [...new Set(items.flatMap((i) => permissionsOpening(i)))];
}

/** The person holds a word that opens this screen (or no menu item gates it). */
function mayOpenScreen(screen: ScreenName, held: readonly string[] | null): boolean {
  const needs = permissionsForScreen(screen);
  return needs === null || needs.some((p) => (held ?? []).includes(p));
}

/** The office gate the screen socket asks (OB-259): edge/store-edge/src/office-sign-in.ts `OfficeSessions`. */
export interface OfficeGate {
  signIn(input: { readonly staffId: string; readonly pin: string }): Promise<OfficeSignIn>;
  check(token: string | undefined): Promise<OfficeCheck>;
  signOut(token: string | undefined): Promise<boolean>;
  /** OB-942: the sign-in and what it opens (the whole office, or a cashier's own four screens). Absent = whole-office only. */
  checkPerson?(token: string | undefined): Promise<OfficePersonCheck>;
}

/**
 * OB-942: the sign-in behind this cookie and what it opens. Only the PAGE gate and the two `/v1` carriers ask this; every
 * other office door asks `check`, which an own-screens sign-in never passes.
 */
async function personBehind(gate: OfficeGate, token: string | undefined): Promise<OfficePersonCheck> {
  if (gate.checkPerson !== undefined) return gate.checkPerson(token);
  const c = await gate.check(token);
  return c.ok ? { ...c, scope: 'office' } : c;
}

/** OB-942 · OB-945: a screen an own-screens sign-in (a cashier, a picker, a driver) opens — their own four, and nothing else. */
const opensForScope = (screen: string, scope: OfficeScope): boolean => scope === 'office' || OWN_SCREENS.includes(screen);

/** A person's name from the store setup, or their id when the setup names them not. */
function displayNameIn(pack: ScreenInput['pack'], userId: string): string {
  return (pack.people.known ? peopleFrom(pack.people.value).find((p) => p.userId === userId)?.displayName : undefined) ?? userId;
}

/** Read a request body, up to `limit` bytes; anything longer reads as too long (never buffered whole). */
function readBody(req: IncomingMessage, limit: number): Promise<string | null> {
  return new Promise((resolve) => {
    let size = 0;
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => { size += c.length; if (size <= limit) parts.push(c); });
    req.on('end', () => { resolve(size > limit ? null : Buffer.concat(parts).toString('utf8')); });
    req.on('error', () => { resolve(null); });
  });
}

/** A POST to the office doors comes from a page this box served, never another site (the browser says where from). */
function sameOrigin(req: IncomingMessage): boolean {
  // A browser says where a request comes from (Fetch Metadata). These pages send no referrer, so a form's Origin reads
  // "null" — the browser's own Sec-Fetch-Site is what tells this page from another site's.
  const site = req.headers['sec-fetch-site'];
  if (typeof site === 'string') return site === 'same-origin' || site === 'none';
  const origin = req.headers['origin'];
  if (origin === undefined || origin === 'null') return origin === undefined;
  try { return new URL(origin).host === req.headers['host']; } catch { return false; }
}

/** Batch 17 (D-069): the store computer's own status on the screens' socket (same origin as every office page). */
export const BOX_STATUS_PATH = '/sre-box/sync-status';

export async function startScreenServer(input: {
  readonly port: number;
  /** The address to bind — `SCREEN_HOST` (loopback) unless a deployment names another (see `SCREEN_HOST`). */
  readonly host?: string;
  /**
   * Audit 27 Nov 2026 item 6: names this socket answers besides the loopback names and `host` (`EDGE_ALLOWED_HOSTS` —
   * the hosted copy's public name). A request naming anything else is refused (DNS rebinding). See host-allow-list.ts.
   */
  readonly allowedHosts?: readonly string[];
  /** Where `apps/` lives on this box. */
  readonly appsDir: string;
  /** Called per request, so every screen reload gets the CURRENT day rather than boot-time state. */
  readonly snapshot: () => ScreenInput;
  /**
   * The loopback base of this box's lane write socket, e.g. `http://127.0.0.1:8123` (M14-FR-04).
   * Injected as `window.laneWriteBase` so the manager's screen can POST the day close to the box (the
   * one screen action that writes to the box rather than reading a synced snapshot). Absent when this
   * box serves no lane socket, in which case the screen keeps its local, read-only behaviour.
   */
  readonly laneWriteBase?: string;
  /**
   * Batch 17 (D-069): the box's own sync status, answered on THIS socket too (`GET /sre-box/sync-status`, same origin) so an
   * office page's badge hears the store computer even where the browser cannot reach the till's socket on its other port —
   * and then says plainly that the till's socket is what did not answer. Counts and times only, as on the lane socket; never
   * through the remote door and never behind the hosted front. Absent: the route is not served.
   */
  readonly syncStatus?: () => unknown;
  /** Which LANE this box is (`EDGE_LANE_ID`, SP-4b · F09) — told to the served till so every sale names it. */
  readonly laneId?: string;
  /** B13 (OB-138): the hallmark HUIDs this box has sold — told to the served till with its lane, per request. */
  readonly soldHuids?: () => readonly string[];
  /** OB-252: whether this box takes guest sales only, and who turned it on — told to the served till, per request. */
  readonly guestSalesOnly?: () => { readonly on: boolean; readonly by: 'store_pack' | 'store_computer_setting' | null };
  /**
   * OB-271: whether this box's tills are in REAL TRADING, the shop's legal identity for the tax invoice and the bill's paper
   * — told to the served till with its lane, per request (a later pack may change the identity). Absent: not told (off).
   */
  readonly realTrading?: () => {
    readonly on: boolean; readonly by: 'store_pack' | 'store_computer_setting' | null;
    readonly taxInvoice: { readonly legalName: string; readonly gstin: string; readonly placeOfBusiness: readonly string[] } | null;
    readonly billPaper?: string;
  };
  /**
   * Run the ERP screens as the person the relay's `X-Sre-User` header names (OB-16). ONLY a deployment whose screens
   * are reached solely through a front that authenticates every request and sets this header itself
   * (`infra/compose/nginx.pilot.conf`, behind the sign-in) may turn this on — `EDGE_SCREEN_TRUST_FORWARDED_USER=1`.
   * A store box, whose screens are loopback-only with nobody in front, leaves it off and the header is ignored.
   */
  readonly trustForwardedUser?: boolean;
  /**
   * OB-259: every screen but the till asks for the person's own PIN (`EDGE_OFFICE_SIGN_IN=pin`, which the installer writes).
   * Absent: the screens open as before (a test box, or the hosted copy behind its own sign-in front).
   */
  readonly officeSignIn?: OfficeGate;
  /** OB-263: the evening check kept on this box, and whether it is open (the mirror pilot). Absent: its doors answer 404. */
  readonly eveningCheck?: { readonly box: EveningCheckBox; readonly on: () => boolean };
  /**
   * OB-388 · ADR-0029: the link to head office for the office pages — the person's OWN head-office sign-in (the product's
   * sign-in service, code + PKCE, second step) and each page's `/v1` call carried with THAT person's token. Made once the
   * socket knows its own address (the sign-in returns to it). Absent: the box never answers `/v1` (a lost link, P-08).
   */
  readonly headOffice?: (origin: string) => HeadOfficeLink;
  /**
   * OB-424 · ADR-0030: the "Handheld seal" panel — the public authority certificate the handheld door is locked under, its
   * QR and its short fingerprint code, read per request from the RUNNING door. Served here (the PC's loopback) only, never
   * on the shop network. Absent: the panel's paths answer 404, as on a box with no screens for it.
   */
  readonly handheldSeal?: () => HandheldSealSource;
  /** CR-01 step 2d (OI-03): what the About screen says — the shop's tenant id, the store, the till, the release. */
  readonly about?: () => AboutFacts;
  /**
   * CR-01 step 3c (OI-05 · OB-718 · OB-719): the Software update page (/update/) — the last update check, and the owner's
   * PIN-confirmed request, refused while a till shift is open. Served only with the office PIN sign-in on.
   */
  readonly update?: {
    readonly deps: Omit<UpdateDeps, 'rolesOf'>;
    readonly updaterPending: () => boolean;
    /** CR-01 step 3d: the updater's latest word, and the time of a request still waiting for it. */
    readonly progress?: () => UpdateProgressView | undefined;
    readonly waitingSince?: () => string | undefined;
    /** D-172 · OB-948: what the waiting request asks for — an update or going back. */
    readonly waitingFor?: () => 'update' | 'go-back' | undefined;
  };
  /**
   * CR-01 step 5 (OI-10 · OB-710): the Licence screen (/licence/) — the licence's standing, terms and history, the request
   * to send the seller, and the owner's PIN-confirmed load of a new licence. Its standing also puts a notice on every
   * office page while the licence needs attention. Served only with the office PIN sign-in on. Never read by the till.
   */
  readonly licence?: { readonly deps: Omit<LicenceDeps, 'rolesOf'> };
  /**
   * CR-01 step 4a (OI-06 · ADR-0033 · OB-731 "A"): the office screens' privilege acts — ask for a role, approve one — each
   * confirmed by the person's PIN typed again, sealed with the privilege-seal key and relayed under the store token. Served
   * only with the office PIN sign-in on and NO head-office link (with the link on, the person's own session is used).
   */
  readonly privilege?: PrivilegeDeps;
  /**
   * Audit C-1 / D-1 · OB-773 "1 A" · ADR-0033 amendment 3: the office pages' `/v1` calls on the store PC itself — office PIN
   * sign-in on, NO head-office link, never behind a forwarding front. Each call is sealed for the person signed in by PIN
   * (bound to that one request) with a key derived from the privilege-seal key, and carried to the office API on this PC.
   * Absent: such a call fails as a lost link, as before.
   */
  readonly officeCalls?: {
    /** `privilegeSealKey(BOX_PRIVILEGE_SEAL_KEY)` — the office-call key is derived from it. */
    readonly privilegeKey: Buffer;
    /** The office API (`CLOUD_API_URL`). */
    readonly apiBase: string;
    readonly tenantId: string;
    /** The store this box is (its store setup's branch), or null when it has none yet. */
    readonly branchId: () => string | null;
    readonly fetch?: typeof globalThis.fetch;
    readonly now?: () => number;
  };
  /**
   * OB-840 · ADR-0035 (owner's decision "1A … 5A"): the REMOTE door — a second listener on THIS PC's loopback only, where the
   * encrypted line the store PC dials out to the relay ends. Every request must carry the relay's identity token (checked
   * against the key pinned at setup, with the second factor), be from a person on the remote-allowed list, and ask for Today,
   * the reports or the approvals (or their calls). It then runs exactly as in the store, as that person; each office call is
   * sealed with the mark 'remote'. Needs the office PIN sign-in on and the office calls on this PC (`officeCalls`); refused
   * at start otherwise. Absent: no remote door.
   */
  readonly remoteDoor?: {
    readonly port: number;
    /** The pins `remote-access setup` wrote — read per request, so a new setup applies without a restart. */
    readonly access: () => { readonly ok: true; readonly access: RemoteAccess } | { readonly ok: false; readonly problem: string };
    /** Append one record to the door's own append-only log (who, what, the answer). Never a token. */
    readonly record: (entry: Record<string, unknown>) => Promise<void>;
    readonly now?: () => number;
  };
  /** OB-840 · P-08: the remote link's state in plain words, for Today (`window.sreRemoteLink`). Absent: not said. */
  readonly remoteLink?: () => RemoteLinkView;
}): Promise<ScreenServer> {
  const office = input.officeSignIn;
  let link: HeadOfficeLink | undefined;
  const page = (res: ServerResponse, status: number, html: string, cookie?: string): void => {
    if (cookie !== undefined) res.setHeader('set-cookie', cookie);
    send(res, status, 'text/html; charset=utf-8', html);
  };
  const json = (res: ServerResponse, status: number, body: unknown): void => send(res, status, 'application/json; charset=utf-8', JSON.stringify(body));
  /**
   * WHO is at the evening check: the person signed in with their own PIN (OB-259), or — on the hosted copy only — the
   * person the front's sign-in named. Never a name in the request. They must hold the migration screen's own permission.
   */
  const eveningPerson = async (req: IncomingMessage): Promise<{ readonly userId: string; readonly via: string } | { readonly status: number; readonly refusedBecause: string; readonly detail: string }> => {
    const snap = input.snapshot();
    let person: { userId: string; via: string } | null = null;
    if (office !== undefined) {
      const session = await office.check(officeTokenOf(req.headers['cookie']));
      if (!session.ok) return { status: 401, refusedBecause: session.refusedBecause, detail: 'Your office sign-in has ended. Enter your PIN again (open the migration screen again).' };
      person = { userId: session.userId, via: 'office_pin' };
    } else if (input.trustForwardedUser === true) {
      const user = forwardedUser(req.headers['x-sre-user']);
      if (user !== null) person = { userId: user, via: 'verified_sign_in' };
    }
    if (person === null) {
      return { status: 403, refusedBecause: 'no_sign_in', detail: 'This store computer does not ask for a PIN on its office screens, so it cannot tell who is loading the evening check. Nothing was saved. Turn the office PIN on (owner guide Part 26e).' };
    }
    const needs = permissionForScreen('migration');
    if (needs !== null && !(permissionsOf(person.userId, snap.pack) ?? []).includes(needs)) {
      return { status: 403, refusedBecause: 'not_allowed', detail: `${person.userId} may not open the migration screen. Nothing was saved.` };
    }
    return person;
  };
  const eveningDoor = async (req: IncomingMessage, res: ServerResponse, path: string): Promise<void> => {
    const ec = input.eveningCheck;
    if (ec === undefined || !ec.on()) { req.resume(); json(res, 404, { ok: false, refusedBecause: 'not_in_the_mirror_pilot', detail: 'The evening check from the old system\'s files is for the mirror pilot, and this store computer is not set for it.' }); return; }
    const isRead = path === EVENING_CHECK_PATHS.day;
    if (isRead ? req.method !== 'GET' : req.method !== 'POST') { req.resume(); json(res, 405, { ok: false, refusedBecause: 'wrong_method', detail: isRead ? 'read with GET' : 'send with POST' }); return; }
    if (!isRead) {
      if (!sameOrigin(req)) { req.resume(); json(res, 403, { ok: false, refusedBecause: 'not_from_this_screen', detail: 'refused: not from a page this store computer served' }); return; }
      if (!/^application\/json\b/.test(String(req.headers['content-type'] ?? ''))) { req.resume(); json(res, 415, { ok: false, refusedBecause: 'not_json', detail: 'send JSON' }); return; }
    }
    const person = await eveningPerson(req);
    if ('status' in person) { req.resume(); json(res, person.status, { ok: false, refusedBecause: person.refusedBecause, detail: person.detail }); return; }
    if (isRead) {
      const date = new URL(req.url ?? '', 'http://screens').searchParams.get('date') ?? '';
      json(res, 200, {
        ok: true, mappings: ec.box.mappings(), days: ec.box.days(),
        ...(/^\d{4}-\d{2}-\d{2}$/.test(date) ? { day: await ec.box.day(date) } : {}),
      });
      return;
    }
    const raw = await readBody(req, path === EVENING_CHECK_PATHS.load ? EVENING_CHECK_LOAD_MAX_BYTES : 256 * 1024);
    if (raw === null) { json(res, 413, { ok: false, refusedBecause: 'too_large', detail: 'The files are too large to be one day\'s reports. Nothing was saved.' }); return; }
    let body: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw) as unknown;
      body = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch { json(res, 400, { ok: false, refusedBecause: 'not_readable', detail: 'The request could not be read. Nothing was saved.' }); return; }
    const at = new Date().toISOString();
    const who = { by: person.userId, via: person.via, at };
    const box = ec.box;
    const out = path === EVENING_CHECK_PATHS.mapping ? await box.setMapping({ report: body['report'], mapping: body['mapping'], header: body['header'], ...who })
      : path === EVENING_CHECK_PATHS.load ? await box.load({ businessDate: body['businessDate'], itemWise: body['itemWise'], billWise: body['billWise'], tolerance: body['tolerance'], ...who })
        : path === EVENING_CHECK_PATHS.reasons ? await box.explain({ businessDate: body['businessDate'], reasons: body['reasons'], ...who })
          : await box.sign({ businessDate: body['businessDate'], statement: body['statement'], ...who });
    json(res, out.ok ? 200 : out.refusedBecause === 'not_the_named_reconciler' || out.refusedBecause === 'nobody_named_to_reconcile' ? 403 : 422, { ...out, mappings: box.mappings(), days: box.days() });
  };
  /**
   * The counter-label door (OB-288 lane 2). From a page this box served, as JSON. With the office PIN on, only a person
   * signed in who may open the production screen; behind the hosted front, the person it signed in. A box serving its
   * screens openly (no PIN, nobody in front) renders for its own production screen, as it serves that screen openly.
   */
  const labelDoor = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== 'POST') { req.resume(); json(res, 405, { ok: false, refusedBecause: 'wrong_method', detail: 'send with POST' }); return; }
    if (!sameOrigin(req)) { req.resume(); json(res, 403, { ok: false, refusedBecause: 'not_from_this_screen', detail: 'refused: not from a page this store computer served' }); return; }
    if (!/^application\/json\b/.test(String(req.headers['content-type'] ?? ''))) { req.resume(); json(res, 415, { ok: false, refusedBecause: 'not_json', detail: 'send JSON' }); return; }
    const snap = input.snapshot();
    let userId: string | null = null;
    if (office !== undefined) {
      const session = await office.check(officeTokenOf(req.headers['cookie']));
      if (!session.ok) { req.resume(); json(res, 401, { ok: false, refusedBecause: session.refusedBecause, detail: 'Your office sign-in has ended. Enter your PIN again (open the production screen again). Nothing was printed.' }); return; }
      userId = session.userId;
    } else if (input.trustForwardedUser === true) {
      userId = forwardedUser(req.headers['x-sre-user']);
      if (userId === null) { req.resume(); json(res, 403, { ok: false, refusedBecause: 'no_sign_in', detail: 'Nobody is signed in on this screen. Nothing was printed.' }); return; }
    }
    if (userId !== null) {
      const needs = permissionForScreen('production');
      if (needs !== null && !(permissionsOf(userId, snap.pack) ?? []).includes(needs)) { req.resume(); json(res, 403, { ok: false, refusedBecause: 'not_allowed', detail: `${userId} may not open the production screen. Nothing was printed.` }); return; }
    }
    const raw = await readBody(req, 16 * 1024);
    let parsed: unknown;
    try { parsed = raw === null ? undefined : JSON.parse(raw) as unknown; } catch { parsed = undefined; }
    const request = readCounterLabelRequest(parsed);
    if (request === undefined) { json(res, 400, { ok: false, refusedBecause: 'not_readable_as_a_label', detail: 'A label needs the run, and for a weighed pack its weight in whole grams. Nothing was printed.' }); return; }
    const label = counterLabelFor(snap, request);
    json(res, label.ok ? 200 : 422, label);
  };
  /**
   * CR-01 step 3c: the Software update page and its one write. Only with the office PIN sign-in on (the person is known by
   * their own PIN); a box serving its screens openly, or behind the hosted front, has no update page at all.
   */
  const updateDoor = async (req: IncomingMessage, res: ServerResponse, path: string, update: NonNullable<typeof input.update>): Promise<void> => {
    // CR-01 step 3d (OB-718): the updater's one question before it stops anything — which tills are open — answered from
    // this box's own till-cash log, on this PC only (never behind a forwarding proxy). Till ids only; no name, no money.
    if (path === UPDATE_PATHS.openShifts) {
      req.resume();
      if (input.trustForwardedUser === true) { send(res, 403, 'text/plain; charset=utf-8', 'answered on the store computer itself only'); return; }
      if (req.method !== 'GET') { send(res, 405, 'text/plain; charset=utf-8', 'this is only read'); return; }
      json(res, 200, openShiftsAnswer(await update.deps.openShifts()));
      return;
    }
    if (office === undefined || input.trustForwardedUser === true) {
      req.resume();
      send(res, 403, 'text/plain; charset=utf-8', 'The software update page needs the office PIN sign-in on this store computer.');
      return;
    }
    const snap = input.snapshot();
    const session = await office.check(officeTokenOf(req.headers['cookie']));
    if (path !== UPDATE_PATHS.request && path !== UPDATE_PATHS.goBack && path !== UPDATE_PATHS.renewLogin) {
      req.resume();
      if (req.method !== 'GET' && req.method !== 'HEAD') { send(res, 405, 'text/plain; charset=utf-8', 'this page is only read; the request is sent from it'); return; }
      if (!session.ok) { page(res, 401, signInPage({ storeName: storeNameNow(), next: UPDATE_PATHS.page, problem: session.refusedBecause }), session.refusedBecause === 'not_signed_in' ? undefined : officeCookie(undefined)); return; }
      const isOwner = (rolesAtThisStore(session.userId, snap.pack) ?? []).includes(OWNER_ROLE);
      page(res, 200, updatePage({
        check: update.deps.check(), isOwner, displayName: displayNameIn(snap.pack, session.userId), openShifts: await update.deps.openShifts(), updaterPending: update.updaterPending(), progress: update.progress?.(), waitingSince: update.waitingSince?.(),
        // D-172 · OB-948: the Go back part — only on a box that knows what can be gone back to.
        ...(update.deps.goBack === undefined ? {} : { goBack: update.deps.goBack(), running: update.deps.running?.() ?? null, waitingFor: update.waitingFor?.() }),
        // OB-959: in licence reduced mode Update is shown as refused; Go back stays offered by the same rules.
        ...(update.deps.licenceAllowsUpdates !== undefined && !update.deps.licenceAllowsUpdates() ? { licenceReduced: true } : {}),
        // D-206 · OB-989: until when the store computer's own login is valid, and "Renew now" for the owner.
        ...(update.deps.login === undefined ? {} : { login: update.deps.login() }),
      }));
      return;
    }
    if (req.method !== 'POST') { req.resume(); json(res, 405, { ok: false, refusedBecause: 'wrong_method', en: 'Send with POST.', ta: '' }); return; }
    if (!sameOrigin(req)) { req.resume(); json(res, 403, { ok: false, refusedBecause: 'not_from_this_screen', en: 'Refused: not from a page this store computer served. Nothing was requested.', ta: '' }); return; }
    if (!/^application\/json\b/.test(String(req.headers['content-type'] ?? ''))) { req.resume(); json(res, 415, { ok: false, refusedBecause: 'not_json', en: 'Send JSON.', ta: '' }); return; }
    const raw = await readBody(req, 4 * 1024);
    let body: { pin?: unknown; version?: unknown } = {};
    try { body = raw === null ? {} : (JSON.parse(raw) as typeof body) ?? {}; } catch { body = {}; }
    const deps = { ...update.deps, rolesOf: (userId: string) => rolesAtThisStore(userId, snap.pack) };
    const who = session.ok ? { userId: session.userId } : null;
    // D-172 · OB-948: going back is the same door, the same rules, its own decision.
    const answer = path === UPDATE_PATHS.goBack ? await requestGoBack(deps, who, body?.pin, body?.version)
      : path === UPDATE_PATHS.renewLogin ? await requestLoginRenewal(deps, who, body?.pin) // D-206 · OB-989
        : await requestUpdate(deps, who, body?.pin);
    const status = answer.ok ? 200
      : answer.refusedBecause === 'not_signed_in' ? 401
        : answer.refusedBecause === 'not_the_owner' || answer.refusedBecause === 'pin_not_confirmed' ? 403
          : answer.refusedBecause === 'not_recorded' ? 503 : 409;
    json(res, status, answer);
  };
  /**
   * CR-01 step 5 (OI-10): the Licence screen, its request download, and the owner's load. Only with the office PIN on (the
   * person is known by their own PIN); a box serving its screens openly, or behind the hosted front, has no licence screen.
   */
  const licenceDoor = async (req: IncomingMessage, res: ServerResponse, path: string, licence: NonNullable<typeof input.licence>): Promise<void> => {
    if (office === undefined || input.trustForwardedUser === true) {
      req.resume();
      send(res, 403, 'text/plain; charset=utf-8', 'The licence screen needs the office PIN sign-in on this store computer.');
      return;
    }
    const snap = input.snapshot();
    const session = await office.check(officeTokenOf(req.headers['cookie']));
    if (path !== LICENCE_PATHS.load) {
      req.resume();
      if (req.method !== 'GET' && req.method !== 'HEAD') { send(res, 405, 'text/plain; charset=utf-8', 'this page is only read; a licence is loaded from it'); return; }
      if (!session.ok) { page(res, 401, signInPage({ storeName: storeNameNow(), next: LICENCE_PATHS.page, problem: session.refusedBecause }), session.refusedBecause === 'not_signed_in' ? undefined : officeCookie(undefined)); return; }
      if (path === LICENCE_PATHS.request) {
        const r = licence.deps.request();
        if (r === undefined) { json(res, 404, { ok: false, en: 'This PC does not know its tenant id, so it cannot write a licence request.' }); return; }
        res.setHeader('content-disposition', 'attachment; filename="licence-request.json"');
        json(res, 200, r);
        return;
      }
      const isOwner = (rolesAtThisStore(session.userId, snap.pack) ?? []).includes(OWNER_ROLE);
      page(res, 200, licencePage({ ...licence.deps.now(), isOwner, displayName: displayNameIn(snap.pack, session.userId) }));
      return;
    }
    if (req.method !== 'POST') { req.resume(); json(res, 405, { ok: false, refusedBecause: 'wrong_method', en: 'Send with POST.', ta: '' }); return; }
    if (!sameOrigin(req)) { req.resume(); json(res, 403, { ok: false, refusedBecause: 'not_from_this_screen', en: 'Refused: not from a page this store computer served. Nothing was loaded.', ta: '' }); return; }
    if (!/^application\/json\b/.test(String(req.headers['content-type'] ?? ''))) { req.resume(); json(res, 415, { ok: false, refusedBecause: 'not_json', en: 'Send JSON.', ta: '' }); return; }
    const raw = await readBody(req, LICENCE_POST_MAX_BYTES);
    if (raw === null) { json(res, 413, { ok: false, refusedBecause: 'too_large', en: 'That file is far too large to be a licence. Nothing was loaded.', ta: 'இந்தக் கோப்பு உரிமமாக இருக்க மிகப் பெரியது.' }); return; }
    let body: { pin?: unknown; licence?: unknown } = {};
    try { const parsed = JSON.parse(raw) as unknown; if (parsed !== null && typeof parsed === 'object') body = parsed as typeof body; } catch { body = {}; }
    const answer = await requestLicenceLoad({ ...licence.deps, rolesOf: (userId) => rolesAtThisStore(userId, snap.pack) }, session.ok ? { userId: session.userId } : null, body.pin, body.licence, new Date().toISOString());
    const status = answer.ok ? 200
      : answer.refusedBecause === 'not_signed_in' ? 401
        : answer.refusedBecause === 'not_the_owner' || answer.refusedBecause === 'pin_not_confirmed' ? 403
          : answer.refusedBecause === 'not_recorded' ? 503 : 422;
    json(res, status, answer);
  };
  /**
   * CR-01 step 4a (ADR-0033): a privilege act from an office page — POST, JSON, from a page this box served, by the person
   * signed in to the office screens, their PIN typed again in the body. The PIN is handed to the till's register and
   * nowhere else. Only on this PC (never behind a forwarding front), only with the office PIN on and the head-office link off.
   */
  const privilegeDoor = async (req: IncomingMessage, res: ServerResponse, door: NonNullable<ReturnType<typeof privilegeDoorOf>>, privilege: PrivilegeDeps): Promise<void> => {
    const no = (status: number, refusedBecause: string, en: string, ta: string): void => { req.resume(); json(res, status, { ok: false, refusedBecause, en, ta }); };
    if (office === undefined || input.trustForwardedUser === true || input.headOffice !== undefined) { no(404, 'not_on_this_computer', 'A privilege change is made here only on the store PC itself, with the office PIN sign-in on. Nothing changed.', 'அனுமதி மாற்றம் கடைக் கணினியில் மட்டுமே, அலுவலக PIN உள்நுழைவுடன் செய்யப்படும். எதுவும் மாற்றப்படவில்லை.'); return; }
    if (req.method !== 'POST') { no(405, 'wrong_method', 'Send with POST. Nothing changed.', 'POST மூலம் அனுப்புங்கள். எதுவும் மாற்றப்படவில்லை.'); return; }
    if (!sameOrigin(req)) { no(403, 'not_from_this_screen', 'Refused: not from a page this store computer served. Nothing changed.', 'மறுக்கப்பட்டது: இந்தக் கணினி வழங்கிய பக்கத்திலிருந்து வரவில்லை. எதுவும் மாற்றப்படவில்லை.'); return; }
    if (!/^application\/json\b/.test(String(req.headers['content-type'] ?? ''))) { no(415, 'not_json', 'Send JSON. Nothing changed.', 'JSON அனுப்புங்கள். எதுவும் மாற்றப்படவில்லை.'); return; }
    const session = await office.check(officeTokenOf(req.headers['cookie']));
    const raw = await readBody(req, PRIVILEGE_BODY_MAX_BYTES);
    if (raw === null) { json(res, 413, { ok: false, refusedBecause: 'too_large', en: 'That is too large to be one privilege change. Nothing changed.', ta: 'இது ஒரு அனுமதி மாற்றத்திற்கு மிகப் பெரியது. எதுவும் மாற்றப்படவில்லை.' }); return; }
    let parsed: { pin?: unknown; request?: unknown } = {};
    try { const v = JSON.parse(raw) as unknown; if (v !== null && typeof v === 'object' && !Array.isArray(v)) parsed = v as typeof parsed; } catch { parsed = {}; }
    const out = await privilegeAct(privilege, door.kind, session.ok ? { userId: session.userId } : null, {
      pin: parsed.pin, request: parsed.request, ...(door.grantId === undefined ? {} : { grantId: door.grantId }),
    });
    json(res, out.status, out.answer);
  };
  /**
   * CR-01 step 4b-1: the Users & roles page's lists, read through the box for the person signed in to the office screens —
   * GET only, the same "only on this PC, office PIN on, head-office link off" rule as the privilege acts. No PIN, no change.
   */
  const usersViewDoor = async (req: IncomingMessage, res: ServerResponse, privilege: PrivilegeDeps): Promise<void> => {
    req.resume();
    if (office === undefined || input.trustForwardedUser === true || input.headOffice !== undefined) { json(res, 404, { ok: false, refusedBecause: 'not_on_this_computer', en: 'These lists are read here only on the store PC itself, with the office PIN sign-in on.', ta: 'இந்தப் பட்டியல்கள் கடைக் கணினியில் மட்டுமே, அலுவலக PIN உள்நுழைவுடன் படிக்கப்படும்.' }); return; }
    if (req.method !== 'GET') { json(res, 405, { ok: false, refusedBecause: 'wrong_method', en: 'Read with GET.', ta: 'GET மூலம் படியுங்கள்.' }); return; }
    const session = await office.check(officeTokenOf(req.headers['cookie']));
    const out = await officeUsersView(privilege, session.ok ? { userId: session.userId } : null);
    json(res, out.status, out.answer);
  };
  /**
   * OB-388 · ADR-0029: a page's `/v1` call, carried to head office with the person's OWN head-office session — never the
   * box's machine credential, never a PIN. Refused here, in head office's own error shape, when there is no head-office
   * session (401), when the office PIN sign-in (if on) has ended (401) or is another person (403), when the person holds no
   * role at this store (403), or when a write did not come from a page this box served (403).
   */
  const carryToHeadOffice = async (req: IncomingMessage, res: ServerResponse, ho: HeadOfficeLink): Promise<void> => {
    const refuse = (status: number, code: HeadOfficeCallRefusal): void => { req.resume(); send(res, status, 'application/json; charset=utf-8', headOfficeCallRefusal(code)); };
    const write = req.method !== 'GET' && req.method !== 'HEAD';
    if (write && !sameOrigin(req)) { refuse(403, 'not_from_this_screen'); return; }
    let pinUser: string | null = null;
    if (office !== undefined) {
      const pin = await personBehind(office, officeTokenOf(req.headers['cookie']));
      if (!pin.ok) { refuse(401, 'office_sign_in_needed'); return; }
      // OB-942: a cashier's own-PIN sign-in carries only their own four screens' calls.
      if (pin.scope === 'own_screens' && !ownScreenCallAllowed(req.method ?? 'GET', (req.url ?? '/').split('?')[0] ?? '/')) { refuse(403, 'not_your_own_screen'); return; }
      pinUser = pin.userId;
    }
    const session = await ho.sessionOf(req);
    if (session === null) { refuse(401, 'head_office_sign_in_needed'); return; }
    if (pinUser !== null && pinUser !== session.userId) { refuse(403, 'not_the_signed_in_person'); return; }
    const roles = rolesAtThisStore(session.userId, input.snapshot().pack);
    if (roles === null || roles.length === 0) { refuse(403, 'not_at_this_store'); return; }
    const body = write ? await readBody(req, HEAD_OFFICE_CALL_MAX_BYTES) : null;
    if (write && body === null) { send(res, 413, 'application/json; charset=utf-8', headOfficeCallRefusal('too_large')); return; }
    if (!write) req.resume();
    await ho.carry(req, res, session, body === null ? null : Buffer.from(body, 'utf8'));
  };

  /**
   * Audit C-1 · ADR-0033 amendment 3: a page's `/v1` call on the store PC, sealed for the person signed in by their own PIN
   * and carried to the office API on this PC. Refused here, in the API's own error shape, when the office sign-in has ended
   * (401), the person holds no role at this store (403), or a write did not come from a page this box served (403). The API
   * then runs the person's own permission, branch, entitlement and step-up checks. A lost API fails as a lost link (P-08).
   */
  const officeCallKeyBytes = input.officeCalls === undefined ? undefined : officeCallKey(input.officeCalls.privilegeKey);
  /** One call to the office API on this PC, sealed for this person (and, through the remote door, marked 'remote'). */
  const sealedOfficeCall = async (oc: NonNullable<typeof input.officeCalls>, who: { readonly userId: string; readonly signedInAt: number; readonly remote?: { readonly amr: readonly string[] } }, call: {
    readonly method: string; readonly url: URL; readonly raw: string | null; readonly idem: string | undefined; readonly contentType: string | undefined;
  }): Promise<Response> => {
    const query: Record<string, string> = {};
    call.url.searchParams.forEach((v, k) => { query[k] = v; });
    const nowMs = (oc.now ?? Date.now)();
    const seal = sealOfficeCall(officeCallKeyBytes!, {
      tenantId: oc.tenantId, userId: who.userId, branchId: oc.branchId(),
      request: { method: call.method, path: call.url.pathname, query, body: bodyAsTheApiReadsIt(call.raw), idempotencyKey: call.idem },
      signedInAt: who.signedInAt, nowMs, ...(who.remote === undefined ? {} : { remote: who.remote }),
    });
    const headers: Record<string, string> = { authorization: `Bearer ${seal}`, accept: 'application/json' };
    if (call.idem !== undefined) headers['idempotency-key'] = call.idem;
    if (call.raw !== null && call.raw !== '') headers['content-type'] = call.contentType ?? 'application/json';
    return (oc.fetch ?? globalThis.fetch)(`${oc.apiBase.replace(/\/+$/, '')}${call.url.pathname}${call.url.search}`, {
      method: call.method, headers, ...(call.raw === null || call.raw === '' ? {} : { body: call.raw }), signal: AbortSignal.timeout(30_000),
    });
  };
  const carryToOfficeApi = async (req: IncomingMessage, res: ServerResponse, oc: NonNullable<typeof input.officeCalls>, gate: OfficeGate | RemotePerson): Promise<void> => {
    const refuse = (status: number, code: HeadOfficeCallRefusal): void => { req.resume(); send(res, status, 'application/json; charset=utf-8', headOfficeCallRefusal(code)); };
    const method = (req.method ?? 'GET').toUpperCase();
    const write = method !== 'GET' && method !== 'HEAD';
    if (write && !sameOrigin(req)) { refuse(403, 'not_from_this_screen'); return; }
    // In the store: the person signed in by PIN. Through the remote door (OB-840): the person the relay's token named.
    let who: { readonly userId: string; readonly signedInAt: number; readonly remote?: { readonly amr: readonly string[] } };
    if ('check' in gate) {
      const pin = await personBehind(gate, officeTokenOf(req.headers['cookie']));
      if (!pin.ok) { refuse(401, 'office_sign_in_needed'); return; }
      // OB-942: a cashier's own-PIN sign-in carries only their own four screens' calls — refused here, before the API.
      if (pin.scope === 'own_screens' && !ownScreenCallAllowed(method, (req.url ?? '/').split('?')[0] ?? '/')) { refuse(403, 'not_your_own_screen'); return; }
      who = { userId: pin.userId, signedInAt: Math.floor(Date.parse(pin.expiresAt) / 1000) - OFFICE_SESSION_MINUTES * 60 };
    } else {
      who = { userId: gate.userId, signedInAt: gate.signedInAt, remote: { amr: gate.amr } };
    }
    const roles = rolesAtThisStore(who.userId, input.snapshot().pack);
    if (roles === null || roles.length === 0) { refuse(403, 'not_at_this_store'); return; }
    const raw = write ? await readBody(req, HEAD_OFFICE_CALL_MAX_BYTES) : null;
    if (write && raw === null) { send(res, 413, 'application/json; charset=utf-8', headOfficeCallRefusal('too_large')); return; }
    if (!write) req.resume();
    let url: URL;
    try { url = new URL(req.url ?? '/', 'http://screen'); } catch { refuse(403, 'not_from_this_screen'); return; }
    const idem = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : undefined;
    const type = req.headers['content-type'];
    let answer: Response;
    try {
      answer = await sealedOfficeCall(oc, who, { method, url, raw, idem, contentType: typeof type === 'string' ? type : undefined });
    } catch {
      req.socket.destroy(); // P-08: the office API did not answer — the page says so in its own words, never a made-up answer
      return;
    }
    const bytes = Buffer.from(await answer.arrayBuffer());
    for (const h of ['content-type', 'content-disposition', 'retry-after', 'x-correlation-id']) { const v = answer.headers.get(h); if (v !== null) res.setHeader(h, v); }
    res.statusCode = answer.status;
    res.end(bytes);
  };

  /**
   * OB-424: the seal panel and its `authority.crt`. Read-only. With the office PIN on, for a person signed in to the office
   * screens (anyone who sets up a handheld is); the material itself is public. Nothing to show → the panel says why in
   * words, and the download answers 404 in words: never a made-up seal.
   */
  const sealDoor = async (req: IncomingMessage, res: ServerResponse, path: string, source: () => HandheldSealSource): Promise<void> => {
    req.resume();
    if (req.method !== 'GET' && req.method !== 'HEAD') { send(res, 405, 'text/plain; charset=utf-8', 'the handheld seal is only read'); return; }
    if (office !== undefined) {
      const session = await office.check(officeTokenOf(req.headers['cookie']));
      if (!session.ok) {
        page(res, 401, signInPage({ storeName: storeNameNow(), next: HANDHELD_SEAL_PATHS.page, problem: session.refusedBecause }), session.refusedBecause === 'not_signed_in' ? undefined : officeCookie(undefined));
        return;
      }
    }
    const panel = handheldSealPanel(source());
    if (path !== HANDHELD_SEAL_PATHS.certificate) { page(res, 200, handheldSealPage(panel)); return; }
    if (!panel.ok) {
      send(res, 404, 'text/plain; charset=utf-8', `No seal to download. ${panel.en}\n${panel.ta}\n`);
      return;
    }
    res.setHeader('content-disposition', `attachment; filename="${panel.download.fileName}"`);
    send(res, 200, panel.download.type, panel.certificateDer);
  };

  /**
   * CR-01 step 4f: where a person's work starts — the first screen of their own menu (their role's "Your daily work" list
   * comes first: Today for the owner and a manager, Supplier bills for the accountant, …), counting only office screens
   * they may open by their own permissions on this store. Nothing is widened: it is the same menu the screens draw.
   */
  /** Batch 12: the store's own name on the sign-in card ("SRE Hyper Market" until the store pack names the branch). */
  const storeNameNow = (): string | undefined => {
    const policies = input.snapshot().pack.policies;
    const name = policies.known ? (policies.value as { branchName?: unknown }).branchName : undefined;
    return typeof name === 'string' && name.trim() !== '' ? name : undefined;
  };
  const landingFor = (userId: string, scope: OfficeScope = 'office'): string => {
    const pack = input.snapshot().pack;
    const held = permissionsOf(userId, pack);
    const menu = navigationPayload({ screen: 'manager', pack, payload: { userId }, screenOf: screenOfPath, opensOf: aliasTargetOf });
    for (const group of menu.groups) {
      for (const item of group.items) {
        const screen = screenOfPath(item.path.split('?')[0] ?? item.path);
        // OB-942 · OB-945: an own-PIN sign-in lands on the first of their own screens (My tasks for a cashier, My payslip for a picker or a driver).
        if (screen !== null && !OPEN_SCREENS.includes(screen) && opensForScope(screen, scope) && mayOpenScreen(screen, held)) return redirectFor(item.path) ?? item.path;
      }
    }
    return '/manager/'; // no screen of theirs: the office home, whose own gate says which screens they may open
  };

  // OB-840: the person the remote door let through, for THIS request only (set by the remote listener, read below).
  const remoteOf = new WeakMap<IncomingMessage, RemotePerson>();
  const handle = (req: IncomingMessage, res: ServerResponse): void => {
    (async () => {
      // Audit 27 Nov 2026 item 4: an address that cannot be read (a request line such as `GET //`) is answered 400 in
      // words, before anything else looks at it.
      if (!readableAddress(req.url)) { req.resume(); send(res, 400, 'text/plain; charset=utf-8', UNREADABLE_ADDRESS); return; }
      const remote = remoteOf.get(req);
      // OB-259: the office's two doors — the only writes this socket takes, and only when the gate is on.
      const doorPath = (req.url ?? '/').split('?')[0];
      // Batch 16 · P-01: the sign-in page's own fonts, served BEFORE sign-in from this box's files (never the internet).
      // Only the exact allow-listed woff2 names are read — no folder, no listing, no other file, no path escape.
      if (doorPath !== undefined && doorPath.startsWith(SIGN_IN_FONTS_PATH)) {
        req.resume();
        const name = signInFontFile(doorPath.slice(SIGN_IN_FONTS_PATH.length));
        if (name === null) { send(res, 404, 'text/plain; charset=utf-8', 'not a font this page uses'); return; }
        if (req.method !== 'GET' && req.method !== 'HEAD') { send(res, 405, 'text/plain; charset=utf-8', 'read with GET'); return; }
        let font: Buffer;
        try { font = await readFile(join(input.appsDir, 'web-erp', 'web', 'fonts', name)); } catch { send(res, 404, 'text/plain; charset=utf-8', 'font not on this box'); return; }
        res.writeHead(200, { ...SIGN_IN_FONT_HEADERS, 'content-length': String(font.length), 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
        res.end(req.method === 'HEAD' ? undefined : font);
        return;
      }
      // Batch 17 (D-069): the store computer's own status, same origin — only on the shop PC's own loopback socket.
      if (doorPath === BOX_STATUS_PATH) {
        req.resume();
        if (input.syncStatus === undefined || remote !== undefined || input.trustForwardedUser === true) { send(res, 404, 'text/plain; charset=utf-8', 'not served here'); return; }
        if (req.method !== 'GET') { send(res, 405, 'text/plain; charset=utf-8', 'read with GET'); return; }
        if (typeof req.headers.origin === 'string' && req.headers.origin !== '' && !sameOrigin(req)) { send(res, 403, 'text/plain; charset=utf-8', 'refused: not from a page this store computer served'); return; }
        let status: unknown;
        try { status = input.syncStatus(); } catch (e) { send(res, 500, 'application/json; charset=utf-8', JSON.stringify({ error: e instanceof Error ? e.message : String(e) })); return; }
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
        res.end(JSON.stringify(status));
        return;
      }
      // OB-388: Sign out on a box with the head-office link also ends the person's head-office session here.
      if (office === undefined && link !== undefined && req.method === 'POST' && doorPath === '/office/sign-out') {
        if (!sameOrigin(req)) { send(res, 403, 'text/plain; charset=utf-8', 'refused: not from a page this store computer served'); return; }
        await link.end(req);
        res.writeHead(303, { location: '/manager/', 'set-cookie': 'sre_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
        res.end();
        return;
      }
      if (office !== undefined && req.method === 'POST' && (doorPath === '/office/sign-in' || doorPath === '/office/sign-out')) {
        if (!sameOrigin(req)) { send(res, 403, 'text/plain; charset=utf-8', 'refused: not from a page this store computer served'); return; }
        if (doorPath === '/office/sign-out') {
          await office.signOut(officeTokenOf(req.headers['cookie']));
          await link?.end(req); // OB-388: the head-office session on this PC ends with the office sign-in
          res.setHeader('set-cookie', [officeCookie(undefined), 'sre_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict']);
          send(res, 200, 'text/html; charset=utf-8', signInPage({ storeName: storeNameNow(), next: '/manager/' }));
          return;
        }
        const body = await readBody(req, 4096);
        const form = readSignInForm(body ?? '');
        const next = safeNext(form.next);
        const outcome = await office.signIn({ staffId: form.staffId, pin: form.pin });
        if (!outcome.ok) {
          // CR-01 step 4f: at the front door a till-only PIN is told where its work is — still no office sign-in.
          if (outcome.refusedBecause === 'not_an_office_role' && next === FRONT_DOOR) { page(res, 403, tillOnlyPage(), officeCookie(undefined)); return; }
          page(res, outcome.refusedBecause === 'not_an_office_role' ? 403 : outcome.refusedBecause === 'locked' ? 429 : 401, signInPage({ storeName: storeNameNow(), next, problem: outcome.refusedBecause }), officeCookie(undefined));
          return;
        }
        const to = next === FRONT_DOOR ? landingFor(outcome.userId, outcome.scope ?? 'office') : next;
        res.writeHead(303, { location: to, 'set-cookie': officeCookie(outcome.token), 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
        res.end();
        return;
      }
      // CR-01 step 4f · OB-795: the front door — `/` and `/office/` always ask, so a shared PC never carries the last person
      // in: an office sign-in still open here (and its head-office session, OB-388) is ended first, exactly as Sign out does.
      if (req.method === 'GET' && (doorPath === '/' || doorPath === '/office' || doorPath === FRONT_DOOR)) {
        if (office === undefined) { // no PIN gate on this socket (the hosted copy): the office home, as before
          res.writeHead(303, { location: '/manager/', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
          res.end();
          return;
        }
        await office.signOut(officeTokenOf(req.headers['cookie']));
        await link?.end(req);
        res.setHeader('set-cookie', [officeCookie(undefined), 'sre_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict']);
        send(res, 200, 'text/html; charset=utf-8', signInPage({ storeName: storeNameNow(), next: FRONT_DOOR }));
        return;
      }
      // OB-263: the evening check's doors (the day's figures, the mapping, the load, the reasons, the signature).
      if ((Object.values(EVENING_CHECK_PATHS) as string[]).includes(doorPath ?? '')) {
        await eveningDoor(req, res, doorPath!);
        return;
      }
      // OB-288 lane 2 · M11-FR-03: the counter label, rendered here from what this box holds (works offline).
      if (doorPath === PRODUCTION_LABEL_PATH) {
        await labelDoor(req, res);
        return;
      }
      // U5 · P-01: the office picker's product list from this box's own signed catalogue, for when head office is away.
      if (doorPath === DIRECTORY_PRODUCTS_PATH) {
        req.resume();
        if (req.method !== 'GET') { json(res, 405, { ok: false, refusedBecause: 'wrong_method', detail: 'read with GET' }); return; }
        const q = ((): URLSearchParams => { try { return new URL(req.url ?? '/', 'http://screen').searchParams; } catch { return new URLSearchParams(); } })();
        json(res, 200, directoryProducts(input.snapshot().pack, q.get('q') ?? '', Number(q.get('limit') ?? '500')));
        return;
      }
      // OB-380 · P-08: a page's same-origin call to head office that nothing in front of this box carried there. The box
      // holds no head-office answer and never makes one up (no copy, no blank list, no "refused"): the call fails as a lost
      // link, exactly as it does when the line is down, so every page says in its OWN tested words, in English or Tamil,
      // that head office cannot be reached and nothing on it is current.
      // OB-388: the head-office sign-in doors (`/login/`, `/login/callback`, `/login/logout`) — the product's own sign-in.
      if (link !== undefined && link.isSignInPath(doorPath ?? '')) {
        if (req.method === 'POST' && !sameOrigin(req)) { req.resume(); send(res, 403, 'text/plain; charset=utf-8', 'refused: not from a page this store computer served'); return; }
        req.resume();
        await link.signInDoor(req, res);
        return;
      }
      if (isHeadOfficeCall(doorPath)) {
        // OB-840: through the remote door, the call is carried for the person the relay signed in, marked 'remote'.
        if (remote !== undefined && input.officeCalls !== undefined) { await carryToOfficeApi(req, res, input.officeCalls, remote); return; }
        if (link === undefined) {
          if (input.officeCalls !== undefined && office !== undefined && input.trustForwardedUser !== true && input.headOffice === undefined) {
            await carryToOfficeApi(req, res, input.officeCalls, office);
            return;
          }
          req.resume();
          req.socket.destroy();
          return;
        }
        await carryToHeadOffice(req, res, link);
        return;
      }
      // OB-424 · ADR-0030: the handheld seal — public material only, on this loopback socket only.
      if (input.handheldSeal !== undefined && (doorPath === HANDHELD_SEAL_PATHS.page || doorPath === HANDHELD_SEAL_PATHS.page.slice(0, -1) || doorPath === HANDHELD_SEAL_PATHS.certificate)) {
        await sealDoor(req, res, doorPath, input.handheldSeal);
        return;
      }
      // CR-01 step 4b-1: the Users & roles page's lists, read through the box.
      if (input.privilege !== undefined && doorPath === PRIVILEGE_PATHS.view) {
        await usersViewDoor(req, res, input.privilege);
        return;
      }
      // CR-01 step 4a (OI-06 · ADR-0033): a privilege act confirmed by PIN — routed before the read-only rule.
      const privilegeDoorHere = input.privilege === undefined ? undefined : privilegeDoorOf(doorPath ?? '');
      if (privilegeDoorHere !== undefined) {
        await privilegeDoor(req, res, privilegeDoorHere, input.privilege!);
        return;
      }
      // CR-01 step 3c (OI-05): the Software update page and the owner's request — routed before the read-only rule.
      if (input.update !== undefined && (doorPath === UPDATE_PATHS.page || doorPath === UPDATE_PATHS.page.slice(0, -1) || doorPath === UPDATE_PATHS.request || doorPath === UPDATE_PATHS.goBack || doorPath === UPDATE_PATHS.renewLogin || doorPath === UPDATE_PATHS.openShifts)) {
        await updateDoor(req, res, doorPath, input.update);
        return;
      }
      // CR-01 step 5 (OI-10): the Licence screen and the owner's load — routed before the read-only rule.
      if (input.licence !== undefined && (doorPath === LICENCE_PATHS.page || doorPath === LICENCE_PATHS.page.slice(0, -1) || doorPath === LICENCE_PATHS.load || doorPath === LICENCE_PATHS.request)) {
        await licenceDoor(req, res, doorPath, input.licence);
        return;
      }
      if (req.method !== 'GET') {
        send(res, 405, 'text/plain; charset=utf-8', 'this box serves screens, and only reads');
        return;
      }
      // CR-01 step 2d (OI-03): the About screen — names only, on this loopback socket only.
      if (input.about !== undefined && (doorPath === ABOUT_PATH || doorPath === ABOUT_PATH.slice(0, -1))) {
        page(res, 200, aboutPage(input.about()));
        return;
      }
      const redirect = redirectFor(req.url ?? '/');
      if (redirect !== null) {
        res.writeHead(301, {
          location: redirect,
          'cache-control': 'no-store',
          'x-frame-options': 'DENY',
          'referrer-policy': 'no-referrer',
        });
        res.end();
        return;
      }

      const route = routeOf(req.url ?? '/');
      if (route === null) {
        send(res, 404, 'text/plain; charset=utf-8', `not a screen. This box serves: ${SCREENS.join(', ')}`);
        return;
      }
      const file = safeFile(route.file);
      if (file === null) {
        send(res, 400, 'text/plain; charset=utf-8', 'bad path');
        return;
      }

      const onDisk = join(input.appsDir, APP_SHELL[route.screen].dir, 'web', file);
      let body: Buffer;
      try {
        body = await readFile(onDisk);
      } catch {
        send(res, 404, 'text/plain; charset=utf-8', 'no such file on this screen');
        return;
      }

      const extension = file.slice(file.lastIndexOf('.'));
      const type = TYPES[extension] ?? 'application/octet-stream';

      if (extension !== '.html') {
        send(res, 200, type, body);
        return;
      }

      // The payload is built PER REQUEST. A screen reloaded at four o'clock must show four
      // o'clock's exceptions, not the ones this process saw when it started. The pack-age badge
      // (SYNC-01) rides alongside it on every screen, from the same one snapshot.
      const snap = input.snapshot();
      // OB-259: on the store PC every screen but the till opens only for a person who typed their own PIN, holds an office
      // role here, and (for a screen in the menu) holds that screen's own permission. Then it runs AS that person.
      let officeUser: { readonly userId: string; readonly displayName: string; readonly expiresAt: string } | null = null;
      let officeScope: OfficeScope = 'office'; // OB-942: what the PIN sign-in opens (a cashier's own four screens)
      if (remote !== undefined) {
        // OB-840: through the remote door the person is the one the relay signed in — held to the same per-screen rule.
        if (!mayOpenScreen(route.screen, permissionsOf(remote.userId, snap.pack))) {
          page(res, 403, remoteRefusalPage('not_reachable_remotely'));
          return;
        }
        officeUser = { userId: remote.userId, displayName: displayNameIn(snap.pack, remote.userId), expiresAt: remote.expiresAt };
      } else if (office !== undefined && !OPEN_SCREENS.includes(route.screen)) {
        const person = await personBehind(office, officeTokenOf(req.headers['cookie']));
        if (!person.ok) {
          page(res, 401, signInPage({ storeName: storeNameNow(), next: safeNext(req.url), problem: person.refusedBecause }), person.refusedBecause === 'not_signed_in' ? undefined : officeCookie(undefined));
          return;
        }
        // OB-942: a cashier's own-PIN sign-in opens their own four screens only — any other is refused with the same words,
        // offering only the screens they may open (their own four, and the till).
        if (!opensForScope(route.screen, person.scope) || !mayOpenScreen(route.screen, permissionsOf(person.userId, snap.pack))) { // R10-A · OB-543: any word that opens it
          const menu = navigationPayload({ screen: route.screen, pack: snap.pack, payload: { userId: person.userId }, screenOf: screenOfPath, opensOf: aliasTargetOf });
          const offered = menu.groups.flatMap((g) => g.items).filter((i) => { const s = screenOfPath(i.path.split('?')[0] ?? i.path); return person.scope === 'office' || (s !== null && (OPEN_SCREENS.includes(s) || OWN_SCREENS.includes(s))); });
          page(res, 403, notAllowedPage({ displayName: person.displayName, links: offered.map((i) => ({ path: i.path, label: i.label })) }));
          return;
        }
        officeUser = { userId: person.userId, displayName: person.displayName, expiresAt: person.expiresAt };
        officeScope = person.scope;
      }
      // OB-388 · ADR-0029: an office page head office answers opens only for a person signed in to head office on this PC
      // with their own login and second step — the SAME person as the office PIN sign-in, when that is on. With nobody
      // signed in to head office the box sends them to the sign-in (which says plainly when head office cannot be reached).
      let headOfficeUser: string | null = null;
      if (remote === undefined && link !== undefined && isHeadOfficePage(route.screen)) {
        const ho = await link.sessionOf(req);
        if (ho === null) {
          res.writeHead(303, { location: `/login/?next=${encodeURIComponent(safeNext(req.url))}`, 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
          res.end();
          return;
        }
        if (officeUser !== null && officeUser.userId !== ho.userId) {
          page(res, 403, headOfficeSignInPage({ problem: 'not_the_same_person', next: safeNext(req.url) }));
          return;
        }
        if (officeUser === null) {
          if (!mayOpenScreen(route.screen, permissionsOf(ho.userId, snap.pack))) { // R10-A · OB-543
            const menu = navigationPayload({ screen: route.screen, pack: snap.pack, payload: { userId: ho.userId }, screenOf: screenOfPath, opensOf: aliasTargetOf });
            page(res, 403, notAllowedPage({ displayName: ho.userId, links: menu.groups.flatMap((g) => g.items.map((i) => ({ path: i.path, label: i.label }))) }));
            return;
          }
        }
        headOfficeUser = ho.userId;
      }
      // SEC-1 (P-04 least privilege): behind the authenticating front (the hosted copy, `trustForwardedUser`), the person
      // the front signed in is held to the SAME per-screen rule as the PIN and head-office paths above — every screen but
      // the till and the customer-facing lanes, whatever app it is (the owner's figures too). A person who may not open it
      // gets the same refusal page and status, carrying none of this box's figures; with nobody named, a gated screen is
      // refused outright rather than served as whoever the pack named.
      if (officeUser === null && headOfficeUser === null && input.trustForwardedUser === true && !OPEN_SCREENS.includes(route.screen)) {
        const front = forwardedUser(req.headers['x-sre-user']);
        if (!mayOpenScreen(route.screen, front === null ? null : permissionsOf(front, snap.pack))) {
          const menu = front === null ? null : withPublicPrefix(navigationPayload({ screen: route.screen, pack: snap.pack, payload: { userId: front }, screenOf: screenOfPath, opensOf: aliasTargetOf }), forwardedPrefix(req.headers['x-forwarded-prefix']));
          page(res, 403, notAllowedPage({
            displayName: front === null ? 'Nobody signed in' : displayNameIn(snap.pack, front),
            links: menu === null ? [] : menu.groups.flatMap((g) => g.items.map((i) => ({ path: i.path, label: i.label }))),
          }));
          return;
        }
      }
      // OB-16: behind the authenticated relay the ERP screens run as the person who SIGNED IN — their id, their
      // permissions from this box's role register — never as whoever the pack named for the screen. The till is
      // untouched: the person signs in at the till itself.
      // DF-3-c (OB-30 "A"): so do the phone screens served here (the hosted copy) — the job is done as the person the
      // front signed in, exactly as a phone on the shop wifi does it as the person who signed in on it with their PIN.
      const handheld = isHandheldSource(route.screen) ? route.screen : null;
      const signedIn = officeUser !== null ? officeUser.userId
        : headOfficeUser !== null ? headOfficeUser
        : input.trustForwardedUser === true && (APP_SHELL[route.screen].dir === 'web-erp' || handheld !== null) ? forwardedUser(req.headers['x-sre-user']) : null;
      // Batch 18b · O1 (M29-FR-02): the Reports page asks for a past day, week or month in its own address.
      const forScreen = route.screen === 'reporting' ? { ...snap, reportPeriod: periodFromUrl(req.url) } : snap;
      const built = payloadFor(route.screen, forScreen, handheld !== null && signedIn !== null ? signedIn : undefined);
      const addressed = signedIn === null ? built : handheld !== null ? asPhoneHolder(handheld, built, signedIn, snap.pack) : asSignedInPerson(built, signedIn, snap.pack);
      // OB-569: the Products page carries a product's costs and commercial fields only to a viewer who holds the right to
      // see them — trimmed HERE, before the page data leaves this box, never in the browser. The viewer is the person
      // signed in, else whoever the pack named for the screen; one whose rights this box does not know gets the trimmed copy.
      const viewer = signedIn ?? (typeof addressed?.['userId'] === 'string' ? addressed['userId'] : null);
      const payload = route.screen === 'catalogue' ? catalogueForViewer(addressed, viewer === null ? null : permissionsOf(viewer, snap.pack)) : addressed;
      // The till alone also gets the receipt template head office published, when this box has pulled one
      // (M01-FR-02): its own global beside the catalogue, so a bill printed offline carries the words and the
      // version. Absent when none has reached this box — the till prints with its defaults and stamps nothing.
      // OB-288 P6: the self-checkout lane IS a till the customer operates, so it is served exactly what the till is.
      const tillShell = TILL_SHELL_SCREENS.has(route.screen);
      const receiptTemplate = tillShell ? posReceiptTemplate(snap) : undefined;
      // The till alone is also told which lane it IS and when the shop's day ends (SP-4b · F09) — never who the cashier
      // is; the person signs in at the till.
      const posLane = tillShell
        ? {
          ...posLanePayload(snap, input.laneId), ...(input.soldHuids === undefined ? {} : { soldHuids: input.soldHuids() }),
          // OB-252: guest sales only — the till shows it whenever it is on, and takes no customer number or loyalty.
          ...(input.guestSalesOnly === undefined ? {} : { guestSalesOnly: input.guestSalesOnly() }),
          // OB-271: real trading (off during the mirror pilot), the shop's legal identity for the tax invoice, the paper.
          ...(input.realTrading === undefined ? {} : ((rt) => ({
            realTrading: { on: rt.on, by: rt.by }, taxInvoice: rt.taxInvoice, ...(rt.billPaper === undefined ? {} : { billPaper: rt.billPaper }),
          }))(input.realTrading())),
        }
        : undefined;
      // And the refund policy its store pack carries (SP-9b-i · M13-FR-01): the approval threshold and the no-receipt
      // cap. Absent when the box holds none — the till then offers no return without a receipt, rather than guessing a cap.
      const posRefundPolicy = tillShell ? posRefundPolicyPayload(snap) : undefined;
      // Every ERP page also gets its menu — the screens THIS viewer may open on THIS box, worked out per request
      // from the pack's role register and the screen's named viewer (Stage G slice 5b · §27 · P-07). Only the ERP:
      // the till, the handhelds and the apps are one job each and have no menu to draw.
      const drawn = APP_SHELL[route.screen].dir === 'web-erp'
        ? withPublicPrefix(navigationPayload({ screen: route.screen, pack: snap.pack, payload: payload ?? (signedIn === null ? null : { userId: signedIn }), screenOf: screenOfPath, opensOf: aliasTargetOf }), forwardedPrefix(req.headers['x-forwarded-prefix']))
        : undefined;
      // OB-840: through the remote door the menu offers only what the door lets through (Today, the reports, the approvals).
      // OB-942: a cashier's own-PIN sign-in is offered only their own four screens (and the till) — never a screen that refuses.
      const onlyScreens: readonly string[] | null = remote !== undefined ? REMOTE_SCREENS : officeScope === 'own_screens' ? [...OPEN_SCREENS, ...OWN_SCREENS] : null;
      // OB-972: such a narrowed menu carries no "Simple shop" note — its count is of the full menu, which is not offered here.
      const navigation = drawn === undefined || onlyScreens === null ? drawn : {
        ...drawn,
        simpleShop: undefined,
        groups: drawn.groups.map((g) => ({ ...g, items: g.items.filter((i) => { const sc = screenOfPath(i.path.split('?')[0] ?? i.path); return sc !== null && onlyScreens.includes(sc); }) })).filter((g) => g.items.length > 0),
      };
      const served = injectPayload(
        body.toString('utf8'), GLOBAL_FOR[route.screen], payload,
        {
          // OB-259: who is signed in to the office screens, and until when — the box draws the Sign out bar from it.
          ...(officeUser === null ? {} : signedInGlobals(officeUser)),
          // CR-01 step 4a (ADR-0033): on the store PC with the head-office link off, the office pages make a privilege change
          // through the box's own doors, the PIN typed again for each act.
          ...(remote !== undefined || officeUser === null || input.privilege === undefined || input.headOffice !== undefined || APP_SHELL[route.screen].dir !== 'web-erp' ? {} : { sreOfficePrivilege: { grants: PRIVILEGE_PATHS.grants, approve: '/office/privilege/grants/{grantId}/approve', reject: '/office/privilege/grants/{grantId}/reject', people: PRIVILEGE_PATHS.people, view: PRIVILEGE_PATHS.view, accessChanges: PRIVILEGE_PATHS.accessChanges, decide: '/office/privilege/access-changes/{approvalId}/decide', tillPins: PRIVILEGE_PATHS.tillPins, rolePermissions: PRIVILEGE_PATHS.rolePermissions, roleDecide: '/office/privilege/role-permissions/{approvalId}/decide' } }),
          // OB-388: with no office PIN on this box, the head-office sign-in names who is looking — and draws the Sign out bar.
          ...(officeUser !== null || headOfficeUser === null ? {} : signedInGlobals({ userId: headOfficeUser, displayName: displayNameIn(snap.pack, headOfficeUser), expiresAt: '' })),
          // Round 4c: behind the authenticating front (the hosted copy) the box draws no Sign out bar — the front signed the
          // person in, so the page's own menu offers "Sign out" to the front's door (`/login/logout`, POST, same origin).
          ...(officeUser === null && headOfficeUser === null && signedIn !== null && input.trustForwardedUser === true ? { sreSignOut: { action: '/login/logout' } } : {}),
          // OB-840: through the remote door the relay signed the person in, so Sign out goes to the relay's own door.
          ...(remote === undefined ? {} : { sreSignOut: { action: '/login/logout' }, sreRemote: { on: true } }),
          // OB-840 · P-08: the remote link's state in plain words, on Today.
          ...(route.screen === 'manager' && input.remoteLink !== undefined ? { sreRemoteLink: input.remoteLink() } : {}),
          catalogueFreshness: catalogueFreshness(snap),
          // W3 · M36-FR-02 (OB-321): the shop's own name, logo and colours from the SIGNED pack this box holds — no network.
          ...((b) => (b === undefined ? {} : { sreBrand: b }))(screenBrand(snap)),
          // OB-606: the shop's zone from this box's SIGNED store pack (else the shop default) — every page dates "today",
          // a month and a shown date by it (packages/calendar shop-day), never by its device's own zone; no network call.
          shopTimeZone: packTimeZone(snap.pack),
          // U6 · OB-701: the owner's phone links to the office's audit trail and system health (and the compare page) — the
          // office's own pages, under the public prefix when served behind the front; never a copy on the phone.
          ...(route.screen === 'owner' ? { ownerOffice: officeLinksFor(forwardedPrefix(req.headers['x-forwarded-prefix'])) } : {}),
          // Round A (P-08): when head office last sent this box the store setup every office page's figures come from — the
          // page's chrome says "the store computer's copy, as head office last sent it at …, N old" wherever a page asks.
          ...(APP_SHELL[route.screen].dir !== 'web-erp' ? {} : { storeCopy: storeCopyOf(snap) }),
          ...(receiptTemplate === undefined ? {} : { posReceiptTemplate: receiptTemplate }),
          ...(posLane === undefined ? {} : { posLane }),
          ...(posRefundPolicy === undefined ? {} : { posRefundPolicy }),
          // OB-288 P6: the owner's self-checkout watch numbers / the kiosk's "stop quoting after" — only when set (P-08).
          ...customerFacingGlobals(route.screen, snap.pack.policies.known ? snap.pack.policies.value : undefined),
          ...(navigation === undefined ? {} : { sreNavigation: navigation }),
          // U2 (G5 · G16): the store's own people and places, the store, the shop's zone and the person signed in — so a page
          // lets a person PICK a colleague or a place by name and SHOWS a name where it showed an id. From the signed pack,
          // so it is there with head office down (P-01). Only the office pages: the till and the handhelds have their own.
          ...(APP_SHELL[route.screen].dir !== 'web-erp' ? {} : { sreDirectory: directoryPayload(snap.pack, signedIn) }),
          // The one write a screen makes back to the box: the manager's day close (M14-FR-04). Only
          // present when this box serves a lane socket to post to; the screen falls back to read-only
          // (a local preview) when it is absent.
          // Never through the remote door: the day close is done in the shop (and the phone could not reach it anyway).
          ...(input.laneWriteBase === undefined || remote !== undefined ? {} : { laneWriteBase: input.laneWriteBase }),
          // Batch 17 (D-069): where the page asks the store computer itself how it is (same origin), beside the till's socket.
          ...(input.syncStatus === undefined || remote !== undefined || input.trustForwardedUser === true ? {} : { sreBoxStatusPath: BOX_STATUS_PATH }),
        },
      );
      // The Sign out bar goes on every office page, drawn by the box, just before the page's own end.
      const barred = remote === undefined && (officeUser !== null || headOfficeUser !== null);
      // CR-01 step 5 (OI-10, P-03 · P-08): while the licence needs attention (ending soon, grace, none yet, reduced mode) every
      // office page and the owner's phone carry one notice at the top, naming it and linking the Licence screen. Never the
      // till or a customer-facing screen: a sale never reads the licence.
      const notice = input.licence !== undefined && (APP_SHELL[route.screen].dir === 'web-erp' || route.screen === 'owner') ? licenceNotice(input.licence.deps.now().standing) : null;
      const noticed = withLicenceNotice(served, notice);
      send(res, 200, type, !barred ? noticed : noticed.includes('</body>') ? noticed.replace('</body>', `${SIGN_OUT_BAR}</body>`) : `${noticed}${SIGN_OUT_BAR}`);
    })().catch((e: unknown) => {
      // Audit 27 Nov 2026 item 4: nothing one request does may end the store computer's process. Said on stderr (P-08) and
      // answered in words; never left as an unhandled rejection, which would stop the box.
      process.stderr.write(`screen request ${req.method ?? '?'} could not be answered: ${e instanceof Error ? e.message : String(e)}\n`);
      req.resume();
      if (res.headersSent) { res.destroy(); return; }
      send(res, 500, 'text/plain; charset=utf-8', SCREEN_REQUEST_FAILED);
    });
  };
  // Audit 27 Nov 2026 item 6 (DNS rebinding): the screens answer the loopback names, the address they were told to bind
  // and the names the deployment configured (`allowedHosts` — the hosted copy's public name the proxy forwards for
  // /customer, ADR-0018); a page under any other name is refused before anything is read. The remote door below is not
  // held to this: it answers only the owner's signed relay token, which such a page does not have.
  const screenNames = allowedHostNames({ ...(input.host === undefined ? {} : { bind: input.host }), ...(input.allowedHosts === undefined ? {} : { extra: input.allowedHosts }) });
  const server: Server = createServer((req, res) => {
    if (!hostAllowed(req.headers.host, screenNames)) { req.resume(); send(res, 403, 'text/plain; charset=utf-8', NOT_THIS_COMPUTER); return; }
    handle(req, res);
  });

  // ── OB-840 · ADR-0035: the remote door ──────────────────────────────────────────────────────────────────────────
  // Who (the relay's token, against the pinned key, second factor), may they (the remote-allowed list), what (Today, the
  // reports, the approvals and their calls) — all decided HERE before anything is reached; then the ordinary handler runs
  // as that person. Every request but a page's own files is kept on the door's append-only log.
  const rd = input.remoteDoor;
  if (rd !== undefined && (office === undefined || input.officeCalls === undefined || input.headOffice !== undefined || input.trustForwardedUser === true)) {
    throw new Error('the remote door needs the office PIN sign-in on, the office calls on this PC, no head-office link and no forwarding front (ADR-0035)');
  }
  const remoteHandle = (req: IncomingMessage, res: ServerResponse): void => {
    void (async () => {
      const door = rd!;
      const nowMs = (door.now ?? Date.now)();
      const method = (req.method ?? 'GET').toUpperCase();
      const path = (req.url ?? '/').split('?')[0] ?? '/';
      const wantsJson = path.startsWith('/v1/') || /application\/json/.test(String(req.headers['accept'] ?? ''));
      let userId: string | null = null;
      const log = (status: number, extra: Record<string, unknown> = {}): void => {
        void door.record({ at: new Date(nowMs).toISOString(), channel: 'remote', userId, method, path, status, ...extra }).catch(() => undefined);
      };
      const refuse = (code: RemoteRefusal): void => {
        req.resume();
        const w = REMOTE_WORDS[code];
        if (wantsJson) send(res, w.status, 'application/json; charset=utf-8', remoteRefusalJson(code));
        else send(res, w.status, 'text/html; charset=utf-8', remoteRefusalPage(code));
        log(w.status, { refusedBecause: code });
      };
      const pins = door.access();
      if (!pins.ok) { refuse('remote_access_not_set_up'); return; }
      const who = remotePersonOf(req.headers['authorization'], pins.access, nowMs);
      if (!who.ok) { refuse(who.refusedBecause); return; }
      userId = who.person.userId;
      const snap = input.snapshot();
      if (!allowedRemotely(who.person.userId, pins.access.allowed, (u) => rolesAtThisStore(u, snap.pack))) { refuse('not_allowed_remotely'); return; }
      const where = remotePathOf(method, req.url, (screen) => APP_SHELL[screen].file);
      if (where.kind === 'refused') { refuse('not_reachable_remotely'); return; }
      if (where.kind === 'redirect') {
        req.resume();
        res.writeHead(303, { location: where.to, 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
        res.end();
        return;
      }
      if (where.kind === 'api' && method !== 'GET' && !sameOrigin(req)) { refuse('not_from_this_screen'); return; }
      // "5A": an approval that changes a person's access or a device stays in the store — read its kind first, as the person.
      if (where.kind === 'api' && where.decide !== null) {
        let kind: string | undefined;
        try {
          const inbox = await sealedOfficeCall(input.officeCalls!, { userId: who.person.userId, signedInAt: who.person.signedInAt, remote: { amr: who.person.amr } }, {
            method: 'GET', url: new URL('/v1/approvals/requests', 'http://screen'), raw: null, idem: undefined, contentType: undefined,
          });
          const body = await inbox.json().catch(() => ({})) as { waitingForMe?: { requestId?: unknown; kind?: unknown }[]; mine?: { requestId?: unknown; kind?: unknown }[] };
          kind = [...(body.waitingForMe ?? []), ...(body.mine ?? [])].find((r) => r?.requestId === where.decide)?.kind as string | undefined;
        } catch { refuse('office_api_not_reachable'); return; }
        if (kind !== undefined && REMOTE_DECIDE_REFUSED_KINDS.includes(kind)) { refuse('decide_in_the_store'); return; }
      }
      if (where.kind !== 'asset') res.on('finish', () => { const trace = res.getHeader('x-correlation-id'); log(res.statusCode, typeof trace === 'string' ? { traceId: trace } : {}); });
      remoteOf.set(req, who.person);
      handle(req, res);
    })().catch(() => { if (!res.headersSent) send(res, 503, 'application/json; charset=utf-8', remoteRefusalJson('office_api_not_reachable')); });
  };
  const remoteServer: Server | null = rd === undefined ? null : createServer(remoteHandle);

  // OB-840: the remote door listens on THIS PC's loopback only — never a configurable address, never the shop network.
  const remotePort = remoteServer === null ? undefined : await new Promise<number>((resolve, reject) => {
    remoteServer.once('error', reject);
    remoteServer.listen(rd!.port, REMOTE_DOOR_HOST, () => {
      const a = remoteServer.address();
      resolve(typeof a === 'object' && a !== null ? a.port : rd!.port);
    });
  });
  const stopRemote = (): Promise<void> => new Promise((done) => { if (remoteServer === null) { done(); return; } remoteServer.close(() => { done(); }); remoteServer.closeAllConnections(); });

  return new Promise((resolve, reject) => {
    server.on('error', (e) => { void stopRemote().then(() => { reject(e); }); });
    // Loopback unless a deployment names another address explicitly — see the note on SCREEN_HOST.
    server.listen(input.port, input.host ?? SCREEN_HOST, () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : input.port;
      // OB-388: the head-office sign-in returns to THIS PC's own screen address (the person's browser is on this PC).
      if (input.headOffice !== undefined) link = input.headOffice(`http://127.0.0.1:${port}`);
      resolve({
        port,
        host: input.host ?? SCREEN_HOST,
        ...(remotePort === undefined ? {} : { remotePort }),
        // Stop accepting, then drop the connections still open (see the lane server's stop for why).
        stop: async () => { await stopRemote(); await new Promise<void>((done) => { server.close(() => { done(); }); server.closeAllConnections(); }); },
      });
    });
  });
}
