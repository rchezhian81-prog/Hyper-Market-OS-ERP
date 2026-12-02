// The socket between the till's screen and the till's disk — P-01, hard rule #1, ADR-0004.
//
// The POS is a web shell and a browser cannot call `fsync`. The disk belongs to the edge process,
// which is why `PosSession` takes the durable write as a port — and until this file, that port had
// nothing on the other side of it. The shell's default was a refusal, which was honest and meant a
// lane could not take money.
//
// ── Loopback first, then server-side authorization ──────────────────────────
//
// This binds to `127.0.0.1`. Not `0.0.0.0`, not the machine's LAN address: the lane's browser and
// the lane's edge are the same machine (ADR-0004), so nothing off that machine can reach the socket,
// and no device on the shop wifi — a customer's phone included — can post into the till's log.
//
// The bind is necessary but **not sufficient**, and an earlier version of this file wrongly treated
// it (with CORS response headers) as the whole control. A page open in the till's own browser is ON
// this machine: it can issue a cross-origin request to loopback, and a CORS *simple* request — one
// carrying `text/plain` — is delivered with no preflight. The server then wrote the record and only
// the missing CORS header stopped the attacker reading the reply, which is too late: the durable
// mutation already happened (review finding RR-F01). CORS is a control on reading a reply in a
// browser; it is not authorization to mutate.
//
// So authorization is now decided **server-side, before the body is read or anything is written**
// (`laneCallRefusal`): a foreign `Origin` is refused (403), and the content type must be
// `application/json` (415 otherwise) — the one type a cross-origin caller cannot send without a
// preflight this socket refuses for non-loopback origins. A request with no `Origin` (a same-origin
// call, or a non-browser client already on this machine) is allowed with the right content type: an
// attacker who can forge headers from a shell on the till is already inside the trust boundary the
// loopback bind draws, and a shared secret in the same browser would buy nothing against them.
//
// ── The screen and the socket are the same machine but not the same port ────
//
// The till's screen is served on one loopback port (the screens server) and this write socket is on
// another. A browser treats two ports as two ORIGINS, so the screen's `fetch` to this socket is a
// cross-origin request, and a cross-origin POST carrying JSON is one the browser refuses to send at
// all unless this socket answers the preflight `OPTIONS` first and names the caller's origin back.
// The first version answered neither — it hard-coded `access-control-allow-origin: null` and ignored
// `OPTIONS` — so a real browser till could never post a sale, only the in-process tests could. That
// is the same class of "every piece works apart, the join was never exercised in a browser" gap the
// sale-to-books seam was.
//
// So this permits a cross-origin call **from a loopback origin only** — `127.0.0.1`, `localhost` or
// `[::1]`, on any port. That is not a widening of the security control: the bind address already
// means nothing off this machine can reach the socket at all, and every loopback origin is by
// definition another page on this same till. A request from any other origin gets no allow header,
// so the browser blocks it — belt to the bind's braces.
//
// ── Why it is otherwise deliberately tiny ───────────────────────────────────
//
// Two write routes, one method. Everything this server can do is commit a sale — or a refund — that
// has already been priced and settled by the tested session model. It holds no pricing, no tender
// rules and no catalogue: adding any of them would put a second, untested copy of the shop's rules on
// the far side of a socket from the first. `/lane/returns` is the exact mirror of `/lane/sales`: the
// refund is durable on the disk before the lane calls it done, then queued for the cloud (M13-FR-01).

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { allowedHostNames, hostAllowed, NOT_THIS_COMPUTER, NOT_THIS_COMPUTER_CODE } from './host-allow-list';
import { readableAddress, UNREADABLE_ADDRESS } from './request-address';
import type { LaneSyncStatus } from './sync-status';
import { returnIdOf, toCloudReturn } from './cloud-return';
import { toCloudSale } from './cloud-sale';
import { isGiftCardSaleRecord } from '../../../packages/loyalty/src/till-vouchers';
import type { OperatorStamp, TillSealSubject } from '../../../packages/identity/src/till-seal';
import { concessionTagIdOf } from './cloud-concession-tag';
import type { EdgeNode } from './index';
import {
  DEVICE_OUTBOX_PATH, DEVICE_OUTBOX_STATUS_PATH, readRelayBatch, isHandheldSource,
  type BoxItemStatus, type RelayReply,
} from '../../../packages/sync/src/device-relay';
import { HANDHELD_AUTHORITY } from './handheld-sign-in';
import { OFFICE_SOURCE, officeDoorPerson, officeDoorRefusal, judgeOfficeItems, judgeOwnScreenItems, inSentOrder } from './office-door'; // OB-572 · OB-942
import type {
  CashMovementRequest, CashMovementOutcome, ShiftCloseRequest, ShiftCloseOutcome, TillCashStatus, CountedDenomination,
} from './till-cash';
import type { CashMovementKind } from '../../../packages/cash/src/cash';
import { OPERATOR_HEADER, type CheckOutcome, type SignInOutcome } from './till-operators';
import type { GrantOutcome, ReturnCheck } from './till-approvals';
import type { IssueOutcome, ReceiptNumberStatus, UseCheck } from './receipt-numbers';
import type { HoldOutcome, RecallOutcome, HeldSummary, AbandonOutcome } from './held-bills';
import type { PhoneBasketsPort } from './phone-baskets';
import { QUOTATION_NEEDS_HEAD_OFFICE, type QuotationsAtLanePort } from './quotations-at-lane'; // R7-C · OB-506
import type { QueueRecallAnswer } from './queue-baskets';
import type { AttemptAnswer, TenderCheck, Attempt } from './payment-attempts';
import type { ReportAnswer } from './peripheral-health';
import { refundRoomOutsidePoints } from '../../../packages/loyalty/src/wallet';
import { returnedValueAtOriginalPrices } from '../../../packages/returns/src/exchange';
import { withoutCardData, type TenderCardDataRemoval } from '../../../packages/tender/src/tender-card-data';
import { PAID_ON_OLD_ERP, PAID_ON_OLD_ERP_WORDS, saleTenderRefusal, refundTenderRefusal, paidOnOldErpRoom } from '../../../packages/tender/src/paid-on-old-erp';
import { oldErpBillRefusal, readOldErpBillNumber } from '../../../packages/tender/src/old-erp-bill-number';
import type { OldErpBills } from './old-erp-bills';
import { OFFICE_ACT_WORDS, OFFICE_LANE, OWN_SCREEN_WORK, officeTokenOf, type OfficeActRefusal, type OfficeCheck, type OfficePersonCheck } from './office-sign-in';
import { realTradingSaleRefusal, REAL_TRADING_AND_MIRROR_BOX_WORDS } from './real-trading';
import { holdRecalledReturnLines } from './return-recall';
import type { TaxInvoiceIdentity } from '../../../packages/receipt/src/tax-invoice';

/** The one address this may listen on. Named so the test can assert on it. */
export const LANE_HOST = '127.0.0.1';


/** The write routes this socket serves — a sale, and a refund. Both loopback-only, both POST. */
const LANE_ROUTES = ['/lane/sales', '/lane/returns', '/lane/concession-tags'] as const;

/** OB-252: the box's words when a customer or loyalty reaches a guest-only box. */
const GUEST_ONLY_SALE = 'Guest sales only on this till during the pilot: no customer mobile number and no loyalty points or store credit.';
const GUEST_ONLY_REFUND = 'Guest sales only on this till during the pilot: a refund cannot go to a customer\'s account as store credit, and no customer number is taken. Choose cash, card or UPI. Nothing was recorded.';

/**
 * The one READ route: look up a bill this lane rang, for the refund screen (M13-FR-01). A GET, so it
 * mutates nothing — the RR-F01 "a text/plain write slipped through" problem cannot arise, because
 * there is no write. It returns a customer's bill, so it is still restricted to a loopback origin
 * (another page on this same till): a foreign origin is refused outright rather than relying on the
 * browser to withhold the reply. Read-only and loopback-only.
 */
const LANE_LOOKUP_ROUTE = '/lane/lookup';

/**
 * The DAY-CLOSE write route: POST /lane/day-close (M14-FR-04). The manager's screen asks the box to
 * close and LOCK the trading day. The DECISION is the box's — `edge.closeDay` reads the live outbox
 * depths and the exception register; this socket only relays the request under the same loopback +
 * application/json authorization the sale and refund routes use (RR-F01). Distinct from those because
 * its body is `{ dayCloseId, closedBy }`, not a sale/refund record with an id of its own.
 */
const LANE_DAY_CLOSE_ROUTE = '/lane/day-close';

/**
 * The DAY-REOPEN write route: POST /lane/day-reopen (M14-FR-04 / §28). An accountant/owner's screen asks
 * the box to REOPEN a locked trading day. The DECISION is the box's — `edge.reopenDay` enforces §28 (the
 * approver must be a different person than the reopener) and appends a compensating reopen to the durable
 * day-close log. Its body is `{ dayCloseId, reopenedBy, reason, approvedBy }`.
 */
const LANE_DAY_REOPEN_ROUTE = '/lane/day-reopen';

/**
 * Fix batch 3 (D-008 · M25-FR-02): the CLOSING-CHECKLIST tick route, POST /lane/checklist-tick. The Checklists page asks
 * the box to record ONE store-rules closing-checklist item as done, by the person signed in to the office screens, for
 * the running trading day or the day waiting to be closed. Body `{ forDate, itemId }`; the box records it append-only.
 */
const LANE_CHECKLIST_TICK_ROUTE = '/lane/checklist-tick';
/**
 * The STATUS read route (Stage G slice 2 · design system §1 rule 4). The box's own account of its link to head
 * office — cloud reachability, everything still unsent across its queues, dead letters, when something last got
 * through — so the sync badge on the till and the manager screens shows a fact instead of a constant.
 * Not exported: the edge's public surface offers the lane nothing whose name suggests a network path (hard rule #1 —
 * tests/unit/store-edge.test.ts); the screens and the tests use the literal path.
 */
const LANE_SYNC_STATUS_ROUTE = '/lane/sync-status';

/**
 * The DEVICE OUTBOX write route: POST /lane/outbox (SP-2a · F11 · §31). A screen or handheld hands the box a
 * batch of work it did on its own device — an approval decided on the manager's screen first — and the box
 * answers PER ITEM: accepted (durable on the box's disk and queued for head office), duplicate (already held —
 * a retry after a lost reply lands here, one effect), refused (not a record this box relays; a person must
 * look), or not_saved (the box could not write it; the device keeps it). The same loopback + application/json
 * authorization as every other write, decided BEFORE the body is read (RR-F01). The DECISION of what to accept
 * is the box's (`relayDeviceEvents` — the allow-list, the dedupe set and the fsync'd log live there); this
 * socket carries the batch. Its companion GET /lane/outbox/status?keys= answers where accepted items have got
 * to (pending on the box · posted at head office · refused), so a screen can say so instead of guessing.
 */
const LANE_DEVICE_OUTBOX_ROUTE: string = DEVICE_OUTBOX_PATH;
const LANE_DEVICE_OUTBOX_STATUS_ROUTE: string = DEVICE_OUTBOX_STATUS_PATH;

/**
 * The till's CASH routes (SP-4c · F10 · M14-FR-01/02). `POST /lane/cash-movements` records a float, loan, pickup or safe
 * drop; `POST /lane/shift-close` closes the shift against the cashier's blind count; `GET /lane/till-cash` says whether a
 * float is out and who holds it. The DECISIONS are the box's (`recordCashMovement` / `closeShift` in main.ts: the chain,
 * the figures, the day, the durable write); this socket carries the requests under the same loopback + application/json
 * authorization as every other write (RR-F01). None of the three ever answers a balance or an expected figure — the
 * drawer is counted blind (M14-FR-02).
 */
const LANE_CASH_MOVEMENTS_ROUTE = '/lane/cash-movements';
const LANE_SHIFT_CLOSE_ROUTE = '/lane/shift-close';
const LANE_TILL_CASH_ROUTE = '/lane/till-cash';

/**
 * WHO IS AT THE TILL (ADR-0020 · Wave 2b · audit PF-02). `GET /lane/operator` says how this box signs a person in and
 * whether the session the till holds is live; `POST /lane/operator/sign-in` takes a staff ID and a till PIN (or, on the
 * hosted copy only, the verified sign-in the front passes on) and answers with a session; `POST /lane/operator/sign-out`
 * ends it. Every money write below then carries the session in `X-Sre-Operator`, and the box refuses it BEFORE the disk
 * unless the session is live and names the person the record names.
 */
const LANE_OPERATOR_ROUTE = '/lane/operator';
const LANE_OPERATOR_SIGN_IN_ROUTE = '/lane/operator/sign-in';
const LANE_OPERATOR_SIGN_OUT_ROUTE = '/lane/operator/sign-out';
/**
 * A MANAGER'S APPROVAL at this till (ADR-0021): `POST /lane/approvals` with the manager's staff ID and own till PIN and
 * what it is for. The box issues an approval bound to that refund — and spends it when the refund reaches the disk.
 */
const LANE_APPROVALS_ROUTE = '/lane/approvals';

/**
 * RECEIPT NUMBERS from this box (audit PF-04 · M01-FR-02): `POST /lane/receipt-numbers` with the till's request key gives
 * the next number for this lane, saved on this box's disk first; `GET /lane/receipt-numbers` is the lane's account —
 * issued, used, left, and every number issued that no bill used.
 */
const LANE_RECEIPT_NUMBERS_ROUTE = '/lane/receipt-numbers';

/**
 * HELD BASKETS on this box (audit PF-05 · M12-FR-02): `POST /lane/held-bills` parks the basket on the box's disk,
 * `GET /lane/held-bills` lists what this till may recall, `POST /lane/held-bills/recall` claims one (once), and
 * `POST /lane/held-bills/abandon` gives one up — kept, never deleted. Only the person signed in at this till.
 */
const LANE_HELD_BILLS_ROUTE = '/lane/held-bills';
const LANE_HELD_BILLS_RECALL_ROUTE = '/lane/held-bills/recall';
const LANE_HELD_BILLS_ABANDON_ROUTE = '/lane/held-bills/abandon';
/**
 * SCAN-AND-GO (OB-350): `POST /lane/phone-baskets/recall` brings a customer's phone basket up from head office for the
 * cashier signed in at this till — once. No price comes back; the till rings each line through its own pack.
 */
const LANE_PHONE_BASKETS_RECALL_ROUTE = '/lane/phone-baskets/recall';
/**
 * QUEUE-BUSTING (D04-FR-05 · OB-288 Pkg 6b): `POST /lane/queue-baskets/recall` brings up a basket a staff handheld scanned in
 * the queue and handed to THIS store computer, by its four-digit code — once, offline (the box's own disk). No price comes
 * back; the till rings each line through its own pack, exactly as a phone basket.
 */
const LANE_QUEUE_BASKETS_RECALL_ROUTE = '/lane/queue-baskets/recall';
/**
 * R7-C · OB-506 (M12-FR-02): `POST /lane/quotations/convert` rings a retail quotation up at this till by its number — the box
 * asks head office to convert it for the bill the signed-in cashier is ringing (once). Head office holds the promise, so with
 * no head office the box says so and nothing is rung (`quotations-at-lane.ts`).
 */
const LANE_QUOTATIONS_CONVERT_ROUTE = '/lane/quotations/convert';

/**
 * CARD AND UPI ATTEMPTS on this box (audit PF-06 · M12-FR-03): `POST /lane/payment-attempts` records the attempt BEFORE
 * the machine is asked; `/answer` records what the machine said; `/recover` settles a no-answer against the provider's
 * record; `GET` is the till's account (unresolved, paid without a sale, owed back). Only the person signed in here.
 */
const LANE_PAYMENTS_ROUTE = '/lane/payment-attempts';
const LANE_PAYMENTS_ANSWER_ROUTE = '/lane/payment-attempts/answer';
const LANE_PAYMENTS_RECOVER_ROUTE = '/lane/payment-attempts/recover';

/**
 * A TILL ACTION kept as loss-prevention evidence (audit PF-07 · M15-FR-01): `POST /lane/till-activity` — a void, with the
 * line, its value and the reason — durable on this box (stamped with the cashier it verified) BEFORE the till acts on it,
 * then queued for head office, where the store's rules run on it.
 */
const LANE_TILL_ACTIVITY_ROUTE = '/lane/till-activity';
/**
 * A COPY OF A BILL BY ITS NUMBER (OB-373 · M12-FR-02): `POST /lane/bill-copies` with `{ copyId, billNumber, reason }` — any
 * bill this store computer holds on its disk (this till's, or one a handheld queue till took, lane `device:<id>`), for the
 * person signed in at this till. The box keeps the copy's record (who, which bill, which copy, why) on its disk BEFORE it
 * answers, queues it for head office, and answers the bill's own record for the till to print, marked as a duplicate.
 * Offline: nothing here asks head office.
 */
const LANE_BILL_COPIES_ROUTE = '/lane/bill-copies';

/**
 * TILL DEVICE HEALTH (D04-FR-05 · M12-FR-04): `POST /lane/peripherals` — what the till's scanner, printer, scale, drawer and
 * card machine last said (ok / not working properly / failed), reported through the signed-in session, kept on this box's
 * disk for the manager's Today screen. Information for a person; never a gate on a sale.
 */
const LANE_PERIPHERALS_ROUTE = '/lane/peripherals';

/**
 * A LOYALTY MEMBER'S BALANCE on this box (PF-09 step 3): `POST /lane/loyalty/wallet` with `{ mobile, tradingDay }` — what
 * the member may spend here now (points at the owner's value, store credit, what today's till limit still allows) and how
 * old the box's copy is. The number travels in the body, never the URL, and is never written (P-04).
 */
const LANE_LOYALTY_WALLET_ROUTE = '/lane/loyalty/wallet';
/** W3 · D06-FR-03 · OB-673: a coupon as this box's copy says, for the till to judge on this bill (no network). */
const LANE_COUPON_ROUTE = '/lane/coupons/check';
/** W3 · D07-FR-04 · OB-677: what this till may take from a gift card now (the offline limit while head office is unreachable). */
const LANE_GIFT_CARD_ROUTE = '/lane/gift-cards/balance';

/** The box's coupons and gift cards for its tills (`TillVouchers`, edge/store-edge/src/till-vouchers.ts). */
export interface LaneVouchersPort {
  coupon(code: string, memberRef?: string, isMember?: boolean): import('../../../packages/loyalty/src/till-vouchers').CouponForTill;
  giftCard(code: string, laneId: string): import('../../../packages/loyalty/src/till-vouchers').GiftCardAvailability;
  checkTenders(record: Record<string, unknown>, laneId: string): import('../../../packages/loyalty/src/till-vouchers').VoucherCheck;
  checkSale(record: Record<string, unknown>): import('../../../packages/loyalty/src/till-vouchers').VoucherCheck;
  note(record: unknown): void;
  serialise<T>(fn: () => Promise<T>): Promise<T>;
}

/** The box's copy of the members' balances and its record of till spends (`LoyaltyWallets`). */
export interface LaneLoyaltyPort {
  check(record: Record<string, unknown>): import('./loyalty-wallets').SpendCheck;
  note(spends: readonly import('../../../packages/loyalty/src/wallet').LocalSpend[]): void;
  serialise<T>(fn: () => Promise<T>): Promise<T>;
  availability(memberRef: string, tradingDay: string): import('../../../packages/loyalty/src/wallet').WalletAvailability;
}
export type LaneTillActivityHandler = (input: {
  readonly laneId: string; readonly cashierId: string; readonly via: string; readonly body: Record<string, unknown>;
}) => Promise<{ readonly recorded: boolean; readonly refusedBecause?: string; readonly laneMessage: string; readonly approvedBy?: string }>;

/** The payment-attempt register this socket asks (`PaymentAttempts`). */
export interface LanePaymentAttemptsPort {
  ask(input: { readonly laneId: string; readonly by: string; readonly attemptId: unknown; readonly billRef: unknown; readonly kind: unknown; readonly amountMinor: unknown }): Promise<AttemptAnswer>;
  answer(input: { readonly laneId: string; readonly by: string; readonly attemptId: unknown; readonly outcome: unknown; readonly approvalId?: string; readonly machineRef?: unknown }): Promise<AttemptAnswer>;
  recover(input: { readonly laneId: string; readonly attemptId: unknown }): Promise<AttemptAnswer>;
  checkTenders(input: { readonly laneId: string; readonly saleId: string; readonly tenders: unknown }): TenderCheck;
  /** OB-271: also today's paid payments with the machine's numbers, and the card refunds done on the machine (the till's list). */
  status(laneId: string): { readonly unresolved: readonly Attempt[]; readonly paidWithoutSale: readonly Attempt[]; readonly owedToCustomers: readonly Attempt[]; readonly paid?: readonly Attempt[]; readonly refundsOnMachine?: readonly unknown[]; readonly tradingDay?: string };
}

/** The held-basket register this socket asks (`HeldBills`). */
export interface LaneHeldBillsPort {
  hold(input: { readonly laneId: string; readonly cashierId: string; readonly billId: unknown; readonly lines: unknown; readonly ageAnswers?: unknown; readonly tradingDay?: unknown; readonly reason?: unknown; readonly quotations?: unknown }): Promise<HoldOutcome>;
  list(laneId: string): readonly HeldSummary[];
  recall(input: { readonly laneId: string; readonly byUserId: string; readonly billId: unknown }): Promise<RecallOutcome>;
  /** R9-A · OB-533: a given-up basket's quotations are freed again (`quotationsFreed`), said in English and Tamil. */
  abandon(input: { readonly laneId: string; readonly byUserId: string; readonly billId: unknown; readonly reason: unknown }): Promise<AbandonOutcome>;
}

/** The receipt-number register this socket asks (`ReceiptNumbers`). */
export interface LaneReceiptNumberPort {
  /** OB-846 A: `kind` names the range — a sale bill (default) or a return at the till. */
  issue(input: { readonly laneId: string; readonly requestKey: unknown; readonly issuedTo: string; readonly kind?: 'sale' | 'return' }): Promise<IssueOutcome>;
  checkUse(input: { readonly laneId: string; readonly receiptNumber: unknown; readonly recordId: string; readonly kind?: 'sale' | 'return' }): UseCheck;
  status(laneId: string, kind?: 'sale' | 'return'): ReceiptNumberStatus;
}

/** The approval register this socket asks (`TillApprovals`). */
export interface LaneApprovalPort {
  grant(input: {
    readonly token: string | undefined; readonly laneId: string; readonly managerId: string; readonly pin: string;
    readonly kind: unknown; readonly billRef: unknown; readonly valueMinor: unknown; readonly reason: unknown;
    /** OB-500: for a price cut, the product and the new unit price. */
    readonly productId?: unknown; readonly toUnitMinor?: unknown;
    /** OB-500: and the line, its first price, its quantity and unit — the box works out the cut itself. */
    readonly lineId?: unknown; readonly fromUnitMinor?: unknown; readonly quantityMinor?: unknown; readonly uom?: unknown;
  }): Promise<GrantOutcome>;
  checkReturn(input: { readonly record: unknown; readonly requestedBy: string; readonly laneId: string; readonly returnId: string }): Promise<ReturnCheck>;
}

/** The till-operator register this socket asks (`TillOperators`), with the lane this box IS and how it signs people in. */
export interface LaneOperatorPort {
  readonly laneId: string;
  /** True only on the hosted copy, behind its own sign-in (`EDGE_LANE_TRUST_FORWARDED_USER=1`, ADR-0020 §6). */
  readonly trustForwardedUser: boolean;
  signIn(input: { readonly staffId: string; readonly pin: string; readonly laneId: string }): Promise<SignInOutcome>;
  signInVerified(input: { readonly userId: string; readonly laneId: string }): Promise<SignInOutcome>;
  check(token: string | undefined, laneId: string): CheckOutcome;
  signOut(token: string | undefined): Promise<boolean>;
  /**
   * Seal what this box verified (ADR-0023): the fact, the record, the till, the person, how, and how much — under the
   * seal key and this box's tenant, so head office can tell a record that passed through this till from one that did not.
   * Every store box wires it (`main.ts`); absent only where a test drives this socket alone, and then the stamp travels
   * unsealed and head office flags it.
   */
  seal?(subject: Omit<TillSealSubject, 'tenantId'>): string;
}

/** What the box does when a person ticks a store-rules closing-checklist item (fix batch 3 · D-008). */
export type LaneChecklistTickHandler = (
  req: {
    readonly forDate: string;
    readonly itemId: string;
    /** The person this box verified for the request (the office sign-in, or the hosted sign-in). Absent: nobody — refused. */
    readonly verifiedPerson?: { readonly userId: string; readonly via: string; readonly laneId: string };
  },
) => Promise<
  | { readonly ticked: true; readonly forDate: string; readonly itemId: string; readonly doneBy: string; readonly doneAt: string }
  | { readonly ticked: false; readonly refusedBecause: string; readonly reason: string; readonly reasonTa?: string }
>;

/** What the box does when the manager asks to close the day — the authoritative `EdgeProcess.closeDay`. */
export type LaneDayCloseHandler = (
  req: {
    readonly dayCloseId: string;
    /** Who says they are closing — only ever checked against the person the box verifies (their PIN or their signed-in session). */
    readonly closedBy?: string;
    /** The closer's own till PIN, keyed by them on the manager screen; goes to the PIN register only, never written. */
    readonly closerPin?: string;
    /** The person this box already verified for the request (their till session or the hosted sign-in). */
    readonly verifiedPerson?: { readonly userId: string; readonly via: string; readonly laneId: string };
    /** OB-55: close with the named pending card/UPI payments carried forward — a second person's staff ID and own till PIN. */
    readonly carryForward?: { readonly attemptIds: readonly string[]; readonly approvedBy: string; readonly approverPin: string; readonly reason: string };
  },
) => Promise<
  | { readonly closed: true; readonly tradingDay: string; readonly locked: true; readonly carriedForward?: readonly string[]; readonly unresolvedMinor?: { readonly card: number; readonly upi: number } }
  | { readonly closed: false; readonly reason: string }
>;

/**
 * What the box does with a batch of device work (SP-2a): validate each item against the allow-list, dedupe by
 * key, write it durably, queue it for head office, and answer per item. The items arrive unread — the box reads
 * each strictly itself, so the socket never decides what a valid record is.
 */
export type LaneDeviceRelayHandler = (
  /** `deviceId` is present when the batch came over the authenticated device socket (SP-3a), naming the handheld. */
  batch: {
    readonly source: string; readonly items: readonly unknown[]; readonly deviceId?: string;
    /**
     * The person this box verified for the request (2b-vi-c-3): the till session sent with it, or on the hosted copy the
     * person the front's sign-in named. Absent when nobody was verified — the decisions then travel unstamped.
     */
    readonly verifiedPerson?: { readonly userId: string; readonly via: string; readonly laneId: string };
    /**
     * Verifier r2final NEW-4 (OB-172): on the device socket, the person signed in on that phone NOW. The box seals a
     * handheld's record only for this person; a record naming anybody else travels unsealed.
     */
    readonly phoneHolder?: string;
    /**
     * OB-180: per item key, the person whose sign-in stamp the device socket verified on it — made on THIS phone, over this
     * record, while that person's sign-in was valid. The box seals such a record for that person, whoever holds the phone now.
     */
    readonly stampedBy?: Readonly<Record<string, string>>;
  },
) => Promise<RelayReply>;

/** Where the items a device handed over have got to, by key — from the box's own pipeline (SP-2a). */
export type LaneDeviceStatusHandler = (keys: readonly string[]) => readonly BoxItemStatus[];

/** What the box does when an authority asks to reopen a locked day — the authoritative `EdgeProcess.reopenDay`. */
export type LaneDayReopenHandler = (
  req: {
    readonly dayCloseId: string; readonly reopenedBy: string; readonly reason: string; readonly approvedBy: string;
    /** The person this box verified for the request (2b-vi-c-3) — the box seals the reopen when it is the reopener. */
    readonly verifiedPerson?: { readonly userId: string; readonly via: string; readonly laneId: string };
    /** The reopener's and the approver's own till PINs (2b-vi-c-4), checked by the box and never written anywhere. */
    readonly reopenerPin?: string;
    readonly approverPin?: string;
  },
) => Promise<
  | { readonly reopened: true; readonly tradingDay: string }
  | { readonly reopened: false; readonly reason: string }
>;

/** What the box does when the till records cash (SP-4c) — the authoritative `EdgeProcess.recordCashMovement`. */
export type LaneCashMovementHandler = (req: CashMovementRequest) => Promise<CashMovementOutcome>;
/** What the box does when the till closes the shift (SP-4c) — the authoritative `EdgeProcess.closeShift`. */
export type LaneShiftCloseHandler = (req: ShiftCloseRequest) => Promise<ShiftCloseOutcome>;
/** Where the till's cash stands on the box — custody, never a figure (SP-4c). */
export type LaneTillCashHandler = () => Promise<TillCashStatus>;

/**
 * Is this `Origin` header another page on this same machine? `127.0.0.1`, `localhost` and IPv6
 * `[::1]` on any port; nothing else. Undefined (a same-origin or non-browser call that sends no
 * Origin) is not cross-origin, so it needs no allowance and is not one of these.
 *
 * Pure and exported so the decision is unit-tested directly rather than only through a socket.
 */
export function isLoopbackOrigin(origin: string | undefined): boolean {
  if (typeof origin !== 'string' || origin === '') return false;
  let host: string;
  try {
    host = new URL(origin).hostname;
  } catch {
    return false;
  }
  // A URL parses `[::1]` back to `::1`; accept both the bracketed and bare forms.
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
}

/**
 * Is this the lane protocol's content type? `application/json` only (a charset parameter is fine).
 *
 * This is a **server-side authorization control, not tidiness** (RR-F01). A cross-origin `fetch`
 * carrying `application/json` is never a CORS "simple request", so the browser must ask this socket's
 * permission with a preflight `OPTIONS` first — which is refused for any non-loopback origin. The
 * bypass the review found used `text/plain`, which *is* a simple request and is sent with no
 * preflight at all: the browser delivers it, the server writes the record, and only then does the
 * missing CORS header stop the attacker reading the reply — too late, the durable mutation happened.
 * Requiring `application/json` closes that door: the only content type the real till ever sends, and
 * the one that cannot cross an origin without this socket's say-so.
 */
export function isJsonContentType(contentType: string | undefined): boolean {
  if (typeof contentType !== 'string') return false;
  const base = contentType.split(';', 1)[0]!.trim().toLowerCase();
  return base === 'application/json';
}

/**
 * May this request mutate the lane's log at all? Decided BEFORE the body is read or anything is
 * written (RR-F01). Loopback binding and CORS response headers do not establish caller
 * authorization — a request that carries a foreign `Origin`, or a content type the lane protocol
 * does not speak, is refused here rather than parsed and committed. A request with no `Origin` (a
 * same-origin call, or a non-browser client already on this machine, which the loopback bind treats
 * as in the trust boundary — see the note at the top) is allowed if its content type is right.
 */
export function laneCallRefusal(
  origin: string | undefined,
  contentType: string | undefined,
): { readonly status: number; readonly reason: string } | undefined {
  if (typeof origin === 'string' && origin !== '' && !isLoopbackOrigin(origin)) {
    return { status: 403, reason: 'this request did not come from this till and was refused before anything was written' };
  }
  if (!isJsonContentType(contentType)) {
    return { status: 415, reason: 'the lane accepts application/json only; this request was refused before anything was written' };
  }
  return undefined;
}

/**
 * OB-259 completeness (owner, 20 Oct 2026, "Ask PIN for office screens"; round 4): the lane-socket doors an OFFICE screen
 * uses — never the till. The manager's day close (`/lane/day-close`), the reopen screen (`/lane/day-reopen`) and the office
 * screens' decisions handed to the box (`/lane/outbox`). On a store PC whose office screens ask for the PIN
 * (`EDGE_OFFICE_SIGN_IN=pin`), each of these needs the office sign-in itself — the person's own staff ID and PIN, typed on
 * the office sign-in page, live, for a person who still holds an office role here — and, where named, that person's own
 * permission in the store setup (the same authority the box's own close and reopen check: `till.dayclose.read`). The
 * browser's office cookie carries it (HttpOnly, SameSite=Strict, loopback only); the screens send it with
 * `credentials: 'include'`. No sign-in: 401. A till's own sign-in (a cashier at the till), a role that is not an office
 * role, or a permission the person does not hold: 403. Every refusal is kept on the office log as who, which door and why.
 *
 * The till's own doors (a sale, a refund, cash, its sign-in, its approvals, …) are NOT on this list and are untouched —
 * the till never needs an office sign-in to take money (hard rule #1).
 */
export const OFFICE_LANE_ROUTES: Readonly<Record<string, string | null>> = Object.freeze({
  '/lane/day-close': 'till.dayclose.read',
  '/lane/day-reopen': 'till.dayclose.read',
  // Fix batch 3 (D-008): ticking the closing checklist needs the right that signs a checklist (M25-FR-02).
  [LANE_CHECKLIST_TICK_ROUTE]: 'workforce.roster.manage',
  [DEVICE_OUTBOX_PATH]: null,
});
const isOfficeLaneRoute = (pathname: string): boolean => Object.prototype.hasOwnProperty.call(OFFICE_LANE_ROUTES, pathname);

/**
 * Round 3 (screen gap audit, 31 Oct 2026 · SEC-1's rule · P-04): the hosted copy's HANDHELD door. Behind the hosted front the
 * handheld screens hand their work to `/lane/outbox` through their own door (`/store-handheld`), which the front marks
 * `X-Sre-Door: handheld` and on which it names the person signed in (`X-Sre-User`) — no longer through the till's door, which
 * only a person who may SELL passes. On that door the box takes handheld work only, and holds the person to THAT job's own
 * permission — the right the phone sign-in asks for (`HANDHELD_AUTHORITY`: warehouse, picker, driver) — from THIS box's role
 * register, exactly as SEC-1 holds a screen to its own permission (screen-server.ts). Nobody named → refused outright (401);
 * anything else → 403. The till's door is unchanged; a store box never trusts either header.
 */
export const HANDHELD_DOOR = 'handheld';

/** The office sign-in this socket asks for its office doors (`OfficeSessions`, the very gate the screens ask). */
export interface LaneOfficePort {
  check(token: string | undefined): Promise<OfficeCheck>;
  /**
   * OB-942: the sign-in and what it opens. Asked ONLY at the office screens' hand-over (`/lane/outbox`), so a cashier's
   * own-PIN sign-in can hand over the Help page's "I have read this" for themselves; every other office door asks `check`.
   */
  checkPerson?(token: string | undefined): Promise<OfficePersonCheck>;
  /** The person's permissions in the CURRENT store setup, or null when the box holds no role register. */
  permissionsOf(userId: string): readonly string[] | null;
  /** Keep a refused office job on the office log (who, which door, why). */
  noteRefusedAct?(input: { readonly route: string; readonly userId: string | null; readonly reason: OfficeActRefusal }): Promise<void>;
}

/** The CORS headers to answer a loopback caller with — or nothing at all for any other origin. */
function corsHeadersFor(origin: string | undefined, withCredentials = false): Record<string, string> {
  if (!isLoopbackOrigin(origin)) return {};
  return {
    'access-control-allow-origin': origin!,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': `content-type, idempotency-key, ${OPERATOR_HEADER}`,
    'access-control-max-age': '600',
    // OB-259: an office door — the office screen sends its sign-in cookie (loopback origins only, as every allowance here).
    ...(withCredentials ? { 'access-control-allow-credentials': 'true' } : {}),
    // The allowed origin depends on the request, so caches must key on it.
    vary: 'Origin',
  };
}

export interface LaneServer {
  readonly port: number;
  stop(): Promise<void>;
}

const send = (res: ServerResponse, status: number, body: unknown, cors: Record<string, string> = {}): void => {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': String(Buffer.byteLength(text)),
    // Present only for a loopback caller (another page on this same till); absent for any other
    // origin, so the browser blocks it. See the note at the top of this file.
    ...cors,
  });
  res.end(text);
};

export function startLaneServer(input: {
  readonly node: EdgeNode;
  readonly port: number;
  /** Largest sale payload accepted. A body cap is a denial-of-service control, not tidiness. */
  readonly maxBytes?: number;
  /**
   * Close and lock the trading day (M14-FR-04). Absent on a box that does not close the day (e.g. a
   * standalone lane), in which case POST /lane/day-close answers 404. The manager's screen posts
   * `{ dayCloseId, closedBy }`; the box makes the authoritative decision.
   */
  readonly closeDay?: LaneDayCloseHandler;
  /**
   * Turn the mobile number a cashier keyed for a loyalty member into the member code (PF-09 step 2 · OB-28 "1" · P-04),
   * or undefined when it is not a mobile number. The number itself is NEVER written: the box swaps it for the code
   * before the sale reaches the disk. Absent → this box does no loyalty, and a keyed number is dropped (said).
   */
  readonly memberCode?: (mobile: string) => string | undefined;
  /**
   * Reopen a locked trading day (M14-FR-04 / §28). Absent on a box that does not reopen days, in which
   * case POST /lane/day-reopen answers 404. The accountant/owner's screen posts
   * `{ dayCloseId, reopenedBy, reason, approvedBy }`; the box makes the authoritative decision.
   */
  readonly reopenDay?: LaneDayReopenHandler;
  /**
   * Fix batch 3 (D-008): record one store-rules closing-checklist item as done. Absent on a box that keeps no closing
   * checklist, in which case POST /lane/checklist-tick answers 404.
   */
  readonly tickChecklist?: LaneChecklistTickHandler;
  /**
   * The box's sync status for the screens' badges (GET /lane/sync-status). Absent on a lane that does not report
   * one, in which case the route answers 404 and the screen says it could not ask.
   */
  readonly syncStatus?: () => LaneSyncStatus;
  /**
   * Take a batch of work a screen or handheld did on its own device (SP-2a): POST /lane/outbox. Absent on a
   * box that relays no device work, in which case the route answers 404 and the device keeps everything.
   */
  readonly relayDeviceEvents?: LaneDeviceRelayHandler;
  /** Where device items the box took have got to: GET /lane/outbox/status?keys=k1,k2. Absent → 404. */
  readonly deviceEventStatus?: LaneDeviceStatusHandler;
  /**
   * The till's cash on the box (SP-4c · F10): record a movement, close the shift, say where the cash stands. Absent on a
   * box that keeps no till cash (e.g. a back-office box with no lane), in which case the three routes answer 404 and the
   * till says it is not connected to its store computer.
   */
  readonly recordCashMovement?: LaneCashMovementHandler;
  readonly closeShift?: LaneShiftCloseHandler;
  readonly tillCash?: LaneTillCashHandler;
  /**
   * The till-operator register (ADR-0020). Present on every store box (`main.ts` always wires it): the sign-in routes
   * answer, and a sale, a refund, a cash movement and a till close are refused before the disk unless they carry a live
   * session for the person they name. Absent only where a test drives this socket alone.
   */
  readonly operators?: LaneOperatorPort;
  /**
   * The manager-approval register (ADR-0021). Wired beside `operators` on every store box: the approval route answers,
   * and a refund is refused before the disk unless it needs no approval or carries one this box issued for it.
   */
  readonly approvals?: LaneApprovalPort;
  /**
   * The receipt-number register (audit PF-04). Wired beside `operators` on every store box: the till's numbers come from
   * here, and a sale or refund is refused before the disk unless its number is one this box issued to this lane and no
   * other record used.
   */
  readonly receiptNumbers?: LaneReceiptNumberPort;
  /** The held-basket register (audit PF-05). Wired beside `operators` on every store box. */
  readonly heldBills?: LaneHeldBillsPort;
  /** OB-350: head office's scan-and-go baskets, asked under this box's credential. Absent (no cloud) → said, never guessed. */
  readonly phoneBaskets?: PhoneBasketsPort;
  /** R7-C · OB-506: head office's retail quotations, converted under this box's credential. Absent (no cloud) → said, never guessed. */
  readonly quotations?: QuotationsAtLanePort;
  /** D04-FR-05: the queue baskets handheld staff handed to this box (`queue-baskets.ts`), behind its rollout switch. Absent → said. */
  readonly queueBaskets?: { recall(input: { readonly code: unknown; readonly laneId: string; readonly cashierId: string }): Promise<QueueRecallAnswer> };
  /** The card/UPI attempt register (audit PF-06). Wired beside `operators` on every store box. */
  readonly payments?: LanePaymentAttemptsPort;
  /** Till actions kept as evidence (audit PF-07) — the box's `recordTillActivity`. */
  readonly recordTillActivity?: LaneTillActivityHandler;
  /** OB-373: a copy of a bill by its number — the box's `billCopies` (edge/store-edge/src/bill-copies.ts). */
  readonly billCopies?: (input: { readonly laneId: string; readonly cashierId: string; readonly via: string; readonly body: Record<string, unknown> }) => Promise<Readonly<Record<string, unknown>>>;
  /** D04-FR-05: the till's device reports (`PeripheralReports.report`). Wired beside `operators` on every store box. */
  readonly peripherals?: { report(input: { readonly laneId: string; readonly by: string; readonly body: unknown }): Promise<ReportAnswer> };
  /**
   * The members' balances and the till's spends (PF-09 step 3). Wired beside `memberCode` on every store box. Absent → a
   * sale paying with points or store credit is refused before the disk: nothing here could check it.
   */
  readonly loyalty?: LaneLoyaltyPort;
  /**
   * W3 · D06-FR-03 · OB-673 · D07-FR-04 · OB-677: the shop's coupons and gift cards as this box's signed store pack carries
   * them, with what this box's tills did since. A sale paying with a gift card, or selling one, is decided here before the
   * disk — one at a time. Absent → no gift card is taken or sold here, and the till cannot check a coupon.
   */
  readonly vouchers?: LaneVouchersPort;
  /** Whether a member code is one head office's members list holds (a member-only coupon's question). */
  readonly isMember?: (memberRef: string) => boolean;
  /**
   * The partner counters' trading decisions (PF-13): a NEW concession sale line for a counter whose agreement does not
   * allow trading today is refused before the disk. Absent → no decision here (the line is kept; head office flags it).
   */
  readonly concessionTrading?: { check(record: Record<string, unknown>): import('./concession-trading').CounterCheck };
  /**
   * The till's legal gates, again, before the disk (roadmap v2.1 B6 · B14 · B19): a sale with a banned single-use plastic,
   * a thin or free carry bag, a below-pack tobacco quantity or a weight from a scale whose stamp lapsed is refused here in
   * the cashier's words, from this box's own catalogue and scales (`lane-scales.ts`). No override. Absent → not judged here.
   */
  readonly tillRules?: { check(record: Record<string, unknown>): import('./lane-scales').TillRulesAnswer };
  /**
   * OB-301 (M15-FR-03): a staff member's own shopping, judged before the disk from the store pack's staff-purchase policy
   * (`staff-purchase-gate.ts`): never rung by themselves, only at the service desk, never above the owner's discount cap —
   * each "not set" until the owner sets it. `laneId` is THIS box's lane, never the one the record claims. Absent → not
   * judged here (head office's exception list still shows it).
   */
  readonly staffPurchases?: { check(record: Record<string, unknown>, laneId: string): import('./staff-purchase-gate').StaffPurchaseAnswer };
  /**
   * OB-252 (owner, 20 Oct 2026, "Guest sales only"): read live — the store pack's `policies.guestSalesOnly` or this box's
   * own `EDGE_GUEST_SALES_ONLY=1`. While true, this box keeps no customer on a sale or a refund: a keyed number is dropped
   * before the disk and the answer says so (`loyalty: 'guest_sales_only'`); points, store credit and a store-credit refund
   * are refused before the disk in words; the balance route refuses. The till's own rule, again, at the box.
   */
  readonly guestSalesOnly?: () => boolean;
  /**
   * OB-256 · OB-258 (owner, 20 Oct 2026): read live — the store pack's `policies.mirrorPilot` or this box's own
   * `EDGE_MIRROR_PILOT=1`. While true, a sale is paid by "Paid on old system" alone, for the whole bill (no change, no
   * card/UPI attempt); a refund goes back to it, and on a receipted bill never more than the bill was paid that way less
   * what already came back; an exchange is not keyed as one. While false, that tender is refused. All before the disk, in
   * the cashier's words. With it on and guest sales only off, every sale and refund is refused (the box also refuses to
   * start like that) — the mirror pilot needs both.
   */
  readonly mirrorPilot?: () => boolean;
  /**
   * OB-264: the old ERP's bill numbers keyed on this box's mirror sales (`old-erp-bills.ts`). While the mirror pilot is on,
   * every sale carries one (Rule 46(b) shape, no personal data) and a number another live sale this financial year holds
   * is refused before the disk; a mirror refund looks its sale up by it (`GET /lane/lookup?oldBill=…`). Absent on a box
   * that keeps none: a mirror sale is then refused (nothing could check it), and a lookup by old bill finds nothing.
   */
  readonly oldErpBills?: OldErpBills;
  /**
   * OB-259 completeness: the office sign-in (`EDGE_OFFICE_SIGN_IN=pin`). Present → the office doors (`OFFICE_LANE_ROUTES`)
   * need it, and the job is done AS that person. Absent → those doors behave as before (a test box, the hosted copy).
   */
  readonly officeScreens?: LaneOfficePort;
  /**
   * Round 3: a person's permissions in THIS box's current role register (the store pack), for the hosted copy's handheld door
   * (`HANDHELD_DOOR`). Absent → work on that door is refused (fails closed).
   */
  readonly forwardedPermissionsOf?: (userId: string) => readonly string[] | null;
  /**
   * OB-271 (owner, 21 Oct 2026): read live — this box's own `EDGE_REAL_TRADING=1` or the store pack's `policies.realTrading`.
   * While true, a sale is kept only when its bill is a complete Rule 46 tax invoice (`real-trading.ts`, the till's own check
   * again, from `taxInvoice`), and never while the mirror pilot is on too. Absent or false: nothing here changes.
   */
  readonly realTrading?: () => boolean;
  /** OB-271: the shop's legal identity for the tax invoice, from the store pack — `null` when it carries none. */
  readonly taxInvoice?: () => TaxInvoiceIdentity | null;
}): Promise<LaneServer> {
  const maxBytes = input.maxBytes ?? 256 * 1024;

  /** The session the till sent with this request, if any (never logged, never echoed). */
  const operatorTokenOf = (req: IncomingMessage): string | undefined => {
    const v = req.headers[OPERATOR_HEADER];
    const token = Array.isArray(v) ? v[0] : v;
    return typeof token === 'string' && token !== '' ? token : undefined;
  };

  /**
   * Who this box verified for this request, if anybody (2b-vi-c-3): the till session it carries, or — on the hosted copy
   * only — the person the front's sign-in named in `X-Sre-User`. Never a body value.
   */
  const verifiedPersonOf = (req: IncomingMessage): { readonly userId: string; readonly via: string; readonly laneId: string } | undefined => {
    const ops = input.operators;
    if (ops === undefined || ops.laneId.trim() === '') return undefined;
    const check = ops.check(operatorTokenOf(req), ops.laneId);
    if (check.ok) return { userId: check.userId, via: check.via, laneId: ops.laneId };
    const forwarded = req.headers['x-sre-user'];
    const user = ops.trustForwardedUser && typeof forwarded === 'string' ? forwarded.trim() : '';
    return user === '' ? undefined : { userId: user, via: 'verified_sign_in', laneId: ops.laneId };
  };

  /**
   * Round 3 (SEC-1's rule): on the hosted copy's handheld door only, may the person the front named hand THIS work to the
   * box? `undefined` = not that door (a store box, or the till's door), or the person holds the job's own permission.
   */
  const handheldDoorRefusal = (req: IncomingMessage, source: string): { readonly status: 401 | 403; readonly refusedBecause: string; readonly reason: string } | undefined => {
    if (input.operators?.trustForwardedUser !== true || req.headers['x-sre-door'] !== HANDHELD_DOOR) return undefined;
    if (!isHandheldSource(source)) {
      return { status: 403, refusedBecause: 'not_handheld_work', reason: `The handheld door takes a handheld's work only, not ${source} work. Nothing was taken.` };
    }
    const forwarded = req.headers['x-sre-user'];
    const user = typeof forwarded === 'string' ? forwarded.trim() : '';
    if (user === '') return { status: 401, refusedBecause: 'nobody_signed_in', reason: 'Nobody is signed in, so this work was not taken. Sign in and it is sent again.' };
    const needs = HANDHELD_AUTHORITY[source];
    if (!(input.forwardedPermissionsOf?.(user) ?? []).includes(needs)) {
      return { status: 403, refusedBecause: 'lacks_permission', reason: `${user} may not hand over ${source} work (it needs ${needs}). Nothing was taken.` };
    }
    return undefined;
  };

  /**
   * Is the person this money write NAMES the person signed in at this till? (ADR-0020 §5.) `undefined` = go on (and the
   * verified person, to stamp); otherwise the refusal in the cashier's words. With no register wired (a test of this
   * socket alone) there is nothing to check against and the write goes on unstamped.
   */
  const operatorRefusal = (req: IncomingMessage, named: unknown): { readonly refusedBecause: string; readonly laneMessage: string } | { readonly verified: { readonly userId: string; readonly via: string; readonly laneId: string } } | undefined => {
    const ops = input.operators;
    if (ops === undefined) return undefined;
    // A box that was never told which till it is takes no money at all — the same refusal its cash routes give.
    if (ops.laneId.trim() === '') return { refusedBecause: 'no_lane', laneMessage: 'This store computer has not been told which till it is. Nothing was saved — tell the manager.' };
    const check = ops.check(operatorTokenOf(req), ops.laneId);
    if (!check.ok) return { refusedBecause: check.refusedBecause, laneMessage: check.laneMessage };
    if (typeof named !== 'string' || named.trim() !== check.userId) {
      return {
        refusedBecause: 'operator_not_the_one_named',
        laneMessage: `${check.displayName} is signed in at this till, but this names ${typeof named === 'string' && named.trim() !== '' ? named : 'nobody'}. Nothing was saved — sign in as yourself.`,
      };
    }
    return { verified: { userId: check.userId, via: check.via, laneId: ops.laneId } };
  };

  /**
   * The stamp a verified money write carries (ADR-0023): the person, how they signed in, this till — and the box's seal
   * over that AND the fact, the record and the amount. Never a clock reading, so a re-sent record stamps the same.
   */
  const stampOf = (
    verified: { readonly userId: string; readonly via: string; readonly laneId: string },
    fact: Exclude<TillSealSubject['fact'], 'approval'>, recordId: string, amountMinor: number,
  ): Partial<OperatorStamp> & Omit<OperatorStamp, 'seal'> => {
    const seal = input.operators?.seal;
    return seal === undefined ? { ...verified } : { ...verified, seal: seal({ fact, recordId, amountMinor, ...verified }) };
  };
  const sealedOnly = (stamp: (Partial<OperatorStamp> & Omit<OperatorStamp, 'seal'>) | undefined): { operatorVerified?: OperatorStamp } =>
    (stamp?.seal === undefined ? {} : { operatorVerified: { ...stamp, seal: stamp.seal } });

  /**
   * Read a bounded JSON body, or answer for the caller and resolve `undefined`: 413 when it is too large (the request
   * is destroyed), 400 when it does not parse. The `refused` shape is the route's own — `{ committed: false, … }` for a
   * movement, `{ closed: false, … }` for a close — so a caller always reads the answer it expects.
   */
  const readJsonBody = (req: IncomingMessage, res: ServerResponse, cors: Record<string, string>, refused: (reason: string) => unknown): Promise<unknown | undefined> =>
    new Promise((resolve) => {
      const chunks: Buffer[] = [];
      let size = 0;
      let tooBig = false;
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes && !tooBig) {
          tooBig = true;
          send(res, 413, refused('the request is too large'), cors);
          req.destroy();
          resolve(undefined);
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (tooBig) return;
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown);
        } catch {
          send(res, 400, refused('the request could not be read'), cors);
          resolve(undefined);
        }
      });
    });

  /**
   * OB-259 completeness: may this office job go on, and as whom? Asked before anything is parsed or written. With no office
   * gate on this box, the door behaves as before (`person` absent). A refusal is kept on the office log.
   */
  type OfficeAnswer =
    | { readonly ok: true; readonly person?: { readonly userId: string; readonly via: string; readonly laneId: string }; readonly ownScreensOnly?: boolean }
    | { readonly ok: false; readonly status: 401 | 403; readonly refusedBecause: OfficeActRefusal };
  const noteOfficeRefusal = async (route: string, userId: string | null, reason: OfficeActRefusal): Promise<void> => {
    try { await input.officeScreens?.noteRefusedAct?.({ route, userId, reason }); } catch { /* the refusal stands either way */ }
  };
  const officeAnswer = async (req: IncomingMessage, route: string): Promise<OfficeAnswer> => {
    const office = input.officeScreens;
    if (office === undefined) return { ok: true };
    const refuse = async (status: 401 | 403, refusedBecause: OfficeActRefusal, userId: string | null): Promise<OfficeAnswer> => {
      await noteOfficeRefusal(route, userId, refusedBecause);
      return { ok: false, status, refusedBecause };
    };
    // A gate that cannot answer refuses (fails closed) — never a door left open.
    const session = await office.check(officeTokenOf(req.headers.cookie)).catch((): OfficeCheck => ({ ok: false, refusedBecause: 'not_signed_in' }));
    // OB-942: at the office screens' hand-over only, a cashier's own-PIN sign-in is let through — its items are then held
    // to the Help page's acknowledgement, for themselves only (`judgeOwnScreenItems`).
    if (!session.ok && session.refusedBecause === 'not_an_office_role' && route === LANE_DEVICE_OUTBOX_ROUTE && office.checkPerson !== undefined) {
      const own = await office.checkPerson(officeTokenOf(req.headers.cookie)).catch((): OfficePersonCheck => ({ ok: false, refusedBecause: 'not_signed_in' }));
      if (own.ok && own.scope === 'own_screens') {
        const laneId = input.operators?.laneId.trim() ?? '';
        return { ok: true, person: { userId: own.userId, via: 'office_pin', laneId: laneId === '' ? OFFICE_LANE : laneId }, ownScreensOnly: true };
      }
    }
    if (!session.ok) {
      // A till's own sign-in is a person the box knows — but it opens the till only (OB-259): 403, said as such.
      const ops = input.operators;
      const till = ops === undefined ? undefined : ops.check(operatorTokenOf(req), ops.laneId);
      if (till?.ok === true) return refuse(403, 'not_an_office_sign_in', till.userId);
      if (session.refusedBecause === 'not_an_office_role') return refuse(403, 'not_an_office_sign_in', null);
      return refuse(401, session.refusedBecause === 'session_ended' ? 'office_sign_in_ended' : 'office_sign_in_needed', null);
    }
    const needs = OFFICE_LANE_ROUTES[route] ?? null;
    if (needs !== null && !(office.permissionsOf(session.userId) ?? []).includes(needs)) return refuse(403, 'lacks_permission', session.userId);
    const laneId = input.operators?.laneId.trim() ?? '';
    return { ok: true, person: { userId: session.userId, via: 'office_pin', laneId: laneId === '' ? OFFICE_LANE : laneId } };
  };
  /** An office refusal in the route's own answer shape, in both languages. */
  const officeWords = (refusedBecause: OfficeActRefusal): Record<string, unknown> =>
    ({ refusedBecause, reason: OFFICE_ACT_WORDS[refusedBecause].en, reasonTa: OFFICE_ACT_WORDS[refusedBecause].ta });

  // A refused-durable-write answer, in the words the cashier needs with a customer watching. `noun`
  // is 'sale' or 'refund' so the same shape serves both routes without either lying about the other.
  const refusal = (noun: string, detail?: string): Record<string, unknown> => ({
    committed: false,
    refusedBecause: 'could_not_write_durably',
    ...(detail === undefined ? {} : { detail }),
    laneMessage: `This lane could not save the ${noun}. Do not take payment or hand over ${noun === 'sale' ? 'the goods' : 'cash'} — use another lane and tell the manager.`,
  });

  // Audit 27 Nov 2026 item 6 (DNS rebinding): the lane answers its loopback names only — it is bound to 127.0.0.1 and
  // reached only by the till's browser on this PC (and, in the hosted demo, the relay inside the same container). A page
  // whose name was re-pointed here still says its own name in `Host`; it is refused before anything is read or written.
  const laneNames = allowedHostNames({ bind: LANE_HOST });
  const laneRequest = (req: IncomingMessage, res: ServerResponse): void => {
    if (!hostAllowed(req.headers.host, laneNames)) {
      req.resume();
      send(res, 403, { error: NOT_THIS_COMPUTER, refusedBecause: NOT_THIS_COMPUTER_CODE, reason: NOT_THIS_COMPUTER });
      return;
    }
    // Audit 27 Nov 2026 item 4: an address that cannot be read (a request line such as `GET //`) is answered 400 in words,
    // before anything else looks at it.
    if (!readableAddress(req.url)) {
      req.resume();
      send(res, 400, { error: UNREADABLE_ADDRESS, reason: UNREADABLE_ADDRESS });
      return;
    }
    // The path only — the lookup route carries a `?receipt=` query the write routes never do.
    const pathname = ((): string => {
      try { return new URL(req.url ?? '', 'http://lane').pathname; } catch { return req.url ?? ''; }
    })();
    // An office door says the office screen may send its sign-in cookie — on every box, gate or not, because the screen
    // always sends it (`credentials: 'include'`) and a browser refuses the answer to such a call that does not say so.
    const cors = corsHeadersFor(req.headers.origin, isOfficeLaneRoute(pathname));
    const route = LANE_ROUTES.find((r) => r === req.url);

    // OB-572 "B" (owner, 31 Oct 2026): the hosted copy's OFFICE door takes office work only, from a person the front named,
    // each route held to its own permission here and each office item to its own below (office-door.ts) — never "may sell".
    {
      const ops = input.operators;
      const trust = ops?.trustForwardedUser === true;
      const doorSays = officeDoorRefusal({
        trustForwardedUser: trust, door: req.headers['x-sre-door'], user: req.headers['x-sre-user'], pathname,
        officeRoutes: [...Object.keys(OFFICE_LANE_ROUTES), DEVICE_OUTBOX_STATUS_PATH],
      });
      if (doorSays !== undefined) {
        send(res, doorSays.status, { acks: [], refusedBecause: doorSays.refusedBecause, reason: doorSays.reason }, cors);
        req.resume();
        return;
      }
      const person = officeDoorPerson(trust, req.headers['x-sre-door'], req.headers['x-sre-user']);
      const needs = person === undefined ? null : OFFICE_LANE_ROUTES[pathname] ?? null;
      if (person !== undefined && needs !== null && !(input.forwardedPermissionsOf?.(person) ?? []).includes(needs)) {
        send(res, 403, { acks: [], refusedBecause: 'lacks_permission', reason: `${person} may not use this (it needs ${needs}). Nothing was changed.` }, cors);
        req.resume();
        return;
      }
    }

    // The READ route: GET /lane/lookup?receipt=… — resolve a bill this lane rang for the refund
    // screen (M13-FR-01). No write happens here, so a foreign-origin call cannot mutate anything; but
    // it returns a customer's bill, so a foreign origin is refused outright (403, no data) rather than
    // computed-and-withheld. A loopback origin (another page on this same till) is served.
    if (req.method === 'GET' && pathname === LANE_LOOKUP_ROUTE) {
      if (typeof req.headers.origin === 'string' && req.headers.origin !== '' && !isLoopbackOrigin(req.headers.origin)) {
        send(res, 403, { error: 'this request did not come from this till' }, cors);
        return;
      }
      const query = ((): URLSearchParams => {
        try { return new URL(req.url ?? '', 'http://lane').searchParams; } catch { return new URLSearchParams(); }
      })();
      // OB-264: a mirror refund asks by the OLD ERP's bill number (`?oldBill=`), the only number the customer holds; the
      // box finds the sale that carries it in its own register, then answers exactly as for that sale's own number.
      const oldBillAsked = query.get('oldBill');
      let asked = query.get('receipt') ?? '';
      if (oldBillAsked !== null) {
        const read = readOldErpBillNumber(oldBillAsked);
        if (!read.ok) { send(res, 400, { error: read.laneMessage }, cors); return; }
        const saleId = input.oldErpBills?.find(read.value);
        if (saleId === undefined) { send(res, 200, { found: false }, cors); return; }
        asked = saleId;
      } else if (asked === '') {
        send(res, 400, { error: 'a receipt number or sale id is required' }, cors);
        return;
      }
      void (async () => {
        try {
          const result = await input.node.lookupSale(asked);
          // 200 either way: the request was understood. `found` lets the screen tell "no such bill on
          // this lane" (send them to look it up online / at the desk) from a lane that is broken.
          send(res, 200, result === undefined ? { found: false } : { found: true, ...result }, cors);
        } catch (e) {
          send(res, 200, { found: false, detail: e instanceof Error ? e.message : String(e) }, cors);
        }
      })();
      return;
    }

    // WHO IS AT THE TILL (ADR-0020): how this box signs people in, and whether the till's session is live. A foreign origin
    // is refused — who is signed in at a till is the shop's business.
    if (req.method === 'GET' && pathname === LANE_OPERATOR_ROUTE) {
      if (typeof req.headers.origin === 'string' && req.headers.origin !== '' && !isLoopbackOrigin(req.headers.origin)) {
        send(res, 403, { error: 'this request did not come from this till' }, cors);
        return;
      }
      const ops = input.operators;
      if (ops === undefined) { send(res, 404, { error: 'this box does not sign till operators in' }, cors); return; }
      const signInBy = ops.trustForwardedUser ? 'verified_sign_in' : 'pin';
      const check = ops.check(operatorTokenOf(req), ops.laneId);
      send(res, 200, check.ok
        ? { signInBy, signedIn: true, userId: check.userId, displayName: check.displayName, via: check.via, expiresAt: check.expiresAt }
        : { signInBy, signedIn: false }, { ...cors, 'cache-control': 'no-store' });
      return;
    }

    if (req.method === 'POST' && (pathname === LANE_OPERATOR_SIGN_IN_ROUTE || pathname === LANE_OPERATOR_SIGN_OUT_ROUTE)) {
      const ops = input.operators;
      const refused = (laneMessage: string) => ({ signedIn: false, refusedBecause: 'not_readable', laneMessage });
      if (ops === undefined) { send(res, 404, refused('this box does not sign till operators in'), cors); req.resume(); return; }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) { send(res, authRefusal.status, refused(authRefusal.reason), cors); req.resume(); return; }
      void (async () => {
        const body = await readJsonBody(req, res, cors, refused);
        if (body === undefined) return;
        if (pathname === LANE_OPERATOR_SIGN_OUT_ROUTE) {
          send(res, 200, { signedOut: await ops.signOut(operatorTokenOf(req)) }, { ...cors, 'cache-control': 'no-store' });
          return;
        }
        const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const staffId = typeof b['staffId'] === 'string' ? b['staffId'] : '';
        const pin = typeof b['pin'] === 'string' ? b['pin'] : '';
        // The hosted copy ONLY (ADR-0020 §6): the front's sign-in already verified this person and set X-Sre-User itself.
        const forwarded = req.headers['x-sre-user'];
        const verifiedUser = ops.trustForwardedUser && typeof forwarded === 'string' ? forwarded.trim() : '';
        try {
          const outcome = verifiedUser !== '' && pin === ''
            ? await ops.signInVerified({ userId: verifiedUser, laneId: ops.laneId })
            : await ops.signIn({ staffId, pin, laneId: ops.laneId });
          send(res, 200, outcome, { ...cors, 'cache-control': 'no-store' });
        } catch (e) {
          send(res, 200, refused(e instanceof Error ? e.message : String(e)), cors);
        }
      })();
      return;
    }

    // A LOYALTY MEMBER'S BALANCE (PF-09 step 3): what they may spend here now, from the box's copy. Only for a person signed
    // in at this till; the number is read from the body and turned into the member code, never kept.
    if (req.method === 'POST' && pathname === LANE_LOYALTY_WALLET_ROUTE) {
      const refused = (refusedBecause: string, laneMessage: string) => ({ known: false, refusedBecause, laneMessage });
      const ops = input.operators;
      if (input.loyalty === undefined || input.memberCode === undefined) { send(res, 404, refused('not_served', 'This store computer does not keep loyalty balances.'), cors); req.resume(); return; }
      if (input.guestSalesOnly?.() === true) { send(res, 200, refused('guest_sales_only', GUEST_ONLY_SALE), { ...cors, 'cache-control': 'no-store' }); req.resume(); return; }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) { send(res, authRefusal.status, refused('unauthorized_request', authRefusal.reason), cors); req.resume(); return; }
      if (ops !== undefined) {
        const check = ops.check(operatorTokenOf(req), ops.laneId);
        if (!check.ok) { send(res, 200, refused(check.refusedBecause, check.laneMessage), cors); req.resume(); return; }
      }
      void (async () => {
        const body = await readJsonBody(req, res, cors, (reason) => refused('not_readable', reason));
        if (body === undefined) return;
        const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const memberRef = typeof b['mobile'] === 'string' ? input.memberCode!(b['mobile']) : undefined;
        if (memberRef === undefined) { send(res, 200, refused('number_not_valid', 'That is not a 10-digit mobile number.'), { ...cors, 'cache-control': 'no-store' }); return; }
        const tradingDay = typeof b['tradingDay'] === 'string' ? b['tradingDay'] : '';
        const a = input.loyalty!.availability(memberRef, tradingDay);
        send(res, 200, { ...a, last4: (b['mobile'] as string).replace(/\D/g, '').slice(-4) }, { ...cors, 'cache-control': 'no-store' });
      })();
      return;
    }

    // COUPONS AND GIFT CARDS (W3 · OB-673 · OB-677): what the box's copy says, for the till — never a network call.
    if (req.method === 'POST' && (pathname === LANE_COUPON_ROUTE || pathname === LANE_GIFT_CARD_ROUTE)) {
      const refused = (refusedBecause: string, laneMessage: string) => ({ known: false, refusedBecause, laneMessage });
      const nostore = { ...cors, 'cache-control': 'no-store' };
      if (input.vouchers === undefined) { send(res, 404, refused('not_served', 'This store computer does not keep the shop\'s coupons and gift cards.'), cors); req.resume(); return; }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) { send(res, authRefusal.status, refused('unauthorized_request', authRefusal.reason), cors); req.resume(); return; }
      const ops = input.operators;
      if (ops !== undefined) {
        const check = ops.check(operatorTokenOf(req), ops.laneId);
        if (!check.ok) { send(res, 200, refused(check.refusedBecause, check.laneMessage), cors); req.resume(); return; }
      }
      void (async () => {
        const body = await readJsonBody(req, res, cors, (reason) => refused('not_readable', reason));
        if (body === undefined) return;
        const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const code = typeof b['code'] === 'string' ? b['code'] : '';
        if (code.trim() === '') { send(res, 200, refused('no_code', 'Type or scan the code first.'), nostore); return; }
        if (pathname === LANE_GIFT_CARD_ROUTE) {
          send(res, 200, input.vouchers!.giftCard(code, ops?.laneId ?? (typeof b['laneId'] === 'string' ? b['laneId'] : '')), nostore);
          return;
        }
        // The customer this bill names (their keyed number becomes the member code HERE; it never reaches the till).
        const memberRef = typeof b['mobile'] === 'string' && b['mobile'].trim() !== '' && input.guestSalesOnly?.() !== true ? input.memberCode?.(b['mobile']) : undefined;
        send(res, 200, input.vouchers!.coupon(code, memberRef, memberRef === undefined ? undefined : input.isMember?.(memberRef)), nostore);
      })();
      return;
    }

    // TILL DEVICE HEALTH (D04-FR-05): what the till's devices say, by the person signed in at this till, on the box's disk.
    if (req.method === 'POST' && pathname === LANE_PERIPHERALS_ROUTE) {
      const ops = input.operators;
      const store = input.peripherals;
      const refused = (refusedBecause: string, laneMessage: string) => ({ recorded: false, refusedBecause, laneMessage });
      if (ops === undefined || store === undefined) { send(res, 404, refused('not_served', 'this box does not keep till device reports'), cors); req.resume(); return; }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) { send(res, authRefusal.status, refused('unauthorized_request', authRefusal.reason), cors); req.resume(); return; }
      void (async () => {
        const body = await readJsonBody(req, res, cors, (m: string) => refused('request_not_readable', m));
        if (body === undefined) return;
        if (ops.laneId.trim() === '') { send(res, 200, refused('no_lane', 'This store computer has not been told which till it is. Nothing was recorded — tell the manager.'), cors); return; }
        const check = ops.check(operatorTokenOf(req), ops.laneId);
        if (!check.ok) { send(res, 200, refused(check.refusedBecause, check.laneMessage), cors); return; }
        try {
          send(res, 200, await store.report({ laneId: ops.laneId, by: check.userId, body }), { ...cors, 'cache-control': 'no-store' });
        } catch (e) {
          send(res, 200, refused('could_not_write_durably', e instanceof Error ? e.message : String(e)), cors);
        }
      })();
      return;
    }

    // TILL ACTIONS as evidence (audit PF-07): a void, by the person signed in at this till, on the box's disk before the
    // till removes the line.
    if (req.method === 'POST' && pathname === LANE_TILL_ACTIVITY_ROUTE) {
      const ops = input.operators;
      const record = input.recordTillActivity;
      const refused = (refusedBecause: string, laneMessage: string) => ({ recorded: false, refusedBecause, laneMessage });
      if (ops === undefined || record === undefined) { send(res, 404, refused('not_served', 'this box does not keep till actions'), cors); req.resume(); return; }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) { send(res, authRefusal.status, refused('unauthorized_request', authRefusal.reason), cors); req.resume(); return; }
      void (async () => {
        const body = await readJsonBody(req, res, cors, (m: string) => refused('request_not_readable', m));
        if (body === undefined) return;
        if (ops.laneId.trim() === '') { send(res, 200, refused('no_lane', 'This store computer has not been told which till it is. Nothing was done — tell the manager.'), cors); return; }
        const check = ops.check(operatorTokenOf(req), ops.laneId);
        if (!check.ok) { send(res, 200, refused(check.refusedBecause, check.laneMessage), cors); return; }
        try {
          send(res, 200, await record({ laneId: ops.laneId, cashierId: check.userId, via: check.via, body: (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown> }), { ...cors, 'cache-control': 'no-store' });
        } catch (e) {
          send(res, 200, refused('could_not_write_durably', e instanceof Error ? e.message : String(e)), cors);
        }
      })();
      return;
    }

    // OB-373: a copy of a bill by its number — for the person signed in here, kept on the box before it is answered.
    if (req.method === 'POST' && pathname === LANE_BILL_COPIES_ROUTE) {
      const ops = input.operators;
      const copies = input.billCopies;
      const refused = (refusedBecause: string, laneMessage: string) => ({ printed: false, refusedBecause, laneMessage });
      if (ops === undefined || copies === undefined) { send(res, 404, refused('not_served', 'this box does not print copies of bills'), cors); req.resume(); return; }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) { send(res, authRefusal.status, refused('unauthorized_request', authRefusal.reason), cors); req.resume(); return; }
      void (async () => {
        const body = await readJsonBody(req, res, cors, (m: string) => refused('request_not_readable', m));
        if (body === undefined) return;
        if (ops.laneId.trim() === '') { send(res, 200, refused('no_lane', 'This store computer has not been told which till it is. Nothing was printed — tell the manager.'), cors); return; }
        const check = ops.check(operatorTokenOf(req), ops.laneId);
        if (!check.ok) { send(res, 200, refused(check.refusedBecause, check.laneMessage), { ...cors, 'cache-control': 'no-store' }); return; }
        try {
          send(res, 200, await copies({ laneId: ops.laneId, cashierId: check.userId, via: check.via, body: (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown> }), { ...cors, 'cache-control': 'no-store' });
        } catch (e) {
          send(res, 200, refused('could_not_write_durably', e instanceof Error ? e.message : String(e)), cors);
        }
      })();
      return;
    }

    // CARD AND UPI ATTEMPTS (audit PF-06): recorded before the machine is asked, answered, recovered against the provider.
    if ((req.method === 'POST' && (pathname === LANE_PAYMENTS_ROUTE || pathname === LANE_PAYMENTS_ANSWER_ROUTE || pathname === LANE_PAYMENTS_RECOVER_ROUTE))
      || (req.method === 'GET' && pathname === LANE_PAYMENTS_ROUTE)) {
      const ops = input.operators;
      const payments = input.payments;
      const refused = (refusedBecause: string, laneMessage: string) => ({ ok: false, refusedBecause, laneMessage });
      if (ops === undefined || payments === undefined) { send(res, 404, refused('not_served', 'this box does not record card payments'), cors); req.resume(); return; }
      if (req.method === 'GET') {
        if (typeof req.headers.origin === 'string' && req.headers.origin !== '' && !isLoopbackOrigin(req.headers.origin)) {
          send(res, 403, { error: 'this request did not come from this till' }, cors);
          return;
        }
        const check = ops.check(operatorTokenOf(req), ops.laneId);
        if (!check.ok) { send(res, 200, { ...refused(check.refusedBecause, check.laneMessage), unresolved: [], paidWithoutSale: [], owedToCustomers: [] }, { ...cors, 'cache-control': 'no-store' }); return; }
        send(res, 200, payments.status(ops.laneId), { ...cors, 'cache-control': 'no-store' });
        return;
      }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) { send(res, authRefusal.status, refused('unauthorized_request', authRefusal.reason), cors); req.resume(); return; }
      void (async () => {
        const body = await readJsonBody(req, res, cors, (m: string) => refused('request_not_readable', m));
        if (body === undefined) return;
        if (ops.laneId.trim() === '') { send(res, 200, refused('no_lane', 'This store computer has not been told which till it is. Do not take money — tell the manager.'), cors); return; }
        const check = ops.check(operatorTokenOf(req), ops.laneId);
        if (!check.ok) { send(res, 200, refused(check.refusedBecause, check.laneMessage), cors); return; }
        const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        try {
          const out = pathname === LANE_PAYMENTS_ROUTE
            ? await payments.ask({ laneId: ops.laneId, by: check.userId, attemptId: b['attemptId'], billRef: b['billRef'], kind: b['kind'], amountMinor: b['amountMinor'] })
            : pathname === LANE_PAYMENTS_ANSWER_ROUTE
              ? await payments.answer({ laneId: ops.laneId, by: check.userId, attemptId: b['attemptId'], outcome: b['outcome'], ...(typeof b['approvalId'] === 'string' ? { approvalId: b['approvalId'] } : {}), ...(b['machineRef'] === undefined ? {} : { machineRef: b['machineRef'] }) })
              : await payments.recover({ laneId: ops.laneId, attemptId: b['attemptId'] });
          send(res, 200, out, { ...cors, 'cache-control': 'no-store' });
        } catch (e) {
          send(res, 200, refused('could_not_write_durably', e instanceof Error ? e.message : String(e)), cors);
        }
      })();
      return;
    }

    // HELD BASKETS (audit PF-05): park, list, recall once, give up — each by the person signed in at this till, each on
    // the box's disk before the till is answered.
    if ((req.method === 'POST' && (pathname === LANE_HELD_BILLS_ROUTE || pathname === LANE_HELD_BILLS_RECALL_ROUTE || pathname === LANE_HELD_BILLS_ABANDON_ROUTE))
      || (req.method === 'GET' && pathname === LANE_HELD_BILLS_ROUTE)) {
      const ops = input.operators;
      const held = input.heldBills;
      const refused = (refusedBecause: string, laneMessage: string) => ({ held: false, recalled: false, abandoned: false, refusedBecause, laneMessage });
      if (ops === undefined || held === undefined) { send(res, 404, refused('not_served', 'this box does not hold baskets'), cors); req.resume(); return; }
      if (req.method === 'GET') {
        if (typeof req.headers.origin === 'string' && req.headers.origin !== '' && !isLoopbackOrigin(req.headers.origin)) {
          send(res, 403, { error: 'this request did not come from this till' }, cors);
          return;
        }
        const check = ops.check(operatorTokenOf(req), ops.laneId);
        if (!check.ok) { send(res, 200, { held: [], refusedBecause: check.refusedBecause, laneMessage: check.laneMessage }, { ...cors, 'cache-control': 'no-store' }); return; }
        send(res, 200, { held: held.list(ops.laneId) }, { ...cors, 'cache-control': 'no-store' });
        return;
      }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) { send(res, authRefusal.status, refused('unauthorized_request', authRefusal.reason), cors); req.resume(); return; }
      void (async () => {
        const body = await readJsonBody(req, res, cors, (m: string) => refused('request_not_readable', m));
        if (body === undefined) return;
        if (ops.laneId.trim() === '') { send(res, 200, refused('no_lane', 'This store computer has not been told which till it is. Nothing was done — tell the manager.'), cors); return; }
        const check = ops.check(operatorTokenOf(req), ops.laneId);
        if (!check.ok) { send(res, 200, refused(check.refusedBecause, check.laneMessage), cors); return; }
        const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        try {
          const out = pathname === LANE_HELD_BILLS_ROUTE
            ? await held.hold({ laneId: ops.laneId, cashierId: check.userId, billId: b['billId'], lines: b['lines'], ageAnswers: b['ageAnswers'], tradingDay: b['tradingDay'], reason: b['reason'], quotations: b['quotations'] /* R9-A · OB-533 */ })
            : pathname === LANE_HELD_BILLS_RECALL_ROUTE
              ? await held.recall({ laneId: ops.laneId, byUserId: check.userId, billId: b['billId'] })
              : await held.abandon({ laneId: ops.laneId, byUserId: check.userId, billId: b['billId'], reason: b['reason'] });
          send(res, 200, out, { ...cors, 'cache-control': 'no-store' });
        } catch (e) {
          send(res, 200, refused('could_not_write_durably', e instanceof Error ? e.message : String(e)), cors);
        }
      })();
      return;
    }

    // SCAN-AND-GO (OB-350): a customer's phone basket, brought up for the person signed in at this till — once.
    if (req.method === 'POST' && pathname === LANE_PHONE_BASKETS_RECALL_ROUTE) {
      const ops = input.operators;
      const refused = (refusedBecause: string, laneMessage: string) => ({ recalled: false, refusedBecause, laneMessage });
      if (ops === undefined) { send(res, 404, refused('not_served', 'this box does not serve tills'), cors); req.resume(); return; }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) { send(res, authRefusal.status, refused('unauthorized_request', authRefusal.reason), cors); req.resume(); return; }
      void (async () => {
        const body = await readJsonBody(req, res, cors, (m: string) => refused('request_not_readable', m));
        if (body === undefined) return;
        if (ops.laneId.trim() === '') { send(res, 200, refused('no_lane', 'This store computer has not been told which till it is. Nothing was done — tell the manager.'), cors); return; }
        const check = ops.check(operatorTokenOf(req), ops.laneId);
        if (!check.ok) { send(res, 200, refused(check.refusedBecause, check.laneMessage), cors); return; }
        if (input.phoneBaskets === undefined) {
          send(res, 200, refused('head_office_unreachable', 'This store computer is not connected to head office, so a phone basket cannot be brought up. Scan the items as usual.'), cors);
          return;
        }
        const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        send(res, 200, await input.phoneBaskets.recall({ code: b['code'], laneId: ops.laneId, cashierId: check.userId }), { ...cors, 'cache-control': 'no-store' });
      })();
      return;
    }

    // ── R7-C · OB-506 — begin: a retail quotation rung up at this till by its number, for the person signed in here — once.
    // The browser's preflight for it, answered as for every other lane POST: only for a loopback origin.
    if (req.method === 'OPTIONS' && pathname === LANE_QUOTATIONS_CONVERT_ROUTE) {
      res.writeHead(isLoopbackOrigin(req.headers.origin) ? 204 : 403, { 'content-length': '0', ...cors });
      res.end();
      return;
    }
    if (req.method === 'POST' && pathname === LANE_QUOTATIONS_CONVERT_ROUTE) {
      const ops = input.operators;
      const refused = (refusedBecause: string, laneMessage: string) => ({ converted: false, refusedBecause, laneMessage });
      if (ops === undefined) { send(res, 404, refused('not_served', 'this box does not serve tills'), cors); req.resume(); return; }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) { send(res, authRefusal.status, refused('unauthorized_request', authRefusal.reason), cors); req.resume(); return; }
      void (async () => {
        const body = await readJsonBody(req, res, cors, (m: string) => refused('request_not_readable', m));
        if (body === undefined) return;
        if (ops.laneId.trim() === '') { send(res, 200, refused('no_lane', 'This store computer has not been told which till it is. Nothing was done — tell the manager.'), cors); return; }
        const check = ops.check(operatorTokenOf(req), ops.laneId);
        if (!check.ok) { send(res, 200, refused(check.refusedBecause, check.laneMessage), cors); return; }
        if (input.quotations === undefined) { send(res, 200, QUOTATION_NEEDS_HEAD_OFFICE, cors); return; }
        const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        send(res, 200, await input.quotations.convert({ quotationNumber: b['quotationNumber'], billRef: b['billRef'], laneId: ops.laneId, cashierId: check.userId }), { ...cors, 'cache-control': 'no-store' });
      })();
      return;
    }
    // ── R7-C · OB-506 — end
    // QUEUE-BUSTING (D04-FR-05): a basket a handheld handed to this box, brought up for the person signed in here — once.
    if (req.method === 'POST' && pathname === LANE_QUEUE_BASKETS_RECALL_ROUTE) {
      const ops = input.operators;
      const refused = (refusedBecause: string, laneMessage: string) => ({ recalled: false, refusedBecause, laneMessage });
      if (ops === undefined) { send(res, 404, refused('not_served', 'this box does not serve tills'), cors); req.resume(); return; }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) { send(res, authRefusal.status, refused('unauthorized_request', authRefusal.reason), cors); req.resume(); return; }
      void (async () => {
        const body = await readJsonBody(req, res, cors, (m: string) => refused('request_not_readable', m));
        if (body === undefined) return;
        if (ops.laneId.trim() === '') { send(res, 200, refused('no_lane', 'This store computer has not been told which till it is. Nothing was done — tell the manager.'), cors); return; }
        const check = ops.check(operatorTokenOf(req), ops.laneId);
        if (!check.ok) { send(res, 200, refused(check.refusedBecause, check.laneMessage), cors); return; }
        if (input.queueBaskets === undefined) {
          send(res, 200, refused('not_served', 'This store computer keeps no handheld baskets. Scan the items as usual.'), cors);
          return;
        }
        const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        try {
          send(res, 200, await input.queueBaskets.recall({ code: b['code'], laneId: ops.laneId, cashierId: check.userId }), { ...cors, 'cache-control': 'no-store' });
        } catch (e) {
          send(res, 200, refused('could_not_write_durably', e instanceof Error ? e.message : String(e)), cors);
        }
      })();
      return;
    }

    // The next receipt number for this lane (audit PF-04): asked by the person signed in at this till, saved on this box's
    // disk before it is answered. Re-asked with the same request key (a lost reply), the same number comes back.
    if (req.method === 'POST' && pathname === LANE_RECEIPT_NUMBERS_ROUTE) {
      const ops = input.operators;
      const numbers = input.receiptNumbers;
      const refused = (refusedBecause: string, laneMessage: string) => ({ issued: false, refusedBecause, laneMessage });
      if (ops === undefined || numbers === undefined) { send(res, 404, refused('not_served', 'this box does not give receipt numbers'), cors); req.resume(); return; }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) { send(res, authRefusal.status, refused('unauthorized_request', authRefusal.reason), cors); req.resume(); return; }
      void (async () => {
        const body = await readJsonBody(req, res, cors, (m: string) => refused('request_not_readable', m));
        if (body === undefined) return;
        if (ops.laneId.trim() === '') { send(res, 200, refused('no_lane', 'This store computer has not been told which till it is. No number was given — tell the manager.'), cors); return; }
        // Only the person signed in at this till may draw this till's numbers.
        const check = ops.check(operatorTokenOf(req), ops.laneId);
        if (!check.ok) { send(res, 200, refused(check.refusedBecause, check.laneMessage), cors); return; }
        const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        try {
          // OB-846 A: a return at the till asks for its number from the return range (`kind: "return"`).
          send(res, 200, await numbers.issue({ laneId: ops.laneId, requestKey: b['requestKey'], issuedTo: check.userId, ...(b['kind'] === 'return' ? { kind: 'return' as const } : {}) }), { ...cors, 'cache-control': 'no-store' });
        } catch (e) {
          send(res, 200, refused('could_not_write_durably', e instanceof Error ? e.message : String(e)), cors);
        }
      })();
      return;
    }
    // The lane's account of its numbers — counts, the range and the unused numbers; refused to a foreign origin.
    if (req.method === 'GET' && pathname === LANE_RECEIPT_NUMBERS_ROUTE) {
      if (typeof req.headers.origin === 'string' && req.headers.origin !== '' && !isLoopbackOrigin(req.headers.origin)) {
        send(res, 403, { error: 'this request did not come from this till' }, cors);
        return;
      }
      if (input.operators === undefined || input.receiptNumbers === undefined) { send(res, 404, { error: 'this box does not give receipt numbers' }, cors); return; }
      send(res, 200, input.receiptNumbers.status(input.operators.laneId), { ...cors, 'cache-control': 'no-store' });
      return;
    }

    // A manager approves at this till (ADR-0021). The cashier's session asks; the manager's own PIN answers.
    if (req.method === 'POST' && pathname === LANE_APPROVALS_ROUTE) {
      const ops = input.operators;
      const approvals = input.approvals;
      const refused = (laneMessage: string) => ({ approved: false, refusedBecause: 'approval_not_readable', laneMessage });
      if (ops === undefined || approvals === undefined) { send(res, 404, refused('this box does not give approvals at the till'), cors); req.resume(); return; }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) { send(res, authRefusal.status, refused(authRefusal.reason), cors); req.resume(); return; }
      void (async () => {
        const body = await readJsonBody(req, res, cors, refused);
        if (body === undefined) return;
        const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        try {
          const outcome = await approvals.grant({
            token: operatorTokenOf(req), laneId: ops.laneId,
            managerId: typeof b['managerId'] === 'string' ? b['managerId'] : '', pin: typeof b['pin'] === 'string' ? b['pin'] : '',
            kind: b['kind'], billRef: b['billRef'], valueMinor: b['valueMinor'], reason: b['reason'],
            productId: b['productId'], toUnitMinor: b['toUnitMinor'], // OB-500
            lineId: b['lineId'], fromUnitMinor: b['fromUnitMinor'], quantityMinor: b['quantityMinor'], uom: b['uom'],
          });
          send(res, 200, outcome, { ...cors, 'cache-control': 'no-store' });
        } catch (e) {
          send(res, 200, refused(e instanceof Error ? e.message : String(e)), cors);
        }
      })();
      return;
    }

    // The STATUS read route: GET /lane/sync-status — the box's own account of its link to head office, for the
    // sync badge on the till and the manager screens (design system §1 rule 4). Counts and times only, never a
    // record; still refused to a foreign origin, because how far behind a shop is is the shop's business.
    if (req.method === 'GET' && pathname === LANE_SYNC_STATUS_ROUTE) {
      if (typeof req.headers.origin === 'string' && req.headers.origin !== '' && !isLoopbackOrigin(req.headers.origin)) {
        send(res, 403, { error: 'this request did not come from this till' }, cors);
        return;
      }
      if (input.syncStatus === undefined) {
        send(res, 404, { error: 'this lane does not report its sync status' }, cors);
        return;
      }
      // Never cached: a badge showing this morning's "online" is the fault the badge exists to prevent (P-08).
      send(res, 200, input.syncStatus(), { ...cors, 'cache-control': 'no-store' });
      return;
    }

    // The DEVICE-OUTBOX STATUS read route: GET /lane/outbox/status?keys=k1,k2 (SP-2a). Per-key state of items
    // a device handed over — counts and states, never a record — refused to a foreign origin like the sync status.
    if (req.method === 'GET' && pathname === LANE_DEVICE_OUTBOX_STATUS_ROUTE) {
      if (typeof req.headers.origin === 'string' && req.headers.origin !== '' && !isLoopbackOrigin(req.headers.origin)) {
        send(res, 403, { error: 'this request did not come from this till' }, cors);
        return;
      }
      const status = input.deviceEventStatus;
      if (status === undefined) {
        send(res, 404, { error: 'this box does not relay device work' }, cors);
        return;
      }
      const keys = ((): string[] => {
        try {
          return (new URL(req.url ?? '', 'http://lane').searchParams.get('keys') ?? '').split(',').map((k) => k.trim()).filter((k) => k !== '');
        } catch { return []; }
      })();
      // Never cached: a stale "pending" is exactly the guess this route exists to replace (P-08).
      send(res, 200, { items: status(keys) }, { ...cors, 'cache-control': 'no-store' });
      return;
    }

    // The DEVICE-OUTBOX write route: POST /lane/outbox (SP-2a · F11). A screen or handheld hands over a batch of
    // work done on its device; the box answers per item. Same loopback + application/json authorization as every
    // other write, decided BEFORE the body is read (RR-F01). 404 on a box that relays no device work. 200 with
    // the acks on a batch that was understood; 400 on one that was not (the device keeps every item).
    if (req.method === 'POST' && pathname === LANE_DEVICE_OUTBOX_ROUTE) {
      const relay = input.relayDeviceEvents;
      if (relay === undefined) {
        send(res, 404, { acks: [], reason: 'this box does not relay device work' }, cors);
        req.resume();
        return;
      }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) {
        send(res, authRefusal.status, { acks: [], reason: authRefusal.reason }, cors);
        req.resume();
        return;
      }
      // OB-259: the office screens' decisions are an office job — asked now, answered before anything is parsed or written.
      const officeAsked = officeAnswer(req, pathname);
      const chunks: Buffer[] = [];
      let size = 0;
      let tooBig = false;
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes && !tooBig) {
          tooBig = true;
          send(res, 413, { acks: [], reason: 'the device batch is too large — send fewer items at a time' }, cors);
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (tooBig) return;
        void (async () => {
          const office = await officeAsked;
          if (!office.ok) {
            send(res, office.status, { acks: [], ...officeWords(office.refusedBecause) }, cors);
            return;
          }
          let body: unknown;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
          } catch {
            send(res, 400, { acks: [], reason: 'the device batch could not be read' }, cors);
            return;
          }
          const batch = readRelayBatch(body);
          if (!batch.ok) {
            send(res, 400, { acks: [], reason: batch.reason }, cors);
            return;
          }
          // Round 3 · SEC-1's rule: on the hosted copy's handheld door, the named person must hold THIS job's own permission.
          const forwardRefusal = handheldDoorRefusal(req, batch.source);
          if (forwardRefusal !== undefined) {
            send(res, forwardRefusal.status, { acks: [], refusedBecause: forwardRefusal.refusedBecause, reason: forwardRefusal.reason }, cors);
            return;
          }
          // OB-572: on the hosted copy's office door, an office page's batch only, each item held to its own permission.
          const officePerson = officeDoorPerson(input.operators?.trustForwardedUser === true, req.headers['x-sre-door'], req.headers['x-sre-user']);
          if (officePerson !== undefined && batch.source !== OFFICE_SOURCE) {
            send(res, 403, { acks: [], refusedBecause: 'not_office_work', reason: `The office door takes an office page's work only, not ${batch.source} work. Nothing was taken.` }, cors);
            return;
          }
          // OB-942: a cashier's own-PIN sign-in hands over an office page's batch only, each item its own acknowledgement.
          if (office.ownScreensOnly === true && batch.source !== OFFICE_SOURCE) {
            send(res, 403, { acks: [], refusedBecause: 'not_office_work', reason: `Your sign-in here opens your own screens only, not ${batch.source} work. Nothing was taken.` }, cors);
            return;
          }
          const judged = office.ownScreensOnly === true && office.person !== undefined ? judgeOwnScreenItems(batch.items, office.person.userId, OWN_SCREEN_WORK)
            : officePerson === undefined ? undefined : judgeOfficeItems(batch.items, officePerson, input.forwardedPermissionsOf?.(officePerson) ?? null);
          try {
            // OB-259: with the office gate on, the person who signed in to the office screens — never a till's sign-in.
            const verifiedPerson = office.person ?? verifiedPersonOf(req);
            if (judged !== undefined) {
              const relayed = judged.allowed.length === 0 ? { acks: [] } : await relay({ source: batch.source, items: judged.allowed, ...(verifiedPerson === undefined ? {} : { verifiedPerson }) });
              send(res, 200, { ...relayed, acks: inSentOrder(batch.items, relayed.acks, judged.refused) }, cors);
              return;
            }
            send(res, 200, await relay({ source: batch.source, items: batch.items, ...(verifiedPerson === undefined ? {} : { verifiedPerson }) }), cors);
          } catch (e) {
            // The box itself failed mid-batch: no verdict on any item. The device keeps them all (a 5xx is a
            // failed attempt, never a refusal) and tries again.
            send(res, 500, { acks: [], reason: e instanceof Error ? e.message : String(e) }, cors);
          }
        })();
      });
      return;
    }

    // The DAY-CLOSE write route: POST /lane/day-close (M14-FR-04). The manager's screen asks the box to
    // close and LOCK the trading day; the box makes the authoritative decision (edge.closeDay reads the
    // live outbox depths + exception register). Same loopback + application/json authorization as the
    // sale/refund routes (RR-F01), decided BEFORE the body is read. Answered 404 on a box that does not
    // close the day. 200 either way on a real attempt: the *request* was understood; the body says
    // whether the day closed or the stated blocker why not (P-08).
    if (req.method === 'POST' && pathname === LANE_DAY_CLOSE_ROUTE) {
      const doClose = input.closeDay;
      if (doClose === undefined) {
        send(res, 404, { closed: false, reason: 'this box does not close the day' }, cors);
        req.resume();
        return;
      }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) {
        send(res, authRefusal.status, { closed: false, reason: authRefusal.reason }, cors);
        req.resume();
        return;
      }
      // OB-259: closing the day is an office job — asked now, answered before anything is parsed or written.
      const officeAsked = officeAnswer(req, pathname);
      const chunks: Buffer[] = [];
      let size = 0;
      let tooBig = false;
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes && !tooBig) {
          tooBig = true;
          send(res, 413, { closed: false, reason: 'day-close request too large' }, cors);
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (tooBig) return;
        void (async () => {
          const office = await officeAsked;
          if (!office.ok) {
            send(res, office.status, { closed: false, ...officeWords(office.refusedBecause) }, cors);
            return;
          }
          let body: unknown;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
          } catch {
            send(res, 400, { closed: false, reason: 'the day-close request could not be read' }, cors);
            return;
          }
          const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
          const dayCloseId = typeof b['dayCloseId'] === 'string' && b['dayCloseId'] !== '' ? (b['dayCloseId'] as string) : undefined;
          const closedBy = typeof b['closedBy'] === 'string' && b['closedBy'] !== '' ? (b['closedBy'] as string) : undefined;
          if (dayCloseId === undefined || closedBy === undefined) {
            send(res, 400, { closed: false, reason: 'closing the day needs a day-close id and who is closing it' }, cors);
            return;
          }
          // OB-259: the day is closed in the name of the person signed in to the office screens, and nobody else's.
          if (office.person !== undefined && closedBy.trim() !== office.person.userId) {
            await noteOfficeRefusal(pathname, office.person.userId, 'not_the_signed_in_person');
            send(res, 403, { closed: false, ...officeWords('not_the_signed_in_person') }, cors);
            return;
          }
          try {
            // Round 4 (P-04, hard rule #4): the close is the closer's OWN act — their till PIN (to the PIN register only,
            // never logged or echoed) or the session this box verified for the request. A typed name alone closes nothing.
            // OB-259: with the office gate on, that session is the office sign-in — never a till's.
            const verifiedPerson = office.person ?? verifiedPersonOf(req);
            const closerPin = typeof b['closerPin'] === 'string' && b['closerPin'] !== '' ? (b['closerPin'] as string) : undefined;
            // OB-55: a carry-forward names each pending payment and the second person (their PIN goes to the register only).
            const cfb = b['carryForward'] !== null && typeof b['carryForward'] === 'object' ? (b['carryForward'] as Record<string, unknown>) : undefined;
            const carryForward = cfb === undefined ? undefined : {
              attemptIds: Array.isArray(cfb['attemptIds']) ? (cfb['attemptIds'] as unknown[]).filter((a): a is string => typeof a === 'string') : [],
              approvedBy: typeof cfb['approvedBy'] === 'string' ? cfb['approvedBy'] : '',
              approverPin: typeof cfb['approverPin'] === 'string' ? cfb['approverPin'] : '',
              reason: typeof cfb['reason'] === 'string' ? cfb['reason'] : '',
            };
            send(res, 200, await doClose({
              dayCloseId, closedBy,
              ...(verifiedPerson === undefined ? {} : { verifiedPerson }),
              ...(closerPin === undefined ? {} : { closerPin }),
              ...(carryForward === undefined ? {} : { carryForward }),
            }), cors);
          } catch (e) {
            send(res, 200, { closed: false, reason: e instanceof Error ? e.message : String(e) }, cors);
          }
        })();
      });
      return;
    }

    // The DAY-REOPEN write route: POST /lane/day-reopen (M14-FR-04 / §28). An accountant/owner's screen
    // asks the box to REOPEN a locked day; the box makes the authoritative decision (edge.reopenDay enforces
    // approver ≠ reopener). Same loopback + application/json authorization as every other write (RR-F01),
    // decided BEFORE the body is read. 404 on a box that does not reopen days. 200 either way on a real
    // attempt: the *request* was understood; the body says whether it reopened or the stated reason why not.
    if (req.method === 'POST' && pathname === LANE_DAY_REOPEN_ROUTE) {
      const doReopen = input.reopenDay;
      if (doReopen === undefined) {
        send(res, 404, { reopened: false, reason: 'this box does not reopen days' }, cors);
        req.resume();
        return;
      }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) {
        send(res, authRefusal.status, { reopened: false, reason: authRefusal.reason }, cors);
        req.resume();
        return;
      }
      // OB-259: reopening a day is an office job — asked now, answered before anything is parsed or written.
      const officeAsked = officeAnswer(req, pathname);
      const chunks: Buffer[] = [];
      let size = 0;
      let tooBig = false;
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes && !tooBig) {
          tooBig = true;
          send(res, 413, { reopened: false, reason: 'day-reopen request too large' }, cors);
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (tooBig) return;
        void (async () => {
          const office = await officeAsked;
          if (!office.ok) {
            send(res, office.status, { reopened: false, ...officeWords(office.refusedBecause) }, cors);
            return;
          }
          let body: unknown;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
          } catch {
            send(res, 400, { reopened: false, reason: 'the day-reopen request could not be read' }, cors);
            return;
          }
          const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
          const str = (k: string): string | undefined =>
            typeof b[k] === 'string' && (b[k] as string).trim() !== '' ? (b[k] as string) : undefined;
          const dayCloseId = str('dayCloseId');
          const reopenedBy = str('reopenedBy');
          const reason = str('reason');
          const approvedBy = str('approvedBy');
          // A reopen is audited and §28-governed: it needs the day, who is reopening, why, and who
          // approved it. A blank any of these is malformed — refused here rather than sent on half-formed.
          if (dayCloseId === undefined || reopenedBy === undefined || reason === undefined || approvedBy === undefined) {
            send(res, 400, { reopened: false, reason: 'a reopen needs a day-close id, who is reopening, a reason, and who approved it' }, cors);
            return;
          }
          // OB-259: the day is reopened by the person signed in to the office screens; the approver is a second person.
          if (office.person !== undefined && reopenedBy.trim() !== office.person.userId) {
            await noteOfficeRefusal(pathname, office.person.userId, 'not_the_signed_in_person');
            send(res, 403, { reopened: false, ...officeWords('not_the_signed_in_person') }, cors);
            return;
          }
          try {
            const verifiedPerson = office.person ?? verifiedPersonOf(req);
            // The two PINs go to the box's PIN register and nowhere else — never logged, never echoed (ADR-0020).
            const pinOf = (k: string): string | undefined => (typeof b[k] === 'string' && b[k] !== '' ? (b[k] as string) : undefined);
            const reopenerPin = pinOf('reopenerPin');
            const approverPin = pinOf('approverPin');
            send(res, 200, await doReopen({
              dayCloseId, reopenedBy, reason, approvedBy,
              ...(verifiedPerson === undefined ? {} : { verifiedPerson }),
              ...(reopenerPin === undefined ? {} : { reopenerPin }),
              ...(approverPin === undefined ? {} : { approverPin }),
            }), cors);
          } catch (e) {
            send(res, 200, { reopened: false, reason: e instanceof Error ? e.message : String(e) }, cors);
          }
        })();
      });
      return;
    }

    // Fix batch 3 (D-008): POST /lane/checklist-tick — one closing-checklist item ticked by the person signed in to the office
    // screens. Same loopback + application/json authorization as every other write, and the office gate (with the
    // tick's own permission), both decided BEFORE the body is read. 200 on a real attempt: the body says ticked or why not.
    if (req.method === 'POST' && pathname === LANE_CHECKLIST_TICK_ROUTE) {
      const doTick = input.tickChecklist;
      if (doTick === undefined) {
        send(res, 404, { ticked: false, reason: 'this box keeps no closing checklist' }, cors);
        req.resume();
        return;
      }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) {
        send(res, authRefusal.status, { ticked: false, reason: authRefusal.reason }, cors);
        req.resume();
        return;
      }
      const officeAsked = officeAnswer(req, pathname);
      void (async () => {
        const body = await readJsonBody(req, res, cors, (reason) => ({ ticked: false, reason }));
        if (body === undefined) return;
        const office = await officeAsked;
        if (!office.ok) {
          send(res, office.status, { ticked: false, ...officeWords(office.refusedBecause) }, cors);
          return;
        }
        const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const forDate = typeof b['forDate'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b['forDate']) ? b['forDate'] : undefined;
        const itemId = typeof b['itemId'] === 'string' && b['itemId'].trim() !== '' ? b['itemId'].trim() : undefined;
        if (forDate === undefined || itemId === undefined) {
          send(res, 400, { ticked: false, reason: 'a tick needs the checklist\'s day and the item' }, cors);
          return;
        }
        try {
          const verifiedPerson = office.person ?? verifiedPersonOf(req);
          send(res, 200, await doTick({ forDate, itemId, ...(verifiedPerson === undefined ? {} : { verifiedPerson }) }), cors);
        } catch (e) {
          send(res, 200, { ticked: false, reason: e instanceof Error ? e.message : String(e) }, cors);
        }
      })();
      return;
    }

    // The till's CASH read route: GET /lane/till-cash (SP-4c). Custody only — whether a float is out and who holds it —
    // never a balance (the drawer is counted blind). Refused to a foreign origin like every other read; 404 on a box
    // that keeps no till cash; never cached, because "a shift is open" from an hour ago is exactly the guess to avoid.
    if (req.method === 'GET' && pathname === LANE_TILL_CASH_ROUTE) {
      if (typeof req.headers.origin === 'string' && req.headers.origin !== '' && !isLoopbackOrigin(req.headers.origin)) {
        send(res, 403, { error: 'this request did not come from this till' }, cors);
        return;
      }
      const status = input.tillCash;
      if (status === undefined) {
        send(res, 404, { error: 'this box keeps no till cash' }, cors);
        return;
      }
      void (async () => {
        try {
          send(res, 200, await status(), { ...cors, 'cache-control': 'no-store' });
        } catch (e) {
          send(res, 500, { error: e instanceof Error ? e.message : String(e) }, cors);
        }
      })();
      return;
    }

    // The till's CASH write route: POST /lane/cash-movements (SP-4c · F10 · M14-FR-01). The till hands the box a float, a
    // loan, a pickup or a safe drop; the box judges it against the till's own chain, dates it, writes it durably and
    // queues it for head office, and answers in the cashier's words. Same authorization as every other write, decided
    // BEFORE the body is read (RR-F01). 200 on a refusal too: the request was understood; the answer is in the body.
    if (req.method === 'POST' && pathname === LANE_CASH_MOVEMENTS_ROUTE) {
      const record = input.recordCashMovement;
      const refused = (reason: string) => ({ committed: false, refusedBecause: 'not_readable', laneMessage: reason });
      if (record === undefined) {
        send(res, 404, { committed: false, refusedBecause: 'no_store_box', laneMessage: 'this box keeps no till cash' }, cors);
        req.resume();
        return;
      }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) {
        send(res, authRefusal.status, refused(authRefusal.reason), cors);
        req.resume();
        return;
      }
      void (async () => {
        const body = await readJsonBody(req, res, cors, refused);
        if (body === undefined) return;
        const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const str = (k: string): string | undefined => (typeof b[k] === 'string' && (b[k] as string).trim() !== '' ? (b[k] as string) : undefined);
        const movementId = str('movementId'); const movementKind = str('movementKind'); const at = str('at');
        const custodianId = str('custodianId'); const performedBy = str('performedBy') ?? custodianId;
        const amountMinor = b['amountMinor'];
        if (movementId === undefined || movementKind === undefined || at === undefined || custodianId === undefined || performedBy === undefined
          || typeof amountMinor !== 'number' || !Number.isSafeInteger(amountMinor) || Number.isNaN(Date.parse(at))) {
          send(res, 400, refused('a cash movement needs a movement id, a kind, a whole amount, a moment, and who holds the till'), cors);
          return;
        }
        // The person who holds the till is the person signed in at it (ADR-0020 §5) — refused before anything is written.
        const who = operatorRefusal(req, custodianId);
        if (who !== undefined && !('verified' in who)) { send(res, 200, { committed: false, ...who }, cors); return; }
        // Who recorded it is the person signed in at this till — never a name in the body (ADR-0023 · PF-02) — and the
        // box seals that it verified them.
        const verifiedStamp = who === undefined ? undefined : stampOf(who.verified, 'cash_movement', movementId, amountMinor);
        try {
          send(res, 200, await record({
            movementId, movementKind: movementKind as CashMovementKind, amountMinor, at, custodianId,
            performedBy: who === undefined ? performedBy : who.verified.userId,
            ...sealedOnly(verifiedStamp),
          }), cors);
        } catch (e) {
          send(res, 200, { committed: false, refusedBecause: 'could_not_write_durably', laneMessage: e instanceof Error ? e.message : String(e) }, cors);
        }
      })();
      return;
    }

    // The till's CLOSE write route: POST /lane/shift-close (SP-4c · F10 · M14-FR-02). The till hands the box exactly what
    // a cashier knows — which shift, when, who, what was counted, and a reason once asked for one; the box works out the
    // expected figure from its own records, decides, writes the close durably and queues it. Same authorization, same
    // 200-on-a-refusal answer. Never a figure before the count: the count is in the request.
    if (req.method === 'POST' && pathname === LANE_SHIFT_CLOSE_ROUTE) {
      const close = input.closeShift;
      const refused = (reason: string) => ({ closed: false, refusedBecause: 'not_readable', laneMessage: reason });
      if (close === undefined) {
        send(res, 404, { closed: false, refusedBecause: 'no_store_box', laneMessage: 'this box keeps no till cash' }, cors);
        req.resume();
        return;
      }
      const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
      if (authRefusal !== undefined) {
        send(res, authRefusal.status, refused(authRefusal.reason), cors);
        req.resume();
        return;
      }
      void (async () => {
        const body = await readJsonBody(req, res, cors, refused);
        if (body === undefined) return;
        const b = (body !== null && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const str = (k: string): string | undefined => (typeof b[k] === 'string' && (b[k] as string).trim() !== '' ? (b[k] as string) : undefined);
        const shiftId = str('shiftId'); const closedAt = str('closedAt'); const cashierId = str('cashierId'); const reasonCode = str('reasonCode');
        const countedMinor = b['countedMinor'];
        const denominations = Array.isArray(b['denominations'])
          ? (b['denominations'] as unknown[]).flatMap((d): CountedDenomination[] => {
            const x = (d ?? {}) as Record<string, unknown>;
            return Number.isSafeInteger(x['denominationMinor']) && Number.isSafeInteger(x['count'])
              ? [{ denominationMinor: x['denominationMinor'] as number, count: x['count'] as number }] : [];
          })
          : undefined;
        if (shiftId === undefined || closedAt === undefined || cashierId === undefined
          || typeof countedMinor !== 'number' || !Number.isSafeInteger(countedMinor) || Number.isNaN(Date.parse(closedAt))) {
          send(res, 400, refused('closing the till needs a shift id, a moment, who is closing, and the counted cash as a whole amount'), cors);
          return;
        }
        // The person closing is the person signed in at the till (ADR-0020 §5).
        const who = operatorRefusal(req, cashierId);
        if (who !== undefined && !('verified' in who)) { send(res, 200, { closed: false, ...who }, cors); return; }
        const verifiedStamp = who === undefined ? undefined : stampOf(who.verified, 'shift_close', shiftId, countedMinor);
        try {
          send(res, 200, await close({
            shiftId, closedAt, cashierId, countedMinor,
            ...sealedOnly(verifiedStamp),
            ...(denominations === undefined ? {} : { denominations }),
            ...(reasonCode === undefined ? {} : { reasonCode }),
          }), cors);
        } catch (e) {
          send(res, 200, { closed: false, refusedBecause: 'could_not_write_durably', laneMessage: e instanceof Error ? e.message : String(e) }, cors);
        }
      })();
      return;
    }

    // The browser's preflight for the cross-origin POST from the till's or manager's screen. Answered
    // only for a loopback origin; anything else gets no allow header and the browser refuses the POST.
    if (req.method === 'OPTIONS' && (route !== undefined || pathname === LANE_DAY_CLOSE_ROUTE || pathname === LANE_DAY_REOPEN_ROUTE || pathname === LANE_CHECKLIST_TICK_ROUTE || pathname === LANE_SYNC_STATUS_ROUTE || pathname === LANE_DEVICE_OUTBOX_ROUTE || pathname === LANE_DEVICE_OUTBOX_STATUS_ROUTE
      || pathname === LANE_CASH_MOVEMENTS_ROUTE || pathname === LANE_SHIFT_CLOSE_ROUTE || pathname === LANE_TILL_CASH_ROUTE
      || pathname === LANE_OPERATOR_ROUTE || pathname === LANE_OPERATOR_SIGN_IN_ROUTE || pathname === LANE_OPERATOR_SIGN_OUT_ROUTE
      || pathname === LANE_APPROVALS_ROUTE || pathname === LANE_RECEIPT_NUMBERS_ROUTE
      || pathname === LANE_HELD_BILLS_ROUTE || pathname === LANE_HELD_BILLS_RECALL_ROUTE || pathname === LANE_HELD_BILLS_ABANDON_ROUTE
      || pathname === LANE_PAYMENTS_ROUTE || pathname === LANE_PAYMENTS_ANSWER_ROUTE || pathname === LANE_PAYMENTS_RECOVER_ROUTE
      || pathname === LANE_TILL_ACTIVITY_ROUTE || pathname === LANE_BILL_COPIES_ROUTE || pathname === LANE_LOYALTY_WALLET_ROUTE || pathname === LANE_PERIPHERALS_ROUTE
      || pathname === LANE_COUPON_ROUTE || pathname === LANE_GIFT_CARD_ROUTE
      || pathname === LANE_PHONE_BASKETS_RECALL_ROUTE || pathname === LANE_QUEUE_BASKETS_RECALL_ROUTE)) {
      res.writeHead(isLoopbackOrigin(req.headers.origin) ? 204 : 403, { 'content-length': '0', ...cors });
      res.end();
      return;
    }

    if (req.method !== 'POST' || route === undefined) {
      const serves = [...LANE_ROUTES.map((r) => `POST ${r}`), `POST ${LANE_DAY_CLOSE_ROUTE}`, `POST ${LANE_DAY_REOPEN_ROUTE}`, `POST ${LANE_DEVICE_OUTBOX_ROUTE}`, `POST ${LANE_CASH_MOVEMENTS_ROUTE}`, `POST ${LANE_SHIFT_CLOSE_ROUTE}`, `GET ${LANE_LOOKUP_ROUTE}?receipt=…`, `GET ${LANE_SYNC_STATUS_ROUTE}`, `GET ${LANE_DEVICE_OUTBOX_STATUS_ROUTE}?keys=…`, `GET ${LANE_TILL_CASH_ROUTE}`, `GET ${LANE_OPERATOR_ROUTE}`, `POST ${LANE_OPERATOR_SIGN_IN_ROUTE}`, `POST ${LANE_OPERATOR_SIGN_OUT_ROUTE}`, `POST ${LANE_APPROVALS_ROUTE}`, `POST ${LANE_RECEIPT_NUMBERS_ROUTE}`, `GET ${LANE_RECEIPT_NUMBERS_ROUTE}`, `POST ${LANE_HELD_BILLS_ROUTE}`, `GET ${LANE_HELD_BILLS_ROUTE}`, `POST ${LANE_HELD_BILLS_RECALL_ROUTE}`, `POST ${LANE_HELD_BILLS_ABANDON_ROUTE}`, `POST ${LANE_PAYMENTS_ROUTE}`, `GET ${LANE_PAYMENTS_ROUTE}`, `POST ${LANE_PAYMENTS_ANSWER_ROUTE}`, `POST ${LANE_PAYMENTS_RECOVER_ROUTE}`, `POST ${LANE_TILL_ACTIVITY_ROUTE}`, `POST ${LANE_BILL_COPIES_ROUTE}`, `POST ${LANE_LOYALTY_WALLET_ROUTE}`, `POST ${LANE_PERIPHERALS_ROUTE}`, `POST ${LANE_PHONE_BASKETS_RECALL_ROUTE}`, `POST ${LANE_QUEUE_BASKETS_RECALL_ROUTE}`].join(', ');
      send(res, 404, { error: `the lane socket serves: ${serves}` }, cors);
      return;
    }
    const isReturn = route === '/lane/returns';
    // A concession docket line (M27-FR-03): the till's partner-counter line, durable here first, then queued.
    const isTag = route === '/lane/concession-tags';
    const noun = isTag ? 'partner-counter line' : isReturn ? 'refund' : 'sale';

    // Server-side authorization, BEFORE the body is read or anything is written (RR-F01). A foreign
    // Origin or a non-JSON content type is refused here — CORS headers and the loopback bind are not
    // caller authorization. This is what stops a `text/plain` cross-origin write from mutating the
    // log and only being "blocked" after the durable record already exists.
    const authRefusal = laneCallRefusal(req.headers.origin, req.headers['content-type']);
    if (authRefusal !== undefined) {
      send(res, authRefusal.status, { committed: false, refusedBecause: 'unauthorized_request', detail: authRefusal.reason }, cors);
      req.resume(); // drain and discard the body; nothing here reads or persists it
      return;
    }

    const chunks: Buffer[] = [];
    let size = 0;
    let refused = false;

    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes && !refused) {
        refused = true;
        send(res, 413, { error: `${noun} payload too large` }, cors);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (refused) return;
      void (async () => {
        // Read the record's OWN identity field: a sale's is `id` (as `commitSale` shapes it); a
        // refund's is `returnId` (the shape `packages/returns` mints), tolerating a bare `id`. Read
        // the shape that exists, not a hoped-for one — that mismatch is a lane that cannot take money.
        let parsed: unknown;
        try {
          parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
        } catch {
          send(res, 400, refusal(noun), cors);
          return;
        }
        const id = isTag
          ? concessionTagIdOf(parsed)
          : isReturn
            ? returnIdOf(parsed)
            : ((parsed as { id?: string } | null)?.id);
        if (typeof id !== 'string' || id === '') {
          send(res, 400, refusal(noun), cors);
          return;
        }

        // LOYALTY (PF-09 step 2 · P-04): a sale may carry the mobile number the cashier keyed. It is swapped HERE for the
        // member code, before the seal and before the disk, so the number is never written anywhere; a code the till sent
        // itself is dropped — only this box makes one. A number that is not one, or a box with no loyalty, keeps no
        // member and the sale goes ahead (hard rule #1); the answer says which.
        let loyaltyNote: 'member_named' | 'number_not_valid' | 'loyalty_not_on_this_box' | 'guest_sales_only' | undefined;
        let deliveryPath: 'customer_app' | 'delivery_desk' | undefined;
        /** What a saved record's answer also says: the member note, and (OB-352) how a delivery bill gets its address. */
        const noted = <O extends { readonly committed: boolean }>(o: O): O => ({
          ...o, ...(loyaltyNote === undefined ? {} : { loyalty: loyaltyNote }), ...(deliveryPath === undefined || !o.committed ? {} : { deliveryPath }),
        });
        const guestOnly = input.guestSalesOnly?.() === true;
        if (!isTag && !isReturn && parsed !== null && typeof parsed === 'object') {
          const { customerMobile, customerRef: _tillSent, ...rest } = parsed as Record<string, unknown>;
          void _tillSent;
          let memberRef: string | undefined;
          if (typeof customerMobile === 'string' && customerMobile.trim() !== '') {
            // OB-252: a guest-only box keeps no customer — the number is dropped unread, and the answer says so.
            if (guestOnly) loyaltyNote = 'guest_sales_only';
            else if (input.memberCode === undefined) loyaltyNote = 'loyalty_not_on_this_box';
            else {
              memberRef = input.memberCode(customerMobile);
              loyaltyNote = memberRef === undefined ? 'number_not_valid' : 'member_named';
            }
          }
          parsed = { ...rest, ...(memberRef === undefined ? {} : { customerRef: memberRef }) };
          // OB-352: a bill marked for delivery — does its member have the app (this box's copy of the members says)? Then
          // the customer chooses the address and slot in the app; otherwise the till prints a delivery slip for the desk.
          const asked = (rest['delivery'] ?? null) as { requested?: unknown } | null;
          if (asked !== null && typeof asked === 'object' && asked.requested === true) {
            const td = typeof rest['tradingDay'] === 'string' ? rest['tradingDay'] : '';
            deliveryPath = memberRef !== undefined && input.loyalty?.availability(memberRef, td).appLinked === true ? 'customer_app' : 'delivery_desk';
          }
        }
        // OB-256 · OB-258: the MIRROR PILOT's tender, decided before anything else is spent — the same rule the till ran.
        if (!isTag && parsed !== null && typeof parsed === 'object') {
          const mirrorOn = input.mirrorPilot?.() === true;
          const r = parsed as Record<string, unknown>;
          const mirror = mirrorOn && !guestOnly
            ? { refusedBecause: 'mirror_needs_guest_sales_only' as const, laneMessage: PAID_ON_OLD_ERP_WORDS.needsGuestOnly }
            : isReturn
              ? refundTenderRefusal({ mirrorOn, refundTender: r['refundTender'], exchange: r['exchange'] })
              : saleTenderRefusal({ mirrorOn, totalMinor: typeof r['total'] === 'number' ? r['total'] : typeof r['totalMinor'] === 'number' ? r['totalMinor'] : Number.NaN, tenders: r['tenders'] });
          if (mirror !== undefined) {
            send(res, 200, { committed: false, refusedBecause: mirror.refusedBecause, laneMessage: mirror.laneMessage }, cors);
            return;
          }
          // OB-264: the old ERP's bill number — on every mirror sale, in its kept form; on no sale outside the mirror pilot.
          const oldBill = isReturn ? undefined : oldErpBillRefusal({ mirrorOn, value: r['oldErpBillNumber'] });
          if (oldBill !== undefined) {
            send(res, 200, { committed: false, refusedBecause: oldBill.refusedBecause, laneMessage: oldBill.laneMessage }, cors);
            return;
          }
          // OB-271: REAL TRADING — never with the mirror pilot; a sale's bill must be a complete tax invoice (the till's rule).
          if (input.realTrading?.() === true) {
            const legal = mirrorOn ? { refusedBecause: 'real_trading_and_mirror', laneMessage: REAL_TRADING_AND_MIRROR_BOX_WORDS }
              // A gift card's sale is not a supply of goods (GST falls on its redemption, A12): no tax invoice is made for it.
              : isReturn || isGiftCardSaleRecord(r) ? undefined : realTradingSaleRefusal(r, input.taxInvoice?.() ?? null, (id) => input.node.pack()?.snapshot.products.find((p) => p.productId === id)?.cess);
            if (legal !== undefined) {
              send(res, 200, { committed: false, refusedBecause: legal.refusedBecause, laneMessage: legal.laneMessage }, cors);
              return;
            }
          }
          // A receipted refund to "Paid on old system" stays within its bill: what the bill was paid that way, less every
          // refund already against it — judged from THIS box's own logs, never from numbers the till sent.
          if (isReturn && r['refundTender'] === PAID_ON_OLD_ERP && r['noReceipt'] !== true) {
            const originalId = typeof r['originalSaleId'] === 'string' && r['originalSaleId'] !== '' ? r['originalSaleId'] : undefined;
            const bill = originalId === undefined ? undefined : await input.node.lookupSale(originalId).catch(() => undefined);
            if (bill === undefined) {
              send(res, 200, { committed: false, refusedBecause: 'paid_on_old_erp_bill_not_here', laneMessage: PAID_ON_OLD_ERP_WORDS.billNotHere }, cors);
              return;
            }
            const room = paidOnOldErpRoom({
              totalMinor: bill.sale.totalMinor, tenders: bill.sale.tenders,
              priorRefundsMinor: bill.refunds.filter((x) => x.returnId !== id).reduce((n, x) => n + x.refundMinor, 0),
            });
            if (typeof r['refundMinor'] !== 'number' || r['refundMinor'] > room) {
              send(res, 200, { committed: false, refusedBecause: 'paid_on_old_erp_over_the_bill', laneMessage: PAID_ON_OLD_ERP_WORDS.overTheBill }, cors);
              return;
            }
          }
        }
        // A refund's customer (store credit is issued to them): a keyed mobile number becomes the member code HERE too, so
        // no phone number reaches the refund log either (PF-09 step 3 · P-04). Any other reference is carried as before.
        // OB-252: a guest-only box names no customer on a refund either — so no store credit, which is money on one.
        if (isReturn && guestOnly && parsed !== null && typeof parsed === 'object') {
          const r = parsed as Record<string, unknown>;
          const exchange = r['exchange'] !== null && typeof r['exchange'] === 'object' ? r['exchange'] as Record<string, unknown> : undefined;
          if (r['refundTender'] === 'store_credit' || exchange?.['balanceTender'] === 'store_credit'
            || (typeof r['customerMobile'] === 'string' && r['customerMobile'] !== '') || (typeof r['customerRef'] === 'string' && r['customerRef'] !== '')) {
            send(res, 200, { committed: false, refusedBecause: 'guest_sales_only', laneMessage: GUEST_ONLY_REFUND }, cors);
            return;
          }
        }
        if (isReturn && parsed !== null && typeof parsed === 'object' && input.memberCode !== undefined) {
          const { customerMobile, ...rest } = parsed as Record<string, unknown>;
          const keyed = typeof customerMobile === 'string' && customerMobile.trim() !== '' ? customerMobile
            : typeof rest['customerRef'] === 'string' && input.memberCode(rest['customerRef']) !== undefined ? rest['customerRef'] : undefined;
          const memberRef = keyed === undefined ? undefined : input.memberCode(keyed);
          parsed = { ...rest, ...(memberRef === undefined ? {} : { customerRef: memberRef }) };
          if (keyed !== undefined && memberRef === undefined) delete (parsed as Record<string, unknown>)['customerRef'];
        }
        // CARD DATA (C10 · hard rule #3 · NEW-3): a tender keeps a token reference, the last four digits and the network —
        // nothing else ever reaches this disk. The sale has happened (the card machine said yes, the customer is at the
        // counter), so refusing it would lose a real sale; instead the forbidden part is REMOVED here, before the seal and
        // before the disk, and the tender is marked with the field NAMES removed (never the values) for head office to raise
        // as critical. A mark the till sent itself is dropped first — only this box writes one. Deterministic, so a re-sent
        // sale is the same record.
        let cardDataRemoved: readonly TenderCardDataRemoval[] = [];
        if (!isTag && parsed !== null && typeof parsed === 'object') {
          const cleaned = cleanTenders(parsed as Record<string, unknown>, isReturn);
          parsed = cleaned.record;
          cardDataRemoved = cleaned.removed;
        }

        // A bill partly paid with POINTS (PF-09 step 3 · OB-34 "A"): its refund in money or credit is capped at the MONEY
        // SHARE of the goods coming back — the points share goes back to the member as points, at head office. Refunding
        // more would turn points into rupees. Checked before the disk, in the cashier's words.
        if (isReturn && parsed !== null && typeof parsed === 'object') {
          const r = parsed as Record<string, unknown>;
          const originalId = typeof r['originalSaleId'] === 'string' ? r['originalSaleId'] : undefined;
          const refundMinor = typeof r['refundMinor'] === 'number' ? r['refundMinor'] : 0;
          const bill = originalId === undefined ? undefined : await input.node.lookupSale(originalId).catch(() => undefined);
          if (bill !== undefined) {
            const prior = bill.refunds.filter((x) => x.returnId !== id).reduce((n, x) => n + x.refundMinor, 0);
            const lines = Array.isArray(r['lines']) ? (r['lines'] as unknown[]).flatMap((l) => {
              const o = l as { productId?: unknown; quantityMinor?: unknown } | null;
              return o !== null && typeof o === 'object' && typeof o.productId === 'string' && typeof o.quantityMinor === 'number' ? [{ productId: o.productId, quantityMinor: o.quantityMinor }] : [];
            }) : [];
            const returnedValueMinor = returnedValueAtOriginalPrices(bill.sale, [...bill.returns.filter((x) => x.returnId !== id).flatMap((x) => x.lines), ...lines]);
            // An EXCHANGE credits the returned goods in full against the replacement (no points come back on it), so it keeps
            // the coarse cap: the whole part not paid with points.
            const isExchange = r['exchange'] !== undefined && r['exchange'] !== null;
            const room = refundRoomOutsidePoints({ totalMinor: bill.sale.totalMinor, tenders: bill.sale.tenders, priorRefundsMinor: prior, ...(isExchange ? {} : { returnedValueMinor }) });
            if (room !== undefined && refundMinor > room) {
              send(res, 200, {
                committed: false, refusedBecause: 'refund_includes_points',
                laneMessage: `Part of this bill was paid with loyalty points, which cannot be given back as money — the member gets those points back instead. At most ₹${(room / 100).toFixed(2)} can be refunded here for these goods. Nothing was saved.`,
              }, cors);
              return;
            }
          }
        }

        // M13-FR-02 · M10-FR-04: a returned unit to be resold whose product THIS box's signed catalogue pack says is recalled
        // is held (quarantine), never put back for sale — the till's rule again, from the box's own pack. The refund stands.
        if (isReturn && parsed !== null && typeof parsed === 'object') {
          parsed = holdRecalledReturnLines(parsed as Record<string, unknown>, input.node.pack()?.snapshot.products ?? []).record;
        }

        // THE LAW, before anything else is spent (B6 · B14 · B19): a line the till must never sell is refused before the
        // disk, before a receipt number or a card attempt is used — the same gate the till ran, from this box's own pack.
        if (!isTag && !isReturn && input.tillRules !== undefined && parsed !== null && typeof parsed === 'object') {
          const legal = input.tillRules.check(parsed as Record<string, unknown>);
          if (!legal.ok) {
            send(res, 200, { committed: false, refusedBecause: legal.refusedBecause, productId: legal.productId, laneMessage: legal.laneMessage }, cors);
            return;
          }
        }

        // WHO rang it (ADR-0020 §5): a sale names its cashier, a refund the person processing it — and that person must be
        // the one signed in at this till. Refused BEFORE the disk; on success the box stamps who it verified and how.
        // (A partner-counter line is not money and is recorded by its own page; it is not gated here yet.)
        if (!isTag) {
          const named = isReturn ? (parsed as { processedBy?: unknown } | null)?.processedBy : (parsed as { cashierId?: unknown } | null)?.cashierId;
          const who = operatorRefusal(req, named);
          if (who !== undefined && !('verified' in who)) {
            send(res, 200, { committed: false, ...who }, cors);
            return;
          }
          // The stamp is the person and the way they signed in — never a clock reading: a till re-sending the SAME sale after
          // a lost reply must hash the same, or the box would call its own replay a conflict (GAP-SALE-IDEMPOTENCY-01).
          // Sealed over the fact as head office will read it — the same translation the sync agent sends (ADR-0023).
          if (who !== undefined) {
            const cloud = isReturn ? toCloudReturn(parsed) : undefined;
            const sale = isReturn ? undefined : toCloudSale(parsed, 0);
            parsed = {
              ...(parsed as Record<string, unknown>),
              operatorVerified: cloud !== undefined
                ? stampOf(who.verified, 'return', cloud.returnId, cloud.refundMinor)
                : stampOf(who.verified, 'sale', sale!.saleId, sale!.totalMinor),
            };
          }
          // A refund's manager approval (ADR-0021): needed by the shop's threshold, or named on the record, it must be one
          // THIS box issued for exactly this refund — spent here, once. The box writes the approver it verified.
          if (isReturn && who !== undefined && input.approvals !== undefined && input.operators !== undefined) {
            const approval = await input.approvals.checkReturn({ record: parsed, requestedBy: who.verified.userId, laneId: input.operators.laneId, returnId: id });
            if (!approval.ok) {
              send(res, 200, { committed: false, refusedBecause: approval.refusedBecause, laneMessage: approval.laneMessage }, cors);
              return;
            }
            if (approval.stamp !== undefined) {
              // The approval it issued and spent, sealed to this refund and its amount (ADR-0023).
              const refund = toCloudReturn(parsed);
              const laneId = input.operators.laneId;
              const seal = input.operators.seal?.({
                fact: 'approval', recordId: refund.returnId, laneId, userId: approval.stamp.approvedBy, via: 'approval',
                amountMinor: refund.refundMinor, approvalId: approval.stamp.approvalId,
              });
              parsed = {
                ...(parsed as Record<string, unknown>), approvedBy: approval.stamp.approvedBy,
                approvalVerified: { ...approval.stamp, laneId, ...(seal === undefined ? {} : { seal }) },
              };
            }
          }
        }

        // OB-301 (M15-FR-03): a staff member's own shopping — after the member is named and the cashier verified, before the
        // disk. The lane is this box's own, so a till cannot name itself the service desk.
        if (!isTag && !isReturn && input.staffPurchases !== undefined && parsed !== null && typeof parsed === 'object') {
          const r = parsed as Record<string, unknown>;
          const laneId = input.operators?.laneId ?? (typeof r['laneId'] === 'string' ? r['laneId'] : '');
          const staff = input.staffPurchases.check(r, laneId);
          if (!staff.ok) {
            send(res, 200, { committed: false, refusedBecause: staff.refusedBecause, refusals: staff.refusals, notSet: staff.notSet, laneMessage: staff.laneMessage, laneMessageTa: staff.laneMessageTa }, cors);
            return;
          }
        }

        // The bill's number (audit PF-04): one this box issued to this lane, not on another record. A sale carries it as
        // `receiptNumber` (the till's record calls it `number`), a refund as `number`. Checked before the disk; its use is noted once the record is there.
        let numberUse: UseCheck | undefined;
        // A gift card's sale is not a bill: it takes no bill number (its own id is its identity — OB-677).
        if (!isTag && !isGiftCardSaleRecord(parsed) && input.receiptNumbers !== undefined && input.operators !== undefined) {
          const r = (parsed ?? {}) as Record<string, unknown>;
          numberUse = input.receiptNumbers.checkUse({ laneId: input.operators.laneId, receiptNumber: isReturn ? r['number'] : (r['receiptNumber'] ?? r['number']), recordId: id, kind: isReturn ? 'return' : 'sale' });
          if (!numberUse.ok) {
            send(res, 200, { committed: false, refusedBecause: numberUse.refusedBecause, laneMessage: numberUse.laneMessage }, cors);
            return;
          }
        }
        // A sale paid by card or UPI (audit PF-06): each such tender names an attempt this box recorded as paid, for that
        // amount, on this till, used by no other sale. Checked before the disk; its use is noted once the sale is there.
        let tenderUse: TenderCheck | undefined;
        if (!isTag && !isReturn && input.payments !== undefined && input.operators !== undefined) {
          tenderUse = input.payments.checkTenders({ laneId: input.operators.laneId, saleId: id, tenders: ((parsed ?? {}) as Record<string, unknown>)['tenders'] });
          if (!tenderUse.ok) {
            send(res, 200, { committed: false, refusedBecause: tenderUse.refusedBecause, laneMessage: tenderUse.laneMessage }, cors);
            return;
          }
        }

        // A PARTNER COUNTER (PF-13): a new sale line for a counter whose agreement lapsed is stopped before the disk — before
        // money changes hands. A return or cancellation already happened and is always kept.
        if (isTag && input.concessionTrading !== undefined && parsed !== null && typeof parsed === 'object') {
          const counter = input.concessionTrading.check(parsed as Record<string, unknown>);
          if (!counter.ok) {
            send(res, 200, { committed: false, refusedBecause: counter.refusedBecause, blockedBy: counter.blockedBy, laneMessage: counter.laneMessage }, cors);
            return;
          }
        }

        // GIFT CARDS (W3 · D07-FR-04 · OB-677): a sale paying with a gift card, or selling one, is decided against this box's copy
        // of the cards — and saved — one at a time (the lock is held until this answer is sent), so two tills cannot spend the
        // same card's last rupees between the check and the disk. Offline, at most the owner's limit per till per card.
        const giftCardSale = !isTag && !isReturn && isGiftCardSaleRecord(parsed);
        const giftCardSpend = !isTag && !isReturn && Array.isArray((parsed as Record<string, unknown>)['tenders'])
          && ((parsed as Record<string, unknown>)['tenders'] as unknown[]).some((t) => t !== null && typeof t === 'object' && (t as Record<string, unknown>)['kind'] === 'gift_card');
        if ((giftCardSale || giftCardSpend) && input.vouchers === undefined) {
          send(res, 200, { committed: false, refusedBecause: 'gift_cards_not_on_this_box', laneMessage: 'This store computer cannot check gift cards, so none can be taken or sold here. Take another payment. Nothing was saved.' }, cors);
          return;
        }
        if (giftCardSale || giftCardSpend) {
          const vouchers = input.vouchers!;
          await new Promise<void>((acquired) => {
            void vouchers.serialise(() => new Promise<void>((release) => {
              res.once('finish', () => release());
              res.once('close', () => release());
              acquired();
            }));
          });
          const laneOfBox = input.operators?.laneId ?? (typeof (parsed as Record<string, unknown>)['laneId'] === 'string' ? (parsed as Record<string, string>)['laneId']! : '');
          const decided = giftCardSale ? vouchers.checkSale(parsed as Record<string, unknown>) : vouchers.checkTenders(parsed as Record<string, unknown>, laneOfBox);
          if (!decided.ok) {
            send(res, 200, { committed: false, refusedBecause: decided.refusedBecause, laneMessage: decided.laneMessage }, cors);
            return;
          }
          parsed = decided.record;
        }

        // POINTS AND STORE CREDIT (PF-09 step 3): a sale that spends a member's value is decided against this box's copy of
        // the balances — and saved — one at a time, so two tills cannot spend the same value between the check and the disk.
        const spends = !isTag && !isReturn && Array.isArray((parsed as Record<string, unknown>)['tenders'])
          && ((parsed as Record<string, unknown>)['tenders'] as unknown[]).some((t) => t !== null && typeof t === 'object' && (((t as Record<string, unknown>)['kind'] === 'loyalty_points') || (t as Record<string, unknown>)['kind'] === 'store_credit'));
        if (spends && guestOnly) {
          send(res, 200, { committed: false, refusedBecause: 'guest_sales_only', laneMessage: `${GUEST_ONLY_SALE} Nothing was saved — take another payment.` }, cors);
          return;
        }
        if (spends && input.loyalty === undefined) {
          send(res, 200, { committed: false, refusedBecause: 'loyalty_not_on_this_box', laneMessage: 'This store computer cannot check points or store credit, so they cannot be spent here. Take another payment. Nothing was saved.' }, cors);
          return;
        }
        if (spends) {
          const loyalty = input.loyalty!;
          try {
            await loyalty.serialise(async () => {
              const decided = loyalty.check(parsed as Record<string, unknown>);
              if (!decided.ok) {
                send(res, 200, { committed: false, refusedBecause: decided.refusedBecause, laneMessage: decided.laneMessage }, cors);
                return;
              }
              const outcome = await input.node.commit(id, JSON.stringify(decided.record));
              if (outcome.committed) {
                input.vouchers?.note(decided.record);
                loyalty.note(decided.spends);
                if (numberUse?.ok === true) await numberUse.record();
                if (tenderUse?.ok === true) await tenderUse.record();
              }
              send(res, 200, withCardNote(noted(outcome), cardDataRemoved), cors);
            });
          } catch (e) {
            send(res, 200, refusal(noun, e instanceof Error ? e.message : String(e)), cors);
          }
          return;
        }

        // OB-264: a sale carrying an old bill number is checked against every other sale that holds one — and written — one
        // at a time, so two tills cannot both key the same old bill between the check and the disk. Never silently doubled
        // (hard rule #10): a number another live sale this financial year holds is refused, in words, before the disk.
        const oldBillOf = !isTag && !isReturn ? (parsed as Record<string, unknown>)['oldErpBillNumber'] : undefined;
        if (typeof oldBillOf === 'string') {
          if (input.oldErpBills === undefined) {
            send(res, 200, { committed: false, refusedBecause: 'old_bill_not_checked', laneMessage: 'This store computer cannot check old bill numbers, so this mirror sale cannot be saved. Tell the owner. Nothing was saved.' }, cors);
            return;
          }
          const bills = input.oldErpBills;
          try {
            await bills.serialise(async () => {
              const tradingDay = (parsed as Record<string, unknown>)['tradingDay'];
              const repeated = bills.check({ saleId: id, oldErpBillNumber: oldBillOf, tradingDay: typeof tradingDay === 'string' ? tradingDay : '' });
              if (repeated !== undefined) {
                send(res, 200, { committed: false, refusedBecause: repeated.refusedBecause, laneMessage: repeated.laneMessage }, cors);
                return;
              }
              const outcome = await input.node.commit(id, JSON.stringify(parsed));
              if (outcome.committed) {
                input.vouchers?.note(parsed);
                bills.noteSale(parsed);
                if (numberUse?.ok === true) await numberUse.record();
                if (tenderUse?.ok === true) await tenderUse.record();
              }
              send(res, 200, withCardNote(noted(outcome), cardDataRemoved), cors);
            });
          } catch (e) {
            send(res, 200, refusal(noun, e instanceof Error ? e.message : String(e)), cors);
          }
          return;
        }

        try {
          // The whole of this server. `commit`/`commitReturn` writes to the disk, waits for the
          // fsync, and only then queues for the cloud — the order is the rule and it lives in the
          // edge, not here.
          const outcome = isTag
            ? await input.node.commitConcessionTag(id, JSON.stringify(parsed))
            : isReturn
              ? await input.node.commitReturn(id, JSON.stringify(parsed))
              : await input.node.commit(id, JSON.stringify(parsed));
          // OB-673 · OB-677: what the sale did to coupons and gift cards counts on this box from now on (a resend is one use).
          if (outcome.committed && !isTag && !isReturn) input.vouchers?.note(parsed);
          if (outcome.committed && numberUse?.ok === true) await numberUse.record();
          if (outcome.committed && tenderUse?.ok === true) await tenderUse.record();
          // OB-264: a refund counts against its sale's old bill number (a sale fully refunded no longer holds it).
          if (outcome.committed && isReturn) input.oldErpBills?.noteReturn(parsed);
          // 200 on a refusal too: the *request* was understood, and the answer is in the body. A
          // 5xx here would make a refused sale look like a broken lane, and the cashier needs to
          // know which it is — one means use another lane, the other means try again.
          send(res, 200, withCardNote(noted(outcome), cardDataRemoved), cors);
        } catch (e) {
          send(res, 200, refusal(noun, e instanceof Error ? e.message : String(e)), cors);
        }
      })();
    });
  };
  // Audit 27 Nov 2026 item 4: nothing one request does may end the store computer's process (the till sells through it).
  // A throw that escapes the handling above is answered 500 in words and said on stderr (P-08), never left to crash it.
  const server: Server = createServer((req, res) => {
    try { laneRequest(req, res); } catch (e) {
      process.stderr.write(`lane request ${req.method ?? '?'} could not be answered: ${e instanceof Error ? e.message : String(e)}\n`);
      req.resume();
      if (res.headersSent) { res.destroy(); return; }
      send(res, 500, { error: 'This request could not be answered because of a problem on this store computer. Try again, and tell the manager if it keeps happening.' });
    }
  });

  return new Promise((resolve) => {
    // The bind address IS the control. See the note at the top of this file.
    server.listen(input.port, LANE_HOST, () => {
      const address = server.address();
      resolve({
        port: typeof address === 'object' && address !== null ? address.port : input.port,
        // Stop accepting, then drop the connections still open. A browser keeps its sockets alive after the
        // page is done with them, and `close()` alone waits for those to go idle — on a busy tab that can be
        // longer than anyone waiting for the box to stop will accept (the e2e hook timed out on exactly this).
        stop: () => new Promise<void>((done) => { server.close(() => { done(); }); server.closeAllConnections(); }),
      });
    });
  });
}

/** Drop a tender's till-sent removal mark (only the store computer writes one), then remove card data and mark what went. */
function cleanTenderList(list: unknown): { readonly list: unknown; readonly removed: readonly TenderCardDataRemoval[] } {
  if (!Array.isArray(list)) return { list, removed: [] };
  const unmarked = list.map((t) => {
    if (t === null || typeof t !== 'object' || Array.isArray(t) || !('cardDataRemoved' in t)) return t;
    const { cardDataRemoved: _tillSent, ...rest } = t as Record<string, unknown>;
    void _tillSent;
    return rest;
  });
  const { tenders, removed } = withoutCardData(unmarked);
  if (removed.length === 0) return { list: unmarked, removed };
  const marked = tenders.map((t, i) => {
    const r = removed.find((x) => x.tender === i);
    return r === undefined || t === null || typeof t !== 'object' ? t : { ...(t as Record<string, unknown>), cardDataRemoved: { fields: r.fields } };
  });
  return { list: marked, removed };
}

/**
 * NEW-3 (C10 · hard rule #3): a sale's or refund's tenders as this box may keep them — and the exchange top-up tenders a
 * refund carries. Pure: the same record always gives the same answer.
 */
export function cleanTenders(record: Record<string, unknown>, isReturn: boolean): { readonly record: Record<string, unknown>; readonly removed: readonly TenderCardDataRemoval[] } {
  let out = record;
  let removed: readonly TenderCardDataRemoval[] = [];
  if (Array.isArray(record['tenders'])) {
    const t = cleanTenderList(record['tenders']);
    out = { ...out, tenders: t.list };
    removed = t.removed;
  }
  const exchange = record['exchange'];
  if (isReturn && exchange !== null && typeof exchange === 'object' && !Array.isArray(exchange) && Array.isArray((exchange as Record<string, unknown>)['topUpTenders'])) {
    const t = cleanTenderList((exchange as Record<string, unknown>)['topUpTenders']);
    out = { ...out, exchange: { ...(exchange as Record<string, unknown>), topUpTenders: t.list } };
    removed = [...removed, ...t.removed];
  }
  return { record: out, removed };
}

/** The lane's answer, with what was removed (by name) when anything was — so the screen can tell the manager. */
function withCardNote<T extends object>(answer: T, removed: readonly TenderCardDataRemoval[]): T | (T & { readonly cardDataRemoved: readonly TenderCardDataRemoval[]; readonly cardDataNotice: string }) {
  if (removed.length === 0) return answer;
  return {
    ...answer, cardDataRemoved: removed,
    cardDataNotice: 'Card details beyond the card token, the last four digits and the card network were sent with this payment. They were NOT kept. Tell the manager.',
  };
}
