// The store PC's "Import from the old system" page — the server behind it (owner, 7 Nov 2026, OB-704 · M30 · OB-257).
//
// The owner asked for screens, not commands, and for every gap in the old ERP's data to be FIXED here, not carried. This
// small server runs on the store PC only (127.0.0.1), serves one page, and does on the PC what the commands did:
//
//   sign in      staff ID + their own till PIN, checked on this PC (the till's own check, OB-257); a session of 20
//                minutes. Every call to this copy of head office is made AS THAT PERSON, with a short-lived token minted
//                after their PIN matched — never a shared login (hard rule #4), never a name typed.
//   read         the old ERP's three Excel reports, uploaded from the page: read here, kept here (D:\SRE-data\imports\…,
//                with the original files as evidence — never deleted, hard rule #6), and recorded at head office by
//                fingerprint (they never leave the PC).
//   fix          each gap, by the person whose job it is (head office refuses anyone else by name): a GST rate by Finance;
//                a barcode, "sold loose", a price, the label facts or "leave it out of the load" by whoever runs the load.
//                OB-800: every department of the old ERP is read and loaded — no pilot department.
//   facts later  OB-738: a label fact never holds an item back. A loaded item still missing one is listed from head
//                office's own list ("facts still to read") until filled; facts saved here for a loaded item are also
//                sent to head office as the product's safety save (a new version, audited, in that person's name).
//   load         the ready items → the four published slice files → SEALED (MG-02), STAGED (MG-05), ACCEPTED by a
//                second person (MG-06), APPLIED — the same tested steps as `migration:slice`, each step re-asking the
//                acting person's PIN. The person who prepares a load can never accept it.
//
// Every rule lives in tested modules (packages/migration/src/old-system-import.ts, slice-import.ts, slice-command.ts,
// owner-steps-command.ts); this is the shell around them. Nothing here talks to anything but this PC's own head office.

import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { readPurchaseReport, csv, forExcel, LABEL_FACTS, paiseText, storeDepartment, STORE_DEPARTMENTS } from '../../packages/migration/src/bpal-slice';
import { analyseOldSystem, importSummary, isReady, resolveImport, sliceDepartmentsFor, sliceFilesFor, uomOf, type ImportFix, type OldItem, type ResolvedItem } from '../../packages/migration/src/old-system-import';
import { runSliceCommand } from '../../packages/migration/src/slice-command';
import { list } from '../../packages/migration/src/load-csv';
import { LABEL_FACT_FIELD, type LabelFactKey } from '../../packages/product/src/product';
import { sealSlice, type PinVerdict, type SetupClient } from '../../packages/migration/src/owner-steps-command';
import type { CommandClient } from '../../packages/migration/src/load-command';
import { readXlsxGrid, readXlsxTable } from './xlsx-read.mjs';
import { figuresOf, isStockReportHeader, matchOpeningStock, milliText, openingStockFile, openingStockSummary, readStockReport, type OpeningStockLine, type StockFigures, type StockReport } from '../../packages/migration/src/bpal-stock-report';
import { shopDateIn } from '../../packages/calendar/src/shop-clock';
import { acceptanceStatement, fileKindOfRole, importChecks, readChecks, type BackupState, type CheckPanel, type FileSeen, type PurchaseFacts } from '../../packages/migration/src/import-checks';

export interface ImportAppDeps {
  /** Calls this PC's head office as the named person; `signedInAt` is when their PIN matched (the token's step-up). */
  readonly client: SetupClient;
  readonly verifyPin: (userId: string, pin: string) => PinVerdict;
  readonly tenantId: string;
  readonly storeId: string;
  readonly targetKind: string | undefined;
  readonly demoTenantIds: readonly string[];
  /** Where imports are kept on this PC: <data folder>\imports. */
  readonly dataDir: string;
  readonly pageHtml: string;
  readonly now: () => Date;
}

const SESSION_MS = 20 * 60_000;
const MAX_UPLOAD_BYTES = 96 * 1024 * 1024;
const WRONG_PIN_LIMIT = 5;
const LOCK_MS = 15 * 60_000;
const ID = /^[A-Za-z0-9._-]{1,80}$/;
const sha256 = (s: string | Buffer): string => createHash('sha256').update(s).digest('hex');
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

interface Session { readonly userId: string; readonly signedInAt: string; lastSeen: number }
/** OB-940: the old ERP's Stock Report, as read on this PC (absent on an import read without one). */
interface StoredStock { readonly file: string; readonly report: StockReport }
interface StoredRead { readonly importId: string; readonly today: string; readonly ratesFrom: string; readonly backupRestoredOn: string; readonly items: readonly OldItem[]; readonly stock?: StoredStock; readonly purchases?: PurchaseFacts }
/** OB-940: a load's opening stock as prepared — what the second person reads before accepting (MG-06). */
interface LoadStock extends StockFigures { readonly asAt: string; readonly reportLines: readonly number[]; readonly roundedLines: number }
/** OB-950: the check panel as it stood when the load was prepared — kept once in the load's folder (checks.json, never rewritten). */
interface LoadChecks { readonly at: string; readonly headline: string; readonly lines: number; readonly warns: number; readonly digest: string }
interface LoadEntry { readonly loadId: string; readonly itemIds: readonly string[]; readonly preparedBy: string; readonly preparedAt: string; applied?: boolean; acceptedBy?: string; readonly stock?: LoadStock; readonly checks?: LoadChecks }

/** OB-958 B: the Stock Report lines that load (or loaded) with their cost NOT KNOWN — never a set-aside line. */
const costNotKnownLines = (lines: readonly OpeningStockLine[]): readonly OpeningStockLine[] => lines.filter((l) => l.costNotKnown === true && l.status !== 'set_aside');

/** The words said with the opening stock wherever it is shown (owner's decision, OB-940). */
const TAKE_IT_WHEN = 'Take this report on the evening the side-by-side run starts, after the last bill.';

/** The answer when nobody is signed in (or the 20 minutes ran out) — the page then shows the sign-in again. */
const SIGN_IN = 'Sign in with your staff ID and your till PIN.';

/** A thrown answer: the page shows `message` as it is — plain words, what happened and what to do. */
class Said extends Error { constructor(readonly status: number, message: string, readonly lines: readonly string[] = [], readonly checks?: CheckPanel) { super(message); } }

export function createImportApp(deps: ImportAppDeps): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const sessions = new Map<string, Session>();
  const wrong = new Map<string, { count: number; until: number }>();
  mkdirSync(deps.dataDir, { recursive: true });

  const nowIso = (): string => deps.now().toISOString();
  // The shop's day (India), never the UTC date of now (M01-FR-02): a 2 a.m. read is that shop day's.
  const today = (): string => shopDateIn(nowIso());
  const write = (path: string, text: string | Buffer): void => { writeFileSync(`${path}.part`, text); renameSync(`${path}.part`, path); };
  const writeOnce = (path: string, text: string | Buffer): void => { if (!existsSync(path)) write(path, text); };

  /** Head office, as this session's person. A non-2xx answer becomes the page's words, never a raw code. */
  const as = (s: Session) => async (method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown, idempotencyKey?: string): Promise<{ status: number; body: unknown }> => {
    const r = await deps.client.request({ method, path, userId: s.userId, tenantId: deps.tenantId, signedInAt: s.signedInAt, ...(body === undefined ? {} : { body }), ...(idempotencyKey === undefined ? {} : { idempotencyKey }) });
    return { status: r.status, body: r.body };
  };
  const said = (r: { status: number; body: unknown }, what: string): never => {
    const e = isObj(r.body) && isObj(r.body['error']) ? r.body['error'] : undefined;
    const words = e === undefined ? '' : `${String(e['whatHappened'] ?? '')} ${String(e['nextSafeAction'] ?? '')}`.trim();
    throw new Said(r.status === 403 ? 403 : 422, `${what}: ${words === '' ? `head office answered ${r.status}` : words}`);
  };
  /** The commands' client, held to THIS person: a step that would act as anybody else is refused, never made. */
  const commandClient = (s: Session, signedInAt: string): CommandClient => ({
    request: async (r) => {
      if (r.userId !== s.userId) throw new Said(403, `This step would act as ${r.userId}, but ${s.userId} is signed in. Each person does their own step, signed in as themselves.`);
      const qs = r.query === undefined || Object.keys(r.query).length === 0 ? '' : `?${new URLSearchParams(r.query).toString()}`;
      return deps.client.request({ method: r.method, path: `${r.path}${qs}`, userId: r.userId, tenantId: r.tenantId, signedInAt, ...(r.body === undefined ? {} : { body: r.body }), ...(r.idempotencyKey === undefined ? {} : { idempotencyKey: r.idempotencyKey }) });
    },
  });

  // ── the PIN: checked on this PC, five wrong in a row lock the staff ID for 15 minutes (as the till does) ──────────
  const checkPin = (userId: string, pin: unknown): void => {
    const lock = wrong.get(userId);
    if (lock !== undefined && lock.until > Date.now()) throw new Said(423, `${userId} is locked for a few minutes after ${WRONG_PIN_LIMIT} wrong PINs. Wait, then try again.`);
    const verdict = typeof pin === 'string' && /^\d{6}$/.test(pin) ? deps.verifyPin(userId, pin) : 'wrong';
    if (verdict === 'cannot_check') throw new Said(503, 'This PC cannot check till PINs yet (the till is not installed, or its settings cannot be read). Install the till first (owner guide Part 13).');
    if (verdict === 'no_pin_issued') throw new Said(401, `${userId} has no till PIN on this computer. Make one first (owner guide Part 16), with them there.`);
    if (verdict !== 'ok') {
      const n = (lock?.count ?? 0) + 1;
      wrong.set(userId, { count: n, until: n >= WRONG_PIN_LIMIT ? Date.now() + LOCK_MS : 0 });
      throw new Said(401, `That is not ${userId}'s till PIN. Nothing was done.`);
    }
    wrong.delete(userId);
  };

  const sessionOf = (req: IncomingMessage): Session => {
    const id = /(?:^|;\s*)sre_import=([A-Za-z0-9_-]+)/.exec(req.headers.cookie ?? '')?.[1];
    const s = id === undefined ? undefined : sessions.get(id);
    if (s === undefined || Date.now() - s.lastSeen > SESSION_MS) { if (id !== undefined) sessions.delete(id); throw new Said(401, SIGN_IN); }
    s.lastSeen = Date.now();
    return s;
  };

  // ── an import kept on this PC ────────────────────────────────────────────────────────────────────────────────
  const dirOf = (importId: string): string => { if (!ID.test(importId)) throw new Said(404, 'No such import.'); return join(deps.dataDir, importId); };
  const readOf = (importId: string): StoredRead => {
    const p = join(dirOf(importId), 'read.json');
    if (!existsSync(p)) throw new Said(404, `Import ${importId} is not on this computer.`);
    return JSON.parse(readFileSync(p, 'utf8')) as StoredRead;
  };
  const loadsOf = (importId: string): LoadEntry[] => { const p = join(dirOf(importId), 'loads.json'); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) as LoadEntry[] : []; };
  const saveLoads = (importId: string, loads: readonly LoadEntry[]): void => write(join(dirOf(importId), 'loads.json'), `${JSON.stringify(loads, null, 2)}\n`);

  /** The import as it stands: what the PC read, every fix from head office, what has been loaded — each item resolved. */
  const standing = async (s: Session, importId: string): Promise<{ read: StoredRead; record: Record<string, unknown>; fixes: readonly ImportFix[]; resolved: ResolvedItem[]; loads: LoadEntry[]; finance: boolean; factsFrom: 'head office' | 'this import'; stock: readonly OpeningStockLine[] }> => {
    const read = readOf(importId);
    const call = as(s);
    let finance = false;
    let r = await call('GET', `/v1/migration/old-system-imports/${encodeURIComponent(importId)}`);
    if (r.status === 403) { finance = true; r = await call('GET', `/v1/migration/old-system-imports/${encodeURIComponent(importId)}/for-finance`); }
    if (r.status !== 200) said(r, 'The import could not be read from head office');
    const body = r.body as { import: Record<string, unknown>; fixes: ImportFix[] };
    const readDigest = sha256(readFileSync(join(dirOf(importId), 'read.json')));
    if (body.import['readDigest'] !== readDigest) throw new Said(409, `What this PC holds for import ${importId} is not what was recorded at head office (the read changed). Nothing is shown from it — read the files again as a new import.`);
    const loads = loadsOf(importId);
    if (!finance) {
      let changed = false;
      for (const l of loads.filter((x) => x.applied !== true)) {
        const v = await call('GET', `/v1/migration/loads/${encodeURIComponent(l.loadId)}`);
        if (v.status === 200 && isObj(v.body) && v.body['applied'] !== undefined) { l.applied = true; changed = true; }
        // OB-950: who accepted it (head office's record) — the page then offers the preparer the Load, and nobody a second Accept.
        const acc = v.status === 200 && isObj(v.body) && isObj(v.body['acceptance']) ? v.body['acceptance']['acceptedBy'] : undefined;
        if (typeof acc === 'string' && l.acceptedBy !== acc) { l.acceptedBy = acc; changed = true; }
      }
      if (changed) saveLoads(importId, loads);
    }
    const loaded = new Set(loads.filter((l) => l.applied === true).flatMap((l) => l.itemIds));
    const resolved = resolveImport(read.items, body.fixes, loaded);
    // OB-738 (P-08): for an item already loaded, "facts still to read" is head office's own list — the item on sale — not
    // what this import's fixes say. When head office cannot be asked, the import's view is shown and said to be so.
    let factsFrom: 'head office' | 'this import' = 'this import';
    if (loaded.size > 0) {
      const o = await call('GET', '/v1/catalogue/label-facts-outstanding');
      if (o.status === 200 && isObj(o.body) && Array.isArray(o.body['items'])) {
        factsFrom = 'head office';
        const onSale = new Map((o.body['items'] as { productId: string; facts: LabelFactKey[] }[]).map((x) => [x.productId, x.facts] as const));
        for (let i = 0; i < resolved.length; i += 1) {
          const r = resolved[i]!;
          if (r.loaded && !r.excluded) resolved[i] = { ...r, factsToRead: onSale.get(r.itemId) ?? [] };
        }
      }
    }
    // OB-940: each line of the Stock Report against the items as they stand now (it changes as gaps are fixed).
    const stock = read.stock === undefined ? [] : matchOpeningStock(read.stock.report, resolved);
    return { read, record: body.import, fixes: body.fixes, resolved, loads, finance, factsFrom, stock };
  };

  /** OB-940: the opening stock part of the page — the day it is true at, the figures, and every line with its place. */
  const stockView = (read: StoredRead, lines: readonly OpeningStockLine[]): Record<string, unknown> | null => {
    if (read.stock === undefined) return null;
    const summary = openingStockSummary(lines, read.stock.report);
    return { file: read.stock.file, asAt: read.stock.report.asAt, ...(read.stock.report.fromDate === undefined ? {} : { fromDate: read.stock.report.fromDate }), takeItWhen: TAKE_IT_WHEN, summary, lines };
  };

  /** OB-950: the import's check panel as it stands now (the same rules the page already had, one line each). */
  const panelFor = (st: { read: StoredRead; record: Record<string, unknown>; resolved: ResolvedItem[]; stock: readonly OpeningStockLine[] }): CheckPanel => {
    const files = (Array.isArray(st.record['files']) ? st.record['files'] as { role?: unknown; name?: unknown }[] : [])
      .flatMap((f) => { const kind = typeof f.role === 'string' ? fileKindOfRole(f.role) : undefined; return kind === undefined || typeof f.name !== 'string' ? [] : [{ name: f.name, kind }]; });
    const view = stockView(st.read, st.stock);
    return importChecks({
      files, backupRestoredOn: st.read.backupRestoredOn, ...(st.read.purchases === undefined ? {} : { purchases: st.read.purchases }), summary: importSummary(st.resolved), today: today(),
      ...(st.read.stock === undefined || view === null ? {} : { stock: { ...(st.read.stock.report.asAt === undefined ? {} : { asAt: st.read.stock.report.asAt }), ...(st.read.stock.report.fromDate === undefined ? {} : { fromDate: st.read.stock.report.fromDate }), summary: view['summary'] as ReturnType<typeof openingStockSummary>, lines: st.stock } }),
    });
  };

  /**
   * OB-738: the label facts just saved for an item ALREADY LOADED, sent to head office's label-facts save for that product
   * (the same people who enter them before a load, `migration.load.record`) — the product's version read first, only the
   * facts given sent, the rest of the product untouched. Head office keeps it as a new version in this person's name,
   * audited with the reason, and drops the item from its list once all five are recorded. A fact left blank here is not
   * sent (it is never "unread").
   */
  const sendFactsToTheItemOnSale = async (s: Session, itemId: string, value: Record<string, unknown>, reason: string): Promise<readonly string[]> => {
    const call = as(s);
    const notUpdated = 'Kept on the import, but the item on sale was not updated — save it again to retry';
    const got = await call('GET', `/v1/catalogue/products/${encodeURIComponent(itemId)}`);
    if (got.status !== 200 || !isObj(got.body) || !isObj(got.body['product'])) said(got, notUpdated);
    const version = (got.body as { version?: number }).version;
    const given: Record<string, unknown> = {};
    for (const k of LABEL_FACTS) {
      const v = typeof value[k] === 'string' ? (value[k] as string).trim() : '';
      if (v === '') continue;
      given[LABEL_FACT_FIELD[k]] = k === 'allergens' ? (v.toLowerCase() === 'none' ? [] : list(v)) : v;
    }
    const r = await call('POST', `/v1/catalogue/products/${encodeURIComponent(itemId)}/label-facts`,
      { expectedVersion: version, facts: given, reason: `label facts read off the pack (OB-738): ${reason}` },
      `label-facts-${itemId}-v${String(version)}-${sha256(JSON.stringify(given)).slice(0, 16)}`);
    if (r.status === 403) throw new Said(403, `${notUpdated}: label facts are filled in by whoever runs the load (the owner or the store manager), signed in as themselves.`);
    if (r.status !== 201 && r.status !== 200) said(r, notUpdated);
    const left = isObj(r.body) && isObj(r.body['labelFactsOutstanding']) && Array.isArray(r.body['labelFactsOutstanding']['facts']) ? r.body['labelFactsOutstanding']['facts'] as string[] : [];
    return left;
  };

  const loadPaths = (importId: string, loadId: string): { dir: string; manifest: string } => {
    if (!ID.test(loadId)) throw new Said(404, 'No such load.');
    const dir = join(dirOf(importId), loadId);
    return { dir, manifest: join(dir, 'slice.json') };
  };
  const sliceFilesIn = (dir: string): Record<string, string> =>
    Object.fromEntries(['tax-classes.csv', 'products.csv', 'prices.csv', 'barcodes.csv', 'opening-stock.csv'].filter((f) => existsSync(join(dir, f))).map((f) => [f, readFileSync(join(dir, f), 'utf8')]));

  // ── the routes ───────────────────────────────────────────────────────────────────────────────────────────────
  async function route(req: IncomingMessage, url: URL, body: unknown): Promise<{ status?: number; json?: unknown; csv?: { name: string; text: string }; cookie?: string }> {
    const m = req.method ?? 'GET';
    const p = url.pathname;
    const b = isObj(body) ? body : {};

    if (m === 'POST' && p === '/session') {
      const userId = typeof b['staffId'] === 'string' ? b['staffId'].trim() : '';
      if (!ID.test(userId)) throw new Said(400, 'Type your staff ID (for example cashier-01).');
      checkPin(userId, b['pin']);
      const id = randomBytes(24).toString('base64url');
      sessions.set(id, { userId, signedInAt: nowIso(), lastSeen: Date.now() });
      return { json: { userId }, cookie: `sre_import=${id}; HttpOnly; SameSite=Strict; Path=/` };
    }
    if (m === 'POST' && p === '/session/end') {
      const id = /(?:^|;\s*)sre_import=([A-Za-z0-9_-]+)/.exec(req.headers.cookie ?? '')?.[1];
      if (id !== undefined) sessions.delete(id);
      return { json: { signedOut: true }, cookie: 'sre_import=; Max-Age=0; Path=/' };
    }

    const s = sessionOf(req);
    const call = as(s);
    if (m === 'GET' && p === '/api/me') return { json: { userId: s.userId } };

    if (m === 'GET' && p === '/api/imports') {
      const r = await call('GET', '/v1/migration/old-system-imports');
      const here = existsSync(deps.dataDir) ? readdirSync(deps.dataDir).filter((d) => existsSync(join(deps.dataDir, d, 'read.json'))) : [];
      if (r.status === 403) return { json: { imports: here.map((importId) => ({ importId })), finance: true } };
      if (r.status !== 200) said(r, 'The imports could not be read from head office');
      // OB-950: a load prepared on this PC and not loaded yet — the page opens it for the second person's Accept.
      const waiting = here.flatMap((importId) => loadsOf(importId).filter((l) => l.applied !== true).map((l) => ({ importId, loadId: l.loadId, preparedBy: l.preparedBy, preparedAt: l.preparedAt, ...(l.acceptedBy === undefined ? {} : { acceptedBy: l.acceptedBy }) })))
        .sort((x, y) => y.preparedAt.localeCompare(x.preparedAt));
      return { json: { imports: (r.body as { imports: unknown[] }).imports, waiting } };
    }

    if (m === 'POST' && p === '/api/imports') {
      // { files: [{ name, base64 }, …], backupRestoredOn? } — every Excel file the old ERP gave, in ONE choice, in any order
      // (owner, 8 Nov 2026, OB-706: "it should read autonomously"). Each file is recognised by its own column names: the
      // barcode report (EanCode), the HSN report (Hsn Code + Gst %) and the purchase report (Purc Date, MRP, Selling,
      // Cost) — and any of them may come as several files (Bpal exports three months at a time, OB-705). A file that is
      // none of them is named, with its columns; nothing is read until every file is understood. The older shape
      // { files: { ean, hsn, purchases } } is still taken.
      const raw = Array.isArray(b['files']) ? b['files']
        : isObj(b['files']) ? ['ean', 'hsn', 'purchases'].flatMap((k) => { const v = (b['files'] as Record<string, unknown>)[k]; return Array.isArray(v) ? v : v === undefined ? [] : [v]; }) : [];
      const chosen = raw.map((v) => (isObj(v) && typeof v['name'] === 'string' && typeof v['base64'] === 'string' ? { name: v['name'], bytes: Buffer.from(v['base64'], 'base64') } : undefined));
      if (chosen.length === 0 || chosen.some((f) => f === undefined)) throw new Said(400, 'Choose the old system\'s Excel files: the barcode (EANCODE) report, the HSN report and the Product wise Detail Report files — all together.');
      if (chosen.length > 30) throw new Said(400, 'Choose at most 30 files at once.');
      // OB-950: every file is judged — none stops the others being judged — and the page shows ONE check panel: each file
      // recognised or named with what is wrong, the reports A, B, C (and D), the backup check day. A red line: nothing is read.
      const seenDigest = new Map<string, string>();
      const seen: FileSeen[] = [];
      const has = (headers: readonly string[], ...names: string[]): boolean => headers.some((h) => names.some((n) => h.trim().toLowerCase() === n.toLowerCase()));
      const sorted: Record<'ean' | 'hsn' | 'purchases' | 'stock', { name: string; bytes: Buffer; rows: Record<string, string>[] }[]> = { ean: [], hsn: [], purchases: [], stock: [] };
      for (const f of chosen as { name: string; bytes: Buffer }[]) {
        const d = sha256(f.bytes);
        const twin = seenDigest.get(d);
        if (twin !== undefined) { seen.push({ name: f.name, problem: { code: 'same_file', sameAs: twin } }); continue; }
        seenDigest.set(d, f.name);
        let rows: Record<string, string>[];
        try { rows = readXlsxTable(f.bytes, 'Item Id'); } catch (e) { seen.push({ name: f.name, problem: { code: 'unreadable', detail: e instanceof Error ? e.message : String(e) } }); continue; }
        const headers = rows.length === 0 ? [] : Object.keys(rows[0]!);
        if (has(headers, 'EanCode', 'EAN Code', 'Barcode')) { sorted.ean.push({ ...f, rows }); seen.push({ name: f.name, kind: 'barcodes' }); }
        else if (has(headers, 'Hsn Code', 'HSN Code', 'HSN') && has(headers, 'Gst %', 'GST %', 'Gst%')) { sorted.hsn.push({ ...f, rows }); seen.push({ name: f.name, kind: 'hsn' }); }
        // OB-940: the Stock Report (Stock Summary → Product Summary): Item Id, Qty, Amount, MRP, Selling — and no purchase date.
        else if (isStockReportHeader(headers)) { sorted.stock.push({ ...f, rows }); seen.push({ name: f.name, kind: 'stock' }); }
        else if (readPurchaseReport(rows).problems.length === 0) { sorted.purchases.push({ ...f, rows }); seen.push({ name: f.name, kind: 'purchases' }); }
        else if (has(headers, 'Purc Date', 'Purchase Date', 'MRP', 'Selling')) seen.push({ name: f.name, problem: { code: 'purchases_unreadable', detail: readPurchaseReport(rows).problems.join('; ') } });
        else seen.push({ name: f.name, problem: { code: 'not_a_report', columns: headers } });
      }
      // OB-940: the opening stock, read line by line; a file whose To Date or columns cannot be read is named with why.
      let stock: StoredStock | undefined;
      if (sorted.stock.length === 1) {
        const f = sorted.stock[0]!;
        const report = readStockReport(readXlsxGrid(f.bytes));
        if (report.problems.length > 0) {
          const at = seen.findIndex((x) => x.name === f.name && x.kind === 'stock');
          seen[at] = { name: f.name, kind: 'stock', problem: { code: 'stock_unreadable', detail: report.problems.join('; ') } };
        } else stock = { file: f.name, report };
      }
      const got: { role: string; name: string; bytes: Buffer }[] = (['ean', 'hsn', 'purchases', 'stock'] as const).flatMap((k) => sorted[k].map((f, i) => ({ role: `${k}-${i + 1}`, name: f.name, bytes: f.bytes })));
      // The rates are taken as in force from the day they were read (the shop's day); never a day typed by hand.
      const ratesFrom = today();
      // MG-02: the day the old system's backup was restored on another PC and checked is a fact only a person knows — asked
      // ONCE, then remembered: an import that does not give it takes the day the newest import recorded.
      let backup = typeof b['backupRestoredOn'] === 'string' && b['backupRestoredOn'] !== '' ? b['backupRestoredOn'] : '';
      if (backup === '') {
        const list = await call('GET', '/v1/migration/old-system-imports');
        const newest = list.status === 200 ? ((list.body as { imports?: { backupRestoredOn?: string; recordedAt?: string }[] }).imports ?? []).filter((i) => typeof i.backupRestoredOn === 'string').sort((x, y) => String(y.recordedAt).localeCompare(String(x.recordedAt)))[0] : undefined;
        if (newest !== undefined) backup = newest.backupRestoredOn!;
      }
      const backupState: BackupState = backup === '' ? { state: 'missing' } : /^\d{4}-\d{2}-\d{2}$/.test(backup) ? { state: 'known', day: backup } : { state: 'not_a_date' };
      const purchaseRows = sorted.purchases.flatMap((f) => f.rows);
      const reading = readPurchaseReport(purchaseRows);
      const purchases: PurchaseFacts = { rows: reading.rows, ...(reading.oldest === undefined ? {} : { from: reading.oldest }), ...(reading.newest === undefined ? {} : { to: reading.newest }) };
      const factsSoFar = { files: seen, backup: backupState, purchases, ...(stock === undefined ? {} : { stockLines: stock.report.lines.length + stock.report.refused.length }) };
      const refuseIfRed = (panel: CheckPanel): void => {
        const first = panel.checks[0];
        if (!panel.allPassed && first !== undefined) throw new Said(first.status ?? 422, first.en, panel.checks.filter((c) => c.tone === 'fail').map((c) => c.en), panel);
      };
      refuseIfRed(readChecks(factsSoFar));
      const analysis = analyseOldSystem({ eanRows: sorted.ean.flatMap((f) => f.rows), hsnRows: sorted.hsn.flatMap((f) => f.rows), purchaseRows, today: today() });
      refuseIfRed(readChecks({ ...factsSoFar, items: analysis.items.length }));
      const importId = `bpal-${nowIso().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)}`;
      const dir = dirOf(importId);
      if (existsSync(dir)) throw new Said(409, 'An import was read this same second — wait a moment and read again.');
      mkdirSync(join(dir, 'files'), { recursive: true });
      for (const f of got) writeOnce(join(dir, 'files', `${f.role}-${f.name.replace(/[^A-Za-z0-9._ -]/g, '_')}`), f.bytes);
      const read: StoredRead = { importId, today: today(), ratesFrom, backupRestoredOn: backup, items: analysis.items, purchases, ...(stock === undefined ? {} : { stock }) };
      const readText = `${JSON.stringify(read)}\n`;
      writeOnce(join(dir, 'read.json'), readText);
      const r = await call('POST', `/v1/migration/old-system-imports/${encodeURIComponent(importId)}`, {
        source: 'bpal', readDigest: sha256(readText), items: analysis.items.length, ratesFrom, backupRestoredOn: backup,
        files: got.map((f) => ({ role: f.role, name: f.name, bytes: f.bytes.length, digest: sha256(f.bytes) })),
      }, `old-import-${importId}`);
      if (r.status !== 201 && r.status !== 200) said(r, 'Head office did not record the import (the files stay on this PC)');
      return { status: 201, json: { importId, items: analysis.items.length, files: { barcodes: sorted.ean.map((f) => f.name), hsn: sorted.hsn.map((f) => f.name), purchases: sorted.purchases.map((f) => f.name), stock: sorted.stock.map((f) => f.name) }, purchaseFiles: sorted.purchases.length, purchaseRows: reading.rows, purchasesFrom: reading.oldest ?? null, purchasesTo: reading.newest ?? null, backupRestoredOn: backup,
        stock: stock === undefined ? null : { file: stock.file, asAt: stock.report.asAt, lines: stock.report.lines.length + stock.report.refused.length, takeItWhen: TAKE_IT_WHEN } } };
    }

    const im = /^\/api\/imports\/([A-Za-z0-9._-]+)(\/.*)?$/.exec(p);
    if (im === null) throw new Said(404, 'There is nothing at this address.');
    const importId = im[1]!;
    const rest = im[2] ?? '';

    if (m === 'GET' && rest === '') {
      const st = await standing(s, importId);
      return { json: { importId, record: st.record, summary: importSummary(st.resolved), items: st.resolved, loads: st.loads, finance: st.finance, fixes: st.fixes.length, factsFrom: st.factsFrom,
        departmentNames: Object.fromEntries(STORE_DEPARTMENTS.map((d) => [d.categoryId, d.name])), stock: stockView(st.read, st.stock), checks: panelFor(st) } };
    }

    if (m === 'POST' && rest === '/fix') {
      readOf(importId);
      const kind = typeof b['kind'] === 'string' ? b['kind'] : '';
      const path = `/v1/migration/old-system-imports/${encodeURIComponent(importId)}/${kind === 'tax' ? 'tax-fixes' : 'fixes'}`;
      const r = await call('POST', path, { itemId: b['itemId'], kind, value: b['value'], reason: b['reason'] }, `fix-${importId}-${String(b['itemId'])}-${kind}-${sha256(JSON.stringify(b['value']) + String(b['reason'])).slice(0, 16)}`);
      if (r.status === 403) {
        throw new Said(403, kind === 'tax'
          ? 'Not saved: an item\'s HSN and GST rate are a tax decision — only Finance (the accountant or the owner) can save it, signed in as themselves.'
          : 'Not saved: a barcode, "sold loose", a price, the label facts or leaving an item out is fixed by whoever runs the load (the owner or the store manager), signed in as themselves.');
      }
      if (r.status !== 201 && r.status !== 200) said(r, 'Not saved');
      // OB-738: facts read for an item already on sale go to the item itself too, so it leaves head office's list.
      if (kind === 'label' && isObj(b['value'])) {
        const itemId = String(b['itemId']);
        const loaded = loadsOf(importId).some((l) => l.applied === true && l.itemIds.includes(itemId));
        if (loaded) {
          const left = await sendFactsToTheItemOnSale(s, itemId, b['value'], typeof b['reason'] === 'string' ? b['reason'].trim() : '');
          return { status: 201, json: { ...(isObj(r.body) ? r.body : {}), onSale: { updated: true, factsStillToRead: left } } };
        }
      }
      return { status: 201, json: r.body };
    }

    if (m === 'GET' && rest.startsWith('/export/')) {
      const what = rest.slice('/export/'.length);
      const st = await standing(s, importId);
      const live = st.resolved.filter((r) => !r.excluded && !r.loaded);
      if (what === 'gaps.csv') {
        return { csv: { name: `${importId}-gaps.csv`, text: forExcel(csv(['item_code', 'description', 'sold_qty', 'gap', 'what_to_do'], live.flatMap((r) => r.gaps.map((g) => [r.itemId, r.name, String(r.sold), g.kind, g.why])))) } };
      }
      if (what === 'facts-to-read.csv') {
        // OB-738 · OB-811 B: every packed good, loaded or not, with label facts still to read — best sellers first.
        return { csv: { name: `${importId}-facts-to-read.csv`, text: forExcel(csv(['item_code', 'description', 'sold_qty', 'status', 'facts_still_to_read', ...LABEL_FACTS],
          st.resolved.filter((r) => !r.excluded && r.factsToRead.length > 0).map((r) => [r.itemId, r.name, String(r.sold), r.loaded ? 'on sale at the till' : 'not loaded yet', r.factsToRead.map((k) => k.replace(/_/g, ' ')).join('; '), ...LABEL_FACTS.map((k) => r.facts[k] ?? '')]))) } };
      }
      if (what === 'items.csv') {
        // OB-800: every department — each item's department and how it is sold (kg or pieces) are columns too.
        return { csv: { name: `${importId}-items.csv`, text: forExcel(csv(['item_code', 'description', 'sold_qty', 'status', 'department', 'sold_by', 'barcodes', 'hsn', 'gst_percent', 'mrp', 'selling_price', 'cost', ...LABEL_FACTS],
          st.resolved.map((r) => [r.itemId, r.name, String(r.sold), r.loaded ? 'loaded' : r.excluded ? 'left out of the load' : r.gaps.length === 0 ? 'ready' : `${r.gaps.length} gap(s)`,
            r.department === undefined ? 'not known until the HSN is settled' : storeDepartment(r.department)?.name ?? r.department, r.soldAs === 'loose_kg' ? 'kg (loose)' : r.soldAs === 'loose_count' ? 'piece (loose)' : 'piece (pack)',
            r.barcodes.join(' '), r.hsn ?? '', r.gstBps === undefined ? '' : String(r.gstBps / 100), r.price === undefined ? '' : paiseText(r.price.mrp), r.price === undefined ? '' : paiseText(r.price.sell), r.price === undefined ? '' : paiseText(r.price.cost),
            ...LABEL_FACTS.map((k) => r.facts[k] ?? '')]))) } };
      }
      if (what === 'cost-not-known.csv') {
        // OB-958 B: the items whose opening stock loads (or loaded) with its cost NOT KNOWN — the list the cost is typed from.
        if (st.read.stock === undefined) throw new Said(404, 'This import was read without a Stock Report.');
        const placeOf: Record<OpeningStockLine['status'], string> = { loaded: 'loaded', ready: 'goes into the next load', waiting: 'waits for its item', set_aside: 'set aside' };
        return { csv: { name: `${importId}-cost-not-known.csv`, text: forExcel(csv(['report_line', 'item_code', 'description', 'qty', 'unit', 'mrp', 'cost', 'status', 'as_at'],
          costNotKnownLines(st.stock).map((l) => [String(l.line), l.itemId, l.name, l.qtyMilli === undefined ? '' : milliText(l.qtyMilli), l.uom ?? '', l.mrpMinor === undefined ? '' : paiseText(l.mrpMinor), 'not known', placeOf[l.status], st.read.stock!.report.asAt ?? '']))) } };
      }
      if (what === 'stock.csv') {
        // OB-940: every line of the Stock Report with its place — in a load, ready, waiting for its item, or set aside and why.
        if (st.read.stock === undefined) throw new Said(404, 'This import was read without a Stock Report.');
        const placeOf: Record<OpeningStockLine['status'], string> = { loaded: 'loaded', ready: 'goes into the next load', waiting: 'waits for its item', set_aside: 'set aside' };
        // OB-958: a line whose cost is not known says so — its amount and cost are blank, never 0.
        return { csv: { name: `${importId}-opening-stock.csv`, text: forExcel(csv(['report_line', 'item_code', 'description', 'mrp', 'selling', 'qty', 'unit', 'amount', 'cost_each_shown', 'cost', 'status', 'reason', 'as_at'],
          st.stock.map((l) => [String(l.line), l.itemId, l.name, l.mrpMinor === undefined ? '' : paiseText(l.mrpMinor), l.sellMinor === undefined ? '' : paiseText(l.sellMinor), l.qtyMilli === undefined ? '' : milliText(l.qtyMilli), l.uom ?? '',
            l.amountMinor === undefined || l.costNotKnown === true ? '' : paiseText(l.amountMinor), l.eachMinor === undefined ? '' : paiseText(l.eachMinor), l.costNotKnown === true ? 'not known' : '', placeOf[l.status], [l.reason, l.roundingWords ?? ''].filter((x) => x !== '').join(' · '), st.read.stock!.report.asAt ?? '']))) } };
      }
      throw new Said(404, 'There is no such export.');
    }

    if (m === 'POST' && rest === '/prepare') {
      // The ready items → the four files → sealed by the person preparing (their PIN again) → staged in their name.
      checkPin(s.userId, b['pin']);
      const signedInAt = nowIso();
      const st = await standing(s, importId);
      if (st.finance) throw new Said(403, 'Preparing a load is done by whoever runs the load (the owner or the store manager).');
      const ready = st.resolved.filter(isReady);
      if (ready.length === 0) throw new Said(422, 'No item is ready yet: every item still has a gap to fix.');
      const pending = st.loads.filter((l) => l.applied !== true);
      if (pending.length > 0) throw new Said(409, `Load ${pending[0]!.loadId} is prepared and not loaded yet. Finish it (accept, then load) before preparing another.`);
      // OB-950: prepared only when every check passes (red blocks; amber does not).
      const panel = panelFor(st);
      const red = panel.checks.filter((c) => c.tone === 'fail');
      if (red.length > 0) throw new Said(422, `Not prepared: ${panel.headline.en.toLowerCase()} — ${red[0]!.en}`, red.map((c) => c.en), panel);
      const loadId = `${importId}-load-${st.loads.length + 1}`;
      const { dir, manifest } = loadPaths(importId, loadId);
      mkdirSync(dir, { recursive: true });
      // The panel as it stood, kept once with the load (evidence for MG-06; never rewritten — hard rule #6).
      // A prepare that stopped half way left its own panel here: it stays, and this one is kept beside it (checks-2.json, …).
      const checksText = `${JSON.stringify({ loadId, preparedBy: s.userId, at: nowIso(), panel }, null, 2)}\n`;
      let checksFile = join(dir, 'checks.json');
      for (let n = 2; existsSync(checksFile); n += 1) checksFile = join(dir, `checks-${n}.json`);
      writeOnce(checksFile, checksText);
      const loadChecks: LoadChecks = { at: nowIso(), headline: panel.headline.en, lines: panel.checks.length, warns: panel.warns, digest: sha256(checksText) };
      const files: Record<string, string> = { ...sliceFilesFor(ready, st.read.ratesFrom) };
      // OB-940: the opening stock of THESE items — one line per line of the Stock Report, value to the paisa, as at its To Date.
      const readyIds = new Set(ready.map((r) => r.itemId));
      const stockIn = st.stock.filter((l) => l.status === 'ready' && readyIds.has(l.itemId));
      const asAt = st.read.stock?.report.asAt;
      if (stockIn.length > 0 && asAt !== undefined) files['opening-stock.csv'] = openingStockFile(stockIn, asAt);
      for (const [f, text] of Object.entries(files)) writeOnce(join(dir, f), text);
      // OB-800: the load names every department its items are in (no pilot department), each with its safety kinds.
      const departments = sliceDepartmentsFor(ready).map((d) => ({ categoryId: d.categoryId, name: d.name, regulated: [...d.regulated] }));
      const base = { loadId, tenantId: deps.tenantId, operator: s.userId, storeId: deps.storeId, departments, files: {} };
      writeOnce(manifest, `${JSON.stringify(base, null, 2)}\n`);
      const sealed = await sealSlice({
        manifest: base, files, targetKind: deps.targetKind, demoTenantIds: deps.demoTenantIds, sealAs: s.userId, backupRestoredOn: st.read.backupRestoredOn,
        sourceId: 'bpal', client: { request: (r) => (r.userId === s.userId ? deps.client.request({ ...r, signedInAt }) : Promise.resolve({ status: 403, body: { error: { whatHappened: 'Only the person preparing seals.' } } })) },
        pin: { askPin: async () => String(b['pin']), verifyPin: deps.verifyPin }, fingerprint: (t) => sha256(t), today: today(), now: nowIso,
      });
      if (sealed.exitCode !== 0 || sealed.manifest === undefined) throw new Said(422, 'The files could not be sealed. Nothing was staged.', sealed.lines);
      write(manifest, `${JSON.stringify(sealed.manifest, null, 2)}\n`);
      const staged = await runSliceCommand({ mode: 'stage', manifest: sealed.manifest, files, targetKind: deps.targetKind, demoTenantIds: deps.demoTenantIds, client: commandClient(s, signedInAt), hasher: (t) => sha256(t) });
      if (staged.exceptionsCsv !== undefined) {
        // OB-940: the Stock Report's lines NOT in this load are in "what was set aside" too, each with its reason (P-08).
        const q = (v: string): string => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
        const stockFile = st.read.stock?.file ?? 'Stock Report';
        const extra = st.stock.filter((l) => l.status === 'set_aside' || l.status === 'waiting')
          .map((l) => [stockFile, String(l.line), l.itemId, '', l.status === 'waiting' ? 'stock_waits_for_its_item' : `stock_${l.code ?? 'set_aside'}`, l.reason, l.status === 'waiting' ? 'waits for its item' : 'set aside'].map(q).join(','));
        writeOnce(join(dir, 'exceptions.csv'), `${staged.exceptionsCsv}${extra.length === 0 ? '' : `${extra.join('\n')}\n`}`);
      }
      if (staged.exitCode !== 0) throw new Said(422, 'The load could not be staged. Nothing was loaded.', staged.lines);
      const stagedLines = new Set((staged.staged?.bundle.openingStock ?? []).map((r) => r.reportLine));
      const stockStaged = stockIn.filter((l) => stagedLines.has(l.line));
      const loadStock: LoadStock | undefined = stockStaged.length === 0 || asAt === undefined ? undefined
        : { ...figuresOf(stockStaged), asAt, reportLines: stockStaged.map((l) => l.line), roundedLines: stockStaged.filter((l) => l.roundingWords !== undefined).length };
      saveLoads(importId, [...st.loads, { loadId, itemIds: ready.map((r) => r.itemId), preparedBy: s.userId, preparedAt: nowIso(), ...(loadStock === undefined ? {} : { stock: loadStock }), checks: loadChecks }]);
      const kg = ready.filter((r) => uomOf(r) === 'kg').length;
      return { status: 201, json: { loadId, items: ready.length, departments: departments.map((d) => ({ name: d.name, items: ready.filter((r) => r.department === d.categoryId).length })), soldByWeight: kg, stock: loadStock ?? null, checks: loadChecks, lines: [...sealed.lines, ...staged.lines] } };
    }

    const lm = /^\/loads\/([A-Za-z0-9._-]+)\/(accept|apply)$/.exec(rest);
    if (m === 'POST' && lm !== null) {
      const [, loadId, step] = lm as unknown as [string, string, 'accept' | 'apply'];
      const entry = loadsOf(importId).find((l) => l.loadId === loadId);
      if (entry === undefined) throw new Said(404, `Load ${loadId} is not on this computer.`);
      const { dir, manifest } = loadPaths(importId, loadId);
      const sealed = JSON.parse(readFileSync(manifest, 'utf8')) as unknown;
      checkPin(s.userId, b['pin']);
      const signedInAt = nowIso();
      if (step === 'accept') {
        if (entry.preparedBy === s.userId) throw new Said(403, `${s.userId} prepared this load, so ${s.userId} cannot accept it. A second person (the store manager or the owner) reads the list and accepts it, signed in as themselves.`);
        // OB-950: ONE Accept. The second person reads the same check panel; what they accept is that panel, line by line, as it
        // stands NOW — recorded at head office as their statement (MG-06), with their own note when they add one. A panel with a
        // red line is never accepted.
        const st = await standing(s, importId);
        if (st.finance) throw new Said(403, 'Accepting a load is done by a second person who runs loads (the store manager or the owner), signed in as themselves.');
        const already = st.loads.find((l) => l.loadId === loadId)?.acceptedBy;
        if (already !== undefined) throw new Said(409, `Load ${loadId} is already accepted by ${already} — nothing more to accept. ${entry.preparedBy} loads it.`);
        const panel = panelFor(st);
        const note = typeof b['statement'] === 'string' ? b['statement'] : typeof b['note'] === 'string' ? b['note'] : '';
        const statement = acceptanceStatement(panel, loadId, entry.itemIds.length, note);
        if (statement === undefined) {
          const red = panel.checks.filter((c) => c.tone === 'fail');
          throw new Said(409, `Not accepted: the checks no longer pass (${panel.headline.en.toLowerCase()}) — ${red[0]?.en ?? ''}`, red.map((c) => c.en), panel);
        }
        const r = await runSliceCommand({ mode: 'accept', manifest: sealed, files: sliceFilesIn(dir), targetKind: deps.targetKind, demoTenantIds: deps.demoTenantIds, acceptAs: s.userId, statement, client: commandClient(s, signedInAt), hasher: (t) => sha256(t) });
        if (r.exitCode !== 0) throw new Said(422, 'Not accepted.', r.lines);
        saveLoads(importId, loadsOf(importId).map((l) => (l.loadId === loadId ? { ...l, acceptedBy: s.userId } : l)));
        return { json: { accepted: true, acceptedBy: s.userId, preparedBy: entry.preparedBy, statement, lines: r.lines } };
      }
      if (entry.preparedBy !== s.userId) throw new Said(403, `Load ${loadId} is loaded by the person who prepared it (${entry.preparedBy}), signed in as themselves.`);
      const r = await runSliceCommand({ mode: 'apply', manifest: sealed, files: sliceFilesIn(dir), targetKind: deps.targetKind, demoTenantIds: deps.demoTenantIds, client: commandClient(s, signedInAt), hasher: (t) => sha256(t) });
      if (r.exitCode !== 0) throw new Said(422, 'Not loaded.', r.lines);
      const loads = loadsOf(importId).map((l) => (l.loadId === loadId ? { ...l, applied: true } : l));
      saveLoads(importId, loads);
      return { json: { applied: true, lines: r.lines } };
    }

    if (m === 'GET' && /^\/loads\/[A-Za-z0-9._-]+\/exceptions\.csv$/.test(rest)) {
      const loadId = rest.split('/')[2]!;
      const { dir } = loadPaths(importId, loadId);
      const f = join(dir, 'exceptions.csv');
      return { csv: { name: `${loadId}-exceptions.csv`, text: existsSync(f) ? forExcel(readFileSync(f, 'utf8')) : '\uFEFFnothing was set aside\r\n' } };
    }

    throw new Said(404, 'There is nothing at this address.');
  }

  return async (req, res) => {
    const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
    try {
      // Audit 27 Nov 2026 item 4: an address that cannot be read (a request line such as `GET //`) is the caller's mistake —
      // 400 in words, never "something went wrong on this PC".
      let url: URL;
      try { url = new URL(req.url ?? '/', 'http://127.0.0.1'); } catch { req.resume(); throw new Said(400, 'The address in this request could not be read. Nothing was changed.'); }
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        res.writeHead(200, { ...headers, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'" });
        res.end(deps.pageHtml);
        return;
      }
      // A write must come from this page (same origin), never from another site the browser has open.
      if (req.method !== 'GET' && req.headers['x-sre-import'] !== '1') throw new Said(403, 'Refused: this request did not come from the import page.');
      const chunks: Buffer[] = []; let size = 0;
      for await (const c of req) { size += (c as Buffer).length; if (size > MAX_UPLOAD_BYTES) throw new Said(413, 'The files are too big together (over 96 MB).'); chunks.push(c as Buffer); }
      let body: unknown;
      if (chunks.length > 0) { try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Said(400, 'The request could not be read.'); } }
      const out = await route(req, url, body);
      const extra = out.cookie === undefined ? {} : { 'set-cookie': out.cookie };
      if (out.csv !== undefined) {
        res.writeHead(200, { ...headers, ...extra, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${out.csv.name}"` });
        res.end(out.csv.text);
        return;
      }
      res.writeHead(out.status ?? 200, { ...headers, ...extra, 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(out.json ?? {}));
    } catch (e) {
      const status = e instanceof Said ? e.status : 500;
      const message = e instanceof Said ? e.message : `Something went wrong on this PC: ${e instanceof Error ? e.message : String(e)}. Nothing more was done — send a photo of this.`;
      res.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8' });
      // OB-950: `signedOut` only when the session is gone — a wrong PIN at a step (also 401) keeps the person signed in.
      res.end(JSON.stringify({ error: message, lines: e instanceof Said ? e.lines : [], ...(e instanceof Said && e.checks !== undefined ? { checks: e.checks } : {}), ...(status === 401 && message === SIGN_IN ? { signedOut: true } : {}) }));
    }
  };
}
