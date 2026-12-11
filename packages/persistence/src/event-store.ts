// Durable event store (roadmap §30.2 / §31.1, hard rule #2) — the async, tenant-
// scoped persistence behind the append-only ledger. The offline-first EDGE hot path
// commits to the synchronous in-memory `LedgerStore` (packages/ledger) and queues to
// the outbox; this store is the DURABLE log (embedded SQL at the edge, PostgreSQL in
// the cloud) that events are written through and that the sync agent drains into.
//
// The contract mirrors the sync `LedgerStore` but async and multi-tenant:
//   • append is idempotent on (tenantId, idempotencyKey) — a replay returns the
//     existing row (deduped), never a second effect (§31.1);
//   • the key is scoped to the tenant, so the same key under two tenants is two
//     distinct events (ADR-0003 / §35 — never cross-tenant);
//   • there is NO update/delete — a correction is a new compensating event (#2).

import type { DomainEvent } from '../../contracts/src/event';
import type { SqlClient, SqlRow } from './sql-client';
import { scopedTo } from './sql-client';
import { TenantNotRegisteredError, isTenantFkViolation } from './tenants';

/** An event as persisted: the domain event plus its tenant, stream and append seq. */
export interface PersistedEvent<TType extends string = string, TPayload = unknown> {
  readonly seq: number;
  readonly tenantId: string;
  readonly stream: string;
  readonly event: DomainEvent<TType, TPayload>;
}

export interface ReadOptions {
  /** Only events after this append sequence — the tail behind a snapshot. */
  readonly sinceSeq?: number;
  readonly type?: string;
  /**
   * Only events that happened in `[from, to)`, by `occurredAt`.
   *
   * Served by `event_ledger_type_idx` on `(tenant_id, type, occurred_at)`. This is what makes
   * "today's takings" a read of today rather than a read of every sale the shop has ever made
   * followed by a filter — and the owner looks at that number daily, so it is the one query in the
   * system guaranteed to be run against the largest table every morning forever.
   */
  readonly from?: string;
  readonly to?: string;
}

export interface AppendResult {
  readonly record: PersistedEvent;
  readonly deduped: boolean;
}

/** One event bound for a stream — the unit of an atomic multi-event append. */
export interface BatchEntry {
  readonly stream: string;
  readonly event: DomainEvent;
}

/**
 * An expected-version guard on a batch (Wave 2a · audit PF-01 / SF-04 / FUL-02 / PA-11 · hard rule #10).
 *
 * Idempotency stops the SAME command landing twice; it does not stop two DIFFERENT commands — two refunds of
 * one sale with two ids, two transfers out of one stock — each reading the same balance and each appending.
 * The guard is a version per business `key` ('refund:<saleId>', 'stock:<location>:<product>', …): the writer
 * reads it (`guardVersion`) before it decides, and the append succeeds only while it still holds; the append
 * then bumps it. Two competitors read the same version; one lands and bumps it; the other's append is refused
 * by name (`ConcurrencyConflictError`) and its whole batch is rolled back — never silent last-write-wins.
 */
export interface WriteGuard {
  readonly key: string;
  /** The version the writer read; 0 for a key nobody has written under yet. */
  readonly expectedVersion: number;
}

export interface AppendOptions {
  readonly guard?: WriteGuard;
  /**
   * Further guards the SAME batch must hold (each checked and bumped with `guard`, all or none) — for a write that
   * spends two things at once, e.g. a purchase-order amendment that moves the order AND spends the month's open-to-buy.
   * Only honoured together with `guard`.
   */
  readonly alsoGuards?: readonly WriteGuard[];
}

/** Every guard a batch must hold: `guard` then `alsoGuards` (none when there is no `guard`). */
function guardsOf(options?: AppendOptions): readonly WriteGuard[] {
  return options?.guard === undefined ? [] : [options.guard, ...(options.alsoGuards ?? [])];
}

/** The named loss of a compare-and-append: the key's version moved between the read and the write. */
export class ConcurrencyConflictError extends Error {
  constructor(readonly key: string, readonly expectedVersion: number) {
    super(`Concurrent change on "${key}": expected version ${expectedVersion} but it has moved — this write was not applied.`);
    this.name = 'ConcurrencyConflictError';
  }
}

/**
 * The named refusal of an append whose event id is already held by a DIFFERENT event (another idempotency key).
 * Two writers presenting the same id with the same key are one event and collapse as a dedup; the same id under a
 * different key is a genuine clash, and it is never silently swallowed (hard rule #10).
 */
export class EventIdClashError extends Error {
  constructor(readonly eventId: string, readonly idempotencyKey: string, readonly storedIdempotencyKey: string) {
    super(`Event id "${eventId}" is already recorded under another key ("${storedIdempotencyKey}"), so "${idempotencyKey}" was not appended.`);
    this.name = 'EventIdClashError';
  }
}

/** The durable, append-only, tenant-scoped event store. */
export interface EventStore {
  /** Append an event to a tenant's logical stream; idempotent on its idempotency key. */
  append(tenantId: string, stream: string, event: DomainEvent): Promise<AppendResult>;
  /**
   * Append several events for one tenant **atomically** — all of them commit, or none do. This is
   * the boundary a money-critical command draws around its events (audit FND-01 / GAP-DATA-01): a
   * sale writes both its `SaleCommitted` and its receipt-number index, and a crash between the two
   * must not leave a sale with no receipt or a receipt with no sale. Each entry keeps its own
   * idempotency key, so a whole-batch retry dedups every event independently and the result array
   * lines up one-to-one with `entries`, in order.
   *
   * Atomicity comes from the SQL store running the batch inside one transaction; a store or client
   * that cannot (an embedded engine, a fake) writes sequentially, which is still idempotent but no
   * longer crash-atomic — the SQL adapter is the one that guarantees the boundary.
   */
  appendBatch(tenantId: string, entries: readonly BatchEntry[], options?: AppendOptions): Promise<readonly AppendResult[]>;
  /**
   * The current version of a write guard's key — 0 until something has been appended under it. A command
   * reads this BEFORE its authoritative read and passes it back as `expectedVersion`; if anything under the
   * key landed in between, the append is refused by name (`ConcurrencyConflictError`).
   */
  guardVersion(tenantId: string, key: string): Promise<number>;
  /** Find an event by its idempotency key within a tenant (dedupe lookup). */
  findByIdempotencyKey(tenantId: string, idempotencyKey: string): Promise<PersistedEvent | undefined>;
  /**
   * Verifier r20 (cost): which of these idempotency keys the tenant holds — ONE indexed read (the ledger's unique
   * (tenant, key) index) instead of one lookup per key. Optional: a store without it is asked key by key.
   */
  existingIdempotencyKeys?(tenantId: string, idempotencyKeys: readonly string[]): Promise<ReadonlySet<string>>;
  /**
   * Events in a tenant's stream, in append order — the projection scan.
   *
   * `sinceSeq` and `type` narrow it **at the store**, not afterwards. That distinction is the
   * whole value: a caller that reads a million events and keeps forty has still read a million,
   * and no amount of filtering in the application makes the read cheaper. It is also invisible to
   * a timing test, because filtering a million rows is quick compared with folding them — which is
   * why the test that guards this counts rows rather than milliseconds.
   */
  readStream(tenantId: string, stream: string, opts?: ReadOptions): Promise<readonly PersistedEvent[]>;
  /**
   * D-201: several of a tenant's streams at once — for each stream named, exactly what `readStream` gives for it (append
   * order, the same narrowing), in ONE read rather than one per stream. A stream with nothing in it maps to an empty list.
   * The catalogue pack is the case that needed it: each product keeps its own price-list stream, and a pack built for
   * 10,000 products asked the database 10,000 times. OPTIONAL: `readEachStream` asks a store without it stream by stream.
   */
  readStreams?(tenantId: string, streams: readonly string[], opts?: ReadOptions): Promise<ReadonlyMap<string, readonly PersistedEvent[]>>;
  /**
   * The most recent event of one type in a stream, **without reading the ones before it**.
   *
   * "Current" is a fold, and folding is what makes the ledger the only truth — but *the latest of
   * a type* is a fold with an answer at the end of the stream, and reading forward to reach it is
   * work nobody needs. The catalogue is the case that forced this: a shop publishing a price list
   * a day has 365 packs a year, each one holding its entire product master, and answering "which
   * version are we on?" was deserialising all of them to look at the last.
   */
  latestOfType(tenantId: string, stream: string, type: string): Promise<PersistedEvent | undefined>;
  /**
   * Every event a tenant holds, across all its streams, in append order — the tenant's whole
   * dataset, for export (M36-FR-03: a tenant owns and can export its data, P-06 / OD-09).
   * Strictly tenant-scoped: it never returns another tenant's rows, which is the critical
   * isolation guarantee (§35). A full read by design — an export reads everything — so it is a
   * deliberate, governed call, not a hot path, and it removes nothing (hard rule #6).
   */
  exportTenant(tenantId: string): Promise<readonly PersistedEvent[]>;
  /**
   * Register a tenant as provisioned (db/migrations/0013), so the database accepts rows for it. Idempotent. Called at
   * the moments a tenant comes into being — genesis at boot, the bootstrap tool — and recorded with who did it. A
   * store with no register (memory, the edge) treats this as a no-op: the FK is a cloud-database guarantee.
   */
  registerTenant(tenantId: string, registeredBy: string): Promise<void>;
  /**
   * Verifier r19 HW-1 — a VISIBILITY FENCE for an incremental read (optional; a store without it is read with a lag
   * instead). `positionFence` answers the newest position visible in a stream now, and a token; once
   * `fenceSettled(token)` is true, every event at or below that position is visible to every later read — even one whose
   * transaction drew its position early and committed late (PostgreSQL hands out positions before commit). A projection
   * may then snapshot up to that position and never miss a late commit. The in-memory store appends synchronously, so its
   * fence is always settled.
   */
  positionFence?(tenantId: string, stream: string): Promise<{ readonly seq: number; readonly token: string }>;
  fenceSettled?(tenantId: string, token: string): Promise<boolean>;
}

function tenantKey(tenantId: string, idempotencyKey: string): string {
  // NUL separator can't appear in either id, so the composite key is unambiguous.
  return `${tenantId}\u0000${idempotencyKey}`;
}

/**
 * In-memory reference implementation — the behavioural contract every EventStore
 * must satisfy (used in tests and at the store edge before a durable store is
 * wired). Append-only: it exposes no way to change or remove a stored event.
 */
export class InMemoryEventStore implements EventStore {
  private readonly records: PersistedEvent[] = [];
  private readonly byKey = new Map<string, PersistedEvent>();
  /** Event ids per tenant — PostgreSQL's UNIQUE (tenant_id, id), modelled so both stores refuse a clash alike. */
  private readonly byId = new Map<string, PersistedEvent>();
  /**
   * Streams, indexed.
   *
   * Without this, `readStream` filtered every record the store held — so reading a stream with
   * three events in it cost the same as reading one with three hundred thousand, and the reference
   * implementation quietly stopped modelling the contract it exists to define. It matters beyond
   * tests: this is the store the edge runs on.
   */
  private readonly byStream = new Map<string, PersistedEvent[]>();
  /** The write guards (Wave 2a): one version per (tenant, key), bumped by every guarded append that lands. */
  private readonly guards = new Map<string, number>();
  private seq = 0;

  append(tenantId: string, stream: string, event: DomainEvent): Promise<AppendResult> {
    return this.appendBatch(tenantId, [{ stream, event }]).then((r) => r[0]!);
  }

  guardVersion(tenantId: string, key: string): Promise<number> {
    return Promise.resolve(this.guards.get(tenantKey(tenantId, key)) ?? 0);
  }

  /** Verifier r19 HW-1: appends here are synchronous, so the newest position in a stream is already settled. */
  positionFence(tenantId: string, stream: string): Promise<{ readonly seq: number; readonly token: string }> {
    const records = this.byStream.get(tenantKey(tenantId, stream)) ?? [];
    return Promise.resolve({ seq: records.length === 0 ? 0 : records[records.length - 1]!.seq, token: '' });
  }

  fenceSettled(): Promise<boolean> {
    return Promise.resolve(true);
  }

  appendBatch(tenantId: string, entries: readonly BatchEntry[], options?: AppendOptions): Promise<readonly AppendResult[]> {
    // All-or-nothing without a database: STAGE every entry (resolving dedups against both the
    // committed store and earlier entries in this same batch), then apply the staged records in one
    // mutation pass. Single-threaded JS has no await points here, so the batch is atomic by
    // construction — the crash-in-the-middle a partial batch would represent cannot occur.
    const results: AppendResult[] = [];
    const staged: PersistedEvent[] = [];
    const stagedByKey = new Map<string, PersistedEvent>();
    const stagedById = new Map<string, PersistedEvent>();
    let nextSeq = this.seq;
    for (const { stream, event } of entries) {
      const key = tenantKey(tenantId, event.idempotencyKey);
      const existing = this.byKey.get(key) ?? stagedByKey.get(key);
      if (existing) {
        results.push({ record: existing, deduped: true });
        continue;
      }
      // Same id under another key: a genuine clash, refused by name exactly as the SQL store refuses it.
      const idKey = tenantKey(tenantId, event.id);
      const holder = this.byId.get(idKey) ?? stagedById.get(idKey);
      if (holder) {
        return Promise.reject(new EventIdClashError(event.id, event.idempotencyKey, holder.event.idempotencyKey));
      }
      nextSeq += 1;
      const record: PersistedEvent = Object.freeze({ seq: nextSeq, tenantId, stream, event });
      staged.push(record);
      stagedByKey.set(key, record);
      stagedById.set(idKey, record);
      results.push({ record, deduped: false });
    }
    // The guard (Wave 2a): checked and bumped in this same synchronous pass, so the compare and the append are one
    // step — the audit's double-spend (two requests awaiting between read and append) meets a version that has
    // moved. A batch that dedups ENTIRELY is a replay of a command that already landed: it never touches the guard,
    // so a lane retrying a lost reply with the version it first read still gets its idempotent answer.
    if (options?.guard !== undefined && staged.length > 0) {
      const all = guardsOf(options);
      // Checked in order, each against the version the guards before it in this batch leave — exactly as the SQL store's
      // sequential compare-and-bump: the same key named twice, at v then v+1, moves it by two (OB-850: several document
      // numbers from one range in one save); named twice at the same version, the second is refused.
      const seen = new Map<string, number>();
      for (const g of all) {
        const gkey = tenantKey(tenantId, g.key);
        const current = seen.get(gkey) ?? this.guards.get(gkey) ?? 0;
        if (current !== g.expectedVersion) return Promise.reject(new ConcurrencyConflictError(g.key, g.expectedVersion));
        seen.set(gkey, current + 1);
      }
      for (const g of all) {
        const gkey = tenantKey(tenantId, g.key);
        this.guards.set(gkey, (this.guards.get(gkey) ?? 0) + 1);
      }
    }
    // Commit — one pass, no interleaving, so either every staged record lands or (on no staging) none.
    for (const record of staged) {
      this.records.push(record);
      this.byKey.set(tenantKey(record.tenantId, record.event.idempotencyKey), record);
      this.byId.set(tenantKey(record.tenantId, record.event.id), record);
      const skey = tenantKey(record.tenantId, record.stream);
      const inStream = this.byStream.get(skey);
      if (inStream === undefined) this.byStream.set(skey, [record]); else inStream.push(record);
    }
    this.seq = nextSeq;
    return Promise.resolve(results);
  }

  findByIdempotencyKey(tenantId: string, idempotencyKey: string): Promise<PersistedEvent | undefined> {
    return Promise.resolve(this.byKey.get(tenantKey(tenantId, idempotencyKey)));
  }

  existingIdempotencyKeys(tenantId: string, idempotencyKeys: readonly string[]): Promise<ReadonlySet<string>> {
    return Promise.resolve(new Set(idempotencyKeys.filter((k) => this.byKey.has(tenantKey(tenantId, k)))));
  }

  readStream(tenantId: string, stream: string, opts?: ReadOptions): Promise<readonly PersistedEvent[]> {
    const inStream = this.byStream.get(tenantKey(tenantId, stream)) ?? [];
    // Binary search rather than a filter: the array is seq-ordered by construction, so the tail
    // can be found without touching the head. Scanning past a million events to reach the last
    // forty is the exact cost this parameter exists to avoid, and doing it here would mean the
    // reference implementation quietly did not honour its own contract.
    const from = opts?.sinceSeq === undefined ? 0 : lowerBound(inStream, opts.sinceSeq);
    const tail = from === 0 ? inStream : inStream.slice(from);
    const matches = (r: PersistedEvent): boolean =>
      (opts?.type === undefined || r.event.type === opts.type)
      && (opts?.from === undefined || r.event.occurredAt >= opts.from)
      && (opts?.to === undefined || r.event.occurredAt < opts.to);
    return Promise.resolve(
      opts === undefined || (opts.type === undefined && opts.from === undefined && opts.to === undefined)
        ? tail : tail.filter(matches),
    );
  }

  async readStreams(tenantId: string, streams: readonly string[], opts?: ReadOptions): Promise<ReadonlyMap<string, readonly PersistedEvent[]>> {
    const out = new Map<string, readonly PersistedEvent[]>();
    for (const stream of streams) if (!out.has(stream)) out.set(stream, await this.readStream(tenantId, stream, opts));
    return out;
  }

  registerTenant(): Promise<void> { return Promise.resolve(); } // no register in memory — every tenant is welcome here

  exportTenant(tenantId: string): Promise<readonly PersistedEvent[]> {
    // The master list is seq-ordered by construction, so a filter over it yields the tenant's
    // whole history in append order. Only this tenant's rows — never another's (§35).
    return Promise.resolve(this.records.filter((r) => r.tenantId === tenantId));
  }

  latestOfType(tenantId: string, stream: string, type: string): Promise<PersistedEvent | undefined> {
    const inStream = this.byStream.get(tenantKey(tenantId, stream)) ?? [];
    for (let i = inStream.length - 1; i >= 0; i -= 1) {
      const record = inStream[i]!;
      if (record.event.type === type) return Promise.resolve(record);
    }
    return Promise.resolve(undefined);
  }
}

/** Index of the first record with `seq > since`, by binary search over a seq-ordered array. */
function lowerBound(records: readonly PersistedEvent[], since: number): number {
  let lo = 0;
  let hi = records.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (records[mid]!.seq > since) hi = mid; else lo = mid + 1;
  }
  return lo;
}

/** Map an event_ledger row (snake_case) to a PersistedEvent. */
function rowToPersisted(row: SqlRow): PersistedEvent {
  const occurredAt = row['occurred_at'];
  return Object.freeze({
    seq: Number(row['seq']),
    tenantId: String(row['tenant_id']),
    stream: String(row['stream']),
    event: Object.freeze({
      id: String(row['id']),
      type: String(row['type']),
      // The client returns timestamptz as an ISO-8601 string (driver type parser).
      occurredAt: typeof occurredAt === 'string' ? occurredAt : new Date(String(occurredAt)).toISOString(),
      idempotencyKey: String(row['idempotency_key']),
      source: String(row['source']),
      version: Number(row['version']),
      payload: row['payload'],
    }),
  });
}

const COLUMNS = 'seq, id, tenant_id, stream, type, occurred_at, idempotency_key, source, version, payload';
/** D-201: how many streams one `readStreams` statement names at most. */
const READ_STREAMS_AT_ONCE = 1_000;

/**
 * SQL-backed event store over the `event_ledger` table (migration 0001). Depends
 * only on the `SqlClient` port, so it runs against PostgreSQL in the cloud or an
 * embedded SQL engine at the edge, and is testable with a fake client. Append uses
 * INSERT … ON CONFLICT DO NOTHING (a mutating upsert is deliberately never used —
 * this log is append-only) and reads back on conflict, so a replay is idempotent.
 */
export class SqlEventStore implements EventStore {
  constructor(private readonly client: SqlClient) {}

  async append(tenantId: string, stream: string, event: DomainEvent): Promise<AppendResult> {
    return (await this.appendBatch(tenantId, [{ stream, event }]))[0]!;
  }

  appendBatch(tenantId: string, entries: readonly BatchEntry[], options?: AppendOptions): Promise<readonly AppendResult[]> {
    // A batch of two or more runs in ONE transaction when the client offers one, so a crash between
    // two events of a command leaves the ledger with all of them or none (FND-01). A single event is
    // already atomic on its own — a lone INSERT needs no transaction, so the common single-append
    // path pays no BEGIN/COMMIT overhead. A client without a transaction primitive (an embedded
    // engine, a fake) falls back to sequential appends: still idempotent, but the atomicity of a
    // multi-event batch then rests on the SQL adapter, as the contract says.
    //
    // A GUARDED batch (Wave 2a) always runs in a transaction: the inserts, then the guard's compare-and-bump
    // on the same connection, so a lost compare rolls every insert back. Without a transaction primitive the
    // guard cannot be honoured, and it fails closed by name rather than appending unguarded (hard rule #10).
    const guard = options?.guard;
    const run = (client: SqlClient): Promise<AppendResult[]> => this.appendAllWith(client, tenantId, entries, guardsOf(options));
    // Row-level security (migration 0012): the statements run on the tenant's scoped view, so the database
    // itself refuses a row for any other tenant — even if a bug here ever bound the wrong id.
    const scoped = scopedTo(this.client, tenantId);
    if (guard !== undefined && scoped.transaction === undefined) {
      return Promise.reject(new Error(`A guarded append ("${guard.key}") needs a transactional SQL client; this one offers none, so the write was refused rather than made unguarded.`));
    }
    return (entries.length > 1 || guard !== undefined) && scoped.transaction
      ? scoped.transaction(run)
      : run(scoped);
  }

  /**
   * Verifier r19 HW-1 — the newest position visible in the stream and the transaction horizon of the SAME snapshot (one
   * statement). Every insert takes its transaction id before its position (above), so an event at or below that position
   * that this snapshot cannot see belongs to a transaction that was already running — one with an id below the horizon.
   */
  async positionFence(tenantId: string, stream: string): Promise<{ readonly seq: number; readonly token: string }> {
    const rows = await scopedTo(this.client, tenantId).query<{ seq: number | string | null; horizon: string }>(
      `SELECT (SELECT max(seq) FROM event_ledger WHERE tenant_id = $1 AND stream = $2) AS seq,
              pg_snapshot_xmax(pg_current_snapshot())::text AS horizon`,
      [tenantId, stream],
    );
    return { seq: Number(rows[0]?.seq ?? 0), token: String(rows[0]!.horizon) };
  }

  /** Verifier r19 HW-1: settled once no transaction below the fence's horizon is still running (committed or rolled back). */
  async fenceSettled(tenantId: string, token: string): Promise<boolean> {
    if (!/^\d+$/.test(token)) return false;
    const rows = await scopedTo(this.client, tenantId).query<{ settled: boolean }>(
      'SELECT pg_snapshot_xmin(pg_current_snapshot()) >= $1::xid8 AS settled', [token],
    );
    return rows[0]?.settled === true;
  }

  async guardVersion(tenantId: string, key: string): Promise<number> {
    const rows = await scopedTo(this.client, tenantId).query<{ version: number | string }>(
      'SELECT version FROM write_guards WHERE tenant_id = $1 AND key = $2',
      [tenantId, key],
    );
    return rows.length === 0 ? 0 : Number(rows[0]!.version);
  }

  /**
   * Append every entry through one client, in order. The read-back after a conflict uses the SAME
   * `client` — inside a transaction that is the transactional connection, so it sees this batch's
   * own uncommitted inserts; using `this.client` (a different pool connection) would not.
   */
  private async appendAllWith(
    client: SqlClient, tenantId: string, entries: readonly BatchEntry[], guards: readonly WriteGuard[],
  ): Promise<AppendResult[]> {
    const results: AppendResult[] = [];
    for (const { stream, event } of entries) {
      let inserted;
      try {
        inserted = await client.query(
        // Verifier r19 HW-1: the one-time filter takes this transaction's id BEFORE the row's position is drawn (the
        // identity default is evaluated in the projection, after the filter), so a position is never older than the
        // transaction holding it — what makes `positionFence` exact.
        `INSERT INTO event_ledger (id, tenant_id, stream, type, occurred_at, idempotency_key, source, version, payload)
         SELECT $1::text, $2::uuid, $3::text, $4::text, $5::timestamptz, $6::text, $7::text, $8::int, $9::jsonb
         WHERE pg_current_xact_id() IS NOT NULL
         ON CONFLICT DO NOTHING
         RETURNING ${COLUMNS}`,
        [
          event.id,
          tenantId,
          stream,
          event.type,
          event.occurredAt,
          event.idempotencyKey,
          event.source,
          event.version,
          JSON.stringify(event.payload),
        ],
      );
      } catch (err) {
        // The database refused a row for a tenant nobody provisioned (db/migrations/0013) — say so by name.
        if (isTenantFkViolation(err)) throw new TenantNotRegisteredError(tenantId);
        throw err;
      }
      if (inserted.length > 0) {
        results.push({ record: rowToPersisted(inserted[0]!), deduped: false });
        continue;
      }
      // A conflicting row already exists — read it back on this same client and dedup.
      //
      // The INSERT names NO conflict target, so EVERY unique constraint is an arbiter: the idempotency key AND the
      // event id. Naming only the key (as this did before) let two concurrent appends of the SAME event (same fixed
      // id, same key — a relay re-send, an amendment re-sent twice at once) race past the key's pre-check and meet
      // the id's constraint as a raw unique violation: a 500 where a dedup was owed. Now the loser waits for the
      // winner, inserts nothing, and is resolved here by what is actually stored:
      //   • a row under this key  → the same event: dedup (the stored row is returned, nothing overwritten);
      //   • a row under this id with ANOTHER key → a genuine clash, refused by name (never silently kept).
      const existing = await client.query(
        `SELECT ${COLUMNS} FROM event_ledger WHERE tenant_id = $1 AND idempotency_key = $2`,
        [tenantId, event.idempotencyKey],
      );
      if (existing.length === 0) {
        const byId = await client.query(
          `SELECT ${COLUMNS} FROM event_ledger WHERE tenant_id = $1 AND id = $2`,
          [tenantId, event.id],
        );
        if (byId.length > 0) {
          throw new EventIdClashError(event.id, event.idempotencyKey, String(byId[0]!['idempotency_key']));
        }
        throw new Error(`Append for "${event.idempotencyKey}" conflicted but no row was found.`);
      }
      results.push({ record: rowToPersisted(existing[0]!), deduped: true });
    }
    // The guard (Wave 2a), after the inserts and on the SAME connection. A batch that deduped entirely is a replay
    // of a command that already landed and never touches the guard. Otherwise: make sure the key's row exists,
    // then bump it ONLY if it still holds the version the writer read. The UPDATE takes the row lock, so two
    // competing transactions serialise on it; the second re-evaluates the WHERE after the first commits, finds
    // the version moved, updates no row — and this whole transaction rolls back with the conflict named.
    // Several guards (`alsoGuards`) are taken in key order, so two batches holding the same pair never deadlock.
    if (guards.length > 0 && results.some((r) => !r.deduped)) {
      // The same key named more than once (OB-850) is bumped in the order of the versions named: v, then v+1, …
      for (const guard of [...guards].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.expectedVersion - b.expectedVersion))) {
        await client.query(
          'INSERT INTO write_guards (tenant_id, key, version) VALUES ($1, $2, 0) ON CONFLICT (tenant_id, key) DO NOTHING',
          [tenantId, guard.key],
        );
        const bumped = await client.query(
          'UPDATE write_guards SET version = version + 1, updated_at = now() WHERE tenant_id = $1 AND key = $2 AND version = $3 RETURNING version',
          [tenantId, guard.key, guard.expectedVersion],
        );
        if (bumped.length === 0) throw new ConcurrencyConflictError(guard.key, guard.expectedVersion);
      }
    }
    return results;
  }

  async findByIdempotencyKey(
    tenantId: string,
    idempotencyKey: string,
  ): Promise<PersistedEvent | undefined> {
    const rows = await scopedTo(this.client, tenantId).query(
      `SELECT ${COLUMNS} FROM event_ledger WHERE tenant_id = $1 AND idempotency_key = $2`,
      [tenantId, idempotencyKey],
    );
    return rows.length > 0 ? rowToPersisted(rows[0]!) : undefined;
  }

  async existingIdempotencyKeys(tenantId: string, idempotencyKeys: readonly string[]): Promise<ReadonlySet<string>> {
    if (idempotencyKeys.length === 0) return new Set();
    // The unique (tenant_id, idempotency_key) index answers the whole list in one statement.
    const rows = await scopedTo(this.client, tenantId).query<{ idempotency_key: string }>(
      'SELECT idempotency_key FROM event_ledger WHERE tenant_id = $1 AND idempotency_key = ANY($2::text[])',
      [tenantId, [...idempotencyKeys]],
    );
    return new Set(rows.map((r) => String(r.idempotency_key)));
  }

  async readStream(
    tenantId: string, stream: string, opts?: ReadOptions,
  ): Promise<readonly PersistedEvent[]> {
    // `event_ledger_stream_idx` is (tenant_id, stream, seq), so `seq > $3` is a range scan from a
    // position rather than a read of the stream with a filter over it; `event_ledger_type_idx` on
    // (tenant_id, type, occurred_at) serves the time window.
    const rows = await scopedTo(this.client, tenantId).query(
      `SELECT ${COLUMNS} FROM event_ledger
       WHERE tenant_id = $1 AND stream = $2
         AND ($3::bigint IS NULL OR seq > $3::bigint)
         AND ($4::text IS NULL OR type = $4::text)
         AND ($5::timestamptz IS NULL OR occurred_at >= $5::timestamptz)
         AND ($6::timestamptz IS NULL OR occurred_at < $6::timestamptz)
       ORDER BY seq ASC`,
      [tenantId, stream, opts?.sinceSeq ?? null, opts?.type ?? null, opts?.from ?? null, opts?.to ?? null],
    );
    return rows.map(rowToPersisted);
  }

  async readStreams(
    tenantId: string, streams: readonly string[], opts?: ReadOptions,
  ): Promise<ReadonlyMap<string, readonly PersistedEvent[]>> {
    const names = [...new Set(streams)];
    const out = new Map<string, PersistedEvent[]>(names.map((n) => [n, []]));
    // The same statement as `readStream`, for a list of streams (`stream = ANY`), a slice at a time so no statement grows
    // without bound; each stream's rows come back in seq order, exactly as `readStream` returns them.
    for (let i = 0; i < names.length; i += READ_STREAMS_AT_ONCE) {
      const rows = await scopedTo(this.client, tenantId).query(
        `SELECT ${COLUMNS} FROM event_ledger
         WHERE tenant_id = $1 AND stream = ANY($2::text[])
           AND ($3::bigint IS NULL OR seq > $3::bigint)
           AND ($4::text IS NULL OR type = $4::text)
           AND ($5::timestamptz IS NULL OR occurred_at >= $5::timestamptz)
           AND ($6::timestamptz IS NULL OR occurred_at < $6::timestamptz)
         ORDER BY seq ASC`,
        [tenantId, names.slice(i, i + READ_STREAMS_AT_ONCE), opts?.sinceSeq ?? null, opts?.type ?? null, opts?.from ?? null, opts?.to ?? null],
      );
      for (const row of rows) {
        const record = rowToPersisted(row);
        out.get(record.stream)?.push(record);
      }
    }
    return out;
  }

  async latestOfType(
    tenantId: string, stream: string, type: string,
  ): Promise<PersistedEvent | undefined> {
    // `event_ledger_stream_type_idx` (migration 0006) makes this an index scan of one row rather
    // than a read of the whole stream. Without the index it is still correct and still slow, which
    // is the failure mode worth being explicit about.
    const rows = await scopedTo(this.client, tenantId).query(
      `SELECT ${COLUMNS} FROM event_ledger
       WHERE tenant_id = $1 AND stream = $2 AND type = $3
       ORDER BY seq DESC LIMIT 1`,
      [tenantId, stream, type],
    );
    return rows.length > 0 ? rowToPersisted(rows[0]!) : undefined;
  }

  async registerTenant(tenantId: string, registeredBy: string): Promise<void> {
    // Under the tenant's own scope (row-level security, 0012) a tenant may register itself and nobody else;
    // idempotent, so genesis at every boot is one row.
    await scopedTo(this.client, tenantId).query(
      'INSERT INTO tenants (tenant_id, registered_by) VALUES ($1, $2) ON CONFLICT (tenant_id) DO NOTHING',
      [tenantId, registeredBy],
    );
  }

  async exportTenant(tenantId: string): Promise<readonly PersistedEvent[]> {
    // One tenant's whole ledger, in append order. `WHERE tenant_id = $1` is the isolation
    // boundary — a bug here leaks one retailer's data to another (§35), so the export never
    // widens beyond the single bound parameter.
    const rows = await scopedTo(this.client, tenantId).query(
      `SELECT ${COLUMNS} FROM event_ledger WHERE tenant_id = $1 ORDER BY seq ASC`,
      [tenantId],
    );
    return rows.map(rowToPersisted);
  }
}

/**
 * D-201: several streams' events, each exactly as `readStream` gives it — in one read where the store can (`readStreams`),
 * otherwise stream by stream. Every stream named is in the answer (empty when it holds nothing).
 */
export async function readEachStream(store: EventStore, tenantId: string, streams: readonly string[], opts?: ReadOptions): Promise<ReadonlyMap<string, readonly PersistedEvent[]>> {
  if (store.readStreams !== undefined) return store.readStreams(tenantId, streams, opts);
  const out = new Map<string, readonly PersistedEvent[]>();
  for (const stream of streams) if (!out.has(stream)) out.set(stream, await store.readStream(tenantId, stream, opts));
  return out;
}
