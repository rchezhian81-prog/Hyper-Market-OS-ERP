// THE STORE COMPUTER RENEWS ITS OWN HEAD-OFFICE LOGIN — D-206 option A (owner, 12 Dec 2026, in writing: "Have the store
// computer renew its login automatically") · OB-989 · FND-03 / SEC-04 · P-01 · P-04 · P-08 · hard rules #1 #4 #6.
//
// The till service's own login to the books (CLOUD_API_TOKEN in till.env) lasts 30 days. Before this, nothing renewed it:
// a typed command was needed, and until then the till's sales stayed queued and never reached the books.
//
// Now the updater's 5-minute task ("SRE\Software update", as Windows itself, SYSTEM — the only account that may read the
// shop's signing key and restart the till service) also looks after this login, every pass:
//
//   • it reads the login's own end date (its `exp`; the login itself is never written down or shown anywhere);
//   • when 7 days or fewer are left (RENEW_BEFORE_DAYS), or the owner pressed "Renew now" on the Software update page with
//     his own PIN (a request left in the till's data folder, treated as a WISH, like an update request), it is DUE;
//   • a due renewal waits while any till shift is open, or while the till does not say (OB-718's rule, the same as an
//     update): restarting the till service mid-shift would interrupt the counters. Sales are never at risk either way — a
//     sale commits on the till's disk first (hard rule #1) and stays queued until the books take it;
//   • with no shift open it makes a NEW 30-day login, for the same shop and the same store, with the shop's own key (the
//     same way `till:install --store` makes the first one), writes it into till.env (every other line kept exactly), and
//     restarts the till service so it is used (a refused login is forgotten on restart: box-login-gate.ts);
//   • every renewal, every wait (once per reason, not every 5 minutes) and every refusal is appended to
//     <data>\updates\login-renewals.log — never rewritten, never deleted (hard rule #6). The owner's request is taken
//     into <data>\updates\login-renewals\ and kept. status\store-login.json tells the page the end date and the latest word.
//
// The old login stays valid until its own end (at most 7 days later): nothing else holds it, and head office can revoke it
// by its id (`jti`, recorded here) if the PC is ever lost (GAP-SEC-05). Node built-ins only; everything that touches
// Windows arrives in `deps`, so the tests drive it on a pretend Windows.

import { loadSettings, pathFor } from './store-computer.mjs';
import { tillFolders } from './store-computer-recovery.mjs';
import { SERVICES, serviceState } from './store-computer-services.mjs';
import { STORE_TOKEN_HOURS, storeTokenMinter, updateTillEnv } from '../install-till.mjs';

/** A login with this many days or fewer left is renewed (at the first pass with no till shift open). */
export const RENEW_BEFORE_DAYS = 7;
/** What the Software update page leaves when the owner presses "Renew now" (in the till's data folder). */
export const LOGIN_RENEW_REQUEST_FILE = 'login-renew-request.json';
export const LOGIN_RENEW_REQUEST_KIND = 'sre-store-pc-login-renew-request-v1';
/** An owner's request older than this is not acted on (he expects it now, not tomorrow). */
export const LOGIN_REQUEST_MAX_AGE_MS = 60 * 60_000;
/** What the page reads: the login's end date and the latest word (status folder). */
export const LOGIN_STATUS_FILE = 'store-login.json';
export const LOGIN_STATUS_KIND = 'sre-store-pc-login-v1';
/** The append-only record of every renewal, wait and refusal (in the data folder's updates\). */
export const LOGIN_LOG = 'login-renewals.log';
export const LOGIN_REQUESTS_DIR = 'login-renewals';
const DAY_MS = 24 * 60 * 60_000;
const TILL_STOP_WAIT_S = 60;
const TILL_ANSWER_WAIT_MS = 2 * 60_000;

/** The claims of a login, read (never verified here — head office verifies); undefined when it is not one. */
export function loginClaims(token) {
  const parts = String(token ?? '').trim().split('.');
  if (parts.length !== 3) return undefined;
  try {
    const c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return c !== null && typeof c === 'object' && Number.isFinite(c.exp) ? c : undefined;
  } catch { return undefined; }
}

/** The owner's "Renew now" request as the page left it, checked. { request } or { refuse }. */
export function checkLoginRequest(r, now) {
  if (r === null || typeof r !== 'object' || r.kind !== LOGIN_RENEW_REQUEST_KIND) return { refuse: 'the request is not one this PC understands' };
  if (typeof r.requestedBy !== 'string' || r.requestedBy.trim() === '') return { refuse: 'the request does not say who made it' };
  const at = Date.parse(String(r.requestedAt ?? ''));
  if (!Number.isFinite(at)) return { refuse: 'the request does not say when it was made' };
  const age = now.getTime() - at;
  if (age > LOGIN_REQUEST_MAX_AGE_MS) return { refuse: `the request was made at ${r.requestedAt}, more than ${LOGIN_REQUEST_MAX_AGE_MS / 60_000} minutes ago — press Renew now again` };
  if (age < -5 * 60_000) return { refuse: `the request is dated in the future (${r.requestedAt}) — this PC's clock may be wrong` };
  return { request: r };
}

const readJson = (fs, f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return undefined; } };

/** Every till whose shift is open, by the till's own answer — or { unknown } when the till does not say. */
async function shiftsOpen(deps, port) {
  try {
    const r = await deps.fetch(`http://127.0.0.1:${port}/update/open-shifts`);
    const o = await r.json();
    if (r.ok && o?.kind === 'sre-open-shifts-v1' && Array.isArray(o.open)) return { open: o.open.map((s) => String(s?.tillId ?? s)) };
  } catch { /* the till did not answer */ }
  return { unknown: true };
}

async function tillAnswers(deps, port) {
  const deadline = deps.now().getTime() + TILL_ANSWER_WAIT_MS;
  for (;;) {
    try { const r = await deps.fetch(`http://127.0.0.1:${port}/pos/`); if (r.ok) return true; } catch { /* not yet */ }
    if (deps.now().getTime() >= deadline) return false;
    await deps.sleep(2_000);
  }
}

/**
 * One pass (called by the updater's 5-minute task, before it looks for an update request). Never throws; returns what it
 * did: 'not-connected' · 'valid' · 'waiting' · 'renewed' · 'refused' · 'problem'.
 */
export async function renewStoreLogin(deps, L) {
  const { fs } = deps;
  const p = pathFor(deps.platform);
  const now = deps.now();
  const at = now.toISOString();
  const statusFile = p.join(L.statusDir, LOGIN_STATUS_FILE);
  const logDir = p.join(L.dataRoot, 'updates');
  const logFile = p.join(logDir, LOGIN_LOG);
  const before = readJson(fs, statusFile);
  const log = (entry) => { fs.mkdirSync(logDir, { recursive: true }); fs.appendFileSync(logFile, `${JSON.stringify({ at, ...entry })}\n`); };
  const status = (state, said, extra = {}) => {
    fs.mkdirSync(L.statusDir, { recursive: true });
    fs.writeFileSync(statusFile, `${JSON.stringify({ kind: LOGIN_STATUS_KIND, checkedAt: at, state, said, renewBeforeDays: RENEW_BEFORE_DAYS, ...extra }, null, 2)}\n`);
  };
  try {
    const till = tillFolders(deps, L);
    if (!till.installed || L.tillEnv === undefined) return 'not-connected';
    const token = String(till.env.CLOUD_API_TOKEN ?? '').trim();
    const port = Number(till.env.EDGE_SCREEN_PORT || 8091);
    const requestFile = p.join(till.edgeData, LOGIN_RENEW_REQUEST_FILE);
    const asked = fs.existsSync(requestFile) ? readJson(fs, requestFile) ?? null : undefined;
    const claims = loginClaims(token);
    if (token === '' || claims === undefined) {
      status('not-connected', 'This store computer is not connected to its books yet, so it has no login to renew.', { expiresAt: null });
      if (asked !== undefined) takeRequest(deps, L, requestFile, asked, 'refused: this store computer has no login to renew yet', log);
      return 'not-connected';
    }
    const expiresAt = new Date(claims.exp * 1000).toISOString();
    const left = claims.exp * 1000 - now.getTime();
    // The owner's request, checked first: one too old (or unreadable) is taken, kept and refused by name.
    let request;
    if (asked !== undefined) {
      const c = checkLoginRequest(asked, now);
      if (c.refuse !== undefined) {
        takeRequest(deps, L, requestFile, asked, `refused: ${c.refuse}`, log);
        status('refused', `Renew now was not done: ${c.refuse}.`, { expiresAt });
        return 'refused';
      }
      request = c.request;
    }
    const due = request !== undefined || left <= RENEW_BEFORE_DAYS * DAY_MS;
    if (!due) {
      status('valid', `The store computer's login is valid until ${expiresAt}. It renews itself ${RENEW_BEFORE_DAYS} days before that, at a time no till shift is open.`, { expiresAt });
      return 'valid';
    }
    const because = request !== undefined ? `the owner (${request.requestedBy}) pressed Renew now` : left <= 0 ? 'it has ended' : `${Math.max(0, Math.ceil(left / DAY_MS))} day(s) are left`;
    // Wait while a till shift is open, or while the till does not say (never "not known" taken as "closed").
    const shifts = await shiftsOpen(deps, port);
    if (shifts.unknown === true || shifts.open.length > 0) {
      const why = shifts.unknown === true ? 'the till service did not say whether any till shift is open' : `a till shift is open (${shifts.open.join(', ')})`;
      const said = `The store computer's login is due for renewal (${because}) and waits because ${why}. It renews itself at the first check (every 5 minutes) with every till shift closed.`;
      if (before?.state !== 'waiting' || before?.said !== said) log({ outcome: 'waiting', because, why, expiresAt });
      status('waiting', said, { expiresAt });
      return 'waiting';
    }
    // The same shop and the same store as the login it replaces — never another.
    const storeId = String(till.env.EDGE_STORE_ID ?? '').trim() || (typeof claims.branch_id === 'string' ? claims.branch_id : '');
    const { settings } = loadSettings(deps);
    const refuse = (problem) => {
      log({ outcome: `not renewed: ${problem}`, because, expiresAt });
      if (request !== undefined) takeRequest(deps, L, requestFile, asked, `not renewed: ${problem}`, log);
      status('problem', `The store computer's login could not be renewed: ${problem}. It is tried again in 5 minutes; if this stays, call the person who set up this PC.`, { expiresAt });
      return 'problem';
    };
    if (storeId === '') return refuse('the till settings name no store');
    if (typeof claims.branch_id === 'string' && claims.branch_id !== storeId) return refuse(`the login names store ${claims.branch_id} but the till settings name store ${storeId}`);
    if (settings === undefined) return refuse('the shop settings file could not be read');
    if (typeof claims.tenant_id === 'string' && claims.tenant_id !== String(settings.EDGE_TENANT_ID ?? '')) return refuse('the login names another shop than this PC\'s settings');
    const made = storeTokenMinter(settings, now.getTime())(storeId);
    if (made.problem !== undefined) return refuse(made.problem);
    const fresh = loginClaims(made.token);
    const { text } = updateTillEnv(fs.readFileSync(L.tillEnv, 'utf8'), { CLOUD_API_TOKEN: made.token });
    const tmp = `${L.tillEnv}.tmp`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, L.tillEnv);
    if (request !== undefined) takeRequest(deps, L, requestFile, asked, 'taken: renewing', log);
    const newEnd = new Date(fresh.exp * 1000).toISOString();
    // The till service reads its login once, at start: restart it (no shift is open — checked just above).
    const restarted = await restartTill(deps, port);
    log({ outcome: restarted ? 'renewed' : 'renewed: the till service did not answer after its restart', because, oldEndedAt: expiresAt, expiresAt: newEnd, oldId: claims.jti ?? null, newId: fresh.jti, hours: STORE_TOKEN_HOURS, store: storeId });
    status('renewed', restarted
      ? `The store computer's login was renewed at ${at} (${because}). It is valid until ${newEnd}.`
      : `The store computer's login was renewed at ${at} (${because}), valid until ${newEnd}, but the till service did not answer after its restart — restart the store computer.`, { expiresAt: newEnd, renewedAt: at });
    return 'renewed';
  } catch (e) {
    try {
      log({ outcome: `not renewed: ${e?.code ?? e?.message ?? 'an error'}` });
      status('problem', `The store computer's login could not be checked (${e?.code ?? 'an error'}). It is tried again in 5 minutes.`, { expiresAt: before?.expiresAt ?? null });
    } catch { /* nothing more can be said */ }
    return 'problem';
  }
}

/** The owner's request is moved into updates\login-renewals\ (kept, never deleted) with what became of it. */
function takeRequest(deps, L, requestFile, asked, outcome, log) {
  const { fs } = deps;
  const p = pathFor(deps.platform);
  const dir = p.join(L.dataRoot, 'updates', LOGIN_REQUESTS_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = deps.now().toISOString().replace(/[:.]/g, '-');
  let target = p.join(dir, `${stamp}-request.json`);
  for (let i = 1; fs.existsSync(target); i += 1) target = p.join(dir, `${stamp}-${i}-request.json`);
  fs.renameSync(requestFile, target);
  log({ outcome: `request ${outcome}`, requestedBy: asked?.requestedBy ?? null, requestedAt: asked?.requestedAt ?? null, kept: p.basename(target) });
}

/** Stop the till service, wait for it to stop, start it, wait for its screens to answer. */
async function restartTill(deps, port) {
  const name = SERVICES.till;
  if (serviceState(deps, name) === 'missing') return false;
  deps.spawn('sc.exe', ['stop', name], {});
  for (let i = 0; i < TILL_STOP_WAIT_S && serviceState(deps, name) !== 'stopped'; i += 1) await deps.sleep(1_000);
  deps.spawn('sc.exe', ['start', name], {});
  return tillAnswers(deps, port);
}
