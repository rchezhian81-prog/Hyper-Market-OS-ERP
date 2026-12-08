// Browser entry — the bundler's input for the store manager screen (`pnpm build:erp`). It wires a
// real `ManagerSession` and attaches it as `window.managerSession`, which `web/app.js` binds to.
//
// ── What this screen may and may not assume ─────────────────────────────────
//
// The manager's browser can see its own tab and nothing else. It cannot see the lanes' queues, the
// edge's outbox, or the exception register — those live on the store box, and the ERP server hands
// them over as a **last-synced payload** (`window.managerData`), the same pattern the owner app
// uses for the daily brief.
//
// **When that payload is absent, every register answers "not known", and the day cannot close.**
// That is not a degraded mode to be tidied up later; it is the correct answer. A manager screen
// that reported "0 exceptions" because it was not plugged in yet would let somebody lock a trading
// day on the strength of a page that had never spoken to the store.
//
// The stock ledger and outbox here are this session's own: a receipt or a count booked from this
// screen is committed locally and queued, and the sync agent drains it. Nothing in this file calls
// the network in a path a person waits on.

import { listFile, listFileName, isPersonalKey, maySeePersonal, recordDownload, flushPending } from './list-download';
import { openPrint, openLayoutPrint } from './print-documents-browser';
import { createReceiptPrefixSession, type ReceiptPrefixSession, type ReceiptPrefixesRead } from './receipt-prefix-session';
import { InMemoryLedgerStore, Ledger } from '../../../packages/ledger/src/ledger';
import { SyncOutbox } from '../../../packages/sync/src/outbox';
import { openDeviceOutbox, guardedStore } from '../../../packages/sync/src/device-outbox';
import { wireLpWorkforcePages } from './lpw-browser-wiring';
import { refusalWords as refusalWordsOf, whatHappenedWords, nextSafeActionWords, causeOf, headOfficeSaid } from './refusal-words'; // U2: the one source of the three-part refusal words, for the chrome too
import { wireR7dPages } from './r7d-browser-wiring'; // Round 7 · OB-507 attendance, OB-502 food-handling check
import { wireCommercialDeskPages } from './commercial-desks-browser-wiring'; // OB-288 commercial desks
import { createFreeSampleSession, freeSampleWords, freeSampleOutcomeWords } from './free-sample-session'; // FG-4 · OB-386 free samples
import { createGstDeskSession, gstDeskWords, gstDeskOutcomeWords, rupeesOf as gstDeskRupees, monthDates as gstDeskMonthDates, fyOfMonth as gstDeskFyOfMonth } from './gst-desk-session'; // W5 · the GST and statutory tax desk
import { createContractExpirySession, contractExpiryWords, contractExpiryOutcomeWords, windowWords as contractWindowWords, dueWords as contractDueWords } from './contract-expiry-session'; // FG-4 · M04-FR-04 / M06-FR-03
import { wireOwnerReportingPages } from './owner-reporting-browser-wiring'; // OB-288 lane 4 · P2
import { wireSaasPages } from './saas-browser-wiring'; // OB-288 P4: Trial switches and shop account
import { readReceivingChecklistSetup, type ReceivingChecklistSetup } from '../../../packages/facilities/src/food-safety';
import { drainToBox, boxStatus } from '../../../packages/sync/src/device-drain';
import {
  DATE_ORDERS, OLD_ERP_FILE_MAX_BYTES, OLD_ERP_REPORTS, columnValuesOf, headerKey, headerRowOf, judgeMapping, oldErpTemplateCsv,
} from '../../../packages/migration/src/old-erp-reports';
import type { BoxItemStatus } from '../../../packages/sync/src/device-relay';
import { makeTradingDayRule } from '../../../packages/calendar/src/trading-day';
// OB-606: every page's "today", month and shown dates at the SHOP's clock (the zone the store computer told the page).
import { shopDay, servedShopZone, type ShopDay } from '../../../packages/calendar/src/shop-day';
import { openCatalogueStock, type CatalogueStock } from './catalogue-stock';
import { storePullMaxMinutes } from '../../../packages/sync/src/pull-timing';
import {
  APPROVE_REASONS,
  REJECT_REASONS,
  createManagerSession,
  disconnectedPorts,
  notKnown,
  type ApprovalRegister,
  type BoxCloseOutcome,
  type DecisionReasonCode,
  type ManagerConfig,
  type ManagerPorts,
  type OpenDelivery,
  type ManagerSession,
  type Register,
  type RegisterItem,
} from './manager-session';
import type { ApprovalRequest } from '../../../packages/approvals/src/approvals';
import { attachCharts } from '../../../packages/ui/src/charts'; // UI-3: the one chart drawing
import { readLiveCounts, todayLiveFigures, overShortStillOpen } from './today-live-counts'; // screen gap audit Round A: Today's head-office counts
import {
  createBuyingSession,
  type BuyingPorts, type BuyingSession, type InvoiceLine,
  type ProposePurchaseOrderPort, type ProposePurchaseOrderOutcome,
} from './buying-session';
import {
  createCatalogueSession, priceChangeRequestBody, promotionLaunchBody, tillDeliveriesOf,
  type CataloguePorts, type CatalogueSession,
  type PromotionLaunchPort, type PromotionLaunchOutcome, type PromotionDefinitionPort,
  type PriceChangeCloudPort, type PriceChangeCloudOutcome, type MrpReplacePort, type MrpReplaceOutcome, type HeadOfficeMrp,
} from './catalogue-session';
import { bootWarehouseSupervisor, type SupervisorData, type WarehouseSupervisorSession } from './warehouse-supervisor-session';
import type { Category, ProductRecord } from '../../../packages/product/src/index';
import type { CostRegister, PriceEntry } from '../../../packages/price-list/src/index';
import type { Promotion } from '../../../packages/promotions/src/index';
import type { Money } from '../../../packages/contracts/src/money';
import {
  Assortment, ShelfMap,
  type AssortmentEntry, type DisplayContract, type Planogram, type ShelfAssignment,
  type ShelfCount, type ShelfLocation, type SpaceArea,
} from '../../../packages/merchandising/src/index';
import {
  createMerchandisingSession,
  type MerchandisingPorts, type MerchandisingSession, type MerchandisingDevice, type RefillIndentPort,
} from './merchandising-session';
import { createUnsellableSession, type UnsellableSession, type UnsellableData } from './unsellable-session';
import {
  createFinanceCloseSession, browserFinanceCloseHttp, closeWords, rupees, paiseOf, sayOutcome, flagWords, paymentStateWords, conflictWords,
  type FinanceCloseSession,
} from './finance-close-session';
import { createCashierProductView, NAME_PRICE_BARCODE, type CashierProductView } from './catalogue-cashier-view';
import { createMonthCloseSession, MONTH_CLOSE_PERMISSION, type MonthClosePorts, type MonthCloseSession } from './month-close-session';
import { createCompetitorPriceSession, browserCompetitorHttp, competitorWords, gapWords, competitorOutcomeWords, COMPETITOR_SOURCES, type CompetitorPriceSession } from './competitor-price-session';
import { createScaleRulesSession, scaleRuleWords, describeScaleRule, scaleRuleOutcomeWords, setByWords, SCALE_VALUE_KINDS, type ScaleRulesSession } from './scale-label-rules-session';
import {
  createReportingSession,
  type DayTotal, type ReportableSale, type ReportingPorts, type ReportingSession, type ReportCover, type ItemSales,
} from './reporting-session';
import { figureNameIn } from '../../../services/reporting/src/index';
import { AccessControl, type Role, type RoleAssignment } from '../../../packages/rbac/src/index';
import {
  createServiceSession, type ServicePorts, type ServiceSession,
} from './service-session';
import type { OriginalSale, RecordedReturn } from '../../../packages/returns/src/index';
import type { SatisfactionScore, ServiceCase, SlaPolicy } from '../../../packages/service-desk/src/index';
import {
  createExpirySession, type ExpiryPorts, type ExpirySession, type RecallRecord,
  type RecallCloudPort, type RecallCloudResult,
} from './expiry-session';
import type { Batch } from '../../../packages/fefo/src/index';
import {
  createFinanceSession, periodCloseRequestBody, periodReopenRequestBody,
  type FinancePorts, type FinanceSession, type MonthActionResult, type FinancePlan,
} from './finance-session';
import {
  createGstReconciliationSession, type GstReconciliationPorts, type GstReconciliationSession, type QueueRow as GstQueueRow,
} from './gst-reconciliation-session';
import {
  createPayrollSession, type PayrollPorts, type PayrollSession, type EmployeeInput as PayrollEmployeeInput,
} from './payroll-session';
import { wireR4Screens } from './r4-screens-browser-wiring'; // QG-02 lane 1 R4
import { wireBuyingAndStockScreens } from './buying-stock-browser-wiring'; // Round 4b: buying and stock
import { createStaffingSession, staffingWords, staffingOutcomeWords, queueRows as staffingQueueRows, roleWords as staffingRoleWords, STAFFED_QUEUES } from './exception-queue-staffing-session'; // OB-676
import { wireSalvageAndCompareScreens } from './salvage-compare-browser-wiring'; // M28-FR-02 · M28-FR-03 · M29-FR-02
import { wireShelfTagsAndQuotations } from './shelf-quotes-browser-wiring'; // R7-C · OB-505 · OB-506
import { wireCertificates } from './certificates-browser-wiring'; // R8-C · OB-522
import { wireFindings } from './findings-browser-wiring'; // OB-609
import { wireRfqAndClaims } from './u6-rfq-claims-browser-wiring'; // U6 · M06-FR-02 RFQ to suppliers · M07-FR-03 / M24-FR-02 supplier claims
import { wireStockScreens } from './u6-stock-screens-browser-wiring'; // U6 (7 Nov 2026)
import { wireBankReconciliation } from './bank-reconciliation-browser-wiring'; // U6 · M23-FR-03
import { wirePayablesReceivables } from './payables-receivables-browser-wiring'; // U6 · M23-FR-01
import { wireKeys } from './keys-browser-wiring'; // U6 · §27 Admin/Security keys · M32-FR-03
import { wireEsl } from './esl-browser-wiring'; // U6 · §27 label/ESL: the Electronic shelf labels page
import { wireUsers, roleAwareDecide } from './users-browser-wiring'; // Round 4c · Users & roles; CR-01 step 4c-2
import { wireRound4c } from './r4c-browser-wiring'; // Round 4c · people and administration
import { wireRound4d } from './r4d-browser-wiring'; // Round 4d · money, facilities and production
import { wireWave3Catalogue } from './w3-catalogue-browser-wiring'; // W3 · catalogue and pricing
import { wireW3Customers } from './w3-customers-browser-wiring'; // W3 · customers: data requests, value, messages, limits, gift cards
import { wireAutoApprove } from './auto-approve-browser-wiring'; // CR-01 OI-12 · the owner's auto-approve limits
import { wireU6Crm } from './u6-crm-browser-wiring'; // U6 · CRM: compensation for approval, satisfaction, consent check
import { wireW3SecOps } from './w3-secops-browser-wiring'; // Wave 3 · security, people and operations
import { wireW3TrainingChecks } from './w3-training-checks-browser-wiring'; // Wave 3 · OB-675 Training checks (QG-02)
import { wireW4Production } from './w4-production-browser-wiring'; // W4 · M11 plan, batch trace and production costs
import { wireW3Money } from './w3-money-browser-wiring'; // W3 · money: card, UPI and bank; rebate accruals; owed to customers
import { wireW4Finance } from './w4-finance-browser-wiring'; // W4 · WF-05: the bill's second check, debit notes, supplier bills in the books and for Tally
import { wireW5People } from './w5-people-browser-wiring'; // W5 · payroll checks (compute and show), working time, HR registers, POSH register
import { wireW5Platform } from './w5-platform-browser-wiring'; // W5: platform, access, approvals and data-import sections
import { wireW3Orders } from './w3-orders-browser-wiring'; // W3 · online orders desk and delivery area (M18 · D05-FR-03)
import { wireW3Migration } from './w3-browser-wiring'; // W3 · the Old system checks page (MG-01/03/07/08/09/11/12)
import { wireW5Compliance } from './w5-compliance-browser-wiring'; // W5 · EPR records, licences/controls/findings, legal holds and evidence pack
import { wireW5Books } from './w5-books-browser-wiring'; // W5 · the accountant's books and the commercial ledgers (M23 · M22 · M27 · M24 · M15-FR-03)
import { wireW5StoreOps } from './w5-store-ops-browser-wiring'; // W5 · store operations: policy numbers, indents, DSD, OSA, trace requests, costs, bins, facilities, LP
import { wireW5Customers } from './w5-customers-browser-wiring'; // W5 · customers, privacy, service desk and online orders
import { createPayrollLiveSession, payrollLiveWords, payrollLiveOutcome, payRunRows, holdWords as payrollHoldWords, rupees as payrollLiveRupees, type PayrollLiveSession } from './payroll-live-session'; // OB-380
import {
  createPayrollEssSession, type PayrollEssPorts, type PayrollEssSession,
} from './payroll-ess-session';
import {
  createCategoryPolicySession, type CategoryPolicyPorts, type CategoryPolicySession,
} from './category-policy-session';
import {
  createEssSession, type EssPorts, type EssSession, type EssRoster, type EssPayslip,
} from './ess-session';
import {
  createGstReturnsSession, headOfficeOverFetch, type GstReturnsPorts, type GstReturnsSession, type ReturnRow as GstReturnRow,
  type HeadOfficeCall,
} from './gst-returns-session';
import {
  createWasteReviewSession, type WasteReviewPorts, type WasteReviewSession, type WriteOffRow,
} from './waste-review-session';
import {
  createWriteOffCaptureSession, writeOffRequestBody,
  type WriteOffCapturePorts, type WriteOffCaptureSession, type WriteOffCapturePort, type WriteOffPostResult, type LossToValue, type LossValueRead,
} from './write-off-capture-session';
import { DEFAULT_WRITE_OFF_THRESHOLD_MINOR } from '../../../packages/waste/src/waste';
import {
  createCountsReviewSession, type CountsReviewPorts, type CountsReviewSession, type CountRow,
} from './counts-session';
import {
  createDataQualityInboxSession,
  type DataQualityInboxPorts, type DataQualityInboxSession, type DataQualityWorklistData,
  type DataQualityDismissPort, type DismissOutcome,
} from './data-quality-inbox-session';
import {
  createOperationsInboxSession,
  type OperationsInboxPorts, type OperationsInboxSession, type OperationsWorklistData,
  type OperationsDismissPort,
} from './operations-inbox-session';
import {
  createLpInboxSession,
  type LpInboxPorts, type LpInboxSession, type LpWorklistData, type LpCloseCasePort, type CloseResult,
} from './loss-prevention-inbox-session';
import {
  createSubExceptionInboxSession,
  type SubExceptionInboxSession, type SubExceptionInboxPorts, type SubExceptionWorklistData, type SubExceptionActionPort,
  type ActionResult as SubExceptionActionResult,
} from './substitution-exception-inbox-session';
import {
  createDayBookSession,
  type DayBookSession, type DayBookPorts, type DayBookReadData, type DayBookPostPort, type DayBookPostBody,
  type PostResult as DayBookPostResult,
} from './day-book-session';
import { createDayEvidenceSession, openDayEvidencePorts, type DayEvidenceSession } from './day-evidence-session'; // M14-FR-04
import {
  createDocumentTemplatesSession,
  type DocumentTemplatesSession, type DocumentTemplatePorts, type DocumentTemplateActPort, type TemplateRegisterData, type TemplateKindData,
  type TemplateVersionView, type ActResult as DocumentTemplateActResult,
} from './document-templates-session';
import {
  createReturnGovernanceSession,
  type ReturnGovernancePorts, type ReturnGovernanceSession, type ReturnGovernanceData as ReturnGovernanceExceptions,
} from './return-governance-session';
import {
  createRosteringSession,
  type RosteringPorts, type RosteringSession, type RosteringData, type AssignPort, type AssignResult, type RosteringConfig,
} from './rostering-session';
import {
  createChecklistSession,
  type ChecklistPorts, type ChecklistSession, type ChecklistData, type StoredChecklist,
  type SubmitChecklistPort, type SubmitResult as ChecklistSubmitResult, type TickChecklistPort, type TickResult,
} from './checklist-session';
import {
  createProductionSession,
  type ProductionPorts, type ProductionSession, type ProductionData, type ProductionRun,
  type ReleasePort, type ReleaseResult,
} from './production-session';
import {
  createProductionTasksSession,
  type ProductionTasksSession, type RunCommitPort, type LabelPort, type TaskPostResult, type WeighPort, type SavedWorkRow,
} from './production-tasks-session';
import { createProductionQueue, openBoxLabelPort, type ProductionQueue } from './production-queue';
import { boxClockView } from './box-clock-view';
import { createFoodSafetyQueue, FOOD_SAFETY_COPY, type FoodSafetyQueue, type HeldFoodSafety } from './food-safety-queue';
import { createQualityReleaseQueue, QUALITY_RELEASE_COPY, type QualityReleaseQueue, type HeldQualityHolds } from './quality-release-queue';
import {
  createFacilitiesSession,
  type FacilitiesPorts, type FacilitiesSession, type FacilitiesData, type OverdueTask,
  type CompletePort, type CompleteResult,
  type VerifyPort as FacilitiesVerifyPort, type VerifyResult as FacilitiesVerifyResult,
} from './facilities-session';
import {
  createCashOfficeSession,
  type CashOfficePorts, type CashOfficeSession, type CashOverShortData, type OverShortView, type WorklistRead,
  type OverShortSignOffPort, type SignOffResult,
} from './cash-office-session';
import {
  createRiskAcceptanceSession,
  type RiskAcceptancePorts, type RiskAcceptanceSession, type BlockedGatesData, type GateBlockView,
  type RiskAcceptPort, type AcceptResult, type AcceptanceState, type ReviewerNamePort, type NameResult,
} from './risk-acceptance-session';
import {
  createDayReopenSession,
  type DayReopenPorts, type DayReopenSession, type DayReopenData, type LockedDayView,
  type DayReopenPort, type ReopenResult,
} from './day-reopen-session';
import {
  createStockHealthSession,
  type StockHealthPorts, type StockHealthSession, type StockHealthData,
} from './inventory-health-session';
import {
  createStoredValueOversightSession,
  type StoredValueOversightPorts, type StoredValueOversightSession, type StoredValueOversightData,
  type DoubleSpendView, type VelocityFlagView, type LiabilityReconciliationView,
} from './stored-value-session';
import {
  createIntegrationHealthSession,
  type IntegrationHealthPorts, type IntegrationHealthSession, type IntegrationHealthData,
  type AdapterHealthView, type AdapterHealthState,
} from './integration-health-session';
import {
  createGoodsReceiptSession, receiptQuantitiesByUom, receiptItemLines, receiptsMatching, receiptLookupProblem, type GrnReturnLineView, type GrnLineReturnPort, type LineReturnPostResult,
  type GrnLineDispatchPort, type LineDispatchPostResult, type GrnReturnDispatchView,
  type GoodsReceiptPorts, type GoodsReceiptSession, type GoodsReceiptData, type GrnRecordView, type GrnDiscrepancyView, type GrnDiscrepancyOwnerView,
  type GrnBillMatchPort,
} from './goods-receipt-session';
import { openGrnBillMatchPort, billCostsOfReceipt } from './goods-receipt-bill-match'; // R9-A · OB-534
import {
  createSuppliersSession,
  type SuppliersPorts, type SuppliersSession, type SuppliersData, type SupplierRowView, type SupplierAttentionReason,
  type SupplierApprovePort, type SupplierProposePort, type ApprovePostResult, type ProposePostResult,
} from './suppliers-session';
import { createSupplierBillsSession, browserHeadOfficeCall, type SupplierBillsSession } from './supplier-bills-session';
import { createOpenToBuySession, type OpenToBuySession } from './open-to-buy-session';
import { createPaymentFactsReader, type PaymentFactsReader } from './payment-approval-facts'; // D-049
import { GST_JOBS, GST_JOB_WORDS, partsHiddenFor, gstJobOf, mmyyyyOf, monthInputOf } from './gst-jobs'; // D-051
import { createOrdersToIssueSession, ORDERS_TO_ISSUE_WORDS, type OrdersToIssueSession } from './orders-to-issue-session'; // D-042
import {
  createIndentsSession,
  type IndentsPorts, type IndentsSession, type IndentsData, type IndentRowView, type IndentLineView, type IndentIssueView, type IndentProductOption,
  type IndentApprovePort, type ApprovePostResult as IndentApprovePostResult, type IndentBoxWords,
  type IndentResolvePort, type ResolvePostResult as IndentResolvePostResult,
} from './indents-session';
import {
  createDataIoSession, exportReplyOf,
  type DataIoPorts, type DataIoSession, type ExportDomainView, type ExportAuditView, type ExportPeriodInput, type ExportReply,
  type LoadedJobsRead, type LoadedJobsPageRead, type LoadedJobView, type UndoRequest, type RowChangeView,
  type ExportResult, type ValidateResult, type CommitResult, type ImportPreviewView,
} from './data-io-session';
import {
  createApprovalsSession,
  type ApprovalsPorts, type ApprovalsSession, type ApprovalInboxView, type ApprovalRequestView, type ApprovalStatus, type ApprovalNames,
  type ApprovalAsk, type AskResult, type InboxRead, type DecideResult, type DecisionWord, type Refused, type StockChangeMade,
} from './approvals-session';
import { createCountPlansSession, type CountPlansSession } from './count-plans-session';
import { createTransfersSession, type TransfersSession } from './transfers-session';
import { headOfficeHttp, type HeadOfficeHttp } from './head-office-http';
import {
  createWorkforceInboxSession,
  type WorkforceInboxPorts, type WorkforceInboxSession, type WorkforceWorklistData,
  type WorkforceDismissPort,
} from './workforce-inbox-session';
import {
  createFleetSession, type FleetPorts, type FleetSession, type FleetDeviceRow, type FleetSummaryRollup,
} from './fleet-session';
import type { DeviceChangeCommand } from './fleet-device-command';
import { deviceChangeRequest, type FleetDeliveryPort } from './fleet-device-delivery';
import { fleetVersionExceptionsPort, type FleetVersionExceptionsPort } from './fleet-version-exceptions'; // R10-A · OB-540
import { fleetHealthPort, type FleetHealthPort } from './fleet-health-read'; // W6 · M33-FR-04
import { fleetEnrolmentPort, type FleetEnrolmentPort } from './fleet-enrolment-code'; // C1 · D-171 · OB-947
import {
  createProductPublishReviewSession, type ProductPublishReviewPorts, type ProductPublishReviewSession,
} from './product-publish-review-session';
import { deliverOnePublish, type PublishAnswer, type PublishDeliveryPort, type PublishHttp } from './product-publish-delivery';
import type { ProductPublishPayload, ProductPublishBarcode } from './catalogue-publish-command';
import type { CategoryPolicy } from '../../../packages/product/src/index';
import {
  foldPayRun, buildPayslip, resolveStatutoryParams, DEFAULT_STATUTORY_SCHEDULE,
  type PayRunAggregate, type PayrollTotals, type SettlementInput as PayrollSettlementInput,
  type Payslip as PayrollPayslip, type Settlement as PayrollSettlement,
} from '../../../packages/payroll/src/index';
import type { LedgerSide, QueuedPosting } from '../../../packages/period-close/src/index';
import {
  createAdminSession, SUPPORT_DECIDE_PERMISSION,
  type AdminPorts, type AdminSession, type SupportAccessPort, type SupportAccessState, type SupportDecision,
  type SupportDecisionResult, type SupportEndResult, type SupportRead,
} from './admin-session';
import {
  createPeopleSession, PERSON_PROVISION_PERMISSION,
  type IssueResult, type PeoplePort, type PeopleRead, type PeopleSession, type PersonRow,
} from './people-session';
import {
  createOutsideLoginsSession, OUTSIDE_KIND_SEGMENT,
  type OutsideKind, type OutsideLoginRow, type OutsideLoginsPort, type OutsideLoginsSession, type OutsideRead, type OutsideWrite,
} from './outside-logins-session';
import { createSetupSession, type SetupSession } from './setup-session';
import {
  SetupEditController, editorFor, parseDraft, saveResultFromError, type SaveResult,
} from './setup-editing';
import type { SetupStatus } from '../../../packages/tenant/src/index';
import type { Device, SupportAccessRequest, SupportAction, SupportSession, VersionPolicy } from '../../../packages/platform-admin/src/index';
import {
  createAiSession, type AiPorts, type AiSession, type PendingProposal,
} from './ai-session';
import { aiControlView, pullRequest, liftRequest, decisionRequest, withoutIt, enableRequest, budgetRequest, agentBudgetRequest, toActWords, type AiViewer } from './ai-control';
import type { AgentBudget, KillSwitch, UsageEntry } from '../../../packages/ai/src/index';
import {
  createMigrationSession, type MigrationPorts, type MigrationSession, type DaySignatureView, type WitnessView,
} from './migration-session';
import type { BackupStanding, RollbackLimits } from '../../../packages/migration/src/rollback-limits'; // MG-11
import type {
  ControlTotal, HistoryExclusion, LegacyArchive, LegacySource, MigrationException,
  ParallelDayResult, ParallelDifference, TeamMember,
} from '../../../packages/migration/src/index';
// From the specific module, not the `@sre/identity` barrel (which re-exports node:crypto-using engines that
// break the browser bundle). Type-only here, but kept off the barrel for consistency with admin-session.
import type { UserAccount } from '../../../packages/identity/src/account';
import type { AuditRecord, LegalHold, RetentionPolicy } from '../../../packages/audit/src/index';
import type { Producer } from '../../../packages/reporting/src/index';
import { mountDemoBanner } from '../../../packages/ui/src/demo-banner';
import { createIncidentsSession, wordsFor as incidentsWords, outcomeWords as incidentsOutcomeWords, summarise as incidentsSummary, type IncidentsSession } from './incidents-session';
import {
  createStoreOpsSession, wordsFor as storeOpsWords, outcomeWords as storeOpsOutcomeWords, slotWords as storeOpsSlotWords, taskWords as storeOpsTaskWords,
  bandWords as storeOpsBandWords, surfaceWords as storeOpsSurfaceWords, kindWords as storeOpsKindWords, reasonWords as storeOpsReasonWords,
  splitToday as storeOpsSplitToday, rupees as storeOpsRupees, percent as storeOpsPercent, OB163_BANDS, type StoreOpsSession,
  endOfTodayField as storeOpsEndOfTodayField,
  todayAtShop as storeOpsTodayAtShop,
} from './store-ops-session';
// R3 Lane 4 · D-9: the Staff schedule page (labour-demand forecast, draft roster a manager commits, actuals).
import { createScheduleSession, scheduleWords, scheduleOutcomeWords, scheduleRupees, type ScheduleSession } from './schedule-session';
// ── R4 Lane 3 (customer insight, offers and demand): Customers (M16), Bought together (D-23), Store events (D-24), Morning brief (EA-07) ──
import { createCustomersSession, customersWords, customersOutcomeWords, type CustomersSession } from './customers-session';
import { createAffinitySession, affinityWords, affinityOutcomeWords, type AffinitySession } from './basket-affinity-session';
import { createEventsSession, eventsWords, eventsOutcomeWords, effectWords, type EventsSession } from './demand-events-session';
import { createBriefSession, briefWords, briefOutcomeWords, type BriefSession } from './morning-brief-session';
// OB-288 gates lane (QG-12): the Quality gates page — the owner's GO / HOLD / REWORK register.
import { createGatesSession, gatesWords, gatesOutcomeWords, stateView as gateStateView, qg10NoteView, qg01ReadingView, qg11ReadingView, outsideStandingView, OUTSIDE_KINDS, OUTSIDE_TIMINGS, GATE_NAMES, RELEASES as GATE_RELEASES, type GatesSession } from './gates-session';
// OB-288 lane 1 · P1: the Approval rules page — the owner's money limits, escalation waits and price-check size.
// OB-288 lane 1 · P1: the Access review page — who holds what, where, up to how much; the permission matrix as CSV.
import { createAccessReviewSession, accessReviewWords, accessReviewOutcomeWords, whereWords as accessWhereWords, ordered as accessOrdered, type AccessReviewSession } from './access-review-session';
// OB-288 P2 (M04-FR-04 · OB-308): the Floor heat map page.
import { createHeatMapSession, heatMapWords, heatMapOutcomeWords, heatBand, areaName, figureWords, areaNotes, rupees as heatRupees, todayAtShop as heatMapTodayAtShop, type HeatMapSession } from './floor-heat-map-session';
// OB-288 P5 (OB-293): the Tally files page — the accountant's daily Tally import file, the dead letter and the trial balance.
import { createTallyFilesSession, tallyFilesWords, tallyFilesOutcomeWords, rupees as tallyRupees, familyWords as tallyFamilyWords, type TallyFilesSession } from './tally-files-session';
// OB-288 fulfilment & delivery: the Dispatch office page — waves from confirmed orders, routes, the doors' proofs and the cash.
import { createDispatchSession, dispatchWords, dispatchOutcomeWords, flagWords as dispatchFlagWords, rupees as dispatchRupees, toleranceNote as dispatchToleranceNote, callRequestLine as dispatchCallRequestLine, type DispatchSession } from './dispatch-session';
import { createTillDeskSession, tillDeskWords, tillDeskOutcomeWords, type TillDeskSession } from './till-delivery-desk-session'; // OB-352
// OB-288 wave 3 (customer, loyalty, CRM and the online cart) — begin
import { createCampaignsSession, campaignsWords, campaignsOutcomeWords, approvedTemplates, SEGMENTS as CAMPAIGN_SEGMENTS, CHANNELS as CAMPAIGN_CHANNELS, type CampaignsSession } from './campaigns-session';
import { createLoyaltyDeskSession, loyaltyDeskWords, loyaltyDeskOutcomeWords, rupees as loyaltyRupees, multiplierWords as loyaltyMultiplierWords, type LoyaltyDeskSession } from './loyalty-desk-session';
import { createOrderRefundsSession, orderRefundsWords, orderRefundsOutcomeWords, rupees as orderRefundsRupees, REFUND_BASES, type OrderRefundsSession } from './order-refunds-session';
// OB-288 wave 3 — end
import { createApprovalRulesSession, approvalRulesWords, approvalRulesOutcomeWords, limitWords as approvalLimitWords, waitWords as approvalWaitWords, limitsFromForm as approvalLimitsFromForm, paiseFromRupees as approvalPaiseFromRupees, KINDS as APPROVAL_LIMIT_KINDS, LIMIT_KINDS as APPROVAL_MONEY_LIMIT_KINDS, ROLES_SHOWN as APPROVAL_ROLES_SHOWN, type ApprovalRulesSession } from './approval-rules-session';
// ── end R4 Lane 3 ──
// ── R4 Lane 4 (supply, pricing and loss prevention) — begin
// ── P3 procure-to-pay (OB-288) — the Requisitions and quotes page's session.
import { quantityLabel, minorPerUnitOf } from '../../../packages/contracts/src/quantity';
import { createRequisitionsSession, requisitionsWords, requisitionsOutcomeWords, offerRows as requisitionOfferRows, rupees as requisitionRupees, lineText as requisitionLineText, type RequisitionsSession } from './requisitions-session';
import { createScorecardSession, scorecardWords, scorecardOutcomeWords, ratingWords as scorecardRatingWords, SCORECARD_FIGURES, signedRupees as ppvSignedRupees, costWords as ppvCostWords, receivedCostWords as ppvReceivedCostWords, notComparedWords as ppvNotComparedWords, type ScorecardSession } from './supplier-scorecard-session';
import { createCorrelationSession, correlationWords, correlationOutcomeWords, correlationRupees, type CorrelationSession } from './lp-correlation-session';
import { createBaysSession, baysWords, baysOutcomeWords, bayScoreWords, type BaysSession } from './planogram-bays-session';
// ── R4 Lane 4 — end
import {
  createStoreComputersSession, wordsFor as storeComputersWords, outcomeWords as storeComputersOutcomeWords, summarise as storeComputersSummary,
  requestWords as storeComputersRequestWords, findingKindWords as storeComputersFindingWords, type StoreComputersSession,
  unusedNumbersWords as storeComputersUnusedWords, acknowledgeable as storeComputersAcknowledgeable, zoneWords as storeComputersZoneWords,
} from './store-computers-session';
import {
  createScalesSession, wordsFor as scalesWords, outcomeWords as scalesOutcomeWords, summarise as scalesSummary,
  stampWords as scalesStampWords, requestWords as scalesRequestWords, formOf as scalesFormOf, type ScalesSession,
} from './scales-session';
// Batch 20e · R6 (M07-FR-04): photos and scans kept with a goods receipt — Receive's own device queue and Goods receipt review.
import { ReceiptAttachmentQueue, contentDroppedOnceHanded, MAX_ATTACHMENTS_PER_RECEIPT } from '../../../packages/receiving/src/receipt-attachments';
import { openAttachmentRelay } from '../../../packages/receiving/src/receipt-attachment-relay';
import { readPickedFile, newAttachmentId } from '../../../packages/receiving/src/receipt-attachment-browser';
import { attachmentWord, attachmentKindChoices } from '../../../packages/receiving/src/receipt-attachment-words';
import { createReceiptAttachmentsReview } from './receipt-attachments-review';

// The practice-data strip ("TRIAL COPY · PRACTICE DATA"). `PILOT_DEMO_BANNER` is a build-time constant baked in by
// esbuild (`scripts/build-app.mjs`): '1' in the hosted-demo build, empty in production. `typeof` guards
// both the unbundled case (identifier absent → 'undefined', no throw) and a non-browser import.
declare const PILOT_DEMO_BANNER: string;
const demoBannerDoc = (globalThis as { document?: unknown }).document;
if (demoBannerDoc !== undefined && demoBannerDoc !== null) {
  mountDemoBanner(demoBannerDoc as import('../../../packages/ui/src/demo-banner').BannerDocument,
    typeof PILOT_DEMO_BANNER === 'string' ? PILOT_DEMO_BANNER : '');
}

/** The last-synced payload the ERP server injects before boot. Absent = this screen knows nothing. */
export interface ManagerData {
  readonly approvals?: readonly ApprovalRequest[];
  readonly openExceptions?: readonly RegisterItem[];
  readonly unsentItems?: readonly RegisterItem[];
  /** Card/UPI payments on the store computer with no final answer (D04-FR-02); absent when the box takes none. */
  readonly pendingPayments?: readonly RegisterItem[];
  readonly tasks?: readonly RegisterItem[];
  // Who runs this screen, where, and which day — from the store pack (Stage G slice 5c · §28 · hard rule #4).
  // Absent means the box was not told; the screen then names nobody and refuses every decision.
  readonly userId?: string;
  /** D-010: what the person signed in holds (the store computer fills it from its role register); absent = not told. */
  readonly permissions?: readonly string[];
  /** Maximum value this manager may approve alone; null = no limit. */
  readonly approvalLimitMinor?: number | null;
  readonly storeId?: string;
  /** The branch this screen works in; null = company-wide. */
  readonly branchId?: string | null;
  readonly tradingDay?: string;
  readonly tradingDayCutoff?: string;
  readonly warehouseId?: string;
  /** OB-172: the receiving checklist and cold-chain products head office sent this store (absent = not told). */
  readonly receivingChecklist?: unknown;
  /** B4 · OB-504: the products head office makes PACKED (absent = not told). */
  readonly packedProductIds?: unknown;
  /** Batch 20a · R7: head office's case sizes for counted products (absent = not told). */
  readonly casePacks?: unknown;
  /** Fix batch 4b · D-029: the deliveries this store waits for, the items' names and the batch-tracked products (absent = not told). */
  readonly openDeliveries?: unknown;
  readonly deliveriesAsAt?: unknown;
  readonly productNames?: unknown;
  readonly batchTrackedProductIds?: unknown;
  /**
   * Fix batch 3 (D-012 · D-011 · M14-FR-04): the day the STORE COMPUTER closes if asked now (its most recently ended
   * trading day), the running day and when it can be closed (after the store's cutoff), and the store rules' closing-
   * checklist items for the day being closed that must be done first and are not (absent: no closing checklist sent).
   */
  readonly dayClose?: {
    readonly closes: string;
    readonly runningDay: string;
    readonly runningDayClosesFrom: { readonly day: string; readonly at: string };
    readonly checklistOpen?: readonly RegisterItem[];
  };
}

/** What the buyer's screen was last told. Absent means this box knows nothing about buying. */
export interface BuyingData {
  /** The person who signed in (PA-06 part 3b) — the store computer's word, never the pack's. Absent/null: nobody. */
  readonly buyerId?: string | null;
  /** The store this screen serves (SP-7a) — the buyer's durable queue is keyed per store, like the manager's. */
  readonly storeId?: string;
  /** Who may check this buyer's work. The box has already removed the buyer from it (§28). */
  readonly approvers?: readonly string[];
  readonly productIds?: readonly string[];
  /** OB-31: each product's unit as the store's catalogue names it (kg ⇒ invoice and order quantities are grams). */
  readonly productUoms?: Readonly<Record<string, string>>;
  /** Per-tenant tolerances for the three-way match. */
  readonly quantityToleranceBps?: number;
  readonly priceToleranceBps?: number;
  readonly immaterialMinor?: number;
  /** What each purchase order ordered, keyed by PO number. */
  readonly ordered?: Readonly<Record<string, readonly { readonly productId: string; readonly qty: number; readonly unitMinor: number }[]>>;
  /** What was received against each purchase order. */
  readonly received?: Readonly<Record<string, readonly { readonly productId: string; readonly qty: number }[]>>;
  /** Invoices already captured, keyed by invoice number. */
  readonly captured?: Readonly<Record<string, readonly InvoiceLine[]>>;  /** WF-03 (round 12): what the signed-in person holds — the box fills it (`asSignedInPerson`); it only shapes what the
   *  open-to-buy panel OFFERS (set a budget, issue an order); head office re-checks every act. */
  readonly permissions?: readonly string[];
}

/** What the product-and-pricing screen was last told. Absent means this box knows nothing of it. */
export interface CatalogueData {
  readonly userId?: string;
  readonly storeId?: string;
  /** Today in the shop's own calendar. The screen never reads a clock of its own. */
  readonly today?: string;
  /** Now on the box's clock (ISO) — the competitor-price panel dates a sighting with it unless the person says when. */
  readonly now?: string;
  /** OB-569: `name_price_barcode` when the store computer trimmed this payload for a viewer without `supplier.view`. */
  readonly productFields?: string;
  /** What the person holds (head office's `GET /v1/identity/me`) — the competitor-price panel offers recording only with `price.change.propose`. */
  readonly permissions?: readonly string[];
  /** Minimum gross margin in basis points. Per-tenant policy (M05-FR-02). */
  readonly marginFloorBps?: number;
  // No list of approvers (ADR-0024): a below-floor price or a margin-losing offer is approved by a second person in
  // their own session on the Approvals page — head office decides who may, so this screen never names anyone.
  /** The tenant's own department hierarchy — what each department requires is theirs to say. */
  readonly categories?: readonly Category[];
  readonly products?: readonly ProductRecord[];
  /** Every price entry ever recorded, any status. */
  readonly priceEntries?: readonly PriceEntry[];
  /** What one unit cost us, in minor units, keyed by product. A gap here is a real gap. */
  readonly costsMinor?: Readonly<Record<string, number>>;
  readonly barcodes?: readonly { readonly barcode: string; readonly productId: string }[];
  readonly promotions?: readonly Promotion[];
  /** The shop's shelf addresses (M04-FR-02). Absent means nobody has addressed the shelves yet. */
  readonly shelfLocations?: readonly ShelfLocation[];
  readonly shelfAssignments?: readonly ShelfAssignment[];
  /** Which zones this store collects last. Absent means it has not said, and the screen says so. */
  readonly zoneOrder?: readonly string[];
}

/** What the merchandising screen was last told. Absent means this box knows nothing of it. */
export interface MerchandisingData {
  /** Who is at the screen — the counter's name on every count it queues. Absent: nobody named, and a count is refused. */
  readonly userId?: string;
  readonly permissions?: readonly string[];
  /** SP-8c-ii: the Floor indents screen's policy for THIS reader, so the refill tasks can become one indent on the shared queue. */
  readonly indents?: IndentsScreenData;
  readonly storeId?: string;
  readonly today?: string;
  readonly now?: string;
  /** Fill level below which a facing is worth refilling, in bp. Per-tenant. */
  readonly refillAtBp?: number;
  /** How old a count may be before acting on it wastes a walk. Per-tenant. */
  readonly countStaleAfterMinutes?: number;
  readonly refillRole?: string;
  readonly shelfLocations?: readonly ShelfLocation[];
  readonly shelfAssignments?: readonly ShelfAssignment[];
  readonly planogram?: Planogram | null;
  /** Every count ever taken. Append-only — a recount is a new observation. */
  readonly shelfCounts?: readonly ShelfCount[];
  readonly backstock?: Readonly<Record<string, number>>;
  readonly assortment?: readonly AssortmentEntry[];
  readonly soldProductIds?: readonly string[];
  readonly onHand?: Readonly<Record<string, number>>;
  readonly spaceAreas?: readonly SpaceArea[];
  readonly salesByAreaMinor?: Readonly<Record<string, number>>;
  readonly marginByAreaMinor?: Readonly<Record<string, number>>;
  readonly displayContracts?: readonly DisplayContract[];
  readonly fundingReceivedMinor?: Readonly<Record<string, number>>;
  readonly stillOccupying?: readonly string[];
}

/** What the reporting screen was last told. Absent means this box knows nothing of it. */
export interface ReportingData {
  readonly userId?: string;
  readonly storeId?: string;
  readonly branchId?: string | null;
  readonly now?: string;
  readonly laggingAfterMinutes?: number;
  readonly staleAfterMinutes?: number;
  /**
   * What this shop actually records today.
   *
   * The gaps are the point: everything absent from this list makes its reports **refuse**, by name,
   * rather than run and come back as zero.
   */
  readonly records?: readonly Producer[];
  readonly sales?: readonly ReportableSale[];
  readonly lastSyncedAt?: string | null;
  readonly unsentCount?: number;
  readonly exceptions?: readonly { readonly what: string }[];
  /** False means nobody set the shop's limits, so nothing was checked — not that nothing is wrong. */
  readonly exceptionRulesKnown?: boolean;
  /** The shop's own roles and who holds them, so the export runs the SAME default-deny check. */
  readonly roles?: readonly Role[];
  readonly roleAssignments?: readonly RoleAssignment[];
  /** The trading day these figures are for, as the shop reckons it — not the calendar date. */
  readonly tradingDay?: string;
  /** One row per trading day this box holds, most recent first (M29-FR-02). */
  readonly dayTotals?: readonly DayTotal[];
  /** Units sold today per department. Units rather than money — the log records no money per line. */
  readonly unitsByCategory?: Readonly<Record<string, number>>;
  readonly unitsWithNoCategory?: number;
  readonly categoryNames?: Readonly<Record<string, string>>;
  /** D-057: per department — items, weighed grams, the money its lines took. */
  readonly salesByCategory?: Readonly<Record<string, { readonly items: number; readonly grams: number; readonly takenMinor: number; readonly linesWithNoMoney: number; readonly marginMinor?: number; readonly marginBps?: number; readonly marginNotKnown?: string }>>;
  /** Batch 18b · O1: the period the figures cover (absent from an older store computer: today). */
  readonly period?: ReportCover;
  /** Batch 18b · O3: each department's items. */
  readonly salesByItem?: Readonly<Record<string, readonly ItemSales[]>>;
  /** Batch 18b · O1: why the things-to-look-at are not known for this period. */
  readonly exceptionsNotKnown?: string;
}

/**
 * What the box tells the service desk.
 *
 * `sales` is **every bill this box holds**, not the trading day's: a customer brings back a receipt
 * from last Tuesday, and that is the ordinary case this screen exists for.
 */
export interface ServiceData {
  readonly userId?: string;
  readonly storeId?: string;
  readonly branchId?: string | null;
  readonly now?: string;
  readonly tradingDay?: string;
  readonly returnWindowDays?: number;
  readonly approvalThresholdMinor?: number;
  readonly noReceiptCapMinor?: number;
  readonly agentAuthorityMinor?: number;
  readonly compensationCapMinor?: number;
  readonly sales?: readonly OriginalSale[];
  /** Returns the CLOUD knows about — merged with this box's own, never replaced by them. */
  readonly returnHistory?: readonly RecordedReturn[];
  readonly cases?: readonly ServiceCase[];
  readonly satisfaction?: readonly SatisfactionScore[];
  readonly slaPolicy?: SlaPolicy;
}

/**
 * The desk's ports.
 *
 * `slaPolicy` is deliberately NOT defaulted to an empty object: an empty policy and no policy read
 * the same to a lookup, and the desk has to be able to say out loud that the times it is showing
 * are the software's starting figures rather than anything this shop agreed.
 */
export function servicePortsFromData(
  data: ServiceData | undefined,
  local: { readonly returns: readonly RecordedReturn[]; readonly stockLedger: Ledger; readonly outbox: SyncOutbox },
): ServicePorts {
  return {
    sales: () => data?.sales ?? [],
    // Both sources, merged. The cloud alone leaves the at-most-once guard blind exactly when the
    // line is down, which is when a shop is least supervised; the box alone cannot see a return
    // taken at another branch. `returnRegister` counts a shared return id once.
    returns: () => [...(data?.returnHistory ?? []), ...local.returns],
    refunds: () => [...(data?.returnHistory ?? []), ...local.returns]
      .map((r) => ({
        returnId: r.returnId,
        originalSaleId: r.originalSaleId,
        refundMinor: (r as { refundMinor?: number }).refundMinor ?? 0,
      })),
    cases: () => data?.cases ?? [],
    slaPolicy: () => data?.slaPolicy,
    satisfaction: () => data?.satisfaction ?? [],
    stockLedger: () => local.stockLedger,
    outbox: () => local.outbox,
  };
}

/** Build the service desk, or `null` when this box was told nothing about the desk's limits. */
export function bootService(
  data: ServiceData | undefined,
  local?: { readonly returns: readonly RecordedReturn[]; readonly stockLedger: Ledger; readonly outbox: SyncOutbox },
): ServiceSession | null {
  if (data === undefined) return null;
  const wired = local ?? {
    returns: [],
    stockLedger: new Ledger(new InMemoryLedgerStore()),
    outbox: new SyncOutbox(),
  };
  return createServiceSession(
    {
      tenantId: 'tenant',
      storeId: data.storeId ?? 'store-1',
      laneId: 'service-desk',
      // NOT defaulted. A refund and a compensation both carry the name of whoever gave them into
      // an audit record that is the only evidence afterwards.
      userId: data.userId === undefined ? null : data.userId,
      now: data.now ?? '1970-01-01T00:00:00.000Z',
      tradingDay: data.tradingDay ?? '',
      returnWindowDays: data.returnWindowDays ?? 0,
      approvalThresholdMinor: data.approvalThresholdMinor ?? 0,
      noReceiptCapMinor: data.noReceiptCapMinor ?? 0,
      agentAuthorityMinor: data.agentAuthorityMinor ?? 0,
      compensationCapMinor: data.compensationCapMinor ?? 0,
    },
    servicePortsFromData(data, wired),
  );
}

/** What the box tells the expiry and recall screen. */
export interface ExpiryData {
  readonly userId?: string;
  readonly storeId?: string;
  readonly now?: string;
  readonly nearExpiryDays?: number;
  /**
   * Every batch with its expiry. **Absent means this shop does not record batch dates at all**,
   * which is a different thing from nothing going out of date — and only one of those is good news.
   */
  readonly batches?: readonly Batch[];
  readonly recalls?: readonly RecallRecord[];
  readonly productNames?: Readonly<Record<string, string>>;
  /** Round A (OB-31): each product's unit, so a batch's smallest-step count reads in kg or L. */
  readonly productUnits?: Readonly<Record<string, string>>;
  /** Round A (P-08): batches head office holds with no expiry on record — counted on the page, never dropped silently. */
  readonly batchesWithoutExpiry?: number;
}

export function expiryPortsFromData(
  data: ExpiryData | undefined,
  ledger: Ledger,
  recallCloud: RecallCloudPort,
): ExpiryPorts {
  return {
    batches: () => data?.batches ?? [],
    ledger: () => ledger,
    recalls: () => data?.recalls ?? [],
    // NOT defaulted to `{}`. An empty name map and no name map read the same to a lookup, and the
    // screen needs to fall back to the product code rather than showing a blank where a food
    // product's name belongs.
    productNames: () => data?.productNames,
    recallCloud,
  };
}

/**
 * Build the expiry and recall screen, or `null` when the box was told no near-expiry window.
 *
 * The recall write-path defaults to the real same-origin port, so a boxed screen records recalls at
 * head office out of the box; a test or the offline path can inject its own.
 */
export function bootExpiry(
  data: ExpiryData | undefined,
  ledger?: Ledger,
  recallCloud: RecallCloudPort = openRecallCloudPort(),
): ExpirySession | null {
  if (data === undefined) return null;
  return createExpirySession(
    {
      tenantId: 'tenant',
      storeId: data.storeId ?? 'store-1',
      // NOT defaulted. A recall carries the name of whoever started it.
      userId: data.userId === undefined ? null : data.userId,
      now: data.now ?? '1970-01-01T00:00:00.000Z',
      nearExpiryDays: data.nearExpiryDays ?? 0,
    },
    expiryPortsFromData(data, ledger ?? new Ledger(new InMemoryLedgerStore()), recallCloud),
  );
}

/** What the box tells the finance screen. */
export interface FinanceData {
  readonly userId?: string;
  readonly storeId?: string;
  readonly now?: string;
  readonly period?: string;
  readonly tradingDayCutoff?: string;
  readonly journalPrefixes?: { readonly takings: string; readonly tax: string; readonly refunds: string };
  /** What the shop's own record says it took. **Absent means nothing to compare against.** */
  readonly ledger?: LedgerSide;
  readonly postings?: readonly QueuedPosting[];
  /** Round A: head office's word on the month — closed or not, and who SIGNED it and when (its period lifecycle). */
  readonly periodState?: { readonly closed: boolean; readonly closedBy?: string; readonly closedAt?: string; readonly signedBy?: string };
  readonly unsentSyncCount?: number;
  readonly openExceptionCount?: number;
}

/** Head office as the finance screen reaches it: the month's budget and the fixed-asset register (two reads, OB-57). The
 *  month is closed and reopened on head office's Month-end page, never here (OB-567 — `MONTH_CLOSE_HEAD_OFFICE`). */
export interface FinanceHeadOfficePorts {
  readonly readPlan?: NonNullable<FinancePorts['readPlan']>;
}

export function financePortsFromData(data: FinanceData | undefined, headOffice?: FinanceHeadOfficePorts): FinancePorts {
  return {
    // NOT defaulted to a zeroed ledger. A ledger of noughts would disagree with the accounts by
    // the whole month and read as a reconciliation failure, when the truth is that nobody has
    // told this screen what the shop took.
    ledger: () => data?.ledger,
    postings: () => data?.postings ?? [],
    periodState: () => data?.periodState ?? { closed: false },
    unsentSyncCount: () => data?.unsentSyncCount ?? 0,
    openExceptionCount: () => data?.openExceptionCount ?? 0,
    // OB-57: head office's budget and register, only when given. Nothing here closes or reopens a month (OB-567).
    ...(headOffice?.readPlan === undefined ? {} : { readPlan: headOffice.readPlan }),
  };
}

/** Build the finance screen, or `null` when the box was told nothing. `headOffice` wires the budget and asset reads; the
 *  month is closed and reopened on head office's Month-end page (OB-567). */
export function bootFinance(data: FinanceData | undefined, headOffice?: FinanceHeadOfficePorts): FinanceSession | null {
  if (data === undefined) return null;
  return createFinanceSession(
    {
      tenantId: 'tenant',
      period: data.period ?? '',
      // NOT defaulted. A month close carries the name of whoever closed it.
      userId: data.userId === undefined ? null : data.userId,
      now: data.now ?? '1970-01-01T00:00:00.000Z',
      tradingDayCutoff: data.tradingDayCutoff ?? '00:00',
      journalPrefixes: data.journalPrefixes ?? { takings: '', tax: '', refunds: '' },
    },
    financePortsFromData(data, headOffice),
  );
}

/** What the box tells the GST reconciliation screen — the last-synced queue plus who is looking. */
export interface GstReconciliationData {
  readonly userId?: string;
  /** The queue snapshot (both documents), folded from the item-2 registers. */
  readonly rows?: readonly GstQueueRow[];
  /** The permission codes this user holds — the menu and the actions are gated the same way the server is. */
  readonly permissions?: readonly string[];
}

const GST_READ_PERMISSION = 'finance.einvoice.read';
const GST_ACT_PERMISSION = 'finance.einvoice.generate';

export function gstReconciliationPortsFromData(
  data: GstReconciliationData | undefined,
  outbox: SyncOutbox = new SyncOutbox(),
): GstReconciliationPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    rows: () => data?.rows ?? [],
    // Default-deny: an absent permission list can read nothing (the server would refuse it anyway).
    mayRead: () => held.has(GST_READ_PERMISSION),
    mayAct: () => held.has(GST_ACT_PERMISSION),
    outbox: () => outbox,
  };
}

/** Build the GST reconciliation screen, or `null` when the box carried no payload for it. */
export function bootGstReconciliation(
  data: GstReconciliationData | undefined,
  outbox: SyncOutbox = new SyncOutbox(),
): GstReconciliationSession | null {
  if (data === undefined) return null;
  return createGstReconciliationSession(
    { userId: data.userId === undefined ? null : data.userId },
    gstReconciliationPortsFromData(data, outbox),
  );
}

/** The last storage problem the GST outbox hit, so the shell can show it — never a silent failure (P-08). */
export let gstReconciliationStorageProblem: string | undefined;

/**
 * Open the device-backed outbox the GST reconciliation screen queues portal actions to. It restores whatever
 * is already saved (so an unsynced request survives a reload) and keeps writing itself back on every change.
 * Where the device offers no usable storage it degrades to in-memory and records why — the request still
 * queues and still syncs, it just will not survive a restart, and that fact is made visible rather than hidden.
 */
function openGstReconciliationOutbox(): SyncOutbox {
  const storage = (globalThis as { localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void } }).localStorage;
  const onProblem = (why: string): void => { gstReconciliationStorageProblem = why; };
  return openDeviceOutbox(guardedStore('sre.gst-portal-outbox', storage, onProblem), onProblem);
}

/** What the box tells the category-rules screen — the categories, their dated policies, and who is looking. */
export interface CategoryPolicyData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  /** The store's trading day the policies are resolved on. */
  readonly onDate?: string;
  readonly categories?: readonly CategoryPolicy[];
}

const CATEGORY_POLICY_PERMISSION = 'catalogue.pack.read';

export function categoryPolicyPortsFromData(data: CategoryPolicyData | undefined): CategoryPolicyPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    mayRead: () => held.has(CATEGORY_POLICY_PERMISSION),
    categories: () => data?.categories ?? [],
    // Round A (P-08): no list at all means the box was never told — not "no categories set up".
    known: () => Array.isArray(data?.categories),
    onDate: data?.onDate ?? '1970-01-01',
  };
}

/** Build the category-rules screen, or `null` when the box carried no payload for it. */
export function bootCategoryPolicy(data: CategoryPolicyData | undefined): CategoryPolicySession | null {
  if (data === undefined) return null;
  return createCategoryPolicySession(
    { userId: data.userId === undefined ? null : data.userId },
    categoryPolicyPortsFromData(data),
  );
}

/** What the box tells the employee self-service (ESS) screen — who is looking and what they hold. The rota and
 *  payslip themselves come LIVE from the two self-scoped reads, not the pack. */
export interface EssData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  /** OB-507: the person's own rota as the store computer holds it (from the signed pack), or null when it was not told. */
  readonly myRoster?: (EssRoster & { readonly asAt: string }) | null;
  readonly storeId?: string;
}

const ESS_PERMISSION = 'payroll.ess.self';

export function essPortsFromData(data: EssData | undefined, roster: EssRoster | null, payslip: EssPayslip | null): EssPorts {
  const held = new Set(data?.permissions ?? []);
  // OB-507: head office's live answer when there is one; otherwise the store computer's held copy, said with its age.
  const boxRoster = data?.myRoster ?? null;
  const shown = roster ?? boxRoster;
  return {
    mayRead: () => held.has(ESS_PERMISSION),
    roster: () => shown,
    payslip: () => payslip,
    rosterAsOf: () => (roster === null && boxRoster !== null ? boxRoster.asAt : null),
  };
}

/** Build the ESS screen, or `null` when the box carried no payload for it. First paint has no live data yet. */
export function bootEss(data: EssData | undefined): EssSession | null {
  if (data === undefined) return null;
  return createEssSession(
    { userId: data.userId === undefined ? null : data.userId },
    essPortsFromData(data, null, null),
  );
}

/** Read my own rota (a self-scoped GET). Null offline/refused so the shell keeps what it was showing. */
export async function fetchMyRoster(): Promise<EssRoster | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null; // off-browser (tests inject their own http)
  try {
    const res = await fetchFn('/v1/hr/workforce/my-roster', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status >= 400) return null;
    const b = (await res.json()) as { known?: boolean; active?: boolean; shifts?: EssRoster['shifts'] };
    return { known: b.known ?? false, active: b.active ?? false, shifts: b.shifts ?? [] };
  } catch {
    return null;
  }
}

/** Read my own latest payslip (a self-scoped GET, already redacted server-side). Null offline/refused. */
export async function fetchMyPayslip(): Promise<EssPayslip | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const res = await fetchFn('/v1/hr/payroll/my-payslip', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status >= 400) return null;
    const b = (await res.json()) as {
      issued?: boolean; period?: string;
      view?: { netPayMinor?: number; deductions?: readonly { label: string; amountMinor: number }[]; employerContributions?: { totalMinor?: number } };
    };
    if (b.issued !== true || b.view === undefined) return { issued: false };
    return {
      issued: true,
      ...(b.period !== undefined ? { period: b.period } : {}),
      ...(b.view.netPayMinor !== undefined ? { netPayMinor: b.view.netPayMinor } : {}),
      ...(b.view.deductions !== undefined ? { deductions: b.view.deductions } : {}),
      ...(b.view.employerContributions?.totalMinor !== undefined ? { employerTotalMinor: b.view.employerContributions.totalMinor } : {}),
    };
  } catch {
    return null;
  }
}

/** What the box tells the GST-returns screen — the last-synced filing queue plus who is looking. */
export interface GstReturnsData {
  readonly userId?: string;
  /** Every filing period folded to its current submission state (from the item-1 submission store). */
  readonly rows?: readonly GstReturnRow[];
  /** The permission codes this user holds — the menu and the screen are gated the same way the server is. */
  readonly permissions?: readonly string[];
}

const GST_RETURNS_READ_PERMISSION = 'finance.gstr.read';
const GST_RETURNS_APPROVE_PERMISSION = 'finance.gstr.approve';
const GST_RETURNS_SUBMIT_PERMISSION = 'finance.gstr.submit';
const GST_RETURNS_PREPARE_PERMISSION = 'finance.gstr.generate';

/**
 * W5 (route audit rows 164–167): the screen reads and acts on head office directly (`headOffice`), under the signed-in
 * person's own session. `earlier` is the browser queue an earlier version of this page wrote approve/file requests to —
 * nothing ever sent them on. It is only COUNTED (said on the page so the person presses again), never sent and never
 * deleted (hard rule #6).
 */
export function gstReturnsPortsFromData(
  data: GstReturnsData | undefined,
  headOffice?: HeadOfficeCall,
  earlier?: SyncOutbox,
): GstReturnsPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    rows: () => data?.rows ?? [],
    // Default-deny: an absent permission list can read/act on nothing (the server would refuse it anyway).
    mayRead: () => held.has(GST_RETURNS_READ_PERMISSION),
    mayApprove: () => held.has(GST_RETURNS_APPROVE_PERMISSION),
    maySubmit: () => held.has(GST_RETURNS_SUBMIT_PERMISSION),
    mayPrepare: () => held.has(GST_RETURNS_PREPARE_PERMISSION),
    ...(headOffice !== undefined ? { headOffice } : {}),
    unsentEarlier: () => earlier?.pending().length ?? 0,
  };
}

/** Build the GST-returns screen, or `null` when the box carried no payload for it. */
export function bootGstReturns(
  data: GstReturnsData | undefined,
  headOffice?: HeadOfficeCall,
  earlier?: SyncOutbox,
): GstReturnsSession | null {
  if (data === undefined) return null;
  return createGstReturnsSession(
    { userId: data.userId === undefined ? null : data.userId },
    gstReturnsPortsFromData(data, headOffice, earlier),
  );
}

/** What the box tells the waste review screen — the last-synced losses plus who is looking. */
export interface WasteData {
  readonly userId?: string;
  /** The recorded write-offs, each folded to a review row. */
  readonly rows?: readonly WriteOffRow[];
  /** The permission codes this user holds — the menu and the screen are gated the same way the server is. */
  readonly permissions?: readonly string[];
}

const WASTE_READ_PERMISSION = 'waste.view';

export function wastePortsFromData(data: WasteData | undefined): WasteReviewPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    rows: () => data?.rows ?? [],
    // Default-deny: an absent permission list can read nothing (the server would refuse it anyway).
    mayRead: () => held.has(WASTE_READ_PERMISSION),
    // Round A (P-08): no rows at all means the box was never told — not "nothing recorded yet".
    known: () => Array.isArray(data?.rows),
  };
}

/** Build the waste review screen, or `null` when the box carried no payload for it. */
export function bootWaste(data: WasteData | undefined): WasteReviewSession | null {
  if (data === undefined) return null;
  return createWasteReviewSession(
    { userId: data.userId === undefined ? null : data.userId },
    wastePortsFromData(data),
  );
}

/** What the box tells the shop-floor write-off CAPTURE screen (M28-FR-01 · §28): who is looking, what they
 *  hold, and the tenant's material-loss threshold. Absent means the box carried no payload for it, and the
 *  shell shows its clearly-marked sample stand-in. */
export interface WriteOffCaptureData {
  readonly userId?: string;
  /** The permission codes this user holds — `inventory.movement.append` to record a loss. Never defaulted. */
  readonly permissions?: readonly string[];
  /** The tenant's material-loss threshold in paise. Absent → the engine default (the same line the server
   *  enforces), never a fabricated number presented as the shop's. */
  readonly materialThresholdMinor?: number;
}

const WRITE_OFF_APPEND_PERMISSION = 'inventory.movement.append';
/** Off-browser / tests inject their own http; a real port is wired in the boot body. */
const NOOP_CAPTURE_PORT: WriteOffCapturePort = { post: async () => ({ result: 'lost_link' }) };

/** The ports the capture screen runs on. `headOffice` is head office's approval engine (ask + the caller's inbox) —
 *  without it a big loss is never recorded (ADR-0024: a typed name is not an approval). */
export function writeOffCapturePortsFromData(
  data: WriteOffCaptureData | undefined,
  capturePort: WriteOffCapturePort = NOOP_CAPTURE_PORT,
  headOffice?: HeadOfficeApprovalPorts,
  readLossValue?: (q: LossToValue) => Promise<LossValueRead>,
): WriteOffCapturePorts {
  const held = new Set(data?.permissions ?? []);
  return {
    // Default-deny: an absent permission list can record nothing (the server would refuse it anyway).
    mayCapture: () => held.has(WRITE_OFF_APPEND_PERMISSION),
    capturePort: () => capturePort,
    ...(headOffice === undefined ? {} : { askApproval: headOffice.askApproval, approvalInbox: headOffice.approvalInbox }),
    ...(readLossValue === undefined ? {} : { readLossValue }),
  };
}

/** SF-05 — head office's value of a loss, read with the raiser's OWN session (GET /v1/inventory/write-off-value). A read:
 *  nothing is recorded. A network/timeout is a lost link; a refusal carries head office's own code and words. */
async function readLossValueFromHeadOffice(q: LossToValue): Promise<LossValueRead> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { result: 'lost_link' };
  try {
    const query = new URLSearchParams({ productId: q.productId, locationId: q.locationId, qty: String(q.qty) });
    const res = await fetchFn(`/v1/inventory/write-off-value?${query.toString()}`, { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status < 200 || res.status >= 300) return { result: 'refused', ...(await refusalOf(res)) };
    const b = (await res.json()) as { known?: unknown; unitCostMinor?: unknown; valueMinor?: unknown; material?: unknown };
    if (b.known === true && Number.isInteger(b.unitCostMinor) && Number.isInteger(b.valueMinor)) {
      return { result: 'valued', known: true, unitCostMinor: b.unitCostMinor as number, valueMinor: b.valueMinor as number, material: b.material === true };
    }
    if (b.known === false) return { result: 'valued', known: false };
    return { result: 'lost_link' };
  } catch {
    return { result: 'lost_link' };
  }
}

/** Build the write-off capture screen, or `null` when the box carried no payload for it (shell shows the
 *  sample). The threshold is the injected tenant policy; absent, the engine default is used — the SAME line the
 *  server enforces, never invented here. `headOffice` wires the approval engine a big loss needs. */
export function bootWriteOffCapture(
  data: WriteOffCaptureData | undefined,
  capturePort?: WriteOffCapturePort,
  headOffice?: HeadOfficeApprovalPorts,
  readLossValue?: (q: LossToValue) => Promise<LossValueRead>,
): WriteOffCaptureSession | null {
  if (data === undefined) return null;
  return createWriteOffCaptureSession(
    {
      userId: data.userId === undefined ? null : data.userId,
      materialThresholdMinor: data.materialThresholdMinor ?? DEFAULT_WRITE_OFF_THRESHOLD_MINOR,
    },
    writeOffCapturePortsFromData(data, capturePort, headOffice, readLossValue),
  );
}

/** The authenticated POST of a stock write-off — the raiser's OWN session cookie (`credentials: 'same-origin'`),
 *  never a service token. The body is exactly `writeOffRequestBody` — the same function the approval's details come
 *  from, so what was approved is what is sent — naming the approval (`approvalId`) for a big loss, never an approver.
 *  The server records the loss in the caller's own name and enforces the limit, the evidence and the approval. A
 *  network/timeout is a retryable lost link, not a refusal; a refusal carries head office's own code and words. The
 *  writeOffId rides in the URL and as the idempotency key (a re-send under the same id records once). No AI calls
 *  this — a person does (hard rule #5). */
function openWriteOffCapturePort(): WriteOffCapturePort {
  return {
    post: async ({ writeOffId, body, approvalId }): Promise<WriteOffPostResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { result: 'lost_link' };
      try {
        const res = await fetchFn(`/v1/inventory/write-off/${encodeURIComponent(writeOffId)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': writeOffId, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(writeOffRequestBody(body, approvalId)),
        });
        if (res.status >= 200 && res.status < 300) {
          // OB-850: the write-off's own number (WOF1/26-27/00001), made by head office in the same save.
          const body = (await res.json().catch(() => ({}))) as { documentNumber?: unknown };
          return { result: 'recorded', ...(typeof body.documentNumber === 'string' ? { documentNumber: body.documentNumber } : {}) };
        }
        return { result: 'refused', ...(await refusalOf(res)) };
      } catch {
        return { result: 'lost_link' };
      }
    },
  };
}

/** What the box tells the stock-count review screen — the last-synced reconciled counts plus who is looking. */
export interface CountsData {
  readonly userId?: string;
  /** The reconciled blind counts, each folded to a review row. */
  readonly rows?: readonly CountRow[];
  /** The permission codes this user holds — `count.view` to review counts. Never defaulted. */
  readonly permissions?: readonly string[];
}

const COUNTS_READ_PERMISSION = 'count.view';

export function countsPortsFromData(data: CountsData | undefined): CountsReviewPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    rows: () => data?.rows ?? [],
    mayRead: () => held.has(COUNTS_READ_PERMISSION),
  };
}

/** Build the stock-count review screen, or `null` when the box carried no payload for it. */
export function bootCounts(data: CountsData | undefined): CountsReviewSession | null {
  if (data === undefined) return null;
  return createCountsReviewSession(
    { userId: data.userId === undefined ? null : data.userId },
    countsPortsFromData(data),
  );
}

/** What the box tells the Data Quality inbox screen: who is looking, what they may do, and (optionally) the
 *  worklist it last carried. The worklist is a LIVE cloud read (`GET /v1/ai/data-quality/worklist`) refreshed
 *  by the shell when online; offline the screen shows its clearly-marked sample stand-in. */
export interface DataQualityInboxData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly worklist?: DataQualityWorklistData;
}

const DATA_QUALITY_READ_PERMISSION = 'ai.proposal.read';
const DATA_QUALITY_DISMISS_PERMISSION = 'ai.suggestion.dismiss';
/** Nothing to show until the live read succeeds — and the agent-off note carries the reason. */
const INACTIVE_WORKLIST: DataQualityWorklistData = Object.freeze({ agentActive: false, open: [], dismissed: [] });
/** Off-browser / tests inject their own http; a real port is wired in the boot body. */
const NOOP_DISMISS_PORT: DataQualityDismissPort = { post: async () => 'lost_link' };

export function dataQualityInboxPortsFromData(
  data: DataQualityInboxData | undefined,
  worklist?: DataQualityWorklistData,
  dismissPort: DataQualityDismissPort = NOOP_DISMISS_PORT,
): DataQualityInboxPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    worklist: () => worklist ?? data?.worklist ?? INACTIVE_WORKLIST,
    // Default-deny: an absent permission list can read/dismiss nothing (the server would refuse it anyway).
    mayRead: () => held.has(DATA_QUALITY_READ_PERMISSION),
    mayDismiss: () => held.has(DATA_QUALITY_DISMISS_PERMISSION),
    dismissPort: () => dismissPort,
  };
}

/** Build the Data Quality inbox, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootDataQualityInbox(
  data: DataQualityInboxData | undefined,
  worklist?: DataQualityWorklistData,
  dismissPort?: DataQualityDismissPort,
): DataQualityInboxSession | null {
  if (data === undefined) return null;
  return createDataQualityInboxSession(
    { userId: data.userId === undefined ? null : data.userId },
    dataQualityInboxPortsFromData(data, worklist, dismissPort),
  );
}

/** The authenticated POST of a steward's dismiss/reopen decision — the operator's OWN session cookie
 *  (`credentials: 'same-origin'`), never a service token. A network/timeout is a retryable lost link, not a
 *  refusal, so a dropped connection never reads as "the server said no". The AI never calls this — a person does. */
function openDataQualityDismissPort(): DataQualityDismissPort {
  return {
    post: async ({ findingId, dismissed, reason }): Promise<DismissOutcome> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      const key = globalThis.crypto?.randomUUID?.() ?? `dq-dismiss-${findingId}-${String(dismissed)}`;
      const body = dismissed ? { findingId, reason } : { findingId, reopen: true };
      try {
        const res = await fetchFn('/v1/ai/data-quality/dismissals', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(body),
        });
        return res.status >= 200 && res.status < 300 ? 'recorded' : 'refused';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** Read the live worklist (a GET — read-only, commits nothing). Returns null offline/refused so the shell
 *  keeps whatever it was showing and its stale strip says the page is what the box last told it. */
export async function fetchDataQualityWorklist(): Promise<DataQualityWorklistData | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null; // off-browser (tests inject their own http)
  try {
    const res = await fetchFn('/v1/ai/data-quality/worklist', {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (res.status >= 400) return null;
    return (await res.json()) as DataQualityWorklistData;
  } catch {
    return null;
  }
}

// ── Operations inbox (A06) — the exact mirror of the Data Quality inbox above ──────────────────────────────

/** What the box tells the Operations inbox screen: who is looking, what they may do, and (optionally) the
 *  worklist it last carried. The worklist is a LIVE cloud read (`GET /v1/ai/operations/worklist`) refreshed by
 *  the shell when online; offline the screen shows its clearly-marked sample stand-in. */
export interface OperationsInboxData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly worklist?: OperationsWorklistData;
}

const OPERATIONS_READ_PERMISSION = 'ai.proposal.read';
const OPERATIONS_DISMISS_PERMISSION = 'ai.suggestion.dismiss';
const INACTIVE_OPERATIONS_WORKLIST: OperationsWorklistData = Object.freeze({ agentActive: false, open: [], dismissed: [] });
const NOOP_OPERATIONS_DISMISS_PORT: OperationsDismissPort = { post: async () => 'lost_link' };

export function operationsInboxPortsFromData(
  data: OperationsInboxData | undefined,
  worklist?: OperationsWorklistData,
  dismissPort: OperationsDismissPort = NOOP_OPERATIONS_DISMISS_PORT,
): OperationsInboxPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    worklist: () => worklist ?? data?.worklist ?? INACTIVE_OPERATIONS_WORKLIST,
    // Default-deny: an absent permission list can read/dismiss nothing (the server would refuse it anyway).
    mayRead: () => held.has(OPERATIONS_READ_PERMISSION),
    mayDismiss: () => held.has(OPERATIONS_DISMISS_PERMISSION),
    dismissPort: () => dismissPort,
  };
}

/** Build the Operations inbox, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootOperationsInbox(
  data: OperationsInboxData | undefined,
  worklist?: OperationsWorklistData,
  dismissPort?: OperationsDismissPort,
): OperationsInboxSession | null {
  if (data === undefined) return null;
  return createOperationsInboxSession(
    { userId: data.userId === undefined ? null : data.userId },
    operationsInboxPortsFromData(data, worklist, dismissPort),
  );
}

/** The authenticated POST of an operator's set-aside/reopen decision — the operator's OWN session cookie
 *  (`credentials: 'same-origin'`), never a service token. A network/timeout is a retryable lost link, not a
 *  refusal, so a dropped connection never reads as "the server said no". The AI never calls this — a person does. */
function openOperationsDismissPort(): OperationsDismissPort {
  return {
    post: async ({ findingId, dismissed, reason }): Promise<DismissOutcome> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      const key = globalThis.crypto?.randomUUID?.() ?? `ops-dismiss-${findingId}-${String(dismissed)}`;
      const body = dismissed ? { findingId, reason } : { findingId, reopen: true };
      try {
        const res = await fetchFn('/v1/ai/operations/dismissals', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(body),
        });
        return res.status >= 200 && res.status < 300 ? 'recorded' : 'refused';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** Read the live worklist (a GET — read-only, commits nothing). Returns null offline/refused so the shell
 *  keeps whatever it was showing and its stale strip says the page is what the box last told it. */
export async function fetchOperationsWorklist(): Promise<OperationsWorklistData | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null; // off-browser (tests inject their own http)
  try {
    const res = await fetchFn('/v1/ai/operations/worklist', {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (res.status >= 400) return null;
    return (await res.json()) as OperationsWorklistData;
  } catch {
    return null;
  }
}

// ── Loss-prevention investigations inbox (M15) — the manager's open-cases screen ────────────────────────────

/** What the box tells the loss-prevention inbox screen: who is looking, what they may do, and (optionally) the
 *  worklist it last carried. The open cases are a LIVE cloud read (`GET /v1/loss-prevention/cases`) refreshed by
 *  the shell when online; offline the screen shows its clearly-marked sample stand-in. */
export interface LossPreventionInboxData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly worklist?: LpWorklistData;
}

const LP_READ_PERMISSION = 'lp.case.read';
const LP_MANAGE_PERMISSION = 'lp.case.manage';
const EMPTY_LP_WORKLIST: LpWorklistData = Object.freeze({ openCount: 0, totalValueMinor: 0, cases: [] });
const NOOP_LP_CLOSE_PORT: LpCloseCasePort = { post: async () => 'lost_link' };

export function lpInboxPortsFromData(
  data: LossPreventionInboxData | undefined,
  worklist?: LpWorklistData,
  closePort: LpCloseCasePort = NOOP_LP_CLOSE_PORT,
): LpInboxPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    worklist: () => worklist ?? data?.worklist ?? EMPTY_LP_WORKLIST,
    // Default-deny: an absent permission list can read/close nothing (the server would refuse it anyway).
    mayRead: () => held.has(LP_READ_PERMISSION),
    mayManage: () => held.has(LP_MANAGE_PERMISSION),
    closePort: () => closePort,
  };
}

/** Build the loss-prevention inbox, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootLpInbox(
  data: LossPreventionInboxData | undefined,
  worklist?: LpWorklistData,
  closePort?: LpCloseCasePort,
): LpInboxSession | null {
  if (data === undefined) return null;
  return createLpInboxSession(
    { userId: data.userId === undefined ? null : data.userId },
    lpInboxPortsFromData(data, worklist, closePort),
  );
}

/** The authenticated POST of a manager's close decision — the manager's OWN session cookie
 *  (`credentials: 'same-origin'`), never a service token. A network/timeout is a retryable lost link, not a
 *  refusal, so a dropped connection never reads as "the server said no". The caseId rides in the URL; the
 *  server records the close in the caller's own name and enforces §28/evidence for a "proven" outcome. */
function openLpClosePort(): LpCloseCasePort {
  return {
    post: async ({ caseId, outcome, note }): Promise<CloseResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      const key = globalThis.crypto?.randomUUID?.() ?? `lp-close-${caseId}-${outcome}`;
      try {
        const res = await fetchFn(`/v1/loss-prevention/cases/${encodeURIComponent(caseId)}/close`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ outcome, note }),
        });
        return res.status >= 200 && res.status < 300 ? 'closed' : 'refused';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** Read the live open-investigations worklist (a GET — read-only). Returns null offline/refused so the shell
 *  keeps whatever it was showing and its stale strip says the page is what the box last told it. */
/** Round 8: an identity-only screen payload — who is looking and the permission words they hold, nothing else. */
export interface ViewerIdentity {
  readonly userId?: string;
  readonly permissions: readonly string[];
}

/** Wave 2: keep the store the box named for the page (it starts on it) beside who is looking — nothing else. */
function withStore(viewer: ViewerIdentity | undefined, raw: unknown): (ViewerIdentity & { readonly storeId?: string }) | undefined {
  if (viewer === undefined) return undefined;
  const storeId = raw !== null && typeof raw === 'object' ? (raw as { storeId?: unknown }).storeId : undefined;
  return typeof storeId === 'string' && storeId.trim() !== '' ? { ...viewer, storeId: storeId.trim() } : viewer;
}

/**
 * Keep only who is looking and the permission words from an injected payload; `undefined` (nobody named) when it is
 * absent or malformed. The permissions only shape what a screen OFFERS — the cloud re-checks every act.
 */
/** Round 12: the Month-end page's words and readings (tested in `finance-close-session.ts`). */
export const FINANCE_CLOSE_KIT = Object.freeze({ closeWords, rupees, paiseOf, sayOutcome, flagWords, paymentStateWords, conflictWords });
/** Round 12: the competitor-price panel's words and readings (tested in `competitor-price-session.ts`). */
export const COMPETITOR_PRICE_KIT = Object.freeze({ competitorWords, gapWords, competitorOutcomeWords, rupees, sources: COMPETITOR_SOURCES });
/** OB-570 "A": the scale-label rules panel's words and readings (tested in `scale-label-rules-session.ts`). */
export const SCALE_RULES_KIT = Object.freeze({ scaleRuleWords, describeScaleRule, scaleRuleOutcomeWords, setByWords, kinds: SCALE_VALUE_KINDS });

export function viewerIdentity(raw: unknown): ViewerIdentity | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r['permissions']) || !r['permissions'].every((p) => typeof p === 'string')) return undefined;
  const userId = typeof r['userId'] === 'string' && r['userId'].trim() !== '' ? r['userId'] : undefined;
  return { ...(userId === undefined ? {} : { userId }), permissions: [...(r['permissions'] as string[])] };
}

export async function fetchLpWorklist(): Promise<LpWorklistData | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const res = await fetchFn('/v1/loss-prevention/cases', {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (res.status >= 400) return null;
    const worklist = (await res.json()) as LpWorklistData;
    // PF-07: today's exceptions the store's rules raised on head office's own record, beside the open cases. A failed
    // read leaves them out (the cases still show) rather than showing "nothing raised".
    try {
      const raisedRes = await fetchFn('/v1/loss-prevention/exceptions', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
      if (raisedRes.status < 400) {
        const body = (await raisedRes.json()) as { exceptions?: LpWorklistData['raised'] };
        if (Array.isArray(body.exceptions)) return { ...worklist, raised: body.exceptions };
      }
    } catch { /* the cases are still shown */ }
    return worklist;
  } catch {
    return null;
  }
}

// ── Delivery-substitution exception inbox (M19-FR-01 · Item 2) — the queue member's work screen ────────────

/** What the box tells the delivery-exceptions inbox screen: who is looking, what they may do, and (optionally) the
 *  worklist it last carried. The exceptions are a LIVE cloud read (`GET /v1/orders/substitution-exceptions`)
 *  refreshed by the shell when online; offline the screen shows its clearly-marked sample stand-in. */
export interface SubstitutionExceptionInboxData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly worklist?: SubExceptionWorklistData;
}

const SUB_EXC_READ_PERMISSION = 'order.read';
const SUB_EXC_WORK_PERMISSION = 'order.exception.work';
const EMPTY_SUB_EXC_WORKLIST: SubExceptionWorklistData = Object.freeze({
  exceptions: [], count: 0, atRiskMinor: 0, open: { count: 0, atRiskMinor: 0, breached: 0 },
  queues: { fulfilment_supervisor: 0, customer_service_desk: 0, finance_recon_queue: 0, duty_manager: 0 },
});
const NOOP_SUB_EXC_ACTION_PORT: SubExceptionActionPort = { post: async () => 'lost_link' };

export function subExceptionPortsFromData(
  data: SubstitutionExceptionInboxData | undefined,
  worklist?: SubExceptionWorklistData,
  actionPort: SubExceptionActionPort = NOOP_SUB_EXC_ACTION_PORT,
): SubExceptionInboxPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    worklist: () => worklist ?? data?.worklist ?? EMPTY_SUB_EXC_WORKLIST,
    // Default-deny: an absent permission list can read/work nothing (the server would refuse it anyway).
    mayRead: () => held.has(SUB_EXC_READ_PERMISSION),
    mayWork: () => held.has(SUB_EXC_WORK_PERMISSION),
    actionPort: () => actionPort,
  };
}

/** Build the delivery-exceptions inbox, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootSubExceptionInbox(
  data: SubstitutionExceptionInboxData | undefined,
  worklist?: SubExceptionWorklistData,
  actionPort?: SubExceptionActionPort,
): SubExceptionInboxSession | null {
  if (data === undefined) return null;
  return createSubExceptionInboxSession(
    { userId: data.userId === undefined ? null : data.userId },
    subExceptionPortsFromData(data, worklist, actionPort),
  );
}

/** The authenticated POST of a queue member's act (claim / release / resolve) — the member's OWN session cookie
 *  (`credentials: 'same-origin'`), never a service token. A network/timeout is a retryable lost link, not a
 *  refusal, so a dropped connection never reads as "the server said no". The exceptionId rides in the URL
 *  (colon-joined, so it is one segment — encoded); the server appends the act to the exception's history in the
 *  caller's own name and re-checks that the caller staffs the queue (§28: a picker never approves). */
function openSubExceptionActionPort(): SubExceptionActionPort {
  return {
    post: async ({ action, exceptionId, body }): Promise<SubExceptionActionResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      const key = globalThis.crypto?.randomUUID?.() ?? `sub-exc-${action}-${exceptionId}-${Date.now()}`;
      try {
        const res = await fetchFn(`/v1/orders/substitution-exceptions/${encodeURIComponent(exceptionId)}/${action}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(body ?? {}),
        });
        return res.status >= 200 && res.status < 300 ? 'done' : 'refused';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** Read the live exceptions worklist (a GET — read-only). Returns null offline/refused so the shell keeps whatever
 *  it was showing and its stale strip says the page is what the box last told it. */
export async function fetchSubExceptionWorklist(): Promise<SubExceptionWorklistData | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const res = await fetchFn('/v1/orders/substitution-exceptions', {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (res.status >= 400) return null;
    return (await res.json()) as SubExceptionWorklistData;
  } catch {
    return null;
  }
}

// ── Day book (M23-FR-01) — the accountant's posting screen ─────────────────────────────────────────────────

/** What the box tells the day-book screen: who is looking and what they may do. The day itself is a LIVE cloud
 *  read (`GET /v1/finance/day-book/:tradingDay`) the shell fetches for the chosen day; offline the screen shows
 *  its clearly-marked sample stand-in. */
export interface DayBookScreenData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
}

const DAY_BOOK_READ_PERMISSION = 'finance.period.read';
const DAY_BOOK_POST_PERMISSION = 'finance.journal.post';
const NOOP_DAY_BOOK_POST_PORT: DayBookPostPort = { post: async () => ({ result: 'lost_link' }) };

export function dayBookPortsFromData(
  data: DayBookScreenData | undefined,
  current: DayBookReadData | null,
  postPort: DayBookPostPort = NOOP_DAY_BOOK_POST_PORT,
): DayBookPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    dayBook: () => current,
    // Default-deny: an absent permission list can read/post nothing (the server would refuse it anyway).
    mayRead: () => held.has(DAY_BOOK_READ_PERMISSION),
    mayPost: () => held.has(DAY_BOOK_POST_PERMISSION),
    postPort: () => postPort,
  };
}

/** Build the day-book session, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootDayBook(
  data: DayBookScreenData | undefined,
  current: DayBookReadData | null = null,
  postPort?: DayBookPostPort,
): DayBookSession | null {
  if (data === undefined) return null;
  return createDayBookSession(
    { userId: data.userId === undefined ? null : data.userId },
    dayBookPortsFromData(data, current, postPort),
  );
}

/** The authenticated POST of the accountant's posting — the accountant's OWN session cookie
 *  (`credentials: 'same-origin'`), never a service token, with an idempotency key (a day posted twice is one
 *  posting on the server too). 201 = journals appended; 200 = nothing new; 409 `posting_map_not_defined` is told
 *  as such; any other refusal is a refusal; a network/timeout is a retryable lost link, never "the server said no". */
function openDayBookPostPort(): DayBookPostPort {
  return {
    post: async ({ tradingDay }): Promise<DayBookPostResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { result: 'lost_link' };
      const key = globalThis.crypto?.randomUUID?.() ?? `day-book-post-${tradingDay}-${Date.now()}`;
      try {
        const res = await fetchFn(`/v1/finance/day-book/${encodeURIComponent(tradingDay)}/post`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({}),
        });
        if (res.status === 201 || res.status === 200) {
          const body = (await res.json()) as DayBookPostBody;
          return { result: res.status === 201 ? 'posted' : 'nothing_new', body };
        }
        if (res.status === 409) {
          try {
            const code = String(((await res.json()) as { error?: { code?: string } }).error?.code ?? '');
            if (code === 'posting_map_not_defined') return { result: 'no_posting_map' };
          } catch { /* an unreadable refusal is still a refusal */ }
        }
        return { result: 'refused' };
      } catch {
        return { result: 'lost_link' };
      }
    },
  };
}

/** Read one trading day's day book (a GET — read-only). Returns null offline/refused so the shell keeps whatever it
 *  was showing and its stale strip says the page is what the box last told it. */
export async function fetchDayBook(tradingDay: string): Promise<DayBookReadData | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const res = await fetchFn(`/v1/finance/day-book/${encodeURIComponent(tradingDay)}`, {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (res.status >= 400) return null;
    return (await res.json()) as DayBookReadData;
  } catch {
    return null;
  }
}

// ── Document templates (M01-FR-02) — the setup person's versioned wording screen ──────────────────────────

/** What the box tells the document-templates screen: who is looking and what they may do. The templates are LIVE
 *  cloud reads (`GET /v1/org/document-templates` and `…/:kind`) the shell fetches; offline the screen shows its
 *  clearly-marked sample stand-in. */
export interface DocumentTemplatesScreenData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
}

const DOC_TEMPLATE_READ_PERMISSION = 'platform.setup.read';
const DOC_TEMPLATE_WRITE_PERMISSION = 'platform.setup.write';
const NOOP_DOC_TEMPLATE_ACT_PORT: DocumentTemplateActPort = {
  draft: async () => ({ result: 'lost_link' }), approve: async () => ({ result: 'lost_link' }), publish: async () => ({ result: 'lost_link' }),
};

export function documentTemplatePortsFromData(
  data: DocumentTemplatesScreenData | undefined,
  register: TemplateRegisterData | null,
  kind: TemplateKindData | null,
  actPort: DocumentTemplateActPort = NOOP_DOC_TEMPLATE_ACT_PORT,
): DocumentTemplatePorts {
  const held = new Set(data?.permissions ?? []);
  return {
    register: () => register,
    kind: () => kind,
    // Default-deny: an absent permission list can read/write nothing (the server would refuse it anyway).
    mayRead: () => held.has(DOC_TEMPLATE_READ_PERMISSION),
    mayWrite: () => held.has(DOC_TEMPLATE_WRITE_PERMISSION),
    actPort: () => actPort,
  };
}

/** Build the document-templates session, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootDocumentTemplates(
  data: DocumentTemplatesScreenData | undefined,
  register: TemplateRegisterData | null = null,
  kind: TemplateKindData | null = null,
  actPort?: DocumentTemplateActPort,
): DocumentTemplatesSession | null {
  if (data === undefined) return null;
  return createDocumentTemplatesSession(
    { userId: data.userId === undefined ? null : data.userId },
    documentTemplatePortsFromData(data, register, kind, actPort),
  );
}

/** The authenticated POSTs of the setup person's acts — their OWN session cookie (`credentials: 'same-origin'`),
 *  never a service token, each with an idempotency key (a retried draft is one version on the server too).
 *  201 = drafted; 200 = approved / published; 400 `template_content_invalid` is told with the cloud's words; 403
 *  `maker_cannot_approve` is told as the §28 refusal; 409 (`not_a_draft` / `not_approved` / `already_published`)
 *  is a state conflict by name; any other refusal is a refusal; a network/timeout is a retryable lost link. */
function openDocumentTemplateActPort(): DocumentTemplateActPort {
  const base = '/v1/org/document-templates';
  const post = async (path: string, body: unknown, ok: (v: TemplateVersionView & { supersededVersion?: number }) => DocumentTemplateActResult): Promise<DocumentTemplateActResult> => {
    const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
    if (fetchFn === undefined) return { result: 'lost_link' };
    const key = globalThis.crypto?.randomUUID?.() ?? `doc-template-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      const res = await fetchFn(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      if (res.status === 201 || res.status === 200) return ok((await res.json()) as TemplateVersionView & { supersededVersion?: number });
      let error: { code?: string; whatHappened?: string } = {};
      try { error = ((await res.json()) as { error?: { code?: string; whatHappened?: string } }).error ?? {}; } catch { /* an unreadable refusal is still a refusal */ }
      if (res.status === 400 && error.code === 'template_content_invalid') return { result: 'content_invalid', problems: [error.whatHappened ?? 'the template content was refused'] };
      if (res.status === 403 && error.code === 'maker_cannot_approve') return { result: 'maker_cannot_approve' };
      if (res.status === 409 && typeof error.code === 'string') return { result: 'state_conflict', code: error.code };
      return { result: 'refused' };
    } catch {
      return { result: 'lost_link' };
    }
  };
  return {
    draft: ({ kind, content, note }) => post(`${base}/${encodeURIComponent(kind)}/versions`, { content, ...(note === undefined ? {} : { note }) }, (v) => ({ result: 'drafted', version: v })),
    approve: ({ kind, version }) => post(`${base}/${encodeURIComponent(kind)}/versions/${version}/approve`, {}, (v) => ({ result: 'approved', version: v })),
    publish: ({ kind, version }) => post(`${base}/${encodeURIComponent(kind)}/versions/${version}/publish`, {}, (v) => ({
      result: 'published', version: v, ...(v.supersededVersion === undefined ? {} : { supersededVersion: v.supersededVersion }),
    })),
  };
}

async function getJson<T>(path: string): Promise<T | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const res = await fetchFn(path, { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status >= 400) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Read the register (a GET — read-only). Null offline/refused so the shell keeps what it was showing. */
export const fetchDocumentTemplates = (): Promise<TemplateRegisterData | null> => getJson<TemplateRegisterData>('/v1/org/document-templates');
/** Read one kind's versions (a GET — read-only). */
export const fetchDocumentTemplateKind = (kind: string): Promise<TemplateKindData | null> => getJson<TemplateKindData>(`/v1/org/document-templates/${encodeURIComponent(kind)}`);

// ── Manager rostering screen (M25-FR-01) — the "who is on, what is the roster short" desk ──────────────────

/** What the box tells the rostering screen: who is looking, what they may do, and (optionally) the worklist it
 *  last carried. The gaps and the roster context are a LIVE cloud read (`GET /v1/hr/workforce/roster` +
 *  `/roster-gaps`) refreshed by the shell when online; offline the screen shows its clearly-marked sample
 *  stand-in. */
export interface RosteringScreenData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly worklist?: RosteringData;
  /** Round 8 · OB-531: the store computer's copy of the roster from the signed pack (with when head office last sent it);
   *  shown read-only ONLY when head office cannot be reached. `null`/absent = the box holds none. */
  readonly boxRoster?: (RosteringData & { readonly asAt: string; readonly storeId?: string }) | null;
}

/** Round 8 · OB-531: what the live roster read came back as — head office's answer, a lost link, or a refusal. */
export type RosteringRead =
  | { readonly kind: 'live'; readonly worklist: RosteringData }
  | { readonly kind: 'unreachable' }
  | { readonly kind: 'refused'; readonly status: number }
  /** Round 9 · OB-539: the store PC's head-office sign-in failed (401 — none held, ended, or head office no longer believes it). */
  | { readonly kind: 'sign_in_refused' };

/** Round 8 · OB-531: the roster source and copy to show for a read — head office's live answer; else, ONLY when head office
 *  cannot be reached, the store computer's copy (read-only, with its age); else said plainly, never an empty roster. */
export function rosteringViewFor(data: RosteringScreenData | undefined, read: RosteringRead): { readonly worklist: RosteringData; readonly config: Omit<RosteringConfig, 'userId'> } {
  if (read.kind === 'live') return { worklist: read.worklist, config: { source: 'head_office' } };
  if (read.kind === 'refused') return { worklist: EMPTY_ROSTERING, config: { source: 'refused' } };
  // OB-539: a failed head-office sign-in (401) also shows the store computer's copy, saying head office refused the sign-in.
  const signInRefused = read.kind === 'sign_in_refused';
  const copy = data?.boxRoster;
  if (copy === undefined || copy === null || typeof copy.asAt !== 'string') return { worklist: EMPTY_ROSTERING, config: { source: signInRefused ? 'sign_in_refused' : 'unreachable' } };
  return {
    worklist: { gaps: Array.isArray(copy.gaps) ? copy.gaps : [], employees: Array.isArray(copy.employees) ? copy.employees : [], shifts: Array.isArray(copy.shifts) ? copy.shifts : [], assignments: Array.isArray(copy.assignments) ? copy.assignments : [] },
    config: { source: 'box_copy', heldAsAt: copy.asAt, heldBecause: signInRefused ? 'sign_in_refused' : 'unreachable' },
  };
}

const ROSTER_READ_PERMISSION = 'workforce.roster.read';
const ROSTER_MANAGE_PERMISSION = 'workforce.roster.manage';
const EMPTY_ROSTERING: RosteringData = Object.freeze({ gaps: [], employees: [], shifts: [], assignments: [] });
const NOOP_ASSIGN_PORT: AssignPort = { post: async () => 'lost_link' };

export function rosteringPortsFromData(
  data: RosteringScreenData | undefined,
  worklist?: RosteringData,
  assignPort: AssignPort = NOOP_ASSIGN_PORT,
): RosteringPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    worklist: () => worklist ?? data?.worklist ?? EMPTY_ROSTERING,
    // Default-deny: an absent permission list can read/assign nothing (the server would refuse it anyway).
    mayRead: () => held.has(ROSTER_READ_PERMISSION),
    mayManage: () => held.has(ROSTER_MANAGE_PERMISSION),
    assignPort: () => assignPort,
  };
}

/** Build the rostering screen, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootRostering(
  data: RosteringScreenData | undefined,
  worklist?: RosteringData,
  assignPort?: AssignPort,
): RosteringSession | null {
  if (data === undefined) return null;
  // OB-531 · P-08: with no roster in hand yet, the screen says it is reading head office — never "no gaps".
  const known = worklist !== undefined || data.worklist !== undefined;
  return createRosteringSession(
    { userId: data.userId === undefined ? null : data.userId, ...(known ? {} : { source: 'loading' as const }) },
    rosteringPortsFromData(data, worklist, assignPort),
  );
}

/** The authenticated POST of a manager's assignment — the manager's OWN session cookie
 *  (`credentials: 'same-origin'`), never a service token. A network/timeout is a retryable lost link, not a
 *  refusal, so a dropped connection never reads as "the server said no". The shift and employee ride in the
 *  URL; the server records the assignment in the caller's own name and re-checks `workforce.roster.manage`. */
function openAssignPort(): AssignPort {
  return {
    post: async ({ shiftId, employeeId, role }): Promise<AssignResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      const key = globalThis.crypto?.randomUUID?.() ?? `asg-${shiftId}-${employeeId}-${role}`;
      try {
        const res = await fetchFn(
          `/v1/hr/workforce/shifts/${encodeURIComponent(shiftId)}/assignments/${encodeURIComponent(employeeId)}`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ role }),
          },
        );
        return res.status >= 200 && res.status < 300 ? 'assigned' : 'refused';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** Read the live roster worklist: the stored roster (employees/shifts/assignments) folded with the cloud's
 *  gaps engine. Two GETs (both read-only, `workforce.roster.read`); returns null offline/refused so the shell
 *  keeps whatever it was showing and its stale strip says the page is what the box last told it. */
export async function fetchRosteringWorklist(): Promise<RosteringData | null> {
  const read = await readRosteringWorklist();
  return read.kind === 'live' ? read.worklist : null;
}

/** Round 8 · OB-531: the same two GETs, saying WHY when there is no answer: a lost link or a head-office outage (5xx) is
 *  "cannot be reached" (the screen may then show the store computer's copy); any other refusal is a refusal. */
export async function readRosteringWorklist(fetchFn: typeof fetch | undefined = (globalThis as { fetch?: typeof fetch }).fetch): Promise<RosteringRead> {
  if (fetchFn === undefined) return { kind: 'unreachable' };
  try {
    const [rosterRes, gapsRes] = await Promise.all([
      fetchFn('/v1/hr/workforce/roster', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' }),
      fetchFn('/v1/hr/workforce/roster-gaps', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' }),
    ]);
    const worst = Math.max(rosterRes.status, gapsRes.status);
    if (worst >= 500) return { kind: 'unreachable' };
    // OB-539: a 401 is the store PC's head-office sign-in failing (the box holds none for this person, or head office no
    // longer believes it) — unless the box says it is its OWN office PIN sign-in that ended, which is not head office's.
    if (rosterRes.status === 401 || gapsRes.status === 401) {
      const refusal = rosterRes.status === 401 ? rosterRes : gapsRes;
      const code = await refusal.json().then((b: unknown) => (b as { error?: { code?: unknown } } | null)?.error?.code, () => undefined);
      if (code !== 'office_sign_in_needed') return { kind: 'sign_in_refused' };
    }
    if (worst >= 400) return { kind: 'refused', status: worst };
    const roster = (await rosterRes.json()) as { employees?: unknown; shifts?: unknown; assignments?: unknown };
    const gapsBody = (await gapsRes.json()) as { gaps?: unknown };
    return {
      kind: 'live',
      worklist: {
        gaps: Array.isArray(gapsBody.gaps) ? (gapsBody.gaps as RosteringData['gaps']) : [],
        employees: Array.isArray(roster.employees) ? (roster.employees as RosteringData['employees']) : [],
        shifts: Array.isArray(roster.shifts) ? (roster.shifts as RosteringData['shifts']) : [],
        assignments: Array.isArray(roster.assignments) ? (roster.assignments as RosteringData['assignments']) : [],
      },
    };
  } catch {
    return { kind: 'unreachable' };
  }
}

// ── Manager checklist screen (M25-FR-02) — the "did the shift open/close, and what is outstanding" desk ────

/** What the box tells the checklist screen: who is looking, what they may do, and (optionally) the worklist it
 *  last carried. The checklists are a LIVE cloud read (`GET /v1/hr/workforce/checklists`) refreshed by the shell
 *  when online; offline the screen shows its clearly-marked sample stand-in. */
export interface ChecklistScreenData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly worklist?: ChecklistData;
  /**
   * Fix batch 3 (D-008): the store rules' closing checklist(s) as the STORE COMPUTER holds them — the same items Today
   * counts and the day close checks — for the running day (and the day waiting to be closed while it has a blocking item
   * open). Shown first, ticked on the box. Absent: head office sent this store no closing checklist.
   */
  readonly storeChecklists?: readonly StoredChecklist[];
}

const CHECKLIST_READ_PERMISSION = 'workforce.checklist.read';
const CHECKLIST_MANAGE_PERMISSION = 'workforce.roster.manage';
const EMPTY_CHECKLISTS: ChecklistData = Object.freeze({ checklists: [] });
const NOOP_SUBMIT_CHECKLIST_PORT: SubmitChecklistPort = { post: async () => 'lost_link' };

export function checklistPortsFromData(
  data: ChecklistScreenData | undefined,
  worklist?: ChecklistData,
  submitPort: SubmitChecklistPort = NOOP_SUBMIT_CHECKLIST_PORT,
  tickPort?: TickChecklistPort,
): ChecklistPorts {
  const held = new Set(data?.permissions ?? []);
  // Fix batch 3 (D-008): ONE source — the store computer's copy of the store rules' closing checklist leads; a head-office
  // checklist filed under the same id (its relayed copy of the very same ticks) is not listed twice.
  const store = (data?.storeChecklists ?? []).map((c) => ({ ...c, source: 'store_rules' as const }));
  const ids = new Set(store.map((c) => c.checklistId));
  const merged = (list: ChecklistData): ChecklistData =>
    store.length === 0 ? list : { checklists: [...store, ...list.checklists.filter((c) => !ids.has(c.checklistId))] };
  return {
    worklist: () => merged(worklist ?? data?.worklist ?? EMPTY_CHECKLISTS),
    ...(tickPort === undefined ? {} : { tickPort: () => tickPort }),
    // Default-deny: an absent permission list can read/sign nothing (the server would refuse it anyway).
    mayRead: () => held.has(CHECKLIST_READ_PERMISSION),
    mayManage: () => held.has(CHECKLIST_MANAGE_PERMISSION),
    submitPort: () => submitPort,
  };
}

/** Build the checklist screen, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootChecklist(
  data: ChecklistScreenData | undefined,
  worklist?: ChecklistData,
  submitPort?: SubmitChecklistPort,
  tickPort?: TickChecklistPort,
): ChecklistSession | null {
  if (data === undefined) return null;
  return createChecklistSession(
    { userId: data.userId === undefined ? null : data.userId },
    checklistPortsFromData(data, worklist, submitPort, tickPort),
  );
}

/**
 * Fix batch 3 (D-008): tick ONE store-rules closing-checklist item on the STORE COMPUTER — a cross-port POST to the box's
 * lane socket (`/lane/checklist-tick`) carrying the office sign-in, so the box records it in the signed-in person's own
 * name. A dropped link is a lost link, never a tick (P-08). `undefined` with no box to post to.
 */
export function openChecklistTickPort(laneWriteBase: string | undefined): TickChecklistPort | undefined {
  if (laneWriteBase === undefined) return undefined;
  return {
    post: async ({ forDate, itemId }): Promise<TickResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { ticked: false, lostLink: true };
      try {
        const res = await fetchFn(`${laneWriteBase}/lane/checklist-tick`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ forDate, itemId }),
        });
        const body = (await res.json().catch(() => ({}))) as { ticked?: boolean; reason?: string; reasonTa?: string };
        if (res.status >= 200 && res.status < 300 && body.ticked === true) return { ticked: true };
        return {
          ticked: false, reason: typeof body.reason === 'string' && body.reason !== '' ? body.reason : 'the store computer did not tick it',
          ...(typeof body.reasonTa === 'string' && body.reasonTa !== '' ? { reasonTa: body.reasonTa } : {}),
        };
      } catch {
        return { ticked: false, lostLink: true };
      }
    },
  };
}

/** The authenticated POST of a manager's signed checklist — the manager's OWN session cookie
 *  (`credentials: 'same-origin'`), never a service token. A network/timeout is a retryable lost link, not a
 *  refusal, so a dropped connection never reads as "the server said no". The checklistId rides in the URL; the
 *  server records the checklist in the caller's own name and re-checks `workforce.roster.manage` (and refuses a
 *  blocking item still outstanding). */
function openSubmitChecklistPort(): SubmitChecklistPort {
  return {
    post: async ({ checklistId, kind, items, signedBy, branchId, forDate }): Promise<ChecklistSubmitResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      const key = globalThis.crypto?.randomUUID?.() ?? `checklist-${checklistId}-${signedBy ?? 'unsigned'}`;
      try {
        const res = await fetchFn(`/v1/hr/workforce/checklists/${encodeURIComponent(checklistId)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ kind, items, ...(signedBy === undefined ? {} : { signedBy }), ...(branchId === undefined ? {} : { branchId }), ...(forDate === undefined ? {} : { forDate }) }),
        });
        return res.status >= 200 && res.status < 300 ? 'recorded' : 'refused';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** Read the live checklist worklist (a GET — read-only). Returns null offline/refused so the shell keeps
 *  whatever it was showing and its stale strip says the page is what the box last told it. The cloud route hands
 *  back `{ checklists, count, blocked }`; only the checklists are needed (the session recomputes the rest). */
export async function fetchChecklistWorklist(): Promise<ChecklistData | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const res = await fetchFn('/v1/hr/workforce/checklists', {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (res.status >= 400) return null;
    const body = (await res.json()) as { checklists?: unknown };
    return { checklists: Array.isArray(body.checklists) ? (body.checklists as readonly StoredChecklist[]) : [] };
  } catch {
    return null;
  }
}

// ── Production quality-release screen (M11-FR-03) — the "which finished batches may go on sale" desk ───────

/** What the box tells the production screen: who is looking, what they may do, and (optionally) the board it
 *  last carried. The runs are a LIVE cloud read (`GET /v1/production/runs`) refreshed by the shell when online;
 *  offline the screen shows its clearly-marked sample stand-in. */
export interface ProductionScreenData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly worklist?: ProductionData;
  /** FUL-13: where this store's production is made (the kitchen location), when the store computer knows it. */
  readonly productionLocationId?: string;
  /** OB-288 lane 2: the store this box is — what a run saved through the store computer names. */
  readonly storeId?: string;
  /** OB-288 lane 2: head office's board and recipes as the store computer last heard them (null: never told). */
  readonly board?: { readonly asAt: string; readonly ageMinutes: number; readonly runs: readonly ProductionRun[]; readonly recipes: readonly unknown[]; readonly enabledDepartments: readonly string[] } | null;
  /** Round 7 · OB-502: the store computer's judgement of the signed-in person's food-handling certificate (null: nobody named). */
  readonly foodHandling?: { readonly allowed: boolean; readonly words?: { readonly en: string; readonly ta: string }; readonly validUntil?: string; readonly expiredOn?: string } | null;
}

/** The last problem the production screen's device queue hit with this device's storage — shown, never silent (P-08). */
export let productionStorageProblem: string | undefined;

/** OB-288 lane 2: open the production screen's durable device queue, keyed per store like the other served screens'. */
export function openProductionOutbox(storeId: string, storage?: DeviceStorage): SyncOutbox {
  const store = storage ?? (globalThis as { localStorage?: DeviceStorage }).localStorage;
  const onProblem = (why: string): void => { productionStorageProblem = why; };
  return openDeviceOutbox(guardedStore(`sre.production.outbox.${storeId}`, store, onProblem), onProblem);
}

/** OB-288 lane 2: the production screen's leg of the shared device → box path, as the same ERP surface. */
export function openProductionRelay(laneWriteBase: string | undefined, queue: ProductionQueue, outbox: SyncOutbox): ManagerRelay | undefined {
  if (laneWriteBase === undefined) return undefined;
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return undefined;
  return {
    syncNow: async () => {
      const result = await drainToBox({ outbox, boxBase: laneWriteBase, source: 'manager', fetch: fetchFn });
      const statuses = await boxStatus({ boxBase: laneWriteBase, keys: queue.handedKeys(), fetch: fetchFn });
      if (statuses !== undefined) queue.noteBoxStatus(statuses);
      return { handed: result.handed, refused: result.refused, failed: result.failed, offline: result.offline };
    },
  };
}

/** FUL-13 — the production staff's task paths (record a run, print a label) over the existing APIs, each under the
 *  person's own session; the server re-checks every rule. */
const PRODUCTION_COMMIT_PERMISSION = 'production.plan.commit';
const PRODUCTION_LABEL_PERMISSION = 'production.recipe.manage';

/** The kernel's refusal words (under `error`), or a top-level one, or a plain fallback. */
const refusalWords = async (res: Response, fallback: string): Promise<string> => {
  const body = (await res.json().catch(() => ({}))) as { whatHappened?: string; error?: { whatHappened?: string } };
  return body.error?.whatHappened ?? body.whatHappened ?? fallback;
};

export function openRunCommitPort(): RunCommitPort {
  return {
    post: async ({ runId, ...body }): Promise<TaskPostResult<{ runId: string }>> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { result: 'lost_link' };
      try {
        // Keyed on the run id: the same run sent twice is one run (the server refuses a different one under that id).
        const res = await fetchFn(`/v1/production/runs/${encodeURIComponent(runId)}`, {
          method: 'POST', credentials: 'same-origin',
          headers: { 'content-type': 'application/json', 'idempotency-key': `run-${runId}`, accept: 'application/json' },
          body: JSON.stringify(body),
        });
        if (res.status >= 200 && res.status < 300) return { result: 'done', value: { runId } };
        return { result: 'refused', reason: await refusalWords(res, 'head office did not record the run') };
      } catch {
        return { result: 'lost_link' };
      }
    },
  };
}

export function openLabelPort(): LabelPort {
  return {
    post: async ({ runId, ...body }): Promise<TaskPostResult<{ lines: readonly string[] }>> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { result: 'lost_link' };
      try {
        const res = await fetchFn(`/v1/production/runs/${encodeURIComponent(runId)}/label`, {
          method: 'POST', credentials: 'same-origin',
          headers: { 'content-type': 'application/json', 'idempotency-key': globalThis.crypto?.randomUUID?.() ?? `label-${runId}-${body.priceMinor}`, accept: 'application/json' },
          body: JSON.stringify(body),
        });
        if (res.status >= 200 && res.status < 300) {
          const ok = (await res.json().catch(() => ({}))) as { lines?: unknown };
          return { result: 'done', value: { lines: Array.isArray(ok.lines) ? ok.lines.filter((l): l is string => typeof l === 'string') : [] } };
        }
        return { result: 'refused', reason: await refusalWords(res, 'head office did not make the label') };
      } catch {
        return { result: 'lost_link' };
      }
    },
  };
}

/** Build the production staff's task paths over a board (the runs a label may be printed for). OB-288 lane 2: on the store
 *  computer the run, the weigh and the release are SAVED through it and the box prints the label. */
export function bootProductionTasks(
  data: ProductionScreenData | undefined, worklist?: ProductionData,
  ports?: { commit?: RunCommitPort; label?: LabelPort; weigh?: WeighPort; savedWork?: () => readonly SavedWorkRow[]; queued?: boolean },
): ProductionTasksSession | null {
  if (data === undefined) return null;
  const held = new Set(data.permissions ?? []);
  const board = (): ProductionData => worklist ?? data.worklist ?? (data.board === undefined || data.board === null ? undefined : { runs: data.board.runs }) ?? EMPTY_PRODUCTION;
  return createProductionTasksSession(
    { userId: data.userId === undefined ? null : data.userId, defaultLocationId: data.productionLocationId ?? null },
    {
      mayCommit: () => held.has(PRODUCTION_COMMIT_PERMISSION),
      mayLabel: () => held.has(PRODUCTION_LABEL_PERMISSION),
      commitPort: () => ports?.commit ?? null,
      labelPort: () => ports?.label ?? null,
      runs: () => board().runs,
      queued: () => ports?.queued === true,
      labelFromBox: () => ports?.queued === true,
      weighPort: () => ports?.weigh ?? null,
      savedWork: () => ports?.savedWork?.() ?? [],
    },
  );
}

const PRODUCTION_READ_PERMISSION = 'production.read';
const PRODUCTION_RELEASE_PERMISSION = 'production.release';
const EMPTY_PRODUCTION: ProductionData = Object.freeze({ runs: [] });
const NOOP_RELEASE_PORT: ReleasePort = { post: async () => 'lost_link' };

export function productionPortsFromData(
  data: ProductionScreenData | undefined,
  worklist?: ProductionData,
  releasePort: ReleasePort = NOOP_RELEASE_PORT,
): ProductionPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    worklist: () => worklist ?? data?.worklist ?? EMPTY_PRODUCTION,
    // Default-deny: an absent permission list can read/release nothing (the server would refuse it anyway).
    mayRead: () => held.has(PRODUCTION_READ_PERMISSION),
    mayRelease: () => held.has(PRODUCTION_RELEASE_PERMISSION),
    releasePort: () => releasePort,
  };
}

/** Build the production screen, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootProduction(
  data: ProductionScreenData | undefined,
  worklist?: ProductionData,
  releasePort?: ReleasePort,
): ProductionSession | null {
  if (data === undefined) return null;
  return createProductionSession(
    { userId: data.userId === undefined ? null : data.userId },
    productionPortsFromData(data, worklist, releasePort),
  );
}

/** The authenticated POST of a QC operator's release decision — the operator's OWN session cookie
 *  (`credentials: 'same-origin'`), never a service token. A network/timeout is a retryable lost link, not a
 *  refusal, so a dropped connection never reads as "the server said no". The runId rides in the URL; the server
 *  records the decision in the caller's own name, re-checks `production.release`, and refuses an expired batch.
 *  A 2xx on a pass is a release; a 2xx on a fail is a recorded hold (the batch stays in quarantine). */
function openReleasePort(): ReleasePort {
  return {
    post: async ({ runId, qcPassed, notes }): Promise<ReleaseResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      const key = globalThis.crypto?.randomUUID?.() ?? `release-${runId}-${qcPassed ? 'pass' : 'fail'}`;
      try {
        const res = await fetchFn(`/v1/production/runs/${encodeURIComponent(runId)}/release`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ qcPassed, ...(notes === undefined ? {} : { notes }) }),
        });
        if (res.status < 200 || res.status >= 300) return 'refused';
        return qcPassed ? 'released' : 'held';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** Read the live production board (a GET — read-only). Returns null offline/refused so the shell keeps whatever
 *  it was showing and its stale strip says the page is what the box last told it. The cloud route hands back
 *  `{ runs, asAt }`; only the runs are needed (the session recomputes the rest). */
export async function fetchProductionBoard(): Promise<ProductionData | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const res = await fetchFn('/v1/production/runs', {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (res.status >= 400) return null;
    const body = (await res.json()) as { runs?: unknown };
    return { runs: Array.isArray(body.runs) ? (body.runs as readonly ProductionRun[]) : [] };
  } catch {
    return null;
  }
}

// ── Facilities maintenance & compliance screen (M26-FR-03) — the "what statutory / safety check is overdue" desk ─

/** What the box tells the facilities screen: who is looking, what they may do, and (optionally) the overdue list
 *  it last carried. The overdue tasks are a LIVE cloud read (`GET /v1/facilities/overdue`) refreshed by the shell
 *  when online; offline the screen shows its clearly-marked sample stand-in. */
export interface FacilitiesScreenData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly worklist?: FacilitiesData;
  /** OB-288 lane 2: the store this box is, and head office's food-safety checks as the box last heard them (null: never told). */
  readonly storeId?: string;
  readonly foodSafety?: HeldFoodSafety | null;
  /** OB-333: head office's held batches as the box last heard them (null: never told). */
  readonly qualityHolds?: HeldQualityHolds | null;
}

/** OB-288 lane 2: open the facilities screen's durable device queue (food-safety checks), keyed per store. */
export function openFacilitiesOutbox(storeId: string, storage?: DeviceStorage): SyncOutbox {
  const store = storage ?? (globalThis as { localStorage?: DeviceStorage }).localStorage;
  const onProblem = (why: string): void => { productionStorageProblem = why; };
  return openDeviceOutbox(guardedStore(`sre.facilities.outbox.${storeId}`, store, onProblem), onProblem);
}

/** OB-288 lane 2: the food-safety checks' leg of the shared device → box path. */
export function openFoodSafetyRelay(laneWriteBase: string | undefined, queue: FoodSafetyQueue, outbox: SyncOutbox): ManagerRelay | undefined {
  if (laneWriteBase === undefined) return undefined;
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return undefined;
  return {
    syncNow: async () => {
      const result = await drainToBox({ outbox, boxBase: laneWriteBase, source: 'manager', fetch: fetchFn });
      const statuses = await boxStatus({ boxBase: laneWriteBase, keys: queue.handedKeys(), fetch: fetchFn });
      if (statuses !== undefined) queue.noteBoxStatus(statuses);
      return { handed: result.handed, refused: result.refused, failed: result.failed, offline: result.offline };
    },
  };
}

/** OB-333: the quality-hold releases' leg of the shared device → box path (the same facilities queue on this device). */
export function openQualityReleaseRelay(laneWriteBase: string | undefined, queue: QualityReleaseQueue, outbox: SyncOutbox): ManagerRelay | undefined {
  if (laneWriteBase === undefined) return undefined;
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return undefined;
  return {
    syncNow: async () => {
      const result = await drainToBox({ outbox, boxBase: laneWriteBase, source: 'manager', fetch: fetchFn });
      const statuses = await boxStatus({ boxBase: laneWriteBase, keys: queue.handedKeys(), fetch: fetchFn });
      if (statuses !== undefined) queue.noteBoxStatus(statuses);
      return { handed: result.handed, refused: result.refused, failed: result.failed, offline: result.offline };
    },
  };
}

const FACILITIES_READ_PERMISSION = 'facilities.overdue.read';
const FACILITIES_COMPLETE_PERMISSION = 'facilities.task.record';
const EMPTY_FACILITIES: FacilitiesData = Object.freeze({ overdue: [] });
const NOOP_COMPLETE_PORT: CompletePort = { post: async () => 'lost_link' };
const NOOP_VERIFY_PORT: FacilitiesVerifyPort = { post: async () => 'lost_link' };

export function facilitiesPortsFromData(
  data: FacilitiesScreenData | undefined,
  worklist?: FacilitiesData,
  completePort: CompletePort = NOOP_COMPLETE_PORT,
  verifyPort: FacilitiesVerifyPort = NOOP_VERIFY_PORT,
): FacilitiesPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    worklist: () => worklist ?? data?.worklist ?? EMPTY_FACILITIES,
    // Default-deny: an absent permission list can read/complete nothing (the server would refuse it anyway).
    mayRead: () => held.has(FACILITIES_READ_PERMISSION),
    mayComplete: () => held.has(FACILITIES_COMPLETE_PERMISSION),
    completePort: () => completePort,
    verifyPort: () => verifyPort,
  };
}

/** Build the facilities screen, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootFacilities(
  data: FacilitiesScreenData | undefined,
  worklist?: FacilitiesData,
  completePort?: CompletePort,
  verifyPort?: FacilitiesVerifyPort,
): FacilitiesSession | null {
  if (data === undefined) return null;
  return createFacilitiesSession(
    { userId: data.userId === undefined ? null : data.userId },
    facilitiesPortsFromData(data, worklist, completePort, verifyPort),
  );
}

/** The authenticated POST of a facilities manager's "it's done" decision — the manager's OWN session cookie
 *  (`credentials: 'same-origin'`), never a service token. A network/timeout is a retryable lost link, not a
 *  refusal, so a dropped connection never reads as "the server said no". The taskId rides in the URL; the server
 *  records the decision in the caller's own name, re-checks `facilities.task.record`, and refuses a completion
 *  with no required evidence or a self-verified safety check (§28). A 2xx is a recorded completion; a 4xx/5xx is
 *  a refusal the screen surfaces rather than fakes (P-08). */
function openCompletePort(): CompletePort {
  return {
    post: async ({ taskId, completedBy, evidenceRefs, note }): Promise<CompleteResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      const key = globalThis.crypto?.randomUUID?.() ?? `complete-${taskId}-${completedBy}`;
      try {
        const res = await fetchFn(`/v1/facilities/tasks/${encodeURIComponent(taskId)}/complete`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            completedBy,
            ...(evidenceRefs === undefined ? {} : { evidenceRefs }),
            ...(note === undefined ? {} : { note }),
          }),
        });
        if (res.status < 200 || res.status >= 300) return 'refused';
        // 202 is the honest middle: recorded in the completer's name, NOT accepted until a second person verifies it.
        return res.status === 202 ? 'awaiting_verification' : 'completed';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** The authenticated POST of a SECOND person's verification — their own session cookie, an empty body: the server
 *  takes the verifier from the sign-in and refuses the person who did the check (Wave 2b · PA-03, §28). */
function openFacilitiesVerifyPort(): FacilitiesVerifyPort {
  return {
    post: async ({ taskId }): Promise<FacilitiesVerifyResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      const key = globalThis.crypto?.randomUUID?.() ?? `verify-${taskId}-${Date.now()}`;
      try {
        const res = await fetchFn(`/v1/facilities/tasks/${encodeURIComponent(taskId)}/verify`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: '{}',
        });
        return res.status >= 200 && res.status < 300 ? 'verified' : 'refused';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** Read the live overdue board (a GET — read-only). Returns null offline/refused so the shell keeps whatever it
 *  was showing and its stale strip says the page is what the box last told it. The cloud route hands back
 *  `{ overdue, complianceRisks, asAt }`; only the overdue tasks are needed (the session recomputes the rest).
 *  The route measures lateness against today, so a local YYYY-MM-DD is passed as `?asOf=`. */
export async function fetchFacilitiesBoard(): Promise<FacilitiesData | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  // OB-606: the SHOP's today (its zone, as the store computer told this page) — never this browser's own date.
  const asOf = shopDay().today();
  try {
    const res = await fetchFn(`/v1/facilities/overdue?asOf=${asOf}`, {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (res.status >= 400) return null;
    const body = (await res.json()) as { overdue?: unknown; scheduledCount?: unknown };
    return {
      overdue: Array.isArray(body.overdue) ? (body.overdue as readonly OverdueTask[]) : [],
      // U0 (P-08): absent from an older head office → the session reads "not known", never "all clear".
      ...(typeof body.scheduledCount === 'number' ? { scheduledCount: body.scheduledCount } : {}),
    };
  } catch {
    return null;
  }
}

// ── Refund-exceptions review screen (M13-FR-01/03 · M17) — the governance/loss surface ─────────────────────────

/** What the box tells the refund-exceptions screen: who is looking, what they may do, and (optionally) the
 *  exceptions it last carried. The flagged refunds are a LIVE cloud read
 *  (`GET /v1/pos/return-governance-exceptions`) refreshed by the shell when online; offline the screen shows
 *  its clearly-marked sample stand-in. Read-only — there is no write from this screen. */
export interface ReturnGovernanceData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly exceptions?: ReturnGovernanceExceptions;
}

const RETURN_GOVERNANCE_READ_PERMISSION = 'lp.case.read';
const EMPTY_RETURN_GOVERNANCE: ReturnGovernanceExceptions = Object.freeze({ exceptionCount: 0, totalRefundMinor: 0, exceptions: [] });

export function returnGovernancePortsFromData(
  data: ReturnGovernanceData | undefined,
  exceptions?: ReturnGovernanceExceptions,
): ReturnGovernancePorts {
  const held = new Set(data?.permissions ?? []);
  return {
    exceptions: () => exceptions ?? data?.exceptions ?? EMPTY_RETURN_GOVERNANCE,
    // Default-deny: an absent permission list can read nothing (the server would refuse it anyway).
    mayRead: () => held.has(RETURN_GOVERNANCE_READ_PERMISSION),
  };
}

/** Build the refund-exceptions screen, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootReturnGovernance(
  data: ReturnGovernanceData | undefined,
  exceptions?: ReturnGovernanceExceptions,
): ReturnGovernanceSession | null {
  if (data === undefined) return null;
  return createReturnGovernanceSession(
    { userId: data.userId === undefined ? null : data.userId },
    returnGovernancePortsFromData(data, exceptions),
  );
}

/** Read the live refund exceptions (a GET — read-only). Returns null offline/refused so the shell keeps
 *  whatever it was showing and its stale strip says the page is what the box last told it. The cloud route
 *  hands back `{ count, exceptions }`; the ₹ total is derived here for the summary. */
export async function fetchReturnGovernanceExceptions(): Promise<ReturnGovernanceExceptions | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const res = await fetchFn('/v1/pos/return-governance-exceptions', {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (res.status >= 400) return null;
    const raw = (await res.json()) as { count?: number; exceptions?: ReturnGovernanceExceptions['exceptions'] };
    const exceptions = raw.exceptions ?? [];
    return {
      exceptionCount: raw.count ?? exceptions.length,
      totalRefundMinor: exceptions.reduce((sum, e) => sum + e.refundMinor, 0),
      exceptions,
    };
  } catch {
    return null;
  }
}

// ── Cash-office over/short sign-off (M14-FR-02) ───────────────────────────────────────────────────────────────

/** What the box tells the cash-office over/short screen: who is looking, what they may do, and (optionally) the
 *  worklist it last carried. The open over/shorts are a LIVE cloud read (`GET /v1/shifts/over-short`) refreshed
 *  by the shell when online; offline the screen shows its clearly-marked sample stand-in. */
export interface CashOfficeData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly worklist?: CashOverShortData;
  /** D-2 (OB-773): the drawers the store computer itself recorded closing over/short, over its last `days` trading days. */
  readonly boxOverShort?: { readonly days: number; readonly closes: readonly OverShortView[] };
}

/** D-2: what one live read of the over/short worklist answered — the worklist, or why it could not be read (P-08). */
export type OverShortRead =
  | { readonly result: 'read'; readonly worklist: CashOverShortData }
  | { readonly result: 'unreachable' | 'refused' };

const OVERSHORT_READ_PERMISSION = 'till.shift.read';
const OVERSHORT_REVIEW_PERMISSION = 'till.overshort.review';
// D-2 (OB-773 · P-08): this empty list stands ONLY behind a worklist that is marked unread (`worklistRead` says so), so the
// session says "Not known — why", never "every drawer is signed off". It is never shown as head office's answer.
const UNREAD_OVERSHORT_WORKLIST: CashOverShortData = Object.freeze({ openCount: 0, totalVarianceMinor: 0, open: [] });
const NOOP_SIGNOFF_PORT: OverShortSignOffPort = { post: async () => 'lost_link' };

/**
 * The cash office's ports. `worklist` is head office's answer when one was READ (passed in, or carried by the box);
 * otherwise the worklist is NOT KNOWN — `unread` says why (default: not read yet) — and never an empty list (D-2).
 */
export function cashOfficePortsFromData(
  data: CashOfficeData | undefined,
  worklist?: CashOverShortData,
  signOffPort: OverShortSignOffPort = NOOP_SIGNOFF_PORT,
  unread: Extract<WorklistRead, { read: false }>['why'] = 'not_read_yet',
): CashOfficePorts {
  const held = new Set(data?.permissions ?? []);
  const had = worklist ?? data?.worklist;
  const box = data?.boxOverShort;
  return {
    worklist: () => had ?? UNREAD_OVERSHORT_WORKLIST,
    worklistRead: () => (had !== undefined ? { read: true } : { read: false, why: unread }),
    ...(box === undefined ? {} : { boxOverShort: () => box }),
    // Default-deny: an absent permission list can read/sign off nothing (the server would refuse it anyway).
    mayRead: () => held.has(OVERSHORT_READ_PERMISSION),
    mayReview: () => held.has(OVERSHORT_REVIEW_PERMISSION),
    signOffPort: () => signOffPort,
  };
}

/** Build the cash-office session, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootCashOffice(
  data: CashOfficeData | undefined,
  worklist?: CashOverShortData,
  signOffPort?: OverShortSignOffPort,
): CashOfficeSession | null {
  if (data === undefined) return null;
  return createCashOfficeSession(
    { userId: data.userId === undefined ? null : data.userId },
    cashOfficePortsFromData(data, worklist, signOffPort),
  );
}

/** The authenticated POST of a reviewer's over/short sign-off — the reviewer's OWN session cookie
 *  (`credentials: 'same-origin'`), never a service token. A network/timeout is a retryable lost link, not a
 *  refusal. The shiftId rides in the URL; the server records the sign-off in the caller's own name and enforces
 *  §28 (a reviewer may not sign off a drawer they counted). */
function openSignOffPort(): OverShortSignOffPort {
  return {
    post: async ({ shiftId, disposition, note }): Promise<SignOffResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      const key = globalThis.crypto?.randomUUID?.() ?? `overshort-review-${shiftId}`;
      try {
        const res = await fetchFn(`/v1/shifts/${encodeURIComponent(shiftId)}/over-short/review`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ disposition, note }),
        });
        return res.status >= 200 && res.status < 300 ? 'signed' : 'refused';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** One row of the over/short route body (`GET /v1/shifts/over-short`) — the shape the cloud hands back, with the
 *  reviewed rows carrying their sign-off. */
interface RawOverShortRow {
  readonly shiftId: string; readonly tillId: string; readonly cashierId: string; readonly tradingDay: string;
  readonly varianceMinor: number; readonly reasonCode: string | null; readonly reviewed: boolean;
  /** Batch 20a · T1: the shift's cash loans and safe drops (null: the close did not keep them by kind). */
  readonly loansMinor?: number | null; readonly safeDropsMinor?: number | null;
}

/** Read the live over/short worklist (a GET — read-only) and keep only the OPEN (unsigned) rows — the ones the
 *  cash office has to work. Offline or refused it says which (D-2 · P-08): the shell then shows "Not known — why",
 *  never the empty list's all-clear. */
export async function fetchOverShortWorklist(): Promise<OverShortRead> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { result: 'unreachable' };
  try {
    const res = await fetchFn('/v1/shifts/over-short', {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (res.status >= 400) return { result: 'refused' };
    const body = (await res.json()) as { overShort?: readonly RawOverShortRow[] };
    const open: OverShortView[] = (body.overShort ?? [])
      .filter((r) => !r.reviewed)
      .map((r) => ({
        shiftId: r.shiftId, tillId: r.tillId, cashierId: r.cashierId, tradingDay: r.tradingDay,
        varianceMinor: r.varianceMinor, reasonCode: r.reasonCode,
        ...(typeof r.loansMinor === 'number' ? { loansMinor: r.loansMinor } : {}),
        ...(typeof r.safeDropsMinor === 'number' ? { safeDropsMinor: r.safeDropsMinor } : {}),
      }));
    return { result: 'read', worklist: { openCount: open.length, totalVarianceMinor: open.reduce((s, r) => s + r.varianceMinor, 0), open } };
  } catch {
    return { result: 'unreachable' };
  }
}

// ── Day reopen (M14-FR-04 / §28) ──────────────────────────────────────────────────────────────────────────────

/** What the box tells the day-reopen screen: who is looking, what they may do, and (optionally) the worklist it
 *  last carried. The locked days are a LIVE cloud read (`GET /v1/pos/day-close`) the shell refreshes when online;
 *  offline the screen shows its clearly-marked sample stand-in. */
export interface DayReopenScreenData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly worklist?: DayReopenData;
}

const DAYCLOSE_READ_PERMISSION = 'till.dayclose.read';
const DAYCLOSE_APPROVE_PERMISSION = 'till.dayclose.approve';
const EMPTY_LOCKED_DAYS: DayReopenData = Object.freeze({ lockedCount: 0, locked: [] });
const NOOP_REOPEN_PORT: DayReopenPort = { post: async () => 'lost_link' };

export function dayReopenPortsFromData(
  data: DayReopenScreenData | undefined,
  worklist?: DayReopenData,
  reopenPort: DayReopenPort = NOOP_REOPEN_PORT,
): DayReopenPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    worklist: () => worklist ?? data?.worklist ?? EMPTY_LOCKED_DAYS,
    // Default-deny: an absent permission list can read/reopen nothing (the server would refuse it anyway).
    mayRead: () => held.has(DAYCLOSE_READ_PERMISSION),
    mayReopen: () => held.has(DAYCLOSE_APPROVE_PERMISSION),
    reopenPort: () => reopenPort,
  };
}

/** Build the day-reopen session, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootDayReopen(
  data: DayReopenScreenData | undefined,
  worklist?: DayReopenData,
  reopenPort?: DayReopenPort,
): DayReopenSession | null {
  if (data === undefined) return null;
  return createDayReopenSession(
    { userId: data.userId === undefined ? null : data.userId },
    dayReopenPortsFromData(data, worklist, reopenPort),
  );
}

/** The reopen write goes to the BOX, not the cloud — cross-port on 127.0.0.1, the same reason the manager's
 *  close does (the box owns the locked day and re-queues the reopen; the cloud only has a synced-recording
 *  route). `laneWriteBase` names the box's lane socket; absent, there is no box to post to and the port stays a
 *  no-op that reports a lost link. A dropped link is a lost link, never a false "reopened" (P-08). */
export function openDayReopenPort(laneWriteBase: string | undefined, reopenedBy: string | null): DayReopenPort {
  if (laneWriteBase === undefined || reopenedBy === null || reopenedBy === '') return NOOP_REOPEN_PORT;
  return {
    post: async ({ dayCloseId, reason, approvedBy, approverPin, reopenerPin }): Promise<ReopenResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      try {
        const res = await fetchFn(`${laneWriteBase}/lane/day-reopen`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          // OB-259: the office sign-in travels with it — on the store PC the box reopens only for the person signed in here.
          credentials: 'include',
          // The reopener is the authenticated user at this screen (bound at boot from `dayReopenData.userId`); the approver
          // is named AND proves it with their own till PIN, keyed here (2b-vi-c-4). The box checks both PINs, enforces §28
          // (approver ≠ reopener) and seals who it verified; the PINs go to the box and nowhere else.
          body: JSON.stringify({ dayCloseId, reopenedBy, reason, approvedBy, approverPin, ...(reopenerPin === undefined ? {} : { reopenerPin }) }),
        });
        const body = (await res.json().catch(() => ({}))) as { reopened?: boolean };
        if (res.status >= 200 && res.status < 300 && body.reopened === true) return 'reopened';
        return 'refused';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** One row of `GET /v1/pos/day-close` — the cloud's locked-day list. */
interface RawDayCloseRow {
  readonly dayCloseId: string; readonly tradingDay: string; readonly closedBy: string; readonly closedAt: string; readonly locked: boolean;
}

/** Read the live locked-day worklist (a GET — read-only) and keep only the still-LOCKED days — the ones a
 *  reopen can act on. Returns null offline/refused so the shell keeps whatever it was showing. */
export async function fetchLockedDays(): Promise<DayReopenData | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const res = await fetchFn('/v1/pos/day-close', {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (res.status >= 400) return null;
    const body = (await res.json()) as { dayCloses?: readonly RawDayCloseRow[] };
    const locked: LockedDayView[] = (body.dayCloses ?? [])
      .filter((r) => r.locked)
      .map((r) => ({ dayCloseId: r.dayCloseId, tradingDay: r.tradingDay, closedBy: r.closedBy, closedAt: r.closedAt }));
    return { lockedCount: locked.length, locked };
  } catch {
    return null;
  }
}

// ── Stock health (M08 — read-only) ────────────────────────────────────────────────────────────────────────────

/** What the box tells the stock-health screen: who is looking, what they may read, and (optionally) a snapshot
 *  of the figures to render before/without a live read. */
export interface StockHealthScreenData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly snapshot?: StockHealthData;
}

const INVENTORY_READ_PERMISSION = 'inventory.availability.read';
const EMPTY_STOCK_HEALTH: StockHealthData = Object.freeze({});

export function stockHealthPortsFromData(
  data: StockHealthScreenData | undefined,
  snapshot?: StockHealthData,
): StockHealthPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    snapshot: () => snapshot ?? data?.snapshot ?? EMPTY_STOCK_HEALTH,
    // Default-deny: an absent permission list can read nothing (the server would refuse it anyway).
    mayRead: () => held.has(INVENTORY_READ_PERMISSION),
  };
}

/** Build the stock-health session, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootStockHealth(
  data: StockHealthScreenData | undefined,
  snapshot?: StockHealthData,
): StockHealthSession | null {
  if (data === undefined) return null;
  return createStockHealthSession(
    { userId: data.userId === undefined ? null : data.userId },
    stockHealthPortsFromData(data, snapshot),
  );
}

/** Read one inventory GET and return its parsed body, or null (offline, refused, or unreadable). Read-only. */
async function getInventory(path: string): Promise<Record<string, unknown> | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const res = await fetchFn(path, { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status >= 400) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Read the live stock-health figures — the five inventory reads folded into one snapshot (all GETs, read-only).
 *  Each section is optional: a read that fails leaves that section absent rather than a false zero (P-08).
 *  Returns null only when NOTHING could be read, so the shell keeps whatever it was showing. */
export async function fetchStockHealth(): Promise<StockHealthData | null> {
  const [availability, exceptions, valuation, ageing, performance] = await Promise.all([
    getInventory('/v1/inventory/availability'),
    getInventory('/v1/inventory/exceptions'),
    getInventory('/v1/inventory/valuation'),
    getInventory('/v1/inventory/ageing'),
    getInventory('/v1/inventory/performance'),
  ]);
  if (availability === null && exceptions === null && valuation === null && ageing === null && performance === null) {
    return null;
  }

  const out: {
    availability?: StockHealthData['availability']; negative?: StockHealthData['negative'];
    valuation?: StockHealthData['valuation']; ageing?: StockHealthData['ageing'];
    performance?: StockHealthData['performance'];
    asAt: Record<string, string>;
  } = { asAt: {} };

  type Money = { readonly minor: number; readonly currency: string };
  const asStr = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

  if (availability !== null && Array.isArray(availability['rows'])) {
    out.availability = (availability['rows'] as Record<string, unknown>[]).map((r) => ({
      productId: String(r['productId']), locationId: String(r['locationId']), onHandMinor: Number(r['onHandMinor']),
    }));
    const at = asStr(availability['asAt']); if (at !== undefined) out.asAt['availability'] = at;
  }
  if (exceptions !== null && Array.isArray(exceptions['negative'])) {
    out.negative = (exceptions['negative'] as Record<string, unknown>[]).map((r) => ({
      productId: String(r['productId']), locationId: String(r['locationId']), onHandMinor: Number(r['onHandMinor']),
      detail: String(r['detail'] ?? ''), ownerAction: String(r['ownerAction'] ?? ''),
      // D-016: head office's name for the item and the unit its quantity is counted in (OB-31), when it said them.
      ...(typeof r['name'] === 'string' && r['name'].trim() !== '' ? { name: r['name'] } : {}),
      ...(typeof r['uom'] === 'string' && r['uom'].trim() !== '' ? { uom: r['uom'] } : {}),
    }));
    const at = asStr(exceptions['asAt']); if (at !== undefined) out.asAt['negative'] = at;
  }
  if (valuation !== null && typeof valuation['totalValueMinor'] === 'number') {
    const rows = Array.isArray(valuation['rows']) ? (valuation['rows'] as Record<string, unknown>[]) : [];
    const currency = ((rows[0]?.['value'] as Money | undefined)?.currency) ?? 'INR';
    out.valuation = { totalValueMinor: valuation['totalValueMinor'] as number, currency };
    const at = asStr(valuation['asAt']); if (at !== undefined) out.asAt['valuation'] = at;
  }
  if (ageing !== null && typeof ageing['totalValue'] === 'object' && ageing['totalValue'] !== null) {
    const total = ageing['totalValue'] as Money;
    const oldest = (ageing['oldestBucketValue'] as Money | undefined) ?? { minor: 0, currency: total.currency };
    out.ageing = {
      oldestBucketValueMinor: oldest.minor, totalValueMinor: total.minor,
      unvaluedMinor: Number(ageing['unvaluedMinor'] ?? 0), currency: total.currency,
    };
    const at = asStr(ageing['asAt']); if (at !== undefined) out.asAt['ageing'] = at;
  }
  if (performance !== null && typeof performance['turns'] === 'object' && performance['turns'] !== null) {
    const ratio = (v: unknown): { readonly kind: 'ratio'; readonly bp: number } | { readonly kind: 'not_meaningful'; readonly because: string } =>
      v as { kind: 'ratio'; bp: number } | { kind: 'not_meaningful'; because: string };
    out.performance = {
      turns: ratio(performance['turns']), daysOfCover: ratio(performance['daysOfCover']), gmroi: ratio(performance['gmroi']),
    };
    const at = asStr(performance['asAt']); if (at !== undefined) out.asAt['performance'] = at;
  }

  return out;
}

// ── Stored-value oversight (M17-FR-03/04 — read-only) ────────────────────────────────────────────────────────

/** What the box tells the stored-value oversight screen: who is looking and what they may read. */
export interface StoredValueScreenData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
}

const STORED_VALUE_READ_PERMISSION = 'lp.case.read';

export function storedValuePortsFromData(
  data: StoredValueScreenData | undefined,
  current: StoredValueOversightData,
): StoredValueOversightPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    oversight: () => current,
    // Default-deny: an absent permission list reads nothing (the loss/books gate the cloud re-checks anyway).
    mayRead: () => held.has(STORED_VALUE_READ_PERMISSION),
  };
}

/** Build the stored-value oversight session over the given folded data, or null when the box carried no payload. */
export function bootStoredValue(
  data: StoredValueScreenData | undefined,
  current: StoredValueOversightData,
): StoredValueOversightSession | null {
  if (data === undefined) return null;
  return createStoredValueOversightSession(
    { userId: data.userId === undefined ? null : data.userId },
    storedValuePortsFromData(data, current),
  );
}

/** Read one stored-value GET and return its parsed body, or null (offline, refused, or unreadable). Read-only. */
async function getStoredValue(path: string): Promise<Record<string, unknown> | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const res = await fetchFn(path, { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status >= 400) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Read the store-wide redemption-velocity watch (GET, read-only); null when unreadable. */
export async function fetchStoredValueVelocity(): Promise<readonly VelocityFlagView[] | null> {
  const body = await getStoredValue('/v1/stored-value/velocity');
  if (body === null || !Array.isArray(body['flags'])) return null;
  return (body['flags'] as Record<string, unknown>[]).map((f) => ({
    instrumentId: String(f['instrumentId']), count: Number(f['count']), valueMinor: Number(f['valueMinor']),
    windowMinutes: Number(f['windowMinutes']), detail: String(f['detail'] ?? ''),
  }));
}

/** Reconcile the stored-value liability against the books' posted figure (GET, read-only); null when unreadable. */
export async function fetchStoredValueLiability(postedMinor: number): Promise<LiabilityReconciliationView | null> {
  if (!Number.isInteger(postedMinor) || postedMinor < 0) return null;
  const body = await getStoredValue(`/v1/stored-value/liability?posted=${postedMinor}`);
  if (body === null || typeof body['outstandingMinor'] !== 'number') return null;
  return {
    outstandingMinor: Number(body['outstandingMinor']), issuedMinor: Number(body['issuedMinor']),
    redeemedMinor: Number(body['redeemedMinor']), expiredMinor: Number(body['expiredMinor']),
    postedLiabilityMinor: Number(body['postedLiabilityMinor']), differenceMinor: Number(body['differenceMinor']),
    reconciles: body['reconciles'] === true, detail: String(body['detail'] ?? ''),
  };
}

/** Look up one household's cross-channel double-spends (GET, read-only); null when unreadable. */
export async function fetchStoredValueDoubleSpends(ownerRef: string): Promise<readonly DoubleSpendView[] | null> {
  if (ownerRef.trim() === '') return null;
  const body = await getStoredValue(`/v1/stored-value/households/${encodeURIComponent(ownerRef)}/double-spends`);
  if (body === null || !Array.isArray(body['doubleSpends'])) return null;
  return (body['doubleSpends'] as Record<string, unknown>[]).map((d) => ({
    instrumentId: String(d['instrumentId']), ownerRef: String(d['ownerRef']), overspentMinor: Number(d['overspentMinor']),
    channels: Array.isArray(d['channels']) ? (d['channels'] as unknown[]).map((c) => String(c)) : [],
    detail: String(d['detail'] ?? ''),
  }));
}

// ── Integration health (M32-FR-04 — read-only) ───────────────────────────────────────────────────────────────

export interface IntegrationHealthScreenData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
}

const INTEGRATION_HEALTH_READ_PERMISSION = 'platform.health.read';

export function integrationHealthPortsFromData(
  data: IntegrationHealthScreenData | undefined,
  current: IntegrationHealthData,
): IntegrationHealthPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    health: () => current,
    // Default-deny: an absent permission list reads nothing (the cloud re-checks platform.health.read anyway).
    mayRead: () => held.has(INTEGRATION_HEALTH_READ_PERMISSION),
  };
}

/** Build the integration-health session over the given folded data, or null when the box carried no payload. */
export function bootIntegrationHealth(
  data: IntegrationHealthScreenData | undefined,
  current: IntegrationHealthData,
): IntegrationHealthSession | null {
  if (data === undefined) return null;
  return createIntegrationHealthSession(
    { userId: data.userId === undefined ? null : data.userId },
    integrationHealthPortsFromData(data, current),
  );
}

const ADAPTER_STATES: readonly AdapterHealthState[] = ['healthy', 'degraded', 'failing', 'silent', 'disabled'];

/** Read the live integration-health picture (a GET — read-only); null when unreadable (offline or refused). */
export async function fetchIntegrationHealth(): Promise<IntegrationHealthData | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const res = await fetchFn('/v1/integration/health', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status >= 400) return null;
    const body = (await res.json()) as Record<string, unknown>;
    if (!Array.isArray(body['adapters'])) return null;
    const adapters: AdapterHealthView[] = (body['adapters'] as Record<string, unknown>[]).map((a) => {
      const state = ADAPTER_STATES.includes(a['state'] as AdapterHealthState) ? (a['state'] as AdapterHealthState) : 'silent';
      const mins = a['minutesSinceLastSuccess'];
      return {
        adapterId: String(a['adapterId']), category: String(a['category'] ?? ''), state,
        minutesSinceLastSuccess: mins === 'never' ? 'never' : Number(mins),
        consecutiveFailures: Number(a['consecutiveFailures'] ?? 0),
        shopKeepsTrading: a['shopKeepsTrading'] !== false,
        detail: String(a['detail'] ?? ''),
      };
    });
    return { adapters, posUnaffected: body['posUnaffected'] !== false, asAt: String(body['asAt'] ?? '') };
  } catch {
    return null;
  }
}

// ── Suppliers (M06-FR-01 · M23-FR-01 · §28) ─────────────────────────────────────────────────────────────────

const SUPPLIER_VIEW_PERMISSION = 'supplier.view';
const SUPPLIER_MANAGE_PERMISSION = 'purchase.supplier.manage';
const SUPPLIER_APPROVE_PERMISSION = 'purchase.supplier.approve';

/** What the box tells the Suppliers screen: who is looking, what they hold, and (optionally) a snapshot of the list.
 *  The list is a LIVE cloud read (`GET /v1/purchase/suppliers`), refreshed by the shell when online; offline the
 *  screen shows its clearly-marked sample stand-in. The two writes — propose, approve — run under the reader's own
 *  session on an explicit click; the cloud re-checks the authority and refuses the proposer as approver (§28). */
export interface SuppliersScreenData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly snapshot?: SuppliersData;
}

const EMPTY_SUPPLIERS: SuppliersData = Object.freeze({});

export function suppliersPortsFromData(
  data: SuppliersScreenData | undefined,
  snapshot?: SuppliersData,
  approvePort?: SupplierApprovePort,
  proposePort?: SupplierProposePort,
): SuppliersPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    snapshot: () => snapshot ?? data?.snapshot ?? EMPTY_SUPPLIERS,
    // Default-deny: an absent permission list can read / write nothing (the server would refuse it anyway).
    mayRead: () => held.has(SUPPLIER_VIEW_PERMISSION),
    mayPropose: () => held.has(SUPPLIER_MANAGE_PERMISSION),
    mayApprove: () => held.has(SUPPLIER_APPROVE_PERMISSION),
    approvePort: () => approvePort ?? null,
    proposePort: () => proposePort ?? null,
  };
}

/** Build the Suppliers session, or `null` when the box carried no payload (shell shows the sample). */
export function bootSuppliers(
  data: SuppliersScreenData | undefined,
  snapshot?: SuppliersData,
  approvePort?: SupplierApprovePort,
  proposePort?: SupplierProposePort,
): SuppliersSession | null {
  if (data === undefined) return null;
  return createSuppliersSession(
    { userId: data.userId === undefined ? null : data.userId },
    suppliersPortsFromData(data, snapshot, approvePort, proposePort),
  );
}

/** Read the live supplier list — one GET, read-only — and fold it into the screen's snapshot. Returns null when
 *  nothing could be read, so the shell keeps whatever it was showing. Each row's state, hold, verified bank, balance
 *  and reasons are carried through as the cloud said them; nothing is recomputed here (P-02). */
export async function fetchSuppliers(): Promise<SuppliersData | null> {
  const body = await getInventory('/v1/purchase/suppliers');
  if (body === null || !Array.isArray(body['suppliers'])) return null;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
  const suppliers: SupplierRowView[] = (body['suppliers'] as Record<string, unknown>[]).map((s) => {
    const totals = (s['totals'] ?? {}) as Record<string, unknown>;
    const bank = (s['bank'] ?? null) as Record<string, unknown> | null;
    const status = s['status'];
    return {
      supplierId: String(s['supplierId'] ?? ''), name: str(s['name']),
      status: status === 'proposed' || status === 'active' ? status : 'no_master_record',
      blocked: s['blocked'] === true, proposedBy: str(s['proposedBy']),
      bankAccountRef: bank === null ? null : str(bank['accountRef']),
      owedMinor: num(totals['owedMinor']), withheldMinor: num(totals['withheldMinor']), paidMinor: num(totals['paidMinor']),
      unmatchedInvoices: num(totals['unmatchedInvoices']), blockedInvoices: num(totals['blockedInvoices']), pendingReturns: num(totals['pendingReturns']),
      currency: 'INR',
      needsAttention: s['needsAttention'] === true,
      attention: (Array.isArray(s['attention']) ? s['attention'] : []).filter((r): r is SupplierAttentionReason => typeof r === 'string'),
    };
  });
  const out: SuppliersData = {
    suppliers,
    ...(typeof body['asAt'] === 'string' ? { asAt: body['asAt'] } : {}),
    ...(typeof body['owedMinor'] === 'number' ? { owedMinor: body['owedMinor'] } : {}),
  };
  return out;
}

/** The authenticated POST of a supplier APPROVAL — the approver's OWN session (`credentials: 'same-origin'`), never a
 *  service token; the server attributes the approval to the caller and refuses the proposer (§28). A fresh key per
 *  attempt: the approval is idempotent by STATE on the server (an approved supplier answers `alreadyApproved`), and a
 *  refused attempt by one person must never be replayed onto a different person's click. A network failure is a lost
 *  link, not a refusal (P-08). */
export function openSupplierApprovePort(): SupplierApprovePort {
  return {
    post: async ({ supplierId, reason }): Promise<ApprovePostResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { result: 'lost_link' };
      const key = globalThis.crypto?.randomUUID?.() ?? `supplier-approval-${supplierId}-${reason.length}`;
      try {
        const res = await fetchFn(`/v1/purchase/suppliers/${encodeURIComponent(supplierId)}/approval`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          // Only the reason rides along: the approver is the authenticated caller, never a body field.
          body: JSON.stringify({ reason }),
        });
        const body = (await res.json().catch(() => ({}))) as { alreadyApproved?: boolean; whatHappened?: string };
        if (res.status >= 200 && res.status < 300) return { result: body.alreadyApproved === true ? 'already_approved' : 'approved' };
        return { result: 'refused', reason: body.whatHappened ?? 'head office did not approve the supplier' };
      } catch {
        return { result: 'lost_link' };
      }
    },
  };
}

/** The authenticated POST that PROPOSES or updates a supplier (`POST /v1/purchase/suppliers/:id`). The proposer is
 *  the authenticated caller; a 201 is a new proposal, a 200 an update to an existing record; the cloud's
 *  `possibleDuplicates` are carried back so the screen can SAY them (M06-FR-01), never hide them. */
export function openSupplierProposePort(): SupplierProposePort {
  return {
    post: async (input): Promise<ProposePostResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { result: 'lost_link' };
      const key = globalThis.crypto?.randomUUID?.() ?? `supplier-propose-${input.supplierId}-${input.name.length}`;
      try {
        const res = await fetchFn(`/v1/purchase/suppliers/${encodeURIComponent(input.supplierId)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            name: input.name,
            ...(input.gstin === null ? {} : { gstin: input.gstin }),
            ...(input.phone === null ? {} : { phone: input.phone }),
            ...(input.email === null ? {} : { email: input.email }),
            ...(input.paymentTermsDays === null ? {} : { paymentTermsDays: input.paymentTermsDays }),
          }),
        });
        const body = (await res.json().catch(() => ({}))) as { created?: boolean; supplier?: { possibleDuplicates?: unknown }; whatHappened?: string };
        if (res.status >= 200 && res.status < 300) {
          const dupes = Array.isArray(body.supplier?.possibleDuplicates) ? body.supplier.possibleDuplicates.filter((d): d is string => typeof d === 'string') : [];
          return { result: body.created === false ? 'updated' : 'proposed', possibleDuplicates: dupes };
        }
        return { result: 'refused', reason: body.whatHappened ?? 'head office did not save the supplier' };
      } catch {
        return { result: 'lost_link' };
      }
    },
  };
}

// ── Floor indents (SP-8b · F08 · M09-FR-03 · §28 · §31) ────────────────────────────────────────────────────────

const INDENT_READ_PERMISSION = 'inventory.indent.read';
const INDENT_REQUEST_PERMISSION = 'inventory.indent.request';
const INDENT_APPROVE_PERMISSION = 'inventory.indent.approve';

/** What the box tells the Floor indents screen: who is looking, what they hold, the floor and back store, the products the
 *  floor may ask for, and (optionally) a snapshot of the register. The register is a LIVE cloud read
 *  (`GET /v1/floor/indents?open=true`); the ask and the count-in are queued on the DURABLE device queue and relayed through
 *  the box; the approval is an online write under the reader's session. */
export interface IndentsScreenData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly storeId?: string;
  readonly backStoreId?: string;
  readonly products?: readonly IndentProductOption[];
  readonly snapshot?: IndentsData;
}

const EMPTY_INDENTS: IndentsData = Object.freeze({});

/** The last problem the indents screen's device queue hit with this device's storage — shown, never silent (P-08). */
export let indentsStorageProblem: string | undefined;

/** Open the Floor indents screen's durable device queue (SP-8b), keyed per store like the manager's and the buyer's. */
export function openIndentsOutbox(storeId: string, storage?: DeviceStorage): SyncOutbox {
  const store = storage ?? (globalThis as { localStorage?: DeviceStorage }).localStorage;
  const onProblem = (why: string): void => { indentsStorageProblem = why; };
  return openDeviceOutbox(guardedStore(`sre.indents.outbox.${storeId}`, store, onProblem), onProblem);
}

/** Batch 2: resolving a shortfall confirms a stock loss — the stock adjustment's approval right (M08-FR-03). */
const INDENT_RESOLVE_PERMISSION = 'inventory.adjustment.approve';

export function indentsPortsFromData(data: IndentsScreenData | undefined, snapshot?: IndentsData, approvePort?: IndentApprovePort, resolvePort?: IndentResolvePort): IndentsPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    snapshot: () => snapshot ?? data?.snapshot ?? EMPTY_INDENTS,
    // Default-deny: an absent permission list can read / write nothing (the server would refuse it anyway).
    mayRead: () => held.has(INDENT_READ_PERMISSION),
    mayRequest: () => held.has(INDENT_REQUEST_PERMISSION),
    mayApprove: () => held.has(INDENT_APPROVE_PERMISSION),
    mayReceive: () => held.has(WRITE_OFF_APPEND_PERMISSION),
    approvePort: () => approvePort ?? null,
    mayResolve: () => held.has(INDENT_RESOLVE_PERMISSION),
    resolvePort: () => resolvePort ?? null,
  };
}

const indentsConfigFrom = (data: IndentsScreenData | undefined) => ({
  userId: data?.userId === undefined ? null : data.userId,
  storeId: data?.storeId ?? null,
  backStoreId: data?.backStoreId ?? null,
  products: data?.products ?? [],
  now: () => new Date().toISOString(),
});

/** Build the Floor indents session, or `null` when the box carried no payload (shell shows the sample). */
export function bootIndents(data: IndentsScreenData | undefined, outbox: SyncOutbox, snapshot?: IndentsData, approvePort?: IndentApprovePort, boxWords?: IndentBoxWords, resolvePort?: IndentResolvePort): IndentsSession | null {
  if (data === undefined) return null;
  return createIndentsSession(indentsConfigFrom(data), indentsPortsFromData(data, snapshot, approvePort, resolvePort), outbox, boxWords);
}

/** What the shell calls to move this screen's saved asks and counts along and learn where each has got to. */
export type IndentsRelay = ManagerRelay;

/** The indents screen's leg of the shared sync path: the same cross-port call to the box's lane socket the manager and
 *  buyer screens make, as the same ERP surface. `undefined` when no box is wired: the queue still fills and survives. */
export function openIndentsRelay(laneWriteBase: string | undefined, session: IndentsSession, outbox: SyncOutbox): IndentsRelay | undefined {
  if (laneWriteBase === undefined) return undefined;
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return undefined;
  return {
    syncNow: async () => {
      const result = await drainToBox({ outbox, boxBase: laneWriteBase, source: 'manager', fetch: fetchFn });
      const statuses = await boxStatus({ boxBase: laneWriteBase, keys: session.handedKeys(), fetch: fetchFn });
      if (statuses !== undefined) session.noteBoxStatus(statuses);
      return { handed: result.handed, refused: result.refused, failed: result.failed, offline: result.offline };
    },
  };
}

/** Read the live register — one GET, read-only — and fold it into the screen's snapshot. The figures are head office's;
 *  nothing is recomputed here (P-02). Returns null when nothing could be read, so the shell keeps what it was showing. */
export async function fetchIndents(): Promise<IndentsData | null> {
  const body = await getInventory('/v1/floor/indents?open=true');
  if (body === null || !Array.isArray(body['indents'])) return null;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const indents: IndentRowView[] = (body['indents'] as Record<string, unknown>[]).map((r) => {
    const totals = (r['totals'] ?? {}) as Record<string, unknown>;
    const lines: IndentLineView[] = (Array.isArray(totals['lines']) ? totals['lines'] as Record<string, unknown>[] : []).map((l) => ({
      productId: String(l['productId'] ?? ''), uom: String(l['uom'] ?? ''),
      requestedMinor: num(l['requestedMinor']), allocatedMinor: num(l['allocatedMinor']), issuedMinor: num(l['issuedMinor']), receivedMinor: num(l['receivedMinor']),
      inTransitMinor: num(l['inTransitMinor']), shortfallMinor: num(l['shortfallMinor']), outstandingMinor: num(l['outstandingMinor']),
    }));
    const issues: IndentIssueView[] = (Array.isArray(r['issues']) ? r['issues'] as Record<string, unknown>[] : []).map((i) => ({
      issueId: String(i['issueId'] ?? ''), issuedBy: String(i['issuedBy'] ?? ''), issuedAt: String(i['issuedAt'] ?? ''),
      state: i['state'] === 'received' ? 'received' : 'in_transit',
      lines: (Array.isArray(i['lines']) ? i['lines'] as Record<string, unknown>[] : []).map((l) => ({ productId: String(l['productId'] ?? ''), batchId: str(l['batchId']), quantityMinor: num(l['quantityMinor']) })),
      // Batch 2: who counted it in, what did not arrive, and whether that shortfall is resolved — head office's words.
      receivedBy: str(i['receivedBy']),
      shortfall: (Array.isArray(i['shortfall']) ? i['shortfall'] as Record<string, unknown>[] : []).map((s) => ({ productId: String(s['productId'] ?? ''), batchId: str(s['batchId']), quantityMinor: num(s['quantityMinor']), valueMinor: num(s['valueMinor']) })),
      resolvedBy: str((i['shortfallResolution'] as Record<string, unknown> | undefined)?.['resolvedBy']),
      lostValueMinor: i['shortfallResolution'] === undefined ? null : ((i['shortfallResolution'] as Record<string, unknown>)['lines'] as Record<string, unknown>[] | undefined ?? []).reduce((s, l) => s + num(l['lostValueMinor']), 0),
    }));
    return {
      indentId: String(r['indentId'] ?? ''), ...(typeof r['documentNumber'] === 'string' ? { documentNumber: r['documentNumber'] } : {}) /* OB-850 */, state: String(r['state'] ?? 'requested'), requestedBy: String(r['requestedBy'] ?? ''), requestedAt: String(r['requestedAt'] ?? ''),
      approvedBy: str(r['approvedBy']), fromLocationId: String(r['fromLocationId'] ?? ''), toLocationId: String(r['toLocationId'] ?? ''), reason: str(r['reason']),
      flags: strs(r['flags']), attention: strs(r['attention']), needsAttention: r['needsAttention'] === true, lines, issues,
    };
  });
  return {
    indents,
    ...(typeof body['asAt'] === 'string' ? { asAt: body['asAt'] } : {}),
    ...(typeof body['inTransitMinor'] === 'number' ? { inTransitMinor: body['inTransitMinor'] } : {}),
    ...(typeof body['outstandingMinor'] === 'number' ? { outstandingMinor: body['outstandingMinor'] } : {}),
  };
}

/** The authenticated POST of an indent APPROVAL — the approver's OWN session, never a service token; the server attributes
 *  the approval to the caller and refuses the requester (§28). A fresh key per attempt: approval is idempotent by STATE on
 *  the server, and one person's refusal must never replay onto another person's click. */
/** Batch 2 — the authenticated POST of a shortfall RESOLUTION under the resolver's own session: `{ reasonCode, note, lines }`
 *  where lines name only what turned up. The resolver is the caller, never a body field; head office refuses the issuer and
 *  the counter (§28). A fresh key per attempt: the server is idempotent by state (the same resolution again is 200). */
export function openIndentResolvePort(): IndentResolvePort {
  return {
    post: async ({ indentId, issueId, reasonCode, note, lines }): Promise<IndentResolvePostResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { result: 'lost_link' };
      const key = globalThis.crypto?.randomUUID?.() ?? `indent-resolution-${indentId}-${issueId}-${note.length}`;
      try {
        const res = await fetchFn(`/v1/floor/indents/${encodeURIComponent(indentId)}/issues/${encodeURIComponent(issueId)}/shortfall/resolution`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ reasonCode, note, lines: lines.map((l) => ({ productId: l.productId, ...(l.batchId === null ? {} : { batchId: l.batchId }), foundMinor: l.foundMinor })) }),
        });
        const body = (await res.json().catch(() => ({}))) as { alreadyResolved?: boolean; whatHappened?: string; error?: { whatHappened?: string } };
        if (res.status >= 200 && res.status < 300) return { result: body.alreadyResolved === true ? 'already_resolved' : 'resolved' };
        return { result: 'refused', reason: body.error?.whatHappened ?? body.whatHappened ?? 'head office did not record the resolution' };
      } catch {
        return { result: 'lost_link' };
      }
    },
  };
}

export function openIndentApprovePort(): IndentApprovePort {
  return {
    post: async ({ indentId, reason }): Promise<IndentApprovePostResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { result: 'lost_link' };
      const key = globalThis.crypto?.randomUUID?.() ?? `indent-approval-${indentId}-${reason.length}`;
      try {
        const res = await fetchFn(`/v1/floor/indents/${encodeURIComponent(indentId)}/approval`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          // Only the note rides along: the approver is the authenticated caller, never a body field; the allocation is head office's.
          body: JSON.stringify(reason === '' ? {} : { reason }),
        });
        const body = (await res.json().catch(() => ({}))) as { alreadyApproved?: boolean; whatHappened?: string; error?: { whatHappened?: string } };
        if (res.status >= 200 && res.status < 300) return { result: body.alreadyApproved === true ? 'already_approved' : 'approved' };
        // The kernel's refusal carries its words under `error` (a top-level `whatHappened` is read too, for older replies).
        return { result: 'refused', reason: body.error?.whatHappened ?? body.whatHappened ?? 'head office did not approve the indent' };
      } catch {
        return { result: 'lost_link' };
      }
    },
  };
}

// ── Goods-receipt review (M07-FR-02/03 — read-only) ──────────────────────────────────────────────────────────

/** What the box tells the goods-receipt review screen: who is looking, what they may read, and (optionally) a
 *  snapshot of the deliveries. The GRN list is a LIVE cloud read (`GET /v1/inventory/goods-receipt`), refreshed by
 *  the shell when online; offline the screen shows its clearly-marked sample stand-in. Read-only — capture is the
 *  handheld's, on the offline dock (§31). */
export interface GoodsReceiptScreenData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly snapshot?: GoodsReceiptData;
}

const EMPTY_GOODS_RECEIPT: GoodsReceiptData = Object.freeze({});

export function goodsReceiptPortsFromData(
  data: GoodsReceiptScreenData | undefined,
  snapshot?: GoodsReceiptData,
  returnPort?: GrnLineReturnPort,
  dispatchPort?: GrnLineDispatchPort,
  billMatchPort?: GrnBillMatchPort, // R9-A · OB-534
): GoodsReceiptPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    snapshot: () => snapshot ?? data?.snapshot ?? EMPTY_GOODS_RECEIPT,
    // Default-deny: an absent permission list can read nothing (the server would refuse it anyway).
    // R10-A · OB-543: the screen's own narrow read (`inventory.goodsreceipt.read`, the accountant's) opens it too.
    mayRead: () => held.has(INVENTORY_READ_PERMISSION) || held.has(GOODS_RECEIPT_SCREEN_READ_PERMISSION),
    // Batch 2: recording a supplier return is the route's own right (`inventory.movement.append`).
    mayRecordReturn: () => held.has(WRITE_OFF_APPEND_PERMISSION),
    returnPort: () => returnPort ?? null,
    // OB-204: the dispatch is the same route right; head office re-checks it and the e-way bill on every press.
    dispatchPort: () => dispatchPort ?? null,
    // R9-A · OB-534: matching a supplier bill is the bill-match route's own right; head office re-checks it (and the receiver).
    mayMatchBill: () => held.has('purchase.invoice.match'),
    billMatchPort: () => billMatchPort ?? null,
  };
}

/** OB-204 — the authenticated POST that a supplier return's goods are leaving under their e-way bill, under the reader's own
 *  session: exactly `{ reason }`; who dispatched is the caller, never a body field. Head office refuses by name
 *  (`ewb_required`) unless a generated e-way bill exists for the return's movement; a resend answers `alreadyDispatched`.
 *  No connection is `lost_link` — the dispatch is head office's record, so nothing is queued here (P-08). */
export function openGrnLineDispatchPort(): GrnLineDispatchPort {
  return {
    post: async ({ grnId, lineId, reason }): Promise<LineDispatchPostResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { result: 'lost_link' };
      const key = globalThis.crypto?.randomUUID?.() ?? `grn-line-dispatch-${grnId}-${lineId}-${reason.length}`;
      try {
        const res = await fetchFn(`/v1/inventory/goods-receipt/${encodeURIComponent(grnId)}/lines/${encodeURIComponent(lineId)}/dispatch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ reason }),
        });
        const body = (await res.json().catch(() => ({}))) as { alreadyDispatched?: boolean; dispatch?: { ewbNo?: unknown }; whatHappened?: string; error?: { code?: string; whatHappened?: string } };
        if (res.status >= 200 && res.status < 300) {
          const ewbNo = typeof body.dispatch?.ewbNo === 'string' ? body.dispatch.ewbNo : null;
          return { result: body.alreadyDispatched === true ? 'already_dispatched' : 'dispatched', ewbNo };
        }
        const reasonWords = body.error?.whatHappened ?? body.whatHappened ?? 'head office did not record the dispatch';
        return { result: body.error?.code === 'ewb_required' ? 'ewb_required' : 'refused', reason: reasonWords };
      } catch {
        return { result: 'lost_link' };
      }
    },
  };
}

/** Batch 2 — the authenticated POST that a disposed line has physically gone back to the supplier, under the reader's own
 *  session: exactly `{ reason }`; who recorded it is the caller, never a body field. A fresh key per attempt (the server is
 *  idempotent per line by state: the same line again is 200 "already returned"). */
export function openGrnLineReturnPort(): GrnLineReturnPort {
  return {
    post: async ({ grnId, lineId, reason }): Promise<LineReturnPostResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { result: 'lost_link' };
      const key = globalThis.crypto?.randomUUID?.() ?? `grn-line-return-${grnId}-${lineId}-${reason.length}`;
      try {
        const res = await fetchFn(`/v1/inventory/goods-receipt/${encodeURIComponent(grnId)}/lines/${encodeURIComponent(lineId)}/returned`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ reason }),
        });
        const body = (await res.json().catch(() => ({}))) as { alreadyReturned?: boolean; whatHappened?: string; error?: { whatHappened?: string } };
        if (res.status >= 200 && res.status < 300) return { result: body.alreadyReturned === true ? 'already_returned' : 'returned' };
        return { result: 'refused', reason: body.error?.whatHappened ?? body.whatHappened ?? 'head office did not record the return' };
      } catch {
        return { result: 'lost_link' };
      }
    },
  };
}

/** Build the goods-receipt review session, or `null` when the box carried no payload (shell shows the sample). */
export function bootGoodsReceipt(
  data: GoodsReceiptScreenData | undefined,
  snapshot?: GoodsReceiptData,
  returnPort?: GrnLineReturnPort,
  dispatchPort?: GrnLineDispatchPort,
  billMatchPort?: GrnBillMatchPort, // R9-A · OB-534
): GoodsReceiptSession | null {
  if (data === undefined) return null;
  return createGoodsReceiptSession(
    { userId: data.userId === undefined ? null : data.userId },
    goodsReceiptPortsFromData(data, snapshot, returnPort, dispatchPort, billMatchPort),
  );
}

const DISPATCH_STATES: readonly GrnReturnDispatchView['state'][] = ['not_required', 'no_ewb', 'ewb_waiting', 'ewb_not_usable', 'ewb_generated', 'dispatched', 'not_known'];

/** OB-204: head office's word on one return's dispatch (`returnDispatches` on the GRN), carried as-is; an unreadable entry is
 *  "not known", never a guess. Absent when head office sent none (no dispatch step applies). */
function dispatchOf(g: Record<string, unknown>, lineId: string): GrnReturnDispatchView | undefined {
  if (!Array.isArray(g['returnDispatches'])) return undefined;
  const d = (g['returnDispatches'] as Record<string, unknown>[]).find((x) => x['target'] === lineId);
  if (d === undefined) return undefined;
  const state = DISPATCH_STATES.find((s) => s === d['state']) ?? 'not_known';
  return {
    state, movementId: String(d['movementId'] ?? ''),
    ewbNo: typeof d['ewbNo'] === 'string' ? d['ewbNo'] : null,
    ewbState: typeof d['ewbState'] === 'string' ? d['ewbState'] : null,
    detail: String(d['detail'] ?? ''),
  };
}

/** Read the live GRN list — one GET, read-only — and fold it into the review snapshot. Returns null when nothing
 *  could be read, so the shell keeps whatever it was showing. Each delivery's checked outcome (its valued
 *  discrepancies and whether it needs a second person) is carried through as-is; nothing is recomputed here. */
/** Batch 2: the held lines a second person disposed of as a RETURN, and whether each has gone back — head office's record
 *  (`dispositions`, `lineReturns`, `governanceFlags`), never recomputed: a line is "waiting" until head office lists its return. */
function returnLinesOf(g: Record<string, unknown>, lines: readonly Record<string, unknown>[]): GrnReturnLineView[] {
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const dispositions = Array.isArray(g['dispositions']) ? g['dispositions'] as Record<string, unknown>[] : [];
  const returns = Array.isArray(g['lineReturns']) ? g['lineReturns'] as Record<string, unknown>[] : [];
  const flags = Array.isArray(g['governanceFlags']) ? (g['governanceFlags'] as unknown[]).filter((f): f is string => typeof f === 'string') : [];
  const needsCount = g['assembledFrom'] !== undefined && g['assembledFrom'] !== null && (flags.includes('cold_chain_held_but_on_hand') || flags.includes('scan_posting_disagrees'));
  const money = (v: unknown) => (typeof v === 'object' && v !== null ? v as { minor?: number; currency?: string } : {});
  return dispositions.filter((d) => d['disposition'] === 'return').flatMap((d): GrnReturnLineView[] => {
    const lineId = String(d['lineId'] ?? '');
    const line = lines.find((l) => l['lineId'] === lineId);
    if (line === undefined || num(line['quarantinedMinor']) <= 0) return [];
    const gone = returns.find((r) => r['lineId'] === lineId);
    return [{
      lineId, productId: String(d['productId'] ?? line['productId'] ?? ''), quantityMinor: num(line['quarantinedMinor']), uom: String(line['uom'] ?? 'ea'),
      valueMinor: num(gone?.['valueMinor'] ?? d['valueMinor']), currency: String(gone?.['currency'] ?? money(line['unitCost']).currency ?? 'INR'),
      decidedBy: String(d['decidedBy'] ?? ''), state: gone === undefined ? 'awaiting_return' : 'returned',
      returnedBy: gone === undefined ? null : String(gone['returnedBy'] ?? ''), needsCount: gone === undefined && needsCount,
      ...(typeof gone?.['documentNumber'] === 'string' ? { documentNumber: gone['documentNumber'] } : {}), // OB-850: RTS1/…
      ...(d['valueNotKnown'] === true || gone?.['valueNotKnown'] === true ? { valueNotKnown: true } : {}), // OB-509
      ...((): { dispatch?: GrnReturnDispatchView } => { const dispatch = dispatchOf(g, lineId); return dispatch === undefined ? {} : { dispatch }; })(),
    }];
  });
}

/** R10-A · OB-543: the goods-receipt screen's own narrow read — the accountant's word, which opens only the screen's list. */
export const GOODS_RECEIPT_SCREEN_READ_PERMISSION = 'inventory.goodsreceipt.read';

/**
 * R10-A · OB-543: which list the screen reads for this reader — the broad receipts list for a reader holding the stock read
 * (`inventory.availability.read`), else the screen's own narrow list (`inventory.goodsreceipt.read`, the accountant's). The
 * same body; head office checks the word on each.
 */
export function goodsReceiptListPathFor(permissions: readonly string[] | undefined): string {
  const held = new Set(permissions ?? []);
  return !held.has(INVENTORY_READ_PERMISSION) && held.has(GOODS_RECEIPT_SCREEN_READ_PERMISSION)
    ? '/v1/inventory/goods-receipt-review' : '/v1/inventory/goods-receipt';
}

/**
 * D-037: the items' names this store computer's own signed catalogue holds (`/directory/products`, served by the box — no
 * head-office call). Empty when the box has none or cannot be read: the page then names an item by its code, never a guess.
 */
export async function readBoxProductNames(): Promise<ReadonlyMap<string, string>> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return new Map();
  try {
    const res = await fetchFn('/directory/products?limit=5000', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (!res.ok) return new Map();
    const body = (await res.json()) as { known?: unknown; products?: unknown };
    if (body?.known !== true || !Array.isArray(body.products)) return new Map();
    const out = new Map<string, string>();
    for (const p of body.products as { id?: unknown; name?: unknown }[]) if (typeof p?.id === 'string' && typeof p.name === 'string' && p.name.trim() !== '') out.set(p.id, p.name);
    return out;
  } catch {
    return new Map();
  }
}

/** Batch 20a · R7 (M03-FR-02): the case sizes the store computer sent, read strictly; `{}` when it sent none. */
export function readCasePacks(raw: unknown): { casePacks?: Record<string, { level: string; units: number }[]> } {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, { level: string; units: number }[]> = {};
  for (const [productId, levels] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(levels)) continue;
    const kept = levels.flatMap((l): { level: string; units: number }[] => {
      const x = (l ?? {}) as Record<string, unknown>;
      return typeof x['level'] === 'string' && x['level'] !== '' && Number.isSafeInteger(x['units']) && (x['units'] as number) > 1 ? [{ level: x['level'], units: x['units'] as number }] : [];
    });
    if (kept.length > 0) out[productId] = kept;
  }
  return { casePacks: out };
}

/** Batch 20a · R5: a receipt's order facts as head office's list carries them (`order`), kept only when they read right. */
export function orderFactsOf(raw: unknown): { orderNumber?: string; supplierId?: string; supplierName?: string } {
  if (raw === null || typeof raw !== 'object') return {};
  const o = raw as Record<string, unknown>;
  const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v : undefined);
  const orderNumber = str(o['orderNumber']); const supplierId = str(o['supplierId']); const supplierName = str(o['supplierName']);
  return { ...(orderNumber === undefined ? {} : { orderNumber }), ...(supplierId === undefined ? {} : { supplierId }), ...(supplierName === undefined ? {} : { supplierName }) };
}

/** Batch 20e · R6: a receipt's photos and scans as head office's list counts them (`attachments`), kept only when they read right. */
export function attachmentCountsOf(raw: unknown): { attachments?: { kept: number; mistaken: number } } {
  if (raw === null || typeof raw !== 'object') return {};
  const o = raw as Record<string, unknown>;
  const n = (v: unknown): number | undefined => (Number.isSafeInteger(v) && (v as number) >= 0 ? v as number : undefined);
  const kept = n(o['kept']); const mistaken = n(o['mistaken']);
  return kept === undefined || mistaken === undefined ? {} : { attachments: { kept, mistaken } };
}

export async function fetchGoodsReceipt(path = '/v1/inventory/goods-receipt'): Promise<GoodsReceiptData | null> {
  const body = await getInventory(path);
  if (body === null || !Array.isArray(body['receipts'])) return null;
  const names = await readBoxProductNames(); // D-037: items by name where the store computer knows them

  type Money = { readonly minor: number; readonly currency: string };
  const money = (v: unknown): Money => (typeof v === 'object' && v !== null ? v as Money : { minor: 0, currency: 'INR' });
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

  const receipts: GrnRecordView[] = (body['receipts'] as Record<string, unknown>[]).map((g) => {
    const captured = (g['captured'] ?? {}) as Record<string, unknown>;
    const lines = Array.isArray(captured['lines']) ? captured['lines'] as Record<string, unknown>[] : [];
    const dv = money(captured['discrepancyValue']);
    // OB-508: head office's named owner of each difference (matched by line and kind), carried as-is — never filled in here.
    const owners = Array.isArray(g['discrepancyOwners']) ? g['discrepancyOwners'] as Record<string, unknown>[] : [];
    const ownerOf = (lineId: string, kind: string): GrnDiscrepancyOwnerView | undefined => {
      const o = owners.find((x) => x['lineId'] === lineId && x['kind'] === kind);
      if (o === undefined) return undefined;
      const missing = ['no_purchase_order', 'order_not_held', 'no_store_manager_named', 'owner_not_decided'].find((m) => m === o['missing']) as GrnDiscrepancyOwnerView['missing'];
      return {
        role: o['role'] === 'buyer' || o['role'] === 'store_manager' ? o['role'] : null,
        owners: Array.isArray(o['owners']) ? (o['owners'] as unknown[]).filter((x): x is string => typeof x === 'string') : [],
        ...(missing === undefined ? {} : { missing }),
      };
    };
    const withOwner = (lineId: string, kind: string): { owner?: GrnDiscrepancyOwnerView } => { const owner = ownerOf(lineId, kind); return owner === undefined ? {} : { owner }; };
    const discrepancies: GrnDiscrepancyView[] = [
      ...(Array.isArray(captured['discrepancies']) ? captured['discrepancies'] as Record<string, unknown>[] : []).map((d) => {
        const val = money(d['value']);
        const lineId = String(d['lineId'] ?? '');
        // D-037: the unit of the line it is on, and the item's name, so the screen says "Biscuits: 4 pieces short".
        const line = lines.find((l) => l['lineId'] === lineId);
        const uom = typeof line?.['uom'] === 'string' ? line['uom'] : undefined;
        const productName = names.get(String(d['productId'] ?? ''));
        return {
          ...(uom === undefined ? {} : { uom }), ...(productName === undefined ? {} : { productName }),
          kind: String(d['kind']) as GrnDiscrepancyView['kind'], lineId,
          productId: String(d['productId'] ?? ''), quantityMinor: num(d['quantityMinor']),
          valueMinor: val.minor, currency: val.currency,
          requiresApproval: d['requiresApproval'] === true, detail: String(d['detail'] ?? ''),
          ...(d['valueNotKnown'] === true ? { valueNotKnown: true } : {}), // OB-509
          ...withOwner(lineId, String(d['kind'])),
        };
      }),
      // Round 6 · OB-508: a cost typed at the door that differed from the order's — valued, owned by the buyer.
      ...(Array.isArray(g['costDiscrepancies']) ? g['costDiscrepancies'] as Record<string, unknown>[] : []).map((d): GrnDiscrepancyView => {
        const lineId = String(d['lineId'] ?? '');
        return {
          kind: 'cost_difference', lineId, productId: String(d['productId'] ?? ''), quantityMinor: num(d['quantityMinor']),
          valueMinor: num(d['valueMinor']), currency: String(d['currency'] ?? 'INR'), requiresApproval: false, detail: String(d['detail'] ?? ''),
          ...withOwner(lineId, 'cost_difference'),
        };
      }),
      // OB-528: each product that differs from the supplier's advance ship notice — valued, owned by the buyer (line `asn:<id>`).
      ...(Array.isArray((g['asnCheck'] as Record<string, unknown> | undefined)?.['differences']) ? (g['asnCheck'] as { differences: Record<string, unknown>[] }).differences : []).map((d): GrnDiscrepancyView => {
        const productId = String(d['productId'] ?? '');
        const lineId = `asn:${productId}`;
        return {
          kind: 'asn_difference', lineId, productId, quantityMinor: Math.abs(num(d['differenceMinor'])),
          valueMinor: num(d['valueMinor']), currency: dv.currency, requiresApproval: false, detail: String(d['detail'] ?? ''),
          ...withOwner(lineId, 'asn_difference'),
        };
      }),
    ];
    // OB-509: the lines booked with their cost NOT KNOWN that no matched bill has costed yet.
    const billed = new Set((Array.isArray(g['billCosts']) ? g['billCosts'] as Record<string, unknown>[] : []).map((b) => String(b['lineId'] ?? '')));
    const costNotKnown = (Array.isArray(g['costNotKnown']) ? g['costNotKnown'] as Record<string, unknown>[] : [])
      .filter((c) => !billed.has(String(c['lineId'] ?? '')))
      .map((c) => ({ lineId: String(c['lineId'] ?? ''), productId: String(c['productId'] ?? ''), because: c['because'] === 'not_on_order' ? 'not_on_order' as const : c['because'] === 'no_cost_in_old_system' ? 'no_cost_in_old_system' as const : 'no_issued_order' as const }));
    return {
      grnId: String(g['grnId'] ?? ''), number: String(g['documentNumber'] ?? g['number'] ?? '') /* OB-847: its format-A number when it has one */,
      ...(typeof g['documentNumber'] === 'string' ? { reference: String(g['number'] ?? g['grnId'] ?? '') } : {}),
      poId: typeof g['poId'] === 'string' ? g['poId'] : null,
      // Batch 20a · R5: the order's number and its supplier, for looking a delivery up.
      ...orderFactsOf(g['order']),
      ...attachmentCountsOf(g['attachments']), // batch 20e · R6
      warehouseId: String(g['warehouseId'] ?? ''), receivedBy: String(g['receivedBy'] ?? ''),
      receivedAt: String(g['receivedAt'] ?? ''),
      requiresApproval: captured['requiresApproval'] === true,
      discrepancyValueMinor: dv.minor, currency: dv.currency,
      sellableMinor: num(g['availableMinor']),
      quarantinedMinor: lines.reduce((s, l) => s + num(l['quarantinedMinor']), 0),
      rejectedMinor: lines.reduce((s, l) => s + num(l['rejectedMinor']), 0),
      quantitiesByUom: receiptQuantitiesByUom(g), // OB-773 (B-2): pieces stay pieces, kilos stay kilos — never added together
      items: receiptItemLines(g, names), // D-037: what became sellable, item by item
      discrepancies,
      returnLines: returnLinesOf(g, lines),
      ...(costNotKnown.length === 0 ? {} : { costNotKnown }),
      ...(captured['discrepancyValueIncomplete'] === true ? { discrepancyValueIncomplete: true } : {}),
      ...billCostsOfReceipt(g), // R9-A · OB-534: the bills matched to this receipt, and its lines still waiting for one
    };
  });

  // The "as of" is the moment the list was read — an honest freshness stamp for a live pull.
  return { receipts, asAt: new Date().toISOString() };
}

// ── Risk-acceptance / compliance-gates (M34-FR-04) ────────────────────────────────────────────────────────────

/** What the box tells the risk-acceptance screen: who is looking, what they may do, and (optionally) the
 *  worklist it last carried. The blocked gates are a LIVE cloud read (`GET /v1/compliance/gates/blocked`)
 *  refreshed by the shell when online; offline the screen shows its clearly-marked sample stand-in. */
export interface RiskAcceptanceData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly worklist?: BlockedGatesData;
}

const RISK_READ_PERMISSION = 'compliance.risk.read';
const RISK_MANAGE_PERMISSION = 'compliance.risk.manage';
const REVIEWER_NAME_PERMISSION = 'compliance.reviewer.name';
const EMPTY_BLOCKED_GATES: BlockedGatesData = Object.freeze({ count: 0, blocked: [] });
const NOOP_ACCEPT_PORT: RiskAcceptPort = { post: async () => 'lost_link' };

export function riskAcceptancePortsFromData(
  data: RiskAcceptanceData | undefined,
  worklist?: BlockedGatesData,
  acceptPort: RiskAcceptPort = NOOP_ACCEPT_PORT,
  /** OB-330: where acceptance stands, as last read live (undefined: not known); and the reviewer's / naming ports. */
  acceptances?: AcceptanceState,
  reviewPort: RiskAcceptPort = NOOP_ACCEPT_PORT,
  namePort: ReviewerNamePort = { put: async () => 'lost_link' },
): RiskAcceptancePorts {
  const held = new Set(data?.permissions ?? []);
  return {
    worklist: () => worklist ?? data?.worklist ?? EMPTY_BLOCKED_GATES,
    // Default-deny: an absent permission list can read/accept nothing (the server would refuse it anyway).
    mayRead: () => held.has(RISK_READ_PERMISSION),
    mayManage: () => held.has(RISK_MANAGE_PERMISSION),
    acceptPort: () => acceptPort,
    acceptances: () => acceptances,
    mayNameReviewer: () => held.has(REVIEWER_NAME_PERMISSION),
    reviewPort: () => reviewPort,
    namePort: () => namePort,
  };
}

/** Build the risk-acceptance session, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootRiskAcceptance(
  data: RiskAcceptanceData | undefined,
  worklist?: BlockedGatesData,
  acceptPort?: RiskAcceptPort,
): RiskAcceptanceSession | null {
  if (data === undefined) return null;
  return createRiskAcceptanceSession(
    { userId: data.userId === undefined ? null : data.userId },
    riskAcceptancePortsFromData(data, worklist, acceptPort),
  );
}

/** The authenticated POST of an acceptance decision — the accepter's OWN session cookie
 *  (`credentials: 'same-origin'`), never a service token. A network/timeout is a retryable lost link, not a
 *  refusal. The riskId rides in the URL; the server records the acceptance in the caller's own name and enforces
 *  the name+rationale rule (§28). */
function openRiskAcceptPort(as: 'owner' | 'security_reviewer' = 'owner'): RiskAcceptPort {
  return {
    post: async ({ riskId, rationale }): Promise<AcceptResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      const key = globalThis.crypto?.randomUUID?.() ?? `risk-accept-${riskId}`;
      try {
        const res = await fetchFn(`/v1/compliance/risks/${encodeURIComponent(riskId)}/acceptance${as === 'security_reviewer' ? '/review' : ''}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ rationale }),
        });
        // OB-330: 202 is a first signature waiting for the second; a refusal naming "must be fixed" is said as such.
        if (res.status === 202) return 'awaiting_second_signature';
        if (res.status >= 200 && res.status < 300) return 'accepted';
        const body = await res.json().catch(() => null) as { error?: { code?: string } } | null;
        return body?.error?.code === 'must_be_fixed_no_security_reviewer' ? 'must_be_fixed' : 'refused';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** OB-330: the owner names the security reviewer — under his own session cookie; head office checks who may be named. */
function openReviewerNamePort(): ReviewerNamePort {
  return {
    put: async (input): Promise<NameResult> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      try {
        const res = await fetchFn('/v1/compliance/security-reviewer', {
          method: 'PUT',
          headers: { 'content-type': 'application/json', 'idempotency-key': globalThis.crypto?.randomUUID?.() ?? `name-${input.userId}`, accept: 'application/json' },
          credentials: 'same-origin', body: JSON.stringify(input),
        });
        return res.status >= 200 && res.status < 300 ? 'named' : 'refused';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** OB-330: where acceptance stands (a GET — read-only). Undefined offline/refused: the screen says it is not known. */
export async function fetchRiskAcceptances(): Promise<AcceptanceState | undefined> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return undefined;
  try {
    const res = await fetchFn('/v1/compliance/risk-acceptances', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status >= 400) return undefined;
    const body = (await res.json()) as { reviewer?: { userId: string; displayName: string } | null; risks?: readonly { riskId: string; owner: { signedBy: string } | null; securityReviewer: { signedBy: string } | null }[] };
    return {
      reviewer: body.reviewer == null ? null : { userId: body.reviewer.userId, displayName: body.reviewer.displayName },
      risks: (body.risks ?? []).map((r) => ({ riskId: r.riskId, owner: r.owner?.signedBy ?? null, securityReviewer: r.securityReviewer?.signedBy ?? null })),
    };
  } catch {
    return undefined;
  }
}

/** Read the live blocked-gates worklist (a GET — read-only). Returns null offline/refused so the shell keeps
 *  whatever it was showing and its stale strip says the page is what the box last told it. */
export async function fetchBlockedGates(): Promise<BlockedGatesData | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const res = await fetchFn('/v1/compliance/gates/blocked', {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (res.status >= 400) return null;
    const body = (await res.json()) as { blocked?: readonly GateBlockView[] };
    const blocked = body.blocked ?? [];
    return { count: blocked.length, blocked };
  } catch {
    return null;
  }
}

// ── Data import/export console (M30) ────────────────────────────────────────────────────────────────────────

/** One import template the box ships — the full spec the validate/commit routes need in their body. */
export interface FullImportTemplate {
  readonly id: string; readonly domain: string; readonly label: string; readonly financial: boolean;
  readonly columns: readonly { readonly name: string; readonly type: string }[];
  readonly keyColumns: readonly string[];
}

/** What the box tells the data import/export console: who is looking, what they hold, and the store's import
 *  templates. The exportable domains and export log come LIVE (GET /v1/export, GET /v1/exports); offline the
 *  screen shows its sample stand-in. */
export interface DataIoData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly importTemplates?: readonly FullImportTemplate[];
  readonly exportDomains?: readonly ExportDomainView[];
  readonly recentExports?: readonly ExportAuditView[];
}

/** The live catalogue + log the shell last read. */
export interface DataIoLive { readonly domains: readonly ExportDomainView[]; readonly exports: readonly ExportAuditView[]; }

const EXPORT_PERMISSION = 'export.read';
const IMPORT_READ_PERMISSION = 'purchase.import.read';
const IMPORT_COMMIT_PERMISSION = 'purchase.import.record';

/** POST an export (POST /v1/export/:domain) under the caller's own session — an audited artifact. */
async function postExport(domain: string): Promise<ExportResult> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { kind: 'lost_link' };
  const key = globalThis.crypto?.randomUUID?.() ?? `export-${domain}`;
  try {
    const res = await fetchFn(`/v1/export/${encodeURIComponent(domain)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
      credentials: 'same-origin', body: '{}',
    });
    // Head office's own CSV becomes the file the page saves; an answer with no file is said as such, never "Exported".
    if (res.status >= 200 && res.status < 300) return exportReplyOf(domain, await res.json().catch(() => null));
    const why = await refusalOf(res);
    return { kind: 'refused', code: why.code, whatHappened: why.whatHappened };
  } catch { return { kind: 'lost_link' }; }
}

/** SF-10: POST an export of a dated domain for a period ({ from, to }) — the rows taken and the columns hidden for this
 *  person, or head office's refusal in its own words. Under the caller's own session; an audited artifact. */
async function postPeriodExport(domain: string, period: ExportPeriodInput): Promise<ExportReply> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { kind: 'lost_link' };
  const key = globalThis.crypto?.randomUUID?.() ?? `export-${domain}-${period.from}-${period.to}`;
  try {
    const res = await fetchFn(`/v1/export/${encodeURIComponent(domain)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
      credentials: 'same-origin', body: JSON.stringify({ from: period.from, to: period.to }),
    });
    if (res.status >= 200 && res.status < 300) return exportReplyOf(domain, await res.json().catch(() => null), period);
    const why = await refusalOf(res);
    return { kind: 'refused', code: why.code, whatHappened: why.whatHappened };
  } catch { return { kind: 'lost_link' }; }
}

/** POST a validate (POST /v1/import/validate) — a preview, writes nothing. Resolves the full template body. The
 *  route also returns the file's check code (`contentFingerprint`) — what an import's approval is for (ADR-0024). */
async function postValidate(template: FullImportTemplate | undefined, req: { text: string; declaredTotalMinor?: number }): Promise<ValidateResult> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined || template === undefined) return 'refused';
  try {
    // Round 8: the route declares idempotency, so head office refuses a check without a key (found on the production API —
    // the stub cloud never asked for one). A check writes nothing; each press is its own key.
    const key = globalThis.crypto?.randomUUID?.() ?? `validate-${Date.now()}`;
    const res = await fetchFn('/v1/import/validate', {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({
        template: { id: template.id, domain: template.domain, columns: template.columns, keyColumns: template.keyColumns },
        text: req.text,
        ...(req.declaredTotalMinor !== undefined ? { declaredTotalMinor: req.declaredTotalMinor } : {}),
      }),
    });
    if (res.status >= 400) return 'refused';
    const body = (await res.json()) as { contentFingerprint?: unknown; preview?: {
      totalRows: number; validCount: number; errorRowCount: number;
      errors: readonly { line: number; column: string; message: string }[];
      duplicatesForReview: readonly unknown[]; sumMinor?: number; reconciles?: boolean; commitReady: boolean;
    } };
    const p = body.preview;
    if (p === undefined) return 'refused';
    const preview: ImportPreviewView = {
      totalRows: p.totalRows, validCount: p.validCount, errorRowCount: p.errorRowCount,
      errors: p.errors.map((e) => ({ line: e.line, column: e.column, message: e.message })),
      duplicateCount: p.duplicatesForReview.length,
      ...(p.sumMinor !== undefined ? { sumMinor: p.sumMinor } : {}),
      ...(p.reconciles !== undefined ? { reconciles: p.reconciles } : {}),
      commitReady: p.commitReady,
    };
    const fp = body.contentFingerprint;
    // M30 round 8: an update file says what each row would change (from → to) — shown to the person before they ask.
    const changes = (body as { changes?: unknown }).changes;
    return {
      preview, contentFingerprint: typeof fp === 'string' && fp.trim() !== '' ? fp : null,
      ...(Array.isArray(changes) ? { changes: changes as readonly RowChangeView[] } : {}),
    };
  } catch { return 'lost_link'; }
}

/** Read the server's refusal words off a 4xx/5xx (`{ error: { code, whatHappened } }`); an unreadable body is still a
 *  refusal, with no words of its own. */
async function refusalOf(res: Response): Promise<{ code: string; whatHappened: string }> {
  try {
    const body = (await res.json()) as { error?: { code?: unknown; whatHappened?: unknown } };
    const code = typeof body.error?.code === 'string' ? body.error.code : `http_${res.status}`;
    const whatHappened = typeof body.error?.whatHappened === 'string' ? body.error.whatHappened : '';
    return { code, whatHappened };
  } catch {
    return { code: `http_${res.status}`, whatHappened: '' };
  }
}

/** POST a commit (POST /v1/import/commit) naming the uploader's own APPROVED request (ADR-0024). The uploader is the
 *  caller's own session — no name is sent for anyone; the server recomputes the file's check code, checks the approval
 *  is for exactly this, and spends it once. */
async function postCommit(
  template: FullImportTemplate | undefined,
  req: { text: string; jobId: string; approvalId: string; declaredTotalMinor?: number },
): Promise<CommitResult> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return 'lost_link';
  if (template === undefined) return { code: 'unknown_template', whatHappened: '' };
  const key = globalThis.crypto?.randomUUID?.() ?? `import-${req.jobId}`;
  try {
    const res = await fetchFn('/v1/import/commit', {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({
        jobId: req.jobId,
        template: { id: template.id, domain: template.domain, columns: template.columns, keyColumns: template.keyColumns },
        text: req.text,
        approvalId: req.approvalId,
        ...(req.declaredTotalMinor !== undefined ? { declaredTotalMinor: req.declaredTotalMinor } : {}),
      }),
    });
    if (res.status >= 200 && res.status < 300) return 'committed';
    return await refusalOf(res);
  } catch { return 'lost_link'; }
}

export function dataIoPortsFromData(data: DataIoData | undefined, live?: DataIoLive): DataIoPorts {
  const held = new Set(data?.permissions ?? []);
  const templates = data?.importTemplates ?? [];
  const findTemplate = (id: string): FullImportTemplate | undefined => templates.find((t) => t.id === id);
  return {
    exportDomains: () => live?.domains ?? data?.exportDomains ?? [],
    recentExports: () => live?.exports ?? data?.recentExports ?? [],
    importTemplates: () => templates.map((t) => ({ id: t.id, domain: t.domain, label: t.label, financial: t.financial })),
    mayExport: () => held.has(EXPORT_PERMISSION),
    mayImport: () => held.has(IMPORT_READ_PERMISSION),
    mayCommitImport: () => held.has(IMPORT_COMMIT_PERMISSION),
    runExport: (domain) => postExport(domain),
    runPeriodExport: (domain, period) => postPeriodExport(domain, period),
    validate: (req) => postValidate(findTemplate(req.templateId), req),
    commit: (req) => postCommit(findTemplate(req.templateId), req),
    askApproval: (ask) => postApprovalRequest(ask),
    approvalInbox: () => fetchApprovalInbox(),
    loadedJobs: () => fetchLoadedJobs(),
    loadedJobsPage: (query) => fetchLoadedJobsPage(query),
    undo: (req) => postUndo(req),
  };
}

/** M30 round 8: the loads already applied (GET /v1/import/commits) — read only, under the caller's own session. */
async function fetchLoadedJobs(): Promise<LoadedJobsRead> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { result: 'lost_link' };
  try {
    const res = await fetchFn('/v1/import/commits', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status >= 400) return { result: 'refused' };
    const body = (await res.json()) as { jobs?: readonly LoadedJobView[] };
    return { result: 'read', jobs: body.jobs ?? [] };
  } catch { return { result: 'lost_link' }; }
}

/** U7 (OB-726): ONE page of the loads applied (GET /v1/import/commits?page=…) — read only, the total head office counted. */
async function fetchLoadedJobsPage(query: string): Promise<LoadedJobsPageRead> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { result: 'lost_link' };
  try {
    const res = await fetchFn(`/v1/import/commits?${query}`, { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status >= 400) return { result: 'refused' };
    const body = (await res.json()) as { jobs?: readonly LoadedJobView[]; paging?: { total?: unknown } };
    const total = body.paging?.total;
    return typeof total === 'number' ? { result: 'read', jobs: body.jobs ?? [], total } : { result: 'lost_link' };
  } catch { return { result: 'lost_link' }; }
}

/** M30 round 8: POST an undo (POST /v1/import/commits/:jobId/rollback) naming the caller's own APPROVED undo request. */
async function postUndo(req: UndoRequest): Promise<CommitResult> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return 'lost_link';
  const key = globalThis.crypto?.randomUUID?.() ?? `undo-${req.jobId}`;
  try {
    const res = await fetchFn(`/v1/import/commits/${encodeURIComponent(req.jobId)}/rollback`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ reason: req.reason, approvalId: req.approvalId }),
    });
    if (res.status >= 200 && res.status < 300) return 'committed';
    return await refusalOf(res);
  } catch { return 'lost_link'; }
}

/** Build the data import/export session, or `null` when the box carried no payload (shell shows the sample). */
export function bootDataIo(data: DataIoData | undefined, live?: DataIoLive): DataIoSession | null {
  if (data === undefined) return null;
  return createDataIoSession({ userId: data.userId === undefined ? null : data.userId }, dataIoPortsFromData(data, live));
}

/** Read the export catalogue + log live (GETs — read-only). Returns null offline so the screen keeps its view. */
export async function fetchDataIoLive(): Promise<DataIoLive | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null;
  try {
    const [dRes, eRes] = await Promise.all([
      fetchFn('/v1/export', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' }),
      fetchFn('/v1/exports', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' }),
    ]);
    if (dRes.status >= 400 || eRes.status >= 400) return null;
    const dBody = (await dRes.json()) as { domains?: readonly ExportDomainView[] };
    const eBody = (await eRes.json()) as { exports?: readonly ExportAuditView[] };
    return { domains: dBody.domains ?? [], exports: eBody.exports ?? [] };
  } catch { return null; }
}

// ── Approvals — head office's maker-checker engine (ADR-0024 · M02-FR-03 · §28) ───────────────────────────────────

/** What the box tells the Approvals page: who is looking and what they hold. The inbox itself is a LIVE head-office
 *  read (`GET /v1/approvals/requests`) refreshed by the shell when online; offline the page shows its clearly-marked
 *  sample stand-in. Every signed-in member of the shop may open it — head office decides what waits for whom. */
export interface ApprovalsData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly inbox?: ApprovalInboxView;
}

/** The word the approvals routes check — every signed-in person holds it; the routes then check each kind's own. */
const APPROVALS_PERMISSION = 'identity.self.read';
const APPROVAL_STATUSES: readonly ApprovalStatus[] = ['waiting', 'approved', 'rejected', 'expired', 'used'];
const EMPTY_APPROVAL_INBOX: ApprovalInboxView = Object.freeze({ waitingForMe: [], mine: [], asAt: null });

const nonBlank = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** One request row, read defensively: a row missing its id, kind, maker or status is dropped, never half-shown. */
function approvalRowOf(raw: unknown): ApprovalRequestView | null {
  if (raw === null || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const status = r['status'];
  if (!nonBlank(r['requestId']) || !nonBlank(r['kind']) || !nonBlank(r['requestedBy']) || typeof status !== 'string'
    || !(APPROVAL_STATUSES as readonly string[]).includes(status)) return null;
  const details = r['details'] !== null && typeof r['details'] === 'object' && !Array.isArray(r['details']) ? r['details'] as Record<string, unknown> : {};
  const valueMinor = typeof r['valueMinor'] === 'number' && Number.isSafeInteger(r['valueMinor']) ? r['valueMinor'] : null;
  const text = (k: string): string => (typeof r[k] === 'string' ? r[k] as string : '');
  return {
    requestId: r['requestId'], kind: r['kind'], label: text('label'), subjectRef: text('subjectRef'), valueMinor, details,
    summary: text('summary'), reason: text('reason'), requestedBy: r['requestedBy'], requestedAt: text('requestedAt'),
    status: status as ApprovalStatus,
    ...(nonBlank(r['decidedBy']) ? { decidedBy: r['decidedBy'] } : {}),
    ...(typeof r['decisionReason'] === 'string' ? { decisionReason: r['decisionReason'] } : {}),
    ...(nonBlank(r['decidedAt']) ? { decidedAt: r['decidedAt'] } : {}),
    ...(nonBlank(r['expiresAt']) || r['expiresAt'] === null ? { expiresAt: r['expiresAt'] as string | null } : {}),
    ...(nonBlank(r['usedBy']) ? { usedBy: r['usedBy'] } : {}),
    ...catalogueChangeOf(r['catalogueChange']),
    ...stockChangeOf(r['stockChange']),
  };
}

/** OB-808 A: whether head office wrote off an approved loss at once (and its words when it could not) — read defensively. */
function stockChangeOf(raw: unknown): { stockChange?: StockChangeMade } {
  if (raw === null || typeof raw !== 'object') return {};
  const c = raw as Record<string, unknown>;
  if (typeof c['applied'] !== 'boolean' || (c['kind'] !== 'stock_write_off' && c['kind'] !== 'stock_adjustment_up')
    || !nonBlank(c['productId']) || !nonBlank(c['locationId']) || typeof c['qty'] !== 'number' || !Number.isSafeInteger(c['qty']) || typeof c['uom'] !== 'string') return {};
  return { stockChange: { applied: c['applied'], kind: c['kind'], productId: c['productId'], locationId: c['locationId'], qty: c['qty'], uom: c['uom'], ...(nonBlank(c['reason']) ? { reason: c['reason'] } : {}) } };
}

/** OB-773: whether head office made an approved catalogue change (and its words when it did not) — read defensively. */
function catalogueChangeOf(raw: unknown): { catalogueChange?: { applied: boolean; reason?: string } } {
  if (raw === null || typeof raw !== 'object') return {};
  const c = raw as Record<string, unknown>;
  if (typeof c['applied'] !== 'boolean') return {};
  return { catalogueChange: { applied: c['applied'], ...(nonBlank(c['reason']) ? { reason: c['reason'] } : {}) } };
}

const approvalRowsOf = (raw: unknown): ApprovalRequestView[] =>
  (Array.isArray(raw) ? raw : []).map(approvalRowOf).filter((r): r is ApprovalRequestView => r !== null);

/** Read the caller's approvals inbox (a GET — read only): what waits for them, and what they asked for. */
export async function fetchApprovalInbox(): Promise<InboxRead> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { result: 'lost_link' };
  try {
    const res = await fetchFn('/v1/approvals/requests', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status >= 400) {
      const refused: Refused = { result: 'refused', ...(await refusalOf(res)) };
      return refused;
    }
    const body = (await res.json()) as { waitingForMe?: unknown; mine?: unknown; asAt?: unknown };
    return {
      result: 'read',
      inbox: { waitingForMe: approvalRowsOf(body.waitingForMe), mine: approvalRowsOf(body.mine), asAt: nonBlank(body.asAt) ? body.asAt : null },
    };
  } catch {
    return { result: 'lost_link' };
  }
}

/** Ask for approval (POST /v1/approvals/requests) in the caller's own session — the caller IS the maker; no other
 *  person is named anywhere in the body. */
async function postApprovalRequest(ask: ApprovalAsk): Promise<AskResult> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { result: 'lost_link' };
  const key = globalThis.crypto?.randomUUID?.() ?? `approval-ask-${ask.kind}-${ask.subjectRef}-${Date.now()}`;
  try {
    const res = await fetchFn('/v1/approvals/requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        kind: ask.kind, subjectRef: ask.subjectRef, details: ask.details, valueMinor: ask.valueMinor,
        summary: ask.summary, reason: ask.reason,
      }),
    });
    if (res.status >= 200 && res.status < 300) {
      const request = approvalRowOf(await res.json().catch(() => null));
      if (request !== null) return { result: 'asked', request };
      return { result: 'refused', code: 'unreadable_answer', whatHappened: '' };
    }
    return { result: 'refused', ...(await refusalOf(res)) };
  } catch {
    return { result: 'lost_link' };
  }
}

/** Head office's approval engine as every screen that asks for an approval uses it: ask (the caller is the maker) and
 *  read the inbox. Shared by the Products & prices screen and the Finance screen's month close and reopen. */
export interface HeadOfficeApprovalPorts {
  readonly askApproval: (ask: ApprovalAsk) => Promise<AskResult>;
  readonly approvalInbox: () => Promise<InboxRead>;
}

/** The live engine: the same POST and GET the import screen and the Approvals page use. */
export const HEAD_OFFICE_APPROVALS: HeadOfficeApprovalPorts = Object.freeze({
  askApproval: (ask: ApprovalAsk) => postApprovalRequest(ask),
  approvalInbox: () => fetchApprovalInbox(),
});

/** POST a month's close or reopen at head office (API-09) in the caller's OWN session, naming their approved request.
 *  The body is built by the same function the approval's details come from, so what was approved is what is sent. */
async function postMonthAction(path: string, body: Record<string, unknown>, key: string): Promise<MonthActionResult> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { result: 'lost_link' };
  try {
    const res = await fetchFn(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    });
    if (res.status >= 200 && res.status < 300) {
      const answer = (await res.json().catch(() => ({}))) as { closed?: unknown; detail?: unknown };
      const detail = typeof answer.closed === 'string' ? answer.closed : typeof answer.detail === 'string' ? answer.detail : '';
      return { result: 'done', detail };
    }
    return { result: 'refused', ...(await refusalOf(res)) };
  } catch {
    return { result: 'lost_link' };
  }
}

/** OB-567: the live head office for the Month-end page's close and reopen — the shared approval engine, the month's two
 *  routes, and head office's own word on whether a month is closed (`GET /v1/finance/periods`). */
export const MONTH_CLOSE_HEAD_OFFICE: MonthClosePorts = Object.freeze({
  ...HEAD_OFFICE_APPROVALS,
  closeAtHeadOffice: ({ period, approvalId }: { readonly period: string; readonly approvalId: string }) => postMonthAction(
    `/v1/finance/periods/${encodeURIComponent(period)}/close`, periodCloseRequestBody(approvalId),
    globalThis.crypto?.randomUUID?.() ?? `period-close-${period}-${approvalId}`,
  ),
  reopenAtHeadOffice: ({ period, reason, approvalId }: { readonly period: string; readonly reason: string; readonly approvalId: string }) => postMonthAction(
    `/v1/finance/periods/${encodeURIComponent(period)}/reopen`, periodReopenRequestBody(reason, approvalId),
    globalThis.crypto?.randomUUID?.() ?? `period-reopen-${period}-${approvalId}`,
  ),
  // Anything but a 2xx with a list is "not known" — never "open" on a guess (P-08).
  monthState: async (period: string): Promise<{ readonly closed: boolean } | undefined> => {
    const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
    if (fetchFn === undefined) return undefined;
    try {
      const res = await fetchFn('/v1/finance/periods', { headers: { accept: 'application/json' }, credentials: 'same-origin' });
      if (res.status < 200 || res.status >= 300) return undefined;
      const body = (await res.json().catch(() => null)) as { periods?: unknown } | null;
      if (body === null || !Array.isArray(body.periods)) return undefined;
      const row = (body.periods as { period?: unknown; state?: unknown }[]).find((p) => p.period === period);
      return { closed: row?.state === 'closed' };
    } catch {
      return undefined;
    }
  },
});

/** The live head office for the finance screen: the month's budget and the fixed-asset register (OB-57). */
export const FINANCE_HEAD_OFFICE: FinanceHeadOfficePorts = Object.freeze({
  // OB-57: two reads in the person's own session; anything but a 2xx is "not known", never an empty budget.
  readPlan: async (period: string): Promise<FinancePlan | undefined> => {
    const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
    if (fetchFn === undefined) return undefined;
    const read = async (path: string): Promise<unknown> => {
      const res = await fetchFn(path, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
      return res.status >= 200 && res.status < 300 ? res.json() : undefined;
    };
    try {
      const [budget, register] = await Promise.all([read(`/v1/finance/budgets/${encodeURIComponent(period)}`), read('/v1/finance/fixed-assets')]);
      return budget === undefined || register === undefined ? undefined : { budget, register } as FinancePlan;
    } catch {
      return undefined;
    }
  },
});

/** Record a checker's decision (POST /v1/approvals/requests/:requestId/decide) in the caller's own session. */
async function postApprovalDecision(input: { readonly requestId: string; readonly decision: DecisionWord; readonly reason: string }): Promise<DecideResult> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { result: 'lost_link' };
  const key = globalThis.crypto?.randomUUID?.() ?? `approval-decide-${input.requestId}-${input.decision}`;
  try {
    const res = await fetchFn(`/v1/approvals/requests/${encodeURIComponent(input.requestId)}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ decision: input.decision, reason: input.reason }),
    });
    if (res.status >= 200 && res.status < 300) {
      const body = (await res.json().catch(() => ({}))) as { decision?: unknown; decidedBy?: unknown; catalogueChange?: { applied?: unknown; reason?: unknown } };
      const decision: DecisionWord = body.decision === 'rejected' ? 'rejected' : body.decision === 'approved' ? 'approved' : input.decision;
      // OB-773: an approved catalogue change is made at once — whether it was, and head office's words when it was not.
      const cc = body.catalogueChange;
      const made = cc !== undefined && typeof cc.applied === 'boolean'
        ? { catalogueChange: { applied: cc.applied, ...(nonBlank(cc.reason) ? { reason: cc.reason } : {}) } } : {};
      // OB-808 A: an approved write-off is written off at once — what head office did, or why it could not.
      return { result: 'decided', decision, decidedBy: nonBlank(body.decidedBy) ? body.decidedBy : '', ...made, ...stockChangeOf((body as Record<string, unknown>)['stockChange']) };
    }
    return { result: 'refused', ...(await refusalOf(res)) };
  } catch {
    return { result: 'lost_link' };
  }
}

export function approvalsPortsFromData(
  data: ApprovalsData | undefined,
  inbox?: ApprovalInboxView,
  decide: ApprovalsPorts['decide'] = postApprovalDecision,
  names?: () => ApprovalNames,
): ApprovalsPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    inbox: () => inbox ?? data?.inbox ?? EMPTY_APPROVAL_INBOX,
    // Default-deny: an absent permission list may do nothing here (the routes would refuse it anyway).
    mayUse: () => held.has(APPROVALS_PERMISSION),
    decide,
    ...(names === undefined ? {} : { names }),
  };
}

/**
 * D-014 (fix batch 6): the names Approvals reads its codes by — items from the store computer's own signed catalogue (then
 * head office's, for any it does not hold), places and the store from the store's signed directory (`window.sreDirectory`).
 * A code neither names is shown as it is, never a guess.
 */
export function approvalNamesOf(products: ReadonlyMap<string, string>, directory: unknown): ApprovalNames {
  const places = new Map<string, string>();
  const d = directory !== null && typeof directory === 'object' ? directory as { places?: unknown; store?: unknown } : {};
  if (Array.isArray(d.places)) {
    for (const p of d.places as { id?: unknown; name?: unknown }[]) if (typeof p?.id === 'string' && typeof p.name === 'string' && p.name.trim() !== '') places.set(p.id, p.name);
  }
  const store = d.store as { id?: unknown; name?: unknown } | undefined;
  if (store && typeof store.id === 'string' && typeof store.name === 'string' && store.name.trim() !== '' && !places.has(store.id)) places.set(store.id, store.name);
  return { product: (id) => products.get(id), place: (id) => places.get(id) };
}

/** D-014: the items' names for Approvals — the box's catalogue, then head office's (`GET /v1/catalogue/products`, read only). */
export async function readApprovalProductNames(fetchFn: typeof fetch | undefined = (globalThis as { fetch?: typeof fetch }).fetch): Promise<ReadonlyMap<string, string>> {
  const out = new Map(await readBoxProductNames());
  if (out.size > 0 || fetchFn === undefined) return out;
  try {
    const res = await fetchFn('/v1/catalogue/products', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (!res.ok) return out;
    const body = (await res.json()) as { products?: unknown };
    if (Array.isArray(body?.products)) {
      for (const p of body.products as { productId?: unknown; name?: unknown }[]) if (typeof p?.productId === 'string' && typeof p.name === 'string' && p.name.trim() !== '') out.set(p.productId, p.name);
    }
  } catch { /* the codes are shown as they are */ }
  return out;
}

/** Build the Approvals page, or `null` when the box carried no payload for it (the shell shows its sample). */
export function bootApprovals(data: ApprovalsData | undefined, inbox?: ApprovalInboxView): ApprovalsSession | null {
  if (data === undefined) return null;
  return createApprovalsSession({ userId: data.userId === undefined ? null : data.userId }, approvalsPortsFromData(data, inbox));
}

/** The live inbox for the shell's refresh: the inbox, or null offline/refused (the page keeps what it shows). */
export async function fetchApprovalInboxOrNull(): Promise<ApprovalInboxView | null> {
  const read = await fetchApprovalInbox();
  return read.result === 'read' ? read.inbox : null;
}

// ── Workforce guidance inbox (A10) — the exact mirror of the Operations inbox above ────────────────────────

/** What the box tells the Workforce guidance inbox screen: who is looking, what they may do, and (optionally)
 *  the worklist it last carried. The worklist is a LIVE cloud read (`GET /v1/ai/workforce/worklist`) refreshed
 *  by the shell when online; offline the screen shows its clearly-marked sample stand-in. */
export interface WorkforceInboxData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  readonly worklist?: WorkforceWorklistData;
}

const WORKFORCE_READ_PERMISSION = 'ai.proposal.read';
const WORKFORCE_DISMISS_PERMISSION = 'ai.suggestion.dismiss';
const INACTIVE_WORKFORCE_WORKLIST: WorkforceWorklistData = Object.freeze({ agentActive: false, open: [], dismissed: [] });
const NOOP_WORKFORCE_DISMISS_PORT: WorkforceDismissPort = { post: async () => 'lost_link' };

export function workforceInboxPortsFromData(
  data: WorkforceInboxData | undefined,
  worklist?: WorkforceWorklistData,
  dismissPort: WorkforceDismissPort = NOOP_WORKFORCE_DISMISS_PORT,
): WorkforceInboxPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    worklist: () => worklist ?? data?.worklist ?? INACTIVE_WORKFORCE_WORKLIST,
    // Default-deny: an absent permission list can read/dismiss nothing (the server would refuse it anyway).
    mayRead: () => held.has(WORKFORCE_READ_PERMISSION),
    mayDismiss: () => held.has(WORKFORCE_DISMISS_PERMISSION),
    dismissPort: () => dismissPort,
  };
}

/** Build the Workforce inbox, or `null` when the box carried no payload for it (shell shows the sample). */
export function bootWorkforceInbox(
  data: WorkforceInboxData | undefined,
  worklist?: WorkforceWorklistData,
  dismissPort?: WorkforceDismissPort,
): WorkforceInboxSession | null {
  if (data === undefined) return null;
  return createWorkforceInboxSession(
    { userId: data.userId === undefined ? null : data.userId },
    workforceInboxPortsFromData(data, worklist, dismissPort),
  );
}

/** The authenticated POST of a manager's set-aside/reopen decision — the manager's OWN session cookie
 *  (`credentials: 'same-origin'`), never a service token. A network/timeout is a retryable lost link, not a
 *  refusal, so a dropped connection never reads as "the server said no". The AI never calls this — a person does. */
function openWorkforceDismissPort(): WorkforceDismissPort {
  return {
    post: async ({ findingId, dismissed, reason }): Promise<DismissOutcome> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return 'lost_link';
      const key = globalThis.crypto?.randomUUID?.() ?? `wf-dismiss-${findingId}-${String(dismissed)}`;
      const body = dismissed ? { findingId, reason } : { findingId, reopen: true };
      try {
        const res = await fetchFn('/v1/ai/workforce/dismissals', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(body),
        });
        return res.status >= 200 && res.status < 300 ? 'recorded' : 'refused';
      } catch {
        return 'lost_link';
      }
    },
  };
}

/** Read the live worklist (a GET — read-only, commits nothing). Returns null offline/refused so the shell
 *  keeps whatever it was showing and its stale strip says the page is what the box last told it. */
export async function fetchWorkforceWorklist(): Promise<WorkforceWorklistData | null> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return null; // off-browser (tests inject their own http)
  try {
    const res = await fetchFn('/v1/ai/workforce/worklist', {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (res.status >= 400) return null;
    return (await res.json()) as WorkforceWorklistData;
  } catch {
    return null;
  }
}

/** What the box tells the device fleet-manager screen — who is looking and what they may do (M33-FR-02/04).
 *  The fleet itself is fetched from the cloud fleet-health call by the page itself (W6, fleet-health-read.ts); off the store computer the shell shows a sample
 *  stand-in until then. `summary`/`devices` are carried when a later cloud→box sync provides them. */
export interface FleetData {
  readonly userId?: string;
  readonly permissions?: readonly string[];
  /** OB-601: this store computer's own store — the Devices page asks head office for this store's findings only. */
  readonly storeId?: string;
  readonly summary?: FleetSummaryRollup;
  readonly devices?: readonly FleetDeviceRow[];
}

const FLEET_READ_PERMISSION = 'platform.health.read';
const FLEET_MANAGE_PERMISSION = 'platform.device.manage';
const EMPTY_FLEET_ROLLUP: FleetSummaryRollup = { total: 0, trading: 0, blocked: 0, mustUpgrade: 0, silent: 0, byVersion: {} };

export function fleetPortsFromData(
  data: FleetData | undefined,
  outbox: SyncOutbox = new SyncOutbox(),
  deliveryPort?: FleetDeliveryPort,
  /** W6 · M33-FR-04: the fleet head office answered on the page's last read, once there is one. */
  live?: () => { readonly summary: FleetSummaryRollup; readonly devices: readonly FleetDeviceRow[] } | undefined,
): FleetPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    fleet: () => live?.() ?? { summary: data?.summary ?? EMPTY_FLEET_ROLLUP, devices: data?.devices ?? [] },
    // Default-deny: an absent permission list can read/manage nothing (the server would refuse it anyway).
    mayRead: () => held.has(FLEET_READ_PERMISSION),
    mayManage: () => held.has(FLEET_MANAGE_PERMISSION),
    outbox: () => outbox,
    ...(deliveryPort === undefined ? {} : { deliveryPort: () => deliveryPort }),
  };
}

/** Build the device fleet-manager screen, or `null` when the box carried no payload for it. */
export function bootFleet(
  data: FleetData | undefined,
  outbox: SyncOutbox = new SyncOutbox(),
  deliveryPort?: FleetDeliveryPort,
  live?: () => { readonly summary: FleetSummaryRollup; readonly devices: readonly FleetDeviceRow[] } | undefined,
): FleetSession | null {
  if (data === undefined) return null;
  return createFleetSession(
    { userId: data.userId === undefined ? null : data.userId },
    fleetPortsFromData(data, outbox, deliveryPort, live),
  );
}

/** The device-backed outbox the fleet manager commits register/block/retire actions to — survives a reload (§31). */
function openFleetOutbox(): SyncOutbox {
  const storage = (globalThis as { localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void } }).localStorage;
  const onProblem = (why: string): void => { fleetStorageProblem = why; };
  return openDeviceOutbox(guardedStore('sre.fleet-outbox', storage, onProblem), onProblem);
}

/** The last storage problem the fleet outbox hit, so the shell can show it — never silent (P-08). */
export let fleetStorageProblem: string | undefined;

/**
 * The concrete operator-session delivery port for the fleet (M33-FR-02/04, P-04/P-05): POSTs a queued device
 * change to its idempotent registry route **under the operator's own session** — `credentials: 'same-origin'`
 * carries their auth cookie, NEVER a service token, because blocking or retiring a device changes central
 * privilege state and must reach the registry as the authorised person. `register` goes to `…/register` with
 * the device's identity; `block`/`retire`/`reinstate` go to `…/status` with the target status and the reason.
 * The idempotency key is the command's own, so a retry cannot apply a change twice. Returns the HTTP status,
 * or 0 for a network/timeout — which the delivery step treats as retryable, so a lost link holds the change
 * pending and never condemns it.
 */
function openFleetDeliveryPort(): FleetDeliveryPort {
  const post = async (path: string, body: unknown, idempotencyKey: string): Promise<number> => {
    const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
    if (fetchFn === undefined) return 0; // off-browser (tests inject their own) — treat as a lost link
    try {
      const res = await fetchFn(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey, accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      return res.status;
    } catch {
      return 0;
    }
  };
  return {
    post: (command: DeviceChangeCommand, idempotencyKey: string) => {
      const { path, body } = deviceChangeRequest(command);
      return post(path, body, idempotencyKey);
    },
  };
}

/** The device-backed outbox the GST-returns screen queues governance actions to — survives a reload (§31). */
function openGstReturnsOutbox(): SyncOutbox {
  const storage = (globalThis as { localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void } }).localStorage;
  const onProblem = (why: string): void => { gstReturnsStorageProblem = why; };
  return openDeviceOutbox(guardedStore('sre.gst-returns-outbox', storage, onProblem), onProblem);
}

/** The last storage problem the GST-returns outbox hit, so the shell can show it — never silent (P-08). */
export let gstReturnsStorageProblem: string | undefined;

/** The device-backed outbox the catalogue screen commits a product publish to — survives a reload (§31). */
function openCatalogueOutbox(): SyncOutbox {
  const storage = (globalThis as { localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void } }).localStorage;
  const onProblem = (why: string): void => { catalogueStorageProblem = why; };
  return openDeviceOutbox(guardedStore('sre.catalogue-outbox', storage, onProblem), onProblem);
}

/** The last storage problem the catalogue outbox hit, so the shell can show it — never silent (P-08). */
export let catalogueStorageProblem: string | undefined;

// ── Products waiting to publish — the review-queue screen (ADR-0013 slice 4, M03-FR-01/03) ──────────────────

/**
 * The concrete operator-session delivery port (ADR-0013): POSTs a ready publish to the idempotent cloud route
 * `POST /v1/catalogue/products/:productId/publish` **under the operator's own session** — `credentials:
 * 'same-origin'` carries their auth cookie, NEVER a service token. The publish route reads `{ product,
 * categories }` (the barcode register is a separate route — assigning the command's barcodes there is the
 * documented follow-up); the idempotency key is the command's own, so a retry cannot create a duplicate
 * product. Returns the HTTP status, or 0 for a network/timeout failure — which the delivery step treats as
 * retryable, so a lost link holds the publish pending and never condemns it.
 */
function openPublishDeliveryPort(): PublishDeliveryPort {
  // One operator-authenticated POST, shared by both legs. `credentials: 'same-origin'` carries the operator's
  // OWN auth cookie (never a service token — ADR-0013); a network/timeout returns 0, which the delivery leg
  // treats as retryable so a lost link holds the publish pending and never loses it.
  const post = async (path: string, body: unknown, idempotencyKey: string): Promise<PublishAnswer> => {
    const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
    if (fetchFn === undefined) return 0; // off-browser (tests inject their own http) — treat as a lost link
    try {
      const res = await fetchFn(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey, accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      // A refusal carries head office's own words (e.g. OB-503 "needs a second person"), kept with the dead letter.
      if (res.status >= 400 && res.status < 500) return { status: res.status, ...(await refusalOf(res)) };
      return res.status;
    } catch {
      return 0;
    }
  };
  const http: PublishHttp = {
    publishProduct: (payload: ProductPublishPayload, key: string) =>
      post(`/v1/catalogue/products/${encodeURIComponent(payload.product.productId)}/publish`, { product: payload.product, categories: payload.categories }, key),
    assignBarcode: (productId: string, barcode: ProductPublishBarcode, key: string) =>
      post(
        `/v1/catalogue/products/${encodeURIComponent(productId)}/barcodes/${encodeURIComponent(barcode.code)}`,
        { kind: barcode.kind, ...(barcode.level === undefined ? {} : { level: barcode.level }) },
        key,
      ),
  };
  // Delivering one command means publishing the product AND assigning its barcodes; deliverOnePublish
  // sequences the two and collapses the result into one status the outbox transitions on.
  return { post: (payload, idempotencyKey) => deliverOnePublish(payload, idempotencyKey, http) };
}

/**
 * What the ERP server tells the products-to-publish screen. The CONTEXT is a LIVE authentication fact — the
 * operator's CURRENT permissions and session freshness — injected by the signed-in ERP session, NEVER read
 * from the periodically-pulled offline pack (that would be the stale-authorisation snapshot ADR-0013 control 3
 * forbids acting on). The queue itself is the device-backed catalogue outbox, not this payload.
 */
export interface ProductPublishReviewData {
  readonly userId?: string;
  readonly tenantId?: string;
  /** The permission codes the operator holds RIGHT NOW. */
  readonly permissions?: readonly string[];
  /** Is there a live authenticated session? Defaults true (the page was served to a signed-in session). */
  readonly sessionActive?: boolean;
  /** Is the operator a current member of the tenant? Defaults true (the ERP served them this tenant's screen). */
  readonly tenantMember?: boolean;
  /** Age of the last MFA/re-auth in seconds — a bulk or sensitive publish needs a fresh one (control 4). */
  readonly mfaFreshSeconds?: number;
  /** Creators who have since lost the authority / left, so their queued items are routed, not published. */
  readonly revokedCreators?: readonly string[];
  /** True when publishing the whole batch at once — bulk needs a fresh re-auth (control 4). */
  readonly bulk?: boolean;
}

export function productPublishReviewPortsFromData(
  data: ProductPublishReviewData,
  outbox: SyncOutbox<string, ProductPublishPayload>,
  deliveryPort: PublishDeliveryPort,
): ProductPublishReviewPorts {
  return {
    // Re-read on EVERY render, never captured once — the classifier re-evaluates from this live context.
    context: () => ({
      userId: data.userId ?? '',
      tenantId: data.tenantId ?? 'tenant',
      // Default-deny: an absent permission list can publish nothing (the server would refuse it anyway).
      permissions: new Set(data.permissions ?? []),
      // The page was served to a signed-in session in a tenant, so these default TRUE; the ERP sets them
      // false when it knows otherwise (a locked session, a tenant the operator was removed from mid-session).
      sessionActive: data.sessionActive !== false,
      tenantMember: data.tenantMember !== false,
      ...(data.mfaFreshSeconds === undefined ? {} : { mfaFreshSeconds: data.mfaFreshSeconds }),
      ...(data.revokedCreators === undefined ? {} : { revokedCreators: new Set(data.revokedCreators) }),
      ...(data.bulk === undefined ? {} : { bulk: data.bulk }),
    }),
    outbox: () => outbox,
    deliveryPort: () => deliveryPort,
  };
}

/**
 * Build the products-to-publish screen, or `null` when the ERP told this screen nothing (it then shows its
 * clearly-marked sample stand-in). The outbox is the SAME device-backed catalogue queue the Save button
 * commits publishes to, so what was queued there is exactly what is reviewed and delivered here.
 */
export function bootProductPublishReview(
  data: ProductPublishReviewData | undefined,
  outbox: SyncOutbox<string, ProductPublishPayload>,
  deliveryPort: PublishDeliveryPort,
): ProductPublishReviewSession | null {
  if (data === undefined) return null;
  return createProductPublishReviewSession(
    { userId: data.userId === undefined ? null : data.userId },
    productPublishReviewPortsFromData(data, outbox, deliveryPort),
  );
}

// ── Payroll (owner directive; docs/design/screens/payroll.md) ────────────────────────────────────────────
//
// Payroll is deliberately UNLIKE the other screens: it is served ONLINE-FIRST, holds the most sensitive data
// in the shop, and is NEVER put on the offline store box that feeds shared floor devices. So there is no
// store-pack section, no offline-cache, and `online` is read live from the browser. When no payload is
// injected the screen boots a clearly-marked DEMO session on the SAME tested model — so the copy and rules
// are single-sourced and a person is never shown real payroll by accident.

/** What an online payroll server tells the screen. Sensitive identifiers should already be masked upstream. */
export interface PayrollData {
  readonly userId?: string;
  /** Permission codes this user holds — gates visibility the same way the server does. */
  readonly permissions?: readonly string[];
  readonly demo?: boolean;
  readonly payPeriod?: string;
  readonly run?: PayRunAggregate;
  readonly employees?: readonly PayrollEmployeeInput[];
  /** The run's aggregated statutory money (the journal input). PII-free. */
  readonly totals?: PayrollTotals;
  /** A leaver's full-and-final settlement inputs, when the screen is showing a settlement. PII-free. */
  readonly settlement?: PayrollSettlementInput;
  /** The net of the previous version of this run, for a draft/version comparison. */
  readonly previousNetMinor?: number;
}

const PAYROLL_VIEW_PERMISSION = 'payroll.statutory.read';
/** How fresh an MFA re-auth must be to release a sensitive payroll action. */
const PAYROLL_REAUTH_FRESH_SECONDS = 120;

/** Live connectivity, read from the browser where present; assumed online off-browser (tests supply their own). */
function browserOnline(): boolean {
  const nav = (globalThis as { navigator?: { onLine?: boolean } }).navigator;
  return nav?.onLine !== false; // undefined (off-browser) → treated as online
}

function nowMs(): number {
  return (globalThis as { Date?: { now(): number } }).Date?.now?.() ?? 0;
}

/**
 * The client-side re-auth clock. A sensitive payroll action needs a FRESH MFA confirmation; the shell calls
 * `window.payrollReauth()` when the person completes the MFA step, which stamps `reauthAt`. The session reads
 * the age live, so a confirmation that was fresh a minute ago goes stale on its own. Deliberately in memory
 * only — never persisted (payroll stores nothing on the device).
 */
let payrollReauthAt: number | undefined;
export function markPayrollReauthenticated(): void { payrollReauthAt = nowMs(); }
function payrollReauthAgeSeconds(): number | undefined {
  return payrollReauthAt === undefined ? undefined : Math.max(0, (nowMs() - payrollReauthAt) / 1000);
}

export function payrollPortsFromData(data: PayrollData): PayrollPorts {
  const held = new Set(data.permissions ?? []);
  return {
    mayView: () => held.has(PAYROLL_VIEW_PERMISSION),
    run: () => data.run,
    employees: () => data.employees ?? [],
    totals: () => data.totals,
    settlement: () => data.settlement,
    previousNetMinor: () => data.previousNetMinor,
    online: browserOnline,
    reauthAgeSeconds: payrollReauthAgeSeconds,
    payPeriod: data.payPeriod ?? '',
  };
}

/** The DEMO run shown when no real payload is injected — two payable staff and one deliberately blocked. */
const DEMO_PAYROLL_EMPLOYEES: readonly PayrollEmployeeInput[] = Object.freeze([
  { employeeId: 'DEMO-1', name: 'Asha (demo)', department: 'Grocery', grossMinor: 30_000_00, totalDeductionsMinor: 3_600_00, netPayMinor: 26_400_00, bankAccount: '000000000001', bankIfsc: 'DEMO0000001', pan: 'DEMOP1234D', uan: '100000000001', aadhaar: '000000000001' },
  { employeeId: 'DEMO-2', name: 'Bala (demo)', department: 'Chill', grossMinor: 22_000_00, totalDeductionsMinor: 2_100_00, netPayMinor: 19_900_00, bankAccount: '000000000002', bankIfsc: 'DEMO0000001', pan: 'DEMOP5678D', uan: '100000000002', aadhaar: '000000000002' },
  { employeeId: 'DEMO-3', name: 'Chandra (demo)', department: 'Grocery', grossMinor: 18_000_00, totalDeductionsMinor: 18_500_00, netPayMinor: -500_00, bankAccount: '', pan: 'DEMOP9012D', uan: '100000000003', aadhaar: '000000000003' },
]);

/**
 * Build the payroll screen. **Always returns a session** — a real one from an injected payload, or a
 * DEMO session (clearly flagged) on the same tested model when nothing was injected — so the screen is never
 * blank and never accidentally shows real payroll.
 */
export function bootPayroll(data: PayrollData | undefined): PayrollSession {
  if (data === undefined) {
    // A DEMO draft on the real model. `demo: true` makes the shell show "DEMO DATA — NOT REAL PAYROLL".
    const demoRun = foldPayRun('DEMO', [{ kind: 'drafted', payPeriod: '2026-08', by: 'demo-user', at: '2026-08-31T00:00:00.000Z', netTotalMinor: 46_300_00, employeeCount: 3 }]);
    return createPayrollSession(
      { userId: 'demo-user', demo: true, reauthFreshWithinSeconds: PAYROLL_REAUTH_FRESH_SECONDS },
      {
        mayView: () => true,
        run: () => demoRun,
        employees: () => DEMO_PAYROLL_EMPLOYEES,
        totals: () => undefined,
        settlement: () => undefined,
        previousNetMinor: () => undefined,
        online: browserOnline,
        reauthAgeSeconds: payrollReauthAgeSeconds,
        payPeriod: '2026-08',
      },
    );
  }
  return createPayrollSession(
    { userId: data.userId === undefined ? null : data.userId, demo: data.demo === true, reauthFreshWithinSeconds: PAYROLL_REAUTH_FRESH_SECONDS },
    payrollPortsFromData(data),
  );
}

/** OB-380: true when the store computer served this page (its payload says so) — every figure is then a live read. */
export function servedByStoreComputer(raw: unknown): boolean {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw) && (raw as { servedBy?: unknown }).servedBy === 'store_computer';
}

/** What the payroll pages' view layer is handed on the store computer: the tested live session and its words. */
export interface PayrollLiveKit {
  readonly session: PayrollLiveSession;
  readonly words: typeof payrollLiveWords;
  readonly outcome: typeof payrollLiveOutcome;
  readonly runRows: typeof payRunRows;
  readonly holdWords: typeof payrollHoldWords;
  readonly rupees: typeof payrollLiveRupees;
}

export function payrollLiveKit(raw: unknown): PayrollLiveKit {
  return { session: createPayrollLiveSession({ viewer: viewerIdentity(raw) }), words: payrollLiveWords, outcome: payrollLiveOutcome, runRows: payRunRows, holdWords: payrollHoldWords, rupees: payrollLiveRupees };
}

// ── Payroll employee self-service (own payslip) — a SEPARATE surface, permission and shell ───────────────

const PAYROLL_ESS_PERMISSION = 'payroll.ess.self';

/**
 * What the online payroll server tells the self-service screen. `requesterEmployeeId` is the AUTHENTICATED
 * principal the box was told from the signed-in session — never a value the page can set. The session refuses
 * unless it equals `subjectEmployeeId`, so this is the forge-proof own-record control.
 */
export interface PayrollEssData {
  readonly requesterEmployeeId?: string;
  readonly subjectEmployeeId?: string;
  readonly permissions?: readonly string[];
  readonly demo?: boolean;
  readonly payslip?: PayrollPayslip;
  readonly settlement?: PayrollSettlement;
}

export function payrollEssPortsFromData(data: PayrollEssData): PayrollEssPorts {
  const held = new Set(data.permissions ?? []);
  return {
    mayView: () => held.has(PAYROLL_ESS_PERMISSION),
    payslip: () => data.payslip,
    settlement: () => data.settlement,
    online: browserOnline,
    reauthAgeSeconds: payrollReauthAgeSeconds,
  };
}

/** A DEMO own-payslip, built on the real engine, shown when no real payload is injected. */
function demoEssPayslip(): PayrollPayslip {
  const params = resolveStatutoryParams(DEFAULT_STATUTORY_SCHEDULE, '2026-08-31');
  return buildPayslip({
    onDate: '2026-08-31',
    components: [
      { code: 'BASIC', monthlyMinor: 20_000_00, partOfPfWage: true, partOfGross: true },
      { code: 'HRA', monthlyMinor: 10_000_00, partOfGross: true },
    ],
    attendance: { calendarDaysInMonth: 31, paidDays: 31 },
    params,
  });
}

/** Build the self-service screen. Always returns a session — a DEMO own-payslip when nothing was injected. */
export function bootPayrollEss(data: PayrollEssData | undefined): PayrollEssSession {
  if (data === undefined) {
    const payslip = demoEssPayslip();
    return createPayrollEssSession(
      { requesterEmployeeId: 'DEMO-EMP', subjectEmployeeId: 'DEMO-EMP', demo: true, reauthFreshWithinSeconds: PAYROLL_REAUTH_FRESH_SECONDS },
      { mayView: () => true, payslip: () => payslip, settlement: () => undefined, online: browserOnline, reauthAgeSeconds: payrollReauthAgeSeconds },
    );
  }
  return createPayrollEssSession(
    {
      // The requester is the authenticated principal — never a page-settable value.
      requesterEmployeeId: data.requesterEmployeeId === undefined ? null : data.requesterEmployeeId,
      subjectEmployeeId: data.subjectEmployeeId ?? '',
      demo: data.demo === true,
      reauthFreshWithinSeconds: PAYROLL_REAUTH_FRESH_SECONDS,
    },
    payrollEssPortsFromData(data),
  );
}

/** What the box tells the admin and security screen. */
export interface AdminData {
  readonly userId?: string;
  readonly storeId?: string;
  readonly now?: string;
  readonly dormantAfterDays?: number;
  /** The permission codes this person holds. **Never defaulted**: absent means they may decide nothing here — head
   *  office re-checks every decision anyway. `platform.support.grant` is the owner's authority over outside access. */
  readonly permissions?: readonly string[];
  readonly accounts?: readonly UserAccount[];
  readonly roles?: readonly Role[];
  readonly assignments?: readonly RoleAssignment[];
  /** The support sessions the box last knew — shown only until head office answers with its own list. */
  readonly supportSessions?: readonly SupportSession[];
  readonly devices?: readonly Device[];
  /** **Absent means nothing is being enforced**, which is not a compliant fleet. */
  readonly versionPolicy?: VersionPolicy;
  readonly auditRecords?: readonly AuditRecord[];
  /** **Absent means the shop has never decided**, which is not "nothing to delete". */
  readonly retentionPolicies?: readonly RetentionPolicy[];
  readonly legalHolds?: readonly LegalHold[];
}

export function adminPortsFromData(data: AdminData | undefined, supportAccess?: SupportAccessPort): AdminPorts {
  const held = new Set(data?.permissions ?? []);
  return {
    accounts: () => data?.accounts ?? [],
    roles: () => data?.roles ?? [],
    assignments: () => data?.assignments ?? [],
    supportSessions: () => data?.supportSessions ?? [],
    // Default-deny: an absent permission list decides nothing (head office would refuse it anyway).
    mayDecideSupport: () => held.has(SUPPORT_DECIDE_PERMISSION),
    ...(supportAccess === undefined ? {} : { supportAccess }),
    devices: () => data?.devices ?? [],
    // NOT defaulted. No policy means nothing is being enforced, and judging a fleet against a
    // minimum nobody set would report it compliant with a rule the shop never made.
    versionPolicy: () => data?.versionPolicy,
    auditRecords: () => data?.auditRecords ?? [],
    // An empty list here genuinely means "no policies", which the session reads as undecided.
    retentionPolicies: () => data?.retentionPolicies ?? [],
    legalHolds: () => data?.legalHolds ?? [],
  };
}

/**
 * Build the admin screen, or `null` when the box was told nothing about who administers this shop.
 *
 * `supportAccess` is head office's support-access routes ({@link HEAD_OFFICE_SUPPORT_ACCESS} in the browser). Without
 * it the screen is not connected to head office: it says so, and decides nothing.
 */
export function bootAdmin(data: AdminData | undefined, supportAccess?: SupportAccessPort): AdminSession | null {
  if (data === undefined) return null;
  return createAdminSession(
    {
      tenantId: 'tenant',
      // NOT defaulted. Letting somebody into live data carries the name of whoever let them in.
      userId: data.userId === undefined ? null : data.userId,
      now: data.now ?? '1970-01-01T00:00:00.000Z',
      dormantAfterDays: data.dormantAfterDays ?? 0,
    },
    adminPortsFromData(data, supportAccess),
  );
}

// ── Outside access at head office (M33-FR-03 · SEC-11 · §28 · audit PA-03) ─────────────────────────────────────
//
// The admin screen's support tab reads and decides on head office's own lifecycle
// (`services/platform/src/support-access-lifecycle.ts`), in the signed-in person's OWN session (`credentials:
// 'same-origin'`). The support person files their own request elsewhere; this screen never files one, and never names a
// decider — head office takes the caller as the person who decided.

const SUPPORT_ACCESS_PATH = '/v1/platform/support-access';

const stringList = (v: unknown): readonly string[] | null =>
  Array.isArray(v) && v.every((x) => typeof x === 'string') ? v as string[] : null;

/** One support session as head office hands it over, read defensively: a row missing its id, people, window or scopes
 *  is dropped, never half-shown. Head office's own `active` flag is NOT carried — the screen computes liveness. */
export function supportSessionOf(raw: unknown): SupportSession | null {
  if (raw === null || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const scopes = stringList(r['scopes']);
  if (!nonBlank(r['sessionId']) || !nonBlank(r['requesterId']) || !nonBlank(r['approvedBy']) || !nonBlank(r['startedAt'])
    || !nonBlank(r['expiresAt']) || scopes === null || scopes.length === 0) return null;
  const actions: SupportAction[] = (Array.isArray(r['actions']) ? r['actions'] : [])
    .filter((a): a is Record<string, unknown> => a !== null && typeof a === 'object' && nonBlank((a as Record<string, unknown>)['at']) && nonBlank((a as Record<string, unknown>)['action']))
    .map((a) => ({ at: a['at'] as string, action: a['action'] as string, ...(nonBlank(a['target']) ? { target: a['target'] } : {}) }));
  return {
    sessionId: r['sessionId'], requesterId: r['requesterId'],
    requesterName: nonBlank(r['requesterName']) ? r['requesterName'] : r['requesterId'],
    approvedBy: r['approvedBy'], reason: typeof r['reason'] === 'string' ? r['reason'] : '',
    scopes, tenantId: typeof r['tenantId'] === 'string' ? r['tenantId'] : '',
    startedAt: r['startedAt'], expiresAt: r['expiresAt'],
    ...(nonBlank(r['endedAt']) ? { endedAt: r['endedAt'] } : {}),
    actions,
  };
}

/** One waiting request as head office hands it over, read defensively (a row without its id, requester, scopes or a
 *  whole number of minutes is dropped — it cannot be decided honestly). */
export function supportRequestOf(raw: unknown): SupportAccessRequest | null {
  if (raw === null || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const scopes = stringList(r['scopes']);
  const minutes = r['minutes'];
  if (!nonBlank(r['requestId']) || !nonBlank(r['requesterId']) || scopes === null || scopes.length === 0
    || typeof minutes !== 'number' || !Number.isSafeInteger(minutes) || !nonBlank(r['at'])) return null;
  return {
    requestId: r['requestId'], requesterId: r['requesterId'],
    requesterName: nonBlank(r['requesterName']) ? r['requesterName'] : r['requesterId'],
    reason: typeof r['reason'] === 'string' ? r['reason'] : '',
    scopes, tenantId: typeof r['tenantId'] === 'string' ? r['tenantId'] : '', minutes, at: r['at'],
  };
}

/** Read head office's support-access state (GET — writes nothing). */
export async function fetchSupportAccess(): Promise<SupportRead> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { result: 'lost_link' };
  try {
    const res = await fetchFn(`${SUPPORT_ACCESS_PATH}/sessions`, { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status >= 400) return { result: 'refused', ...(await refusalOf(res)) };
    const body = (await res.json()) as { sessions?: unknown; pending?: unknown; asAt?: unknown };
    if (!nonBlank(body.asAt)) return { result: 'refused', code: 'unreadable_answer', whatHappened: '' };
    const state: SupportAccessState = {
      sessions: (Array.isArray(body.sessions) ? body.sessions : []).map(supportSessionOf).filter((x): x is SupportSession => x !== null),
      pending: (Array.isArray(body.pending) ? body.pending : []).map(supportRequestOf).filter((x): x is SupportAccessRequest => x !== null),
      asAt: body.asAt,
    };
    return { result: 'read', state };
  } catch {
    return { result: 'lost_link' };
  }
}

/** The owner's decision (POST …/requests/:requestId/decision) in their OWN session. The body is only the decision and,
 *  for a shorter approval, the minutes — the decider is the caller, never a name in the body. */
async function postSupportDecision(input: { readonly requestId: string; readonly decision: SupportDecision; readonly grantedMinutes?: number }): Promise<SupportDecisionResult> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { result: 'lost_link' };
  const key = globalThis.crypto?.randomUUID?.() ?? `support-decision-${input.requestId}-${input.decision}-${Date.now()}`;
  try {
    const res = await fetchFn(`${SUPPORT_ACCESS_PATH}/requests/${encodeURIComponent(input.requestId)}/decision`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ decision: input.decision, ...(input.grantedMinutes === undefined ? {} : { grantedMinutes: input.grantedMinutes }) }),
    });
    if (res.status >= 200 && res.status < 300) {
      const body = (await res.json().catch(() => ({}))) as { status?: unknown; session?: unknown };
      if (body.status === 'rejected') return { result: 'rejected' };
      const session = supportSessionOf(body.session);
      if (body.status === 'approved' && session !== null) return { result: 'approved', session };
      return { result: 'refused', code: 'unreadable_answer', whatHappened: '' };
    }
    return { result: 'refused', ...(await refusalOf(res)) };
  } catch {
    return { result: 'lost_link' };
  }
}

/** End a live session early (POST …/sessions/:sessionId/end) in the owner's OWN session. */
async function postSupportEnd(input: { readonly sessionId: string }): Promise<SupportEndResult> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { result: 'lost_link' };
  const key = globalThis.crypto?.randomUUID?.() ?? `support-end-${input.sessionId}-${Date.now()}`;
  try {
    const res = await fetchFn(`${SUPPORT_ACCESS_PATH}/sessions/${encodeURIComponent(input.sessionId)}/end`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({}),
    });
    if (res.status >= 200 && res.status < 300) {
      const body = (await res.json().catch(() => ({}))) as { endedAt?: unknown };
      return nonBlank(body.endedAt) ? { result: 'ended', endedAt: body.endedAt } : { result: 'refused', code: 'unreadable_answer', whatHappened: '' };
    }
    return { result: 'refused', ...(await refusalOf(res)) };
  } catch {
    return { result: 'lost_link' };
  }
}

/** Head office's support-access routes, as the admin screen uses them in the browser. */
export const HEAD_OFFICE_SUPPORT_ACCESS: SupportAccessPort = Object.freeze({
  read: () => fetchSupportAccess(),
  decide: (input: { readonly requestId: string; readonly decision: SupportDecision; readonly grantedMinutes?: number }) => postSupportDecision(input),
  end: (input: { readonly sessionId: string }) => postSupportEnd(input),
});

// ── People's sign-ins at head office (OB-15-c-2 · M02-FR-01 · hard rule #4) ──────────────────────────────────────
//
// The People part of "Who can get in" asks head office in the administrator's OWN session. The one-time password head
// office returns is handed to the session model, which keeps it in memory until it is handed over — it is never written
// to storage, never logged, and never sent anywhere else.

const PEOPLE_PATH = '/v1/identity/people';

/** One person's sign-in as head office lists it, read defensively: a row without its ids, name or state is dropped. */
export function personRowOf(raw: unknown): PersonRow | null {
  if (raw === null || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const state = r['state'];
  if (!nonBlank(r['userId']) || !nonBlank(r['username']) || !nonBlank(r['displayName']) || !nonBlank(r['requestedBy']) || !nonBlank(r['requestedAt'])
    || (state !== 'requested' && state !== 'issued' && state !== 'ended')) return null;
  return {
    userId: r['userId'], signInName: r['username'], displayName: r['displayName'], state,
    requestedBy: r['requestedBy'], requestedAt: r['requestedAt'],
    ...(nonBlank(r['issuedAt']) ? { issuedAt: r['issuedAt'] } : {}),
    ...(nonBlank(r['endedAt']) ? { endedAt: r['endedAt'] } : {}),
  };
}

async function fetchPeople(): Promise<PeopleRead> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { result: 'lost_link' };
  try {
    const res = await fetchFn(PEOPLE_PATH, { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (res.status >= 400) return { result: 'refused', ...(await refusalOf(res)) };
    const body = (await res.json()) as { people?: unknown; connected?: unknown };
    return {
      result: 'read',
      people: (Array.isArray(body.people) ? body.people : []).map(personRowOf).filter((x): x is PersonRow => x !== null),
      connected: body.connected === true,
    };
  } catch {
    return { result: 'lost_link' };
  }
}

/** Give a person a sign-in (POST) — a fresh request each press; the caller is the administrator who gave it. */
async function postPerson(input: { readonly signInName: string; readonly displayName: string }): Promise<IssueResult> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { result: 'lost_link' };
  const key = globalThis.crypto?.randomUUID?.() ?? `person-${input.signInName}-${Date.now()}`;
  try {
    const res = await fetchFn(PEOPLE_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ signInName: input.signInName, displayName: input.displayName }),
    });
    if (res.status >= 200 && res.status < 300) {
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!nonBlank(body['userId']) || !nonBlank(body['signInName']) || !nonBlank(body['displayName'])) {
        return { result: 'refused', code: 'unreadable_answer', whatHappened: '' };
      }
      const password = body['oneTimePassword'];
      return {
        result: 'issued', userId: body['userId'], signInName: body['signInName'], displayName: body['displayName'],
        // A replay carries a "withheld" sentence in its place — that is not a password.
        ...(typeof password === 'string' && /^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){3}$/.test(password) ? { oneTimePassword: password } : {}),
      };
    }
    return { result: 'refused', ...(await refusalOf(res)) };
  } catch {
    return { result: 'lost_link' };
  }
}

/** Head office's people routes, as the Admin screen uses them in the browser. */
export const HEAD_OFFICE_PEOPLE: PeoplePort = Object.freeze({ read: () => fetchPeople(), issue: postPerson });

// ── OB-76: logins for outside parties (a business customer, an app customer, a supplier) ─────────────────────────
//
// Asked in the viewer's OWN session; head office decides. The one-time password it returns is handed to the session
// model, which holds it in memory until it is handed over — never written to storage, never logged.

const OUTSIDE_PATH = '/v1/identity/outside-logins';

/** One outside login as head office lists it, read defensively: a row without its ids, names or state is dropped. */
export function outsideLoginRowOf(raw: unknown): OutsideLoginRow | null {
  if (raw === null || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const state = r['state'];
  const role = r['role'];
  if (!nonBlank(r['inviteId']) || !nonBlank(r['partyId']) || !nonBlank(r['userId']) || !nonBlank(r['displayName']) || !nonBlank(r['invitedBy']) || !nonBlank(r['invitedAt'])
    || (state !== 'invited' && state !== 'approved' && state !== 'rejected' && state !== 'revoked')
    || (role !== 'b2b_customer' && role !== 'customer' && role !== 'supplier')) return null;
  return {
    inviteId: r['inviteId'], role, partyId: r['partyId'], userId: r['userId'], displayName: r['displayName'], state,
    invitedBy: r['invitedBy'], invitedAt: r['invitedAt'],
    ...(nonBlank(r['approvedBy']) ? { approvedBy: r['approvedBy'] } : {}),
    ...(nonBlank(r['rejectedBy']) ? { rejectedBy: r['rejectedBy'] } : {}),
    ...(nonBlank(r['revokedBy']) ? { revokedBy: r['revokedBy'] } : {}),
    ...(Array.isArray(r['grants']) ? { grants: (r['grants'] as unknown[]).filter((g): g is string => typeof g === 'string') } : {}),
  };
}

async function outsideCall(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; refused: { code: string; whatHappened: string } } | { ok: false; lost: true }> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return { ok: false, lost: true };
  try {
    const key = globalThis.crypto?.randomUUID?.() ?? `outside-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const res = await fetchFn(path, {
      method, credentials: 'same-origin',
      headers: { accept: 'application/json', ...(method === 'POST' ? { 'content-type': 'application/json', 'idempotency-key': key } : {}) },
      ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
    });
    if (res.status >= 200 && res.status < 300) return { ok: true, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
    return { ok: false, refused: await refusalOf(res) };
  } catch {
    return { ok: false, lost: true };
  }
}

const outsideWrite = (a: Awaited<ReturnType<typeof outsideCall>>): OutsideWrite => {
  if (!a.ok) return 'lost' in a ? { result: 'lost_link' } : { result: 'refused', ...a.refused };
  const login = outsideLoginRowOf((a.body['login'] ?? a.body['invite']) as unknown);
  const password = a.body['oneTimePassword'];
  return {
    result: 'done', ...(login === null ? {} : { login }),
    // A replay carries a "withheld" sentence in its place — that is not a password.
    ...(typeof password === 'string' && /^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){3}$/.test(password) ? { oneTimePassword: password } : {}),
  };
};

const seg = (k: OutsideKind): string => `${OUTSIDE_PATH}/${OUTSIDE_KIND_SEGMENT[k]}`;

/** Head office's outside-party login routes, as the Admin screen uses them in the browser. */
export const HEAD_OFFICE_OUTSIDE_LOGINS: OutsideLoginsPort = Object.freeze({
  list: async (kind: OutsideKind): Promise<OutsideRead> => {
    const a = await outsideCall('GET', seg(kind));
    if (!a.ok) return 'lost' in a ? { result: 'lost_link' } : { result: 'refused', ...a.refused };
    return { result: 'read', logins: (Array.isArray(a.body['logins']) ? a.body['logins'] as unknown[] : []).map(outsideLoginRowOf).filter((x): x is OutsideLoginRow => x !== null) };
  },
  invite: async (kind: OutsideKind, partyId: string, inviteId: string, body: { readonly userId?: string; readonly displayName: string; readonly grants?: readonly string[] }) =>
    outsideWrite(await outsideCall('POST', `${seg(kind)}/${encodeURIComponent(partyId)}/invites/${encodeURIComponent(inviteId)}`, body)),
  approve: async (kind: OutsideKind, inviteId: string) => outsideWrite(await outsideCall('POST', `${seg(kind)}/invites/${encodeURIComponent(inviteId)}/approve`, {})),
  revoke: async (kind: OutsideKind, inviteId: string, reason: string) => outsideWrite(await outsideCall('POST', `${seg(kind)}/invites/${encodeURIComponent(inviteId)}/revoke`, { reason })),
  signIn: async (kind: OutsideKind, inviteId: string, signInName: string) => outsideWrite(await outsideCall('POST', `${seg(kind)}/invites/${encodeURIComponent(inviteId)}/sign-in`, { signInName })),
});

/** Build the outside-party logins part of "Who can get in", or `null` when the box told the page nothing. */
export function bootOutsideLogins(data: AdminData | undefined, port?: OutsideLoginsPort): OutsideLoginsSession | null {
  if (data === undefined) return null;
  return createOutsideLoginsSession({ userId: data.userId === undefined ? null : data.userId, permissions: data.permissions ?? [] }, port);
}

/** Build the People part of "Who can get in", or `null` when the box told the page nothing about who is looking. */
export function bootPeople(data: AdminData | undefined, port?: PeoplePort): PeopleSession | null {
  if (data === undefined) return null;
  return createPeopleSession(
    { userId: data.userId === undefined ? null : data.userId, mayProvision: (data.permissions ?? []).includes(PERSON_PROVISION_PERMISSION) },
    port,
  );
}

/** What the box tells the store-setup screen: who is looking, and the setup status the API computed. */
export interface SetupData {
  readonly userId?: string;
  readonly storeId?: string;
  /** The tenant's setup status from GET /v1/platform/setup. Absent → the screen was told nothing. */
  readonly status?: SetupStatus;
  /** What the viewer holds (head office's `GET /v1/identity/me`) — the prefix panel offers edits only with the setup right. */
  readonly permissions?: readonly string[];
  /** OB-81: head office's `GET /v1/receipt-prefixes` for this viewer. Absent → refused or not told: no panel. */
  readonly receiptPrefixes?: ReceiptPrefixesRead;
  /** OB-847: head office's `GET /v1/document-numbers` — every range, its last number, the 90,000 warning; each till's code. */
  readonly documentNumbers?: DocumentNumbersRead;
}

/** OB-847: what `GET /v1/document-numbers` answers, as the setup page draws it. */
export interface DocumentNumbersRead {
  readonly ranges: readonly { readonly prefix: string; readonly yearLabel: string; readonly words: string; readonly issued: number; readonly lastNumber: string; readonly remaining: number; readonly warn: boolean }[];
  readonly tills: readonly { readonly storeId: string; readonly storeNumber: number; readonly lanes: readonly { readonly laneId: string; readonly code: string }[]; readonly ranges: readonly { readonly head: string; readonly lastNumber: string; readonly remaining: number; readonly warn: boolean }[] }[];
  readonly warnings: readonly string[];
}

/**
 * OB-81: the till bill-number prefix panel, or `null` when head office gave this viewer no prefix list. Saves go to head
 * office's own route as the signed-in person; the panel offers editing only to a viewer holding `platform.setup.write`
 * (head office refuses anyone else regardless).
 */
export function bootReceiptPrefixes(data: SetupData | undefined): ReceiptPrefixSession | null {
  if (data?.receiptPrefixes === undefined || !Array.isArray(data.receiptPrefixes.tills)) return null;
  return createReceiptPrefixSession({ read: data.receiptPrefixes, canEdit: (data.permissions ?? []).includes('platform.setup.write') }, {
    post: async (path, body, idempotencyKey) => {
      const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey }, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json().catch(() => null) as unknown };
    },
    reload: async () => {
      try {
        const res = await fetch('/v1/receipt-prefixes', { headers: { accept: 'application/json' } });
        return res.status < 400 ? (await res.json()) as ReceiptPrefixesRead : null;
      } catch { return null; }
    },
    newKey: () => globalThis.crypto?.randomUUID?.() ?? `prefix-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  });
}

/**
 * Build the store-setup screen, or `null` when the box carried no setup status — the screen then
 * shows its sample stand-in and says so, rather than inventing an "all done" state from nothing.
 */
export function bootSetup(data: SetupData | undefined): SetupSession | null {
  if (data === undefined || data.status === undefined) return null;
  const status = data.status;
  return createSetupSession(
    {
      tenantId: data.storeId ?? 'tenant',
      // NOT defaulted. A change to how the whole store trades carries the name of who made it.
      userId: data.userId === undefined ? null : data.userId,
    },
    { status: () => status },
  );
}

/**
 * OB-380: the store-setup page as the STORE COMPUTER serves it. The box carries only who is looking (it holds no copy of
 * head office's setup), so before the page draws anything it reads head office live — the setup status and, when this
 * person may see them, the till bill-number prefixes — in the person's own session. Nothing is drawn from a sample:
 * unreachable → the page says so and shows no settings; refused → head office's own words.
 */
export type SetupLiveLoad =
  | { readonly ok: true; readonly data: SetupData; readonly session: SetupSession; readonly editing: SetupEditingApi; readonly prefixes: ReceiptPrefixSession | null }
  | { readonly ok: false; readonly why: 'unreachable' | 'refused' | 'nobody'; readonly detail?: string };

export const SETUP_LIVE_WORDS = Object.freeze({
  en: Object.freeze({
    reading: 'Reading the store setup from head office…',
    unreachable: 'Head office cannot be reached — no setting is shown, because none of it would be current.',
    refused: 'Head office refused:', nobody: 'Nobody is signed in on this screen, so the store setup is not read.',
  }),
  ta: Object.freeze({
    reading: 'கடை அமைப்பு தலைமை அலுவலகத்திலிருந்து படிக்கப்படுகிறது…',
    unreachable: 'தலைமை அலுவலகத்தை அடைய முடியவில்லை — எந்த அமைப்பும் காட்டப்படவில்லை, ஏனெனில் அது தற்போதையதாக இருக்காது.',
    refused: 'தலைமை அலுவலகம் மறுத்தது:', nobody: 'இந்தத் திரையில் யாரும் உள்நுழையவில்லை; அதனால் கடை அமைப்பு படிக்கப்படவில்லை.',
  }),
});

export async function loadSetupLive(raw: unknown, fetchFn: typeof fetch = (...a) => globalThis.fetch(...a)): Promise<SetupLiveLoad> {
  const viewer = viewerIdentity(raw);
  if (viewer?.userId === undefined) return { ok: false, why: 'nobody' };
  let status: SetupStatus;
  try {
    const res = await fetchFn('/v1/platform/setup', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || !Array.isArray(body['items'])) {
      const err = (body['error'] ?? {}) as { whatHappened?: unknown };
      return { ok: false, why: 'refused', detail: typeof err.whatHappened === 'string' ? err.whatHappened : `status ${res.status}` };
    }
    status = body as unknown as SetupStatus;
  } catch {
    return { ok: false, why: 'unreachable' };
  }
  let receiptPrefixes: ReceiptPrefixesRead | undefined;
  try {
    const res = await fetchFn('/v1/receipt-prefixes', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    const body = res.ok ? (await res.json().catch(() => null)) as ReceiptPrefixesRead | null : null;
    if (body !== null && Array.isArray(body.tills)) receiptPrefixes = body;
  } catch { /* the prefix panel is simply not drawn — never an empty "no tills" */ }
  // OB-847: the document-number ranges — read in the person's own session; refused or unreachable → the panel is not drawn.
  let documentNumbers: DocumentNumbersRead | undefined;
  try {
    const res = await fetchFn('/v1/document-numbers', { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
    const body = res.ok ? (await res.json().catch(() => null)) as DocumentNumbersRead | null : null;
    if (body !== null && Array.isArray(body.ranges) && Array.isArray(body.tills)) documentNumbers = body;
  } catch { /* not drawn */ }
  const data: SetupData = { userId: viewer.userId, permissions: viewer.permissions, status, ...(receiptPrefixes === undefined ? {} : { receiptPrefixes }), ...(documentNumbers === undefined ? {} : { documentNumbers }) };
  return { ok: true, data, session: bootSetup(data)!, editing: makeSetupEditing(data), prefixes: bootReceiptPrefixes(data) };
}

/**
 * The editing surface the store-setup page drives: the tested controller and parser, plus the
 * browser-only I/O (save, reload, re-present) kept thin so all the decisions stay in tested code.
 */
export interface SetupEditingApi {
  readonly controller: SetupEditController;
  readonly editorFor: typeof editorFor;
  readonly parseDraft: typeof parseDraft;
  /** Save one answer. Offline → queued; a stale version → conflict; a rule refusal → failed. */
  readonly save: (key: string, value: unknown, ifVersion: number) => Promise<SaveResult>;
  /** Re-read the whole setup status (so completeness recomputes after a save). */
  readonly reload: () => Promise<SetupStatus | null>;
  /** Re-present a fresh status through the tested screen model. */
  readonly present: (status: SetupStatus) => SetupSession;
}

// One idempotency key per field, minted once and reused across retries — so a resend after a lost
// reply cannot apply the same change twice (the key belongs to the decision, not the attempt).
const setupIdempotency = new Map<string, string>();

async function setupSave(key: string, value: unknown, ifVersion: number): Promise<SaveResult> {
  const idem = setupIdempotency.get(key)
    ?? (globalThis.crypto?.randomUUID?.() ?? `setup-${key}-${ifVersion}`);
  setupIdempotency.set(key, idem);
  try {
    const res = await fetch(`/v1/platform/setup/${encodeURIComponent(key)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'idempotency-key': idem },
      body: JSON.stringify({ value, ifVersion }),
    });
    if (res.status < 400) {
      setupIdempotency.delete(key);
      const status = (await res.json()) as SetupStatus;
      const item = status.items.find((i) => i.key === key);
      return { kind: 'saved', version: item?.version ?? ifVersion + 1 };
    }
    if (res.status === 409) {
      setupIdempotency.delete(key);
      return { kind: 'conflict', currentVersion: ifVersion };
    }
    setupIdempotency.delete(key);
    const body = (await res.json().catch(() => ({}))) as { error?: { whatHappened?: string } };
    return saveResultFromError(res.status, ifVersion, body.error?.whatHappened ?? 'The change was refused.');
  } catch {
    // No line: keep the key so a retry reuses it, and report queued — nothing is lost.
    return { kind: 'queued' };
  }
}

async function setupReload(): Promise<SetupStatus | null> {
  try {
    const res = await fetch('/v1/platform/setup', { method: 'GET', headers: { accept: 'application/json' } });
    return res.status < 400 ? ((await res.json()) as SetupStatus) : null;
  } catch {
    return null;
  }
}

function makeSetupEditing(data: SetupData): SetupEditingApi {
  const config = { tenantId: data.storeId ?? 'tenant', userId: data.userId === undefined ? null : data.userId };
  return {
    controller: new SetupEditController(),
    editorFor,
    parseDraft,
    save: setupSave,
    reload: setupReload,
    present: (status) => createSetupSession(config, { status: () => status }),
  };
}

/** What the box tells the AI control screen. */
export interface AiData {
  readonly userId?: string;
  readonly storeId?: string;
  readonly now?: string;
  readonly period?: string;
  readonly staleAfterMinutes?: number;
  readonly killSwitches?: readonly KillSwitch[];
  readonly agentBudgets?: readonly AgentBudget[];
  /**
   * Every metered call. **Absent means the box has never been told**, which is not no calls —
   * and it is the only source of what an agent has spent.
   */
  readonly usage?: readonly UsageEntry[];
  /** **Absent means the owner has never set a platform ceiling** (D3) — not a ceiling of nought. */
  readonly platformCeilingMinor?: number;
  readonly pending?: readonly PendingProposal[];
  /** **An agent missing here has never been evaluated**, which is not a score of nought. */
  readonly evaluations?: Readonly<Record<string, { readonly passed: number; readonly total: number; readonly at: string }>>;
}

export function aiPortsFromData(data: AiData | undefined): AiPorts {
  return {
    // An empty list here genuinely means "no switch has ever been pulled", which is the truth.
    switches: () => data?.killSwitches ?? [],
    // An agent with no budget row has no ceiling. `admitCall` refuses without one, and the screen
    // shows nothing rather than a comfortable-looking nought.
    budgets: () => data?.agentBudgets ?? [],
    // NOT defaulted. A substituted empty list says every agent has its whole ceiling still to
    // spend, which is the more expensive of the two guesses and reads as good news.
    usage: () => data?.usage,
    // NOT defaulted. No ceiling means the owner has never agreed one, and a summary built without
    // it reports every agent sitting comfortably inside a limit nobody set.
    platformCeilingMinor: () => data?.platformCeilingMinor,
    period: () => data?.period ?? '',
    pending: () => data?.pending ?? [],
    // NOT defaulted per agent. Absent means never evaluated.
    evaluations: () => data?.evaluations ?? {},
  };
}

/** Who is looking at the AI control screen — the user id and, when given, the permission words. Nothing else is kept. */
export function aiViewerFrom(raw: unknown): AiViewer {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { userId: null, permissions: null };
  const r = raw as Record<string, unknown>;
  const userId = typeof r['userId'] === 'string' && r['userId'].trim() !== '' ? r['userId'] : null;
  const permissions = Array.isArray(r['permissions']) && r['permissions'].every((p) => typeof p === 'string') ? [...(r['permissions'] as string[])] : null;
  return { userId, permissions };
}

/** Build the AI control screen, or `null` when the box was told nothing about the agents. */
export function bootAi(data: AiData | undefined): AiSession | null {
  if (data === undefined) return null;
  return createAiSession(
    {
      tenantId: data.storeId ?? 'tenant',
      // NOT defaulted. Stopping the AI, and committing anything it drafted, carries a name.
      userId: data.userId === undefined ? null : data.userId,
      now: data.now ?? '1970-01-01T00:00:00.000Z',
      staleAfterMinutes: data.staleAfterMinutes ?? 60,
    },
    aiPortsFromData(data),
  );
}

/** What the box tells the migration screen. */
export interface MigrationData {
  readonly userId?: string;
  readonly storeId?: string;
  readonly now?: string;
  readonly cutoverId?: string;
  readonly requiredCleanDays?: number;
  readonly cutoverAccepted?: boolean;
  /** **Absent means nothing can be signed at all** (§28) — see `migration-session.ts`. */
  readonly loadOperator?: string;
  readonly sources?: readonly LegacySource[];
  /** **Never pruned.** A resolved exception is the evidence somebody looked at it (#6). */
  readonly exceptions?: readonly MigrationException[];
  readonly totals?: readonly ControlTotal[];
  readonly parallelDays?: readonly ParallelDayResult[];
  readonly parallelDifferences?: readonly ParallelDifference[];
  readonly exclusions?: readonly HistoryExclusion[];
  readonly archive?: LegacyArchive;
  /** From the box's own outbox. **Absent is not nought** — an unsynced till is an unmigrated sale. */
  readonly edgeUnsyncedItems?: number;
  readonly deltaAppliedAt?: string;
  /** When a rollback was **performed**. A designed one leaves this absent, deliberately. */
  readonly rollbackDemonstratedAt?: string;
  readonly namedTeam?: readonly TeamMember[];
  readonly ownerGoBy?: string;
  readonly openAssessments?: number;
  /** MG-10: the ONE person named to reconcile daily (R-05), from the cloud's written terms. */
  readonly dailyReconcilerUserId?: string;
  /** MG-10: every day signature the cloud holds, and whether each still applies. */
  readonly parallelDaySignatures?: readonly DaySignatureView[];
  /** The twelve-domain witness figures (STEP-1 §4 item 5). */
  readonly verification?: WitnessView;
  /**
   * MG-11 (OB-288 P5): the backup judged against the owner's age limit by the box's own clock, and the owner's rollback
   * limits — head office's records, carried by the box. Absent → NOT KNOWN, which the cutover gate counts as failed.
   */
  readonly backup?: BackupStanding;
  readonly rollbackLimits?: RollbackLimits;
}

/**
 * Ports over the migration payload.
 *
 * **Not one of these is defaulted**, and that is the whole fix. The eight-check cutover gate has
 * always been handed booleans somebody typed; a `?? []` on any line below would put it straight
 * back, because an empty exception list reads as clean data and an empty totals list reads as a
 * reconciliation with nothing wrong.
 */
export function migrationPortsFromData(data: MigrationData | undefined, outbox: SyncOutbox = new SyncOutbox()): MigrationPorts {
  return {
    sources: () => data?.sources,
    exceptions: () => data?.exceptions,
    totals: () => data?.totals,
    parallelDays: () => data?.parallelDays,
    parallelDifferences: () => data?.parallelDifferences,
    exclusions: () => data?.exclusions,
    archive: () => data?.archive,
    edgeUnsyncedItems: () => data?.edgeUnsyncedItems,
    deltaAppliedAt: () => data?.deltaAppliedAt,
    rollbackDemonstratedAt: () => data?.rollbackDemonstratedAt,
    namedTeam: () => data?.namedTeam,
    ownerGoBy: () => data?.ownerGoBy,
    openAssessments: () => data?.openAssessments,
    daySignatures: () => data?.parallelDaySignatures,
    verification: () => data?.verification,
    // MG-11: NOT defaulted — absent stays not known, and the check fails.
    backup: () => data?.backup,
    rollbackLimits: () => data?.rollbackLimits,
    // A signature made on this page is committed here and queued (hard rule #1). The screen draws
    // the working copy, and the sync agent drains this to the cloud. A signature that lives only
    // in the tab is not a signature — which is exactly what the first version produced.
    outbox: () => outbox,
  };
}

/** A fault with the migration screen's own device storage, for the page to say (P-08). */
export let migrationStorageProblem: string | undefined;

/**
 * Open the migration screen's DURABLE device queue (2b-vi-c-4), keyed per store like the manager's and the buyer's: a
 * resolution or a signature made here is on the device before the screen says so, survives a reload, and is handed to the
 * store computer — which seals it for the person it verified and carries it to head office.
 */
export function openMigrationOutbox(storeId: string, storage?: DeviceStorage): SyncOutbox {
  const store = storage ?? (globalThis as { localStorage?: DeviceStorage }).localStorage;
  const onProblem = (why: string): void => { migrationStorageProblem = why; };
  return openDeviceOutbox(guardedStore(`sre.migration.outbox.${storeId}`, store, onProblem), onProblem);
}

/** What the migration screen calls to hand its decisions to the store computer. */
export interface MigrationRelay {
  syncNow(): Promise<{ readonly handed: number; readonly refused: number; readonly failed: number; readonly offline: boolean }>;
}

/**
 * The migration screen's leg of the shared sync path (2b-vi-c-4): the same cross-port call to the box's lane socket the
 * manager and buyer screens make, as the same ERP surface. `undefined` when no box is wired: the decisions stay saved on
 * this device, and nothing pretends to have been sent.
 */
export function openMigrationRelay(laneWriteBase: string | undefined, outbox: SyncOutbox): MigrationRelay | undefined {
  if (laneWriteBase === undefined) return undefined;
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return undefined;
  return {
    syncNow: async () => {
      const result = await drainToBox({ outbox, boxBase: laneWriteBase, source: 'manager', fetch: fetchFn });
      return { handed: result.handed, refused: result.refused, failed: result.failed, offline: result.offline };
    },
  };
}

/** OB-263: the evening check's browser kit (see `eveningCheckKit` on the window). */
export const EVENING_CHECK_KIT = Object.freeze({
  reports: OLD_ERP_REPORTS, dateOrders: DATE_ORDERS, maxBytes: OLD_ERP_FILE_MAX_BYTES,
  templateCsv: oldErpTemplateCsv, headerRowOf, headerKey, judgeMapping, columnValuesOf,
});

/** Build the migration screen, or `null` when the box was told nothing about a cutover. */
export function bootMigration(data: MigrationData | undefined, outbox: SyncOutbox = new SyncOutbox()): MigrationSession | null {
  if (data === undefined) return null;
  return createMigrationSession(
    {
      tenantId: data.storeId ?? 'tenant',
      // NOT defaulted. Signing a figure, deciding about the old data and rolling back all carry
      // the name of whoever did them.
      userId: data.userId === undefined ? null : data.userId,
      now: data.now ?? '1970-01-01T00:00:00.000Z',
      cutoverId: data.cutoverId ?? '',
      requiredCleanDays: data.requiredCleanDays ?? 0,
      // NOT defaulted. A separation of duties that cannot be checked is not a separation.
      loadOperator: data.loadOperator,
      cutoverAccepted: data.cutoverAccepted === true,
      ...(data.dailyReconcilerUserId === undefined ? {} : { dailyReconcilerUserId: data.dailyReconcilerUserId }),
    },
    migrationPortsFromData(data, outbox),
  );
}

/**
 * OB-31 (screen audit 31 Oct 2026) — a held quantity on an office page, as a person reads it. A kg / L product's grams and
 * millilitres read in kg and litres ("2.500 kg", the till's `quantityLabel`), never "2500 kg"; a count of items keeps the
 * words the pages already used ("10 EA").
 */
export function officeQuantityLabel(quantityMinor: number, uom: string): string {
  return minorPerUnitOf(uom) === 1 ? `${quantityMinor} ${uom}`.trim() : quantityLabel(quantityMinor, uom);
}

/** The browser global this bundle attaches to (typed without needing the DOM lib). */
interface ManagerWindow {
  /** OB-606: the shop's day for every page — today, this month, a shown date — at the shop's clock, never the device's. */
  sreShopDay?: ShopDay;
  /** D-051: the GST page's jobs and its month pickers (gst-jobs.ts). */
  sreGstJobs?: {
    readonly jobs: typeof GST_JOBS; readonly words: typeof GST_JOB_WORDS; readonly partsHiddenFor: typeof partsHiddenFor;
    readonly jobOf: typeof gstJobOf; readonly mmyyyyOf: typeof mmyyyyOf; readonly monthInputOf: typeof monthInputOf;
  };
  /** D-054: the store computer's longest gap between two pulls, in minutes. */
  sreStorePull?: { readonly maxMinutes: number };
  /** OB-31 (screen audit 31 Oct 2026): a held quantity as a person reads it — 2500 of a kg product is "2.500 kg", never "2500 kg". */
  sreQuantity?: { readonly label: typeof officeQuantityLabel };
  managerSession?: ManagerSession;
  managerData?: ManagerData;
  /** Round A (screen gap audit): Today's approvals and purchase-order counts, read live from head office as the signed-in person. */
  todayLive?: { readonly read: () => ReturnType<typeof readLiveCounts>; readonly figures: typeof todayLiveFigures; readonly overShort: typeof overShortStillOpen };
  /** OB-288 lane 2 · OB-327: this store computer's clock against head office's, and the bills marked while it was out. */
  boxClockView?: typeof boxClockView;
  /**
   * The store computer's own write address (M14-FR-04), injected by the edge screen-server only when
   * this box serves a lane socket. The manager's day close posts here — cross-port on 127.0.0.1, not
   * same-origin — because the box owns the real outbox and the authoritative close. Absent means no
   * box: the screen falls back to a local preview close that only touches this browser.
   */
  laneWriteBase?: string;
  /**
   * The manager screen's DURABLE device queue (SP-2a · F11): approvals decided here are written to it before
   * the screen says "decided", and it survives a reload. The shared device → box → cloud path drains it.
   */
  managerOutbox?: SyncOutbox;
  /** Hands the queue to the store computer and asks where each item has got to. Absent when no box is wired. */
  managerRelay?: ManagerRelay;
  /** Anything that went wrong with this device's own storage, for the shell to show (P-08). */
  managerStorageProblem?: string;
  buyingSession?: BuyingSession;
  buyingData?: BuyingData;
  /** What the box did not tell the buyer's screen, so the screen can say it rather than guess. */
  buyingGaps?: readonly BuyingGap[];
  /** The buyer screen's DURABLE device queue (SP-7a · F02): an invoice captured here is on it before the screen says "saved". */
  buyingOutbox?: SyncOutbox;
  /** Hands the buyer's queue to the store computer and asks where each invoice has got to. Absent when no box is wired. */
  buyingRelay?: BuyingRelay;
  buyingStorageProblem?: string;
  catalogueSession?: CatalogueSession;
  catalogueData?: CatalogueData;
  catalogueGaps?: readonly CatalogueGap[];
  /** OB-569: the cashier's name-price-barcode list (only on a trimmed payload). */
  catalogueCashierView?: CashierProductView;
  /** Round A: the prices already set, read from head office item by item (absent when the box sent them). */
  cataloguePrices?: CataloguePriceRelay;
  /** D-018: how many of each item we have, read once from head office for the Products list. */
  catalogueStock?: CatalogueStock;
  catalogueOutbox?: SyncOutbox;
  merchandisingSession?: MerchandisingSession;
  merchandisingData?: MerchandisingData;
  merchandisingGaps?: readonly MerchandisingGap[];
  /** SP-8c-ii: the merchandising screen's leg of the shared sync path — the SAME durable queue as the Floor indents screen. */
  merchandisingOutbox?: SyncOutbox;
  merchandisingRelay?: ManagerRelay;
  merchandisingStorageProblem?: string;
  /** SP-8c-ii: the "Products nobody can sell" screen — read-only, the list the till payload is built from. */
  unsellableData?: UnsellableData;
  unsellableSession?: UnsellableSession;
  reportingSession?: ReportingSession;
  /** Batch 20c · O2: head office, in the signed-in person's session — the Reports page asks it for the reports it works out. */
  reportingHeadOffice?: HeadOfficeHttp;
  reportingData?: ReportingData;
  /** U3 (OB-699): a figure's name in the reader's language, from the one table head office and the box name their figures from. */
  figureNameIn?: (lang: 'en' | 'ta', name: string) => string;
  serviceData?: ServiceData;
  serviceSession?: ServiceSession;
  expiryData?: ExpiryData;
  expirySession?: ExpirySession;
  financeData?: FinanceData;
  financeSession?: FinanceSession;
  gstReconciliationData?: GstReconciliationData;
  gstReconciliationSession?: GstReconciliationSession;
  /** Where a portal action (poll/verify) queues for the sync agent to drain — device-backed, survives a reload. */
  gstReconciliationOutbox?: SyncOutbox;
  categoryPolicyData?: CategoryPolicyData;
  categoryPolicySession?: CategoryPolicySession;
  essData?: EssData;
  essSession?: EssSession;
  /** The shell reads my rota + payslip live through this and re-presents them — self-scoped GETs, never writes. */
  essLive?: {
    refresh(): Promise<{ roster: EssRoster | null; payslip: EssPayslip | null } | null>;
    present(data: { roster: EssRoster | null; payslip: EssPayslip | null }): EssSession;
  };
  gstReturnsData?: GstReturnsData;
  gstReturnsSession?: GstReturnsSession;
  /** Where a governance action (approve/submit) queues for the sync agent — device-backed, survives a reload. */
  gstReturnsOutbox?: SyncOutbox;
  wasteData?: WasteData;
  wasteSession?: WasteReviewSession;
  writeOffCaptureData?: WriteOffCaptureData;
  writeOffCaptureSession?: WriteOffCaptureSession;
  /** The injected write path the screen posts a loss through — the raiser's own session, never a service token. */
  writeOffCapture?: {
    capturePort(): WriteOffCapturePort;
  };
  countsData?: CountsData;
  countsSession?: CountsReviewSession;
  dataQualityInboxData?: DataQualityInboxData;
  dataQualityInboxSession?: DataQualityInboxSession;
  /** The shell reads the live worklist through this and re-presents it — a GET read, never a write. */
  dataQualityInbox?: {
    refresh(): Promise<DataQualityWorklistData | null>;
    present(worklist: DataQualityWorklistData): DataQualityInboxSession;
  };
  operationsInboxData?: OperationsInboxData;
  operationsInboxSession?: OperationsInboxSession;
  /** The shell reads the live worklist through this and re-presents it — a GET read, never a write. */
  operationsInbox?: {
    refresh(): Promise<OperationsWorklistData | null>;
    present(worklist: OperationsWorklistData): OperationsInboxSession;
  };
  returnGovernanceData?: ReturnGovernanceData;
  /** WF-11: who is on the 'Returned goods to decide' screen (the box's word); the list and every decision are head office's. */
  heldReturnsData?: { readonly userId?: string; readonly permissions?: readonly string[] };
  /** The person the box named for that screen, or null — shown in the header, never used to decide. */
  heldReturnsWho?: string | null;
  returnGovernanceSession?: ReturnGovernanceSession;
  /** The shell reads the live refund exceptions through this and re-presents them — a GET read, never a write. */
  returnGovernance?: {
    refresh(): Promise<ReturnGovernanceExceptions | null>;
    present(exceptions: ReturnGovernanceExceptions): ReturnGovernanceSession;
  };
  lossPreventionInboxData?: LossPreventionInboxData;
  lossPreventionInboxSession?: LpInboxSession;
  /** The shell reads the live open-cases worklist through this and re-presents it — a GET read, never a write. */
  lossPreventionInbox?: {
    refresh(): Promise<LpWorklistData | null>;
    present(worklist: LpWorklistData): LpInboxSession;
  };
  /** Round 8: who is at the service desk / the assistant's drafts screen — identity only (see `viewerIdentity`). */
  serviceDeskData?: ViewerIdentity;
  aiDraftsData?: ViewerIdentity;
  /** Round 10: the Organisation and Delegation pages — thin clients; only who is looking and what they hold. */
  organisationData?: ViewerIdentity;
  delegationData?: ViewerIdentity;
  /** Round 12 (M23 · WF-18 · D10-FR-03/05): the Month-end page — who is looking, what they hold, and this month. */
  financeCloseData?: ViewerIdentity & { readonly period?: string };
  financeCloseSession?: FinanceCloseSession;
  /** The page's words and readings, from the same tested module (the page holds no rule of its own). */
  financeCloseKit?: typeof FINANCE_CLOSE_KIT;
  /** OB-567: closing and reopening a month, on the Month-end page only. */
  monthCloseSession?: MonthCloseSession;
  /** Round 12 (D06-FR-05): the competitor-price panel on the catalogue page, over head office's own routes. */
  competitorPriceSession?: CompetitorPriceSession;
  competitorPriceKit?: typeof COMPETITOR_PRICE_KIT;
  scaleRulesSession?: ScaleRulesSession;
  scaleRulesKit?: typeof SCALE_RULES_KIT;
  /** Round 12 (D03-FR-02 · WF-05): the Supplier bills page — a head-office page; who is looking, and its session. */
  supplierBillsData?: ViewerIdentity;
  supplierBillsSession?: SupplierBillsSession;
  /** Round 12 (WF-03 · D02-FR-01): the open-to-buy panel on the Buying page, over head office's budget routes. */
  buyingOpenToBuy?: OpenToBuySession;
  /** Round 12 (WF-08 · WF-07): the Count plans and Transfers pages — who is looking; every act is head office's. */
  countPlansData?: ViewerIdentity;
  countPlansSession?: CountPlansSession;
  transfersData?: ViewerIdentity;
  transfersSession?: TransfersSession;
  /** Round 12 (M35-FR-02/04 · WF-20): the incidents and recovery-drills page — who is looking; head office answers the rest. */
  incidentsData?: ViewerIdentity;
  incidents?: {
    readonly session: IncidentsSession;
    readonly words: typeof incidentsWords;
    readonly outcomeWords: typeof incidentsOutcomeWords;
    readonly summarise: typeof incidentsSummary;
  };
  /** Round 26 (OB-99 · OB-97 · OB-98): the Store computers page — who is looking; head office says what they may do. */
  storeComputersData?: ViewerIdentity;
  storeComputers?: {
    readonly session: StoreComputersSession;
    readonly words: typeof storeComputersWords;
    readonly outcomeWords: typeof storeComputersOutcomeWords;
    readonly summarise: typeof storeComputersSummary;
    readonly requestWords: typeof storeComputersRequestWords;
    readonly findingWords: typeof storeComputersFindingWords;
    readonly unusedWords: typeof storeComputersUnusedWords;
    readonly acknowledgeable: typeof storeComputersAcknowledgeable;
    /** R3 · P-08: a store computer's time zone against the shop's, in words. */
    readonly zoneWords: typeof storeComputersZoneWords;
  };
  /** OB-154 "A" (B6 · B7 · L2): the Weighing scales page — who is looking; head office re-checks every act. */
  scalesData?: ViewerIdentity;
  scales?: {
    readonly session: ScalesSession;
    readonly words: typeof scalesWords;
    readonly outcomeWords: typeof scalesOutcomeWords;
    readonly summarise: typeof scalesSummary;
    readonly stampWords: typeof scalesStampWords;
    readonly requestWords: typeof scalesRequestWords;
    readonly formOf: typeof scalesFormOf;
  };
  /** OB-154: the store-operations pages (food-safety checks, price mismatches, store tasks, my tasks, waste analytics) —
   *  who is looking; head office answers the rest. */
  storeOpsData?: ViewerIdentity;
  storeOps?: {
    readonly session: StoreOpsSession;
    readonly words: typeof storeOpsWords; readonly outcomeWords: typeof storeOpsOutcomeWords;
    readonly slotWords: typeof storeOpsSlotWords; readonly taskWords: typeof storeOpsTaskWords; readonly bandWords: typeof storeOpsBandWords;
    readonly surfaceWords: typeof storeOpsSurfaceWords; readonly kindWords: typeof storeOpsKindWords; readonly reasonWords: typeof storeOpsReasonWords;
    readonly splitToday: typeof storeOpsSplitToday; readonly rupees: typeof storeOpsRupees; readonly percent: typeof storeOpsPercent;
    readonly bands: typeof OB163_BANDS;
    /** OB-390: a new task's default deadline — the end of today, in the deadline field's shape. */
    readonly endOfTodayField: typeof storeOpsEndOfTodayField;
    /** Today in the shop's own zone — the waste-analytics window's default last day. */
    readonly todayAtShop: typeof storeOpsTodayAtShop;
  };
  /** R3 D-9: the Staff schedule page — who is looking; head office answers the rest. */
  scheduleData?: ViewerIdentity;
  // ── R4 Lane 3: the insight pages — who is looking; head office answers the rest ──
  customersData?: ViewerIdentity;
  customers?: { readonly session: CustomersSession; readonly words: typeof customersWords; readonly outcomeWords: typeof customersOutcomeWords };
  basketAffinityData?: ViewerIdentity;
  basketAffinity?: { readonly session: AffinitySession; readonly words: typeof affinityWords; readonly outcomeWords: typeof affinityOutcomeWords };
  demandEventsData?: ViewerIdentity;
  demandEvents?: { readonly session: EventsSession; readonly words: typeof eventsWords; readonly outcomeWords: typeof eventsOutcomeWords; readonly effectWords: typeof effectWords };
  morningBriefData?: ViewerIdentity;
  morningBrief?: { readonly session: BriefSession; readonly words: typeof briefWords; readonly outcomeWords: typeof briefOutcomeWords };
  // ── end R4 Lane 3 ──
  // OB-288 gates lane (QG-12): the Quality gates page — who is looking; head office answers the rest.
  gatesData?: ViewerIdentity;
  gates?: { readonly session: GatesSession; readonly words: typeof gatesWords; readonly outcomeWords: typeof gatesOutcomeWords; readonly stateView: typeof gateStateView; readonly noteView: typeof qg10NoteView; readonly qg01View: typeof qg01ReadingView; readonly qg11View: typeof qg11ReadingView; readonly outsideView: typeof outsideStandingView; readonly outsideKinds: typeof OUTSIDE_KINDS; readonly outsideTimings: typeof OUTSIDE_TIMINGS; readonly names: typeof GATE_NAMES; readonly releases: typeof GATE_RELEASES };
  // OB-288 lane 1 · P1: the Approval rules page — who is looking; head office answers the rest.
  approvalRulesData?: ViewerIdentity;
  // OB-288 P2: the Floor heat map page — who is looking; head office answers the rest.
  floorHeatMapData?: ViewerIdentity & { readonly storeId?: string };
  floorHeatMap?: {
    readonly session: HeatMapSession; readonly words: typeof heatMapWords; readonly outcomeWords: typeof heatMapOutcomeWords; readonly heatBand: typeof heatBand;
    readonly areaName: typeof areaName; readonly figureWords: typeof figureWords; readonly areaNotes: typeof areaNotes; readonly rupees: typeof heatRupees;
    /** Today in the shop's own zone — the reading window's default last day. */
    readonly todayAtShop: typeof heatMapTodayAtShop;
  };
  accessReviewData?: ViewerIdentity;
  accessReview?: { readonly session: AccessReviewSession; readonly words: typeof accessReviewWords; readonly outcomeWords: typeof accessReviewOutcomeWords; readonly whereWords: typeof accessWhereWords; readonly ordered: typeof accessOrdered };
  // OB-288 wave 3 (OB-329 · OB-295): the Loyalty page.
  // OB-288 wave 3 (M18-FR-04): the Order refunds page.
  orderRefundsData?: ViewerIdentity;
  orderRefunds?: { readonly session: OrderRefundsSession; readonly words: typeof orderRefundsWords; readonly outcomeWords: typeof orderRefundsOutcomeWords; readonly rupees: typeof orderRefundsRupees; readonly bases: typeof REFUND_BASES };
  loyaltyDeskData?: ViewerIdentity;
  campaignsData?: ViewerIdentity;
  campaigns?: { readonly session: CampaignsSession; readonly words: typeof campaignsWords; readonly outcomeWords: typeof campaignsOutcomeWords; readonly approved: typeof approvedTemplates; readonly segments: typeof CAMPAIGN_SEGMENTS; readonly channels: typeof CAMPAIGN_CHANNELS; readonly rupees: typeof loyaltyRupees };
  loyaltyDesk?: { readonly session: LoyaltyDeskSession; readonly words: typeof loyaltyDeskWords; readonly outcomeWords: typeof loyaltyDeskOutcomeWords; readonly rupees: typeof loyaltyRupees; readonly multiplierWords: typeof loyaltyMultiplierWords };
  // OB-288 P5 (OB-293): the Tally files page.
  tallyFilesData?: ViewerIdentity;
  tallyFiles?: { readonly session: TallyFilesSession; readonly words: typeof tallyFilesWords; readonly outcomeWords: typeof tallyFilesOutcomeWords; readonly rupees: typeof tallyRupees; readonly familyWords: typeof tallyFamilyWords };
  // OB-288 fulfilment & delivery: the Dispatch office page.
  dispatchData?: ViewerIdentity;
  dispatch?: { readonly session: DispatchSession; readonly words: typeof dispatchWords; readonly outcomeWords: typeof dispatchOutcomeWords; readonly rupees: typeof dispatchRupees; readonly flagWords: typeof dispatchFlagWords; readonly toleranceNote: typeof dispatchToleranceNote; readonly callRequestLine: typeof dispatchCallRequestLine };
  /** OB-352: the delivery desk's till jobs on the Dispatch page. */
  tillDeliveryDesk?: { readonly session: TillDeskSession; readonly words: typeof tillDeskWords; readonly outcomeWords: typeof tillDeskOutcomeWords };
  approvalRules?: {
    readonly session: ApprovalRulesSession; readonly words: typeof approvalRulesWords; readonly outcomeWords: typeof approvalRulesOutcomeWords;
    readonly limitWords: typeof approvalLimitWords; readonly waitWords: typeof approvalWaitWords; readonly limitsFromForm: typeof approvalLimitsFromForm;
    readonly paiseFromRupees: typeof approvalPaiseFromRupees; readonly kinds: typeof APPROVAL_LIMIT_KINDS; readonly limitKinds: typeof APPROVAL_MONEY_LIMIT_KINDS; readonly rolesShown: typeof APPROVAL_ROLES_SHOWN;
  };
  schedule?: { readonly session: ScheduleSession; readonly words: typeof scheduleWords; readonly outcomeWords: typeof scheduleOutcomeWords; readonly rupees: typeof scheduleRupees };
  // ── R4 Lane 4 — begin
  /** P3 (OB-288) M06-FR-02 / WF-03: the Requisitions and quotes page — who is looking; head office answers the rest. */
  requisitionsData?: ViewerIdentity;
  requisitions?: { readonly session: RequisitionsSession; readonly words: typeof requisitionsWords; readonly outcomeWords: typeof requisitionsOutcomeWords; readonly offerRows: typeof requisitionOfferRows; readonly rupees: typeof requisitionRupees; readonly lineText: typeof requisitionLineText };
  /** R4 D-10: the Supplier scorecard page — who is looking; head office answers the rest. */
  supplierScorecardData?: ViewerIdentity;
  supplierScorecard?: { readonly session: ScorecardSession; readonly words: typeof scorecardWords; readonly outcomeWords: typeof scorecardOutcomeWords; readonly ratingWords: typeof scorecardRatingWords; readonly figures: typeof SCORECARD_FIGURES; readonly signedRupees: typeof ppvSignedRupees; readonly costWords: typeof ppvCostWords; readonly receivedCostWords: typeof ppvReceivedCostWords; readonly notComparedWords: typeof ppvNotComparedWords };
  /** R4 D-21: the "Seen together" panel on the Investigations page (reads who is looking from the inbox's own payload). */
  lpCorrelation?: { readonly session: CorrelationSession; readonly words: typeof correlationWords; readonly outcomeWords: typeof correlationOutcomeWords; readonly rupees: typeof correlationRupees };
  /** R4 D-13: the Shelf compliance by bay page — who is looking; head office answers the rest. */
  planogramBaysData?: ViewerIdentity & { readonly storeId?: string };
  planogramBays?: { readonly session: BaysSession; readonly words: typeof baysWords; readonly outcomeWords: typeof baysOutcomeWords; readonly scoreWords: typeof bayScoreWords };
  // ── R4 Lane 4 — end
  substitutionExceptionInboxData?: SubstitutionExceptionInboxData;
  substitutionExceptionInboxSession?: SubExceptionInboxSession;
  /** The shell reads the live exceptions worklist through this and re-presents it — a GET read, never a write. */
  substitutionExceptionInbox?: {
    refresh(): Promise<SubExceptionWorklistData | null>;
    present(worklist: SubExceptionWorklistData): SubExceptionInboxSession;
  };
  documentTemplatesData?: DocumentTemplatesScreenData;
  documentTemplatesSession?: DocumentTemplatesSession;
  /** The shell reads the register and one kind's versions through these and re-presents them — GET reads, never a write. */
  documentTemplates?: {
    refresh(): Promise<TemplateRegisterData | null>;
    refreshKind(kind: string): Promise<TemplateKindData | null>;
    present(register: TemplateRegisterData | null, kind: TemplateKindData | null): DocumentTemplatesSession;
  };
  dayBookData?: DayBookScreenData;
  dayBookSession?: DayBookSession;
  /** The shell reads a trading day through this and re-presents it — a GET read, never a write. */
  dayBook?: {
    refresh(tradingDay: string): Promise<DayBookReadData | null>;
    present(data: DayBookReadData): DayBookSession;
  };
  /** M14-FR-04: the closed-day evidence pack on the day-book screen — live GET reads, never a write. */
  dayEvidenceSession?: DayEvidenceSession;
  rosteringData?: RosteringScreenData;
  rosteringSession?: RosteringSession;
  /** The shell reads the live roster worklist through this and re-presents it — GET reads, never a write. */
  rostering?: {
    refresh(): Promise<RosteringRead>;
    present(read: RosteringRead): RosteringSession;
  };
  checklistData?: ChecklistScreenData;
  checklistSession?: ChecklistSession;
  /** The shell reads the live checklist worklist through this and re-presents it — a GET read, never a write. */
  checklist?: {
    refresh(): Promise<ChecklistData | null>;
    present(worklist: ChecklistData): ChecklistSession;
  };
  productionData?: ProductionScreenData;
  productionSession?: ProductionSession;
  /** FUL-13: the production staff's task paths (record a run, print a label). */
  productionTasks?: ProductionTasksSession;
  productionTasksFor?: (worklist: ProductionData) => ProductionTasksSession | null;
  /** OB-288 lane 2: move this screen's saved production work to the store computer and learn where each piece is. */
  productionRelay?: ManagerRelay;
  /** The shell reads the live production board through this and re-presents it — a GET read, never a write. */
  production?: {
    refresh(): Promise<ProductionData | null>;
    present(worklist: ProductionData): ProductionSession;
  };
  facilitiesData?: FacilitiesScreenData;
  /** OB-288 LP/workforce package (M25-FR-04): the help page's data — the box's (or head office's) word; read by lpw-browser-wiring.ts. */
  helpData?: Record<string, unknown>;
  facilitiesSession?: FacilitiesSession;
  /** OB-288 lane 2: today's food-safety checks through the store computer, and their leg of the device → box path. */
  foodSafetyQueue?: FoodSafetyQueue;
  foodSafetyRelay?: ManagerRelay;
  foodSafetyWords?: typeof FOOD_SAFETY_COPY;
  qualityReleaseQueue?: QualityReleaseQueue;
  qualityReleaseRelay?: ManagerRelay;
  qualityReleaseWords?: typeof QUALITY_RELEASE_COPY;
  /** The shell reads the live overdue board through this and re-presents it — a GET read, never a write. */
  facilities?: {
    refresh(): Promise<FacilitiesData | null>;
    present(worklist: FacilitiesData): FacilitiesSession;
  };
  cashOfficeData?: CashOfficeData;
  cashOfficeSession?: CashOfficeSession;
  /** The shell reads the live over/short worklist through this and re-presents it — a GET read, never a write. */
  cashOffice?: {
    refresh(): Promise<OverShortRead>;
    present(worklist: CashOverShortData): CashOfficeSession;
    /** D-2: the session when head office's worklist could not be read — "Not known", with the box's own record. */
    unread(why: 'unreachable' | 'refused'): CashOfficeSession;
  };
  riskAcceptanceData?: RiskAcceptanceData;
  /** OB-288 integration follow-up: the Recalls and trace page served from the store box — who is looking, their permissions,
   *  and what this store's tills refuse now from the catalogue the box holds. recall-trace.js reads `recallTraceData`. */
  recallTraceData?: { readonly userId?: string; readonly permissions?: readonly string[]; readonly storeId?: string | null; readonly tillBlocks?: unknown };
  riskAcceptanceSession?: RiskAcceptanceSession;
  /** The shell reads the live blocked-gates worklist through this and re-presents it — a GET read, never a write. */
  riskAcceptance?: {
    refresh(): Promise<BlockedGatesData | null>;
    present(worklist: BlockedGatesData, acceptances?: AcceptanceState): RiskAcceptanceSession;
    /** OB-330: where acceptance stands (reviewer, signatures) — a GET; undefined when not known. */
    acceptances(): Promise<AcceptanceState | undefined>;
  };
  dayReopenData?: DayReopenScreenData;
  dayReopenSession?: DayReopenSession;
  /** The shell reads the live locked-day worklist through this and re-presents it — a GET read; the reopen
   *  action itself posts to the box (cross-port), never the cloud. */
  dayReopen?: {
    refresh(): Promise<DayReopenData | null>;
    present(worklist: DayReopenData): DayReopenSession;
  };
  stockHealthData?: StockHealthScreenData;
  stockHealthSession?: StockHealthSession;
  /** The shell reads the live stock-health figures through this and re-presents them — GET reads, never writes. */
  stockHealth?: {
    refresh(): Promise<StockHealthData | null>;
    present(snapshot: StockHealthData): StockHealthSession;
  };
  storedValueData?: StoredValueScreenData;
  storedValueSession?: StoredValueOversightSession;
  /** The shell reads the three stored-value oversight feeds through this and re-presents them — GETs, never
   *  writes: refresh() the store-wide velocity watch, reconcile() the liability vs a posted figure, lookup() one
   *  household's double-spends. Each returns the merged data (or null offline), which present() renders. */
  storedValue?: {
    refresh(): Promise<StoredValueOversightData | null>;
    reconcile(postedMinor: number): Promise<StoredValueOversightData | null>;
    lookup(ownerRef: string): Promise<StoredValueOversightData | null>;
    present(data: StoredValueOversightData): StoredValueOversightSession;
  };
  integrationHealthData?: IntegrationHealthScreenData;
  integrationHealthSession?: IntegrationHealthSession;
  /** The shell reads the live integration-health picture through this and re-presents it — a GET read, never a
   *  write: refresh() the adapter health picture, which present() renders. */
  integrationHealth?: {
    refresh(): Promise<IntegrationHealthData | null>;
    present(data: IntegrationHealthData): IntegrationHealthSession;
  };
  goodsReceiptData?: GoodsReceiptScreenData;
  goodsReceiptSession?: GoodsReceiptSession;
  suppliersData?: SuppliersScreenData;
  suppliersSession?: SuppliersSession;
  indentsData?: IndentsScreenData;
  indentsSession?: IndentsSession;
  indentsOutbox?: SyncOutbox;
  indentsRelay?: IndentsRelay;
  indentsStorageProblem?: string;
  /** The shell reads the live register through this and re-presents it over the SAME durable queue — a GET, never a write. */
  indents?: {
    refresh(): Promise<IndentsData | null>;
    present(snapshot: IndentsData): IndentsSession;
  };
  /** The shell reads the live supplier list through this and re-presents it — a GET read, never a write. */
  suppliers?: {
    refresh(): Promise<SuppliersData | null>;
    present(snapshot: SuppliersData): SuppliersSession;
  };
  /** The shell reads the live GRN list through this and re-presents it — a GET read, never a write. */
  goodsReceipt?: {
    refresh(): Promise<GoodsReceiptData | null>;
    present(snapshot: GoodsReceiptData): GoodsReceiptSession;
  };
  dataIoData?: DataIoData;
  dataIoSession?: DataIoSession;
  /** The shell reads the live export catalogue + log through this and re-presents it — GET reads, never writes. */
  dataIo?: {
    refresh(): Promise<DataIoLive | null>;
    present(live: DataIoLive): DataIoSession;
  };
  approvalsData?: ApprovalsData;
  approvalsSession?: ApprovalsSession;
  /** D-042: purchase orders waiting for their second person, on the Approvals page. */
  ordersToIssue?: OrdersToIssueSession;
  ordersToIssueWords?: typeof ORDERS_TO_ISSUE_WORDS;
  /** D-049: a supplier payment's supplier name and bill match results, read for the Approvals page. */
  paymentApprovalFacts?: PaymentFactsReader;
  /** The shell reads the live inbox through this and re-presents it — a GET read; decisions go through the session. */
  approvals?: {
    refresh(): Promise<ApprovalInboxView | null>;
    present(inbox: ApprovalInboxView): ApprovalsSession;
    /** D-014: read the items' names once; the next paint shows them. */
    loadNames?(): Promise<void>;
  };
  workforceInboxData?: WorkforceInboxData;
  workforceInboxSession?: WorkforceInboxSession;
  /** The shell reads the live worklist through this and re-presents it — a GET read, never a write. */
  workforceInbox?: {
    refresh(): Promise<WorkforceWorklistData | null>;
    present(worklist: WorkforceWorklistData): WorkforceInboxSession;
  };
  fleetData?: FleetData;
  fleetSession?: FleetSession;
  /** R10-A · OB-540: the Devices page's section on handheld work done on a withdrawn or too-old app version. */
  fleetVersionExceptions?: FleetVersionExceptionsPort;
  /** W6 · M33-FR-04: head office's fleet health, read through the store computer as this person. */
  fleetHealth?: FleetHealthPort;
  /** C1 · D-171: give a handheld its one-time enrolment code (the code lives in the page's memory only). */
  fleetEnrolment?: FleetEnrolmentPort;
  /** Where a device change (register/block/retire) queues for the sync agent — device-backed, survives a reload. */
  fleetOutbox?: SyncOutbox;
  productPublishReviewData?: ProductPublishReviewData;
  productPublishReviewSession?: ProductPublishReviewSession;
  /** The device-backed catalogue outbox the review screen reads and, on the deliver action, drains — the SAME
   *  queue the catalogue Save commits publishes to. */
  productPublishReviewOutbox?: SyncOutbox;
  payrollData?: PayrollData;
  payrollSession?: PayrollSession;
  payrollEssData?: PayrollEssData;
  payrollEssSession?: PayrollEssSession;
  /** The shell calls this after a successful MFA step to refresh the sensitive-action re-auth window. */
  payrollReauth?: () => void;
  /** OB-380: served by the store computer, the payroll pages read head office live and only read (payroll-live-session.ts). */
  payrollLive?: PayrollLiveKit;
  payrollEssLive?: PayrollLiveKit;
  adminData?: AdminData;
  adminSession?: AdminSession;
  peopleSession?: PeopleSession;
  outsideLoginsSession?: OutsideLoginsSession;
  setupData?: SetupData;
  /** OB-380: the store computer's live read of head office's setup (loadSetupLive). */
  setupLive?: { readonly load: () => Promise<SetupLiveLoad>; readonly words: typeof SETUP_LIVE_WORDS };
  setupSession?: SetupSession;
  setupEditing?: SetupEditingApi;
  /** OB-81: the till bill-number prefixes on the setup page (head office's `GET /v1/receipt-prefixes`). */
  receiptPrefixSession?: ReceiptPrefixSession;
  aiData?: AiData;
  aiSession?: AiSession;
  /** OB-288 lane 4 · P1: the AI control screen's view model over head office's live read, and who is looking. */
  aiControl?: {
    readonly view: typeof aiControlView; readonly pull: typeof pullRequest; readonly lift: typeof liftRequest; readonly decide: typeof decisionRequest; readonly withoutIt: typeof withoutIt;
    readonly enable: typeof enableRequest; readonly budget: typeof budgetRequest; readonly agentBudget: typeof agentBudgetRequest; readonly toAct: typeof toActWords;
  };
  aiViewer?: AiViewer;
  migrationData?: MigrationData;
  migrationSession?: MigrationSession;
  /** Hands the migration screen's decisions to the store computer (2b-vi-c-4). Absent when no box is wired. */
  migrationRelay?: MigrationRelay;
  migrationStorageProblem?: string;
  /**
   * OB-263: what the migration screen's evening check needs in the browser — our two templates, the file-size cap, and
   * the reading of a file's own header row for the one-time mapping. The same code the store computer reads files with;
   * the figures themselves are read and compared on the store computer.
   */
  eveningCheckKit?: typeof EVENING_CHECK_KIT;
  warehouseSupervisorData?: SupervisorData;
  warehouseSupervisorSession?: WarehouseSupervisorSession;
  /** Where the supervisor's approval decisions queue for sync — the view passes it to `decide`. */
  warehouseSupervisorOutbox?: SyncOutbox;
  /** The decision vocabulary, so the view can offer it and never invent a reason of its own. */
  managerReasons?: {
    readonly approved: readonly DecisionReasonCode[];
    readonly rejected: readonly DecisionReasonCode[];
  };
}

/** Why a register says nothing when the payload did not carry it. */
const NOT_CONNECTED = 'this screen has not received that list from the store yet';

/**
 * Ports over a last-synced payload.
 *
 * Each register is present only if the payload actually carried it. A missing key is **not** an
 * empty list: the two are different facts and the difference is what stops a day closing on a page
 * that was never told anything.
 */
export function portsFromData(data: ManagerData | undefined): ManagerPorts {
  if (data === undefined) return disconnectedPorts(NOT_CONNECTED);

  const register = (items: readonly RegisterItem[] | undefined): Register =>
    items === undefined ? notKnown(NOT_CONNECTED) : { known: true, items };
  const approvals = (): ApprovalRegister =>
    data.approvals === undefined ? notKnown(NOT_CONNECTED) : { known: true, requests: data.approvals };

  // Since SP-2b this screen values nothing: a count is captured blind and head office values and reconciles it
  // (F07/F11), so there is no product-value port here for a payload to fill with zeros.
  return {
    approvals,
    openExceptions: () => register(data.openExceptions),
    unsentItems: () => register(data.unsentItems),
    tasks: () => register(data.tasks),
    ...(data.pendingPayments === undefined ? {} : { pendingPayments: () => register(data.pendingPayments) }),
    ...(data.dayClose?.checklistOpen === undefined ? {} : { closingChecklist: () => register(data.dayClose?.checklistOpen) }),
  };
}

/**
 * The manager's day-close write to the STORE COMPUTER (M14-FR-04) — the one write this screen makes.
 *
 * It is a CROSS-PORT POST on 127.0.0.1, not same-origin: the box serves the manager screen on one
 * loopback port and listens for writes (the lane socket) on another. `laneWriteBase` names the lane;
 * the edge screen-server injects it only when this box actually serves one. The box owns the real
 * outbox and makes the authoritative close decision — this function carries the ask and reports back
 * exactly what the box decided, and turns a dropped link into a refusal-with-reason (P-08), never a
 * false "closed".
 *
 * `undefined` when no `laneWriteBase` was injected: there is no box to post to, so the manager session
 * is built without this port, `canCloseViaBox` is false, and the local preview close is used instead.
 */
export function openDayClosePort(
  laneWriteBase: string | undefined,
): ManagerPorts['requestDayClose'] {
  if (laneWriteBase === undefined) return undefined;
  return async ({ dayCloseId, closedBy, closerPin, carryForward }): Promise<BoxCloseOutcome> => {
    const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
    if (fetchFn === undefined) {
      return { closed: false, reason: 'this screen cannot reach the store computer from here — the day is not closed' };
    }
    try {
      const res = await fetchFn(`${laneWriteBase}/lane/day-close`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        // OB-259: the office sign-in travels with it — on the store PC the box closes only for the person signed in here.
        credentials: 'include',
        // The PIN goes to the store computer's PIN register and nowhere else (round 4 · ADR-0020).
        body: JSON.stringify({ dayCloseId, closedBy, ...(closerPin === undefined ? {} : { closerPin }), ...(carryForward === undefined ? {} : { carryForward }) }),
      });
      const body = (await res.json().catch(() => ({}))) as { closed?: boolean; tradingDay?: string; reason?: string; reasonTa?: string };
      if (res.status >= 200 && res.status < 300 && body.closed === true && typeof body.tradingDay === 'string') {
        return { closed: true, tradingDay: body.tradingDay };
      }
      // Anything else is the box declining to close — surface its own reason rather than a bare "no" (and its Tamil, when
      // the box said it in both languages — OB-259's office sign-in refusals do).
      return { closed: false, reason: body.reason ?? 'the store computer did not close the day', ...(typeof body.reasonTa === 'string' && body.reasonTa !== '' ? { reasonTa: body.reasonTa } : {}) };
    } catch {
      // A network/timeout is a lost link, not a lock. The day stays open and the screen says why.
      return { closed: false, reason: 'the store computer could not be reached — the day is not closed' };
    }
  };
}

/**
 * Build the manager's session from this store's configuration.
 *
 * Every value here is per-tenant (ADR-0003) — the trading-day cut-off, the approval limit, the
 * count threshold, the warehouse. The defaults let the shell run standalone; a deployment passes
 * the tenant's signed config pack.
 */
export function bootManager(config?: {
  storeId?: string;
  branchId?: string | null;
  tradingDay?: string;
  /** Where this store's trading day ends, as "HH:MM" local. */
  tradingDayCutoff?: string;
  managerId?: string;
  /** Maximum value this manager may approve, in minor units; null = unlimited. */
  approvalLimitMinor?: number | null;
  warehouseId?: string;
  data?: ManagerData;
  /** The box's lane write address (M14-FR-04). Present = the day close goes to the store computer. */
  laneWriteBase?: string;
  /**
   * The screen's durable device queue (SP-2a). Absent, one is opened on this device's storage under
   * `sre.manager.outbox.<storeId>` — a decision, receipt or count is then written to the device before the
   * screen calls it saved, and is still there after a reload (F11). Passed explicitly by the composition
   * root (so it can also hand the same queue to the relay) and by tests.
   */
  outbox?: SyncOutbox;
  /** The device storage to open that queue on when `outbox` is absent; defaults to this browser's `localStorage`. */
  storage?: DeviceStorage;
}): ManagerSession {
  // What the box served rides in `data` (Stage G slice 5c); an explicit config value still wins, so a test or a
  // standalone shell can name its own. Before this the served screen booted as user `manager` in branch
  // `store-1` with no limit whatever the pack said — a shared identity deciding §28 approvals (hard rule #4).
  const data = config?.data;
  // `??` would be wrong here and was: an explicit `null` means *company-wide*, and `null ?? 'store-1'`
  // quietly demoted a company-wide manager to one branch — where their own scope then blocked them
  // from deciding anything outside it. Only `undefined` means "not configured".
  const branchId = config?.branchId !== undefined ? config.branchId : data?.branchId !== undefined ? data.branchId : 'store-1';
  const limit = config?.approvalLimitMinor !== undefined ? config.approvalLimitMinor : data?.approvalLimitMinor;
  // Nobody named means nobody: no stand-in identity, and the session refuses every decision with the reason.
  const managerId = config?.managerId ?? data?.userId;
  const requestDayClose = openDayClosePort(config?.laneWriteBase);
  const storeId = config?.storeId ?? data?.storeId ?? 'store-1';
  return createManagerSession(
    {
      storeId,
      branchId,
      tradingDay: config?.tradingDay ?? data?.tradingDay ?? '1970-01-01',
      tradingDayRule: makeTradingDayRule(config?.tradingDayCutoff ?? data?.tradingDayCutoff ?? '00:00'),
      manager: managerId === undefined ? null : {
        userId: managerId,
        branchScope: branchId === null ? 'all' : [branchId],
        authorityLimit: limit === undefined || limit === null ? null : { minor: limit, currency: 'INR' },
      },
      currency: 'INR',
      warehouseId: config?.warehouseId ?? data?.warehouseId ?? 'store-1',
      // OB-172: read strictly — a section that is not a whole receiving checklist is the same as none (the form says so).
      ...((): { receivingChecklist?: ReceivingChecklistSetup } => {
        const setup = readReceivingChecklistSetup(data?.receivingChecklist);
        return setup === undefined ? {} : { receivingChecklist: setup };
      })(),
      // B4 · OB-504: read strictly — only a list of product ids counts as being told.
      ...(Array.isArray(data?.packedProductIds) ? { packedProductIds: (data.packedProductIds as unknown[]).filter((p): p is string => typeof p === 'string') } : {}),
      // Batch 20a · R7: read strictly — a product id with whole case sizes above 1; anything else is left out.
      ...readCasePacks(data?.casePacks),
      // Fix batch 4b · D-029: read strictly — what is not a whole delivery, name or id is left out, never guessed.
      ...readReceivingAids(data),
    },
    // The read registers come from the last-synced payload; the one WRITE port (day close) is added
    // only when this box serves a lane to post to. `??` on the whole port keeps a missing box honest.
    { ...portsFromData(config?.data), ...(requestDayClose === undefined ? {} : { requestDayClose }) },
    new Ledger(new InMemoryLedgerStore()),
    // The DURABLE device queue, never `new SyncOutbox()` (F11): what this screen decides, receives or counts is
    // on the device before the screen says so, and is still there after a reload or a restart of the browser.
    config?.outbox ?? openManagerOutbox(storeId, config?.storage),
  );
}

/** Fix batch 4b · D-029: the Receive form's open orders, item names and batch-tracked list, read strictly from the payload. */
export function readReceivingAids(data: ManagerData | undefined): Pick<ManagerConfig, 'openDeliveries' | 'deliveriesAsAt' | 'productNames' | 'batchTrackedProductIds'> {
  const out: { -readonly [K in 'openDeliveries' | 'deliveriesAsAt' | 'productNames' | 'batchTrackedProductIds']?: ManagerConfig[K] } = {};
  const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
  if (Array.isArray(data?.openDeliveries)) {
    const orders: OpenDelivery[] = [];
    for (const d of data.openDeliveries as unknown[]) {
      if (d === null || typeof d !== 'object') continue;
      const o = d as Record<string, unknown>;
      if (!isStr(o['poId']) || !isStr(o['number']) || !Array.isArray(o['due'])) continue;
      const due = (o['due'] as unknown[]).flatMap((l) => {
        if (l === null || typeof l !== 'object') return [];
        const r = l as Record<string, unknown>;
        return isStr(r['productId']) && Number.isInteger(r['dueMinor']) && (r['dueMinor'] as number) >= 0 ? [{ productId: r['productId'], dueMinor: r['dueMinor'] as number }] : [];
      });
      orders.push({
        poId: o['poId'], number: o['number'], supplierId: isStr(o['supplierId']) ? o['supplierId'] : '',
        ...(isStr(o['deliverToLocationId']) ? { deliverToLocationId: o['deliverToLocationId'] } : {}), // D-017
        ...(isStr(o['supplierName']) ? { supplierName: o['supplierName'] } : {}), // D-033
        due,
      });
    }
    out.openDeliveries = orders;
  }
  if (isStr(data?.deliveriesAsAt)) out.deliveriesAsAt = data.deliveriesAsAt;
  if (data?.productNames !== null && typeof data?.productNames === 'object') {
    out.productNames = Object.fromEntries(Object.entries(data.productNames as Record<string, unknown>).filter((e): e is [string, string] => isStr(e[1])));
  }
  if (Array.isArray(data?.batchTrackedProductIds)) out.batchTrackedProductIds = (data.batchTrackedProductIds as unknown[]).filter(isStr);
  return out;
}

/** The slice of a browser's storage the device queue needs, so a test can hand in a Map-backed one. */
export type DeviceStorage = { getItem(k: string): string | null; setItem(k: string, v: string): void };

/** The last problem the manager's device queue hit with this device's storage — shown, never silent (P-08). */
export let managerStorageProblem: string | undefined;

/**
 * Open the manager screen's durable device queue (SP-2a · F11), keyed per store so two stores' screens on one
 * browser never share a queue. Same mechanism as the handhelds' (`packages/sync/device-outbox`): written to the
 * device after every change, restored at boot, a storage fault reported rather than swallowed.
 */
export function openManagerOutbox(storeId: string, storage?: DeviceStorage): SyncOutbox {
  const store = storage ?? (globalThis as { localStorage?: DeviceStorage }).localStorage;
  const onProblem = (why: string): void => { managerStorageProblem = why; };
  return openDeviceOutbox(guardedStore(`sre.manager.outbox.${storeId}`, store, onProblem), onProblem);
}

/** What the shell calls to move this screen's saved work along and learn where it has got to. */
export interface ManagerRelay {
  /**
   * One pass of the shared device → store-computer leg: hand pending, relayable items to the box (accepted or
   * duplicate → handed; refused → a visible refusal; link down → kept, nothing lost), then ask the box where
   * the items it holds have got to (pending · posted · refused) and fold that into the session's decision list.
   */
  syncNow(): Promise<{ readonly handed: number; readonly refused: number; readonly failed: number; readonly offline: boolean }>;
}

/**
 * The manager screen's leg of the shared sync path (SP-2a). A CROSS-PORT call to the box's lane socket, like
 * the day close — the box owns the disk and the credential to head office; this screen owns only its device
 * queue. `undefined` when no box is wired: the queue still fills and survives, the screen says "saved here",
 * and nothing pretends to have been sent.
 */
export function openManagerRelay(
  laneWriteBase: string | undefined,
  session: ManagerSession,
  outbox: SyncOutbox,
): ManagerRelay | undefined {
  if (laneWriteBase === undefined) return undefined;
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return undefined;
  return {
    syncNow: async () => {
      const result = await drainToBox({ outbox, boxBase: laneWriteBase, source: 'manager', fetch: fetchFn });
      const statuses = await boxStatus({ boxBase: laneWriteBase, keys: session.handedKeys(), fetch: fetchFn });
      if (statuses !== undefined) session.noteBoxStatus(statuses);
      return { handed: result.handed, refused: result.refused, failed: result.failed, offline: result.offline };
    },
  };
}

/**
 * Something this screen was never told, named so it can be said on the page.
 *
 * Every one of these fails toward a **refusal** rather than a false all-clear — an unknown product
 * list rejects every line, an unknown order set makes every invoiced line look unordered, an
 * unknown invoice set makes the match refuse outright. That is the safe direction, and it is still
 * not good enough on its own: a buyer looking at "this was never ordered" cannot tell a supplier
 * who invoiced for goods nobody asked for from a box that was simply never sent the order. The
 * screen has to say which (P-08).
 */
export const BUYING_GAPS = Object.freeze([
  // PA-06 part 3b: nobody is signed in, so there is nobody to save an invoice or raise an order AS — never a stand-in.
  'who_is_buying',
  'what_this_shop_stocks',
  'what_was_ordered',
  'what_arrived',
  'which_invoices_are_already_saved',
] as const);
export type BuyingGap = (typeof BUYING_GAPS)[number];

/** The signed-in buyer the store computer named, or undefined when nobody is signed in. */
const buyerOf = (data: BuyingData | undefined): string | undefined =>
  typeof data?.buyerId === 'string' && data.buyerId.trim() !== '' ? data.buyerId : undefined;

/** Everything the buyer's screen was not given. Empty means it was told all of it. */
export function buyingGaps(data: BuyingData | undefined): readonly BuyingGap[] {
  const gaps: BuyingGap[] = [];
  if (buyerOf(data) === undefined) gaps.push('who_is_buying');
  if (data?.productIds === undefined) gaps.push('what_this_shop_stocks');
  if (data?.ordered === undefined) gaps.push('what_was_ordered');
  if (data?.received === undefined) gaps.push('what_arrived');
  if (data?.captured === undefined) gaps.push('which_invoices_are_already_saved');
  // No approver list any more (2b-vi-c-4): a bill is captured by the signed-in buyer alone, and the check is a second
  // person's own act at head office, so who may approve is not something this screen needs to be told.
  return gaps;
}

/**
 * Ports over what the buyer's screen was told.
 *
 * A purchase order this box has never heard of contributes **nothing** rather than an invented
 * empty order — and an empty ordered set against a real invoice would make the three-way match
 * compare an invoice with a delivery that did not happen. The buying session's own `match` already
 * refuses when no invoice has been captured; this must not undo that from the other side.
 *
 * The empty answers here are therefore load-bearing refusals, not tidy defaults, and every one of
 * them is reported by `buyingGaps` so the screen can name it.
 */
/**
 * The authenticated POST that PROPOSES a purchase order at head office (M06-FR-02, API-03). One call under the
 * buyer's OWN session (`credentials: 'same-origin'`, never a service token) to `POST /v1/purchase/orders/:poId`:
 * the cloud attributes the requisitioner to the authenticated caller and keeps the PO event-sourced. The PO id is
 * the idempotency key, so a re-click of "raise" for the same order collapses to one PO — never a duplicate order
 * to a supplier. The proposal carries no approver: issuing is a separate second-person §28 act (the `/approval`
 * route), never something this screen does. A 2xx carrying the proposed order is the saved proposal; any other
 * status is the cloud declining (surfaced, never a false "raised"); a dropped link is a lost link, not an order (P-08).
 */
export function openProposePurchaseOrderPort(): ProposePurchaseOrderPort {
  return {
    post: async ({ poId, supplierId, deliverToLocationId, lines }): Promise<ProposePurchaseOrderOutcome> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { proposed: false, reason: 'no connection to head office — the order was not raised' };
      try {
        const res = await fetchFn(`/v1/purchase/orders/${encodeURIComponent(poId)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': poId, accept: 'application/json' },
          credentials: 'same-origin',
          // The Money-shaped lines are exactly what the route reads ({ productId, orderedQty, unitCost: { minor, currency } });
          // the requisitioner is the authenticated caller, so no buyer name is sent, and no approver rides along.
          body: JSON.stringify({ supplierId, deliverToLocationId, lines }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          order?: { requisitionedBy?: string; totalMinor?: number; documentNumber?: string; budgetCheck?: { overBudget?: boolean; overByMinor?: number } };
          whatHappened?: string;
          error?: { whatHappened?: string };
        };
        if (
          res.status >= 200 && res.status < 300 &&
          body.order !== undefined &&
          typeof body.order.requisitionedBy === 'string' &&
          typeof body.order.totalMinor === 'number'
        ) {
          // WF-03 · OB-63 (round 12): head office's open-to-buy check rides on the order — passed on so the screen can say
          // an order over budget escalates to the owner (never decided here).
          const check = body.order.budgetCheck;
          return {
            proposed: true, requisitionedBy: body.order.requisitionedBy, totalMinor: body.order.totalMinor,
            // OB-847: the order's number, made by head office in the same save (PO/26-27/00001).
            ...(typeof body.order.documentNumber === 'string' ? { documentNumber: body.order.documentNumber } : {}),
            ...(check === undefined ? {} : { budget: { overBudget: check.overBudget === true, overByMinor: typeof check.overByMinor === 'number' ? check.overByMinor : 0 } }),
          };
        }
        // The kernel's refusal carries its words under `error` (e.g. OB-32's "supplier … is still waiting for finance").
        return { proposed: false, reason: body.error?.whatHappened ?? body.whatHappened ?? 'head office did not raise the order' };
      } catch {
        return { proposed: false, reason: 'no connection to head office — the order was not raised' };
      }
    },
  };
}

export function buyingPortsFromData(data: BuyingData | undefined, proposeOrder?: ProposePurchaseOrderPort): BuyingPorts {
  return {
    knownProductIds: () => data?.productIds ?? [],
    orderedLines: (poId) => data?.ordered?.[poId] ?? [],
    receivedLines: (poId) => data?.received?.[poId] ?? [],
    capturedLines: (invoiceId) => data?.captured?.[invoiceId] ?? [],
    productUom: (productId) => data?.productUoms?.[productId],
    // Only when a real cloud port was passed at mount: an offline box (or a test with none) keeps its
    // local compute and `canProposeToCloud` reads false, so the screen never offers to raise an order
    // it cannot actually send (P-01/P-08).
    ...(proposeOrder === undefined ? {} : { proposeOrder: () => proposeOrder }),
  };
}

/** The last problem the buyer's device queue hit with this device's storage — shown, never silent (P-08). */
export let buyingStorageProblem: string | undefined;

/**
 * Open the buyer screen's durable device queue (SP-7a · F02), keyed per store like the manager's. Same mechanism as the
 * handhelds' and the manager's (`packages/sync/device-outbox`): written to the device after every change, restored at
 * boot, a storage fault reported rather than swallowed.
 */
export function openBuyingOutbox(storeId: string, storage?: DeviceStorage): SyncOutbox {
  const store = storage ?? (globalThis as { localStorage?: DeviceStorage }).localStorage;
  const onProblem = (why: string): void => { buyingStorageProblem = why; };
  return openDeviceOutbox(guardedStore(`sre.buying.outbox.${storeId}`, store, onProblem), onProblem);
}

/** What the buyer's shell calls to move its saved invoices along and learn where each has got to (the manager relay's shape). */
export type BuyingRelay = ManagerRelay;

/**
 * The buyer screen's leg of the shared sync path (SP-7a): the same cross-port call to the box's lane socket the manager
 * screen makes, as the same ERP surface. `undefined` when no box is wired: the queue still fills and survives, the screen
 * says "saved on this device", and nothing pretends to have been sent.
 */
export function openBuyingRelay(laneWriteBase: string | undefined, session: BuyingSession, outbox: SyncOutbox): BuyingRelay | undefined {
  if (laneWriteBase === undefined) return undefined;
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return undefined;
  return {
    syncNow: async () => {
      const result = await drainToBox({ outbox, boxBase: laneWriteBase, source: 'manager', fetch: fetchFn });
      const statuses = await boxStatus({ boxBase: laneWriteBase, keys: session.handedKeys(), fetch: fetchFn });
      if (statuses !== undefined) session.noteBoxStatus(statuses);
      return { handed: result.handed, refused: result.refused, failed: result.failed, offline: result.offline };
    },
  };
}

/**
 * Build the buyer's session, or `null` when this box was told nothing about buying. The session writes its captures
 * to `outbox` — the DURABLE device queue (SP-7a · F02) — opened here per store when the caller passes none.
 */
export function bootBuying(data: BuyingData | undefined, proposeOrder?: ProposePurchaseOrderPort, outbox?: SyncOutbox): BuyingSession | null {
  if (data === undefined) return null;
  // PA-06 part 3b: no signed-in buyer, no session — an invoice is never saved, nor an order raised, under a stand-in name.
  const buyerId = buyerOf(data);
  if (buyerId === undefined) return null;
  return createBuyingSession(
    {
      tenantId: 'tenant',
      buyerId,
      currency: 'INR',
      // Defaults matching `threeWayMatch`'s own: no quantity tolerance, 1% on price, ₹1 immaterial.
      quantityToleranceBps: data.quantityToleranceBps ?? 0,
      priceToleranceBps: data.priceToleranceBps ?? 100,
      immaterialMinor: data.immaterialMinor ?? 100,
      ...(data.storeId === undefined ? {} : { storeId: data.storeId }),
    },
    buyingPortsFromData(data, proposeOrder),
    outbox ?? openBuyingOutbox(data.storeId ?? 'store-1'),
  );
}

/**
 * Something the product-and-pricing screen was never told.
 *
 * These do NOT all fail the same way, which is why each is named rather than rolled into one
 * "not connected" message:
 *
 *   • no departments and nothing can be **scored at all** — the screen says *not knowable*
 *     rather than 0%, because a zero would send somebody to fix a finished record;
 *   • no costs and no **margin** can be checked, so every price change needs an approver;
 *   • no barcodes and a clash cannot be spotted, so one scan could ring up two products.
 *
 * "Who may approve" is no longer a gap here (ADR-0024): head office's approval engine routes a request to whoever
 * holds the authority, so the screen needs no list of names — and must not have one to offer.
 */
export const CATALOGUE_GAPS = Object.freeze([
  'what_the_shop_sells',
  'what_each_department_needs',
  'what_things_cost',
  'the_prices_already_set',
  'which_barcodes_are_taken',
  'where_things_sit_on_the_shelves',
  'which_zones_to_collect_last',
] as const);
export type CatalogueGap = (typeof CATALOGUE_GAPS)[number];

/** Everything the product-and-pricing screen was not given. Empty means it was told all of it. */
export function catalogueGaps(data: CatalogueData | undefined, pricesRelayed = false): readonly CatalogueGap[] {
  const gaps: CatalogueGap[] = [];
  if (data?.products === undefined) gaps.push('what_the_shop_sells');
  if (data?.categories === undefined) gaps.push('what_each_department_needs');
  if (data?.costsMinor === undefined) gaps.push('what_things_cost');
  // Round A: with the price relay the prices already set are read from head office item by item, and each item says when
  // they could not be read — not a gap of the whole page.
  if (data?.priceEntries === undefined && !pricesRelayed) gaps.push('the_prices_already_set');
  if (data?.barcodes === undefined) gaps.push('which_barcodes_are_taken');
  if (data?.shelfLocations === undefined) gaps.push('where_things_sit_on_the_shelves');
  // Only worth saying once the shop HAS shelves. Asking a shop with no shelf map which zones it
  // collects last is asking about a walk that does not exist yet.
  else if (data.zoneOrder === undefined) gaps.push('which_zones_to_collect_last');
  return gaps;
}

/** Where one item's prices stand on the page: not asked yet, being read, read (or none set), or not readable and why. */
export type CataloguePriceState = 'not_loaded' | 'loading' | 'loaded' | 'none' | 'lost_link' | 'refused';

/**
 * Round A (screen gap audit, 31 Oct 2026): the prices already set, read from head office ITEM BY ITEM through the store
 * computer's relay (`GET /v1/prices/list/:productId/history`, in the person's own head-office session) — never carried in
 * the store pack, because each product keeps its own price stream and the full history is the largest thing the shop
 * keeps. Read only: nothing is changed by reading. A dropped link or a refusal is said for that item (P-08), and an item
 * that was never read is never shown as "no price set".
 */
export interface CataloguePriceRelay {
  state(productId: string): CataloguePriceState;
  /** Head office's own words when it refused, or the lost-link words — for the item the page is showing. */
  why(productId: string): string | undefined;
  /** Read this item's prices (once; a failed read may be asked again). Resolves with where it stands. */
  load(productId: string): Promise<CataloguePriceState>;
  /** Every price entry read so far, for the session's price port. */
  entries(): readonly PriceEntry[];
  /** D-022: forget what was read for this item, so the next `load` reads head office again (after a price is saved). */
  forget(productId: string): void;
}

export function openCataloguePriceRelay(fetchFn: typeof fetch | undefined = (globalThis as { fetch?: typeof fetch }).fetch): CataloguePriceRelay {
  const state = new Map<string, CataloguePriceState>();
  const reasons = new Map<string, string>();
  const read = new Map<string, readonly PriceEntry[]>();
  const pending = new Map<string, Promise<CataloguePriceState>>();
  const settle = (productId: string, to: CataloguePriceState, why?: string): CataloguePriceState => {
    state.set(productId, to);
    if (why === undefined) reasons.delete(productId); else reasons.set(productId, why);
    return to;
  };
  const lostLink = 'Head office cannot be reached from this store computer just now, so the prices already set for this item are not shown. Nothing was changed.';
  return {
    state: (productId) => state.get(productId) ?? 'not_loaded',
    why: (productId) => reasons.get(productId),
    entries: () => [...read.values()].flat(),
    forget: (productId) => {
      if (pending.has(productId)) return; // a read already on its way brings the newest record
      state.delete(productId); reasons.delete(productId); read.delete(productId);
    },
    load: (productId) => {
      const now = state.get(productId);
      if (now === 'loaded' || now === 'none') return Promise.resolve(now);
      const inFlight = pending.get(productId);
      if (inFlight !== undefined) return inFlight;
      state.set(productId, 'loading');
      const run = (async (): Promise<CataloguePriceState> => {
        if (fetchFn === undefined) return settle(productId, 'lost_link', lostLink);
        try {
          const res = await fetchFn(`/v1/prices/list/${encodeURIComponent(productId)}/history`, { method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' });
          if (res.status === 404) { read.set(productId, []); return settle(productId, 'none'); }
          if (res.status >= 200 && res.status < 300) {
            const body = (await res.json().catch(() => ({}))) as { entries?: unknown };
            const entries = Array.isArray(body.entries) ? (body.entries as PriceEntry[]).filter((e) => e !== null && typeof e === 'object' && e.productId === productId) : [];
            read.set(productId, entries);
            return settle(productId, entries.length === 0 ? 'none' : 'loaded');
          }
          const refusal = await refusalOf(res);
          return settle(productId, 'refused', refusal.whatHappened === '' ? 'Head office did not show the prices already set for this item.' : refusal.whatHappened);
        } catch {
          return settle(productId, 'lost_link', lostLink);
        } finally {
          pending.delete(productId);
        }
      })();
      pending.set(productId, run);
      return run;
    },
  };
}

/**
 * Ports over what the product-and-pricing screen was told.
 *
 * The empty answers here are load-bearing refusals rather than tidy defaults, and every one is
 * reported by `catalogueGaps` so the screen can name it. The cost port is the important one: it
 * answers **not known** rather than zero, because a cost of zero makes every price look like a
 * 100% margin and the floor check then passes, confidently and wrongly, at the moment a buyer is
 * relying on it.
 */
/**
 * The authenticated POST that records a promotion launch at head office (M05-FR-03/04, API-02). One
 * operator-authenticated call under their OWN session (`credentials: 'same-origin'`, never a service token) to
 * `POST /v1/promotions/:id/launch`: the cloud re-simulates the input and, for a margin-losing offer, checks the
 * `approvalId` it names — the caller's own request, approved by a different person who may approve prices, for
 * exactly this input (ADR-0024). No approver's name is ever sent. A 2xx `launched` is a launch; a refusal comes back
 * in head office's own words with its code (never a false "launched"); a dropped link is a lost link (P-08).
 */
export function openPromotionLaunchPort(): PromotionLaunchPort {
  const lostLink: PromotionLaunchOutcome = { launched: false, reason: 'no connection to head office — the offer was not launched', code: 'lost_link' };
  return {
    post: async (launch): Promise<PromotionLaunchOutcome> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return lostLink;
      const key = globalThis.crypto?.randomUUID?.() ?? `promotion-launch-${launch.input.promotionId}`;
      try {
        const res = await fetchFn(`/v1/promotions/${encodeURIComponent(launch.input.promotionId)}/launch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          // The simulation input (the cloud re-runs it) and, for a margin-losing offer, the approval it names — built
          // by the SAME function the approval's details come from, so what was approved is what is sent.
          body: JSON.stringify(promotionLaunchBody(launch)),
        });
        if (res.status >= 200 && res.status < 300) {
          const body = (await res.json().catch(() => ({}))) as { launched?: boolean; verdict?: string; approvedBy?: string | null };
          if (body.launched === true) return { launched: true, verdict: body.verdict ?? 'launched', approvedBy: body.approvedBy ?? null };
          return { launched: false, reason: 'head office did not launch the offer' };
        }
        // 422 (needs approval / the approval does not hold) or any other refusal — head office's own words and code.
        const refusal = await refusalOf(res);
        return { launched: false, reason: refusal.whatHappened === '' ? 'head office did not launch the offer' : refusal.whatHappened, code: refusal.code };
      } catch {
        return lostLink;
      }
    },
  };
}

/**
 * M05-FR-03/04 (re-audit 30 Oct 2026): the authenticated POST that records an offer's RULE at head office —
 * `POST /v1/promotions/:id/definition` under the operator's OWN session, on the store computer's origin. Head office's
 * answer (a draft recorded, or its refusal in its own words) is returned as said; a dropped link is a lost link (P-08).
 */
export function openPromotionDefinitionPort(): PromotionDefinitionPort {
  const http = headOfficeHttp();
  return { post: (promotionId, body) => http.post(`/v1/promotions/${encodeURIComponent(promotionId)}/definition`, body) };
}

/**
 * The authenticated POST that records a governed price change at head office (M05-FR-02, API-02). One
 * operator-authenticated call under their OWN session (`credentials: 'same-origin'`, never a service token) to
 * `POST /v1/prices/changes`: the cloud re-runs `checkPrice` over the figures (MRP ceiling, cost, margin floor) and,
 * for a below-cost/below-floor price, checks the `approvalId` it names — the caller's own request, approved by a
 * different person who holds `price.change.approve`, for exactly these figures (ADR-0024). No approver's name is
 * ever sent. A 2xx carrying a verdict is the recorded change; a refusal comes back in head office's own words with
 * its code (never a false "saved"); a dropped link is a lost link, not a change (P-08).
 */
export function openPriceChangePort(): PriceChangeCloudPort {
  const lostLink: PriceChangeCloudOutcome = { saved: false, reason: 'no connection to head office — the price was not changed', code: 'lost_link' };
  return {
    post: async ({ approvalId, ...figures }): Promise<PriceChangeCloudOutcome> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return lostLink;
      const key = globalThis.crypto?.randomUUID?.() ?? `price-change-${figures.productId}-${figures.priceMinor}`;
      try {
        const res = await fetchFn('/v1/prices/changes', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          // The raw figures the cloud re-runs the guard over and, when it needs one, the approval it names — built by
          // the SAME function the approval's details come from, so what was approved is exactly what is sent.
          body: JSON.stringify(priceChangeRequestBody(figures, approvalId)),
        });
        if (res.status >= 200 && res.status < 300) {
          const body = (await res.json().catch(() => ({}))) as { verdict?: string; approvedBy?: string | null; tills?: unknown };
          // OB-806 A: what happened at the tills, read strictly (null = head office did not say).
          if (typeof body.verdict === 'string') return { saved: true, verdict: body.verdict, approvedBy: body.approvedBy ?? null, tills: tillDeliveriesOf(body.tills) };
          return { saved: false, reason: 'head office did not change the price' };
        }
        // 422 (above MRP / below cost / below floor without a usable approval) or any other refusal — its own words.
        const refusal = await refusalOf(res);
        return { saved: false, reason: refusal.whatHappened === '' ? 'head office did not change the price' : refusal.whatHappened, code: refusal.code };
      } catch {
        return lostLink;
      }
    },
    // D-020: head office's OWN MRP for the day the price starts (the product master's, in force that day) — read live,
    // under the person's own session, never the store computer's till-pack copy. Read only; nothing is changed.
    readMrp: async (productId, storeId, on): Promise<HeadOfficeMrp> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { read: false, reason: 'no connection to head office' };
      try {
        const q = new URLSearchParams({ scope: 'store', scopeRef: storeId, on });
        const res = await fetchFn(`/v1/prices/list/${encodeURIComponent(productId)}/basis?${q}`, {
          method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
        });
        if (res.status < 200 || res.status >= 300) {
          const refusal = await refusalOf(res);
          return { read: false, reason: refusal.whatHappened === '' ? 'head office did not say the MRP' : refusal.whatHappened };
        }
        const body = (await res.json().catch(() => ({}))) as { mrpMinor?: unknown; mrpFrom?: unknown };
        if (body.mrpMinor === null) return { read: true, mrpMinor: null, from: null };
        if (typeof body.mrpMinor !== 'number' || !Number.isSafeInteger(body.mrpMinor) || body.mrpMinor <= 0) {
          return { read: false, reason: 'head office’s answer did not carry an MRP' };
        }
        return { read: true, mrpMinor: body.mrpMinor, from: typeof body.mrpFrom === 'string' ? body.mrpFrom : null };
      } catch {
        return { read: false, reason: 'no connection to head office' };
      }
    },
  };
}

/**
 * The authenticated POST that records a recall's start and closure at head office as a DURABLE,
 * CENTRAL record (M10-FR-04, API-04, hard rule #6). One operator-authenticated call under their OWN
 * session (`credentials: 'same-origin'`, never a service token) to `POST /v1/quality/recalls/:batchId`
 * (initiate) and `.../closure` (close): the cloud gates it on `quality.recall.initiate`, keeps the
 * lifecycle event-sourced and never deletes a closed record. A 2xx carrying the recall is the saved
 * record (initiate returns it on both a new 201 and an already-open 200); a 4xx is the cloud declining
 * (surfaced, never a false "done"); a dropped link is a lost link, not a recall (P-08).
 *
 * The recall BLOCK that stops the till travels on the signed pack and is a separate mechanism; this
 * is only the record.
 */
export function openRecallCloudPort(): RecallCloudPort {
  const send = async (path: string, body: unknown, lostLink: string): Promise<RecallCloudResult> => {
    const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
    if (fetchFn === undefined) return { recorded: false, reason: lostLink };
    const key = globalThis.crypto?.randomUUID?.() ?? `recall-${Date.now()}`;
    try {
      const res = await fetchFn(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      const parsed = (await res.json().catch(() => ({}))) as { recall?: unknown; alreadyOpen?: boolean; whatHappened?: string; error?: { code?: string; whatHappened?: string } };
      if (res.status >= 200 && res.status < 300 && parsed.recall !== undefined) {
        return { recorded: true, alreadyOpen: parsed.alreadyOpen === true };
      }
      // 400/403/409/422 or any other non-2xx — head office declined; surface exactly why it said no.
      const said = parsed.error?.whatHappened ?? parsed.whatHappened ?? 'head office did not record the recall';
      return parsed.error?.code === undefined ? { recorded: false, reason: said } : { recorded: false, reason: said, code: parsed.error.code };
    } catch {
      return { recorded: false, reason: lostLink };
    }
  };
  return {
    initiate: ({ batchId, reason }) =>
      send(`/v1/quality/recalls/${encodeURIComponent(batchId)}`, { reason },
        'no connection to head office — the recall was not recorded'),
    close: ({ batchId, evidenceRef }) =>
      send(`/v1/quality/recalls/${encodeURIComponent(batchId)}/closure`, { evidenceRef },
        'no connection to head office — the closure was not recorded'),
    // OB-383: withdraw a recall started by mistake (head office refuses by name once anyone was told or anything disposed of).
    withdraw: ({ batchId, reason, noCustomerPhoned }) =>
      send(`/v1/quality/recalls/${encodeURIComponent(batchId)}/withdrawal`, { reason, noCustomerPhoned },
        'no connection to head office — the withdrawal was not recorded'),
  };
}

/** Head office's approval engine as the catalogue screen uses it: ask (the caller is the maker) and read the inbox. */
export type CatalogueApprovalPorts = HeadOfficeApprovalPorts;

/** The live engine: the same POST and GET the import screen, the Approvals page and the finance screen use. */
export const CATALOGUE_APPROVALS: CatalogueApprovalPorts = HEAD_OFFICE_APPROVALS;

export function cataloguePortsFromData(data: CatalogueData | undefined, outbox?: SyncOutbox, launchPromotion?: PromotionLaunchPort, changePrice?: PriceChangeCloudPort, approvals?: CatalogueApprovalPorts, definePromotion?: PromotionDefinitionPort, priceRelay?: CataloguePriceRelay): CataloguePorts {
  const costOf = (productId: string): CostRegister => {
    const minor = data?.costsMinor?.[productId];
    if (minor === undefined) {
      return {
        known: false,
        why: `this screen has not been told what "${productId}" cost us, so its margin cannot be worked out`,
      };
    }
    return { known: true, cost: { minor, currency: 'INR' } };
  };

  // Built once and kept: `ShelfMap` accumulates assignments, so rebuilding it per call would
  // throw away anything assigned on this screen the moment the list was re-rendered.
  const locations = data?.shelfLocations;
  let map: ShelfMap | null = null;
  if (locations !== undefined) {
    map = new ShelfMap(data?.storeId ?? 'store-1', locations, [], data?.zoneOrder);
    for (const assignment of data?.shelfAssignments ?? []) {
      // One bad row must not take the whole map down: refusing everything would report every
      // product in the shop as unmapped, which reads as the shelf data having been lost.
      try {
        map.assign(assignment);
      } catch {
        continue;
      }
    }
  }

  return {
    categories: () => data?.categories ?? [],
    products: () => data?.products ?? [],
    // Round A: what the box was given, else what the relay has read from head office so far (item by item).
    priceEntries: () => data?.priceEntries ?? priceRelay?.entries() ?? [],
    costOf,
    barcodesInUse: () => data?.barcodes ?? [],
    promotions: () => data?.promotions ?? [],
    shelfMap: () => map,
    ...(outbox === undefined ? {} : { outbox: () => outbox }),
    ...(launchPromotion === undefined ? {} : { launchPromotion: () => launchPromotion }),
    ...(definePromotion === undefined ? {} : { definePromotion: () => definePromotion }),
    ...(changePrice === undefined ? {} : { changePrice: () => changePrice }),
    ...(approvals === undefined ? {} : { askApproval: approvals.askApproval, approvalInbox: approvals.approvalInbox }),
    // OB-512: replacing an MRP not yet in force goes to head office with its approval — only when connected to it.
    ...(approvals === undefined ? {} : { replaceMrp: () => openMrpReplacePort() }),
  };
}

/**
 * OB-512 — the authenticated POST that replaces an MRP not yet in force: the product's publish at head office under the
 * operator's OWN session, carrying `mrpReplacement { effectiveFrom, reason }` and the approval it names (built by the same
 * function the approval's details come from). A refusal comes back in head office's own words with its code; a dropped
 * link is a lost link, never a replacement (P-08).
 */
export function openMrpReplacePort(): MrpReplacePort {
  return {
    post: async (productId, body): Promise<MrpReplaceOutcome> => {
      const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
      if (fetchFn === undefined) return { saved: false, reason: 'no connection to head office — the MRP was not replaced', code: 'lost_link' };
      const key = globalThis.crypto?.randomUUID?.() ?? `mrp-replace-${productId}`;
      try {
        const res = await fetchFn(`/v1/catalogue/products/${encodeURIComponent(productId)}/publish`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': key, accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(body),
        });
        if (res.status >= 200 && res.status < 300) return { saved: true };
        const refusal = await refusalOf(res);
        return { saved: false, reason: refusal.whatHappened === '' ? 'head office did not replace the MRP' : refusal.whatHappened, code: refusal.code };
      } catch {
        return { saved: false, reason: 'no connection to head office — the MRP was not replaced', code: 'lost_link' };
      }
    },
  };
}

/** Build the product-and-pricing session, or `null` when this box was told nothing about it. The outbox, when
 *  given, is the durable queue the Save button commits a publish to; `approvals` is head office's maker-checker
 *  engine — without it nothing that needs a second person can be saved from this screen. */
export function bootCatalogue(data: CatalogueData | undefined, outbox?: SyncOutbox, launchPromotion?: PromotionLaunchPort, changePrice?: PriceChangeCloudPort, approvals?: CatalogueApprovalPorts, definePromotion?: PromotionDefinitionPort, priceRelay?: CataloguePriceRelay): CatalogueSession | null {
  if (data === undefined) return null;
  return createCatalogueSession(
    {
      tenantId: 'tenant',
      storeId: data.storeId ?? 'store-1',
      userId: data.userId ?? 'pricing',
      currency: 'INR',
      // No clock in here. A screen that read its own would price against the device's date, and a
      // till whose clock is a day out would then activate tomorrow's price today.
      today: data.today ?? '1970-01-01',
      marginFloorBps: data.marginFloorBps ?? 0,
      // OB-610: an offer's days are whole days in the shop's zone — the one the store computer served this page.
      timeZone: servedShopZone(),
    },
    cataloguePortsFromData(data, outbox, launchPromotion, changePrice, approvals, definePromotion, priceRelay),
  );
}

/**
 * Something the merchandising screen was never told.
 *
 * These do not fail the same way, which is why each is named:
 *
 *   • no shelf map and nothing can be counted at all — a count against a shelf that does not
 *     exist is a count nobody can act on;
 *   • no planogram and there is nothing to compare a shelf against;
 *   • no stockroom figures and every refill task would be a wish rather than an instruction;
 *   • no square footage and "sales per square foot" would be a made-up number that decides a
 *     layout.
 */
export const MERCHANDISING_GAPS = Object.freeze([
  'where_the_shelves_are',
  'what_should_be_on_each_shelf',
  'what_is_in_the_stockroom',
  'what_this_shop_carries',
  'how_big_each_part_of_the_floor_is',
  // SP-8c-ii: nobody is named at the screen, so no count can be put in anyone's name and none is saved.
  'who_is_counting',
] as const);
export type MerchandisingGap = (typeof MERCHANDISING_GAPS)[number];

/** Everything the merchandising screen was not given. Empty means it was told all of it. */
export function merchandisingGaps(data: MerchandisingData | undefined): readonly MerchandisingGap[] {
  const gaps: MerchandisingGap[] = [];
  if (data?.shelfLocations === undefined) gaps.push('where_the_shelves_are');
  if (data?.planogram === undefined || data.planogram === null) gaps.push('what_should_be_on_each_shelf');
  if (data?.backstock === undefined) gaps.push('what_is_in_the_stockroom');
  if (data?.assortment === undefined) gaps.push('what_this_shop_carries');
  if (data?.spaceAreas === undefined) gaps.push('how_big_each_part_of_the_floor_is');
  if (data?.userId === undefined || data.userId.trim() === '') gaps.push('who_is_counting');
  return gaps;
}

/**
 * Ports over what the merchandising screen was told.
 *
 * The empty answers are load-bearing refusals rather than tidy defaults, and each is named by
 * `merchandisingGaps`. The two that matter most: an absent planogram makes `check()` refuse
 * outright rather than report a clean shop, and an absent stockroom figure makes every refill a
 * task for stock that may not exist — so it is reported, never assumed.
 */
export function merchandisingPortsFromData(data: MerchandisingData | undefined): MerchandisingPorts {
  const storeId = data?.storeId ?? 'store-1';

  // Built once and kept, so anything assigned or counted on this screen survives a re-render.
  const locations = data?.shelfLocations;
  let map: ShelfMap | null = null;
  if (locations !== undefined) {
    map = new ShelfMap(storeId, locations, []);
    for (const assignment of data?.shelfAssignments ?? []) {
      try {
        map.assign(assignment);
      } catch {
        continue;
      }
    }
  }

  const assortment = new Assortment(storeId, data?.assortment ?? []);
  const asMoney = (source: Readonly<Record<string, number>> | undefined): Record<string, Money> => {
    const out: Record<string, Money> = {};
    for (const [key, minor] of Object.entries(source ?? {})) out[key] = { minor, currency: 'INR' };
    return out;
  };

  return {
    shelfMap: () => map,
    planogram: () => data?.planogram ?? null,
    shelfCounts: () => data?.shelfCounts ?? [],
    backstock: () => data?.backstock ?? {},
    assortment: () => assortment,
    soldProductIds: () => data?.soldProductIds ?? [],
    onHand: () => data?.onHand ?? {},
    spaceAreas: () => data?.spaceAreas ?? [],
    salesByArea: () => asMoney(data?.salesByAreaMinor),
    marginByArea: () => asMoney(data?.marginByAreaMinor),
    displayContracts: () => data?.displayContracts ?? [],
    fundingReceived: () => asMoney(data?.fundingReceivedMinor),
    stillOccupying: () => data?.stillOccupying ?? [],
  };
}

/** Build the merchandising session, or `null` when this box was told nothing about it. `device` (SP-8c-ii) is the durable
 *  queue, the box's words on it and the indent chain — absent, a count changes only the page and no indent can be raised. */
export function bootMerchandising(data: MerchandisingData | undefined, device: MerchandisingDevice = {}): MerchandisingSession | null {
  if (data === undefined) return null;
  return createMerchandisingSession(
    {
      tenantId: 'tenant',
      storeId: data.storeId ?? 'store-1',
      // Nobody named is nobody — never a stand-in: a count in a made-up name is one head office would only flag as unknown.
      userId: data.userId ?? '',
      currency: 'INR',
      today: data.today ?? '1970-01-01',
      // No clock in the screen. A device whose date is a day out would otherwise judge every count
      // as stale — or, worse, judge a three-day-old one as fresh.
      now: data.now ?? '1970-01-01T00:00:00.000Z',
      refillAtBp: data.refillAtBp ?? 5_000,
      countStaleAfterMinutes: data.countStaleAfterMinutes ?? 120,
      refillRole: data.refillRole ?? 'shelf-filler',
    },
    merchandisingPortsFromData(data),
    device,
  );
}

/** Build the "Products nobody can sell" session, or `null` when the box carried no catalogue (the shell shows the sample). */
export function bootUnsellable(data: UnsellableData | undefined): UnsellableSession | null {
  if (data === undefined) return null;
  return createUnsellableSession(data);
}

/** The Floor indents session as the merchandising screen reaches it (SP-8c-ii): raise ONE ask, read back what it saved. */
export function refillIndentPortOf(session: IndentsSession): RefillIndentPort {
  return {
    raise: (draft) => session.raise(draft),
    savedWork: () => session.savedWork(),
    canRequest: () => session.view('en').canRequest,
  };
}

/** Something that saved work on a shared queue and wants the store computer's word on it. */
export interface QueueListener {
  handedKeys(): readonly string[];
  noteBoxStatus(statuses: readonly BoxItemStatus[]): void;
}

/** One relay over one shared queue for several sessions (SP-8c-ii: the merchandising screen's counts AND the refill indents
 *  it raised through the Indents session, on the SAME queue): drain to the box, then ask after every handed key once and tell
 *  each session. `undefined` when no box is wired: the queue still fills and survives. */
export function openQueueRelay(laneWriteBase: string | undefined, outbox: SyncOutbox, listeners: readonly QueueListener[]): ManagerRelay | undefined {
  if (laneWriteBase === undefined) return undefined;
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (fetchFn === undefined) return undefined;
  return {
    syncNow: async () => {
      const result = await drainToBox({ outbox, boxBase: laneWriteBase, source: 'manager', fetch: fetchFn });
      const keys = [...new Set(listeners.flatMap((l) => l.handedKeys()))];
      const statuses = await boxStatus({ boxBase: laneWriteBase, keys, fetch: fetchFn });
      if (statuses !== undefined) for (const l of listeners) l.noteBoxStatus(statuses);
      return { handed: result.handed, refused: result.refused, failed: result.failed, offline: result.offline };
    },
  };
}

/**
 * Ports over what the reporting screen was told.
 *
 * **`records` defaults to nothing, and that is the honest default.** A screen handed no list of
 * what the shop records reports that it can run nothing at all and names every missing fact —
 * rather than offering every report and returning zeroes, which is the one outcome this whole
 * surface exists to prevent.
 *
 * The access control is built from the shop's own roles. Absent, it is an empty controller, which
 * is default-deny: no export leaves a box that has not been told who is allowed to take one.
 */
export function reportingPortsFromData(data: ReportingData | undefined): ReportingPorts {
  const access = new AccessControl(data?.roles ?? [], data?.roleAssignments ?? []);
  return {
    access: () => access,
    records: () => data?.records ?? [],
    sales: () => data?.sales ?? [],
    lastSyncedAt: () => data?.lastSyncedAt ?? null,
    unsentCount: () => data?.unsentCount ?? 0,
    exceptions: () => data?.exceptions ?? [],
    // Absent means NOT KNOWN, and not-known must not read as "the rules were checked and nothing
    // was wrong". Zero exceptions with no rules is a shop nobody is watching.
    exceptionRulesKnown: () => data?.exceptionRulesKnown === true,
    // Only the days the box genuinely holds. Absent is absent: a comparison against a day that is
    // not there would report the shop as having doubled overnight against a nought nobody put in.
    dayTotals: () => data?.dayTotals ?? [],
    unitsByCategory: () => data?.unitsByCategory ?? {},
    unitsWithNoCategory: () => data?.unitsWithNoCategory ?? 0,
    // NOT defaulted to `{}`. An empty name map and no name map read the same to a lookup, but the
    // report needs to know the difference: with no map it shows department ids and says so.
    categoryNames: () => data?.categoryNames,
    salesByCategory: () => data?.salesByCategory,
    period: () => data?.period,
    salesByItem: () => data?.salesByItem,
    exceptionsNotKnown: () => data?.exceptionsNotKnown,
  };
}

/** Build the reporting session, or `null` when this box was told nothing about reporting. */
export function bootReporting(data: ReportingData | undefined): ReportingSession | null {
  if (data === undefined) return null;
  return createReportingSession(
    {
      tenantId: 'tenant',
      storeId: data.storeId ?? 'store-1',
      // NOT defaulted. A made-up id would go into the audit record of every file written out,
      // and that record is the only evidence afterwards of who took the data. Absent means the
      // export refuses and says so, rather than denying under a name nobody holds.
      userId: data.userId === undefined ? null : data.userId,
      currency: 'INR',
      // No clock in the screen. A number is judged fresh or stale against the SHOP's clock, and a
      // device an hour out would quietly relabel a stale figure as live.
      now: data.now ?? '1970-01-01T00:00:00.000Z',
      laggingAfterMinutes: data.laggingAfterMinutes ?? 5,
      staleAfterMinutes: data.staleAfterMinutes ?? 60,
      branchId: data.branchId === undefined ? null : data.branchId,
      // The SHOP's day, worked out by the box against its own cutoff. Slicing on the calendar date
      // here would move a sale rung at half past midnight into the wrong day.
      tradingDay: data.tradingDay ?? '',
      // OB-639: the shop's zone as the store computer served it — "Sales by hour" is on the shop's clock.
      timeZone: servedShopZone(),
    },
    reportingPortsFromData(data),
  );
}

// In the browser `globalThis.window` IS the window, so this needs no DOM types.
const browserWindow = (globalThis as { window?: ManagerWindow }).window;
if (browserWindow !== undefined) {
  // OB-606: one shop's day for every page in this bundle (each page's own script reads its dates from it).
  browserWindow.sreShopDay = shopDay();
  // D-051 (fix batch 5): the GST page by job, and its month pickers read as head office's MMYYYY.
  browserWindow.sreGstJobs = Object.freeze({ jobs: GST_JOBS, words: GST_JOB_WORDS, partsHiddenFor, jobOf: gstJobOf, mmyyyyOf, monthInputOf });
  // D-054: how soon a store computer that is online takes a pack just sent — the store computer's own loop timing.
  browserWindow.sreStorePull = Object.freeze({ maxMinutes: storePullMaxMinutes() });
  // OB-31: one way to word a held quantity on the office pages (the till's `quantityLabel` for kg / L).
  browserWindow.sreQuantity = Object.freeze({ label: officeQuantityLabel });
  // UI-3: the one chart drawing (inline SVG, no library, no network) as `window.sreCharts` — design system §4.3.
  attachCharts(browserWindow);
  // The day close (M14-FR-04) reaches the store computer when the box injected its lane address;
  // without it the manager screen falls back to a local preview close that only touches this browser.
  // The manager's DURABLE device queue (SP-2a · F11): opened here so the session writes into it and the relay
  // drains the same one. Per store, on this device's storage; a storage fault is surfaced for the shell to show.
  const managerOutbox = openManagerOutbox(browserWindow.managerData?.storeId ?? 'store-1');
  browserWindow.managerOutbox = managerOutbox;
  browserWindow.boxClockView = boxClockView;
  browserWindow.managerSession = bootManager({
    data: browserWindow.managerData,
    laneWriteBase: browserWindow.laneWriteBase,
    outbox: managerOutbox,
  });
  // The shared device → store-computer leg. Present only when the box told this screen where its socket is.
  const managerRelay = openManagerRelay(browserWindow.laneWriteBase, browserWindow.managerSession, managerOutbox);
  if (managerRelay !== undefined) browserWindow.managerRelay = managerRelay;
  if (managerStorageProblem !== undefined) browserWindow.managerStorageProblem = managerStorageProblem;
  // Batch 20e · R6 (M07-FR-04 · OB-906): the photos and scans Receive keeps with a delivery — on their OWN device queue (a file
  // that cannot be kept never touches the saved delivery), each file's bytes dropped from this device once the store computer
  // holds it, handed over one file at a time on the same door as the rest of this screen's work.
  {
    const store = (globalThis as { localStorage?: DeviceStorage }).localStorage;
    let attachmentStorageProblem: string | undefined;
    const attachmentOutbox = openDeviceOutbox(contentDroppedOnceHanded(guardedStore(`sre.receipt-attachments.outbox.${browserWindow.managerData?.storeId ?? 'store-1'}`, store, (why) => { attachmentStorageProblem = why; })), (why) => { attachmentStorageProblem = why; });
    const queue = new ReceiptAttachmentQueue(attachmentOutbox, { now: () => new Date().toISOString(), source: 'manager-screen' });
    const relay = openAttachmentRelay({ boxBase: browserWindow.laneWriteBase, outbox: attachmentOutbox, queue, source: 'manager' });
    (browserWindow as unknown as { receiptAttachments?: unknown }).receiptAttachments = Object.freeze({
      queue, relay, read: readPickedFile, newId: newAttachmentId, word: attachmentWord, kinds: attachmentKindChoices, maxPerReceipt: MAX_ATTACHMENTS_PER_RECEIPT,
      attachedBy: browserWindow.managerData?.userId ?? null, storageProblem: () => attachmentStorageProblem,
    });
  }
  // Round A: Today also counts what waits for this person at head office and head office's open orders — in their own
  // session, read only; offline the store computer's figures stay and the tiles say head office was not reached.
  // D-010: who is looking and what they hold (the store computer fills both for the person signed in), so an order waiting
  // for its second person counts as theirs to clear only when they may issue it and did not raise it.
  const todayViewer = { userId: browserWindow.managerData?.userId ?? null, permissions: browserWindow.managerData?.permissions ?? null };
  browserWindow.todayLive = Object.freeze({ read: () => readLiveCounts((globalThis as { fetch?: typeof fetch }).fetch, todayViewer), figures: todayLiveFigures, overShort: overShortStillOpen });
  // The buyer's shell shares this bundle: one build, two screens, and each boots only what it was
  // given. A shell that was told nothing gets `undefined` and says so rather than showing zeros.
  // The buyer's DURABLE device queue (SP-7a · F02): opened per store so the session writes into it and the relay drains
  // the same one; an invoice captured here is on the device before the screen says "saved", and survives a reload.
  const buyingOutbox = browserWindow.buyingData === undefined ? undefined : openBuyingOutbox(browserWindow.buyingData.storeId ?? 'store-1');
  const buying = bootBuying(browserWindow.buyingData, openProposePurchaseOrderPort(), buyingOutbox);
  // Told about buying but nobody signed in: the screen still says what it was not told — first, who is buying.
  if (browserWindow.buyingData !== undefined) browserWindow.buyingGaps = buyingGaps(browserWindow.buyingData);
  if (buying !== null && buyingOutbox !== undefined) {
    browserWindow.buyingSession = buying;
    browserWindow.buyingGaps = buyingGaps(browserWindow.buyingData);
    browserWindow.buyingOutbox = buyingOutbox;
    const buyingRelay = openBuyingRelay(browserWindow.laneWriteBase, buying, buyingOutbox);
    if (buyingRelay !== undefined) browserWindow.buyingRelay = buyingRelay;
    if (buyingStorageProblem !== undefined) browserWindow.buyingStorageProblem = buyingStorageProblem;
  }
  // The product publish this screen commits queues in a DEVICE-backed outbox, so a Save made while the link is
  // down survives the operator closing and reopening the tab before it syncs (P-01, §31).
  const catalogueOutbox = browserWindow.catalogueOutbox ?? openCatalogueOutbox();
  // The product publish rides the offline outbox; the promotion LAUNCH (M05-FR-03/04) and the price CHANGE
  // (M05-FR-02) are online governed actions that POST to head office on an explicit click — the cloud re-runs
  // the guard (re-simulate / re-check the MRP+cost+floor). One that needs a second person is ASKED for on head
  // office's approval engine and sent naming the approval (ADR-0024) — never a typed approver.
  // Round A: a box that sent no prices (head office's store setup never carries them) has them read item by item.
  const priceRelay = browserWindow.catalogueData !== undefined && browserWindow.catalogueData.priceEntries === undefined ? openCataloguePriceRelay() : undefined;
  // OB-569: a viewer without the right to see costs and suppliers (the cashier) was sent name, price and barcode only. Their
  // list is its own view (`catalogue-cashier-view.ts`); the full session is given no product records to judge as masters.
  const cashierOnly = browserWindow.catalogueData?.productFields === NAME_PRICE_BARCODE;
  if (cashierOnly && browserWindow.catalogueData !== undefined) browserWindow.catalogueCashierView = createCashierProductView(browserWindow.catalogueData, priceRelay);
  const catalogueData = cashierOnly && browserWindow.catalogueData !== undefined ? { ...browserWindow.catalogueData, products: [] } : browserWindow.catalogueData;
  const catalogue = bootCatalogue(catalogueData, catalogueOutbox, openPromotionLaunchPort(), openPriceChangePort(), CATALOGUE_APPROVALS, openPromotionDefinitionPort(), priceRelay);
  if (catalogue !== null) {
    browserWindow.catalogueSession = catalogue;
    browserWindow.catalogueGaps = catalogueGaps(browserWindow.catalogueData, priceRelay !== undefined);
    if (priceRelay !== undefined) browserWindow.cataloguePrices = priceRelay;
    // D-018: the full Products list (not the cashier's) shows on-hand per row; read once, when the list first paints.
    if (!cashierOnly) browserWindow.catalogueStock = openCatalogueStock();
    browserWindow.catalogueOutbox = catalogueOutbox;
  }
  // The merchandising screen (SP-8c-ii · F08 · §31): its count and its refill indent go onto the SAME durable device queue
  // the Floor indents screen uses for this store, so one relay carries both to the box and "posted" is the box's word for
  // either. The refill indent is raised through the Indents screen's own session — the same record the floor raises by hand.
  const merchandisingData = browserWindow.merchandisingData;
  if (merchandisingData !== undefined) {
    const merchandisingOutbox = openIndentsOutbox(merchandisingData.storeId ?? 'store-1');
    const merchandisingBoxWords: IndentBoxWords = new Map();
    const refillIndents = merchandisingData.indents === undefined ? null : bootIndents(merchandisingData.indents, merchandisingOutbox, undefined, undefined, merchandisingBoxWords);
    const merchandising = bootMerchandising(merchandisingData, {
      outbox: merchandisingOutbox, boxWords: merchandisingBoxWords,
      ...(refillIndents === null ? {} : { indents: refillIndentPortOf(refillIndents) }),
      // M04-FR-01 (re-audit 30 Oct 2026): a range drop goes to head office's own assortment route on this origin, as the
      // signed-in person — "taken out" is head office's word, never this page's.
      headOffice: headOfficeHttp(),
    });
    if (merchandising !== null) {
      browserWindow.merchandisingSession = merchandising;
      browserWindow.merchandisingGaps = merchandisingGaps(merchandisingData);
      browserWindow.merchandisingOutbox = merchandisingOutbox;
      const merchandisingRelay = openQueueRelay(browserWindow.laneWriteBase, merchandisingOutbox, refillIndents === null ? [merchandising] : [merchandising, refillIndents]);
      if (merchandisingRelay !== undefined) browserWindow.merchandisingRelay = merchandisingRelay;
      if (indentsStorageProblem !== undefined) browserWindow.merchandisingStorageProblem = indentsStorageProblem;
    }
  }
  // The "Products nobody can sell" screen (SP-8c-ii · P-08): read-only, from the list the box builds the till's catalogue with.
  const unsellable = bootUnsellable(browserWindow.unsellableData);
  if (unsellable !== null) browserWindow.unsellableSession = unsellable;
  const reporting = bootReporting(browserWindow.reportingData);
  if (reporting !== null) { browserWindow.reportingSession = reporting; browserWindow.reportingHeadOffice = headOfficeHttp(); }
  browserWindow.figureNameIn = figureNameIn;
  const service = bootService(browserWindow.serviceData);
  if (service !== null) browserWindow.serviceSession = service;
  const expiry = bootExpiry(browserWindow.expiryData);
  if (expiry !== null) browserWindow.expirySession = expiry;
  // The month's close and reopen go to head office (ADR-0024 · M23-FR-04): asked for, approved by someone who may sign
  // a month on their own Approvals page, and done naming that approval — never on a typed name.
  const finance = bootFinance(browserWindow.financeData, FINANCE_HEAD_OFFICE);
  if (finance !== null) browserWindow.financeSession = finance;
  // The portal actions this screen commits queue in a DEVICE-backed outbox, so a poll/verify requested while
  // the link is down survives the operator closing and reopening the tab before it syncs (P-01, §31). A device
  // with no usable storage degrades to in-memory rather than failing — and says so, never silently.
  const gstReconciliationOutbox = browserWindow.gstReconciliationOutbox ?? openGstReconciliationOutbox();
  const gstReconciliation = bootGstReconciliation(browserWindow.gstReconciliationData, gstReconciliationOutbox);
  if (gstReconciliation !== null) {
    browserWindow.gstReconciliationSession = gstReconciliation;
    browserWindow.gstReconciliationOutbox = gstReconciliationOutbox;
  }
  const categoryPolicy = bootCategoryPolicy(browserWindow.categoryPolicyData);
  if (categoryPolicy !== null) browserWindow.categoryPolicySession = categoryPolicy;
  // W5 (route audit rows 164–167): the GSTR-1 maker-checker goes straight to head office under the person's own session
  // (§31 "finance — generally online; no unsafe stale approval"). The old browser queue is only read, to say how many
  // requests an earlier version left unsent there.
  if (browserWindow.gstReturnsData !== undefined) {
    const gstReturnsOutbox = browserWindow.gstReturnsOutbox ?? openGstReturnsOutbox();
    const fetchFn = (globalThis as { fetch?: typeof globalThis.fetch }).fetch;
    const gstReturns = bootGstReturns(browserWindow.gstReturnsData, fetchFn === undefined ? undefined : headOfficeOverFetch(fetchFn.bind(globalThis)), gstReturnsOutbox);
    if (gstReturns !== null) {
      browserWindow.gstReturnsSession = gstReturns;
      browserWindow.gstReturnsOutbox = gstReturnsOutbox;
    }
  }
  const waste = bootWaste(browserWindow.wasteData);
  if (waste !== null) browserWindow.wasteSession = waste;
  // The shop-floor write-off CAPTURE screen (M28-FR-01 · §28): boots from the box's policy (who + what they
  // hold + the material-loss threshold). The one write is a HUMAN record in the raiser's own name — never on
  // load, only on an explicit click — posted to the governed write-off route under the operator's own session;
  // the server sources the threshold, enforces evidence + a separate §28 approver, and records the loss in the
  // caller's own name, none of which the screen fabricates. No AI records a loss (hard rule #5).
  const writeOffCaptureData = browserWindow.writeOffCaptureData;
  const writeOffCapturePort = openWriteOffCapturePort();
  const writeOffCapture = bootWriteOffCapture(writeOffCaptureData, writeOffCapturePort, HEAD_OFFICE_APPROVALS, readLossValueFromHeadOffice);
  if (writeOffCapture !== null) {
    browserWindow.writeOffCaptureSession = writeOffCapture;
    browserWindow.writeOffCapture = { capturePort: () => writeOffCapturePort };
  }
  const counts = bootCounts(browserWindow.countsData);
  if (counts !== null) browserWindow.countsSession = counts;
  // The Data Quality inbox (A08): boots from the box's policy (who + what they hold), then the shell refreshes
  // the worklist with a live GET (read-only). Offline it shows its sample stand-in and says so. Read-only —
  // nothing here changes a product; the dismiss action is the follow-up increment.
  const dataQualityData = browserWindow.dataQualityInboxData;
  const dataQualityDismissPort = openDataQualityDismissPort();
  const dataQualityInbox = bootDataQualityInbox(dataQualityData, undefined, dataQualityDismissPort);
  if (dataQualityInbox !== null) {
    browserWindow.dataQualityInboxSession = dataQualityInbox;
    browserWindow.dataQualityInbox = {
      refresh: fetchDataQualityWorklist,
      present: (worklist) => createDataQualityInboxSession(
        { userId: dataQualityData?.userId === undefined ? null : dataQualityData.userId },
        dataQualityInboxPortsFromData(dataQualityData, worklist, dataQualityDismissPort),
      ),
    };
  }
  // The Operations inbox (A06): boots from the box's policy (who + what they hold), then the shell refreshes
  // the worklist with a live GET (read-only). Offline it shows its sample stand-in and says so. A06 recommends;
  // an operator acts (acknowledge the alert, then run the runbook), and setting a recommendation aside is a
  // HUMAN write in the operator's own name — the AI never writes it.
  const operationsData = browserWindow.operationsInboxData;
  const operationsDismissPort = openOperationsDismissPort();
  const operationsInbox = bootOperationsInbox(operationsData, undefined, operationsDismissPort);
  if (operationsInbox !== null) {
    browserWindow.operationsInboxSession = operationsInbox;
    browserWindow.operationsInbox = {
      refresh: fetchOperationsWorklist,
      present: (worklist) => createOperationsInboxSession(
        { userId: operationsData?.userId === undefined ? null : operationsData.userId },
        operationsInboxPortsFromData(operationsData, worklist, operationsDismissPort),
      ),
    };
  }
  // The loss-prevention investigations inbox (M15): boots from the box's policy (who + what they hold), then the
  // shell refreshes the open cases with a live GET (read-only). Offline it shows its sample stand-in and says so.
  // The one write is a HUMAN close in the manager's own name — never on load, only on an explicit click — and the
  // server enforces §28/evidence for a "proven" outcome, which the screen never fakes.
  const lossPreventionData = browserWindow.lossPreventionInboxData;
  const lpClosePort = openLpClosePort();
  const lossPreventionInbox = bootLpInbox(lossPreventionData, undefined, lpClosePort);
  if (lossPreventionInbox !== null) {
    browserWindow.lossPreventionInboxSession = lossPreventionInbox;
    browserWindow.lossPreventionInbox = {
      refresh: fetchLpWorklist,
      present: (worklist) => createLpInboxSession(
        { userId: lossPreventionData?.userId === undefined ? null : lossPreventionData.userId },
        lpInboxPortsFromData(lossPreventionData, worklist, lpClosePort),
      ),
    };
  }
  // The delivery-substitution exception inbox (M19-FR-01): boots from the box's policy (who + what they hold), then
  // the shell refreshes the exceptions with a live GET (read-only). Offline it shows its sample stand-in and says so.
  // The writes are HUMAN acts — claim / release / resolve in the member's own name — never on load, only on an
  // explicit click; the server re-checks queue rights and that a picker never approves (§28).
  const subExceptionData = browserWindow.substitutionExceptionInboxData;
  const subExceptionPort = openSubExceptionActionPort();
  const subExceptionInbox = bootSubExceptionInbox(subExceptionData, undefined, subExceptionPort);
  if (subExceptionInbox !== null) {
    browserWindow.substitutionExceptionInboxSession = subExceptionInbox;
    browserWindow.substitutionExceptionInbox = {
      refresh: fetchSubExceptionWorklist,
      present: (worklist) => createSubExceptionInboxSession(
        { userId: subExceptionData?.userId === undefined ? null : subExceptionData.userId },
        subExceptionPortsFromData(subExceptionData, worklist, subExceptionPort),
      ),
    };
  }
  // The day book (M23-FR-01): boots from the box's policy (who + what they hold), then the shell reads the chosen
  // trading day with a live GET (read-only). Offline it shows its sample stand-in and says so. The one write is the
  // accountant's POSTING of the day, in their own name, only on an explicit click; the server needs a posting map and
  // is idempotent on the day.
  const dayBookData = browserWindow.dayBookData;
  const dayBookPostPort = openDayBookPostPort();
  const dayBookSession = bootDayBook(dayBookData, null, dayBookPostPort);
  if (dayBookSession !== null) {
    browserWindow.dayBookSession = dayBookSession;
    // M14-FR-04: each close of the chosen day and its sealed evidence pack for the CA (reads only).
    browserWindow.dayEvidenceSession = createDayEvidenceSession(openDayEvidencePorts(dayBookData?.permissions));
    browserWindow.dayBook = {
      refresh: fetchDayBook,
      present: (data) => createDayBookSession(
        { userId: dayBookData?.userId === undefined ? null : dayBookData.userId },
        dayBookPortsFromData(dayBookData, data, dayBookPostPort),
      ),
    };
  }
  // Document templates (M01-FR-02): boots from the box's policy (who + what they hold), then the shell reads the
  // register and the chosen kind with live GETs (read-only). Offline it shows its sample stand-in and says so. The
  // writes — draft, approve, publish — are HUMAN acts in the setup person's own name, only on an explicit click;
  // the server re-checks the permission and the §28 maker/approver split, and is idempotent on each.
  const documentTemplatesData = browserWindow.documentTemplatesData;
  const documentTemplateActPort = openDocumentTemplateActPort();
  const documentTemplatesSession = bootDocumentTemplates(documentTemplatesData, null, null, documentTemplateActPort);
  if (documentTemplatesSession !== null) {
    browserWindow.documentTemplatesSession = documentTemplatesSession;
    browserWindow.documentTemplates = {
      refresh: fetchDocumentTemplates,
      refreshKind: fetchDocumentTemplateKind,
      present: (register, kind) => createDocumentTemplatesSession(
        { userId: documentTemplatesData?.userId === undefined ? null : documentTemplatesData.userId },
        documentTemplatePortsFromData(documentTemplatesData, register, kind, documentTemplateActPort),
      ),
    };
  }
  // The manager rostering screen (M25-FR-01): boots from the box's policy (who + what they hold), then the shell
  // refreshes the roster gaps with live GETs (read-only). Offline it shows its sample stand-in and says so. The
  // one write is a HUMAN assignment in the manager's own name — never on load, only on an explicit click — and
  // the server re-checks `workforce.roster.manage` and records it in the caller's name (no AI writes a roster,
  // hard rule #5).
  const rosteringData = browserWindow.rosteringData;
  const assignPort = openAssignPort();
  const rostering = bootRostering(rosteringData, undefined, assignPort);
  if (rostering !== null) {
    browserWindow.rosteringSession = rostering;
    // OB-531: the read says whether head office answered; when it cannot be reached the screen shows the store computer's
    // copy READ-ONLY (with its age), and says so — editing still needs head office.
    browserWindow.rostering = {
      refresh: () => readRosteringWorklist(),
      present: (read) => {
        const shown = rosteringViewFor(rosteringData, read);
        return createRosteringSession(
          { userId: rosteringData?.userId === undefined ? null : rosteringData.userId, ...shown.config },
          rosteringPortsFromData(rosteringData, shown.worklist, assignPort),
        );
      },
    };
  }
  // The manager checklist screen (M25-FR-02): boots from the box's policy (who + what they hold), then the shell
  // refreshes the day's checklists with a live GET (read-only). Offline it shows its sample stand-in and says so.
  // The one write is a HUMAN sign-off in the manager's own name — never on load, only on an explicit click — and
  // the server re-checks `workforce.roster.manage` and refuses a blocking item still outstanding, which the
  // screen never fakes (hard rule #5: no AI signs a checklist).
  const checklistData = browserWindow.checklistData;
  const submitChecklistPort = openSubmitChecklistPort();
  const checklistTickPort = openChecklistTickPort(browserWindow.laneWriteBase);
  const checklist = bootChecklist(checklistData, undefined, submitChecklistPort, checklistTickPort);
  if (checklist !== null) {
    browserWindow.checklistSession = checklist;
    browserWindow.checklist = {
      refresh: fetchChecklistWorklist,
      present: (worklist) => createChecklistSession(
        { userId: checklistData?.userId === undefined ? null : checklistData.userId },
        checklistPortsFromData(checklistData, worklist, submitChecklistPort, checklistTickPort),
      ),
    };
  }
  // The production quality-release screen (M11-FR-03): boots from the box's policy (who + what they hold), then
  // the shell refreshes the board with a live GET (read-only). Offline it shows its sample stand-in and says so.
  // The one write is a HUMAN release (or hold) in the operator's own name — never on load, only on an explicit
  // click — and the server re-checks `production.release` and refuses an expired batch, which the screen never
  // fakes (hard rule #5: no AI releases food for sale).
  const productionData = browserWindow.productionData;
  // OB-288 lane 2 · P2 (§31): served by the STORE COMPUTER, a run, a weigh and a release decision are saved on this device's
  // durable queue and carried by the box (it keeps them on its own disk until head office has them); the box prints the
  // label from what it holds. Anywhere else (the hosted copy) the page writes to head office directly, as before.
  const productionBoxServed = browserWindow.laneWriteBase !== undefined && productionData?.storeId !== undefined;
  const productionOutbox = productionBoxServed ? openProductionOutbox(productionData!.storeId!) : undefined;
  const productionQueue = productionOutbox === undefined ? undefined : createProductionQueue(
    { userId: productionData?.userId ?? null, storeId: productionData?.storeId ?? null, now: () => new Date().toISOString(), ...(productionData?.foodHandling === undefined ? {} : { foodHandling: productionData.foodHandling }) /* OB-502 */ }, productionOutbox,
  );
  const releasePort = productionQueue?.releasePort() ?? openReleasePort();
  const production = bootProduction(productionData, productionData?.board === undefined || productionData.board === null ? undefined : { runs: productionData.board.runs }, releasePort);
  // FUL-13: the staff's task paths ride the same page, over the same board, under the person's own session.
  const productionTaskPorts = productionQueue === undefined ? { commit: openRunCommitPort(), label: openLabelPort() } : {
    commit: productionQueue.runPort(), label: openBoxLabelPort((globalThis as { fetch?: typeof fetch }).fetch), queued: true,
    weigh: { record: (input: Parameters<WeighPort['record']>[0]) => productionQueue.recordWeighed(input) },
    savedWork: () => productionQueue.savedWork(),
  };
  if (productionQueue !== undefined && productionOutbox !== undefined) {
    browserWindow.productionRelay = openProductionRelay(browserWindow.laneWriteBase, productionQueue, productionOutbox);
  }
  const productionTasks = bootProductionTasks(productionData, undefined, productionTaskPorts);
  if (productionTasks !== null) {
    browserWindow.productionTasks = productionTasks;
    browserWindow.productionTasksFor = (worklist) => bootProductionTasks(productionData, worklist, productionTaskPorts);
  }
  if (production !== null) {
    browserWindow.productionSession = production;
    browserWindow.production = {
      refresh: fetchProductionBoard,
      present: (worklist) => createProductionSession(
        { userId: productionData?.userId === undefined ? null : productionData.userId },
        productionPortsFromData(productionData, worklist, releasePort),
      ),
    };
  }
  // The facilities maintenance & compliance screen (M26-FR-03): boots from the box's policy (who + what they
  // hold), then the shell refreshes the overdue list with a live GET (read-only). Offline it shows its sample
  // stand-in and says so. The one write is a HUMAN "mark done" in the manager's own name — never on load, only on
  // an explicit click — and the server re-checks `facilities.task.record` and refuses a completion with no
  // required evidence or a self-verified safety check (§28), which the screen never fakes (P-08).
  const facilitiesData = browserWindow.facilitiesData;
  // OB-288 lane 2 · M10-FR-02 offline: served by the store computer, today's food-safety checks are worked out here from
  // head office's checks in force and saved through the box, timed by when they were done.
  const facilitiesOutbox = browserWindow.laneWriteBase !== undefined && facilitiesData?.storeId !== undefined ? openFacilitiesOutbox(facilitiesData.storeId) : undefined;
  if (facilitiesOutbox !== undefined && facilitiesData?.storeId !== undefined && facilitiesData.foodSafety !== undefined) {
    const fsQueue = createFoodSafetyQueue({ userId: facilitiesData.userId ?? null, storeId: facilitiesData.storeId, now: () => new Date().toISOString() }, facilitiesData.foodSafety, facilitiesOutbox);
    browserWindow.foodSafetyQueue = fsQueue;
    browserWindow.foodSafetyRelay = openFoodSafetyRelay(browserWindow.laneWriteBase, fsQueue, facilitiesOutbox);
    browserWindow.foodSafetyWords = FOOD_SAFETY_COPY;
  }
  // OB-333: the batches on quality hold, released here by a person with the quality-release right — through the box.
  if (facilitiesOutbox !== undefined && facilitiesData?.storeId !== undefined && facilitiesData.qualityHolds !== undefined) {
    const qhQueue = createQualityReleaseQueue({ userId: facilitiesData.userId ?? null, storeId: facilitiesData.storeId, permissions: facilitiesData.permissions ?? [], now: () => new Date().toISOString() }, facilitiesData.qualityHolds, facilitiesOutbox);
    browserWindow.qualityReleaseQueue = qhQueue;
    browserWindow.qualityReleaseRelay = openQualityReleaseRelay(browserWindow.laneWriteBase, qhQueue, facilitiesOutbox);
    browserWindow.qualityReleaseWords = QUALITY_RELEASE_COPY;
  }
  const completePort = openCompletePort();
  const facilitiesVerifyPort = openFacilitiesVerifyPort();
  const facilities = bootFacilities(facilitiesData, undefined, completePort, facilitiesVerifyPort);
  if (facilities !== null) {
    browserWindow.facilitiesSession = facilities;
    browserWindow.facilities = {
      refresh: fetchFacilitiesBoard,
      present: (worklist) => createFacilitiesSession(
        { userId: facilitiesData?.userId === undefined ? null : facilitiesData.userId },
        facilitiesPortsFromData(facilitiesData, worklist, completePort, facilitiesVerifyPort),
      ),
    };
  }
  // The refund-exceptions review screen (M13-FR-01/03 · M17): boots from the box's policy (who + what they hold),
  // then the shell refreshes the flagged refunds with a live GET (read-only). Offline it shows its sample stand-in
  // and says so. READ-ONLY — a breach is worked out of band (the money already moved at the lane), so there is no
  // write from this screen; the cloud route re-checks `lp.case.read`, so this only shapes the UI (P-03/P-08).
  // WF-11: the held-returns screen boots on identity alone; head office answers for the list and every decision.
  browserWindow.heldReturnsWho = browserWindow.heldReturnsData?.userId ?? null;
  const returnGovernanceData = browserWindow.returnGovernanceData;
  const returnGovernance = bootReturnGovernance(returnGovernanceData);
  if (returnGovernance !== null) {
    browserWindow.returnGovernanceSession = returnGovernance;
    browserWindow.returnGovernance = {
      refresh: fetchReturnGovernanceExceptions,
      present: (exceptions) => createReturnGovernanceSession(
        { userId: returnGovernanceData?.userId === undefined ? null : returnGovernanceData.userId },
        returnGovernancePortsFromData(returnGovernanceData, exceptions),
      ),
    };
  }
  // The cash-office over/short sign-off (M14-FR-02): boots from the box's policy (who + what they hold), then the
  // shell refreshes the open over/shorts with a live GET (read-only), keeping only the unsigned rows. Offline it
  // shows its sample stand-in and says so. The one write is a HUMAN sign-off in the reviewer's own name — never on
  // load, only on an explicit click — and the server enforces §28 (reviewer ≠ cashier), which the screen never fakes.
  const cashOfficeData = browserWindow.cashOfficeData;
  const signOffPort = openSignOffPort();
  const cashOffice = bootCashOffice(cashOfficeData, undefined, signOffPort);
  if (cashOffice !== null) {
    browserWindow.cashOfficeSession = cashOffice;
    browserWindow.cashOffice = {
      refresh: fetchOverShortWorklist,
      present: (worklist) => createCashOfficeSession(
        { userId: cashOfficeData?.userId === undefined ? null : cashOfficeData.userId },
        cashOfficePortsFromData(cashOfficeData, worklist, signOffPort),
      ),
      unread: (why) => createCashOfficeSession(
        { userId: cashOfficeData?.userId === undefined ? null : cashOfficeData.userId },
        cashOfficePortsFromData(cashOfficeData, undefined, signOffPort, why),
      ),
    };
  }
  // The risk-acceptance / compliance-gates desk (M34-FR-04): boots from the box's policy (who + what they hold),
  // then the shell refreshes the blocked gates with a live GET (read-only). Offline it shows its sample stand-in
  // and says so. The one write is a HUMAN acceptance in the accepter's own name — never on load, only on an
  // explicit click — and the server records the name + rationale (§28), which the screen never fabricates.
  const riskAcceptanceData = browserWindow.riskAcceptanceData;
  const riskAcceptPort = openRiskAcceptPort();
  const riskAcceptance = bootRiskAcceptance(riskAcceptanceData, undefined, riskAcceptPort);
  if (riskAcceptance !== null) {
    browserWindow.riskAcceptanceSession = riskAcceptance;
    const reviewPort = openRiskAcceptPort('security_reviewer');
    const namePort = openReviewerNamePort();
    browserWindow.riskAcceptance = {
      refresh: fetchBlockedGates,
      acceptances: fetchRiskAcceptances,
      present: (worklist, acceptances) => createRiskAcceptanceSession(
        { userId: riskAcceptanceData?.userId === undefined ? null : riskAcceptanceData.userId },
        riskAcceptancePortsFromData(riskAcceptanceData, worklist, riskAcceptPort, acceptances, reviewPort, namePort),
      ),
    };
  }
  // The day-reopen desk (M14-FR-04 / §28): boots from the box's policy (who + what they hold), then the shell
  // refreshes the LOCKED days with a live GET from the cloud (read-only). The one write — REOPEN a locked day
  // with a reason and a NAMED approver — runs only on an explicit click, and it posts to the BOX (cross-port),
  // not the cloud, because only the box can perform the reopen (it holds the locked day and re-queues it). The
  // screen refuses a self-approval before any POST (§28); the box enforces it and the cloud re-verifies authority.
  const dayReopenData = browserWindow.dayReopenData;
  const reopenPort = openDayReopenPort(browserWindow.laneWriteBase, dayReopenData?.userId === undefined ? null : dayReopenData.userId);
  const dayReopen = bootDayReopen(dayReopenData, undefined, reopenPort);
  if (dayReopen !== null) {
    browserWindow.dayReopenSession = dayReopen;
    browserWindow.dayReopen = {
      refresh: fetchLockedDays,
      present: (worklist) => createDayReopenSession(
        { userId: dayReopenData?.userId === undefined ? null : dayReopenData.userId },
        dayReopenPortsFromData(dayReopenData, worklist, reopenPort),
      ),
    };
  }
  // The stock-health dashboard (M08 — read-only): boots from the box's policy (who + whether they hold
  // inventory.availability.read + an optional snapshot), then the shell refreshes the five inventory figures
  // with live GETs (read-only). It changes nothing — the stock movements happen on other screens.
  const stockHealthData = browserWindow.stockHealthData;
  const stockHealth = bootStockHealth(stockHealthData, undefined);
  if (stockHealth !== null) {
    browserWindow.stockHealthSession = stockHealth;
    browserWindow.stockHealth = {
      refresh: fetchStockHealth,
      present: (snapshot) => createStockHealthSession(
        { userId: stockHealthData?.userId === undefined ? null : stockHealthData.userId },
        stockHealthPortsFromData(stockHealthData, snapshot),
      ),
    };
  }
  // The stored-value oversight desk (M17 — read-only): boots from the box's policy (who + whether they hold
  // lp.case.read), then the shell reads the three loss/books feeds with live GETs. It changes nothing — stored
  // value moves on other screens (a gift-card sale, a refund to credit); this only surfaces the exposure.
  const storedValueData = browserWindow.storedValueData;
  let storedValueCurrent: StoredValueOversightData = { liability: null, doubleSpends: [], velocity: [], asAt: '' };
  const storedValue = bootStoredValue(storedValueData, storedValueCurrent);
  if (storedValue !== null) {
    browserWindow.storedValueSession = storedValue;
    const presentStoredValue = (data: StoredValueOversightData): StoredValueOversightSession =>
      createStoredValueOversightSession(
        { userId: storedValueData?.userId === undefined ? null : storedValueData.userId },
        storedValuePortsFromData(storedValueData, data),
      );
    browserWindow.storedValue = {
      refresh: async () => {
        const velocity = await fetchStoredValueVelocity();
        if (velocity === null) return null;
        storedValueCurrent = { ...storedValueCurrent, velocity };
        return storedValueCurrent;
      },
      reconcile: async (postedMinor) => {
        const liability = await fetchStoredValueLiability(postedMinor);
        if (liability === null) return null;
        storedValueCurrent = { ...storedValueCurrent, liability };
        return storedValueCurrent;
      },
      lookup: async (ownerRef) => {
        const doubleSpends = await fetchStoredValueDoubleSpends(ownerRef);
        if (doubleSpends === null) return null;
        storedValueCurrent = { ...storedValueCurrent, doubleSpends };
        return storedValueCurrent;
      },
      present: presentStoredValue,
    };
  }
  // The integration-health desk (M32 — read-only): boots from the box's policy (who + whether they hold
  // platform.health.read), then the shell refreshes the adapter health picture with a live GET. It changes
  // nothing — it only surfaces which outside connections have gone quiet, and reassures the till never stops.
  const integrationHealthData = browserWindow.integrationHealthData;
  let integrationHealthCurrent: IntegrationHealthData = { adapters: [], posUnaffected: true, asAt: '' };
  const integrationHealth = bootIntegrationHealth(integrationHealthData, integrationHealthCurrent);
  if (integrationHealth !== null) {
    browserWindow.integrationHealthSession = integrationHealth;
    const presentIntegrationHealth = (data: IntegrationHealthData): IntegrationHealthSession =>
      createIntegrationHealthSession(
        { userId: integrationHealthData?.userId === undefined ? null : integrationHealthData.userId },
        integrationHealthPortsFromData(integrationHealthData, data),
      );
    browserWindow.integrationHealth = {
      refresh: async () => {
        const fresh = await fetchIntegrationHealth();
        if (fresh === null) return null;
        integrationHealthCurrent = fresh;
        return integrationHealthCurrent;
      },
      present: presentIntegrationHealth,
    };
  }
  // The Suppliers screen (M06-FR-01 · §28): boots from the box's policy (who + what they hold), then the shell
  // refreshes the supplier list with a live GET. The two writes — PROPOSE a supplier (purchase.supplier.manage) and
  // APPROVE a proposed one with a reason (purchase.supplier.approve) — run only on an explicit click under the
  // reader's own session; the session refuses the proposer as approver before any POST, and the cloud refuses again.
  const suppliersData = browserWindow.suppliersData;
  const supplierApprovePort = openSupplierApprovePort();
  const supplierProposePort = openSupplierProposePort();
  const suppliersScreen = bootSuppliers(suppliersData, undefined, supplierApprovePort, supplierProposePort);
  if (suppliersScreen !== null) {
    browserWindow.suppliersSession = suppliersScreen;
    browserWindow.suppliers = {
      refresh: fetchSuppliers,
      present: (snapshot) => createSuppliersSession(
        { userId: suppliersData?.userId === undefined ? null : suppliersData.userId },
        suppliersPortsFromData(suppliersData, snapshot, supplierApprovePort, supplierProposePort),
      ),
    };
  }
  // The Floor indents screen (SP-8b · F08 · §28 · §31): boots from the box's policy (who + what they hold + the floor and
  // back store + the products), over the DURABLE device queue opened per store — an ask or a count-in is on the device
  // before the screen says "saved" and survives a reload; the relay hands the queue to the box; the approval is an online
  // write the session refuses for the requester before any POST.
  const indentsData = browserWindow.indentsData;
  if (indentsData !== undefined) {
    const indentsOutbox = openIndentsOutbox(indentsData.storeId ?? 'store-1');
    const indentApprovePort = openIndentApprovePort();
    const indentResolvePort = openIndentResolvePort();
    // ONE box-word store for every session over this queue: the relay notes "posted" / "refused" once, and the live
    // session the view builds after each register read shows the same word (P-08 — never lost in a re-read).
    const indentBoxWords: IndentBoxWords = new Map();
    const indentsScreen = bootIndents(indentsData, indentsOutbox, undefined, indentApprovePort, indentBoxWords, indentResolvePort);
    if (indentsScreen !== null) {
      browserWindow.indentsSession = indentsScreen;
      browserWindow.indentsOutbox = indentsOutbox;
      browserWindow.indents = {
        refresh: fetchIndents,
        present: (snapshot) => createIndentsSession(indentsConfigFrom(indentsData), indentsPortsFromData(indentsData, snapshot, indentApprovePort, indentResolvePort), indentsOutbox, indentBoxWords),
      };
      const indentsRelay = openIndentsRelay(browserWindow.laneWriteBase, indentsScreen, indentsOutbox);
      if (indentsRelay !== undefined) browserWindow.indentsRelay = indentsRelay;
      if (indentsStorageProblem !== undefined) browserWindow.indentsStorageProblem = indentsStorageProblem;
    }
  }
  // The goods-receipt review screen (M07 — read-only): boots from the box's policy (who + whether they hold
  // inventory.availability.read), then the shell refreshes the GRN list with a live GET. It changes nothing —
  // receiving is captured on the handheld, on the offline dock (§31); this only reviews the outcome.
  const goodsReceiptData = browserWindow.goodsReceiptData;
  const grnLineReturnPort = openGrnLineReturnPort();
  const grnLineDispatchPort = openGrnLineDispatchPort(); // OB-204
  const grnBillMatchPort = openGrnBillMatchPort(); // R9-A · OB-534
  const goodsReceipt = bootGoodsReceipt(goodsReceiptData, undefined, grnLineReturnPort, grnLineDispatchPort, grnBillMatchPort);
  // Batch 20a · R5: the tested lookup (GRN number, order number or supplier, and the days received) for the page's form.
  (browserWindow as unknown as { goodsReceiptLookup?: unknown }).goodsReceiptLookup = Object.freeze({ matching: receiptsMatching, problem: receiptLookupProblem });
  // Batch 20e · R6 (M07-FR-04 · OB-907): each delivery's photos and scans — seen, opened, added at head office, or marked
  // attached by mistake (kept) — online under the reader's own session.
  if (goodsReceiptData !== undefined) {
    (browserWindow as unknown as { receiptAttachmentsReview?: unknown }).receiptAttachmentsReview = Object.freeze({
      review: createReceiptAttachmentsReview({ viewer: goodsReceiptData }), read: readPickedFile, word: attachmentWord, kinds: attachmentKindChoices,
    });
  }
  if (goodsReceipt !== null) {
    browserWindow.goodsReceiptSession = goodsReceipt;
    browserWindow.goodsReceipt = {
      refresh: () => fetchGoodsReceipt(goodsReceiptListPathFor(goodsReceiptData?.permissions)), // R10-A · OB-543
      present: (snapshot) => createGoodsReceiptSession(
        { userId: goodsReceiptData?.userId === undefined ? null : goodsReceiptData.userId },
        goodsReceiptPortsFromData(goodsReceiptData, snapshot, grnLineReturnPort, grnLineDispatchPort, grnBillMatchPort),
      ),
    };
  }
  // The data import/export console (M30): boots from the box's policy (who + what they hold + the store's import
  // templates), then the shell refreshes the export catalogue + log with live GETs (read-only). The writes —
  // run an export (audited), check a file (a preview), ask for approval (the uploader's own request, ADR-0024),
  // load it (naming the APPROVED request a second person gave in their own session — never a typed name) — run only
  // on an explicit click; the server re-validates and is the single gate.
  const dataIoData = browserWindow.dataIoData;
  const dataIo = bootDataIo(dataIoData, undefined);
  if (dataIo !== null) {
    browserWindow.dataIoSession = dataIo;
    browserWindow.dataIo = {
      refresh: fetchDataIoLive,
      present: (live) => createDataIoSession(
        { userId: dataIoData?.userId === undefined ? null : dataIoData.userId },
        dataIoPortsFromData(dataIoData, live),
      ),
    };
  }
  // The Approvals page (ADR-0024 · M02-FR-03 · §28): boots from the box's word on who is looking (and what they
  // hold), then the shell refreshes the inbox with a live GET (read-only). Offline it shows its sample stand-in and
  // says so. The one write — a checker's approve/reject WITH A REASON, in their own session — runs only on an explicit
  // click; head office never offers a person their own request and refuses a self-approval, which the page never fakes.
  const approvalsData = browserWindow.approvalsData;
  // D-014 (fix batch 6): the items and places named, read once by the page (`loadNames`) and used on every repaint.
  let approvalProductNames: ReadonlyMap<string, string> = new Map();
  const approvalNames = (): ApprovalNames => approvalNamesOf(approvalProductNames, (globalThis as { sreDirectory?: unknown }).sreDirectory);
  // CR-01 step 4c-2: on the store PC a role change is decided through the store computer's door, the approver's PIN again.
  const approvalDecide = roleAwareDecide(browserWindow as unknown as Record<string, unknown>, postApprovalDecision);
  const approvals = approvalsData === undefined ? null : createApprovalsSession(
    { userId: approvalsData.userId === undefined ? null : approvalsData.userId },
    approvalsPortsFromData(approvalsData, undefined, approvalDecide, approvalNames),
  );
  if (approvals !== null) {
    browserWindow.approvalsSession = approvals;
    browserWindow.approvals = {
      refresh: fetchApprovalInboxOrNull,
      present: (inbox) => createApprovalsSession(
        { userId: approvalsData?.userId === undefined ? null : approvalsData.userId },
        approvalsPortsFromData(approvalsData, inbox, approvalDecide, approvalNames),
      ),
      loadNames: async () => { approvalProductNames = await readApprovalProductNames(); },
    };
  }
  // D-042 (fix batch 4a): the purchase orders waiting for their second person, listed on Approvals with their lines, and
  // issued through the Budget tab's own path (`POST /v1/purchase/orders/:poId/approval`) — read and written as the person
  // signed in. Nobody named → no session (the page shows nothing about orders).
  const ordersFetch = (globalThis as { fetch?: typeof fetch }).fetch;
  browserWindow.ordersToIssueWords = ORDERS_TO_ISSUE_WORDS;
  if (typeof approvalsData?.userId === 'string' && approvalsData.userId.trim() !== '' && ordersFetch !== undefined) {
    browserWindow.ordersToIssue = createOrdersToIssueSession(
      browserHeadOfficeCall(ordersFetch.bind(globalThis)),
      { userId: approvalsData.userId, permissions: Array.isArray(approvalsData.permissions) ? approvalsData.permissions : null },
      readBoxProductNames,
    );
  }
  // D-049 (fix batch 5): a supplier payment on Approvals shows the supplier by name and the bills it pays with their match
  // result, read from head office's account of the supplier as the person signed in. Read only.
  if (typeof approvalsData?.userId === 'string' && approvalsData.userId.trim() !== '') browserWindow.paymentApprovalFacts = createPaymentFactsReader();
  // The Workforce guidance inbox (A10): boots from the box's policy (who + what they hold), then the shell
  // refreshes the worklist with a live GET (read-only). Offline it shows its sample stand-in and says so. A10
  // flags; a manager acts (assign or complete the task the ordinary way), and setting guidance aside is a HUMAN
  // write in the manager's own name — the AI never writes it.
  const workforceData = browserWindow.workforceInboxData;
  const workforceDismissPort = openWorkforceDismissPort();
  const workforceInbox = bootWorkforceInbox(workforceData, undefined, workforceDismissPort);
  if (workforceInbox !== null) {
    browserWindow.workforceInboxSession = workforceInbox;
    browserWindow.workforceInbox = {
      refresh: fetchWorkforceWorklist,
      present: (worklist) => createWorkforceInboxSession(
        { userId: workforceData?.userId === undefined ? null : workforceData.userId },
        workforceInboxPortsFromData(workforceData, worklist, workforceDismissPort),
      ),
    };
  }
  // Employee self-service (M25): the member of staff's OWN rota + OWN payslip, one screen. Boots from the box's
  // policy (who is looking + whether they hold `payroll.ess.self`), then the shell refreshes both from live,
  // self-scoped GETs (/v1/hr/workforce/my-roster, /v1/hr/payroll/my-payslip). Offline it shows its sample and
  // says so. Read-only — the engine refuses any employee id but the caller's own, so nobody else's rota or pay
  // can ever be reached from here (P-04 least privilege, P-05 own-record only).
  const essData = browserWindow.essData;
  const ess = bootEss(essData);
  if (ess !== null) {
    browserWindow.essSession = ess;
    browserWindow.essLive = {
      refresh: async () => ({ roster: await fetchMyRoster(), payslip: await fetchMyPayslip() }),
      present: (live) => createEssSession(
        { userId: essData?.userId === undefined ? null : essData.userId },
        essPortsFromData(essData, live.roster, live.payslip),
      ),
    };
  }
  // The device fleet manager (M33-FR-02/04): boots only when the box carried who is looking. The fleet
  // itself is fetched from the cloud fleet-health call by the page as the person (W6); off the store computer the shell shows a sample.
  // Its register/block/retire actions commit to a device-backed outbox that survives a reload (§31); the
  // authenticated sync-drain delivery of those commands to the registry is the follow-up increment.
  const fleetOutbox = browserWindow.fleetOutbox ?? openFleetOutbox();
  // W6 · M33-FR-04: the fleet itself is head office's answer to the page's own read (window.fleetHealth), as this person.
  let liveFleet: { readonly summary: FleetSummaryRollup; readonly devices: readonly FleetDeviceRow[] } | undefined;
  const fleet = bootFleet(browserWindow.fleetData, fleetOutbox, openFleetDeliveryPort(), () => liveFleet);
  if (fleet !== null) {
    browserWindow.fleetSession = fleet;
    browserWindow.fleetOutbox = fleetOutbox;
    browserWindow.fleetHealth = fleetHealthPort({
      permissions: browserWindow.fleetData?.permissions,
      ...(browserWindow.fleetData?.storeId === undefined ? {} : { storeId: browserWindow.fleetData.storeId }),
      onRead: (f) => { liveFleet = f; },
    });
    // C1 · D-171 · OB-947: a registered handheld's one-time enrolment code, asked of head office's own route as this person.
    browserWindow.fleetEnrolment = fleetEnrolmentPort({ permissions: browserWindow.fleetData?.permissions, rows: () => liveFleet?.devices ?? [] });
    // R10-A · OB-540: head office's register of handheld work on a barred build, read through the store computer as this person.
    browserWindow.fleetVersionExceptions = fleetVersionExceptionsPort(browserWindow.fleetData?.permissions, undefined, browserWindow.fleetData?.storeId);
  }
  // The products-to-publish review shares the SAME device-backed catalogue outbox the Save button commits to,
  // so exactly what was queued there is what is reviewed here. Its delivery port POSTs a ready publish under
  // the operator's own session (ADR-0013). Nothing publishes on boot — only the explicit deliver action does.
  const productPublishReview = bootProductPublishReview(
    browserWindow.productPublishReviewData,
    catalogueOutbox as SyncOutbox<string, ProductPublishPayload>,
    openPublishDeliveryPort(),
  );
  if (productPublishReview !== null) {
    browserWindow.productPublishReviewSession = productPublishReview;
    browserWindow.productPublishReviewOutbox = catalogueOutbox;
  }
  // Payroll always boots a session (real from a payload, or a flagged DEMO one) — never blank.
  browserWindow.payrollSession = bootPayroll(browserWindow.payrollData);
  browserWindow.payrollEssSession = bootPayrollEss(browserWindow.payrollEssData);
  browserWindow.payrollReauth = markPayrollReauthenticated;
  // OB-380 · OB-228: on the store computer the payroll pages carry only who is looking; they read head office live, read only.
  if (servedByStoreComputer(browserWindow.payrollData)) browserWindow.payrollLive = payrollLiveKit(browserWindow.payrollData);
  if (servedByStoreComputer(browserWindow.payrollEssData)) browserWindow.payrollEssLive = payrollLiveKit(browserWindow.payrollEssData);
  // Outside access (M33-FR-03 · §28 · audit PA-03): the support tab reads head office's own requests and sessions, and
  // the owner approves, rejects or ends one in THEIR OWN session — never on a typed name. Without a payload the page
  // shows its sample, which is not connected to head office and decides nothing.
  const admin = bootAdmin(browserWindow.adminData, HEAD_OFFICE_SUPPORT_ACCESS);
  if (admin !== null) browserWindow.adminSession = admin;
  const peopleSession = bootPeople(browserWindow.adminData, HEAD_OFFICE_PEOPLE);
  if (peopleSession !== null) browserWindow.peopleSession = peopleSession;
  const outsideLogins = bootOutsideLogins(browserWindow.adminData, HEAD_OFFICE_OUTSIDE_LOGINS);
  if (outsideLogins !== null) browserWindow.outsideLoginsSession = outsideLogins;
  const setup = bootSetup(browserWindow.setupData);
  if (setup !== null && browserWindow.setupData !== undefined) {
    browserWindow.setupSession = setup;
    browserWindow.setupEditing = makeSetupEditing(browserWindow.setupData);
  }
  const prefixes = bootReceiptPrefixes(browserWindow.setupData);
  if (prefixes !== null) browserWindow.receiptPrefixSession = prefixes;
  // OB-380: served by the store computer with no setup of its own, the page reads head office before it draws a thing.
  if (servedByStoreComputer(browserWindow.setupData) && browserWindow.setupData?.status === undefined) {
    const raw = browserWindow.setupData;
    browserWindow.setupLive = { load: () => loadSetupLive(raw), words: SETUP_LIVE_WORDS };
  }
  const ai = bootAi(browserWindow.aiData);
  if (ai !== null) browserWindow.aiSession = ai;
  // OB-288 lane 4 · P1: the AI control screen reads head office LIVE (GET /v1/ai/control) in the person's own session and
  // sends every act there. From the injected payload it keeps ONLY who is looking (and the permission words when given —
  // they decide what the page offers, never what the server allows).
  // AI-SCREEN (re-audit 30 Oct 2026): switching an assistant on/off and the spending limits, checked here and decided by
  // head office; "to act" in plain words (O-2).
  browserWindow.aiControl = {
    view: aiControlView, pull: pullRequest, lift: liftRequest, decide: decisionRequest, withoutIt,
    enable: enableRequest, budget: budgetRequest, agentBudget: agentBudgetRequest, toAct: toActWords,
  };
  browserWindow.aiViewer = aiViewerFrom(browserWindow.aiData as unknown);
  // The migration screen's DURABLE device queue (2b-vi-c-4): its decisions are handed to the store computer, never left in
  // the tab — before, they lived in a queue nothing drained.
  const migrationOutbox = browserWindow.migrationData === undefined ? undefined : openMigrationOutbox(browserWindow.migrationData.storeId ?? 'store-1');
  const migration = bootMigration(browserWindow.migrationData, migrationOutbox);
  if (migration !== null && migrationOutbox !== undefined) {
    browserWindow.migrationSession = migration;
    const migrationRelay = openMigrationRelay(browserWindow.laneWriteBase, migrationOutbox);
    if (migrationRelay !== undefined) browserWindow.migrationRelay = migrationRelay;
    if (migrationStorageProblem !== undefined) browserWindow.migrationStorageProblem = migrationStorageProblem;
    browserWindow.eveningCheckKit = EVENING_CHECK_KIT;
  }
  const warehouseSupervisor = bootWarehouseSupervisor(browserWindow.warehouseSupervisorData);
  if (warehouseSupervisor !== null) {
    browserWindow.warehouseSupervisorSession = warehouseSupervisor;
    // The decisions the supervisor takes queue here for the sync agent to drain — the same in-memory
    // outbox the manager screen uses, so a decision made on this screen reaches the cloud the same way.
    browserWindow.warehouseSupervisorOutbox = new SyncOutbox();
  }
  // The view offers these and records the code the manager picks. It never composes a reason of
  // its own, so the audit trail keeps one vocabulary that can still be reported on in a year.
  browserWindow.managerReasons = { approved: APPROVE_REASONS, rejected: REJECT_REASONS };
  // Round 8: the service desk (WF-17 · A05) and the assistant's drafts (A09 · A07) are thin clients that read their
  // identity-only payload themselves. The bundle runs first and keeps ONLY who is looking and the permission words —
  // anything else injected is dropped, and a malformed payload becomes "nobody named" (the page then offers nothing).
  browserWindow.serviceDeskData = viewerIdentity(browserWindow.serviceDeskData);
  browserWindow.aiDraftsData = viewerIdentity(browserWindow.aiDraftsData);
  browserWindow.organisationData = viewerIdentity(browserWindow.organisationData);
  browserWindow.delegationData = viewerIdentity(browserWindow.delegationData);
  // Round 12: the Month-end page — identity only plus this month as the box's calendar says; every figure is a live read.
  const rawClose = browserWindow.financeCloseData as unknown;
  const closeViewer = viewerIdentity(rawClose);
  if (closeViewer !== undefined) {
    const period = (rawClose as { period?: unknown }).period;
    browserWindow.financeCloseKit = FINANCE_CLOSE_KIT;
    browserWindow.financeCloseSession = createFinanceCloseSession({ ...closeViewer, ...(typeof period === 'string' ? { period } : {}) }, browserFinanceCloseHttp());
    // OB-567: closing and reopening a month live here, on the Month-end page, over head office's own routes.
    browserWindow.monthCloseSession = createMonthCloseSession(
      { userId: closeViewer.userId ?? null, mayClose: (closeViewer.permissions ?? []).includes(MONTH_CLOSE_PERMISSION) },
      MONTH_CLOSE_HEAD_OFFICE,
    );
  }
  // Round 12: the competitor-price panel reads who is looking from the catalogue's payload (its permissions, its store).
  // Only where head office told the page who is looking (its permissions): the store computer's catalogue payload names no
  // permissions and has no head-office route behind it, so there the panel says where competitor prices are kept.
  const cat = browserWindow.catalogueData;
  if (cat !== undefined) browserWindow.competitorPriceKit = COMPETITOR_PRICE_KIT;
  if (cat !== undefined && Array.isArray(cat.permissions)) {
    browserWindow.competitorPriceSession = createCompetitorPriceSession({
      ...(cat.userId === undefined ? {} : { userId: cat.userId }), permissions: cat.permissions,
      ...(cat.storeId === undefined ? {} : { storeId: cat.storeId }), ...(cat.now === undefined ? {} : { now: cat.now }),
      products: (cat.products ?? []).map((p) => ({ productId: p.productId, name: p.name })),
    }, browserCompetitorHttp());
  }
  // OB-570 "A": the scale-label rules panel — the same rule as above: only where head office told the page who is looking.
  // On the store computer the panel says the rules are kept at head office (it never shows a rule it could not read).
  if (cat !== undefined) browserWindow.scaleRulesKit = SCALE_RULES_KIT;
  if (cat !== undefined && Array.isArray(cat.permissions)) {
    browserWindow.scaleRulesSession = createScaleRulesSession({ permissions: cat.permissions }, browserCompetitorHttp());
  }
  // Round 12 (D03-FR-02 · WF-05): Supplier bills — a thin client over head office's bill-document register. Nobody named →
  // no session (the page says so and offers nothing).
  browserWindow.supplierBillsData = viewerIdentity(browserWindow.supplierBillsData);
  const fetchForHeadOffice = (globalThis as { fetch?: typeof fetch }).fetch;
  if (browserWindow.supplierBillsData?.userId !== undefined && fetchForHeadOffice !== undefined) {
    browserWindow.supplierBillsSession = createSupplierBillsSession(browserHeadOfficeCall(fetchForHeadOffice.bind(globalThis)), browserWindow.supplierBillsData);
  }
  // Round 12 (WF-03 · D02-FR-01 · OB-63): the open-to-buy panel reads head office live under the signed-in buyer's session.
  const buyerPermissions = browserWindow.buyingData?.permissions;
  if (typeof browserWindow.buyingData?.buyerId === 'string' && browserWindow.buyingData.buyerId.trim() !== '' && Array.isArray(buyerPermissions) && fetchForHeadOffice !== undefined) {
    browserWindow.buyingOpenToBuy = createOpenToBuySession(browserHeadOfficeCall(fetchForHeadOffice.bind(globalThis)), { permissions: buyerPermissions.filter((p): p is string => typeof p === 'string') });
  }
  // Round 12 (WF-08 · WF-07): the Count plans and Transfers pages call head office in the signed-in person's own session.
  // No payload → "nobody named": the page then reads nothing and offers nothing (creating a session does no I/O).
  browserWindow.countPlansSession = createCountPlansSession(viewerIdentity(browserWindow.countPlansData), headOfficeHttp());
  browserWindow.transfersSession = createTransfersSession(viewerIdentity(browserWindow.transfersData), headOfficeHttp());
  // Round 12 (M35-FR-02/04 · WF-20): the incidents and recovery-drills page — its session is the tested model in
  // incidents-session.ts; it reads and writes head office's own routes in the signed-in person's session, never on open.
  browserWindow.incidentsData = viewerIdentity(browserWindow.incidentsData);
  browserWindow.incidents = {
    session: createIncidentsSession({ viewer: browserWindow.incidentsData }),
    words: incidentsWords, outcomeWords: incidentsOutcomeWords, summarise: incidentsSummary,
  };
  // Round 26 (OB-99 · OB-97 · OB-98): the Store computers page — its session is the tested model in
  // store-computers-session.ts; what the person may do is head office's own answer, and nothing is written on open.
  browserWindow.storeComputersData = viewerIdentity(browserWindow.storeComputersData);
  browserWindow.storeComputers = {
    session: createStoreComputersSession({ viewer: browserWindow.storeComputersData }),
    words: storeComputersWords, outcomeWords: storeComputersOutcomeWords, summarise: storeComputersSummary,
    requestWords: storeComputersRequestWords, findingWords: storeComputersFindingWords,
    unusedWords: storeComputersUnusedWords, acknowledgeable: storeComputersAcknowledgeable, zoneWords: storeComputersZoneWords,
  };
  // OB-154 "A" (B6 · B7 · L2): the Weighing scales page — its session is the tested model in scales-session.ts; it offers
  // only what the person's permissions allow, head office re-checks every act, and nothing is written on open.
  browserWindow.scalesData = viewerIdentity(browserWindow.scalesData);
  browserWindow.scales = {
    session: createScalesSession({ viewer: browserWindow.scalesData }),
    words: scalesWords, outcomeWords: scalesOutcomeWords, summarise: scalesSummary,
    stampWords: scalesStampWords, requestWords: scalesRequestWords, formOf: scalesFormOf,
  };
  // OB-154: the store-operations pages — their session is the tested model in store-ops-session.ts; it reads and writes
  // head office's own routes in the signed-in person's session, never on open.
  browserWindow.storeOpsData = viewerIdentity(browserWindow.storeOpsData);
  browserWindow.storeOps = {
    session: createStoreOpsSession({ viewer: browserWindow.storeOpsData }),
    words: storeOpsWords, outcomeWords: storeOpsOutcomeWords, slotWords: storeOpsSlotWords, taskWords: storeOpsTaskWords,
    bandWords: storeOpsBandWords, surfaceWords: storeOpsSurfaceWords, kindWords: storeOpsKindWords, reasonWords: storeOpsReasonWords,
    splitToday: storeOpsSplitToday, rupees: storeOpsRupees, percent: storeOpsPercent, bands: OB163_BANDS,
    endOfTodayField: storeOpsEndOfTodayField, todayAtShop: storeOpsTodayAtShop,
  };
  // R3 D-9: the Staff schedule page — its session is the tested model in schedule-session.ts; nothing is written on open,
  // and the draft rosters nobody until a manager commits it (P-05).
  browserWindow.scheduleData = viewerIdentity(browserWindow.scheduleData);
  browserWindow.schedule = { session: createScheduleSession({ viewer: browserWindow.scheduleData }), words: scheduleWords, outcomeWords: scheduleOutcomeWords, rupees: scheduleRupees };
  // ── R4 Lane 3: the insight pages — each session is its tested model; nothing is written on open, nothing merges or is
  // issued by itself, and every promotion drafted from a pair waits for the launch approval (P-05). ──
  browserWindow.customersData = viewerIdentity(browserWindow.customersData);
  browserWindow.customers = { session: createCustomersSession({ viewer: browserWindow.customersData }), words: customersWords, outcomeWords: customersOutcomeWords };
  browserWindow.basketAffinityData = viewerIdentity(browserWindow.basketAffinityData);
  browserWindow.basketAffinity = { session: createAffinitySession({ viewer: browserWindow.basketAffinityData }), words: affinityWords, outcomeWords: affinityOutcomeWords };
  browserWindow.demandEventsData = viewerIdentity(browserWindow.demandEventsData);
  browserWindow.demandEvents = { session: createEventsSession({ viewer: browserWindow.demandEventsData }), words: eventsWords, outcomeWords: eventsOutcomeWords, effectWords };
  browserWindow.morningBriefData = viewerIdentity(browserWindow.morningBriefData);
  browserWindow.morningBrief = { session: createBriefSession({ viewer: browserWindow.morningBriefData }), words: briefWords, outcomeWords: briefOutcomeWords };
  // ── end R4 Lane 3 ──
  // OB-288 gates lane (QG-12): the Quality gates page — reads on a click, writes only the owner's explicit decision.
  browserWindow.gatesData = viewerIdentity(browserWindow.gatesData);
  browserWindow.gates = { session: createGatesSession({ viewer: browserWindow.gatesData }), words: gatesWords, outcomeWords: gatesOutcomeWords, stateView: gateStateView, noteView: qg10NoteView, qg01View: qg01ReadingView, qg11View: qg11ReadingView, outsideView: outsideStandingView, outsideKinds: OUTSIDE_KINDS, outsideTimings: OUTSIDE_TIMINGS, names: GATE_NAMES, releases: GATE_RELEASES };
  // OB-288 lane 1 · P1: the Approval rules page — reads on a click; asks and applies only on a person's explicit click.
  // OB-288 P2 (OB-308): the Floor heat map page — reads on a click; changes nothing.
  browserWindow.floorHeatMapData = withStore(viewerIdentity(browserWindow.floorHeatMapData), browserWindow.floorHeatMapData);
  browserWindow.floorHeatMap = { session: createHeatMapSession({ viewer: browserWindow.floorHeatMapData }), words: heatMapWords, outcomeWords: heatMapOutcomeWords, heatBand, areaName, figureWords, areaNotes, rupees: heatRupees, todayAtShop: heatMapTodayAtShop };
  browserWindow.accessReviewData = viewerIdentity(browserWindow.accessReviewData);
  browserWindow.accessReview = { session: createAccessReviewSession({ viewer: browserWindow.accessReviewData }), words: accessReviewWords, outcomeWords: accessReviewOutcomeWords, whereWords: accessWhereWords, ordered: accessOrdered };
  // OB-288 P5 (OB-293): the Tally files page — reads on a click; makes, requeues and downloads only on a person's explicit click.
  // OB-288 wave 3 (OB-329 · OB-295): the Loyalty page — the notice and the programme are reads; every write is a person's click.
  // OB-288 wave 3 (M18-FR-04): the Order refunds page — nothing read on open; asking, issuing and recording are a person's clicks.
  browserWindow.orderRefundsData = viewerIdentity(browserWindow.orderRefundsData);
  browserWindow.orderRefunds = { session: createOrderRefundsSession({ viewer: browserWindow.orderRefundsData }), words: orderRefundsWords, outcomeWords: orderRefundsOutcomeWords, rupees: orderRefundsRupees, bases: REFUND_BASES };
  // OB-288 wave 3 (M21-FR-01 · M21-FR-02): the Campaigns page — nothing read on open; every read and write is a person's click.
  browserWindow.campaignsData = viewerIdentity(browserWindow.campaignsData);
  browserWindow.campaigns = { session: createCampaignsSession({ viewer: browserWindow.campaignsData }), words: campaignsWords, outcomeWords: campaignsOutcomeWords, approved: approvedTemplates, segments: CAMPAIGN_SEGMENTS, channels: CAMPAIGN_CHANNELS, rupees: loyaltyRupees /* Round 4d: the attribution figures */ };
  browserWindow.loyaltyDeskData = viewerIdentity(browserWindow.loyaltyDeskData);
  browserWindow.loyaltyDesk = { session: createLoyaltyDeskSession({ viewer: browserWindow.loyaltyDeskData }), words: loyaltyDeskWords, outcomeWords: loyaltyDeskOutcomeWords, rupees: loyaltyRupees, multiplierWords: loyaltyMultiplierWords };
  browserWindow.tallyFilesData = viewerIdentity(browserWindow.tallyFilesData);
  browserWindow.tallyFiles = { session: createTallyFilesSession({ viewer: browserWindow.tallyFilesData }), words: tallyFilesWords, outcomeWords: tallyFilesOutcomeWords, rupees: tallyRupees, familyWords: tallyFamilyWords };
  // OB-288 fulfilment & delivery: the Dispatch office page — reads on a click; every write is a person's explicit click.
  browserWindow.dispatchData = viewerIdentity(browserWindow.dispatchData);
  browserWindow.dispatch = { session: createDispatchSession({ viewer: browserWindow.dispatchData }), words: dispatchWords, outcomeWords: dispatchOutcomeWords, rupees: dispatchRupees, flagWords: dispatchFlagWords, toleranceNote: dispatchToleranceNote, callRequestLine: dispatchCallRequestLine };
  // OB-352: the delivery desk's till jobs, on the same page.
  browserWindow.tillDeliveryDesk = { session: createTillDeskSession({ viewer: browserWindow.dispatchData }), words: tillDeskWords, outcomeWords: tillDeskOutcomeWords };
  browserWindow.approvalRulesData = viewerIdentity(browserWindow.approvalRulesData);
  browserWindow.approvalRules = {
    session: createApprovalRulesSession({ viewer: browserWindow.approvalRulesData }), words: approvalRulesWords, outcomeWords: approvalRulesOutcomeWords,
    limitWords: approvalLimitWords, waitWords: approvalWaitWords, limitsFromForm: approvalLimitsFromForm, paiseFromRupees: approvalPaiseFromRupees,
    kinds: APPROVAL_LIMIT_KINDS, limitKinds: APPROVAL_MONEY_LIMIT_KINDS, rolesShown: APPROVAL_ROLES_SHOWN, // OB-500 (R7-A): the price-cut column
  };
  // ── R4 Lane 4 — begin
  // R4 D-10: the Supplier scorecard page — a read of figures built from the registers; nothing is typed, nothing written.
  browserWindow.supplierScorecardData = viewerIdentity(browserWindow.supplierScorecardData);
  browserWindow.supplierScorecard = { session: createScorecardSession({ viewer: browserWindow.supplierScorecardData }), words: scorecardWords, outcomeWords: scorecardOutcomeWords, ratingWords: scorecardRatingWords, figures: SCORECARD_FIGURES, signedRupees: ppvSignedRupees, costWords: ppvCostWords, receivedCostWords: ppvReceivedCostWords, notComparedWords: ppvNotComparedWords };
  // R4 D-21: "Seen together" — only where the Investigations page was given who is looking; it opens nothing on read.
  if (browserWindow.lossPreventionInboxData !== undefined) {
    browserWindow.lpCorrelation = { session: createCorrelationSession({ viewer: viewerIdentity(browserWindow.lossPreventionInboxData) }), words: correlationWords, outcomeWords: correlationOutcomeWords, rupees: correlationRupees };
  }
  // R4 D-13: Shelf compliance by bay — a read of the staff counts against the plan; a photo is kept only on an explicit click.
  browserWindow.planogramBaysData = withStore(viewerIdentity(browserWindow.planogramBaysData), browserWindow.planogramBaysData);
  browserWindow.planogramBays = { session: createBaysSession({ viewer: browserWindow.planogramBaysData }), words: baysWords, outcomeWords: baysOutcomeWords, scoreWords: bayScoreWords };
  // ── R4 Lane 4 — end
  // ── P3 procure-to-pay (OB-288): the Requisitions and quotes page — a requisition, its quotes, head office's comparison,
  // and an order PROPOSED from the chosen quote (a second person issues it on the Buying page).
  browserWindow.requisitionsData = viewerIdentity(browserWindow.requisitionsData);
  browserWindow.requisitions = { session: createRequisitionsSession({ viewer: browserWindow.requisitionsData }), words: requisitionsWords, outcomeWords: requisitionsOutcomeWords, offerRows: requisitionOfferRows, rupees: requisitionRupees, lineText: requisitionLineText };
  // ── P3 procure-to-pay — end
  // OB-288 LP/workforce package: related parties, adoption, help, appointment letters, facilities office, line-down
  // write-offs and relabel tasks — each page's tested session, attached in its own file (lpw-browser-wiring.ts).
  // The help page's window.helpData (the box writes it: screen-data GLOBAL_FOR.help) is read there, with the rest.
  wireLpWorkforcePages(browserWindow as unknown as Record<string, unknown> & { laneWriteBase?: string }, viewerIdentity);
  wireR7dPages(browserWindow as unknown as Record<string, unknown> & { laneWriteBase?: string });
  // OB-288 commercial desks: Business customers, Supplier submissions and Concessions (commercial-desks-browser-wiring.ts).
  wireCommercialDeskPages(browserWindow as unknown as Record<string, unknown>, viewerIdentity);
  wireOwnerReportingPages(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // OB-288 lane 4 · P2 — owner alerts and schedules
  // OB-288 P4 (R8-9 · M36-FR-01 · C8 · C9): the Trial switches and shop account page — its session, in its own file.
  wireSaasPages(browserWindow as unknown as Record<string, unknown>, viewerIdentity);
  // W5 (route audit bundle 2): the GST and statutory tax desk — GSTR-1 views and the GSTN file, the time-bar window, GSTR-9C
  // reasons, reverse charge and TDS on the GST returns page; the ITC claim and reversals on the ITC page. Each page's viewer.
  for (const [global, dataKey] of [['gstDesk', 'gstReturnsData'], ['itcDesk', 'itcReviewData']] as const) {
    const viewer = (browserWindow as unknown as Record<string, unknown>)[dataKey];
    if (viewer === undefined) continue;
    (browserWindow as unknown as Record<string, unknown>)[global] = {
      session: createGstDeskSession({ viewer: viewerIdentity(viewer) }),
      words: gstDeskWords, outcomeWords: gstDeskOutcomeWords, rupees: gstDeskRupees, monthDates: gstDeskMonthDates, fyOfMonth: gstDeskFyOfMonth,
    };
  }
  // FG-4 · OB-386: free samples — recorded on the write-off capture screen (who is looking, from its data), checked on the ITC page.
  (browserWindow as unknown as Record<string, unknown>)['freeSample'] = {
    session: createFreeSampleSession(browserWindow.writeOffCaptureData === undefined ? {} : { viewer: viewerIdentity(browserWindow.writeOffCaptureData) ?? { permissions: [] } }),
    words: freeSampleWords, outcomeWords: freeSampleOutcomeWords,
  };
  // FG-4 · M04-FR-04 / M06-FR-03: contract endings on the Owner alerts page (its viewer, `ownerAlertsData`).
  const ownerAlertsViewer = (browserWindow as unknown as Record<string, unknown>)['ownerAlertsData'];
  if (ownerAlertsViewer !== undefined) {
    (browserWindow as unknown as Record<string, unknown>)['contractExpiry'] = { session: createContractExpirySession({ viewer: viewerIdentity(ownerAlertsViewer) }), words: contractExpiryWords, outcomeWords: contractExpiryOutcomeWords, windowWords: contractWindowWords, dueWords: contractDueWords };
  }
  // QG-02 lane 1 R4: the Dock diary, Standing orders, Supplier offer funding and Feature switches pages.
  wireR4Screens(browserWindow as unknown as Record<string, unknown>, viewerIdentity);
  // Round 4b: the Buying page's Open orders tab (M06-FR-04) and the buying-and-stock sections.
  wireBuyingAndStockScreens(browserWindow as unknown as Record<string, unknown>, viewerIdentity);
  // OB-676 (owner, 2 Nov 2026): "Who works each queue" on the Delivery exceptions page — the owner sets and confirms it.
  if (browserWindow.substitutionExceptionInboxData !== undefined) {
    (browserWindow as unknown as Record<string, unknown>)['exceptionQueueStaffing'] = {
      session: createStaffingSession({ viewer: viewerIdentity(browserWindow.substitutionExceptionInboxData) }),
      words: staffingWords, outcomeWords: staffingOutcomeWords, queueRows: staffingQueueRows, roleWords: staffingRoleWords, queues: STAFFED_QUEUES,
    };
  }
  // Round 6: Scrap and recycling, Packaging and crates, Compare side by side.
  wireSalvageAndCompareScreens(browserWindow as unknown as Record<string, unknown>, viewerIdentity);
  // Round 7 (R7-C): Shelf tags (OB-505) and Quotations (OB-506).
  wireShelfTagsAndQuotations(browserWindow as unknown as Record<string, unknown>, viewerIdentity);
  // Round 8 (R8-C): Staff certificates (OB-522).
  wireCertificates(browserWindow as unknown as Record<string, unknown>, viewerIdentity);
  // OB-609: Bill findings and attendance flags.
  wireFindings(browserWindow as unknown as Record<string, unknown>, viewerIdentity);
  wireRfqAndClaims(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // U6
  // U6 (UI/UX gap audit, 7 Nov 2026): the stock ledger, the quarantine register and the stock-correction page.
  wireStockScreens(browserWindow as unknown as Record<string, unknown>, viewerIdentity, headOfficeHttp);
  // U6: Bank reconciliation; Payables and receivables.
  wireBankReconciliation(browserWindow as unknown as Record<string, unknown>, viewerIdentity);
  wirePayablesReceivables(browserWindow as unknown as Record<string, unknown>, viewerIdentity);
  wireKeys(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // U6: Keys and credentials
  wireEsl(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // U6: Electronic shelf labels
  wireUsers(browserWindow as unknown as Record<string, unknown>, viewerIdentity, HEAD_OFFICE_PEOPLE); // Round 4c
  wireRound4c(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // Round 4c
  wireRound4d(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // Round 4d
  wireWave3Catalogue(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // W3 · D01-FR-05, D02-FR-04, D06-FR-05, D06-FR-06
  wireW3Customers(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // W3 · customers
  wireAutoApprove(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // CR-01 OI-12
  wireU6Crm(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // U6 · CRM screens
  wireW3SecOps(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // Wave 3 · security, people and operations
  wireW3TrainingChecks(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // Wave 3 · OB-675 Training checks (QG-02)
  wireW4Production(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // W4 · M11 plan, batch trace and production costs
  wireW3Money(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // W3 · money
  wireW4Finance(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // W4 · WF-05 after-match steps
  wireW5People(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // W5 · people, payroll and HR registers
  wireW5Platform(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // W5: platform, access, approvals and data import
  wireW3Orders(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // W3 · M18 · D05-FR-03
  wireW3Migration(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // W3 · Old system checks
  wireW5Compliance(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // W5 · compliance, risk, EPR and audit registers
  wireW5Books(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // W5 · books and commercial ledgers
  wireW5StoreOps(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // W5 · store operations sections
  wireW5Customers(browserWindow as unknown as Record<string, unknown>, viewerIdentity); // W5 · customers, privacy, service desk and online orders
}

// U2 (G10): the chrome's `sreOffice.refusalWords(outcome)` turns an outcome into the three parts in the reader's language.
// The words have ONE source — `refusal-words.ts` — so the chrome (plain JS, no bundler) reads them from this bundle, which
// every office page loads; a guardrail keeps the chrome delegating here rather than carrying a copy that could drift.
(globalThis as { sreRefusalWords?: unknown }).sreRefusalWords = Object.freeze({ refusalWords: refusalWordsOf, whatHappenedWords, nextSafeActionWords, causeOf, headOfficeSaid });

// Batch 18b · B1 (M30-FR-02 · P-06): the chrome's one register writes its "Download to Excel" file with this tested code — the
// CSV with its byte-order mark, the export engine's personal-data rule, and the record in head office's export ledger.
(globalThis as { sreListDownload?: unknown }).sreListDownload = Object.freeze({ listFile, listFileName, isPersonalKey, maySeePersonal, recordDownload, flushPending });
// Batch 18b · R1 / P1 / B2 (M31-FR-02 · WF-03): a document's print layout (A4), from head office's print view, kept on this
// computer once read so it prints again with the internet off.
(globalThis as { srePrint?: unknown }).srePrint = Object.freeze({ openPrint, openLayoutPrint });
