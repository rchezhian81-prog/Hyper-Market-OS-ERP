import { describe, it, expect } from 'vitest';
import { main } from '../../scripts/lib/store-computer.mjs';
import {
  GO_BACK_FILE, GO_BACK_KIND, GO_BACK_REQUEST_KIND, INSTALL_TASK, KEPT_FOLDER, OUTCOME_LOG, PROGRESS_FILE, REQUEST_MAX_AGE_MS, checkGoBackRequest, goBackState,
} from '../../scripts/lib/store-pc-updater.mjs';
import { releaseTag, sha256Of } from '../../scripts/lib/store-pc-update.mjs';
import { COMMIT, KEPT, NEW, OLD, SETUP_BYTES, installedPc, type Pc } from '../support/store-pc-installed';

/**
 * **D-172 · OB-948 (owner, 3 Dec 2026, option C): the owner's "Go back to the previous version" after an update.**
 *
 *   The page leaves the owner's request in the SAME file as an update request (update-request.json, its own kind); the
 *   same 5-minute updater task takes it and keeps it, and goes the SAME safe way as its automatic undo: made within the
 *   hour; the earlier version kept whole AND able to read the shop's data as it is now (its database steps the first steps
 *   of the running version's — the rollback drill's rule); no till shift open (asked twice); an encrypted backup first;
 *   the running version kept too; from that kept copy: the services stopped, the earlier version put over the program,
 *   its own setup, the same checks. Any failure puts the running version back by itself. Every step is written down in
 *   the append-only log before the next; the page is told the latest word. The shop's data is never rolled back.
 *
 * Driven on a pretend Windows, like the updater's own tests (step 3d). NOTHING HERE IS REAL WINDOWS.
 */

const KEPT_NEW = `C:\\${KEPT_FOLDER}\\${NEW}`;
const REQUEST = 'C:\\SRE-data\\till\\edge-data\\update-request.json';
const said = (pc: Pc): string => pc.w.said.join('\n');
const progress = (pc: Pc): Record<string, unknown> => JSON.parse(pc.d.fs.readFileSync(`C:\\SRE-data\\status\\${PROGRESS_FILE}`, 'utf8'));
const goBackFile = (pc: Pc): Record<string, unknown> => JSON.parse(pc.d.fs.readFileSync(`C:\\SRE-data\\status\\${GO_BACK_FILE}`, 'utf8'));
const outcomes = (pc: Pc): Record<string, unknown>[] => pc.d.fs.readFileSync(`C:\\SRE-data\\updates\\${OUTCOME_LOG}`, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const installArgs = (pc: Pc): string => /<Arguments>(.*)<\/Arguments>/.exec(pc.w.tasks.registered.get(INSTALL_TASK)!)![1]!;
const version = (pc: Pc): string => JSON.parse(pc.d.fs.readFileSync('C:\\SRE\\release.json', 'utf8')).version;

/** The update the owner asked for, both halves, as Windows would run them — the PC now runs NEW, OLD kept. */
async function updated(): Promise<Pc> {
  const pc = await installedPc();
  pc.d.fs.writeFileSync(REQUEST, JSON.stringify({ kind: 'sre-store-pc-update-request-v1', requestedAt: pc.d.now().toISOString(), requestedBy: 'owner-01', version: NEW, tag: releaseTag(NEW), commit: COMMIT, sha256: sha256Of(SETUP_BYTES), from: OLD }));
  expect(await main(['apply-update'], pc.d)).toBe(0);
  const W = /--install '([^']+)'/.exec(installArgs(pc))![1]!;
  expect(await main(['apply-update', '--install', W], { ...pc.d, repoRoot: KEPT })).toBe(0);
  expect(version(pc)).toBe(NEW);
  pc.w.said.length = 0;
  pc.how.ran.length = 0;
  pc.w.tasks.registered.delete(INSTALL_TASK);
  pc.w.tasks.ran.length = 0;
  return pc;
}

/** The owner pressed "Yes, go back to OLD" on the page: the request it leaves. */
function ownerGoesBack(pc: Pc, over: Record<string, unknown> = {}): void {
  pc.d.fs.writeFileSync(REQUEST, JSON.stringify({ kind: GO_BACK_REQUEST_KIND, requestedAt: pc.d.now().toISOString(), requestedBy: 'owner-01', version: OLD, from: NEW, ...over }));
}

/** The first half (the 5-minute task), then — as Windows would — the second half, run from the kept copy of NEW. */
async function bothHalves(pc: Pc): Promise<{ first: number; second: number }> {
  const first = await main(['apply-update'], pc.d);
  if (!pc.w.tasks.ran.includes(INSTALL_TASK)) return { first, second: -1 };
  const W = /--install '([^']+)'/.exec(installArgs(pc))![1]!;
  const second = await main(['apply-update', '--install', W], { ...pc.d, repoRoot: KEPT_NEW });
  return { first, second };
}

describe('what the page may offer (status\\go-back.json, written by the store-computer tool)', () => {
  it('after setup, before any update: nothing kept — "none"', async () => {
    const pc = await installedPc();
    expect(goBackFile(pc)).toMatchObject({ kind: GO_BACK_KIND, state: 'none', running: OLD, previous: null });
  });

  it('after an update that said UPDATED: the version kept at that update, which can read the data — "available"', async () => {
    const pc = await updated();
    expect(goBackFile(pc)).toMatchObject({ kind: GO_BACK_KIND, state: 'available', running: NEW, previous: OLD, problems: [] });
  });

  it('a kept version whose database steps are not the first steps of the running one\'s — "not-safe", with the reason', async () => {
    const pc = await updated();
    pc.d.fs.writeFileSync(`${KEPT}\\db\\migrations\\0001_first.sql`, 'create table t1 (id int, changed text);');
    const st = goBackState(pc.d, 'C:\\SRE');
    expect(st).toMatchObject({ state: 'not-safe', running: NEW, previous: OLD });
    expect(st.problems.join(' ')).toMatch(/the database step 0001_first\.sql differs between the two releases — going back is not safe/);
  });

  it('`check-update` writes it again (the page reads it beside update-check.json)', async () => {
    const pc = await updated();
    pc.d.fs.rmSync(`C:\\SRE-data\\status\\${GO_BACK_FILE}`);
    await main(['check-update'], pc.d);
    expect(goBackFile(pc)).toMatchObject({ state: 'available', previous: OLD });
  });
});

describe('the owner asked to go back: the same safe way as the automatic undo, every step written down', () => {
  it('WENT BACK — taken, checked, no shift open, backed up, the running version kept, the earlier one put over the program from the kept copy, checked', async () => {
    const pc = await updated();
    const dbBefore = pc.d.fs.readFileSync('C:\\SRE-data\\database\\PG_VERSION', 'utf8');
    const backupsBefore = pc.d.fs.readdirSync('G:\\sre-real').filter((f) => f.endsWith('.manifest.json')).length;
    ownerGoesBack(pc);
    const { first, second } = await bothHalves(pc);
    expect(first).toBe(0);
    expect(second).toBe(0);
    const out = said(pc);
    // Taken: gone from the till's folder, kept in its own folder (never deleted).
    expect(pc.d.fs.existsSync(REQUEST)).toBe(false);
    const folder = pc.d.fs.readdirSync('C:\\SRE-data\\updates').find((f) => f.endsWith(`-back-to-${OLD}`))!;
    expect(JSON.parse(pc.d.fs.readFileSync(`C:\\SRE-data\\updates\\${folder}\\request.json`, 'utf8'))).toMatchObject({ kind: GO_BACK_REQUEST_KIND, version: OLD });
    // A backup first, on the drive.
    expect(out).toMatch(/^BACKUP DONE — sre-real-backup-/m);
    expect(pc.d.fs.readdirSync('G:\\sre-real').filter((f) => f.endsWith('.manifest.json')).length).toBe(backupsBefore + 1);
    // Nothing downloaded: going back installs nothing new.
    expect(pc.how.ran.some((r) => r[0] === 'SRE-Setup.exe')).toBe(false);
    // The running version kept whole; the second half runs from THAT kept copy, as SYSTEM.
    expect(installArgs(pc)).toContain(`'${KEPT_NEW}\\runtime\\node\\node.exe' '${KEPT_NEW}\\scripts\\store-computer.mjs' apply-update --install`);
    expect(pc.how.ran.map((r) => r[0] === 'robocopy' ? `robocopy ${r[1]} → ${r[2]}` : `${r[0]} ${r[1]}`)).toEqual([
      `robocopy C:\\SRE → ${KEPT_NEW}`, `robocopy ${KEPT} → C:\\SRE`, `node(${OLD}) setup`, `node(${OLD}) services-status`, `node(${OLD}) check-update`,
    ]);
    expect(version(pc)).toBe(OLD);
    expect(pc.d.fs.existsSync('C:\\SRE\\new-only.txt')).toBe(false);
    expect(JSON.parse(pc.d.fs.readFileSync(`${KEPT_NEW}\\release.json`, 'utf8')).version).toBe(NEW); // the newer one stays kept
    expect(out).toMatch(/^WENT BACK — this PC runs version 1\.0\.2005 again\. Every check passed\./m);
    expect(progress(pc)).toMatchObject({ state: 'gone-back', act: 'go-back', version: OLD, from: NEW, requestedBy: 'owner-01' });
    expect(outcomes(pc).filter((o) => o['act'] === 'go-back').map((o) => `${o['step']}: ${o['outcome']}`)).toEqual([
      'request: taken', 'checks: kept whole and can read the data', 'shifts: none open', 'backup: done', 'keep: running version kept', 'handed-over: going back started',
      'go-back: started', 'go-back: program put back', 'checks: passed',
    ]);
    // Nothing older than OLD is kept, so the page now offers nothing to go back to.
    expect(goBackFile(pc)).toMatchObject({ state: 'none', running: OLD });
    // The shop's data is never rolled back.
    expect(pc.d.fs.readFileSync('C:\\SRE-data\\database\\PG_VERSION', 'utf8')).toBe(dbBefore);
  });

  it('going back did not work: the running version is PUT BACK by itself and checked — said as going back, not as an update', async () => {
    const pc = await updated();
    ownerGoesBack(pc);
    pc.how.oldSetupOk = false;
    const { second } = await bothHalves(pc);
    expect(second).toBe(1);
    const out = said(pc);
    expect(out).toMatch(/^NOT GONE BACK — version 1\.0\.2005's own setup did not finish/m);
    expect(out).toMatch(/^PUT BACK — version 1\.0\.2012 runs again, and every check passed\./m);
    expect(version(pc)).toBe(NEW);
    const p = progress(pc);
    expect(p).toMatchObject({ state: 'rolled-back', act: 'go-back', version: OLD, from: NEW });
    expect(String(p['said'])).toMatch(/^Going back to version 1\.0\.2005 did not work\. Version 1\.0\.2012 was put back by itself/);
    expect(outcomes(pc).slice(-3).map((o) => `${o['step']}: ${o['outcome']}`)).toEqual([
      expect.stringMatching(/^go-back: failed: version 1\.0\.2005's own setup did not finish/), 'rollback: program put back', 'rollback: put back and checked',
    ]);
  });
});

describe('refused, nothing changed — written down and shown on the page', () => {
  const refusedWith = async (prepare: (pc: Pc) => void | Promise<void>, why: RegExp): Promise<Pc> => {
    const pc = await updated();
    await prepare(pc);
    expect(await main(['apply-update'], pc.d)).toBe(2);
    expect(said(pc)).toMatch(why);
    expect(said(pc)).toMatch(/Nothing was changed\.$/m);
    const p = progress(pc);
    expect(p).toMatchObject({ state: 'refused', act: 'go-back' });
    expect(String(p['said'])).toMatch(/^Going back to version .* was not started: /);
    expect(outcomes(pc).at(-1)!['outcome']).toMatch(/^refused: /);
    // Nothing backed up, kept, stopped or put back; the program is still the running version.
    expect(pc.how.ran).toEqual([]);
    expect(pc.w.tasks.registered.has(INSTALL_TASK)).toBe(false);
    expect(version(pc)).toBe(NEW);
    return pc;
  };

  it('NEVER RISK DATA: the earlier version cannot read the data as it is now (its database steps differ)', async () => {
    const pc = await refusedWith((x) => {
      ownerGoesBack(x);
      x.d.fs.writeFileSync(`${KEPT}\\db\\migrations\\0001_first.sql`, 'create table t1 (id int, changed text);');
    }, /^NOT STARTED — the shop's data has moved on in a way version 1\.0\.2005 cannot read \(the database step 0001_first\.sql differs between the two releases — going back is not safe\), so going back is not safe — call for help if this version misbehaves\./m);
    expect(outcomes(pc).at(-1)!['databaseSteps']).toEqual([expect.stringMatching(/0001_first\.sql differs/)]);
  });
  it('NEVER RISK DATA: the earlier version has a database step the running one does not have', async () => {
    await refusedWith((x) => {
      ownerGoesBack(x);
      x.d.fs.writeFileSync(`${KEPT}\\db\\migrations\\0001b_only_old.sql`, 'select 1;');
    }, /the previous release has a database step \(0001b_only_old\.sql\) this release does not have/);
  });
  it('no earlier version kept whole on this PC', async () => {
    await refusedWith((x) => { ownerGoesBack(x); x.d.fs.rmSync(`${KEPT}\\runtime\\node\\node.exe`); }, /version 1\.0\.2005 is not kept whole on this PC/);
  });
  it('OB-718: a till shift is open', async () => {
    await refusedWith((x) => { ownerGoesBack(x); x.how.open = ['lane-2']; }, /a till shift is open \(lane-2\) — close every till first, then press Go back again/);
  });
  it('OB-718: the till does not answer — "not known to be closed" is never "closed"', async () => {
    await refusedWith((x) => { ownerGoesBack(x); x.how.open = 'silent'; }, /the till did not answer, so it is not known that every till shift is closed/);
  });
  it('no backup drive set up: no backup, no going back', async () => {
    await refusedWith(async (x) => { ownerGoesBack(x); expect(await main(['unschedule-backup'], x.d)).toBe(0); x.w.said.length = 0; }, /the automatic backup is not set up/);
  });
  it('a request older than an hour', async () => {
    await refusedWith((x) => ownerGoesBack(x, { requestedAt: new Date(x.d.now().getTime() - REQUEST_MAX_AGE_MS - 60_000).toISOString() }), /more than 60 minutes ago — press Go back again/);
  });
  it('a request to "go back" to a version that is not older', async () => {
    await refusedWith((x) => ownerGoesBack(x, { version: NEW }), /version 1\.0\.2012 is not older than the running 1\.0\.2012/);
  });
  it('a request made while another version ran', async () => {
    await refusedWith((x) => ownerGoesBack(x, { from: '1.0.2010' }), /the request was made while version 1\.0\.2010 ran; this PC now runs 1\.0\.2012/);
  });
});

describe('the second half checks once more before anything stops', () => {
  it('a till shift opened in the meantime: refused, nothing stopped or put over the program', async () => {
    const pc = await updated();
    ownerGoesBack(pc);
    expect(await main(['apply-update'], pc.d)).toBe(0);
    pc.how.open = ['lane-1'];
    pc.how.ran.length = 0;
    const W = /--install '([^']+)'/.exec(installArgs(pc))![1]!;
    expect(await main(['apply-update', '--install', W], { ...pc.d, repoRoot: KEPT_NEW })).toBe(2);
    expect(pc.how.ran).toEqual([]);
    expect(version(pc)).toBe(NEW);
    expect(progress(pc)).toMatchObject({ state: 'refused', act: 'go-back' });
  });

  it('the kept earlier version changed after the first half checked it: refused', async () => {
    const pc = await updated();
    ownerGoesBack(pc);
    expect(await main(['apply-update'], pc.d)).toBe(0);
    pc.d.fs.writeFileSync(`${KEPT}\\db\\migrations\\0001_first.sql`, 'drop table t1;');
    pc.how.ran.length = 0;
    const W = /--install '([^']+)'/.exec(installArgs(pc))![1]!;
    expect(await main(['apply-update', '--install', W], { ...pc.d, repoRoot: KEPT_NEW })).toBe(2);
    expect(pc.how.ran).toEqual([]);
    expect(said(pc)).toMatch(/NOT STARTED — the database step 0001_first\.sql differs/);
  });
});

describe('the request, checked before anything else (pure)', () => {
  const now = new Date('2026-12-03T05:00:00.000Z');
  const good = { kind: GO_BACK_REQUEST_KIND, requestedAt: '2026-12-03T04:59:00.000Z', requestedBy: 'owner-01', version: OLD, from: NEW };
  it.each([
    ['not a go-back request', { ...good, kind: 'sre-store-pc-update-request-v1' }, /not one this PC understands/],
    ['no version', { ...good, version: 'latest' }, /does not name the version to go back to/],
    ['nobody named', { ...good, requestedBy: ' ' }, /does not say who made it/],
    ['no time', { ...good, requestedAt: 'soon' }, /does not say when it was made/],
    ['dated in the future', { ...good, requestedAt: '2026-12-03T06:00:00.000Z' }, /dated in the future/],
  ])('%s', (_n, r, why) => {
    const c = checkGoBackRequest(r, NEW, now);
    expect('refuse' in c ? c.refuse : '').toMatch(why);
  });
  it('a good one passes', () => { expect(checkGoBackRequest(good, NEW, now)).toEqual({ request: good }); });
  it('the running version unknown: refused', () => { expect(checkGoBackRequest(good, null, now)).toEqual({ refuse: 'the running version is not known' }); });
});
