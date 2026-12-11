// The store pack, assembled from head office's OWN records (Wave 4 · PA-06 = DF-3-a · OB-26 "A").
//
// One function per section, each reading the register that already holds the truth — nothing typed twice (P-02), and a
// section head office has nothing for is LEFT OUT so the store computer says it was not told (store-pack.ts: "a pack that
// never arrived is not an empty pack"). This replaces, section by section, what the demo-only builder
// (db/seed/pilot/store-pack.ts, retired in PA-06 3b) made from the seed file:
//
//   policies          ← the store's settings head office holds (POST /v1/stores/:storeId/settings) + its org register name
//   products          ← the signed catalogue head office published + the product master's category + the stock ledger at
//                       this store
//   roles             ← the role catalogue head office enforces
//   roleAssignments   ← the grants head office holds that reach THIS store (company-wide or this branch); a revoked grant is
//                       gone
//   people            ← the names head office holds for those people (an unnamed person is shown by id, never a guess)
//   purchaseOrders /  ← head office's purchase orders and what has been received against each; its supplier invoices
//   receipts /
//   supplierInvoices
//   lossPreventionRules ← the store's own exception thresholds
//   checklist and the  ← the store's working rules head office holds (POST /v1/stores/:storeId/rules); every screen's
//   screen policies       viewer is the person who signed in (no person is named here)
//
//   receiptSeries /    ← each till's bill-number prefix head office issued (OB-81), and the number of stores in the business
//   receiptNumbering
//   buyingPolicy       ← the three-way-match policy head office applies (no buyer is named: the screen runs as the
//                        signed-in person — PA-06 part 3b)
//   categories /       ← Round A (screen gap audit 31 Oct 2026, round-a-pack-sections.ts): the category register and the
//   productMaster        product master; the price entries are read through the store computer's relay, not the pack
//   batches / recalls  ← this store's batches on hand with their expiry, and every recall head office holds
//   periodState /      ← this month's close at head office and its daily Tally files (not the ledger side — see there)
//   tallyPostings
//   gstReconciliationQueue ← every e-invoice and e-way bill in the lifecycle, in the operator's queue categories
//   reportingRecords   ← what the shop records, as head office's composition root declares it (the same list its own
//                        report catalogue reads)
// Not yet built here (DF-3-c): the practice warehouse delivery and bins, counts.

import { DEFAULT_SHOP_CALENDAR, shopClock, shopDateIn, tradingMonthIn, type ShopCalendarOf } from '../../../packages/calendar/src/shop-clock';
import { monthBefore } from '../../../packages/calendar/src/shop-day';
import type { EventStore } from '../../../packages/persistence/src/event-store';
import type { SnapshotStore } from '../../../packages/persistence/src/snapshot';
import type { StoreSettings, StoreRules } from '../../platform/src/store-packs';
import { readStoreSettings } from '../../platform/src/store-packs';
import { SUPPLIER_INVOICE_SPEC, SUPPLIER_INVOICE_LABEL, PRODUCT_SPEC, PRODUCT_LABEL, templateView, PRODUCT_UPDATE_SPEC, PRODUCT_UPDATE_LABEL } from '../../purchase/src/import-templates';
import { DOMAIN_TEMPLATE_VIEWS } from '../../purchase/src/import-templates-domains'; // OB-315: suppliers, price lists, opening stock, customers, loyalty balances
import { AccessControl } from '../../../packages/rbac/src/rbac';
import {
  catalogueAdapter, productMasterAdapter, inventoryAdapter, effectiveGrants, effectiveRoleCatalogue, peopleAdapter, warehouseAdapter, orgStructureAdapter, deviceRegistryAdapter,
  foldPurchaseOrders, purchaseAdapter, lpRulesAdapter, allCountReconciliations, adjustmentRequestAdapter, goodsReceiptAdapter,
  planogramStoreAdapter, shelfCountAdapter, assortmentAdapter, spacePerformanceAdapter, displayFundingAdapter, averageBuyingCosts,
  issuedReceiptSeries, bankedReceiptCounts, formatAPackSection, complianceAdapter, replenishmentParametersAdapter,
  foldSupplierRecords, // Fix batch 5 · D-033: the supplier's name beside each open delivery
} from './adapters';
import { parametersAt } from '../../inventory/src/replenishment-parameters'; // OB-630
import { currentFoodLicence } from '../../../packages/compliance/src/obligations';
import { inForcePlanogram } from '../../inventory/src/planograms';
import { floorPlanSpaceSection } from './p2-catalogue-adapters';
import { DEFAULT_MATCH_POLICY } from '../../purchase/src/index';
import { openDeliveriesFor } from '../../purchase/src/purchase-orders';
import { deliveryAsnOf } from './p3-procure-adapters'; // OB-288 P3 (M07-FR-01): the ASN rides with its open delivery
import { branchOfLocationIn } from '../../inventory/src/location-scope';
import { normaliseUom } from '../../../packages/contracts/src/quantity';
import type { PackSigner } from '../../catalogue/src/pack';
import { weighingScalesSectionFor } from './r2-till-adapters';
import { receivingChecklistSectionFor } from './r2-ops-adapters';
import { packedProductIdsFor, casePacksFor } from './r7b-receiving-adapters'; // B4 · OB-504 · batch 20a R7
import { dsdCheckInAdapter } from './r3-ops-adapters';
import { rosterPackSection, certificationsPackSection } from './r7d-workforce-adapters'; // Round 7 · OB-507 · OB-502
import { wasteWriteOffsSectionFor, categoryPolicySectionFor } from './r2-screen-feeds'; // screen gap audit Round A
import { catalogueMasterSections, expirySections, financeSections, gstReconciliationQueueSection } from './round-a-pack-sections'; // Round A
import { couponPackSectionFor, giftCardPackSectionFor } from './till-vouchers-adapters'; // W3 · OB-673 · OB-677
import { lowStockSectionOf, supplierNamesOf } from './low-stock-section'; // Batch 15

export interface StorePackBuildInput {
  readonly store: EventStore;
  readonly now: () => string;
  readonly signer: PackSigner;
  readonly settings: (tenantId: string, storeId: string) => Promise<StoreSettings | undefined>;
  readonly storeName: (tenantId: string, storeId: string) => Promise<string | undefined>;
  /** DF-3-b-1: the store's working rules (limits, windows, checklist). */
  readonly rules?: (tenantId: string, storeId: string) => Promise<StoreRules | undefined>;
  /** Verifier r18 OB85-2: where the bill-number high-water snapshot lives (production: `projection_snapshot`). Absent → per process. */
  readonly snapshots?: SnapshotStore;
  /**
   * OB-847: false only where a test proves the OLDER till numbering (a pack with no format-A section — as a pack file or a
   * pack from before still is). Absent → format A, always (OB-845 A: from the day this is installed).
   */
  readonly tillFormatA?: boolean;
  /** A22 (OB-326, switched off): the shop's B2C dynamic QR switch and details from store setup. Absent → never sent. */
  readonly b2cDynamicQr?: (tenantId: string) => Promise<{ readonly on: boolean; readonly upiId?: string; readonly bankAccountNo?: string; readonly bankIfsc?: string }>;
  /**
   * OB-348 · OB-354 · OB-299 (OB-288 till side): THIS store's state (read from its GSTIN; liquor is judged by it) and the
   * till's delivery-fee product (store setup). Each rides the policies only when set — absent is "not set", and the till
   * says so. Absent → never sent.
   */
  readonly tillPolicies?: (tenantId: string, storeId: string) => Promise<{ readonly shopState?: string; readonly tillDeliveryFeeProductId?: string }>;
  /**
   * OB-301 (M15-FR-03): the owner's staff-purchase policy (the discount cap and the service-desk tills, each `null` = "not
   * set") and the staff members' own customer accounts — what the store computer judges a staff member's shopping by,
   * offline, before its disk (`edge/store-edge/src/staff-purchase-gate.ts`). Always sent when wired, "not set" included.
   */
  readonly staffPurchase?: (tenantId: string) => Promise<{
    readonly staffDiscountCapBps: number | null; readonly serviceDeskLaneIds: readonly string[] | null;
    readonly staffAccounts: readonly { readonly customerRef: string; readonly employeeId: string }[];
  }>;
  /** OB-288 P4 (R8-9 · OB-316): this store's rollout switches per branch and lane — the till reads its lane's offline. Absent → never sent. */
  readonly rollout?: (tenantId: string, storeId: string) => Promise<unknown>;
  /**
   * OB-375 · OB-378: the owner's price-kiosk minutes (`kioskStaleAfterMinutes`) and self-checkout watch numbers
   * (`selfCheckoutWatch`) — his latest entry, else his written decision. Carried in the policies. Absent → never sent.
   */
  readonly floorDevices?: (tenantId: string) => Promise<Record<string, unknown>>;
  /**
   * R1a (M01-FR-02): the tenant's calendar (its `locale.time_zone`). The pack carries the zone to the store box, which
   * dates every bill, shift and day close by it — never by its container's own zone (UTC). Absent: the shop default.
   */
  readonly calendar?: ShopCalendarOf;
  /**
   * OB-500 (R7-A): the till's price-cut rules for this store — each product's floor price (never its buying cost) and each
   * manager's price-cut limit — so the till and the store computer refuse a cut beyond either with no network. Absent →
   * never sent, and the store computer then approves no price cut (it was not told the rules).
   */
  readonly tillControls?: (tenantId: string, storeId: string) => Promise<unknown>;
  /** OB-501 (R7-A): head office's app version policy (minimum supported, withdrawn builds). Sent only when one is set. */
  readonly versionPolicy?: (tenantId: string) => Promise<unknown>;
  /**
   * Round A (screen gap audit, 31 Oct 2026): what the shop records — the SAME list head office's own report catalogue
   * reads (services/api/src/main.ts `REPORTING_RECORDS`), so the store's Reports page and head office's agree on which
   * reports can run (P-02). Absent → the section is left out and the page says it was not told (never an empty list).
   */
  readonly reportingRecords?: readonly string[];
  /**
   * W3 · D06-FR-03 · OB-673 · D07-FR-04 · OB-677: carry the shop's live coupons and its gift cards to the store computer, so
   * the till honours a coupon and takes a gift card with the internet down; `giftCardOfflineCapMinor` is the owner's offline
   * limit per till per card (the tenant setting, default ₹500). Absent → neither section is sent (the till says so).
   */
  readonly tillVouchers?: { readonly giftCardOfflineCapMinor: (tenantId: string) => Promise<number> };
  /**
   * OB-676 (owner, 2 Nov 2026): who confirmed the driver cash hand-over limit in force, and when — carried in the policies as
   * `handoverToleranceConfirmed`, so the store computer and the driver's phone say, with no network, whether the owner has
   * confirmed it. Absent, or undefined for a store, → left out, which every reader takes as "not confirmed".
   */
  readonly handoverToleranceConfirmation?: (tenantId: string, storeId: string) => Promise<{ readonly by: string; readonly at: string; readonly version: number } | undefined>;
  /**
   * U7 · OB-727 (owner, in writing: B): the disputed supplier claims still open, company-wide, and how many are overdue —
   * head office's Supplier claims register — so the store computer's Today page counts them. Counts only (no build time).
   * Absent → the section is left out and the Today page says it was not told (never a zero).
   */
  readonly supplierClaimDisputes?: (tenantId: string) => Promise<{ readonly open: number; readonly overdue: number }>;
  /** Batch 15: the store's town or city from store setup (`store.town`), carried in the policies. Undefined/absent → not sent. */
  readonly storeTown?: (tenantId: string, storeId: string) => Promise<string | undefined>;
  /** OB-972: whether the "Simple shop" switch (`menu.simple_shop`) is on, carried in the policies only when it is. */
  readonly simpleShop?: (tenantId: string) => Promise<boolean>;
}

/**
 * The screens whose setup is only WHO is looking (DF-3-b-1). Head office does not know who will sit at a screen, so it
 * sends no person: behind the signed-in front each screen runs as the person who signed in (OB-16), with that person's
 * permissions from this setup's grants. A screen that is not behind it says nobody is named, never guesses (DF-3-c binds
 * every screen to the signed-in person).
 */
export const VIEWER_ONLY_SCREEN_SECTIONS: readonly string[] = Object.freeze([
  'checklistPolicy', 'countsPolicy', 'goodsReceiptPolicy', 'suppliersPolicy', 'stockHealthPolicy', 'indentsPolicy',
  'operationsInboxPolicy', 'dataQualityPolicy', 'wastePolicy', 'workforceInboxPolicy', 'essPolicy', 'rosteringPolicy',
  'productionPolicy', 'facilitiesPolicy', 'storedValuePolicy', 'substitutionExceptionPolicy', 'documentTemplatePolicy',
  'cashOfficePolicy', 'dayBookPolicy', 'returnGovernancePolicy', 'gstReconciliationPolicy', 'gstReturnsPolicy',
  'dayReopenPolicy', 'lossPreventionPolicy', 'productPublishReviewPolicy', 'fleetPolicy', 'riskAcceptancePolicy',
  'integrationHealthPolicy', 'categoryPolicyPolicy',
  // Round 8: the service desk (WF-17 · A05) and the assistant's drafts (A09 approver · A07 security officer).
  'serviceDeskPolicy', 'aiDraftsPolicy',
]);

/**
 * PA-06 3b(e) · OB-31 "A" — **the one quantity rule across store-pack sections** (the contract is
 * packages/contracts/src/quantity.ts): every quantity in every section is an integer count of the product's SMALLEST STEP
 * (grams for a kg product, millilitres for a litre product, items otherwise); every price or cost is per WHOLE unit (per
 * kg, per item); a value is `valueAtUnitCost(quantity, uom, unitCost)`, rounded once. Head office's registers already
 * hold quantities in steps (orders, receipts, invoices, the ledger, bins), so the builder passes them through and never
 * scales them a second time; it names each line's unit, normalised (`normaliseUom`: each/EA/pcs → ea, KG → kg, ltr → L),
 * so a screen can value a line without guessing.
 */
export const PACK_QUANTITY_SCALE = Object.freeze({
  products: { availableMinor: 'smallest step (from the stock ledger)', uom: 'normalised unit code' },
  warehouse: { 'ordered[].quantityMinor': 'smallest step', 'openDeliveries[].ordered[].quantityMinor': 'smallest step', 'dsdRoutes[].lines[].expectedMinor': 'smallest step', 'contents{}': 'smallest step', 'bins[].capacityMinor': 'smallest step' },
  purchaseOrders: { 'lines[].qty': 'smallest step, priced per whole unit (unitMinor)', 'lines[].uom': 'normalised unit code' },
  receipts: { 'lines[].qty': 'smallest step' },
  supplierInvoices: { 'lines[].quantity': 'smallest step, priced per whole unit (unitPriceMinor)' },
} as const);

/** A unit spelling as the pack names it: the stored code when the system knows it, else as given (and said so by its absence from the codes). */
const unitCode = (code: string | undefined): string | undefined => (code === undefined ? undefined : normaliseUom(code) ?? code);

export async function buildStorePackSections(input: StorePackBuildInput, tenantId: string, storeId: string): Promise<Record<string, unknown>> {
  const { store, now } = input;
  const sections: Record<string, unknown> = {};

  // ── the store itself ────────────────────────────────────────────────────────────────────────────────────────────
  const settings = await input.settings(tenantId, storeId);
  // R1a: the shop's zone (tenant setting) with this store's own cut-off — the box's calendar, and the pack's own dates.
  const shopZone = (await shopClock(input.calendar).calendar(tenantId)).timeZone;
  const packCalendar = { timeZone: shopZone, tradingDayCutoff: settings?.tradingDayCutoff ?? DEFAULT_SHOP_CALENDAR.tradingDayCutoff };
  if (settings !== undefined) {
    // OB-271 · CGST Rule 46(a): the shop's legal identity as the real-trading tax invoice prints it — the GST registration
    // the store's sales are filed under (its legal name and GSTIN, OB-257 `shop`) and the store's own address. Left out when
    // the store has no registration on record: the till then refuses a real-trading sale and says what is missing.
    const org = orgStructureAdapter({ store, now });
    const branch = (await org.nodes(tenantId)).find((n) => n.nodeId === storeId);
    const registration = branch?.gstin === undefined ? undefined : (await org.registrations(tenantId)).find((r) => r.gstin === branch.gstin);
    const taxInvoice = registration === undefined ? undefined : { legalName: registration.legalName, gstin: registration.gstin, placeOfBusiness: [...(branch?.placeOfBusiness ?? [])] };
    // B10: the store's current FSSAI licence from the compliance register — printed on every bill. Absent when none is in
    // force (the till prints no number rather than a wrong one).
    const fssaiLicence = currentFoodLicence(await complianceAdapter({ store, now }).obligations(tenantId), { branchId: storeId, day: shopDateIn(now(), shopZone) });
    // A22 (OB-326): the B2C dynamic QR rides only when the shop switched it on — with the details it has given.
    const b2cQr = input.b2cDynamicQr === undefined ? undefined : await input.b2cDynamicQr(tenantId);
    // OB-348 · OB-299: the shop's state and the delivery-fee product, only when set.
    const till = input.tillPolicies === undefined ? {} : await input.tillPolicies(tenantId, storeId);
    // OB-301: the staff-purchase policy, "not set" parts included, so the box refuses as the rule says.
    const staffPurchase = input.staffPurchase === undefined ? undefined : await input.staffPurchase(tenantId);
    // OB-375 · OB-378: the price kiosk's "stop quoting after" minutes and the self-checkout watch numbers.
    const floorDevices = input.floorDevices === undefined ? {} : await input.floorDevices(tenantId);
    // OB-676: the owner's confirmation of the hand-over limit, only when he has confirmed the figure in force.
    const toleranceConfirmed = input.handoverToleranceConfirmation === undefined ? undefined : await input.handoverToleranceConfirmation(tenantId, storeId);
    // Batch 15: the town under the store's name in the menu — only when store setup holds one.
    const town = input.storeTown === undefined ? undefined : (await input.storeTown(tenantId, storeId))?.trim();
    // OB-972: the "Simple shop" switch — sent only when on, so a pack from before it (or with it off) reads the same.
    const simpleShop = input.simpleShop === undefined ? false : await input.simpleShop(tenantId);
    sections['policies'] = {
      ...(simpleShop ? { simpleShop: true } : {}),
      ...(town === undefined || town === '' ? {} : { branchTown: town }),
      ...(toleranceConfirmed === undefined ? {} : { handoverToleranceConfirmed: toleranceConfirmed }),
      ...floorDevices,
      ...(staffPurchase === undefined ? {} : { staffPurchase }),
      ...(till.shopState === undefined ? {} : { shopState: till.shopState }),
      ...(till.tillDeliveryFeeProductId === undefined ? {} : { tillDeliveryFeeProductId: till.tillDeliveryFeeProductId }),
      ...(b2cQr === undefined || !b2cQr.on ? {} : { b2cDynamicQr: b2cQr }),
      ...(taxInvoice === undefined ? {} : { taxInvoice }),
      ...(fssaiLicence === undefined ? {} : { fssaiLicence: { number: fssaiLicence.number, ...(fssaiLicence.validUntil === undefined ? {} : { validUntil: fssaiLicence.validUntil }) } }),
      storeId, branchId: storeId, branchName: (await input.storeName(tenantId, storeId)) ?? storeId,
      tradingDayCutoff: settings.tradingDayCutoff, timeZone: shopZone, staleAfterSeconds: settings.staleAfterSeconds,
      countApprovalThresholdMinor: settings.countApprovalThresholdMinor, handoverToleranceMinor: settings.handoverToleranceMinor,
      cashVarianceToleranceMinor: settings.cashVarianceToleranceMinor, privacySlaDays: readStoreSettings(settings).privacySlaDays, // R3 C5 · OB-195: always 15
      warehouseId: settings.warehouseId ?? storeId,
    };
  }

  // A place is this store's when the hierarchy puts it under the store, or when it is the back store the store's own
  // settings name (a back store may sit under the company in the hierarchy).
  const ownPlaces = new Set([storeId, ...(settings?.warehouseId !== undefined && settings.warehouseId !== null ? [settings.warehouseId] : [])]);
  const placed = branchOfLocationIn(await orgStructureAdapter({ store, now }).nodes(tenantId));
  const branchOf = (locationId: string): string => (ownPlaces.has(locationId) ? storeId : placed(locationId));

  // ── products: what head office published, its category, the ledger at this store ───────────────────────────────
  const published = await catalogueAdapter({ store, now, signer: input.signer }).currentPack(tenantId);
  const masterRecords = await productMasterAdapter({ store, now }).products(tenantId);
  // the store's stock: on its floor and in its back store (every place the store holds) — the products' figure and, batch 15,
  // what the low-stock list is judged on.
  const onHand = new Map<string, number>();
  for (const row of await inventoryAdapter({ store, now }).availability(tenantId)) {
    if (branchOf(row.locationId) === storeId) onHand.set(row.productId, (onHand.get(row.productId) ?? 0) + row.onHandMinor);
  }
  if (published !== undefined) {
    const master = new Map(masterRecords.map((p) => [p.productId, p] as const));
    const barcodes = new Map<string, string[]>();
    for (const b of published.snapshot.barcodes) barcodes.set(b.productId, [...(barcodes.get(b.productId) ?? []), b.code]);
    // OB-39 "B": the store's AVERAGE BUYING COST per product (per whole unit) — what the box's Today margin is costed at. A
    // product this store never received at a cost carries none, and the box says its margin is not known (never a zero).
    const costs = await averageBuyingCosts({ store, now }, tenantId);
    sections['products'] = published.snapshot.products.map((p) => {
      const m = master.get(p.productId);
      const unitCostMinor = costs.costOf(p.productId, storeId);
      return {
        productId: p.productId, name: p.name,
        categoryId: typeof m?.primaryCategoryId === 'string' && m.primaryCategoryId !== '' ? m.primaryCategoryId : 'uncategorised',
        unitPriceMinor: p.unitPriceMinor, ...(unitCostMinor === undefined ? {} : { unitCostMinor }),
        uom: unitCode(p.baseUom), taxBps: p.taxBps, status: p.status, recallBlock: p.recallBlock === true,
        // OB-271 · A1: the HSN code head office published, so a box trading from this pack file can issue a tax invoice.
        ...(typeof p.hsnCode === 'string' && p.hsnCode.trim() !== '' ? { hsnCode: p.hsnCode } : {}),
        // SF-08 · OB-139 "A" (R3): the batches the block comes from, for the store's own screens.
        ...(p.recallBlock === true && p.blockedBatches !== undefined ? { blockedBatches: p.blockedBatches } : {}),
        barcodes: barcodes.get(p.productId) ?? [],
        availableMinor: onHand.get(p.productId) ?? 0,
        // D01-FR-06 (round 8): the app's content and synonyms, from the product master, for the customer app on this store.
        ...(m?.brand === undefined ? {} : { brand: m.brand }),
        ...(m?.appContent?.nameTa === undefined ? {} : { nameTa: m.appContent.nameTa }),
        ...(m?.appContent?.descriptionEn === undefined ? {} : { descriptionEn: m.appContent.descriptionEn }),
        ...(m?.appContent?.descriptionTa === undefined ? {} : { descriptionTa: m.appContent.descriptionTa }),
        ...(m?.appContent?.synonyms === undefined ? {} : { synonyms: m.appContent.synonyms }),
      };
    });
  }

  // ── people: the grants that reach this store, their roles, their names ─────────────────────────────────────────
  const grants = (await effectiveGrants(store, tenantId)).filter((g) => g.branchScope === 'all' || (Array.isArray(g.branchScope) && g.branchScope.includes(storeId)));
  // ADR-0034: the roles as this shop has them now — the tills and office screens decide from this copy.
  const roles = await effectiveRoleCatalogue(store, tenantId);
  sections['roles'] = roles;
  sections['roleAssignments'] = grants.map((g) => ({ userId: g.userId, roleId: g.roleId, branchScope: g.branchScope }));
  const names = new Map((await peopleAdapter({ store, now }).people(tenantId)).map((p) => [p.userId, p.displayName] as const));
  const seen = new Set<string>();
  sections['people'] = grants.filter((g) => (seen.has(g.userId) ? false : (seen.add(g.userId), true)))
    .map((g) => ({ userId: g.userId, displayName: names.get(g.userId) ?? g.userId, roleId: g.roleId }));

  // ── the work waiting: orders, receipts, bills ──────────────────────────────────────────────────────────────────
  // (The store's approvals list is not sent yet — the box-relayed decisions it serves are DF-3-b.)
  const orders = [...(await foldPurchaseOrders(store, tenantId)).values()];
  sections['purchaseOrders'] = orders.map((po) => ({ poId: po.poId, supplierId: po.supplierId, lines: po.lines.map((l) => ({ productId: l.productId, qty: l.orderedQty, unitMinor: l.unitCost.minor, ...(l.uom === undefined ? {} : { uom: unitCode(l.uom) }) })) }));
  sections['receipts'] = orders
    .map((po) => ({ poId: po.poId, lines: Object.entries(po.receivedByProduct).filter(([, qty]) => qty > 0).map(([productId, qty]) => ({ productId, qty })) }))
    .filter((r) => r.lines.length > 0);
  // PA-06 part 3b (DF-3-c-3b): the buying screen's tolerances are the match policy head office applies (OC-13; the
  // default in force until the owner sets one). WHO buys is never named here — the screen runs as the signed-in person.
  const matchPolicy = (await purchaseAdapter({ store, now }).matchPolicy(tenantId)) ?? DEFAULT_MATCH_POLICY;
  sections['buyingPolicy'] = {
    approvers: [],
    quantityToleranceBps: matchPolicy.quantityToleranceBps, priceToleranceBps: matchPolicy.priceToleranceBps, immaterialMinor: matchPolicy.immaterialMinor,
  };
  sections['supplierInvoices'] = (await purchaseAdapter({ store, now }).invoices(tenantId))
    .map((inv) => ({ invoiceId: inv.invoiceId, lines: inv.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, lineTotalMinor: l.lineTotalMinor })) }));

  // ── the screens: who is looking comes from the sign-in; the rules come from head office (DF-3-b-1) ───────────────
  for (const section of VIEWER_ONLY_SCREEN_SECTIONS) sections[section] = { permissions: [] };
  sections['dataIoPolicy'] = {
    permissions: [],
    importTemplates: [
      templateView({ spec: SUPPLIER_INVOICE_SPEC, label: SUPPLIER_INVOICE_LABEL, financial: true }),
      templateView({ spec: PRODUCT_SPEC, label: PRODUCT_LABEL, financial: false }),
      // M30 round 8: changing EXISTING products by file (previewed field by field, undone to the version replaced).
      templateView({ spec: PRODUCT_UPDATE_SPEC, label: PRODUCT_UPDATE_LABEL, financial: false }),
      ...DOMAIN_TEMPLATE_VIEWS, // OB-315
    ],
  };
  const rules = input.rules === undefined ? undefined : await input.rules(tenantId, storeId);
  if (rules !== undefined) {
    // Who may approve a price below the floor at this store: the people whose grants here carry the authority — read from
    // the grants, never a list typed into a file.
    const access = new AccessControl(roles, grants);
    const approversOf = (permission: string): string[] => [...new Set(grants.map((g) => g.userId))].filter((u) => access.can({ userId: u, permission, branchId: storeId })).sort();
    sections['checklist'] = rules.checklist.map((c) => ({ itemId: c.itemId, description: c.description, done: false, blocking: c.blocking }));
    sections['managerPolicy'] = { approvalLimitMinor: rules.approvalLimitMinor };
    sections['pricingPolicy'] = { approvers: approversOf('price.change.approve'), marginFloorBps: rules.marginFloorBps };
    sections['reportingPolicy'] = { laggingAfterMinutes: rules.reporting.laggingAfterMinutes, staleAfterMinutes: rules.reporting.staleAfterMinutes };
    // Round A: what the shop records, from the composition root's one declaration — left out when not wired (not told).
    if (input.reportingRecords !== undefined) sections['reportingRecords'] = [...input.reportingRecords];
    sections['expiryPolicy'] = { nearExpiryDays: rules.nearExpiryDays };
    sections['servicePolicy'] = { ...rules.service };
    if (settings !== undefined) {
      const period = tradingMonthIn(now(), packCalendar);
      sections['financePolicy'] = { period, tradingDayCutoff: settings.tradingDayCutoff, journalPrefixes: { ...rules.journalPrefixes } };
      // Round A: the month's state at head office and its daily Tally files — the ledger side is not sent (round-a-pack-sections).
      const month = await financeSections({ store, now }, tenantId, period);
      sections['periodState'] = month.periodState;
      sections['tallyPostings'] = month.tallyPostings;
    }
    sections['adminPolicy'] = { dormantAfterDays: rules.dormantAfterDays, permissions: [] };
    sections['aiPolicy'] = { staleAfterMinutes: rules.aiStaleAfterMinutes, period: tradingMonthIn(now(), packCalendar) };
    sections['merchandisingPolicy'] = { ...rules.merchandising, permissions: [] };
    sections['writeOffCapturePolicy'] = { permissions: [], materialThresholdMinor: rules.writeOffMaterialThresholdMinor };
  }

  // ── DF-3-b-2: the work waiting for this store's manager, from head office's own registers ──────────────────────
  // The three subjects head office APPLIES when the store's manager decides them (approve-then-apply, SP-4): a held
  // blind count, a pending stock correction, and a delivery's held excess — at this store or its back store. Each is
  // listed under the id the decision comes back with.
  const here = new Set([storeId, ...(settings?.warehouseId !== undefined && settings.warehouseId !== null ? [settings.warehouseId] : [])]);
  const counts = (await allCountReconciliations(store, tenantId)).filter((c) => here.has(c.locationId));
  const heldCounts = counts.filter((c) => c.pendingApproval === true);
  const pendingCorrections = (await adjustmentRequestAdapter({ store, now }).requests(tenantId))
    .filter((r) => r.status === 'pending' && (here.has(r.locationId) || (r.storeId !== null && here.has(r.storeId))));
  const heldExcess = (await goodsReceiptAdapter({ store, now }).all(tenantId))
    .filter((g) => here.has(g.warehouseId) && g.heldMinor > 0 && g.excessDecision === undefined);
  sections['approvals'] = [
    ...heldCounts.map((c) => ({ id: `stock_count:${c.countId}`, subjectType: 'stock_count', subjectRef: c.countId, requestedBy: c.counterId, branchId: storeId, valueMinor: Math.abs(c.valueMinor) })),
    ...pendingCorrections.map((r) => ({ id: `stock_adjustment:${r.requestId}`, subjectType: 'stock_adjustment', subjectRef: r.requestId, requestedBy: r.requestedBy, branchId: storeId, valueMinor: Math.abs(r.valueMinor) })),
    ...heldExcess.map((g) => ({ id: `goods_receipt_excess:${g.grnId}`, subjectType: 'goods_receipt_excess', subjectRef: g.grnId, requestedBy: g.receivedBy, branchId: storeId, valueMinor: null })),
  ];
  sections['countsQueue'] = counts;
  // Which catalogue head office has published — the store computer compares it with the one it holds (SF-08 hand-over).
  if (published !== undefined) sections['catalogueVersion'] = published.snapshot.version;

  // ── OB-37 · PA-06 3b(d): the warehouse phone's section — the bins and stock of this store and its back store, and the
  // deliveries this store is waiting for (issued orders naming it as the place they are delivered to). No worker is
  // named: the phone runs as the person who signed in on it (OB-30). Quantities by the one rule (PACK_QUANTITY_SCALE).
  const wh = warehouseAdapter({ store, now });
  const bins = (await wh.bins(tenantId)).filter((b) => branchOf(b.storeId) === storeId);
  const binIds = new Set(bins.map((b) => b.binId));
  const contents = Object.fromEntries(Object.entries(await wh.contents(tenantId)).filter(([key, qty]) => binIds.has(key.split('|')[0]!) && qty !== 0));
  const receipts = await goodsReceiptAdapter({ store, now }).all(tenantId);
  const asns = new Map<string, Awaited<ReturnType<typeof deliveryAsnOf>>>();
  for (const d of openDeliveriesFor(orders, storeId, branchOf)) asns.set(d.poId, await deliveryAsnOf(store, tenantId, d.poId));
  const supplierRecords = await foldSupplierRecords(store, tenantId);
  // Batch 15: every supplier's NAME (names only), so Receive, the handheld and the office screens never show a bare code.
  sections['suppliers'] = supplierNamesOf(supplierRecords.values());
  const deliveries = openDeliveriesFor(orders, storeId, branchOf).map((d) => {
    const po = orders.find((o) => o.poId === d.poId)!;
    const costOf = new Map(po.lines.map((l) => [l.productId, l.unitCost] as const));
    // One receipt per physical delivery: the next GRN number for this order (an earlier one already on file is done).
    // OB-84: never an id head office already holds a receipt under — one another store's computer booked first (before this
    // order existed) is skipped, so the store this order delivers to is never handed an id somebody else took.
    let n = receipts.filter((g) => g.poId === d.poId).length + 1;
    while (receipts.some((g) => g.grnId === `grn-${d.poId}-${n}`)) n += 1;
    const grnId = `grn-${d.poId}-${n}`;
    return {
      poId: d.poId, number: d.number, supplierId: d.supplierId, deliverToLocationId: d.deliverToLocationId, grnId,
      // Fix batch 5 · D-033: the supplier's NAME on the handheld and on Receive, never only its code (absent = no master record).
      ...(supplierRecords.get(d.supplierId)?.name === undefined ? {} : { supplierName: supplierRecords.get(d.supplierId)!.name }),
      ordered: d.lines.filter((l) => l.openQty > 0).map((l) => ({
        // already in smallest steps on the order (OB-31) — passed through, never scaled twice
        productId: l.productId, quantityMinor: l.openQty,
        unitCostMinor: costOf.get(l.productId)?.minor ?? 0, currency: costOf.get(l.productId)?.currency ?? 'INR',
      })),
      // OB-288 P3 (M07-FR-01): the supplier's advance ship notice, cached on the phone so it can be received against offline.
      ...(asns.get(d.poId) === undefined ? {} : { asn: asns.get(d.poId)! }),
    };
  });
  const only = deliveries.length === 1 ? deliveries[0]! : undefined;
  // Round 4 acceptance (M09-FR-01 put-away): what is ON HAND at the back store and in no bin there yet — the phone's
  // put-away list, from head office's ledger and bin register, so the person who puts away need not be the one who
  // received (their sign-in reloads the page, and a list kept only in the receiving page's memory was gone). Per product,
  // for products not tracked by batch (a batch-tracked product's batch is the receipt's, not derivable here — absent, said).
  const backStore = settings?.warehouseId ?? undefined;
  const goodsIn: { productId: string; batchId: null; quantityMinor: number; uom: string; state: 'on_hand'; expiry: null }[] = [];
  if (backStore !== undefined && backStore !== null) {
    const masterOf = new Map((await productMasterAdapter({ store, now }).products(tenantId)).map((p) => [p.productId, p] as const));
    const backBins = new Set(bins.filter((b) => b.storeId === backStore).map((b) => b.binId));
    const binned = new Map<string, number>();
    for (const [key, qty] of Object.entries(contents)) {
      const [binId, productId] = key.split('|');
      if (binId !== undefined && productId !== undefined && backBins.has(binId)) binned.set(productId, (binned.get(productId) ?? 0) + qty);
    }
    for (const row of await inventoryAdapter({ store, now }).availability(tenantId)) {
      const packed = published?.snapshot.products.find((p) => p.productId === row.productId);
      if (row.locationId !== backStore || packed?.batchTracked === true) continue;
      const loose = row.onHandMinor - (binned.get(row.productId) ?? 0);
      const unit = unitCode(masterOf.get(row.productId)?.baseUom ?? packed?.baseUom) ?? 'ea';
      if (loose > 0) goodsIn.push({ productId: row.productId, batchId: null, quantityMinor: loose, uom: unit, state: 'on_hand', expiry: null });
    }
  }
  // R3 D-11 (OB-141 "A"): the vendors' route sheets head office keeps for this store or its back store (the latest version
  // of each), so the door check-in on the phone can be made against a route as well as an order, offline. The rule stays
  // head office's: everything kept from a route sheet is held for a second person.
  const dsdRoutes = (await dsdCheckInAdapter({ store, now }).routeSheets(tenantId))
    .filter((r) => branchOf(r.storeId) === storeId)
    .sort((x, y) => x.routeId.localeCompare(y.routeId))
    .map((r) => ({
      routeId: r.routeId, supplierId: r.supplierId, storeId: r.storeId, version: r.version,
      lines: r.lines.map((l) => ({ productId: l.productId, expectedMinor: l.expectedMinor, ...(l.unitCostMinor === undefined ? {} : { unitCostMinor: l.unitCostMinor }), ...(l.uom === undefined ? {} : { uom: unitCode(l.uom) }) })),
    }));
  sections['warehouse'] = {
    assignmentId: `warehouse-${storeId}`, workerId: '', storeId: settings?.warehouseId ?? storeId,
    bins: bins.map((b) => ({ binId: b.binId, storeId: b.storeId, capacityMinor: b.capacityMinor, pickable: b.pickable, ...(b.zone === undefined ? {} : { zone: b.zone }) })),
    contents,
    ...(published === undefined ? {} : { barcodes: published.snapshot.barcodes.map((b) => ({ barcode: b.code, productId: b.productId, level: 'unit' })) }),
    openDeliveries: deliveries,
    dsdRoutes,
    goodsIn,
    // Exactly one delivery waiting: the phone receives against it directly; with several, the receiver chooses on the phone.
    ...(only === undefined ? {} : { grnId: only.grnId, poId: only.poId, ordered: only.ordered }),
  };

  // ── the store's devices: head office's fleet register for this store, with any enrolment code's FINGERPRINT and expiry
  // (never the code). The box enrols a phone against exactly this — no longer a list an operator copies into a file.
  sections['devices'] = (await deviceRegistryAdapter({ store, now }).fleet(tenantId))
    .filter((d) => branchOf(d.branchId) === storeId)
    .map((d) => ({
      deviceId: d.deviceId, kind: d.kind, status: d.status, label: d.label, branchId: d.branchId,
      ...(d.enrolment === undefined ? {} : { enrolment: { codeHash: d.enrolment.codeHash, expiresAt: d.enrolment.expiresAt } }),
    }));

  // ── OB-81 "A": each till's bill-number prefix head office issued for THIS store (6-digit count, ≤ 16 characters), and how
  // many stores the business has — a till with none keeps the box's own numbering only while there is one store.
  // OB-85 · verifier r17: each series also says how far head office has banked under it (`bankedThrough`), and a one-store
  // business says how far each till's own `R-<lane>-` numbering was banked — so a REPLACED box (its disk lost) resumes above
  // what head office holds and never repeats a bill number. Read-only.
  // Verifier r18 OB85-2: incremental (a snapshot per stream position, O(prefixes) plus a short tail) — and item 6: with what
  // this store's own boxes say they GAVE (a voided bill keeps its number).
  const banked = await bankedReceiptCounts(store, tenantId, { storeId, ...(input.snapshots === undefined ? {} : { snapshots: input.snapshots }) });
  const issuedSeries = (await issuedReceiptSeries(store, tenantId, storeId)).map((s) => ({ ...s, bankedThrough: banked.get(s.prefix) ?? 0 }));
  if (issuedSeries.length > 0) sections['receiptSeries'] = issuedSeries;
  const storesInBusiness = (await orgStructureAdapter({ store, now }).nodes(tenantId)).filter((n) => n.kind === 'branch').length;
  const boxSeriesBankedThrough: Record<string, number> = {};
  if (storesInBusiness === 1) {
    for (const [prefix, count] of banked) {
      const lane = /^R-(.+)-$/.exec(prefix)?.[1];
      if (lane !== undefined) boxSeriesBankedThrough[lane] = count;
    }
  }
  // OB-847 · OB-845 A: format A from the version that brings it — this store's number, each till's lane code (given
  // automatically) and every format-A range head office holds banked here, so the box numbers 1L01/26-27/00001 offline.
  const formatA = input.tillFormatA === false ? undefined : await formatAPackSection(store, now, tenantId, storeId, banked);
  sections['receiptNumbering'] = { storesInBusiness, ...(Object.keys(boxSeriesBankedThrough).length === 0 ? {} : { boxSeriesBankedThrough }), ...(formatA === undefined ? {} : { formatA }) };

  // ── the store's own exception thresholds ───────────────────────────────────────────────────────────────────────
  sections['lossPreventionRules'] = await lpRulesAdapter({ store, now }).rules(tenantId);

  // ── FUL-11 (M04 · D02): merchandising's planning and stock facts, from head office's own registers ──────────────────
  // The merchandising screen used to be fed these only by the demo builder; a store set up from head office got none, so
  // every refill task was a wish and every range check ran on nothing. Each is read from the register that holds it, and
  // left OUT when head office holds nothing (the screen then says it was not told — never an empty answer):
  //   shelfLocations ← the store's published shelf map;  planogram / shelfAssignments ← the plan IN FORCE today;
  //   shelfCounts ← every shelf count taken;  backstock ← the stock ledger at the store's back store;
  //   assortment ← the store's effective-dated range decisions;  displayContracts / fundingReceivedMinor ← the supplier
  //   display contracts for this store and what FINANCE has received against each (display-funding journals).
  // Wave 2: space areas and sales / margin by area ← the store's floor plan in force and this shop month's banked sales
  // (the Floor heat map's own fold); left out when the store has no floor plan (the screen then names the gap).
  const shelf = planogramStoreAdapter({ store, now });
  const map = await shelf.shelfMap(tenantId, storeId);
  if (map !== undefined) sections['shelfLocations'] = map.locations;
  const plan = inForcePlanogram(await shelf.planograms(tenantId, storeId), now(), shopZone); // R16-A: the plan in force on the SHOP's today
  if (plan !== undefined) {
    sections['planogram'] = plan;
    sections['shelfAssignments'] = plan.assignments;
  }
  const shelfCounts = await shelfCountAdapter({ store, now }).counts(tenantId, storeId);
  if (shelfCounts.length > 0) sections['shelfCounts'] = shelfCounts;
  const backStoreId = settings?.warehouseId ?? null;
  if (backStoreId !== null && backStoreId !== storeId) {
    const backstock: Record<string, number> = {};
    for (const row of await inventoryAdapter({ store, now }).availability(tenantId)) {
      if (row.locationId === backStoreId) backstock[row.productId] = (backstock[row.productId] ?? 0) + row.onHandMinor;
    }
    sections['backstock'] = backstock;
  }
  // B6 (roadmap v2.1): the store's weighing scales and the lanes each weighs for — the till refuses weight from a lapsed stamp.
  const scales = await weighingScalesSectionFor(store, now, tenantId, storeId);
  if (scales !== undefined) sections['weighingScales'] = scales;
  // OB-172 (D-6 · OB-164): the receiving checklist the dock offers with no network, and which products need it.
  const receiving = await receivingChecklistSectionFor(store, now, tenantId, storeId);
  if (receiving !== undefined) sections['receivingChecklist'] = receiving;
  // B4 · OB-504: the PACKED products — always sent, so a screen tells "none are packed" from "not told".
  sections['packedProductIds'] = await packedProductIdsFor({ store, now }, tenantId);
  // Batch 20a · R7 (M03-FR-02): each counted product's case sizes, so Receive (office) takes "4 cases × 12" offline — always sent.
  sections['casePacks'] = await casePacksFor({ store, now }, tenantId);
  const range = await assortmentAdapter({ store, now }).entries(tenantId, storeId);
  if (range.length > 0) sections['assortment'] = range;
  const contracts = (await spacePerformanceAdapter({ store, now }).contracts(tenantId)).filter((c) => c.storeId === storeId);
  if (contracts.length > 0) {
    sections['displayContracts'] = contracts;
    const received = await displayFundingAdapter({ store, now }).fundingReceived(tenantId);
    sections['fundingReceivedMinor'] = Object.fromEntries(contracts.map((c) => [c.contractId, received[c.contractId]?.minor ?? 0]));
  }

  const space = await floorPlanSpaceSection({ store, now, ...(input.calendar === undefined ? {} : { calendar: input.calendar }) }, tenantId, storeId);
  if (space !== undefined) {
    sections['spaceAreas'] = space.spaceAreas;
    sections['salesByAreaMinor'] = space.salesByAreaMinor;
    sections['marginByAreaMinor'] = space.marginByAreaMinor;
  }

  // OB-288 P4 (R8-9 · OB-316): the rollout switches — always sent once wired, so a till tells "nothing on" from "not told".
  if (input.rollout !== undefined) sections['rollout'] = await input.rollout(tenantId, storeId);
  // OB-500 · OB-501 (R7-A): the till's price-cut rules and the app version policy, signed with everything else.
  if (input.tillControls !== undefined) sections['tillControls'] = await input.tillControls(tenantId, storeId);
  if (input.versionPolicy !== undefined) {
    const policy = await input.versionPolicy(tenantId);
    if (policy !== undefined) sections['versionPolicy'] = policy;
  }
  // ── Round 7 · OB-507 · OB-502 (M25-FR-01/03): the store's committed roster (staff see their shift with the line down) and
  // its people's food-handling certificates (the box refuses food-handling work in a lapsed certificate's name, offline).
  // Each left out when head office holds no roster for the store — the box then says it was not told.
  const roster = await rosterPackSection(store, now, tenantId, storeId);
  if (roster !== undefined) sections['roster'] = roster;
  const certificates = await certificationsPackSection(store, now, tenantId, storeId);
  if (certificates !== undefined) sections['certifications'] = certificates;
  // ── Screen gap audit (31 Oct 2026) Round A: the Waste page's write-offs at this store and the Category rules page's
  // categories, from head office's own registers. Always sent (an empty list is "nothing recorded yet", which the page now
  // says — never "all clear"); a box on an older pack still says it was not told.
  sections['wasteWriteOffs'] = await wasteWriteOffsSectionFor(store, now, tenantId, storeId, branchOf, packCalendar); // OB-565: last 30 shop days
  sections['categoryPolicyCategories'] = await categoryPolicySectionFor(store, now, tenantId);

  // ── Round A (screen gap audit, 31 Oct 2026): the office pages head office never fed (round-a-pack-sections.ts) ─────
  // Products and pricing: the category register and the whole product master (one stream, already read above).
  const masterSections = await catalogueMasterSections({ store, now }, tenantId, masterRecords);
  sections['categories'] = masterSections.categories;
  sections['productMaster'] = masterSections.productMaster;
  // Expiry and recalls: this store's batches (floor and back store) with their expiry, and every recall.
  const uomOf = new Map(masterRecords.map((p) => [p.productId, p.baseUom] as const));
  const expiry = await expirySections({ store, now }, tenantId, (locationId) => branchOf(locationId) === storeId, (productId) => uomOf.get(productId));
  sections['batches'] = expiry.batches;
  sections['recalls'] = expiry.recalls;
  if (expiry.batchesWithoutExpiry > 0) sections['batchesWithoutExpiry'] = expiry.batchesWithoutExpiry;
  // GST reconciliation: the e-invoice and e-way bill queue — OB-568: what needs attention, plus the current and the previous
  // GST return month (the shop's calendar), never the whole history.
  const gstMonth = tradingMonthIn(now(), packCalendar);
  sections['gstReconciliationQueue'] = await gstReconciliationQueueSection({ store, now }, tenantId, [gstMonth, monthBefore(gstMonth)]);
  // OB-630 (owner, 1 Nov 2026): this store's reorder settings — each product's settings in force with every earlier
  // version (who, when, why), read from head office's own register (M09-FR-02) — so the Buying page's Reorder tab shows
  // the box's copy, said as a copy and how old, when head office cannot be reached (P-01 · P-08). Always sent for the
  // store: an empty list is head office's own answer "none kept yet"; a box on an older pack says it was not told.
  const reorderInForce = parametersAt(await replenishmentParametersAdapter({ store, now }).versions(tenantId), storeId);
  sections['reorderSettings'] = { storeId, products: reorderInForce }; // no build time inside: the content hash must not change when nothing did (PA-06 renewal)
  // Batch 15: the items at or below their reorder point, on head office's own stock figures — Today's Low stock card.
  const namesById = new Map(masterRecords.map((p) => [p.productId, p] as const));
  const publishedById = new Map((published?.snapshot.products ?? []).map((p) => [p.productId, p] as const));
  sections['lowStock'] = lowStockSectionOf(reorderInForce.map((r) => r.current), onHand, (productId) => {
    const name = publishedById.get(productId)?.name ?? (namesById.get(productId) as { name?: string } | undefined)?.name;
    const uom = namesById.get(productId)?.baseUom ?? publishedById.get(productId)?.baseUom;
    return { ...(name === undefined ? {} : { name }), ...(uom === undefined ? {} : { uom: unitCode(uom) }) };
  });
  // W3 · OB-673 · OB-677: the coupons and gift cards the till judges offline (till-vouchers-adapters.ts) — no build time inside.
  // U7 · OB-727: the disputed supplier claims for the Today page — two counts, no build time inside.
  if (input.supplierClaimDisputes !== undefined) sections['supplierClaimDisputes'] = await input.supplierClaimDisputes(tenantId);
  if (input.tillVouchers !== undefined) {
    sections['coupons'] = await couponPackSectionFor({ store, now }, tenantId, shopZone);
    sections['giftCards'] = await giftCardPackSectionFor({ store, now }, tenantId, await input.tillVouchers.giftCardOfflineCapMinor(tenantId));
  }
  return sections;
}
