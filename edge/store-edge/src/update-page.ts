// The SOFTWARE UPDATE page of the store computer — CR-01 step 3c (OI-05 · OB-718 · OB-719 · OB-721 · P-04 · P-07 · P-08).
//
// Served by the till's screen server on this PC only (loopback), at /update/, behind the office PIN sign-in (OB-259).
// It shows what `store-computer check-update` (step 3b) last found — kept in the data folder's status\update-check.json —
// and, when a newer signed version is ready, an Update button. The button is a REQUEST, never the update itself:
//
//   • only the OWNER may make it (OB-719): signed in to the office screens AND holding the owner role at this store AND the
//     setup authority (platform.setup.write) in the signed store pack;
//   • with his OWN till PIN typed again on the page (the same PIN register and guess limits as the till's sign-in);
//   • REFUSED while any till shift is open (OB-718): a float issued and not closed, read from this box's own till-cash log;
//   • refused unless the last check says a newer version is READY (signed, checked) — never an unsigned or unknown one;
//   • every request and every refusal is written, before the answer, to an append-only log on this box (update-requests.log,
//     never rewritten — hard rule #6); an accepted request is also left as update-request.json for the updater (step 3d),
//     which stops the services, installs and rolls back by itself. This page never stops, installs or downloads anything.
//   • CR-01 step 3d: the page shows the updater's own latest word (status\update-progress.json) — updating, updated, not
//     started (and why), put back, or NOT put back — and answers the updater's one question, which tills are open
//     (/update/open-shifts, this PC only), from the same till-cash log.
//   • D-172 · OB-948: after an update, the owner may GO BACK to the version kept at that update — on this same page, by the
//     same rules (owner only, his own PIN again, no till shift open, written down first), through a confirm sheet naming
//     both versions. Offered only when status\go-back.json (written by the store-computer tool) says the earlier version
//     is kept whole AND can read the shop's data as it is now; otherwise the page says why not and offers nothing. The
//     request is left in the same file as an update request, and the updater takes it and goes the same safe way as its
//     automatic undo (a backup first, the running version kept, put back by itself if anything fails).
//   • OB-959 (owner, 8 Dec 2026: "allow going back even in reduced mode" — changes OB-951 A): in licence REDUCED MODE the
//     Update button is replaced by the reduced-mode words (an update stays refused), while Go back is offered by the same
//     rules — provided status\go-back.json says the earlier version keeps the licence (the same seller key and the licence
//     check), so going back never lifts reduced mode. Every record and the request say it was made in reduced mode.
//   • D-206 option A (owner, 12 Dec 2026: "Have the store computer renew its login automatically") · OB-989: the page says
//     until when the store computer's own login to the books is valid (read from the login's own end date, never shown),
//     that it renews itself 7 days before (by the updater, with no till shift open — scripts/lib/store-pc-login-renewal.mjs),
//     the updater's latest word on it (status\store-login.json), and offers the owner "Renew now" by the same rules as an
//     update (owner only, his own PIN again, no till shift open, written down first). The request is left for the updater
//     (login-renew-request.json), which makes the new login with the shop's key and restarts the till service.

import { withOneLanguage } from './system-page-language';
import { shopDateIn } from '../../../packages/calendar/src/shop-clock';
export const UPDATE_PATHS = Object.freeze({ page: '/update/', request: '/update/request', openShifts: '/update/open-shifts', goBack: '/update/go-back', renewLogin: '/update/renew-login' });
export const UPDATE_AUTHORITY = 'platform.setup.write';
export const OWNER_ROLE = 'owner';
export const UPDATE_LOG = 'update-requests.log';
export const UPDATE_REQUEST_FILE = 'update-request.json';
/** CR-01 step 3d: what the updater (scripts/lib/store-pc-updater.mjs) writes for this page, in the status folder. */
export const UPDATE_PROGRESS_FILE = 'update-progress.json';
export const UPDATER_MARK_FILE = 'updater.json';
/** D-172 · OB-948: what the store-computer tool found can be gone back to (status\go-back.json), and the request's kind. */
export const GO_BACK_FILE = 'go-back.json';
export const GO_BACK_REQUEST_KIND = 'sre-store-pc-go-back-request-v1';

/** D-206 · OB-989: the updater's word on the store computer's login (status\store-login.json) and the owner's request. */
export const LOGIN_STATUS_FILE = 'store-login.json';
export const LOGIN_RENEW_REQUEST_FILE = 'login-renew-request.json';
export const LOGIN_RENEW_REQUEST_KIND = 'sre-store-pc-login-renew-request-v1';
export const LOGIN_RENEW_BEFORE_DAYS = 7;
export interface StoreLoginStatus {
  readonly checkedAt: string;
  readonly state: 'not-connected' | 'valid' | 'waiting' | 'renewed' | 'refused' | 'problem';
  readonly said: string;
}
/** Read status\store-login.json; anything unreadable is "nothing said" (undefined), never a made-up state. */
export function readStoreLogin(text: string | undefined): StoreLoginStatus | undefined {
  if (text === undefined) return undefined;
  try {
    const r = JSON.parse(text) as Record<string, unknown>;
    const states = ['not-connected', 'valid', 'waiting', 'renewed', 'refused', 'problem'];
    if (r['kind'] !== 'sre-store-pc-login-v1' || typeof r['checkedAt'] !== 'string' || typeof r['said'] !== 'string' || !states.includes(String(r['state']))) return undefined;
    return { checkedAt: r['checkedAt'] as string, state: r['state'] as StoreLoginStatus['state'], said: r['said'] as string };
  } catch { return undefined; }
}
/** When a login ends (its own `exp`), read — never verified here, never shown. null: no login, or not one. */
export function loginEndsAt(token: string | undefined): string | null {
  const parts = String(token ?? '').trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const exp = (JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as { exp?: unknown }).exp;
    return typeof exp === 'number' && Number.isFinite(exp) ? new Date(exp * 1000).toISOString() : null;
  } catch { return null; }
}
/** What the page shows about the login. */
export interface StoreLoginView {
  /** When the login the till service runs with ends; null when it has none (not connected to its books). */
  readonly endsAt: string | null;
  readonly status: StoreLoginStatus | undefined;
  /** When the owner's "Renew now" waits for the updater: the time it was made. */
  readonly waitingSince: string | undefined;
  readonly now: string;
}

/** What status\go-back.json says: an earlier version kept whole and safe on this data, one kept but not safe, or none. */
export interface GoBackView {
  readonly checkedAt: string;
  readonly state: 'available' | 'not-safe' | 'none';
  readonly running: string | null;
  readonly previous: string | null;
  readonly said: string;
  /**
   * OB-959: whether the earlier version keeps the licence as the running one does — 'kept' (the same seller key and the
   * licence check), 'not-kept', or 'not-in-force' (the running version carries no seller key). Absent: not said.
   */
  readonly licence?: 'kept' | 'not-kept' | 'not-in-force';
}

/** Read status\go-back.json; anything unreadable is "not known" (undefined) — never a made-up offer. */
export function readGoBack(text: string | undefined): GoBackView | undefined {
  if (text === undefined) return undefined;
  try {
    const r = JSON.parse(text) as Record<string, unknown>;
    if (r['kind'] !== 'sre-store-pc-go-back-v1' || typeof r['checkedAt'] !== 'string' || typeof r['said'] !== 'string' || !['available', 'not-safe', 'none'].includes(String(r['state']))) return undefined;
    const ver = (k: string): string | null => (typeof r[k] === 'string' && /^\d+\.\d+\.\d+$/.test(r[k] as string) ? (r[k] as string) : null);
    const state = r['state'] as GoBackView['state'];
    if (state !== 'none' && (ver('running') === null || ver('previous') === null)) return undefined;
    const licence = ['kept', 'not-kept', 'not-in-force'].includes(String(r['licence'])) ? { licence: r['licence'] as NonNullable<GoBackView['licence']> } : {};
    return { checkedAt: r['checkedAt'] as string, state, running: ver('running'), previous: ver('previous'), said: r['said'] as string, ...licence };
  } catch { return undefined; }
}

/** The updater's latest word (status\update-progress.json). */
export interface UpdateProgressView {
  readonly at: string;
  readonly state: 'working' | 'updated' | 'refused' | 'rolled-back' | 'rollback-failed' | 'gone-back';
  readonly version: string;
  readonly from: string | null;
  readonly said: string;
  /** D-172: 'go-back' when the updater's word is about going back, not an update. */
  readonly act?: 'go-back';
}

/** Read status\update-progress.json; anything unreadable is "nothing to show" (undefined), never a made-up state. */
export function readUpdateProgress(text: string | undefined): UpdateProgressView | undefined {
  if (text === undefined) return undefined;
  try {
    const r = JSON.parse(text) as Record<string, unknown>;
    const states = ['working', 'updated', 'refused', 'rolled-back', 'rollback-failed', 'gone-back'];
    if (r['kind'] !== 'sre-store-pc-update-progress-v1' || typeof r['at'] !== 'string' || typeof r['said'] !== 'string' || typeof r['version'] !== 'string' || !states.includes(String(r['state']))) return undefined;
    return { at: r['at'] as string, state: r['state'] as UpdateProgressView['state'], version: r['version'] as string, from: typeof r['from'] === 'string' ? (r['from'] as string) : null, said: r['said'] as string, ...(r['act'] === 'go-back' ? { act: 'go-back' as const } : {}) };
  } catch { return undefined; }
}

/** What the updater asks before it stops anything (OB-718): the tills whose shift is open now, by this box's own log. */
export function openShiftsAnswer(open: readonly OpenShift[]): { readonly kind: 'sre-open-shifts-v1'; readonly open: readonly { readonly tillId: string }[] } {
  return { kind: 'sre-open-shifts-v1', open: open.map((s) => ({ tillId: s.tillId })) };
}

/** What step 3b kept (status\update-check.json). Unknown fields are ignored. */
export interface UpdateCheckView {
  readonly checkedAt: string;
  readonly running: string | null;
  readonly state: 'up-to-date' | 'available' | 'not-installable' | 'could-not-check';
  readonly latest: string | null;
  readonly said: string;
  readonly tag?: string | null;
  readonly commit?: string;
  readonly sha256?: string;
}

/** Read status\update-check.json; anything unreadable is "never checked" (undefined), never a made-up answer. */
export function readUpdateCheck(text: string | undefined): UpdateCheckView | undefined {
  if (text === undefined) return undefined;
  try {
    const r = JSON.parse(text) as Record<string, unknown>;
    const states = ['up-to-date', 'available', 'not-installable', 'could-not-check'];
    if (r['kind'] !== 'sre-store-pc-update-check-v1' || typeof r['checkedAt'] !== 'string' || typeof r['said'] !== 'string' || !states.includes(String(r['state']))) return undefined;
    const str = (k: string): string | undefined => (typeof r[k] === 'string' ? (r[k] as string) : undefined);
    return {
      checkedAt: r['checkedAt'] as string,
      running: str('running') ?? null,
      state: r['state'] as UpdateCheckView['state'],
      latest: str('latest') ?? null,
      said: r['said'] as string,
      ...(str('tag') === undefined ? {} : { tag: str('tag')! }),
      ...(str('commit') === undefined ? {} : { commit: str('commit')! }),
      ...(str('sha256') === undefined ? {} : { sha256: str('sha256')! }),
    };
  } catch { return undefined; }
}

export interface OpenShift { readonly tillId: string; readonly custodian: string; readonly openedAt: string }

export type UpdateRefusal = 'not_signed_in' | 'not_the_owner' | 'pin_not_confirmed' | 'licence_reduced' | 'shift_open' | 'nothing_to_install' | 'not_checked' | 'not_recorded'
  | 'busy' | 'go_back_not_known' | 'no_previous' | 'data_moved_on' | 'go_back_changed' | 'licence_not_kept' | 'no_login';

export const REFUSAL_WORDS: Readonly<Record<UpdateRefusal, { readonly en: string; readonly ta: string }>> = Object.freeze({
  not_signed_in: { en: 'Your office sign-in has ended. Sign in again with your own PIN.', ta: 'உங்கள் அலுவலக உள்நுழைவு முடிந்தது. உங்கள் PIN-உடன் மீண்டும் உள்நுழையவும்.' },
  not_the_owner: { en: 'Only the owner may update the store computer.', ta: 'கடை உரிமையாளர் மட்டுமே கணினியைப் புதுப்பிக்க முடியும்.' },
  pin_not_confirmed: { en: 'Your PIN was not confirmed.', ta: 'உங்கள் PIN உறுதிசெய்யப்படவில்லை.' },
  licence_reduced: { en: 'The licence is in reduced mode: no new version is installed until a licence (or a renewal) is loaded on the Licence screen. The till keeps selling.', ta: 'உரிமம் குறைந்த பயன்முறையில் உள்ளது: உரிமத் திரையில் உரிமம் ஏற்றும் வரை புதிய பதிப்பு நிறுவப்படாது. பணப்பெட்டி தொடர்ந்து விற்கும்.' },
  shift_open: { en: 'A till shift is open. Close every till first, then update.', ta: 'ஒரு பணப்பெட்டி ஷிஃப்ட் திறந்துள்ளது. முதலில் எல்லா பணப்பெட்டிகளையும் மூடவும்.' },
  nothing_to_install: { en: 'There is no newer signed version to install.', ta: 'நிறுவ புதிய கையொப்பமிட்ட பதிப்பு இல்லை.' },
  not_checked: { en: 'This PC has not checked for a new version yet.', ta: 'இந்தக் கணினி இன்னும் புதிய பதிப்பைச் சரிபார்க்கவில்லை.' },
  not_recorded: { en: 'The request could not be written down on this PC, so it was not made.', ta: 'கோரிக்கையை இந்தக் கணினியில் பதிவு செய்ய முடியவில்லை.' },
  // D-172 · OB-948: going back to the previous version.
  busy: { en: 'A request is already waiting, or an update is running. Wait for it to end.', ta: 'ஒரு கோரிக்கை ஏற்கெனவே காத்திருக்கிறது, அல்லது புதுப்பிப்பு நடக்கிறது. அது முடியும் வரை காத்திருக்கவும்.' },
  go_back_not_known: { en: 'This PC has not yet looked for an earlier version to go back to. Nothing was changed.', ta: 'திரும்பச் செல்ல முந்தைய பதிப்பை இந்தக் கணினி இன்னும் பார்க்கவில்லை. எதுவும் மாற்றப்படவில்லை.' },
  no_previous: { en: 'There is no earlier version kept on this PC to go back to. Nothing was changed.', ta: 'திரும்பச் செல்ல முந்தைய பதிப்பு எதுவும் இந்தக் கணினியில் வைக்கப்படவில்லை. எதுவும் மாற்றப்படவில்லை.' },
  data_moved_on: { en: 'Going back is refused: the shop\'s data has moved on in a way the earlier version cannot read. Nothing was changed. If this version misbehaves, use Sheet 1 (old till only) and call for help.', ta: 'திரும்பச் செல்வது மறுக்கப்பட்டது: முந்தைய பதிப்பால் படிக்க முடியாத வகையில் கடையின் தரவு மாறிவிட்டது. எதுவும் மாற்றப்படவில்லை. இந்தப் பதிப்பு சரியாக வேலை செய்யவில்லை என்றால் தாள் 1-ஐப் பயன்படுத்தி உதவி அழைக்கவும்.' },
  licence_not_kept: { en: 'The licence is in reduced mode, and the earlier version kept on this PC would not keep it (it does not carry the same licence check), so going back could lift reduced mode. Going back is refused; nothing was changed. Load a licence (or a renewal) on the Licence screen first.', ta: 'உரிமம் குறைந்த பயன்முறையில் உள்ளது; இந்தக் கணினியில் உள்ள முந்தைய பதிப்பு அதே உரிமச் சரிபார்ப்பைக் கொண்டிருக்கவில்லை, அதனால் திரும்பச் சென்றால் குறைந்த பயன்முறை நீங்கிவிடலாம். திரும்பச் செல்வது மறுக்கப்பட்டது; எதுவும் மாற்றப்படவில்லை. முதலில் உரிமத் திரையில் உரிமம் (அல்லது புதுப்பித்தல்) ஏற்றவும்.' },
  // D-206 · OB-989: "Renew now" on a store computer not yet connected to its books.
  no_login: { en: 'This store computer is not connected to its books yet, so it has no login to renew. Nothing was requested.', ta: 'இந்தக் கடைக் கணினி இன்னும் கணக்குகளுடன் இணைக்கப்படவில்லை; புதுப்பிக்க உள்நுழைவு இல்லை. எதுவும் கோரப்படவில்லை.' },
  go_back_changed: { en: 'What can be gone back to has changed since this page was opened. Open the page again. Nothing was changed.', ta: 'இந்தப் பக்கம் திறந்த பிறகு திரும்பச் செல்லும் பதிப்பு மாறிவிட்டது. பக்கத்தை மீண்டும் திறக்கவும். எதுவும் மாற்றப்படவில்லை.' },
});

export interface UpdateDeps {
  /** The last check (status\update-check.json), read per request. */
  readonly check: () => UpdateCheckView | undefined;
  /** Every till whose shift is open now, from this box's own till-cash log. */
  readonly openShifts: () => Promise<readonly OpenShift[]>;
  /** The person's roles at this store, from the signed store pack (null: the pack does not know them). */
  readonly rolesOf: (userId: string) => readonly string[] | null;
  /** Their own till PIN, checked by the till's PIN register (same guess limits); holding `authority`. */
  readonly verifyPin: (userId: string, pin: string, authority: string) => Promise<{ readonly ok: true } | { readonly ok: false; readonly laneMessage: string }>;
  /** Append one record to update-requests.log, durably. Throws when it cannot. */
  readonly record: (entry: Record<string, unknown>) => Promise<void>;
  /** Leave the accepted request for the updater (update-request.json). Throws when it cannot. */
  readonly leaveRequest: (request: Record<string, unknown>) => Promise<void>;
  readonly now: () => string;
  /**
   * CR-01 step 5 (OI-10 · OB-750): whether the licence lets a new version be installed now (false only in reduced mode).
   * Absent: no licence check (a box with no licence screen).
   */
  readonly licenceAllowsUpdates?: () => boolean;
  /** D-172 · OB-948: what status\go-back.json says (absent: this box offers no going back). */
  readonly goBack?: () => GoBackView | undefined;
  /** D-172: the version this PC runs (release.json beside the program), when known. */
  readonly running?: () => string | null;
  /** D-172: true while a request waits for the updater or an update runs — a second request is never left over it. */
  readonly busy?: () => boolean;
  /** D-206 · OB-989: the store computer's own login — until when, and the updater's word (absent: not shown). */
  readonly login?: () => StoreLoginView;
  /** D-206: leave the owner's "Renew now" for the updater (login-renew-request.json). Throws when it cannot. */
  readonly leaveLoginRequest?: (request: Record<string, unknown>) => Promise<void>;
}

export type UpdateAnswer =
  | { readonly ok: true; readonly version: string; readonly en: string; readonly ta: string }
  | { readonly ok: false; readonly refusedBecause: UpdateRefusal; readonly en: string; readonly ta: string; readonly detail?: string };

const refused = (why: UpdateRefusal, detail?: string): UpdateAnswer => ({ ok: false, refusedBecause: why, ...REFUSAL_WORDS[why], ...(detail === undefined ? {} : { detail }) });

/**
 * The Update button's request, decided in order: owner → PIN → nothing open → a ready version. The record is written
 * BEFORE the answer, a refusal as much as a request (P-08 · OB-719); if it cannot be written, nothing is requested.
 */
export async function requestUpdate(deps: UpdateDeps, who: { readonly userId: string } | null, pin: unknown): Promise<UpdateAnswer> {
  const at = deps.now();
  const write = async (outcome: string, extra: Record<string, unknown>): Promise<boolean> => {
    try { await deps.record({ kind: 'update_request', at, userId: who?.userId ?? null, outcome, ...extra }); return true; } catch { return false; }
  };
  const refuse = async (why: UpdateRefusal, extra: Record<string, unknown> = {}, detail?: string): Promise<UpdateAnswer> => {
    const kept = await write(`refused:${why}`, extra);
    return kept ? refused(why, detail) : refused('not_recorded');
  };
  if (who === null) return refuse('not_signed_in');
  if (!(deps.rolesOf(who.userId) ?? []).includes(OWNER_ROLE)) return refuse('not_the_owner');
  const confirmed = await deps.verifyPin(who.userId, typeof pin === 'string' ? pin : '', UPDATE_AUTHORITY);
  if (!confirmed.ok) return refuse('pin_not_confirmed', {}, confirmed.laneMessage);
  if (deps.licenceAllowsUpdates !== undefined && !deps.licenceAllowsUpdates()) return refuse('licence_reduced');
  const open = await deps.openShifts();
  if (open.length > 0) {
    const tills = open.map((s) => `${s.tillId} (${s.custodian}, since ${s.openedAt})`).join(', ');
    return refuse('shift_open', { openShifts: open }, `Open: ${tills}.`);
  }
  const check = deps.check();
  if (check === undefined) return refuse('not_checked');
  if (check.state !== 'available' || check.latest === null || check.commit === undefined || check.sha256 === undefined) {
    return refuse('nothing_to_install', { checkState: check.state, latest: check.latest }, check.said);
  }
  const request = { kind: 'sre-store-pc-update-request-v1', requestedAt: at, requestedBy: who.userId, version: check.latest, tag: check.tag ?? null, commit: check.commit, sha256: check.sha256, from: check.running };
  if (!(await write('requested', { version: check.latest, from: check.running }))) return refused('not_recorded');
  try { await deps.leaveRequest(request); } catch {
    await write('refused:not_recorded', { version: check.latest, step: 'leave_request' });
    return refused('not_recorded');
  }
  return {
    ok: true, version: check.latest,
    en: `Update to version ${check.latest} is requested, in your name. The updater installs it and puts the old version back by itself if anything fails.`,
    ta: `பதிப்பு ${check.latest}-க்கு புதுப்பிக்க உங்கள் பெயரில் கோரப்பட்டது.`,
  };
}

/**
 * D-172 · OB-948 · OB-959: the owner's "Go back" request — decided in order: the owner → his own PIN again → nothing waiting or running → no till shift open (OB-718) → an earlier version kept whole AND able to read
 * the shop's data as it is now (status\go-back.json, for the version this PC runs) → the very version the confirm sheet
 * named → OB-959: in licence reduced mode, an earlier version that keeps the licence (so going back never lifts reduced
 * mode). Written down BEFORE the answer, every refusal too (in reduced mode, marked so); an accepted request is left for
 * the updater, which decides again for itself and goes the same safe way as its automatic undo. This page stops and
 * installs nothing.
 */
export async function requestGoBack(deps: UpdateDeps, who: { readonly userId: string } | null, pin: unknown, confirmedVersion: unknown): Promise<UpdateAnswer> {
  const at = deps.now();
  // OB-959: reduced mode no longer refuses going back by itself; it is written down with every record and the request.
  const reduced = deps.licenceAllowsUpdates !== undefined && !deps.licenceAllowsUpdates();
  const marked = reduced ? { licenceReduced: true } : {};
  const write = async (outcome: string, extra: Record<string, unknown>): Promise<boolean> => {
    try { await deps.record({ kind: 'go_back_request', at, userId: who?.userId ?? null, outcome, ...extra, ...marked }); return true; } catch { return false; }
  };
  const refuse = async (why: UpdateRefusal, extra: Record<string, unknown> = {}, detail?: string): Promise<UpdateAnswer> => {
    const kept = await write(`refused:${why}`, extra);
    return kept ? refused(why, detail) : refused('not_recorded');
  };
  if (who === null) return refuse('not_signed_in');
  if (!(deps.rolesOf(who.userId) ?? []).includes(OWNER_ROLE)) return refuse('not_the_owner');
  const confirmed = await deps.verifyPin(who.userId, typeof pin === 'string' ? pin : '', UPDATE_AUTHORITY);
  if (!confirmed.ok) return refuse('pin_not_confirmed', {}, confirmed.laneMessage);
  if (deps.busy?.() === true) return refuse('busy');
  const open = await deps.openShifts();
  if (open.length > 0) {
    const tills = open.map((s) => `${s.tillId} (${s.custodian}, since ${s.openedAt})`).join(', ');
    return refuse('shift_open', { openShifts: open }, `Open: ${tills}.`);
  }
  const running = deps.running?.() ?? deps.check()?.running ?? null;
  const g = deps.goBack?.();
  if (g === undefined || running === null || g.running !== running) return refuse('go_back_not_known', { running });
  if (g.state === 'none' || g.previous === null) return refuse('no_previous', { running }, g.said);
  if (g.state === 'not-safe') return refuse('data_moved_on', { running, previous: g.previous }, g.said);
  if (confirmedVersion !== g.previous) return refuse('go_back_changed', { running, previous: g.previous, confirmed: typeof confirmedVersion === 'string' ? confirmedVersion.slice(0, 20) : null });
  if (reduced && g.licence !== 'kept') return refuse('licence_not_kept', { running, previous: g.previous, licence: g.licence ?? null });
  const request = { kind: GO_BACK_REQUEST_KIND, requestedAt: at, requestedBy: who.userId, version: g.previous, from: running, ...marked };
  if (!(await write('requested', { version: g.previous, from: running }))) return refused('not_recorded');
  try { await deps.leaveRequest(request); } catch {
    await write('refused:not_recorded', { version: g.previous, step: 'leave_request' });
    return refused('not_recorded');
  }
  return {
    ok: true, version: g.previous,
    en: `Going back from version ${running} to version ${g.previous} is requested, in your name. The store computer starts within 5 minutes: it backs up first, and puts ${running} back by itself if anything fails.`,
    ta: `பதிப்பு ${running}-இலிருந்து பதிப்பு ${g.previous}-க்குத் திரும்பச் செல்ல உங்கள் பெயரில் கோரப்பட்டது. 5 நிமிடங்களுக்குள் தொடங்கும்; முதலில் காப்புப்பிரதி எடுக்கப்படும்.`,
  };
}

/**
 * D-206 · OB-989: the owner's "Renew now" — decided in order: the owner → his own PIN again → a login to renew → no till
 * shift open (the till service restarts) → written down BEFORE the answer (every refusal too) → left for the updater.
 */
export async function requestLoginRenewal(deps: UpdateDeps, who: { readonly userId: string } | null, pin: unknown): Promise<UpdateAnswer> {
  const at = deps.now();
  const write = async (outcome: string, extra: Record<string, unknown>): Promise<boolean> => {
    try { await deps.record({ kind: 'login_renew_request', at, userId: who?.userId ?? null, outcome, ...extra }); return true; } catch { return false; }
  };
  const refuse = async (why: UpdateRefusal, extra: Record<string, unknown> = {}, detail?: string): Promise<UpdateAnswer> => {
    const kept = await write(`refused:${why}`, extra);
    return kept ? refused(why, detail) : refused('not_recorded');
  };
  if (who === null) return refuse('not_signed_in');
  if (!(deps.rolesOf(who.userId) ?? []).includes(OWNER_ROLE)) return refuse('not_the_owner');
  const confirmed = await deps.verifyPin(who.userId, typeof pin === 'string' ? pin : '', UPDATE_AUTHORITY);
  if (!confirmed.ok) return refuse('pin_not_confirmed', {}, confirmed.laneMessage);
  if (deps.leaveLoginRequest === undefined || deps.login === undefined || deps.login().endsAt === null) return refuse('no_login');
  const open = await deps.openShifts();
  if (open.length > 0) {
    const tills = open.map((s) => `${s.tillId} (${s.custodian}, since ${s.openedAt})`).join(', ');
    return refuse('shift_open', { openShifts: open }, `Open: ${tills}.`);
  }
  const request = { kind: LOGIN_RENEW_REQUEST_KIND, requestedAt: at, requestedBy: who.userId };
  if (!(await write('requested', {}))) return refused('not_recorded');
  try { await deps.leaveLoginRequest(request); } catch {
    await write('refused:not_recorded', { step: 'leave_request' });
    return refused('not_recorded');
  }
  return {
    ok: true, version: '',
    en: 'Renewing the store computer\'s login is requested, in your name. It is done within 5 minutes; the till service restarts, so the tills pause for a few seconds.',
    ta: 'கடைக் கணினியின் உள்நுழைவைப் புதுப்பிக்க உங்கள் பெயரில் கோரப்பட்டது. 5 நிமிடங்களுக்குள் நடக்கும்; பணப்பெட்டிகள் சில விநாடிகள் நிற்கும்.',
  };
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export interface UpdatePageView {
  readonly check: UpdateCheckView | undefined;
  readonly isOwner: boolean;
  readonly displayName: string;
  readonly openShifts: readonly OpenShift[];
  /** True when the updater (step 3d) is not set up on this PC: the page says so beside the button. */
  readonly updaterPending: boolean;
  /** The updater's latest word, when there is one (step 3d). */
  readonly progress?: UpdateProgressView | undefined;
  /** When a request is waiting for the updater: the time it was made. */
  readonly waitingSince?: string | undefined;
  /** D-172 · OB-948: what can be gone back to (status\go-back.json), and the version this PC runs. */
  readonly goBack?: GoBackView | undefined;
  readonly running?: string | null | undefined;
  /** D-172: what the waiting request asks for — an update (default) or going back. */
  readonly waitingFor?: 'update' | 'go-back' | undefined;
  /** OB-959: the licence is in reduced mode — Update is shown as refused; Go back stays offered (when it keeps the licence). */
  readonly licenceReduced?: boolean | undefined;
  /** D-206 · OB-989: the store computer's own login (absent: the part is not shown). */
  readonly login?: StoreLoginView | undefined;
}

/** D-206 · OB-989: the "login" part — until when, that it renews itself, the updater's word, and "Renew now". */
function loginPart(v: UpdatePageView): string {
  const l = v.login;
  if (l === undefined) return '';
  const head = '<h2 id="login-title"><span lang="en">The store computer\'s login to its books</span><span lang="ta">கடைக் கணினியின் கணக்கு உள்நுழைவு</span></h2>';
  if (l.endsAt === null) return `${head}<p class="note" id="login-none"><span lang="en">${esc(REFUSAL_WORDS.no_login.en.replace(' Nothing was requested.', ''))}</span><span lang="ta">${esc(REFUSAL_WORDS.no_login.ta.replace(' எதுவும் கோரப்படவில்லை.', ''))}</span></p>`;
  const left = Math.floor((Date.parse(l.endsAt) - Date.parse(l.now)) / 86_400_000);
  const day = esc(shopDateIn(l.endsAt)); // the day it ends, in the shop's own calendar (M01-FR-02)
  const valid = left < 0
    ? `<p class="warn" id="login-ends"><span lang="en">It ended on ${day}. Till sales are kept and wait; it is renewed at the first check with every till shift closed.</span><span lang="ta">இது ${day} அன்று முடிந்தது. விற்பனைகள் காத்திருக்கும்; எல்லா ஷிஃப்டுகளும் மூடியதும் புதுப்பிக்கப்படும்.</span></p>`
    : `<p class="${left <= LOGIN_RENEW_BEFORE_DAYS ? 'warn' : 'ok'}" id="login-ends"><span lang="en">Valid until ${day} (${left} day${left === 1 ? '' : 's'} left). It renews itself ${LOGIN_RENEW_BEFORE_DAYS} days before that, at a time no till shift is open.</span><span lang="ta">${day} வரை செல்லும் (${left} நாள்). ${LOGIN_RENEW_BEFORE_DAYS} நாள் முன்பே, எந்த ஷிஃப்டும் திறந்திருக்காத போது தானாகப் புதுப்பிக்கப்படும்.</span></p>`;
  const word = l.status === undefined || l.status.state === 'valid' || l.status.state === 'not-connected' ? ''
    : `<p class="${l.status.state === 'renewed' ? 'ok' : l.status.state === 'waiting' ? 'note' : 'warn'}" id="login-said">${esc(l.status.said)} <span class="note">(${esc(l.status.checkedAt)})</span></p>`;
  if (l.waitingSince !== undefined) return `${head}${valid}${word}<p class="note" id="login-waiting"><span lang="en">Renew now was asked for at ${esc(l.waitingSince)}; the store computer does it within 5 minutes, once every till shift is closed.</span><span lang="ta">கோரிக்கை பெறப்பட்டது; 5 நிமிடங்களுக்குள் நடக்கும்.</span></p>`;
  if (!v.isOwner) return `${head}${valid}${word}<p class="note" id="login-owner-only"><span lang="en">Only the owner may renew it by hand.</span><span lang="ta">உரிமையாளர் மட்டுமே கையால் புதுப்பிக்கலாம்.</span></p>`;
  return [
    head, valid, word,
    '<form id="login-form" autocomplete="off">',
    `<label for="login-pin"><span lang="en">${esc(v.displayName)}, to renew it now, type your own till PIN</span><span lang="ta">இப்போது புதுப்பிக்க உங்கள் PIN-ஐ உள்ளிடவும்</span></label>`,
    '<input id="login-pin" name="pin" type="password" inputmode="numeric" maxlength="12" required>',
    `<button type="submit" class="second" id="login-renew"${v.openShifts.length > 0 ? ' disabled' : ''}><span lang="en">Renew now</span><span lang="ta">இப்போது புதுப்பிக்கவும்</span></button>`,
    '<p id="login-answer" role="status" aria-live="polite"></p>',
    '</form>',
    '<script>',
    "document.getElementById('login-form').addEventListener('submit',async function(e){e.preventDefault();",
    "var a=document.getElementById('login-answer'),b=document.getElementById('login-renew'),p=document.getElementById('login-pin');b.disabled=true;a.textContent='…';",
    `try{var r=await fetch('${UPDATE_PATHS.renewLogin}',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({pin:p.value})});`,
    "var o=await r.json();var ta=document.documentElement.lang==='ta';a.textContent=ta?o.ta:o.en+(o.detail?' '+o.detail:'');a.className=o.ok?'ok':'warn';}catch(x){a.textContent=document.documentElement.lang==='ta'?'கடைக் கணினி பதிலளிக்கவில்லை. எதுவும் கோரப்படவில்லை.':'The store computer did not answer. Nothing was requested.';a.className='warn';}",
    "p.value='';b.disabled=false;});",
    '</script>',
  ].join('');
}

const PROGRESS_WORDS: Readonly<Record<UpdateProgressView['state'], { readonly en: string; readonly ta: string; readonly tone: string }>> = Object.freeze({
  working: { en: 'Updating now', ta: 'இப்போது புதுப்பிக்கப்படுகிறது', tone: 'amber' },
  updated: { en: 'Updated', ta: 'புதுப்பிக்கப்பட்டது', tone: 'green' },
  refused: { en: 'The update was not started', ta: 'புதுப்பிப்பு தொடங்கப்படவில்லை', tone: 'amber' },
  'rolled-back': { en: 'The update did not work — the old version was put back by itself', ta: 'புதுப்பிப்பு வேலை செய்யவில்லை — பழைய பதிப்பு தானாகத் திரும்ப வைக்கப்பட்டது', tone: 'amber' },
  'rollback-failed': { en: 'THE UPDATE FAILED AND THE OLD VERSION COULD NOT BE PUT BACK — call for help now', ta: 'புதுப்பிப்பு தோல்வி; பழைய பதிப்பைத் திரும்ப வைக்க முடியவில்லை — உடனே உதவி அழைக்கவும்', tone: 'red' },
  'gone-back': { en: 'Went back', ta: 'முந்தைய பதிப்புக்குத் திரும்பியது', tone: 'green' },
});

/** D-172: the updater's word when it is about going back (its `act` is 'go-back'). */
const GO_BACK_PROGRESS_WORDS: Readonly<Record<UpdateProgressView['state'], { readonly en: string; readonly ta: string; readonly tone: string }>> = Object.freeze({
  working: { en: 'Going back now', ta: 'இப்போது முந்தைய பதிப்புக்குத் திரும்புகிறது', tone: 'amber' },
  updated: { en: 'Went back', ta: 'முந்தைய பதிப்புக்குத் திரும்பியது', tone: 'green' },
  'gone-back': { en: 'Went back', ta: 'முந்தைய பதிப்புக்குத் திரும்பியது', tone: 'green' },
  refused: { en: 'Going back was not started', ta: 'திரும்பச் செல்வது தொடங்கப்படவில்லை', tone: 'amber' },
  'rolled-back': { en: 'Going back did not work — the version you had was put back by itself', ta: 'திரும்பச் செல்வது வேலை செய்யவில்லை — இருந்த பதிப்பு தானாகத் திரும்ப வைக்கப்பட்டது', tone: 'amber' },
  'rollback-failed': { en: 'GOING BACK FAILED AND THE VERSION YOU HAD COULD NOT BE PUT BACK — call for help now', ta: 'திரும்பச் செல்வது தோல்வி; இருந்த பதிப்பைத் திரும்ப வைக்க முடியவில்லை — உடனே உதவி அழைக்கவும்', tone: 'red' },
});

/** D-172 · OB-948: the "Go back" part of the page — the owner's button, its confirm sheet, or why there is none. */
function goBackPart(v: UpdatePageView, busy: boolean): string {
  const g = v.goBack;
  const running = v.running ?? v.check?.running ?? null;
  const head = '<h2 id="go-back-title"><span lang="en">Go back to the previous version</span><span lang="ta">முந்தைய பதிப்புக்குத் திரும்புதல்</span></h2>';
  const note = (id: string, cls: string, en: string, ta: string): string => `${head}<p class="${cls}" id="${id}"><span lang="en">${esc(en)}</span><span lang="ta">${esc(ta)}</span></p>`;
  if (busy) return '';
  if (g === undefined || running === null || g.running !== running) return note('go-back-unknown', 'note', REFUSAL_WORDS.go_back_not_known.en.replace(' Nothing was changed.', ''), REFUSAL_WORDS.go_back_not_known.ta.replace(' எதுவும் மாற்றப்படவில்லை.', ''));
  if (g.state === 'none' || g.previous === null) return note('go-back-none', 'note', 'There is no earlier version kept on this PC to go back to. One is kept by itself at every update.', 'திரும்பச் செல்ல முந்தைய பதிப்பு எதுவும் இந்தக் கணினியில் இல்லை. ஒவ்வொரு புதுப்பிப்பிலும் ஒன்று தானாக வைக்கப்படும்.');
  if (g.state === 'not-safe') {
    return note('go-back-not-safe', 'warn', `Version ${g.previous} is kept on this PC, but it cannot be put back: the shop's data has moved on in a way it cannot read. Going back is refused so that no data is at risk. If this version misbehaves, use Sheet 1 (old till only) and call for help.`,
      `பதிப்பு ${g.previous} இந்தக் கணினியில் உள்ளது, ஆனால் அதைத் திரும்ப வைக்க முடியாது: அதனால் படிக்க முடியாத வகையில் கடையின் தரவு மாறிவிட்டது. தரவுக்கு ஆபத்து வராமல் இருக்க இது மறுக்கப்படுகிறது. தேவைப்பட்டால் தாள் 1-ஐப் பயன்படுத்தி உதவி அழைக்கவும்.`);
  }
  if (v.licenceReduced === true && g.licence !== 'kept') {
    return note('go-back-licence-not-kept', 'warn', `Version ${g.previous} is kept on this PC, but the licence is in reduced mode and that version would not keep it (it does not carry the same licence check), so it is not offered. Load a licence (or a renewal) on the Licence screen.`,
      `பதிப்பு ${g.previous} இந்தக் கணினியில் உள்ளது; ஆனால் உரிமம் குறைந்த பயன்முறையில் உள்ளது, அந்தப் பதிப்பு அதே உரிமச் சரிபார்ப்பைக் கொண்டிருக்கவில்லை, அதனால் அது வழங்கப்படவில்லை. உரிமத் திரையில் உரிமம் (அல்லது புதுப்பித்தல்) ஏற்றவும்.`);
  }
  if (!v.isOwner) return note('go-back-owner-only', 'note', `Version ${g.previous} is kept on this PC. Only the owner may go back to it.`, `பதிப்பு ${g.previous} இந்தக் கணினியில் உள்ளது. உரிமையாளர் மட்டுமே அதற்குத் திரும்ப முடியும்.`);
  const prev = esc(g.previous);
  const run = esc(running);
  return [
    head,
    `<p class="note" id="go-back-note"><span lang="en">Version ${prev} is kept whole on this PC and can run on the shop's data as it is now. Use this only if version ${run} misbehaves.</span><span lang="ta">பதிப்பு ${prev} இந்தக் கணினியில் முழுமையாக உள்ளது; கடையின் தற்போதைய தரவில் இயங்கும். பதிப்பு ${run} சரியாக வேலை செய்யவில்லை என்றால் மட்டும் பயன்படுத்தவும்.</span></p>`,
    `<button type="button" class="second" id="go-back-button"${v.openShifts.length > 0 ? ' disabled' : ''}><span lang="en">Go back to ${prev}</span><span lang="ta">${prev}-க்குத் திரும்பவும்</span></button>`,
    // The confirm sheet: both versions named, what happens, the owner's own PIN, and the one act.
    `<form id="go-back-sheet" class="sheet" autocomplete="off" hidden data-version="${prev}">`,
    `<h3><span lang="en">Go back from version ${run} to version ${prev}?</span><span lang="ta">பதிப்பு ${run}-இலிருந்து பதிப்பு ${prev}-க்குத் திரும்பவா?</span></h3>`,
    '<ul>',
    '<li><span lang="en">Every till must be closed. The till pauses for a few minutes.</span><span lang="ta">எல்லா பணப்பெட்டிகளும் மூடப்பட்டிருக்க வேண்டும். சில நிமிடங்கள் பணப்பெட்டி நிற்கும்.</span></li>',
    '<li><span lang="en">A backup is taken to the backup drive first. No backup, no going back.</span><span lang="ta">முதலில் காப்புப்பிரதி எடுக்கப்படும். காப்புப்பிரதி இல்லையெனில் திரும்புதல் இல்லை.</span></li>',
    `<li><span lang="en">Only the program changes; the shop's data is not touched. Version ${run} stays kept on this PC, and comes back by itself if anything fails.</span><span lang="ta">நிரல் மட்டுமே மாறும்; கடையின் தரவு தொடப்படாது. பதிப்பு ${run} இந்தக் கணினியில் வைக்கப்படும்; ஏதேனும் தோல்வியடைந்தால் தானாகத் திரும்பும்.</span></li>`,
    '</ul>',
    `<label for="go-back-pin"><span lang="en">${esc(v.displayName)}, type your own till PIN to confirm</span><span lang="ta">உறுதிசெய்ய உங்கள் PIN-ஐ உள்ளிடவும்</span></label>`,
    '<input id="go-back-pin" name="pin" type="password" inputmode="numeric" maxlength="12" required>',
    `<div class="row"><button type="submit" id="go-back-confirm"><span lang="en">Yes, go back to ${prev}</span><span lang="ta">ஆம், ${prev}-க்குத் திரும்பவும்</span></button>`,
    '<button type="button" class="second" id="go-back-cancel"><span lang="en">Cancel</span><span lang="ta">ரத்து</span></button></div>',
    '<p id="go-back-answer" role="status" aria-live="polite"></p>',
    '</form>',
    '<script>',
    "(function(){var s=document.getElementById('go-back-sheet'),o=document.getElementById('go-back-button'),c=document.getElementById('go-back-cancel'),p=document.getElementById('go-back-pin'),a=document.getElementById('go-back-answer'),y=document.getElementById('go-back-confirm');",
    "o.addEventListener('click',function(){s.hidden=false;o.hidden=true;p.focus();});",
    "c.addEventListener('click',function(){s.hidden=true;o.hidden=false;p.value='';a.textContent='';});",
    "s.addEventListener('submit',async function(e){e.preventDefault();y.disabled=true;a.textContent='…';",
    `try{var r=await fetch('${UPDATE_PATHS.goBack}',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({pin:p.value,version:s.getAttribute('data-version')})});`,
    "var j=await r.json();var ta=document.documentElement.lang==='ta';a.textContent=ta?j.ta:j.en+(j.detail?' '+j.detail:'');a.className=j.ok?'ok':'warn';if(j.ok){c.hidden=true;y.hidden=true;}}catch(x){a.textContent=document.documentElement.lang==='ta'?'கடைக் கணினி பதிலளிக்கவில்லை. எதுவும் கோரப்படவில்லை.':'The store computer did not answer. Nothing was requested.';a.className='warn';}",
    "p.value='';y.disabled=false;});})();",
    '</script>',
  ].join('');
}

/** The page, one language at a time (OB-855). Server-rendered; one small script posts the request as JSON from this page only. */
export function updatePage(v: UpdatePageView): string {
  const c = v.check;
  const headline = c === undefined
    ? { en: 'This PC has not checked for a new version yet.', ta: 'இந்தக் கணினி இன்னும் சரிபார்க்கவில்லை.', tone: 'grey' }
    : c.state === 'available' ? { en: `A new version is ready: ${c.latest}`, ta: `புதிய பதிப்பு தயார்: ${c.latest}`, tone: 'green' }
      : c.state === 'up-to-date' ? { en: 'Up to date', ta: 'புதுப்பித்த நிலையில் உள்ளது', tone: 'green' }
        : c.state === 'not-installable' ? { en: 'A newer version exists but cannot be installed', ta: 'புதிய பதிப்பு உள்ளது, ஆனால் நிறுவ முடியாது', tone: 'amber' }
          : { en: 'Could not check for a new version', ta: 'புதிய பதிப்பைச் சரிபார்க்க முடியவில்லை', tone: 'amber' };
  const facts = c === undefined ? '' : [
    '<table>',
    `<tr><th><span lang="en">This PC runs</span><span lang="ta">இயங்கும் பதிப்பு</span></th><td><code>${esc(c.running ?? 'unknown')}</code></td></tr>`,
    `<tr><th><span lang="en">Newest found</span><span lang="ta">கிடைத்த புதிய பதிப்பு</span></th><td><code>${esc(c.latest ?? '—')}</code></td></tr>`,
    `<tr><th><span lang="en">Checked at</span><span lang="ta">சரிபார்த்த நேரம்</span></th><td>${esc(c.checkedAt)}</td></tr>`,
    `<tr><th><span lang="en">What the check said</span><span lang="ta">சரிபார்ப்பு கூறியது</span></th><td>${esc(c.said)}</td></tr>`,
    '</table>',
  ].join('');
  const pr = v.progress;
  const progress = [
    v.waitingSince === undefined ? '' : `<p class="note" id="waiting"><span lang="en">${v.waitingFor === 'go-back' ? 'Going back' : 'An update'} was asked for at ${esc(v.waitingSince)}; the store computer starts it within 5 minutes.</span><span lang="ta">கோரிக்கை பெறப்பட்டது; 5 நிமிடங்களுக்குள் தொடங்கும்.</span></p>`,
    pr === undefined ? '' : (() => {
      const w = (pr.act === 'go-back' ? GO_BACK_PROGRESS_WORDS : PROGRESS_WORDS)[pr.state];
      return `<h2 class="${w.tone}" id="progress"><span lang="en">${esc(w.en)}: ${esc(pr.version)}</span><span lang="ta">${esc(w.ta)}</span></h2><p id="progress-said">${esc(pr.said)} <span class="note">(${esc(pr.at)})</span></p>`;
    })(),
  ].join('');
  const shifts = v.openShifts.length === 0 ? '' : `<p class="warn" id="shifts"><span lang="en">${esc(REFUSAL_WORDS.shift_open.en)}</span><span lang="ta">${esc(REFUSAL_WORDS.shift_open.ta)}</span><br>${v.openShifts.map((s) => `${esc(s.tillId)} — ${esc(s.custodian)}`).join('<br>')}</p>`;
  // While a request waits or an update runs, there is nothing to press.
  const busy = v.waitingSince !== undefined || v.progress?.state === 'working';
  const action = busy || c?.state !== 'available' ? '' : !v.isOwner
    ? `<p class="note" id="owner-only"><span lang="en">${esc(REFUSAL_WORDS.not_the_owner.en)}</span><span lang="ta">${esc(REFUSAL_WORDS.not_the_owner.ta)}</span></p>`
    // OB-959: in reduced mode an update stays refused — its own words in place of a button that could only be refused.
    : v.licenceReduced === true
      ? `<p class="warn" id="update-licence-reduced"><span lang="en">${esc(REFUSAL_WORDS.licence_reduced.en)}</span><span lang="ta">${esc(REFUSAL_WORDS.licence_reduced.ta)}</span></p>`
    : [
      '<form id="update-form" autocomplete="off">',
      `<label for="pin"><span lang="en">${esc(v.displayName)}, type your own till PIN to confirm</span><span lang="ta">உறுதிசெய்ய உங்கள் PIN-ஐ உள்ளிடவும்</span></label>`,
      '<input id="pin" name="pin" type="password" inputmode="numeric" maxlength="12" required>',
      `<button type="submit" id="update-button"${v.openShifts.length > 0 ? ' disabled' : ''}><span lang="en">Update to ${esc(c.latest ?? '')}</span><span lang="ta">புதுப்பிக்கவும்</span></button>`,
      v.updaterPending
        ? '<p class="warn" id="updater-pending"><span lang="en">The updater is not set up on this PC, so a request would wait and nothing would be installed. Run SRE-Setup.exe once more as administrator.</span><span lang="ta">இந்தக் கணினியில் புதுப்பிப்பான் அமைக்கப்படவில்லை; SRE-Setup.exe-ஐ மீண்டும் இயக்கவும்.</span></p>'
        : '<p class="note" id="updater-note"><span lang="en">After you press Update, the store computer starts within 5 minutes: it backs up, installs, checks, and puts the old version back by itself if anything fails. The till pauses for a few minutes.</span><span lang="ta">5 நிமிடங்களுக்குள் தொடங்கும்; ஏதேனும் தோல்வியடைந்தால் பழைய பதிப்பு தானாகத் திரும்பும்.</span></p>',
      '<p id="answer" role="status" aria-live="polite"></p>',
      '</form>',
      '<script>',
      "document.getElementById('update-form').addEventListener('submit',async function(e){e.preventDefault();",
      "var a=document.getElementById('answer'),b=document.getElementById('update-button'),p=document.getElementById('pin');b.disabled=true;a.textContent='…';",
      `try{var r=await fetch('${UPDATE_PATHS.request}',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({pin:p.value})});`,
      "var o=await r.json();var ta=document.documentElement.lang==='ta';a.textContent=ta?o.ta:o.en+(o.detail?' '+o.detail:'');a.className=o.ok?'ok':'warn';}catch(x){a.textContent=document.documentElement.lang==='ta'?'கடைக் கணினி பதிலளிக்கவில்லை. எதுவும் கோரப்படவில்லை.':'The store computer did not answer. Nothing was requested.';a.className='warn';}",
      "p.value='';b.disabled=false;});",
      '</script>',
    ].join('');
  return withOneLanguage([
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Software update</title>',
    '<style>body{font:16px/1.5 system-ui,"Segoe UI","Nirmala UI",sans-serif;margin:0;background:#f5f6f8;color:#1b1f24}main{max-width:720px;margin:24px auto;padding:0 16px}',
    'h1{font-size:22px;margin:0 0 8px}h2{font-size:19px;margin:16px 0 8px}.green{color:#1d6b3a}.amber{color:#8a4b00}.grey{color:#5b6470}',
    'table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #d6dae0;border-radius:8px}th,td{text-align:left;padding:10px 12px;border-top:1px solid #d6dae0;vertical-align:top}th{width:40%;font-weight:600}',
    'label{display:block;margin-top:16px;font-weight:600}input{font-size:20px;padding:8px;width:12em;margin:8px 0}button{font-size:18px;padding:12px 20px;min-height:48px;border:0;border-radius:8px;background:#1d6b3a;color:#fff;cursor:pointer}button[disabled]{opacity:.5;cursor:default}',
    '.red{color:#8a1f11}.warn{color:#8a1f11;font-weight:600}.ok{color:#1d6b3a;font-weight:600}.note{color:#5b6470}',
    'button.second{background:#fff;color:#1b1f24;border:1px solid #9aa3ad}.sheet{background:#fff;border:2px solid #8a4b00;border-radius:8px;padding:12px 16px;margin-top:12px}.sheet h3{margin:0 0 8px;font-size:18px}.row{display:flex;gap:12px;flex-wrap:wrap}</style>',
    '</head><body><main>',
    '<h1><span lang="en">Software update</span><span lang="ta">மென்பொருள் புதுப்பிப்பு</span></h1>',
    `<h2 class="${headline.tone}" id="headline"><span lang="en">${esc(headline.en)}</span><span lang="ta">${esc(headline.ta)}</span></h2>`,
    progress, facts, shifts, action, v.goBack === undefined && v.running === undefined ? '' : goBackPart(v, busy), loginPart(v),
    '<p class="note"><span lang="en">Only the owner may update or go back, with his own PIN, and never while a till shift is open. Every request is written down on this PC.</span><span lang="ta">உரிமையாளர் மட்டுமே, தன் PIN-உடன், எந்த ஷிஃப்டும் திறந்திருக்காத போது புதுப்பிக்கலாம் அல்லது திரும்பச் செல்லலாம்.</span></p>',
    '</main></body></html>',
  ].join(''));
}
