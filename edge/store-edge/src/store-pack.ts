// What the store box was last told by the cloud — §31, P-02, P-08.
//
// The edge projects the day from its own log: it knows every sale rung at every lane because it
// wrote them. What it cannot know from its own log is everything the *rest of the business*
// decided — which products exist and what they cost, who is waiting on an approval, what is on
// today's checklist, which route the van is doing. Those arrive in a pack from cloud.
//
// ── The rule this file exists to hold ───────────────────────────────────────
//
// **A pack that never arrived is not an empty pack.** They look identical at a call site — both
// give you nothing — and they mean opposite things. "No approvals are waiting" is a fact about the
// business. "I have never been told about approvals" is a fact about this box, and the six screens
// already know the difference: the manager's day close refuses on the second and proceeds on the
// first.
//
// So every section is `Register<T>`: it is either **known**, with contents that may legitimately
// be empty, or **not known**, with the reason. There is no third state and no default. A section
// the cloud has never sent has never been sent, and that is what gets served.
//
// ── Why cost price is here and why it matters more than it looks ────────────
//
// A sale record carries what the customer paid. It cannot carry what the goods cost — that is a
// fact about the catalogue, not about the sale. So the owner's margin is only knowable where the
// pack has a cost price for every product in the basket.
//
// A product with no cost price therefore makes its sales **uncostable**, and an uncostable sale is
// excluded from the margin figures and counted, out loud, rather than costed at zero. Zero cost
// reports a 100% margin, which is a lie that reads as very good news.

/** A section of the pack: what the cloud said, or why this box does not know. */
import type { PackReceiptSeries } from './receipt-numbers';
/** OB-81: what head office says about the business's stores, for a till's bill numbers. */
export interface PackReceiptNumbering {
  readonly storesInBusiness: number;
  /** OB-85 · verifier r17: per lane, the highest `R-<lane>-` count head office banked for this store (one-store business only). */
  readonly boxSeriesBankedThrough?: Readonly<Record<string, number>>;
  /** OB-847: format A — this store's number, each till's lane code and the banked format-A ranges (unchecked, as sent). */
  readonly formatA?: unknown;
}
import type { SuspensionPolicy } from '../../../packages/suspended-sales/src/suspended-bill';
import type { MigrationFeed } from '../../sync-agent/src/migration-feed';
import type { IndentsFeed } from '../../sync-agent/src/indents-feed';
import type { AssignmentsFeed, AssignedSubstitutionAnswer } from '../../sync-agent/src/assignments-feed';
import type { PublishedTemplatesFeed, PublishedTemplate } from '../../sync-agent/src/published-templates';

export type Register<T> =
  | { readonly known: true; readonly value: T }
  | { readonly known: false; readonly why: string };

export function known<T>(value: T): Register<T> {
  return { known: true, value };
}

export function notKnown<T>(why: string): Register<T> {
  return { known: false, why };
}

/** Read a section, or fall back — used only where an absent section genuinely has no consequence. */
export function orElse<T>(register: Register<T>, fallback: T): T {
  return register.known ? register.value : fallback;
}

/** What the edge needs to know about a product to run a shop and report on it. */
export interface PackProduct {
  readonly productId: string;
  readonly name: string;
  readonly nameTa?: string;
  /** D01-FR-06 (round 8): the app's content from head office's product master — brand, descriptions, synonyms. */
  readonly brand?: string;
  readonly descriptionEn?: string;
  readonly descriptionTa?: string;
  readonly synonyms?: readonly string[];
  readonly categoryId: string;
  readonly unitPriceMinor: number;
  /**
   * What one unit cost us, in minor units.
   *
   * Optional in the type because a real catalogue export has gaps, and a type that forbade the gap
   * would only mean somebody filling it with a zero. Absent means **this product's sales cannot be
   * costed**, which is reported rather than assumed away.
   */
  readonly unitCostMinor?: number;
  readonly uom: string;
  readonly barcodes: readonly string[];
  readonly availableMinor: number;
  readonly ageRestricted?: boolean;
  /**
   * Tax rate in basis points, from the product's HSN / tax class.
   *
   * Absent means this product **cannot be priced safely at a lane** and is excluded from the
   * catalogue the till is given, counted rather than shipped at a guessed rate.
   */
  readonly taxBps?: number;
  /**
   * OB-271 · addendum A1: the item's HSN code, as head office's catalogue carries it — what a real-trading tax invoice
   * prints on the line. Absent means the till's bill for this item cannot be a tax invoice, and in real trading the sale is
   * refused by the A1 checker (never a guessed code). It changes nothing during the mirror pilot.
   */
  readonly hsnCode?: string;
  /** `active`, `clearance`, `discontinued`… Absent means the lane cannot judge it sellable. */
  readonly status?: string;
  /**
   * **Stops sale everywhere, honoured offline (M10-FR-04).**
   *
   * The lane's catalogue has refused a recall-blocked scan since it was written — *even offline*,
   * the loudest safety claim in this codebase. The flag had no field to arrive in, so it never
   * reached a till and the refusal was unreachable. This is that field.
   */
  readonly recallBlock?: boolean;
  /**
   * SF-08 · OB-139 "A" (R3): the batches the recall block comes from, as head office's store pack names them. A 2D code
   * carrying a different batch sells; a plain barcode still refuses the whole product. Absent = the whole product.
   */
  readonly blockedBatches?: readonly string[];
}

/** One person waiting on somebody else's decision, as the cloud routed it here. */
export interface PackApproval {
  readonly id: string;
  readonly subjectType: string;
  readonly subjectRef: string;
  readonly requestedBy: string;
  readonly branchId: string | null;
  readonly valueMinor: number | null;
}

/** An item on today's opening or closing checklist (D11-FR-01 / M25). */
export interface PackChecklistItem {
  readonly itemId: string;
  readonly description: string;
  readonly done: boolean;
  readonly blocking: boolean;
  readonly doneBy?: string;
}

/** The wave a picker has been assigned, as the cloud planned it. */
export interface PackWave {
  readonly waveId: string;
  readonly pickerId: string;
  readonly lines: readonly {
    readonly lineId: string;
    readonly orderRef: string;
    readonly productId: string;
    readonly description: string;
    readonly bin: string;
    readonly requiredQty: number;
    readonly uom: string;
    readonly unitPriceMinor: number;
    /** OB-687 · FUL-14: the order's substitution rule, as head office carried it (never on a hand-written wave). */
    readonly substitution?: 'ask_first' | 'never' | 'best_match';
  }[];
  /** OB-687: the owner's wait for a customer's answer (null: not set) — only on a wave head office assigned. */
  readonly substitutionWaitMinutes?: number | null;
  /** OB-687: head office's word on each swap put to a customer on this wave. */
  readonly substitutionAnswers?: readonly AssignedSubstitutionAnswer[];
}

/**
 * A route somebody wrote out by hand, when there is one.
 *
 * Kept because a shop must be able to override the planner — a dispatcher who knows the bridge is
 * shut needs to be able to say so, and software that cannot be overridden gets worked around
 * instead. When this is present it **wins**, and the box says which of the two the driver is
 * holding rather than leaving them to guess.
 */
export interface PackRoute {
  readonly routeId: string;
  readonly driverId: string;
  readonly stops: readonly {
    readonly stopId: string;
    readonly orderRef: string;
    readonly area: string;
    readonly codMinor: number;
    readonly costMinor?: number;
    readonly orderValueMinor?: number;
  }[];
  readonly contributionRule?: { readonly maxCostShareBps: number };
  /** WF-16 (driver): booked return collections — only ever from head office's assignments, never the hand-written file. */
  readonly collections?: readonly {
    readonly returnId: string;
    readonly orderRef: string;
    readonly area: string;
    readonly collectOn: string;
    readonly lines: readonly { readonly productId: string; readonly quantityMinor: number }[];
  }[];
}

/** Today's confirmed deliveries, for the box to plan into routes (M19-FR-03). */
export interface PackDelivery {
  readonly orderId: string;
  readonly slotId: string;
  readonly slotStartsAt: string;
  readonly slotEndsAt: string;
  /** Coarse area label. Never a full address record on a driver's phone (§31/§35). */
  readonly area: string;
  readonly location?: { readonly lat: number; readonly lon: number };
  readonly codMinor: number;
  readonly orderValueMinor?: number;
}

/** Who is driving today. */
export interface PackDriver {
  readonly driverId: string;
  readonly maxStops: number;
  readonly availableFrom: string;
  readonly availableUntil: string;
  /** Set when the van is off the road — the planner re-plans the day without them. */
  readonly unavailable?: boolean;
}

/** What the planner needs beyond the orders and the fleet. Per-tenant, all of it. */
export interface PackRoutingPolicy {
  readonly storeLocation: { readonly lat: number; readonly lon: number };
  readonly radiusMetres: number;
  readonly averageSpeedKmh: number;
  readonly serviceMinutesPerStop: number;
  readonly contributionRule?: { readonly maxCostShareBps: number };
  /**
   * Customer-facing delivery-slot policy (M20-FR-03), sharing the SAME `storeLocation` and
   * `radiusMetres` the driver dispatch uses — one commerce truth (§6.2), not a second copy. All
   * optional and provided together: when set, the customer app offers `deliverySlotsPerDay` equal
   * windows spanning `[deliveryWindowOpen, deliveryWindowClose]` local time (offset by
   * `deliveryUtcOffsetMinutes`) at `deliverySlotCapacity` orders each; when absent, the app offers
   * only the concrete slots the pack carried, or none — never an invented slot.
   */
  readonly deliverySlotsPerDay?: number;
  readonly deliveryWindowOpen?: string; // "HH:MM" local
  readonly deliveryWindowClose?: string; // "HH:MM" local
  readonly deliverySlotCapacity?: number;
  readonly deliveryUtcOffsetMinutes?: number;
}

/**
 * A purchase order this box has been told about (M06).
 *
 * Carried so the buyer's screen can compare an invoice against what was actually ordered. Without
 * it every invoiced line looks like something nobody ordered — which is a refusal, so it fails in
 * the safe direction, but it is a refusal for the wrong reason and the screen says which.
 */
export interface PackPurchaseOrder {
  readonly poId: string;
  readonly supplierId: string;
  readonly lines: readonly { readonly productId: string; readonly qty: number; readonly unitMinor: number }[];
}

/** Batch 15: one item at or below its reorder point, as head office counted its stock at this store. */
export interface PackLowStockItem {
  readonly productId: string;
  readonly name?: string;
  /** Stock on hand at this store (floor and back store), in the item's smallest step. */
  readonly onHandMinor: number;
  /** The reorder point in force (same smallest step). */
  readonly reorderPoint: number;
  readonly uom?: string;
}
/** Batch 15: the low-stock list head office sends (`lowStock`). */
export interface PackLowStock {
  /** How many items at this store have a reorder point set. */
  readonly levelsSet: number;
  readonly items: readonly PackLowStockItem[];
}
/** Batch 15: a supplier's name from head office's supplier master. */
export interface PackSupplierName {
  readonly supplierId: string;
  readonly name: string;
}

/** What actually arrived against a purchase order (M07). */
export interface PackReceipt {
  readonly poId: string;
  readonly lines: readonly { readonly productId: string; readonly qty: number }[];
}

/**
 * A supplier invoice already captured.
 *
 * Here so capturing the same invoice twice is **visible**. A second capture is not a duplicate
 * record to be tidied later; it is a supplier being owed the money twice.
 */
export interface PackSupplierInvoice {
  readonly invoiceId: string;
  readonly lines: readonly {
    readonly productId: string;
    readonly quantity: number;
    readonly unitPriceMinor: number;
    readonly lineTotalMinor: number;
  }[];
}

/**
 * A department, as this tenant defines it (M03-FR-01).
 *
 * The attributes and the regulated flags are **the tenant's own declaration**, never ours: which
 * fields a hypermarket in Tamil Nadu must record for its chilled aisle is a question about that
 * shop and its licences, and a product screen that answered it from a constant in this repository
 * would be wrong for every second tenant.
 */
export interface PackCategory {
  readonly categoryId: string;
  readonly name: string;
  /** U7 (OB-699 = B): the Tamil name head office holds for the category, when it holds one. */
  readonly nameTa?: string;
  readonly parentId: string | null;
  readonly attributes?: readonly {
    readonly key: string;
    readonly label: string;
    readonly type: 'text' | 'number' | 'boolean' | 'enum' | 'date';
    readonly required?: boolean;
    readonly allowed?: readonly string[];
  }[];
  readonly regulated?: readonly string[];
}

/**
 * The product MASTER record (M03) — a different, richer thing from the lane's catalogue slice.
 *
 * `PackProduct` above is what a till needs: a name, a price, some barcodes. This is what the person
 * maintaining the catalogue needs: the department, the HSN code, the effective-dated MRP, the
 * safety content the law asks of a regulated department. A box that only feeds tills never has to
 * carry this at all, and says so rather than serving a thin record as if it were the whole one.
 */
export interface PackMasterProduct {
  readonly productId: string;
  readonly tenantId: string;
  readonly sku: string;
  readonly name: string;
  readonly brand?: string;
  readonly manufacturer?: string;
  readonly primaryCategoryId: string | null;
  readonly parentProductId?: string | null;
  readonly baseUom: string;
  /** HSN / tax class code. Nothing publishes without one. */
  readonly taxClass: string | null;
  readonly mrpHistory?: readonly { readonly value: { readonly minor: number; readonly currency: 'INR' }; readonly effectiveFrom: string }[];
  readonly attributes?: Readonly<Record<string, string>>;
  readonly safety?: {
    readonly ingredients?: string;
    readonly allergens?: readonly string[];
    readonly countryOfOrigin?: string;
    readonly storageConditions?: string;
    readonly netQuantity?: string;
    readonly packerDetails?: string;
    readonly minimumAge?: number;
  };
  readonly lifecycle: 'draft' | 'new' | 'active' | 'clearance' | 'discontinued';
  readonly recallBlocked?: boolean;
}

/** A price entry the cloud has recorded — every one ever set, any status (M05-FR-01). */
export interface PackPriceEntry {
  readonly id: string;
  readonly productId: string;
  readonly scope: 'customer' | 'channel' | 'zone' | 'store';
  readonly scopeRef: string;
  readonly priceMinor: number;
  readonly effectiveFrom: string;
  readonly effectiveTo?: string | null;
  readonly status: 'draft' | 'active' | 'rolled_back';
  readonly version: number;
}

/** Who sets prices, who checks them, and the margin this tenant will not go below. */
export interface PackPricingPolicy {
  readonly userId: string;
  /** Who may approve a below-floor price or a margin-losing offer. Never the setter (§28). */
  readonly approvers: readonly string[];
  /** Minimum gross margin in basis points. Per-tenant policy, never a constant (M05-FR-02). */
  readonly marginFloorBps: number;
}

/**
 * Where something sits, in the order you walk past it (M04-FR-02).
 *
 * Every field is a **number** rather than a label like "A12", because "A10" sorts before "A9" as
 * text and a picker sent up and down an aisle twice never knows why. The label is for the sign on
 * the aisle; the numbers are what the route is built from.
 */
export interface PackShelfLocation {
  readonly storeId: string;
  readonly locationId: string;
  readonly aisle: number;
  readonly rack: number;
  readonly bay: number;
  readonly shelf: number;
  readonly position: number;
  readonly label?: string;
  readonly zone?: 'ambient' | 'chilled' | 'frozen' | 'secure';
}

/** Which product lives where, and how many fit (M04-FR-02). */
export interface PackShelfAssignment {
  readonly storeId: string;
  readonly productId: string;
  readonly locationId: string;
  readonly capacityMinor: number;
  /** Exactly one primary per product per store; extras are secondary displays. */
  readonly primary: boolean;
}

/**
 * How this store wants its shop walked.
 *
 * `zoneOrder` is the cold-chain decision, and it is **the store's**, not ours: which zones it has,
 * how far apart they are and how long a trolley of chilled goods may stand out are questions about
 * a particular shop and its licences. Absent, the walk is ordered by position only and every screen
 * says so rather than implying a cold chain that was never applied.
 */
export interface PackShelfPolicy {
  readonly zoneOrder?: readonly string[];
}

/**
 * Merchandising thresholds, both per-tenant and neither of them ours to guess.
 *
 * `refillAtBp` decides when a facing is worth walking to: refilling at 90% wastes the staff's day,
 * refilling at 0% means the customer already found the gap. `countStaleAfterMinutes` decides how
 * long a shelf count stays worth acting on — a shop that counts twice a day and one that counts on
 * Sundays need different numbers, and acting on a three-day-old reading wastes a walk.
 */
/**
 * Who runs the floor on this box's manager screen (Stage G slice 5c · §28 · hard rule #4).
 *
 * Absent means the box was not told, and the served manager screen then names nobody: it lists what is waiting
 * but refuses every decision, receipt, count and the day close, and says why. Before this the screen booted as a
 * user called `manager` in branch `store-1` with no approval limit — a shared identity nobody holds, deciding
 * §28 approvals under a name the audit trail could not attach to a person.
 */
export interface PackManagerPolicy {
  readonly userId: string;
  /** Maximum value this manager may approve alone, in minor units; null = no limit (the owner). Absent = null. */
  readonly approvalLimitMinor?: number | null;
}

/** When a figure stops being current, and when it stops being usable (§32). Per-tenant. */
export interface PackReportingPolicy {
  readonly laggingAfterMinutes: number;
  readonly staleAfterMinutes: number;
  /**
   * Who this box's reporting screen acts as, named in the shop's own role assignments.
   *
   * Optional on purpose. Absent means the box does not know who is looking, and the screen then
   * shows every report and **writes nothing out** — because the audit record of an export names
   * who took the data, and it is the only evidence of that afterwards. A default here would put a
   * name nobody holds into that record.
   */
  readonly userId?: string;
}

/** The desk's own limits — every one per-tenant, none of them a constant (M13 / M21). */
export interface PackServicePolicy {
  /** How many days after the sale a return may still be taken. */
  readonly returnWindowDays: number;
  /** Refund value at or above which a DIFFERENT person must approve (M13-FR-03, §28). */
  readonly approvalThresholdMinor: number;
  /** The ceiling on a return with no receipt, which always needs approval too (M13-FR-01). */
  readonly noReceiptCapMinor: number;
  /** What one agent may give away on a case alone; above it, a second signature (M21-FR-03). */
  readonly agentAuthorityMinor: number;
  /** The desk's absolute ceiling for compensation, whoever signs. */
  readonly compensationCapMinor: number;
  /** Who is on the desk. Absent means the box was not told, and nothing may be committed. */
  readonly userId?: string;
}

/** How this shop judges "near expiry". Per-tenant: bread and tinned goods are not one question. */
export interface PackExpiryPolicy {
  readonly nearExpiryDays: number;
  /** Who is on the quality/recall screen. Absent means nothing may be started or closed. */
  readonly userId?: string;
}

/** This shop's own chart-of-accounts headings and who closes its months (M23). */
export interface PackFinancePolicy {
  /** The month being worked on, e.g. "2026-07". */
  readonly period: string;
  readonly tradingDayCutoff: string;
  /**
   * Which journal references belong to which control total — per-tenant.
   *
   * Never a constant: one shop's chart of accounts is not another's, and a heading guessed here
   * would file a shop's takings where its accountant does not look for them.
   */
  readonly journalPrefixes: {
    readonly takings: string;
    readonly tax: string;
    readonly refunds: string;
  };
  /** Who is on the finance screen. Absent means nothing may be closed. */
  readonly userId?: string;
}

/**
 * Who is on the GST reconciliation screen, and what they may do there (API-09 · A20/A23).
 *
 * The permissions travel with the payload so the screen gates itself the SAME way the server does —
 * `finance.einvoice.read` to see the queue, `finance.einvoice.generate` to run a portal action. A
 * screen inventing its own permission set would be deciding, on its own authority, who may chase up
 * a stuck e-invoice.
 */
export interface PackGstReconciliationPolicy {
  /** Who is looking. Absent means the queue is read-only and says so. */
  readonly userId?: string;
  /** The permission codes this user holds — never defaulted; an absent grant denies. */
  readonly permissions: readonly string[];
}

/** Who is on the category-rules screen and what they may do (M03-FR-01·CAT-POLICY). */
export interface PackCategoryPolicyPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `catalogue.pack.read` to see the rules. Never defaulted. */
  readonly permissions: readonly string[];
}

/** Who is on the GST-returns screen and what they may do (owner directive item 3; M23). */
export interface PackGstReturnsPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `finance.gstr.read` to see the filing queue. Never defaulted. */
  readonly permissions: readonly string[];
}

/** Who is on the waste & write-off review screen and what they may do (M28-FR-01). */
export interface PackWastePolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `waste.view` to review losses. Never defaulted. */
  readonly permissions: readonly string[];
}

/** Who is on the shop-floor write-off CAPTURE screen and what they may do (M28-FR-01 · §28). The loss is
 *  RECORDED here (not just reviewed) through the governed `POST /v1/inventory/write-off/:id`, so this carries
 *  who is looking + what they hold now (`inventory.movement.append` to record) AND the tenant's material-loss
 *  threshold — the value at/above which evidence + a §28 approver are required. The cloud route re-checks the
 *  permission, re-sources the threshold and re-verifies the approver's authority, so this only shapes the UI. */
export interface PackWriteOffCapturePolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `inventory.movement.append` to record a loss. Never defaulted. */
  readonly permissions: readonly string[];
  /** The tenant's material-loss threshold in paise. Absent means the shop has set none, so the screen shows the
   *  engine default (`DEFAULT_WRITE_OFF_THRESHOLD_MINOR`) — the same line the server enforces, never a guess. */
  readonly materialThresholdMinor?: number;
}

/** Who is on the stock-count review screen and what they may do (M09-FR-04). */
export interface PackCountsPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `count.view` to review counts. Never defaulted. */
  readonly permissions: readonly string[];
}

/** Who is on the device fleet-manager screen and what they may do (M33-FR-02/04). The fleet itself is read
 *  from the cloud fleet-health call, not the pack; this is only who the box was told is looking. */
export interface PackFleetPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `platform.health.read` to see the fleet, `platform.device.manage`
   *  to register/block/retire a device. Never defaulted. */
  readonly permissions: readonly string[];
}

/** Who is on the products-to-publish review screen and what they may do (ADR-0013, M03-FR-01/03). The queue
 *  itself is the device-backed catalogue outbox, not the pack; this is only who the box was told is looking. */
export interface PackProductPublishReviewPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `catalogue.pack.publish` to deliver a queued publish. Never
   *  defaulted. The cloud publish route re-checks it on delivery, so this only shapes the review UI. */
  readonly permissions: readonly string[];
}

/** Who is on the Data Quality inbox screen and what they may do (A08 · API-13). The worklist itself is read
 *  live from the cloud, not the pack; this is only who the box was told is looking. */
export interface PackDataQualityPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `ai.proposal.read` to see the suggestions. Never defaulted. The
   *  cloud worklist route re-checks it, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the Operations inbox screen and what they may do (A06 · API-13). The recommendations are read
 *  live from the cloud (`GET /v1/ai/operations/worklist`), not the pack; this is only who the box was told is
 *  looking, so the shell can gate on `ai.proposal.read` before the live read. */
export interface PackOperationsInboxPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `ai.proposal.read` to see the recommendations. Never defaulted.
   *  The cloud worklist route re-checks it, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the loss-prevention investigations screen and what they may do (M15-FR-04). The open cases are
 *  read live from the cloud (`GET /v1/loss-prevention/cases`), not the pack; this is only who the box was told
 *  is looking, so the shell can gate on `lp.case.read` before the live read (and offer `lp.case.manage`). */
export interface PackLossPreventionPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `lp.case.read` to see the worklist, `lp.case.manage` to close a
   *  case. Never defaulted. The cloud routes re-check both, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the delivery-substitution exception inbox and what they may do (M19-FR-01 · Item 2). The exceptions
 *  are read live from the cloud (`GET /v1/orders/substitution-exceptions`), not the pack; this is only who the box
 *  was told is looking, so the shell can gate on `order.read` before the live read (and offer
 *  `order.exception.work`). */
export interface PackSubstitutionExceptionPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `order.read` to see the worklist, `order.exception.work` to claim /
   *  release / resolve. Never defaulted. The cloud routes re-check both, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the day-book screen and what they may do (M23-FR-01). The day is read live from the cloud
 *  (`GET /v1/finance/day-book/:tradingDay`), not the pack; this is only who the box was told is looking, so the
 *  shell can gate on `finance.period.read` before the live read (and offer `finance.journal.post`). */
export interface PackDayBookPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `finance.period.read` to see the day book, `finance.journal.post` to
   *  post a day. Never defaulted. The cloud routes re-check both, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the document-templates screen and what they may do (M01-FR-02). The register is read live from the
 *  cloud (`GET /v1/org/document-templates`), not the pack; this is only who the box was told is looking, so the
 *  shell can gate on `platform.setup.read` before the live read (and offer `platform.setup.write` acts). */
export interface PackDocumentTemplatePolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `platform.setup.read` to see the templates, `platform.setup.write` to
   *  draft / approve / publish. Never defaulted. The cloud routes re-check both (and §28), so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the refund-exceptions review screen and what they may do (M13-FR-01/03 · M17). The flagged refunds
 *  are read live from the cloud (`GET /v1/pos/return-governance-exceptions`), not the pack; this is only who the
 *  box was told is looking, so the shell can gate on `lp.case.read` before the live read. Read-only screen. */
export interface PackReturnGovernancePolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `lp.case.read` to see the exceptions. Never defaulted; the cloud
   *  route re-checks it, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the cash-office over/short sign-off screen and what they may do (M14-FR-02). The open over/shorts
 *  are read live from the cloud (`GET /v1/shifts/over-short`), not the pack; this is only who the box was told
 *  is looking, so the shell can gate on `till.shift.read` before the live read (and offer `till.overshort.review`
 *  to sign off). The reviewer's own id also lets the screen enforce §28 locally (a reviewer may not sign off a
 *  drawer they counted themselves) before any POST. */
export interface PackCashOfficePolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `till.shift.read` to see the over/shorts, `till.overshort.review`
   *  to sign one off. Never defaulted. The cloud route re-checks both, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the risk-acceptance / compliance-gates screen and what they may do (M34-FR-04). The blocked gates
 *  are read live from the cloud (`GET /v1/compliance/gates/blocked`), not the pack; this is only who the box was
 *  told is looking, so the shell can gate on `compliance.risk.read` before the live read (and offer
 *  `compliance.risk.manage` to accept a risk). The accepter's own id also names who is at the screen so the
 *  shell can surface when nobody is named (an acceptance carries the accepter's name). */
export interface PackRiskAcceptancePolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `compliance.risk.read` to see the blocked gates,
   *  `compliance.risk.manage` to accept a risk. Never defaulted. The cloud route re-checks both, so this only
   *  shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the day-reopen screen and what they may do (M14-FR-04 / §28). The locked days are read live from
 *  the cloud (`GET /v1/pos/day-close`), not the pack; this is only who the box was told is looking, so the shell
 *  can gate on `till.dayclose.read` before the live read (and offer `till.dayclose.approve` to reopen). The
 *  reopener's own id also lets the screen enforce §28 locally — the named approver must be a DIFFERENT person —
 *  before any POST. */
export interface PackDayReopenPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `till.dayclose.read` to see the locked days, `till.dayclose.approve`
   *  to reopen one. Never defaulted. The cloud route re-checks the approver's authority, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is looking at the READ-ONLY stock-health dashboard (M08) and whether they may read it. The figures
 *  themselves are read live from the cloud (`GET /v1/inventory/…`), not the pack; this is only who the box was
 *  told is looking, so the shell can gate on `inventory.availability.read` before the live read. Nothing here is
 *  written — the dashboard changes no stock. */
export interface PackStockHealthPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `inventory.availability.read` to see stock health. Never defaulted;
   *  the cloud routes re-check it, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Round 8: who is at the service desk (WF-17 · A05) or the assistant's drafts screen (A09 · A07) and what they hold.
 *  The cases, drafts, templates and summaries are read live from the cloud; the cloud re-checks every permission. */
export interface PackViewerOnlyPolicy {
  readonly userId?: string;
  readonly permissions: readonly string[];
}

/** Who is on the READ-ONLY stored-value oversight desk and whether they may read it (M17). Only who is looking
 *  and what they hold — `lp.case.read` for the loss/books feeds; the double-spend, liability and velocity
 *  figures are read live from the cloud, never shipped in the pack. Permissions shape the UI; the cloud
 *  re-checks them. Nothing here is written. */
export interface PackStoredValuePolicy {
  readonly userId?: string;
  readonly permissions: readonly string[];
}

/** Who is on the READ-ONLY integration-health desk and whether they may read it (M32-FR-04). Only who is looking
 *  and what they hold, so the shell can gate on `platform.health.read` before the live read; the adapter health
 *  picture is read live from the cloud (a GET), never shipped in the pack. Nothing here is written. */
export interface PackIntegrationHealthPolicy {
  readonly userId?: string;
  readonly permissions: readonly string[];
}

/** Who is on the READ-ONLY goods-receipt review screen and whether they may read it (M07). Only who is looking
 *  and what they hold, so the shell can gate on `inventory.availability.read` before the live read. Nothing here
 *  is written — capture is the handheld's; this screen only reviews the outcome. */
export interface PackGoodsReceiptPolicy {
  readonly userId?: string;
  readonly permissions: readonly string[];
}

/** Who is on the Suppliers screen and what they hold (M06-FR-01 · §28): `supplier.view` to read the list,
 *  `purchase.supplier.manage` to propose or update a supplier, `purchase.supplier.approve` to approve a proposed one.
 *  Only who is looking and what they hold — the list is read live from the cloud, and the cloud re-checks every
 *  authority and refuses the proposer as approver whatever this says. */
export interface PackSuppliersPolicy {
  readonly userId?: string;
  readonly permissions: readonly string[];
}

/** Who is on the Floor indents screen and what they hold (SP-8b · F08 · §28): `inventory.indent.read` to see the register,
 *  `inventory.indent.request` to raise, `inventory.indent.approve` to approve (never their own), `inventory.movement.append`
 *  to count an issue in. Only who is looking and what they hold — the register is read live; the cloud re-checks everything. */
export interface PackIndentsPolicy {
  readonly userId?: string;
  readonly permissions: readonly string[];
}

/** SP-8c: head office's open floor indents as the box last pulled them (`GET /v1/floor/indents?open=true`) — the register the
 *  warehouse handheld issues against (what the back store owes) and the Indents screen shows offline. Carried whole; the box
 *  interprets only the id, the state, the places and the owed lines. `asAt` is the cloud's clock — the screens' "as of". */
export interface PackFloorIndentLine {
  readonly productId: string;
  readonly uom?: string;
  readonly outstandingMinor?: number;
  readonly [k: string]: unknown;
}
export interface PackFloorIndent {
  readonly indentId: string;
  readonly state: string;
  readonly fromLocationId?: string;
  readonly toLocationId?: string;
  readonly requestedBy?: string;
  readonly totals?: { readonly lines?: readonly PackFloorIndentLine[]; readonly [k: string]: unknown };
  readonly [k: string]: unknown;
}
export interface PackFloorIndents {
  readonly asAt: string;
  readonly indents: readonly PackFloorIndent[];
  /** The box's clock when it took the register — absent on a pack-file section. */
  readonly receivedAt?: string;
}

/** One import template the box ships to the data import/export screen (M30-FR-01) — the store's configured
 *  loads. The full column spec travels because the validate/commit routes take the template in the body; there
 *  is no proprietary "list templates" route. */
export interface PackImportTemplate {
  readonly id: string;
  readonly domain: string;
  readonly label: string;
  /** True when the file carries an amount column and must reconcile to a declared control total. */
  readonly financial: boolean;
  readonly columns: readonly { readonly name: string; readonly type: string }[];
  readonly keyColumns: readonly string[];
}

/** Who is on the data import/export console and what they may do (M30-FR-01/02/03). The exportable domains and
 *  the export log are read live from the cloud (`GET /v1/export`, `GET /v1/exports`); the import templates are
 *  the store's configured loads, shipped here. Permissions shape the UI; the cloud routes re-check them. */
export interface PackDataIoPolicy {
  readonly userId?: string;
  /** `export.read` to export; `purchase.import.read` to validate; `purchase.import.record` to commit. */
  readonly permissions: readonly string[];
  readonly importTemplates: readonly PackImportTemplate[];
}

/** Who is on the Workforce guidance inbox screen and what they may do (A10 · API-13). The guidance itself is
 *  read live from the cloud (`GET /v1/ai/workforce/worklist`), not the pack; this is only who the box was told
 *  is looking, so the shell can gate on `ai.proposal.read` before the live read. */
export interface PackWorkforceInboxPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `ai.proposal.read` to see the guidance. Never defaulted. The cloud
   *  worklist route re-checks it, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the employee self-service (ESS) screen and what they may do (M25 · §7). The rota and payslip
 *  themselves are read live from the cloud (self-scoped), not the pack; this is only who the box was told is
 *  looking, so the shell can gate on `payroll.ess.self` before the live reads. */
export interface PackEssPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `payroll.ess.self` to use self-service. Never defaulted; the cloud
   *  reads re-check it, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the manager rostering screen and what they may do (M25-FR-01 · API-11). The roster gaps and the
 *  staff who can fill them are read live from the cloud (`GET /v1/hr/workforce/roster` + `/roster-gaps`), not
 *  the pack; this is only who the box was told is looking, so the shell can gate on `workforce.roster.read`
 *  (to see) and `workforce.roster.manage` (to assign) before the live reads. The cloud routes re-check both. */
export interface PackRosteringPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `workforce.roster.read` to see, `workforce.roster.manage` to
   *  assign. Never defaulted; the cloud routes re-check them, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the manager checklist screen and what they may do (M25-FR-02 · API-11). The day's checklists are
 *  read live from the cloud (`GET /v1/hr/workforce/checklists`), not the pack; this is only who the box was told
 *  is looking, so the shell can gate on `workforce.checklist.read` (to see) and `workforce.roster.manage` (to
 *  sign off) before the live read. The cloud routes re-check both. */
export interface PackChecklistPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `workforce.checklist.read` to see, `workforce.roster.manage` to
   *  sign off. Never defaulted; the cloud routes re-check them, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the production quality-release screen and what they may do (M11-FR-03 · API-04). The production runs
 *  (finished batches in quarantine) are read live from the cloud (`GET /v1/production/runs`), not the pack; this
 *  is only who the box was told is looking, so the shell can gate on `production.read` (to see) and
 *  `production.release` (to release for sale) before the live read. The cloud routes re-check both. */
export interface PackProductionPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `production.read` to see, `production.release` to release a batch
   *  for sale. Never defaulted; the cloud routes re-check them, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who is on the facilities maintenance & compliance screen and what they may do (M26-FR-03 · API-11). The
 *  overdue tasks (cleaning, pest, fire/electrical safety, statutory) are read live from the cloud
 *  (`GET /v1/facilities/overdue`), not the pack; this is only who the box was told is looking, so the shell can
 *  gate on `facilities.overdue.read` (to see) and `facilities.task.record` (to mark a check done) before the live
 *  read. The cloud routes re-check both. */
export interface PackFacilitiesPolicy {
  readonly userId?: string;
  /** The permission codes this user holds — `facilities.overdue.read` to see, `facilities.task.record` to mark a
   *  check done. Never defaulted; the cloud routes re-check them, so this only shapes the UI. */
  readonly permissions: readonly string[];
}

/** Who administers this shop, and the windows it judges accounts and devices by. */
export interface PackAdminPolicy {
  /** Days without a login after which an account is stale enough to review. Per-tenant. */
  readonly dormantAfterDays: number;
  /** Who is on the admin screen. Absent means nothing privileged may be done. */
  readonly userId?: string;
  /** The permission codes this person holds — `platform.support.grant` to decide outside access. **Never defaulted**:
   *  absent means the screen offers no decision (head office re-checks every one anyway). */
  readonly permissions?: readonly string[];
}

/** Who is at the AI control screen, and how long a draft stays fit to accept. All per-tenant. */
export interface PackAiPolicy {
  /**
   * Minutes after which a draft must be regenerated against fresh figures.
   *
   * Per-tenant on purpose: a shop that reprices weekly and one that reprices hourly do not agree
   * on when yesterday's reasoning stopped being reasoning.
   */
  readonly staleAfterMinutes: number;
  /** The month spend is summarised over, e.g. "2026-08". */
  readonly period: string;
  /**
   * The owner's own platform runtime ceiling in minor units (D3).
   *
   * **Absent means the owner has never agreed one**, and the screen shows no summary at all
   * rather than reporting every assistant comfortably inside a limit nobody set.
   */
  readonly platformCeilingMinor?: number;
  /** Who is on the AI screen. Absent means nothing may be stopped and nothing may be accepted. */
  readonly userId?: string;
}

/** Who is on the migration screen, and the thresholds this shop's cutover is judged by. */
export interface PackMigrationPolicy {
  readonly cutoverId: string;
  /**
   * Consecutive clean parallel-run days this shop requires before a cutover (§34.1).
   *
   * Per-tenant on purpose: three days is a sensible starting figure and it is not a rule of
   * nature, and a shop with a busier weekend may want its run to span one.
   */
  readonly requiredCleanDays: number;
  /**
   * Who ran the load.
   *
   * **Absent means nothing can be signed at all** (§28) — a signer who is also the loader is
   * checking their own work, and a separation that cannot be checked is not a separation.
   */
  readonly loadOperator?: string;
  /** Whether the cutover has been accepted, for the retirement assessment (MG-12). */
  readonly cutoverAccepted?: boolean;
  /** When the delta since the final extract was applied (MG-09). */
  readonly deltaAppliedAt?: string;
  /** When a rollback was **performed**. A designed one leaves this absent, deliberately. */
  readonly rollbackDemonstratedAt?: string;
  /** Who is on the night, with a role each. Absent means nobody has been asked. */
  readonly namedTeam?: readonly { readonly userId: string; readonly role: string }[];
  /** When the owner gave GO. */
  readonly ownerGoBy?: string;
  /** Assessments still open that could need the legacy records (MG-12). Absent is not nought. */
  readonly openAssessments?: number;
  /** Who is on the migration screen. Absent means nothing may be signed, decided or rolled back. */
  readonly userId?: string;
  /** MG-10: the ONE person the owner named to reconcile the parallel run daily (R-05) — from the cloud's written terms. */
  readonly dailyReconcilerUserId?: string;
  /**
   * OB-263 · MG-05: the pilot department — the department slice's (`{ categoryId, name }`), from head office's register once
   * the slice is applied (or the store pack file). The evening check keeps only its items. Absent: not known, nothing compared.
   */
  readonly pilotDepartment?: { readonly categoryId: string; readonly name: string; readonly loadId?: string };
}

/**
 * The cloud's migration register as this box last pulled it (Stage C3b) — when the cloud assembled it, when
 * the box received it, and the two registers the screen reads that have no section of their own.
 *
 * Absent means the box has never heard from the cloud about the migration: every migration section it holds
 * came from the store pack file, and the screen must say so rather than imply it is looking at the register.
 */
export interface PackMigrationFeed {
  /** The cloud's clock when the register was assembled — the screen's "as of" (P-08). */
  readonly generatedAt: string;
  /** The box's clock when it took the register. */
  readonly receivedAt: string;
  /** Relayed decisions the cloud could not accept (hard rule #10) — visible for a person to work. */
  readonly refusedDecisions?: readonly unknown[];
  /** Where the twelve-domain verification report stands (MG-05 / QG-07). */
  readonly verification?: Readonly<Record<string, unknown>>;
  /** MG-10: every parallel-run day signature on the cloud, and whether each still applies to the day's figures. */
  readonly parallelDaySignatures?: readonly unknown[];
  /** MG-11: the owner's rollback limits as head office holds them. Absent → not known (the check fails). */
  readonly rollbackLimits?: Readonly<Record<string, unknown>>;
  /** MG-11: the backup job's latest reports. Absent → not known (the check fails). */
  readonly backups?: readonly unknown[];
}

/**
 * The document templates IN FORCE, as this box last pulled them from the cloud (M01-FR-02 · §31).
 *
 * The lanes print with these — the receipt header (store name, GSTIN) and footer head office published, under
 * the version they were published as, so a bill printed with the cable out still says whose it is and can be
 * reprinted as it was. Absent means no published template has ever reached this box: the lanes print with the
 * pack defaults and the version stamp is simply absent — never a blank header, never an invented one (P-08).
 */
export interface PackDocumentTemplates {
  /** The cloud's clock when the set was assembled — "as of" (P-08). */
  readonly generatedAt: string;
  /** The box's clock when it took the set. */
  readonly receivedAt: string;
  /** One version in force per kind that has one. */
  readonly templates: readonly PublishedTemplate[];
}

export interface PackMerchandisingPolicy {
  readonly refillAtBp: number;
  readonly countStaleAfterMinutes: number;
  /** The role that picks up a refill task. A task with no owner is not a task (M25). */
  readonly refillRole: string;
  /** SP-8c-ii: who is at the merchandising screen and what they hold — the counter's name on every count the screen queues
   *  for head office. Absent → the Indents policy's person, if any; nobody → the screen refuses to save a count. */
  readonly userId?: string;
  readonly permissions?: readonly string[];
}

/**
 * The tolerances this tenant matches on, and who may check a buyer. All per-tenant.
 *
 * PA-06 part 3b (DF-3-c-3b): WHO buys is never the pack's word — the buying screen runs as the person who signed in
 * (`asSignedInPerson`), and with nobody signed in it names nobody and saves nothing. A `buyerId` an older pack still
 * carries is read and ignored.
 */
export interface PackBuyingPolicy {
  /** @deprecated ignored: the buyer is the signed-in person. */
  readonly buyerId?: string;
  /**
   * Who may approve a capture or an order.
   *
   * The buyer must not be in this list (§28), and the box strips them out rather than trusting the
   * screen to. A separation of duties enforced only by the list somebody was shown is not enforced.
   */
  readonly approvers: readonly string[];
  /** Quantity tolerance for the three-way match, in basis points. */
  readonly quantityToleranceBps: number;
  /** Price tolerance for the three-way match, in basis points. */
  readonly priceToleranceBps: number;
  /** A difference below this is not worth a person's time. */
  readonly immaterialMinor: number;
}

/** A delivery or collection window the customer app may offer. */
export interface PackSlot {
  readonly slotId: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly capacity: number;
  readonly booked: number;
  readonly kind: 'delivery' | 'pickup';
}

/** Thresholds and policies, all per-tenant and none of them constants in this codebase. */
export interface PackPolicies {
  readonly storeId: string;
  readonly branchId: string | null;
  readonly branchName: string;
  /** Batch 15: the store's town or city from store setup (`store.town`), shown under its name in the menu. Absent: not set. */
  readonly branchTown?: string;
  /** Where the trading day ends, "HH:MM" local (M01-FR-02). */
  readonly tradingDayCutoff: string;
  /**
   * The IANA time zone the shop's clocks keep (head office's `locale.time_zone`, M01-FR-02 · re-audit R1a). The box dates
   * every bill, shift, cash movement and day close by it — never by the machine's own zone. Absent (an older pack): the
   * shop default, Asia/Kolkata, and the box says so.
   */
  readonly timeZone?: string;
  /** Seconds after which the owner's figures count as stale. */
  readonly staleAfterSeconds: number;
  /** Variance value at/above which a stock count needs a second approver (§28). */
  readonly countApprovalThresholdMinor: number;
  /** |over/short| at or above which a driver's cash handover needs the cash office. */
  readonly handoverToleranceMinor: number;
  /**
   * OB-676 (owner, 2 Nov 2026): who confirmed `handoverToleranceMinor` and when. Absent → the owner has NOT confirmed the
   * figure: the box and the driver's phone keep working on it and say "not confirmed" wherever a cash difference shows.
   */
  readonly handoverToleranceConfirmed?: { readonly by: string; readonly at: string; readonly version: number };
  /**
   * |over/short| at or above which a TILL's shift close is material — needs a reason and is raised for the cash office
   * (M14-FR-02, SP-4c). Optional: a pack that names none makes the box apply its default AND say so on every close
   * (`toleranceKnown: false`), never a silent constant.
   */
  readonly cashVarianceToleranceMinor?: number;
  /** Days the shop has to answer a data-subject request (PRV). */
  readonly privacySlaDays: number;
  readonly warehouseId: string;
  /**
   * OB-252 (owner, 20 Oct 2026, "Guest sales only"): `true` → this store's tills take no customer mobile number and no
   * loyalty during the pilot. Optional: absent is off (the box's own `EDGE_GUEST_SALES_ONLY=1` can also turn it on).
   */
  readonly guestSalesOnly?: boolean;
  /**
   * OB-972 (owner, 11 Dec 2026, "menu A"): `true` → the "Simple shop" switch is on — every menu this box draws leaves out the
   * fixed list of screens a single shop does not use (apps/web-erp/src/navigation.ts `SIMPLE_SHOP_HIDDEN`). Absent is off.
   */
  readonly simpleShop?: boolean;
  /**
   * OB-256 · OB-258 (owner, 20 Oct 2026): `true` → this store's tills are in the MIRROR PILOT — every sale and refund is
   * recorded as "Paid on old system", and nothing else. Optional: absent is off (the box's own `EDGE_MIRROR_PILOT=1` can
   * also turn it on). Needs guest sales only on too.
   */
  readonly mirrorPilot?: boolean;
  /**
   * OB-271 (owner, 21 Oct 2026): `true` → this store's tills are in REAL TRADING — each bill is the legal GST tax invoice.
   * Optional: absent is off (the box's own `EDGE_REAL_TRADING=1` can also turn it on). Never with `mirrorPilot`.
   */
  readonly realTrading?: boolean;
  /**
   * OB-271 · CGST Rule 46(a): the shop's legal identity as its tax invoice prints it — the legal name and GSTIN from head
   * office's GST registration (OB-257 `shop`) and the store's address. Optional: absent → a real-trading sale is refused
   * (the bill would not be a tax invoice), and the till says what is missing.
   */
  readonly taxInvoice?: { readonly legalName: string; readonly gstin: string; readonly placeOfBusiness: readonly string[] };
  /**
   * B10 (FSSAI): the store's current food licence from head office's compliance register — its number is printed on every
   * bill, while `validUntil` (YYYY-MM-DD) has not passed by the till's own clock. Absent → no number is printed.
   */
  readonly fssaiLicence?: { readonly number: string; readonly validUntil?: string };
  /**
   * A22 (OB-326, switched off): the B2C dynamic QR — sent only when the shop switched it on, with the UPI ID, bank account
   * number and IFSC it has given (a missing one is absent, and the till then prints no QR and says which is not set).
   */
  readonly b2cDynamicQr?: { readonly on: boolean; readonly upiId?: string; readonly bankAccountNo?: string; readonly bankIfsc?: string };
  /**
   * OB-348 (B17): the shop's state, an ISO 3166-2:IN code (TN for Tamil Nadu), from store setup (owner-approved). The till and
   * this box judge liquor by its rule. Absent → "not set" (liquor refused, and said so).
   */
  readonly shopState?: string;
  /**
   * OB-299 (M12-FR-02): the catalogue product whose signed price is the till's delivery-fee line (₹0 allowed). Absent →
   * "not set": the till refuses to mark a bill for delivery and says the owner has not set the fee.
   */
  readonly tillDeliveryFeeProductId?: string;
}

/** A storage bin the warehouse handheld can put stock into (M09 / OA-9). */
export interface PackWarehouseBin {
  readonly binId: string;
  readonly storeId: string;
  readonly locationId?: string;
  /** Units this bin holds. Zero means "not a storage bin" and is refused at put-away. */
  readonly capacityMinor: number;
  /** A pickable bin feeds the shop floor or an order; bad stock is kept out of it. */
  readonly pickable: boolean;
  readonly zone?: 'ambient' | 'chilled' | 'frozen' | 'secure' | 'quarantine';
}

/** Goods received and awaiting put-away — the handheld's worklist, per product+batch. */
export interface PackWarehouseGoodsIn {
  readonly productId: string;
  readonly batchId: string | null;
  readonly quantityMinor: number;
  readonly uom: string;
  /** The condition the stock is in (a `StockState`; kept as a string to stay dependency-free). */
  readonly state: string;
  /** The batch's expiry, so put-away can keep expired stock out of a pickable bin. */
  readonly expiry: string | null;
  readonly recalled?: boolean;
}

/** Which barcode identifies which product, and at what pack level — for scanning at goods-in. */
export interface PackWarehouseBarcode {
  readonly barcode: string;
  readonly productId: string;
  readonly level: string;
}

/** What is on order, as the receiver sees it — so an over-delivery or an off-order item is caught. */
export interface PackWarehouseOrdered {
  readonly productId: string;
  readonly quantityMinor: number;
  readonly unitCostMinor: number;
  readonly currency: string;
}

/**
 * One order line the handheld must pick from the racking (M09-FR-01 pick · inventory-warehouse.md). The pick
 * list says WHICH bin the stock is in; the worker's scan proves they are at it — a different bin is different
 * stock, so the handheld refuses it rather than picking from wherever the item happened to be found.
 */
export interface PackWarehousePickLine {
  readonly lineId: string;
  /** The order or replenishment this line belongs to — what the movement's reason names. */
  readonly orderRef: string;
  readonly productId: string;
  readonly batchId?: string | null;
  readonly binId: string;
  readonly quantityMinor: number;
  readonly uom: string;
}

/** A pending warehouse approval the supervisor may decide (§28) — a stock-adjustment, count variance,
 *  or over-delivery raised by the floor. The maker is `requestedBy`; the supervisor cannot be them. */
export interface PackWarehouseApproval {
  readonly id: string;
  readonly subjectType: string;
  readonly subjectRef: string;
  readonly requestedBy: string;
  readonly branchId?: string | null;
  readonly valueMinor?: number;
  readonly currency?: string;
}

/** Who the supervisor is, for the maker-checker check: their id, branch scope and approval limit. */
export interface PackWarehouseSupervisor {
  readonly userId: string;
  readonly branchScope: readonly string[] | 'all';
  readonly authorityLimitMinor?: number;
  readonly currency?: string;
}

/** OB-37: one delivery this store is waiting for — an issued order naming this store, with what is still to arrive. */
export interface PackOpenDelivery {
  readonly poId: string;
  readonly number: string;
  readonly supplierId: string;
  /** Fix batch 5 · D-033: the supplier's name from head office's supplier master (absent = no master record). */
  readonly supplierName?: string;
  readonly deliverToLocationId: string;
  /** The goods-receipt id this delivery is received under (head office's next one for the order). */
  readonly grnId: string;
  readonly ordered: readonly PackWarehouseOrdered[];
  /** OB-288 P3 (M07-FR-01): the supplier's advance ship notice a buyer accepted for this order, when there is one. */
  readonly asn?: { readonly asnId: string; readonly expectedAt: string; readonly lines: readonly { readonly productId: string; readonly quantityMinor: number; readonly uom: string }[] };
}

/**
 * R3 D-11 (OB-141 "A"): one vendor's route sheet for this store — what that van brings to the door when it comes with no
 * purchase order — as head office keeps it (`POST /v1/inventory/dsd-routes/:routeId`, its latest version). Served so the
 * door check-in on the phone can be judged against it offline; head office re-judges the check-in against its own copy.
 */
export interface PackDsdRoute {
  readonly routeId: string;
  readonly supplierId: string;
  /** The place the sheet is for (this store, or its back store) — the check-in is made against that place. */
  readonly storeId: string;
  readonly version: number;
  readonly lines: readonly { readonly productId: string; readonly expectedMinor: number; readonly unitCostMinor?: number; readonly uom?: string }[];
}

/**
 * The warehouse work the cloud assigned this box (M09 / OA-9) — the bins, the catalogue for
 * scanning, what is on order, what is awaiting put-away and what is under recall. The offline
 * Warehouse PWA boots on exactly this; the same authoritative rules decide every scan.
 */
export interface PackWarehouse {
  readonly assignmentId: string;
  readonly workerId: string;
  readonly storeId: string;
  readonly bins: readonly PackWarehouseBin[];
  /** Current bin contents, per `binId|productId|batchId` — for supervisory stock visibility & occupancy. */
  readonly contents?: Readonly<Record<string, number>>;
  readonly goodsIn?: readonly PackWarehouseGoodsIn[];
  readonly barcodes?: readonly PackWarehouseBarcode[];
  readonly ordered?: readonly PackWarehouseOrdered[];
  /** OB-37: every delivery this store is waiting for; the receiver chooses one on the phone (with one, it is preset). */
  readonly openDeliveries?: readonly PackOpenDelivery[];
  /** R3 D-11: the vendors' route sheets head office keeps for this store; absent = head office sent none (not "no routes"). */
  readonly dsdRoutes?: readonly PackDsdRoute[];
  readonly grnId?: string;
  /** SP-6b: the purchase order the delivery is against — named on the handheld's "delivery complete" so head office folds the GRN into it. */
  readonly poId?: string;
  readonly recalledProductIds?: readonly string[];
  readonly recalledBatchIds?: readonly string[];
  /** Order lines to pick from the racking, each naming its bin (M09-FR-01 pick). Absent = no pick work sent. */
  readonly pickLines?: readonly PackWarehousePickLine[];
  /** Pending §28 approvals the supervisor may decide, and who the supervisor is. */
  readonly approvals?: readonly PackWarehouseApproval[];
  readonly supervisor?: PackWarehouseSupervisor;
}

/**
 * Everything the cloud last told this box.
 *
 * Every field is a `Register`, including the ones that would be convenient to default. The
 * convenience is exactly the problem: a default is how "we were never told" becomes "there is
 * nothing", silently, at the one moment somebody is deciding whether to lock a trading day.
 */
export interface StorePack {
  /** When this pack reached the box. Null means no pack has ever arrived. */
  readonly receivedAt: string | null;
  readonly version: number;
  readonly policies: Register<PackPolicies>;
  readonly products: Register<readonly PackProduct[]>;
  readonly approvals: Register<readonly PackApproval[]>;
  readonly checklist: Register<readonly PackChecklistItem[]>;
  readonly wave: Register<PackWave | null>;
  /** A hand-written route, when a dispatcher has overridden the planner. */
  readonly route: Register<PackRoute | null>;
  /** Today's confirmed deliveries, for this box to plan (M19-FR-03). */
  readonly deliveries: Register<readonly PackDelivery[]>;
  readonly drivers: Register<readonly PackDriver[]>;
  readonly routingPolicy: Register<PackRoutingPolicy>;
  readonly slots: Register<readonly PackSlot[]>;
  /** What is on order (M06) — the buyer's side of the three-way match. */
  readonly purchaseOrders: Register<readonly PackPurchaseOrder[]>;
  /** What arrived against those orders (M07). */
  readonly receipts: Register<readonly PackReceipt[]>;
  /** Supplier invoices already captured, so a second capture of one is refused (M07-FR-04). */
  readonly supplierInvoices: Register<readonly PackSupplierInvoice[]>;
  /** Who buys, who checks them, and this tenant's match tolerances (§28). */
  readonly buyingPolicy: Register<PackBuyingPolicy>;
  /** The tenant's own department hierarchy (M03-FR-01). Without it nothing can be scored. */
  readonly categories: Register<readonly PackCategory[]>;
  /** The full master records (M03) — richer than the lane's slice, and not every box holds them. */
  readonly productMaster: Register<readonly PackMasterProduct[]>;
  /** Every price ever set, any status — the append-only history (M05-FR-01). */
  readonly priceEntries: Register<readonly PackPriceEntry[]>;
  /** Who prices, who approves, and the margin floor (M05-FR-02, §28). */
  readonly pricingPolicy: Register<PackPricingPolicy>;
  /** The shop's physical shelf addresses — what sequences the picker's walk (M04-FR-02). */
  readonly shelfLocations: Register<readonly PackShelfLocation[]>;
  /** Which product lives on which shelf, and how many fit. */
  readonly shelfAssignments: Register<readonly PackShelfAssignment[]>;
  /** How this store wants its shop walked — the cold-chain order is the store's decision. */
  readonly shelfPolicy: Register<PackShelfPolicy>;
  /** What should be on each shelf (M04-FR-03). Absent means this store has never published one. */
  readonly planogram: Register<unknown | null>;
  /** Every shelf count ever taken — append-only, a recount is a new observation. */
  readonly shelfCounts: Register<readonly unknown[]>;
  /** What the stockroom holds, per product — the difference between a task and a wish. */
  readonly backstock: Register<Readonly<Record<string, number>>>;
  /** The range, as effective-dated decisions (M04-FR-01). */
  readonly assortment: Register<readonly unknown[]>;
  /** The floor in named areas with their square footage (M04-FR-04). */
  readonly spaceAreas: Register<readonly unknown[]>;
  /** Sales and margin per area, in minor units. Absent for an area means it cannot be ranked. */
  readonly salesByAreaMinor: Register<Readonly<Record<string, number>>>;
  readonly marginByAreaMinor: Register<Readonly<Record<string, number>>>;
  /** Supplier display-space contracts, what finance received, and what is still on the floor. */
  readonly displayContracts: Register<readonly unknown[]>;
  readonly fundingReceivedMinor: Register<Readonly<Record<string, number>>>;
  readonly stillOccupying: Register<readonly string[]>;
  /** Merchandising thresholds — the refill level and how long a count stays actionable. */
  readonly merchandisingPolicy: Register<PackMerchandisingPolicy>;
  /**
   * What this shop actually records (D13).
   *
   * The gaps are the point: a report whose fact is absent here **refuses by name** rather than
   * running and coming back as zero. Absent altogether means the box can run nothing at all and
   * says so for each report, which is honest for a shop that has just been switched on.
   */
  readonly reportingRecords: Register<readonly string[]>;
  /** The shop's own roles and who holds them, so an export runs the SAME default-deny check. */
  readonly roles: Register<readonly unknown[]>;
  readonly roleAssignments: Register<readonly unknown[]>;
  /** The people head office named for this store — `{ userId, displayName, roleId }` — so a screen can say a NAME, never an id (OB-16). */
  readonly people: Register<readonly unknown[]>;
  /** Reporting freshness thresholds (§32), per-tenant. */
  readonly reportingPolicy: Register<PackReportingPolicy>;
  /** Who runs the manager screen on this box (Stage G slice 5c). */
  readonly managerPolicy: Register<PackManagerPolicy>;
  /**
   * What the desk needs to take goods back (M13) and run its cases (M21).
   *
   * `returnHistory` is the returns the CLOUD knows about — another branch's, or ones taken before
   * this box was installed. It is merged with the box's own durable return log, never replaced by
   * it: the cloud alone leaves the at-most-once guard blind exactly when the line is down, and the
   * box alone cannot see a return taken at the other shop.
   */
  readonly returnHistory: Register<readonly unknown[]>;
  /** Open and recent service cases (M21-FR-03). */
  readonly serviceCases: Register<readonly unknown[]>;
  /** Satisfaction responses, reported WITH their response rate and never as a bare average. */
  readonly satisfaction: Register<readonly unknown[]>;
  /** The desk's own SLA targets. Absent means this shop has never agreed any (M21-FR-04). */
  readonly slaPolicy: Register<unknown>;
  /** Return windows, refund thresholds and compensation limits — all per-tenant. */
  readonly servicePolicy: Register<PackServicePolicy>;
  /**
   * Each till's reserved receipt-number range, as head office published it (M01-FR-02 · audit PF-04). The box issues a
   * lane's numbers from its range; a lane with none here draws from the box's own sequence and says so.
   */
  readonly receiptSeries: Register<readonly PackReceiptSeries[]>;
  /**
   * OB-81 "A": how many stores head office says the business has. A lane with no published range keeps the box's own
   * `R-<lane>-` numbering only while this is one; with more, the box numbers under its store-qualified default. Optional
   * (a pack from before OB-81, or a file, does not carry it: the box then treats the business as one store).
   */
  readonly receiptNumbering?: Register<PackReceiptNumbering>;
  /**
   * How this shop holds baskets at the till (M12-FR-02 · audit PF-05): whether another till may recall a held basket, the
   * price window after which a recalled basket must be re-priced, how many a till may hold. Absent → the tested defaults
   * (only the till that held it; four hours; ten).
   */
  readonly suspensionPolicy: Register<SuspensionPolicy>;
  /**
   * Every batch this box knows of, with its expiry (M10-FR-01).
   *
   * Absent means the shop does not track batches at all, and the screen says exactly that rather
   * than showing an empty expiry list — which reads as *nothing is going out of date*.
   */
  readonly batches: Register<readonly unknown[]>;
  /** Recalls already started, so one is never started twice and closure is auditable (M10-FR-04). */
  readonly recalls: Register<readonly unknown[]>;
  /**
   * Round A: how many of this store's batches on hand have NO expiry on record at head office — they cannot go on an expiry
   * list, so the page counts them rather than leaving them out silently (P-08). Absent: none (or not told).
   */
  readonly batchesWithoutExpiry?: Register<number>;
  /**
   * U7 · OB-727 (owner, in writing: B): the disputed (rejected) supplier claims still open company-wide, and of those how
   * many are past the shop day they were raised on — head office's own register (Supplier claims page). Counts only, no
   * build time inside. Absent: the box was not told, and the Today page says so (never a zero).
   */
  readonly supplierClaimDisputes?: Register<{ readonly open: number; readonly overdue: number }>;
  /** The near-expiry window and who is on the desk. Per-tenant. */
  readonly expiryPolicy: Register<PackExpiryPolicy>;
  /**
   * What the accounts actually received for the period, in whatever state each posting reached.
   *
   * **Absent means the box has never been told**, which is not the same as the accounts having
   * received nothing — and a control total whose posted side is a substituted nought would
   * disagree with the ledger by the whole month's takings, which is at least loud.
   */
  readonly tallyPostings: Register<readonly unknown[]>;
  /** What the shop's own record says it took in the period — the ledger side of every total. */
  readonly financeLedger: Register<unknown>;
  /** Whether the period is already closed, and by whom. */
  readonly periodState: Register<unknown>;
  /** The shop's own chart-of-accounts headings and the month being worked on. */
  readonly financePolicy: Register<PackFinancePolicy>;
  /**
   * The last-synced GST reconciliation queue (e-invoices + e-way bills), as rows the screen renders.
   *
   * **Absent means the box has never been told**, which the screen shows as its sample stand-in — not
   * an empty queue, which would read as "every document is settled" (P-08).
   */
  readonly gstReconciliationQueue: Register<readonly unknown[]>;
  /** Who is on the GST reconciliation screen and what they may do there. */
  readonly gstReconciliationPolicy: Register<PackGstReconciliationPolicy>;
  /** The categories and their effective-dated policy histories, for the category-rules screen. */
  readonly categoryPolicyCategories: Register<readonly unknown[]>;
  /** Who is on the category-rules screen and what they may do there. */
  readonly categoryPolicyPolicy: Register<PackCategoryPolicyPolicy>;
  /**
   * Every GSTR-1 filing period folded to its current submission state, for the GST-returns screen.
   *
   * **Absent means the box has never been told**, shown as the sample stand-in — not an empty queue, which
   * would read as "every return filed" (P-08).
   */
  readonly gstReturnsQueue: Register<readonly unknown[]>;
  /** Who is on the GST-returns screen and what they may do there. */
  readonly gstReturnsPolicy: Register<PackGstReturnsPolicy>;
  /**
   * Every recorded write-off folded to a review row, for the waste screen.
   *
   * **Absent means the box has never been told**, shown as the sample stand-in — not an empty list, which
   * would read as "no losses today" (P-08).
   */
  readonly wasteWriteOffs: Register<readonly unknown[]>;
  /** OB-630: this store's reorder settings as head office last sent them ({ storeId, products, asAt }) — the Buying page's
   *  Reorder tab shows this copy, said as a copy, when head office cannot be reached. Absent: the box was never told. */
  readonly reorderSettings: Register<unknown>;
  /**
   * Batch 15: the items at this store whose stock is at or below their reorder point (D-038 reorder settings), worked out by
   * head office from ITS stock figures when it built the pack. `levelsSet` is how many items have a reorder point at all —
   * 0 means nobody has set one yet, which the Today page says rather than "no low stock". Absent: an older pack.
   */
  readonly lowStock?: Register<PackLowStock>;
  /** Batch 15: head office's supplier master as names only (never a bank detail), so a screen names a supplier, never its code. */
  readonly suppliers?: Register<readonly PackSupplierName[]>;
  /** Who is on the waste review screen and what they may do there. */
  readonly wastePolicy: Register<PackWastePolicy>;
  /** Who is on the shop-floor write-off CAPTURE screen, what they hold, and the material-loss threshold (M28-FR-01). */
  readonly writeOffCapturePolicy: Register<PackWriteOffCapturePolicy>;
  /**
   * Every reconciled blind count folded to a review row, for the stock-count screen (M09-FR-04).
   *
   * **Absent means the box has never been told**, shown as the sample stand-in — not an empty list, which
   * would read as "every count matched" (P-08).
   */
  readonly countsQueue: Register<readonly unknown[]>;
  /** Who is on the stock-count review screen and what they may do there. */
  readonly countsPolicy: Register<PackCountsPolicy>;
  readonly fleetPolicy: Register<PackFleetPolicy>;
  /** Who is on the products-to-publish review screen and what they may do there (ADR-0013). */
  readonly productPublishReviewPolicy: Register<PackProductPublishReviewPolicy>;
  /** Who is on the Data Quality inbox screen and what they may do there (A08). */
  readonly dataQualityPolicy: Register<PackDataQualityPolicy>;
  /** Who is on the Operations inbox screen and what they may do there (A06). */
  readonly operationsInboxPolicy: Register<PackOperationsInboxPolicy>;
  /** Who is on the loss-prevention investigations screen and what they may do there (M15-FR-04). */
  readonly lossPreventionPolicy: Register<PackLossPreventionPolicy>;
  /** Who is on the delivery-substitution exception inbox and what they may do there (M19-FR-01). */
  readonly substitutionExceptionPolicy: Register<PackSubstitutionExceptionPolicy>;
  /** Who is on the day-book screen and what they may do there (M23-FR-01). */
  readonly dayBookPolicy: Register<PackDayBookPolicy>;
  /** Who is on the document-templates screen and what they may do there (M01-FR-02). */
  readonly documentTemplatePolicy: Register<PackDocumentTemplatePolicy>;
  /** Who is on the refund-exceptions review screen and what they may do there (M13-FR-01/03 · M17). */
  readonly returnGovernancePolicy: Register<PackReturnGovernancePolicy>;
  /** Who is on the cash-office over/short sign-off screen and what they may do there (M14-FR-02). */
  readonly cashOfficePolicy: Register<PackCashOfficePolicy>;
  /** Who is on the risk-acceptance / compliance-gates screen and what they may do there (M34-FR-04). */
  readonly riskAcceptancePolicy: Register<PackRiskAcceptancePolicy>;
  /** Who is on the day-reopen screen and what they may do there (M14-FR-04 / §28). */
  readonly dayReopenPolicy: Register<PackDayReopenPolicy>;
  /** Who is on the READ-ONLY stock-health dashboard and whether they may read it (M08). */
  readonly stockHealthPolicy: Register<PackStockHealthPolicy>;
  /** Round 8: who is at the service desk (WF-17 · A05). */
  readonly serviceDeskPolicy: Register<PackViewerOnlyPolicy>;
  /** Round 8: who is on the assistant's drafts screen (A09 approver · A07 security officer). */
  readonly aiDraftsPolicy: Register<PackViewerOnlyPolicy>;
  /** Who is on the READ-ONLY stored-value oversight desk and whether they may read it (M17). */
  readonly storedValuePolicy: Register<PackStoredValuePolicy>;
  /** Who is on the READ-ONLY integration-health desk and whether they may read it (M32). */
  readonly integrationHealthPolicy: Register<PackIntegrationHealthPolicy>;
  /** Who is on the READ-ONLY goods-receipt review screen and whether they may read it (M07). */
  readonly goodsReceiptPolicy: Register<PackGoodsReceiptPolicy>;
  /** Who is on the Suppliers screen and what they hold (M06-FR-01 · §28). */
  readonly suppliersPolicy: Register<PackSuppliersPolicy>;
  /** Who is on the Floor indents screen and what they hold (SP-8b · §28). */
  readonly indentsPolicy: Register<PackIndentsPolicy>;
  /** SP-8c: head office's open floor indents as the box last pulled them — for the handheld's issue list and the Indents screen offline. */
  readonly floorIndents: Register<PackFloorIndents>;
  /** Head office's OPEN wave and route assignments for this store, as the box last pulled them (HA-1). The pack file's
   *  `wave` / `route` sections stay the dispatcher's hand-written override; the screens say which they are holding. */
  readonly assignments: Register<PackAssignments>;
  /** Who is on the data import/export console, what they may do, and the store's import templates (M30). */
  readonly dataIoPolicy: Register<PackDataIoPolicy>;
  /** Who is on the Workforce guidance inbox screen and what they may do there (A10). */
  readonly workforceInboxPolicy: Register<PackWorkforceInboxPolicy>;
  readonly essPolicy: Register<PackEssPolicy>;
  /** Who is on the manager rostering screen and what they may do there (M25-FR-01). */
  readonly rosteringPolicy: Register<PackRosteringPolicy>;
  /** Who is on the manager checklist screen and what they may do there (M25-FR-02). */
  readonly checklistPolicy: Register<PackChecklistPolicy>;
  /** Who is on the production quality-release screen and what they may do there (M11-FR-03). */
  readonly productionPolicy: Register<PackProductionPolicy>;
  /** Who is on the facilities maintenance & compliance screen and what they may do there (M26-FR-03). */
  readonly facilitiesPolicy: Register<PackFacilitiesPolicy>;
  /** Every account, so joiners, movers and leavers can be reviewed (M02-FR-04). */
  readonly accounts: Register<readonly unknown[]>;
  /**
   * Every support session ever granted — **never pruned.** Somebody outside the business saw this
   * tenant's live data, and that record is the only evidence of it (hard rule #6).
   */
  readonly supportSessions: Register<readonly unknown[]>;
  /** The tills, handhelds and phones this shop runs on (M33). */
  readonly devices: Register<readonly unknown[]>;
  /**
   * B6 · B7 — the store's weighing scales on the Legal Metrology register, each with the lanes it weighs for and the last
   * day its verification stamp is valid. Absent means the box was never told: no lane may then sell by weight, because
   * no stamp can be shown to be current (read per lane by `lane-scales.ts`). Optional in the type only so a pack built
   * before B6 still type-checks: an absent property reads exactly as not known.
   */
  readonly weighingScales?: Register<readonly unknown[]>;
  /**
   * OB-288 P4 (R8-9 · OB-316) — the rollout switches head office set for this store, per branch and per till lane
   * (`sre-rollout/1`, packages/platform/src/rollout.ts). Each lane reads its own offline (`laneRollout`); absent → the box
   * was not told, and every trial feature is off. Optional in the type only so an older pack still type-checks.
   */
  readonly rollout?: Register<unknown>;
  /**
   * OB-500 (R7-A) — the till's price-cut rules head office signed for this store: each product's floor price and each
   * manager's price-cut limit (`packages/price-guard/src/till-override.ts` `readTillControls`). Absent → the box was not
   * told, and it approves no price cut. Optional in the type only so an older pack still type-checks.
   */
  readonly tillControls?: Register<unknown>;
  /**
   * D06-FR-03 · OB-673 — head office's live coupons and every redemption it holds of them (`readCouponPack`,
   * packages/loyalty/src/till-vouchers.ts), so the till honours a coupon with the internet down. Absent → the box was not
   * told, and the till says it cannot check coupons here.
   */
  readonly coupons?: Register<unknown>;
  /**
   * D07-FR-04 · OB-677 — the gift cards head office holds, each with its balance and the till redemptions already in it,
   * and the owner's offline limit per till per card (`readGiftCardPack`). Absent → the box was not told, and no gift card is
   * taken at the till.
   */
  readonly giftCards?: Register<unknown>;
  /**
   * OB-172 · D-6 — the receiving checklists head office has in force for this store, and which products are cold-chain by
   * its product master (`{ checks, coldChainProductIds }`, read by `readReceivingChecklistSetup`). The manager's screen and
   * the warehouse handheld offer the checklist from it with no network, and it travels inside the receipt. Absent → the
   * screens were not told: they cannot ask for it, and head office books such a delivery flagged `receiving_checklist_missing`.
   */
  readonly receivingChecklist?: Register<unknown>;
  /**
   * B4 · OB-504 — every product head office's category list makes PACKED (a `packed` department): the manager's Receive form
   * and the warehouse handheld refuse a packed line with no month of manufacture, with no network. Absent → not told (head
   * office still refuses such a line by name). Optional in the type only so an older pack still type-checks.
   */
  readonly packedProductIds?: Register<readonly unknown[]>;
  /**
   * Batch 20a · R7 (M07-FR-01 · M03-FR-02) — each COUNTED product's case sizes from head office's pack ladder,
   * `{ [productId]: [{ level, units }] }` (an inner of 6, a case of 12). Receive (office) offers "cases × pack size" from it with
   * no network and still records units. Absent → not told (Receive then takes single units only). Optional for older packs.
   */
  readonly casePacks?: Register<unknown>;
  /**
   * Round 7 · OB-507 (M25-FR-01) — the store's COMMITTED roster as head office holds it: its people, its shifts from a week
   * ago on, who is on each, and which shifts belong to a published week. Staff see their own shift from it with the line
   * down (read by `workforce-pack.ts`). Absent → the box was not told, and says so. Optional so an older pack type-checks.
   */
  readonly roster?: Register<unknown>;
  /**
   * Round 7 · OB-502 (M25-FR-03) — the food-handling certificates of the store's people. The box refuses food-handling work
   * (a production, bakery or counter-food run) in the name of someone whose certificate EXPIRED, offline (only an expired
   * one — owner, 28 Oct 2026). Absent → the box cannot show anyone's certificate expired, so it does not refuse and says
   * so; head office judges the relayed run against its own register.
   */
  readonly certifications?: Register<unknown>;
  /** Minimum versions this tenant enforces. **Absent means nothing is being enforced.** */
  readonly versionPolicy: Register<unknown>;
  /** Audit records in scope for a retention review, the shop's policies, and any legal holds. */
  readonly auditRecords: Register<readonly unknown[]>;
  readonly retentionPolicies: Register<readonly unknown[]>;
  readonly legalHolds: Register<readonly unknown[]>;
  /** Who administers this shop and the windows it judges by. */
  readonly adminPolicy: Register<PackAdminPolicy>;
  /**
   * Every kill switch ever pulled, lifted or not — **never pruned** (hard rule #6).
   *
   * Absent means the box has never been told, which is not the same as no switch being pulled: a
   * substituted empty list would show ten assistants running while one of them is stopped.
   */
  readonly killSwitches: Register<readonly unknown[]>;
  /** Per-agent spending ceilings. An agent missing here has none, and cannot make a call at all. */
  readonly agentBudgets: Register<readonly unknown[]>;
  /**
   * Every model call ever metered, each carrying its own period.
   *
   * **The only source of what an assistant has spent.** There was briefly a second — a carried
   * map of per-agent totals with no period on it — and on a box that had been running for a
   * month the two disagreed by an entire budget: the assistants tab read 95,000 spent while the
   * cost tab beside it read nought. One number, one source.
   */
  readonly aiUsage: Register<readonly unknown[]>;
  /** Drafts waiting for a named human. AI drafts; a person commits (P-05, hard rule #5). */
  readonly aiPending: Register<readonly unknown[]>;
  /** The last evaluation per agent. **An agent absent here has never been evaluated.** */
  readonly aiEvaluations: Register<Readonly<Record<string, { readonly passed: number; readonly total: number; readonly at: string }>>>;
  /** Who is on the AI screen, the month, and the owner's platform ceiling. */
  readonly aiPolicy: Register<PackAiPolicy>;
  /**
   * The migration (MG-01…MG-12). Every section absent by default, and each absence is meaningful.
   *
   * **`migrationTotals` absent is not a reconciliation with nothing wrong**, and
   * `migrationExceptions` absent is not clean data. The cutover gate treats an unanswerable
   * check as a failure, which is the only safe reading: the alternative is a shop switching
   * systems on the strength of questions nobody asked.
   */
  readonly migrationSources: Register<readonly unknown[]>;
  /** Every exception ever raised — **never pruned.** A resolved one is the evidence (#6). */
  readonly migrationExceptions: Register<readonly unknown[]>;
  readonly migrationTotals: Register<readonly unknown[]>;
  readonly parallelDays: Register<readonly unknown[]>;
  readonly parallelDifferences: Register<readonly unknown[]>;
  readonly historyExclusions: Register<readonly unknown[]>;
  readonly legacyArchive: Register<unknown>;
  readonly migrationPolicy: Register<PackMigrationPolicy>;
  /** The cloud's migration register as last pulled (C3b). Absent: the box has only ever read its pack file. */
  readonly migrationFeed: Register<PackMigrationFeed>;
  /** The document templates in force as last pulled from the cloud (M01-FR-02). Absent: the lanes print with the pack defaults. */
  readonly documentTemplates: Register<PackDocumentTemplates>;
  /** Loss-prevention thresholds — data, so a store tunes its own without code (M15-FR-01). */
  readonly lossPreventionRules: Register<readonly unknown[]>;
  /** The purposes this tenant asks a customer's consent for (M16 / PRV). */
  readonly consentPurposes: Register<readonly { readonly purpose: string; readonly channel: string; readonly required?: boolean }[]>;
  /** The warehouse work assigned to this box — bins, catalogue, orders, goods-in, recalls (M09 / OA-9). */
  readonly warehouse: Register<PackWarehouse>;
}

const NEVER = 'this store box has never received a pack from the cloud';

/**
 * The pack a box holds before it has ever heard from the cloud.
 *
 * Every section says it does not know, and it says the same reason, because it is the same reason.
 * This is the state a freshly installed box is in for real, and the six screens are built to show
 * it honestly rather than to be protected from it.
 */
export function emptyPack(why: string = NEVER): StorePack {
  return {
    receivedAt: null,
    version: 0,
    policies: notKnown(why),
    products: notKnown(why),
    approvals: notKnown(why),
    checklist: notKnown(why),
    wave: notKnown(why),
    route: notKnown(why),
    deliveries: notKnown(why),
    drivers: notKnown(why),
    routingPolicy: notKnown(why),
    slots: notKnown(why),
    purchaseOrders: notKnown(why),
    receipts: notKnown(why),
    supplierInvoices: notKnown(why),
    buyingPolicy: notKnown(why),
    categories: notKnown(why),
    productMaster: notKnown(why),
    priceEntries: notKnown(why),
    pricingPolicy: notKnown(why),
    shelfLocations: notKnown(why),
    shelfAssignments: notKnown(why),
    shelfPolicy: notKnown(why),
    planogram: notKnown(why),
    shelfCounts: notKnown(why),
    backstock: notKnown(why),
    assortment: notKnown(why),
    spaceAreas: notKnown(why),
    salesByAreaMinor: notKnown(why),
    marginByAreaMinor: notKnown(why),
    displayContracts: notKnown(why),
    fundingReceivedMinor: notKnown(why),
    stillOccupying: notKnown(why),
    merchandisingPolicy: notKnown(why),
    reportingRecords: notKnown(why),
    roles: notKnown(why),
    roleAssignments: notKnown(why),
    people: notKnown(why),
    reportingPolicy: notKnown(why),
    managerPolicy: notKnown(why),
    returnHistory: notKnown(why),
    serviceCases: notKnown(why),
    satisfaction: notKnown(why),
    slaPolicy: notKnown(why),
    servicePolicy: notKnown(why),
    receiptSeries: notKnown(why),
    suspensionPolicy: notKnown(why),
    batches: notKnown(why),
    recalls: notKnown(why),
    batchesWithoutExpiry: notKnown(why),
    supplierClaimDisputes: notKnown(why),
    expiryPolicy: notKnown(why),
    tallyPostings: notKnown(why),
    financeLedger: notKnown(why),
    periodState: notKnown(why),
    financePolicy: notKnown(why),
    gstReconciliationQueue: notKnown(why),
    gstReconciliationPolicy: notKnown(why),
    categoryPolicyCategories: notKnown(why),
    categoryPolicyPolicy: notKnown(why),
    gstReturnsQueue: notKnown(why),
    gstReturnsPolicy: notKnown(why),
    wasteWriteOffs: notKnown(why),
    reorderSettings: notKnown(why),
    lowStock: notKnown(why),
    suppliers: notKnown(why),
    wastePolicy: notKnown(why),
    writeOffCapturePolicy: notKnown(why),
    countsQueue: notKnown(why),
    countsPolicy: notKnown(why),
    fleetPolicy: notKnown(why),
    productPublishReviewPolicy: notKnown(why),
    dataQualityPolicy: notKnown(why),
    operationsInboxPolicy: notKnown(why),
    lossPreventionPolicy: notKnown(why),
    substitutionExceptionPolicy: notKnown(why),
    dayBookPolicy: notKnown(why),
    documentTemplatePolicy: notKnown(why),
    returnGovernancePolicy: notKnown(why),
    cashOfficePolicy: notKnown(why),
    riskAcceptancePolicy: notKnown(why),
    dayReopenPolicy: notKnown(why),
    stockHealthPolicy: notKnown(why),
    serviceDeskPolicy: notKnown(why),
    aiDraftsPolicy: notKnown(why),
    storedValuePolicy: notKnown(why),
    integrationHealthPolicy: notKnown(why),
    goodsReceiptPolicy: notKnown(why),
    suppliersPolicy: notKnown(why),
    indentsPolicy: notKnown(why),
    floorIndents: notKnown(why),
    assignments: notKnown(why),
    dataIoPolicy: notKnown(why),
    workforceInboxPolicy: notKnown(why),
    essPolicy: notKnown(why),
    rosteringPolicy: notKnown(why),
    checklistPolicy: notKnown(why),
    productionPolicy: notKnown(why),
    facilitiesPolicy: notKnown(why),
    accounts: notKnown(why),
    supportSessions: notKnown(why),
    devices: notKnown(why),
    weighingScales: notKnown(why),
    rollout: notKnown(why),
    tillControls: notKnown(why),
    coupons: notKnown(why),
    giftCards: notKnown(why),
    receivingChecklist: notKnown(why),
    packedProductIds: notKnown(why),
    casePacks: notKnown(why),
    roster: notKnown(why),
    certifications: notKnown(why),
    versionPolicy: notKnown(why),
    auditRecords: notKnown(why),
    retentionPolicies: notKnown(why),
    legalHolds: notKnown(why),
    adminPolicy: notKnown(why),
    killSwitches: notKnown(why),
    agentBudgets: notKnown(why),
    aiUsage: notKnown(why),
    aiPending: notKnown(why),
    aiEvaluations: notKnown(why),
    aiPolicy: notKnown(why),
    migrationSources: notKnown(why),
    migrationExceptions: notKnown(why),
    migrationTotals: notKnown(why),
    parallelDays: notKnown(why),
    parallelDifferences: notKnown(why),
    historyExclusions: notKnown(why),
    legacyArchive: notKnown(why),
    migrationPolicy: notKnown(why),
    migrationFeed: notKnown(why),
    documentTemplates: notKnown(why),
    lossPreventionRules: notKnown(why),
    consentPurposes: notKnown(why),
    warehouse: notKnown(why),
  };
}

/**
 * Read a pack the cloud sent.
 *
 * A section the payload does not carry stays **not known** rather than becoming empty, and the
 * reason names the section — so "the pack has no approvals in it" is distinguishable from "no
 * approvals are waiting", which is the whole point of the file.
 */
export function readPack(payload: unknown, receivedAt: string): StorePack {
  if (payload === null || typeof payload !== 'object') {
    return emptyPack('the pack from the cloud could not be read');
  }
  const raw = payload as Record<string, unknown>;
  const section = <T>(name: string): Register<T> =>
    raw[name] === undefined
      ? notKnown(`the pack from the cloud carried no ${name.replace(/([A-Z])/g, ' $1').toLowerCase()}`)
      : known(raw[name] as T);

  return {
    receivedAt,
    version: typeof raw['version'] === 'number' ? raw['version'] : 0,
    policies: section<PackPolicies>('policies'),
    products: section<readonly PackProduct[]>('products'),
    approvals: section<readonly PackApproval[]>('approvals'),
    checklist: section<readonly PackChecklistItem[]>('checklist'),
    wave: section<PackWave | null>('wave'),
    route: section<PackRoute | null>('route'),
    deliveries: section<readonly PackDelivery[]>('deliveries'),
    drivers: section<readonly PackDriver[]>('drivers'),
    routingPolicy: section<PackRoutingPolicy>('routingPolicy'),
    slots: section<readonly PackSlot[]>('slots'),
    purchaseOrders: section<readonly PackPurchaseOrder[]>('purchaseOrders'),
    receipts: section<readonly PackReceipt[]>('receipts'),
    supplierInvoices: section<readonly PackSupplierInvoice[]>('supplierInvoices'),
    buyingPolicy: section<PackBuyingPolicy>('buyingPolicy'),
    categories: section<readonly PackCategory[]>('categories'),
    productMaster: section<readonly PackMasterProduct[]>('productMaster'),
    priceEntries: section<readonly PackPriceEntry[]>('priceEntries'),
    pricingPolicy: section<PackPricingPolicy>('pricingPolicy'),
    shelfLocations: section<readonly PackShelfLocation[]>('shelfLocations'),
    shelfAssignments: section<readonly PackShelfAssignment[]>('shelfAssignments'),
    shelfPolicy: section<PackShelfPolicy>('shelfPolicy'),
    planogram: section<unknown | null>('planogram'),
    shelfCounts: section<readonly unknown[]>('shelfCounts'),
    backstock: section<Readonly<Record<string, number>>>('backstock'),
    assortment: section<readonly unknown[]>('assortment'),
    spaceAreas: section<readonly unknown[]>('spaceAreas'),
    salesByAreaMinor: section<Readonly<Record<string, number>>>('salesByAreaMinor'),
    marginByAreaMinor: section<Readonly<Record<string, number>>>('marginByAreaMinor'),
    displayContracts: section<readonly unknown[]>('displayContracts'),
    fundingReceivedMinor: section<Readonly<Record<string, number>>>('fundingReceivedMinor'),
    stillOccupying: section<readonly string[]>('stillOccupying'),
    merchandisingPolicy: section<PackMerchandisingPolicy>('merchandisingPolicy'),
    reportingRecords: section<readonly string[]>('reportingRecords'),
    roles: section<readonly unknown[]>('roles'),
    roleAssignments: section<readonly unknown[]>('roleAssignments'),
    people: section<readonly unknown[]>('people'),
    reportingPolicy: section<PackReportingPolicy>('reportingPolicy'),
    managerPolicy: section<PackManagerPolicy>('managerPolicy'),
    returnHistory: section<readonly unknown[]>('returnHistory'),
    serviceCases: section<readonly unknown[]>('serviceCases'),
    satisfaction: section<readonly unknown[]>('satisfaction'),
    slaPolicy: section<unknown>('slaPolicy'),
    servicePolicy: section<PackServicePolicy>('servicePolicy'),
    receiptSeries: section<readonly PackReceiptSeries[]>('receiptSeries'),
    receiptNumbering: section<PackReceiptNumbering>('receiptNumbering'),
    suspensionPolicy: section<SuspensionPolicy>('suspensionPolicy'),
    batches: section<readonly unknown[]>('batches'),
    recalls: section<readonly unknown[]>('recalls'),
    batchesWithoutExpiry: section<number>('batchesWithoutExpiry'),
    supplierClaimDisputes: section<{ readonly open: number; readonly overdue: number }>('supplierClaimDisputes'),
    expiryPolicy: section<PackExpiryPolicy>('expiryPolicy'),
    tallyPostings: section<readonly unknown[]>('tallyPostings'),
    financeLedger: section<unknown>('financeLedger'),
    periodState: section<unknown>('periodState'),
    financePolicy: section<PackFinancePolicy>('financePolicy'),
    gstReconciliationQueue: section<readonly unknown[]>('gstReconciliationQueue'),
    gstReconciliationPolicy: section<PackGstReconciliationPolicy>('gstReconciliationPolicy'),
    categoryPolicyCategories: section<readonly unknown[]>('categoryPolicyCategories'),
    categoryPolicyPolicy: section<PackCategoryPolicyPolicy>('categoryPolicyPolicy'),
    gstReturnsQueue: section<readonly unknown[]>('gstReturnsQueue'),
    gstReturnsPolicy: section<PackGstReturnsPolicy>('gstReturnsPolicy'),
    wasteWriteOffs: section<readonly unknown[]>('wasteWriteOffs'),
    reorderSettings: section<unknown>('reorderSettings'),
    lowStock: section<PackLowStock>('lowStock'),
    suppliers: section<readonly PackSupplierName[]>('suppliers'),
    wastePolicy: section<PackWastePolicy>('wastePolicy'),
    writeOffCapturePolicy: section<PackWriteOffCapturePolicy>('writeOffCapturePolicy'),
    countsQueue: section<readonly unknown[]>('countsQueue'),
    countsPolicy: section<PackCountsPolicy>('countsPolicy'),
    fleetPolicy: section<PackFleetPolicy>('fleetPolicy'),
    productPublishReviewPolicy: section<PackProductPublishReviewPolicy>('productPublishReviewPolicy'),
    dataQualityPolicy: section<PackDataQualityPolicy>('dataQualityPolicy'),
    operationsInboxPolicy: section<PackOperationsInboxPolicy>('operationsInboxPolicy'),
    lossPreventionPolicy: section<PackLossPreventionPolicy>('lossPreventionPolicy'),
    substitutionExceptionPolicy: section<PackSubstitutionExceptionPolicy>('substitutionExceptionPolicy'),
    dayBookPolicy: section<PackDayBookPolicy>('dayBookPolicy'),
    documentTemplatePolicy: section<PackDocumentTemplatePolicy>('documentTemplatePolicy'),
    returnGovernancePolicy: section<PackReturnGovernancePolicy>('returnGovernancePolicy'),
    cashOfficePolicy: section<PackCashOfficePolicy>('cashOfficePolicy'),
    riskAcceptancePolicy: section<PackRiskAcceptancePolicy>('riskAcceptancePolicy'),
    dayReopenPolicy: section<PackDayReopenPolicy>('dayReopenPolicy'),
    stockHealthPolicy: section<PackStockHealthPolicy>('stockHealthPolicy'),
    serviceDeskPolicy: section<PackViewerOnlyPolicy>('serviceDeskPolicy'),
    aiDraftsPolicy: section<PackViewerOnlyPolicy>('aiDraftsPolicy'),
    storedValuePolicy: section<PackStoredValuePolicy>('storedValuePolicy'),
    integrationHealthPolicy: section<PackIntegrationHealthPolicy>('integrationHealthPolicy'),
    goodsReceiptPolicy: section<PackGoodsReceiptPolicy>('goodsReceiptPolicy'),
    suppliersPolicy: section<PackSuppliersPolicy>('suppliersPolicy'),
    indentsPolicy: section<PackIndentsPolicy>('indentsPolicy'),
    floorIndents: section<PackFloorIndents>('floorIndents'),
    assignments: section<PackAssignments>('assignments'),
    dataIoPolicy: section<PackDataIoPolicy>('dataIoPolicy'),
    workforceInboxPolicy: section<PackWorkforceInboxPolicy>('workforceInboxPolicy'),
    essPolicy: section<PackEssPolicy>('essPolicy'),
    rosteringPolicy: section<PackRosteringPolicy>('rosteringPolicy'),
    checklistPolicy: section<PackChecklistPolicy>('checklistPolicy'),
    productionPolicy: section<PackProductionPolicy>('productionPolicy'),
    facilitiesPolicy: section<PackFacilitiesPolicy>('facilitiesPolicy'),
    accounts: section<readonly unknown[]>('accounts'),
    supportSessions: section<readonly unknown[]>('supportSessions'),
    devices: section<readonly unknown[]>('devices'),
    weighingScales: section<readonly unknown[]>('weighingScales'),
    rollout: section<unknown>('rollout'),
    tillControls: section<unknown>('tillControls'),
    coupons: section<unknown>('coupons'),
    giftCards: section<unknown>('giftCards'),
    receivingChecklist: section<unknown>('receivingChecklist'),
    packedProductIds: section<readonly unknown[]>('packedProductIds'),
    casePacks: section<unknown>('casePacks'),
    roster: section<unknown>('roster'),
    certifications: section<unknown>('certifications'),
    versionPolicy: section<unknown>('versionPolicy'),
    auditRecords: section<readonly unknown[]>('auditRecords'),
    retentionPolicies: section<readonly unknown[]>('retentionPolicies'),
    legalHolds: section<readonly unknown[]>('legalHolds'),
    adminPolicy: section<PackAdminPolicy>('adminPolicy'),
    killSwitches: section<readonly unknown[]>('killSwitches'),
    agentBudgets: section<readonly unknown[]>('agentBudgets'),
    aiUsage: section<readonly unknown[]>('aiUsage'),
    aiPending: section<readonly unknown[]>('aiPending'),
    aiEvaluations: section<Readonly<Record<string, { readonly passed: number; readonly total: number; readonly at: string }>>>('aiEvaluations'),
    aiPolicy: section<PackAiPolicy>('aiPolicy'),
    migrationSources: section<readonly unknown[]>('migrationSources'),
    migrationExceptions: section<readonly unknown[]>('migrationExceptions'),
    migrationTotals: section<readonly unknown[]>('migrationTotals'),
    parallelDays: section<readonly unknown[]>('parallelDays'),
    parallelDifferences: section<readonly unknown[]>('parallelDifferences'),
    historyExclusions: section<readonly unknown[]>('historyExclusions'),
    legacyArchive: section<unknown>('legacyArchive'),
    migrationPolicy: section<PackMigrationPolicy>('migrationPolicy'),
    migrationFeed: section<PackMigrationFeed>('migrationFeed'),
    documentTemplates: section<PackDocumentTemplates>('documentTemplates'),
    lossPreventionRules: section<readonly unknown[]>('lossPreventionRules'),
    consentPurposes: section<readonly { purpose: string; channel: string; required?: boolean }[]>('consentPurposes'),
    warehouse: section<PackWarehouse>('warehouse'),
  };
}

/**
 * Lay the cloud's migration register over the pack's migration sections (Stage C3b).
 *
 * The rule is the same one `readPack` holds, applied to a second source: **a section the cloud did not send
 * is left exactly as it was** — known from the pack file, or not known — never filled in. "No exceptions in
 * the feed" means no cleaning pass has been recorded on the cloud, and the cutover gate must keep reading
 * that as an unanswered question, not as clean data.
 *
 * Two kinds of fact meet in `migrationPolicy`, and each keeps its owner:
 *   • the CLOUD owns the cutover's identity and terms (the id, the clean days required — from the owner's
 *     written parallel-run terms, MG-10), who ran the load (§28, a ledger fact) and when a rollback was
 *     performed. When the feed carries them they replace what the file said.
 *   • the BOX owns who is on its screen (`userId` — box-local configuration) and the facts the cloud does not
 *     record today (`cutoverAccepted`, `deltaAppliedAt`, `namedTeam`, `ownerGoBy`, `openAssessments`). The feed
 *     never overwrites them.
 * Without cutover terms on the cloud and without a policy in the pack, there is still no policy: the screen
 * then says the box has not been told about a cutover, which is true, and shows nothing it cannot vouch for.
 */
export function withMigrationFeed(pack: StorePack, feed: MigrationFeed, receivedAt: string): StorePack {
  const held = pack.migrationPolicy.known ? pack.migrationPolicy.value : undefined;
  const cloudFacts = {
    ...(feed.loadOperator === undefined ? {} : { loadOperator: feed.loadOperator }),
    ...(feed.rollbackDemonstratedAt === undefined ? {} : { rollbackDemonstratedAt: feed.rollbackDemonstratedAt }),
    // OB-263: the applied department slice's department, as head office's register says (absent → the box keeps its own).
    ...(feed.pilotDepartment === undefined ? {} : { pilotDepartment: { categoryId: feed.pilotDepartment.categoryId, name: feed.pilotDepartment.name, ...(feed.pilotDepartment.loadId === undefined ? {} : { loadId: feed.pilotDepartment.loadId }) } }),
  };
  let migrationPolicy: Register<PackMigrationPolicy> = pack.migrationPolicy;
  if (feed.policy !== undefined) {
    migrationPolicy = known<PackMigrationPolicy>({
      ...(held === undefined ? {} : held),
      cutoverId: feed.policy.cutoverId,
      requiredCleanDays: feed.policy.requiredCleanDays,
      ...(typeof feed.policy['dailyReconcilerUserId'] === 'string' && feed.policy['dailyReconcilerUserId'] !== '' ? { dailyReconcilerUserId: feed.policy['dailyReconcilerUserId'] } : {}),
      ...cloudFacts,
    });
  } else if (held !== undefined) {
    migrationPolicy = known<PackMigrationPolicy>({ ...held, ...cloudFacts });
  }
  const carried = <T>(section: readonly T[] | undefined, was: Register<readonly T[]>): Register<readonly T[]> =>
    section === undefined ? was : known(section);
  return {
    ...pack,
    migrationPolicy,
    migrationExceptions: carried(feed.exceptions, pack.migrationExceptions),
    migrationTotals: carried(feed.totals, pack.migrationTotals),
    parallelDays: carried(feed.parallelDays, pack.parallelDays),
    parallelDifferences: carried(feed.parallelDifferences, pack.parallelDifferences),
    historyExclusions: carried(feed.exclusions, pack.historyExclusions),
    migrationFeed: known<PackMigrationFeed>({
      generatedAt: feed.generatedAt,
      receivedAt,
      ...(feed.refusedDecisions === undefined ? {} : { refusedDecisions: feed.refusedDecisions }),
      ...(feed.verification === undefined ? {} : { verification: feed.verification }),
      ...(feed.parallelDaySignatures === undefined ? {} : { parallelDaySignatures: feed.parallelDaySignatures }),
      // MG-11: carried whole; the screen data judges the backup against the limit with this box's clock.
      ...(feed.rollbackLimits === undefined ? {} : { rollbackLimits: feed.rollbackLimits }),
      ...(feed.backups === undefined ? {} : { backups: feed.backups }),
    }),
  };
}

/**
 * The cloud's published templates laid into the pack (M01-FR-02 · §31).
 *
 * The whole set is replaced by what the cloud says is in force — a kind the cloud no longer lists as published
 * is no longer in force, and the lane must not keep printing it. The box's own facts (who is on the template
 * screen) are untouched; this section is wording the lanes print, nothing about people.
 */
/** SP-8c: lay head office's open floor indents (as pulled by `pullIndentsFeed`) into the pack — the handheld's issue list and
 *  the Indents screen's offline register. The whole register replaces what was held: an indent head office no longer lists
 *  as open leaves the pack, so the back store never issues against a cancelled or closed one. */
export function withIndentsFeed(pack: StorePack, feed: IndentsFeed, receivedAt: string): StorePack {
  return { ...pack, floorIndents: known<PackFloorIndents>({ asAt: feed.asAt, indents: feed.indents, receivedAt }) };
}

/** The open assignments head office holds for this store, as the box last pulled them (HA-1). */
export interface PackAssignments {
  readonly asAt: string;
  readonly storeId: string;
  readonly waves: readonly (PackWave & { readonly assignedBy: string; readonly assignedAt: string })[];
  readonly routes: readonly (PackRoute & { readonly assignedBy: string; readonly assignedAt: string })[];
  /** The box's clock when it took the feed — absent on a pack-file section. */
  readonly receivedAt?: string;
}

/** Lay head office's open assignments into the pack. The pack file's `wave` / `route` (hand-written) are left untouched. */
export function withAssignmentsFeed(pack: StorePack, feed: AssignmentsFeed, receivedAt: string): StorePack {
  return { ...pack, assignments: known<PackAssignments>({ asAt: feed.asAt, storeId: feed.storeId, waves: feed.waves, routes: feed.routes, receivedAt }) };
}

export function withPublishedTemplates(pack: StorePack, feed: PublishedTemplatesFeed, receivedAt: string): StorePack {
  return {
    ...pack,
    documentTemplates: known<PackDocumentTemplates>({
      generatedAt: feed.generatedAt,
      receivedAt,
      templates: feed.templates.map((t) => ({ kind: t.kind, version: t.version, content: t.content, publishedAt: t.publishedAt })),
    }),
  };
}
