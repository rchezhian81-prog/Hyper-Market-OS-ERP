// The role catalogue — API-01, M02, SEC-03, OB-01.
//
// **A role is configuration, not tenant data.** What `store_manager` *means* is a set of permission
// codes this product defines; which people hold it is the tenant's business and lives in the event
// stream. Keeping the two apart is what stops a tenant inventing a role that grants a permission
// the product does not have, and what stops one tenant's role definition leaking into another's.
//
// The list is deliberately short and deliberately here, in the composition root, rather than in a
// service: `services/identity` takes the catalogue as a port precisely so this file is the one
// place the product's authority model is written down.

import type { Role } from '../../../packages/rbac/src/rbac';
import { PLATFORM_ADMIN_ROLE_ID } from '../../identity/src/separation-of-duties';
import type { RoleAwaitingOwnerApproval, WaitingPermission } from '../../identity/src/roles-awaiting-approval';
import type { LockReason, RoleAdjustmentPolicy } from '../../identity/src/role-adjustments';
import type { OwnerAskedGrantRule } from '../../identity/src/index';

/**
 * Which role carries the owner's authority.
 *
 * Named as a constant because two separate controls turn on it — only the owner may accept a
 * migration figure into the opening books, and only the owner may sign the verification report —
 * and a string typed twice in two files is a control that silently stops applying.
 */
export const OWNER_ROLE_ID = 'owner';

/**
 * Which role runs the shop day to day — named as a constant for the same reason as the owner's: the
 * shortage rule (a material till short opens an investigation assigned to the store manager) resolves
 * this role from the tenant's grants, and a role id typed twice in two files is a control that silently
 * stops applying.
 */
export const STORE_MANAGER_ROLE_ID = 'store_manager';

/**
 * The store computer's OWN role (OB-36 "A", 10 Oct 2026). The box is a machine, not a person: it relays what happened
 * at the store and pulls its feeds, and holds exactly those permissions — nothing a person at a till or a desk uses.
 * The list is held to the routes the box actually calls by tests/unit/the-store-computer-role-covers-what-the-box-sends.
 */
export const STORE_COMPUTER_ROLE_ID = 'store_computer';

/**
 * PF-10 round 6: the message-provider relay's OWN machine identity — the internet-facing hop that forwards a provider's
 * signed delivery reports. Not a person: the delivery-report route refuses every person's session, and still believes a
 * report only when the provider's signature verifies.
 */
export const PROVIDER_RELAY_ROLE_ID = 'message_provider_relay';
/** PA-12 round 7: the backup job's own machine identity — the only caller whose backup report is believed. */
export const BACKUP_JOB_ROLE_ID = 'backup_job';
/**
 * OB-331 (owner, 23 Oct 2026): the CI scanner's OWN machine identity — it pushes each scan's findings report to head
 * office's findings register and does nothing else. Machine-only (never also a person); its credential is issued out of
 * band by the administrator (scripts/issue-store-token.mjs --no-store) and kept only in the GitHub secret store.
 */
export const FINDINGS_PUSH_ROLE_ID = 'findings_push';
// ── OB-423 (QG-10 release evidence) — begin
/**
 * OB-423 (owner, 27 Oct 2026): the release script's OWN machine identity — infra/deploy/release.sh posts each release's
 * QG-10 evidence line to head office's gate register and does nothing else (it cannot decide a gate, read the register or
 * touch any other record). Machine-only (never also a person); its key is issued out of band by the administrator
 * (scripts/issue-store-token.mjs --no-store) and given to the box by the custodian at deploy time, never committed.
 */
export const QG10_EVIDENCE_PUSH_ROLE_ID = 'qg10_release_evidence';
// ── OB-423 — end
// ── OB-288 P6 (store floor devices and self-checkout) — begin
/**
 * R8-4 to R8-7 (D14-FR-05): the store's FLOOR-DEVICE GATEWAY's own machine identity — it carries signed event batches
 * from the shelf labels, RFID readers, sensors and camera event sources to head office, and nothing else. A batch is
 * believed only when the DEVICE's own signature verifies; the gateway vouches for nothing. Machine-only (never a person,
 * hard rule #4): its credential is issued out of band by the administrator (scripts/issue-store-token.mjs --no-store).
 */
export const FLOOR_DEVICE_GATEWAY_ROLE_ID = 'floor_device_gateway';
// ── OB-288 P6 — end
/** R2 C20: the POSH Act Internal Committee — the only role that may read the confidential complaints register. */
export const INTERNAL_COMMITTEE_ROLE_ID = 'internal_committee';
/**
 * OB-406 (owner, 27 Oct 2026, in writing — option B): the least-privilege "Security reviewer" role. It lets the person the
 * owner names as security reviewer (OB-330 / OB-405) open the Risk acceptance screen and sign there, and nothing else. It is
 * granted through the normal maker-checker role grant, never by default, and never to a machine identity.
 */
export const SECURITY_REVIEWER_ROLE_ID = 'security_reviewer';

/**
 * §28 / M33-FR-01 / SEC-11: the platform-administration (IT) function, held apart from running the shop, and the rule that
 * says which roles are it (OB-91). Written once, in services/identity/src/separation-of-duties.ts — the grant routes judge
 * OB-95 (no person holds both the IT role and a business role) with it, and the acknowledgement route OB-91.
 */
export { PLATFORM_ADMIN_ROLE_ID, isPlatformAdministrationRole } from '../../identity/src/separation-of-duties';

/** The roles written before Round 4c; the live catalogue (`ROLE_CATALOGUE`, below) adds the roadmap §28 roles to them. */
const BASE_ROLES: readonly Role[] = [
  {
    id: OWNER_ROLE_ID,
    name: 'Owner', nameTa: 'உரிமையாளர்',
    permissions: [
      'identity.self.read', 'identity.role.read', 'identity.role.request', 'identity.role.grant', 'identity.session.revoke', 'org.branch.read',
      // CR-01 step 4c-1 · OB-740 "B": the owner asks for, or approves, a change to what a role may do (ADR-0034).
      'identity.role.adjust',
      // OB-830 A (owner, 16 Nov 2026, in writing): see supplier bills, view only — the owner already matches bills.
      'purchase.invoice.read',
      'documents.number.allocate',
      'catalogue.pack.read', 'catalogue.pack.publish',
      'catalogue.merge.propose', 'catalogue.merge.approve',
      // OB-773 3 B: held so the owner can still approve the store manager role, which carries it (§28: an approver holds
      // what is granted). The owner's own proposal is never his to approve (self-approval is refused).
      'catalogue.change.propose',
      // SF-06-b (OB-24 "A"): the owner defines product categories; a manager proposes them for the owner's approval.
      'catalogue.category.propose', 'catalogue.category.approve',
      // PA-06 = DF-3-a: read a store's setup file (the store computer's own identity holds it at its store).
      'store.pack.read',
      // Round 6 (EA-01): held ONLY so the owner can approve granting a store computer its role (no-escalation rule). The
      // reporting routes also require the `store_computer` role itself at the store, so the owner never reports with it.
      'store.computer.report',
      'price.change.propose', 'price.change.approve',
      'promotion.simulate', 'promotion.launch', 'promotion.read',
      'purchase.invoice.capture', 'purchase.invoice.match', 'purchase.supplier.bank', 'purchase.commitment.read',
      'purchase.order.propose', 'purchase.order.approve', 'purchase.order.receive', 'purchase.supplier.block',
      // WF-03 · D02-FR-01 (round 8): the owner sets category purchase budgets and is the one who may issue an order over them.
      'purchase.budget.set', 'purchase.budget.exceed',
      'purchase.performance.record', 'purchase.contract.manage',
      'purchase.import.record', 'purchase.import.read',
      'export.read', 'export.sensitive',
      'supplier.portal.manage', 'supplier.portal.submit', 'supplier.portal.review',
      'inventory.movement.append', 'inventory.availability.read', 'inventory.writeoff.threshold.set',
      // SP-8 (F08): the floor indent chain — raise, approve / reject and read the register.
      'inventory.indent.request', 'inventory.indent.approve', 'inventory.indent.read',
      'production.recipe.manage', 'production.plan.commit', 'production.release', 'production.read', 'production.cost.read',
      'concession.tag.sync',
      // SP-2a: an approval decided on the manager's screen reaches the cloud's decisions register through the box.
      'approvals.decision.sync',
      // CR-01 step 4a · ADR-0033: the store PC's relay of a PIN-confirmed privilege change. The owner holds them so he can
      // approve the store computer role (§28: an approver holds what is granted); the routes refuse any caller that is not a
      // store computer, so they give a person nothing.
      'identity.grants.sync', 'identity.people.sync',
      // SP-2b: a delivery booked in and a blind count captured on the manager's screen reach head office through the
      // box; the owner sets the count-approval threshold policy the cloud reconciles against (never the body, F07).
      'inventory.receipt.sync', 'inventory.count.sync', 'inventory.count.policy.set', 'inventory.count.policy.read',
      // SP-8b: the box relays the floor's indent and its receipt from the served Indents screen.
      'inventory.indent.sync',
      // SP-8c-ii: the box relays the shelf count taken on the merchandising screen; the route re-verifies the COUNTER.
      'shelf.count.sync',
      // PF-07: the box relays the till's voids to head office's loss-prevention record (held so the box identity's grant can be approved).
      'lp.activity.sync',
      // SP-7a: the owner holds the box's invoice-sync hop too, so a maker-checker grant of the box identity can be approved.
      'purchase.invoice.sync',
      // SP-7b: the owner sets the three-way-match tolerances every invoice is judged by (never the body, OC-13).
      'purchase.match.policy.set',
      // D03-FR-03 · OB-404: the owner sets how many days a supplier has to answer a rebate claim before it shows overdue
      // (his number; "not set" until he enters it).
      'purchase.rebate.terms.set',
      // OB-686 (owner, 3 Nov 2026): the owner sets the business-customer chasing steps — the smallest amount worth chasing and
      // the reminder / final-notice / stop-supply day counts (his numbers; "not set" until he enters them, no built-in).
      'b2b.chasing.steps.set',
      // SP-7c (M06-FR-01 · M23-FR-01): the supplier master — propose / update, approve (a different person), the list, and
      // recording a payment a second person approved.
      'purchase.supplier.manage', 'purchase.supplier.approve', 'purchase.supplier.pay', 'supplier.view',
      'inventory.movement.sync',
      // SP-3b: adjustment REQUESTS relayed from the warehouse handheld, and the separate person who approves them (§28).
      'inventory.adjustment.sync', 'inventory.adjustment.approve',
      // WF-08 (round 8): plan a stock count — what is counted, what is frozen, the recount threshold — and name variance causes.
      'inventory.count.plan',
      // D05-FR-03 (round 8): how many units of a product the app keeps back for shoppers in the store.
      'inventory.online.buffer.set',
      // SP-4 (ii): the owner sets the receiving tolerances the cloud applies to every delivery (never the body, F03).
      'inventory.receipt.policy.set', 'inventory.receipt.policy.read',
      'pos.sale.sync', 'pos.return.sync', 'pos.sale.read', 'pos.exception.read', 'pos.return.record', 'pos.return.approve', 'pos.override.approve', 'pos.return.threshold.set', 'pos.return.window.set', 'pos.storecredit.cap.set', 'pos.return.noreceipt.cap.set', 'pos.restricted.check',
      'cash.movement.record', 'cash.till.read', 'till.shift.read', 'till.overshort.review',
      // SP-4c: the till's cash movements and shift closes relayed by the store box to the synced routes.
      'cash.movement.sync', 'till.shift.sync',
      'till.dayclose.sync', 'till.dayclose.read', 'till.dayclose.approve',
      'lp.case.manage', 'lp.case.read', 'lp.rule.manage',
      'customer.consent.read', 'customer.consent.write', 'privacy.request.manage', 'privacy.erasure.approve', 'privacy.erasure.execute', 'loyalty.points.read', 'loyalty.points.write', 'loyalty.member.enrol',
      'loyalty.value.issue', 'loyalty.value.redeem', 'loyalty.value.read',
      'loyalty.coupon.issue', 'loyalty.coupon.redeem', 'loyalty.coupon.read',
      'service.case.manage', 'service.case.read', 'service.compensation.approve', 'customer.segment.read', 'customer.segment.manage',
      'customer.campaign.send', 'customer.campaign.read',
      // PF-10 r6: held ONLY so the owner can approve granting the provider relay its role (no-escalation rule); the
      // delivery-report route also requires the relay's own role, so the owner never reports a delivery himself.
      'notification.delivery.report',
      // PF-10: the owner sets the campaign frequency cap (M21-FR-01: sends only within frequency rules).
      'customer.campaign.policy',
      'order.promise', 'order.reservation.read', 'order.read', 'order.lifecycle.manage', 'order.backorder.manage',
      'order.payment.record', 'order.refund.issue', 'order.refund.approve',
      // M23-FR-02 · OB-678 (owner, 2 Nov 2026, in writing): a GST credit note to a business customer counts as a refund under
      // the money limits (OB-290) — this is the authority to APPROVE one (store manager up to his refund limit, owner unlimited).
      'finance.creditnote.approve',
      // M19-FR-01 / Item 2: work any substitution-exception queue and manage them (reassign, escalation sweep).
      'order.exception.work', 'order.exception.manage',
      // OB-676 (owner, 2 Nov 2026): the owner sets and confirms which roles staff each delivery-exception queue.
      'order.exception.staffing.set',
      'delivery.attempt.record', 'delivery.run.read', 'delivery.dispatch.manage',
      'delivery.serviceability.manage', 'delivery.serviceability.read',
      'fulfilment.pack.record', 'fulfilment.pack.read',
      // HA-1: hand a wave to a picker at head office, and read a store's open assignments (the box pulls them).
      'fulfilment.wave.assign', 'fulfilment.assignment.read',
      // ── OB-288 fulfilment & delivery — begin
      // OB-313 / D09-FR-05/06: the owner enters his delivery numbers (proof-location radius, contribution threshold, cost
      // rates, own-fleet rate); a manager approves an order held below the threshold; a second person approves a fleet settlement.
      'delivery.controls.set', 'delivery.contribution.approve', 'delivery.settlement.approve',
      // ── OB-288 fulfilment & delivery — end
      // OB-687 (owner, 4 Nov 2026): how long the picker waits for a customer's yes or no to a swap — the owner's own number.
      'fulfilment.substitution.wait.set',
      // SP-3c-i hop: the box relays the picker handheld's line outcomes and packs to the wave register.
      'fulfilment.pick.sync',
      // SP-3c-ii hop: the box relays the driver handheld's stop outcomes, settlement and cash handover to the route register.
      'delivery.stop.sync',
      // ── R4 gap lane "driver" (WF-16) — begin
      // The box relays a return collection recorded on the driver's phone. Held by the owner only so he may approve granting
      // it to the store computer; the route re-verifies the DRIVER's own online.return.collect, so this grants no collection.
      'online.return.collect.sync',
      // ── R4 gap lane "driver" — end
      'finance.journal.post', 'finance.posting.configure', 'finance.period.close', 'finance.period.read', 'finance.period.sign', 'finance.creditnote.issue',
      'settlement.batch.import', 'settlement.review.read', 'settlement.investigation.manage',
      'b2b.account.manage', 'b2b.account.read', 'b2b.receivable.record', 'b2b.credit.check',
      'b2b.commission.record', 'b2b.commission.approve', 'b2b.recurring.approve', 'b2b.commission.read', 'b2b.document.issue', 'b2b.document.read',
      // FUL-10: the customer's record (read, every look recorded), and one identity — merges proposed and approved by two people.
      'customer.profile.read', 'customer.identity.manage', 'customer.identity.approve',
      'concession.contract.manage', 'concession.sale.record', 'concession.charge.read', 'concession.tag.record',
      'scrap.sale.record', 'scrap.review.read', 'waste.view', 'count.view',
      'shelf.count.record', 'shelf.count.read', 'planogram.compliance.read', 'planogram.publish', 'merchandising.space.read', 'merchandising.display.manage', 'merchandising.range.manage', 'merchandising.range.read', 'approvals.delegation.grant', 'approvals.delegation.read',
      'reporting.dashboard.read', 'reporting.report.read', 'reporting.consolidation.manage',
      'platform.health.read', 'platform.alert.manage', 'platform.alert.acknowledge', 'platform.device.manage', 'platform.flag.read', 'platform.flag.write',
      'platform.setup.read', 'platform.setup.write', 'org.template.pull',
      'platform.support.request', 'platform.support.grant', 'platform.support.read',
      'platform.tenant.export', 'platform.branding.read', 'platform.branding.write',
      'platform.entitlement.read', 'platform.entitlement.manage',
      'platform.plan.read', 'platform.subscription.read', 'platform.subscription.manage', 'platform.billing.webhook',
      'platform.job.read', 'platform.job.manage',
      'platform.service.read', 'platform.service.manage',
      'integration.webhook.receive',
      'facilities.schedule.manage', 'facilities.task.record', 'facilities.overdue.read',
      'facilities.asset.manage', 'facilities.asset.read', 'facilities.reading.record', 'facilities.incident.record',
      'compliance.obligation.manage', 'compliance.obligation.read',
      'compliance.risk.manage', 'compliance.risk.read',
      // ── OB-288 gates lane (QG-03 · QG-06 · QG-12) — begin
      // Record scanner runs and people's findings on the security findings register, and read it; decide each quality
      // gate GO / HOLD / REWORK for a release (§36: the owner is accountable for GO/HOLD/REWORK), and read the register.
      'compliance.finding.record', 'compliance.finding.read', 'compliance.gate.decide', 'compliance.gate.read',
      // ── OB-288 gates lane — end
      // ── OB-288 P5 (finance bridge, migration controls, integration contracts) — begin
      // M31-FR-04: add or lift a do-not-contact entry (with a reason; append-only). M35-FR-04: classify a security incident
      // for CERT-In (reportable or not, and why) and record the report — the owner answers for both.
      'notification.suppression.manage', 'platform.certin.manage',
      // ── OB-288 P5 — end
      'audit.hold.manage', 'audit.retention.read',
      'quality.coldchain.assess', 'quality.lottrace.read',
      'quality.recall.initiate', 'quality.recall.read',
      'quality.hold.manage', 'quality.hold.release',
      // ── Lane 2 · P1 (recall and trace) — begin
      // M10-FR-04 · OB-297: the consent-checked call list of the customers a recall must reach (names customers — owner /
      // store manager only), and sending its SMS notice once switched on. Switching recall messages on is the owner's alone.
      'quality.recall.notice.read', 'quality.recall.notice.send', 'quality.recall.notice.switch',
      // ── Lane 2 · P1 — end
      // ── FU-2 · OB-387 (recall "phoned" ticks) — begin
      // Tick a customer on a recall's call list as phoned (who, when; append-only). Any tick refuses the withdrawal.
      'quality.recall.notice.phoned',
      // ── FU-2 · OB-387 — end
      // ── FU-2 · OB-393 (free samples approved by a store manager other than the giver) — begin
      'inventory.freesample.approve',
      // ── FU-2 · OB-393 — end
      // ── OB-288 lane 1 · P1 (identity, authority, configuration) — begin
      // OB-290/291/292: the owner reads, proposes and alone APPROVES the approval rules; approves structural and
      // high-impact configuration changes; reviews who holds what (M02-FR-01/02).
      'approvals.rules.read', 'approvals.rules.propose', 'approvals.rules.approve',
      'org.structure.approve', 'platform.config.approve', 'identity.access.review',
      // ── OB-288 lane 1 · P1 — end
      // ── Round 4c · OB-613 — begin: held ONLY so the owner may grant the accountant role (no-escalation rule). He never
      // approves with them: they count only for a request HE raised, and only from a holder of the accountant role.
      'org.structure.ownerrequest.approve', 'store.computer.replace.ownerrequest.approve', 'approvals.rules.ownerrequest.approve',
      // OB-679: likewise held only so the owner may grant it; it counts only for a credit note HE raised, from the accountant.
      'finance.creditnote.ownerrequest.approve',
      // ── Round 4c · OB-613 — end
      // ── OB-288 P4 (multi-tenant SaaS and rollout) — begin
      // M36-FR-01 · OB-321: read the shop's usage meter (for information). M36-FR-03: APPROVE the shop's account closure the IT
      // administrator asked for (never his own). C8 · OB-324: export the consent record and import a consent manager's.
      // C9 · OB-324: read the customer-data volume watch (the threshold is the CA's).
      'platform.metering.read', 'platform.tenant.close.approve', 'customer.consent.export', 'customer.consent.import', 'privacy.volume.read',
      // ── OB-288 P4 — end
      // ── OB-288 P2 (catalogue, pricing and product legal guards) — begin
      // M03-FR-03 §28: the owner may approve a GST rate change someone else asked for (never their own).
      'catalogue.tax.approve',
      // ── OB-288 P2 — end
      // ── OB-288 integration follow-ups — begin
      // OB-330: the owner names the security reviewer whose signature, beside his own, accepts a critical or high risk.
      'compliance.reviewer.name',
      // OB-331: held ONLY so the owner can approve granting the CI scanner's machine identity its role (no-escalation rule);
      // the push route believes a push only from that machine identity itself, never a person.
      'compliance.finding.push',
      // OB-333: held ONLY so the owner can approve granting the store computer its release relay (no escalation, OB-36);
      // the synced route re-checks the PERSON named from their own grants, so this releases nothing by itself.
      'quality.hold.release.sync',
      // M10-FR-02 offline: held ONLY so the owner can approve granting the store computer its sample relay (no escalation,
      // OB-36); the synced route re-checks the PERSON named (their own quality.hold.manage), so this records nothing itself.
      'quality.sample.record.sync',
      // ── OB-288 integration follow-ups — end
      // ── OB-423 (QG-10 release evidence) — begin
      // Held ONLY so the owner can approve granting the release script's machine identity its role (no-escalation rule); the
      // route believes a QG-10 note only from that machine identity itself, never a person — the owner included.
      'compliance.qg10.evidence.push',
      // ── OB-423 — end
      // ── OB-288 customer & delivery follow-ups — begin
      // OB-350: held ONLY so the owner can approve granting a store computer its role (no-escalation rule) — the recall
      // itself is the box's: it names the till and the cashier the box verified.
      'storefront.scango.recall',
      // ── OB-288 customer & delivery follow-ups — end
      // ── OB-288 wave 3 (customer, loyalty, CRM and the online cart) — begin
      // OB-295: the loyalty programme's tiers and points expiry are the owner's numbers alone.
      'loyalty.programme.configure',
      // ── OB-288 wave 3 — end
      // ── OB-288 LP, workforce, facilities and adoption — begin
      // OB-301: the owner keeps the related-party list, approves an order with a related party, sets the staff-discount cap
      // and the service-desk till; a manager records a staff member's own customer account. M15-FR-03: the owner or the
      // accountant records an employee's salary account for the duplicate-account control.
      'lp.relatedparty.manage', 'purchase.relatedparty.approve', 'lp.staffpurchase.manage', 'lp.staffaccount.record', 'hr.salaryaccount.record',
      // M25-FR-03/04 · QG-09 · D11-FR-04/06 · OB-320/323: training and competency, the role curriculum (the owner's to
      // approve), floor champions (the owner names them), the adoption gate, the help centre and acknowledgement, the
      // emergency contacts and drills, the appointment letter's words (the owner's) and making a letter.
      'workforce.training.manage', 'workforce.curriculum.approve', 'workforce.champion.name', 'workforce.adoption.read',
      'workforce.help.read', 'workforce.sop.ack.self', 'workforce.emergency.manage',
      'hr.appointmentletter.wording', 'hr.appointmentletter.issue',
      // Held ONLY so the owner can approve granting the store computer these (no-escalation rule, OB-36): the help library
      // it pulls for its offline help page, and the acknowledgements it relays (head office re-checks each person).
      'workforce.help.pull', 'workforce.sop.ack.sync',
      // …and the manual equipment reading and the stock loss captured on its served pages with the line down (M26-FR-02 ·
      // M28-FR-01): head office re-checks each person and runs its own reading and write-off routes.
      'facilities.reading.sync', 'inventory.writeoff.sync',
      // ── OB-288 LP, workforce, facilities and adoption — end
      // ── OB-288 wave-5 follow-ups — begin
      // OB-365: the box relays its till sign-in log (the owner holds the hop so the box identity's grant can be approved).
      'identity.tillsignin.sync',
      // ── OB-288 wave-5 follow-ups — end
      // ── OB-288 commercial desks (M22 · M24 · M27) — begin
      // M22-FR-01 "contract/credit changes approved; separation from order-taking": the owner and the accountant propose and
      // approve B2B contracts (never their own); everyone at the B2B desk reads them. OB-290: an order above a customer's
      // credit limit (or on a lapsed "block" contract) goes to the OWNER — `b2b.credit.override` is the owner's alone.
      'b2b.contract.manage', 'b2b.contract.read', 'b2b.credit.override',
      // ── OB-288 commercial desks — end
      // ── OB-288 P6 (store floor devices and self-checkout) — begin
      // R8-4 to R8-7: held ONLY so the owner can approve granting the floor-device gateway its machine role (no-escalation
      // rule); the ingestion route believes a batch only from that machine identity, and only when the device's own
      // signature verifies — never a person's session.
      'device.event.ingest',
      // R8-3 · R8-7: held ONLY so the owner can approve granting the store computer its self-checkout basket relay (OB-36).
      'selfcheckout.basket.sync',
      // ── OB-288 P6 — end
      // ── OB-288 floor-device follow-ups (OB-373 · OB-375 · OB-378) — begin
      // OB-375 · OB-378: the price kiosk's "stop quoting after" minutes and the self-checkout watch numbers are the OWNER's
      // alone to enter (each starts at his written decision). OB-373: held ONLY so the owner can approve granting the store
      // computer its bill-copy relay (no-escalation rule).
      'floor.settings.read', 'floor.settings.manage', 'pos.billcopy.sync',
      // ── OB-288 floor-device follow-ups — end
      // ── Round 7 · R7-D (OB-507) — begin
      // Held ONLY so the owner can approve granting the store computer its attendance-mark relay (no-escalation rule, OB-36).
      'workforce.attendance.sync',
      // ── Round 7 · R7-D — end
      'price.integrity.audit', 'selfcheckout.operate',
      'owner.alert.read', 'owner.kpi.read', 'owner.brief.manage',
      // ── OB-288 lane 4 · P2 (owner reporting and data in/out) — begin
      // M29-FR-03: the five exception-alert thresholds are the owner's alone (each "not set" until he enters it), and he may
      // run the alert check by hand. M29-FR-04: only the owner schedules reports and exports, each run made as him.
      'owner.alert.manage', 'owner.report.schedule',
      // ── OB-288 lane 4 · P2 — end
      'refund.exception.read',
      'notification.send.check', 'notification.budget.set', // PA-08: the messaging budget is the owner's (M31 open item)
      'backup.verify.read', 'backup.drill.record', 'platform.backup.record',
      'branch.transition.evaluate', 'branch.transition.execute', 'branch.transition.approve',
      // Round 26 · OB-97: move a till's bill numbers to a replacement store computer (as head office), and APPROVE that act
      // (the owner's alone; the engine never lets the maker approve their own).
      'store.computer.replace', 'store.computer.replace.approve',
      'document.template.manage', 'document.template.read', 'document.issue', 'document.retention.dispose',
      'pos.suspend.write', 'pos.suspend.read',
      'pos.quotation.write', 'pos.quotation.read',
      // ── R7-C · OB-506 (quotations rung up at the till) — begin
      'pos.quotation.convert',
      // ── R7-C · OB-506 — end
      // ── R8-B · OB-523 (a cancelled bill frees its quotation) — begin
      // Held by the owner only so he may grant the store computer its role (no escalation); a person never relays with it.
      'pos.quotation.free',
      // ── R8-B · OB-523 — end
      // ── R9-A · OB-532 (a quotation on a product with no known floor) — begin
      // Only the owner approves a quoted price on a product never received at a cost (like OB-520 at the till).
      'pos.quotation.nofloor.approve',
      // ── R9-A · OB-532 — end
      // ── R9-B · OB-537 (handheld records carry their build) — begin
      // Held by the owner only so he may grant the store computer its role (no escalation); a person never relays with it.
      'platform.handheldbuild.sync',
      // ── R9-B · OB-537 — end
      // ── R10-A · OB-542 · OB-543 — begin
      // OB-542: the owner holds the accountant's approval word only so he may grant the accountant role (no escalation); he
      // never approves his own quotation with it (the engine refuses self-approval, and the route counts only an accountant).
      // OB-543: the owner holds the goods-receipt screen's narrow read only so he may grant it (he reads with the broad one).
      'pos.quotation.nofloor.ownerquote.approve', 'inventory.goodsreceipt.read',
      // ── R10-A · OB-542 · OB-543 — end
      // ── R11-A · OB-602 — begin: held only so the owner may grant it; he never approves his own quotation with it.
      'pos.quotation.belowfloor.ownerquote.approve',
      // ── R11-A · OB-602 — end
      'finance.einvoice.generate', 'finance.einvoice.read',
      'finance.gstr.generate', 'finance.gstr.read', 'finance.gstr.approve', 'finance.gstr.submit',
      'payroll.statutory.read', 'payroll.ess.self',
      'workforce.roster.read', 'workforce.roster.manage', 'workforce.task.read', 'workforce.checklist.read', 'workforce.completion.sync', 'workforce.incentive.read', 'workforce.sop.read',
      // D-8 (R2): complete the store tasks assigned to me, in my own sign-in.
      'workforce.task.complete.own',
      'migration.discovery.read', 'migration.preservation.seal', 'migration.preservation.verify',
      'migration.mapping.read', 'migration.mapping.approve', 'migration.cleaning.read',
      'migration.trial.run', 'migration.reconciliation.read',
      'migration.opening.build', 'migration.delta.apply', 'migration.cutover.decide',
      'migration.controltotal.sign',
      'migration.exclusion.propose', 'migration.exclusion.approve',
      'migration.retirement.assess',
      // GT-05 (MG-07): load the old system's history and document files, and read them back.
      'migration.history.load', 'migration.history.read',
      'migration.verification.read', 'migration.exception.accept',
      'migration.extraction.record', 'migration.evidence.record', 'migration.verification.sign',
      'migration.parallel.record', 'migration.parallel.read',
      'migration.exception.record', 'migration.exception.resolve', 'migration.controltotal.record', 'migration.decision.sync',
      'migration.screen.read',
      // MG-05 / MG-06 / MG-10 (cutover readiness, OB-239): record a real-data load as its operator (the session is the
      // operator), accept a load's exception list by name, read a load, and sign a parallel-run day.
      'migration.load.record', 'migration.load.accept', 'migration.load.read', 'migration.parallel.sign',
      'ai.agent.run', 'ai.proposal.read', 'ai.suggestion.dismiss', 'ai.budget.read', 'ai.budget.set', 'ai.agent.enable', 'ai.killswitch.set',
      // R2 C18: the owner sets the working-time limits (with the Act's provision and who confirmed each) and reads the
      // statutory registers. R2 C20: the owner reads the Internal Committee's annual report (counts only) and its
      // 31 January status, and records it filed — but holds NO permission to read the complaints themselves.
      'hr.compliance.read', 'hr.compliance.configure', 'hr.register.read', 'posh.report.read', 'posh.report.file',
      // R2 C20 · OB-165 "A": the owner adds or removes an Internal Committee member — that role only, confirmed by a second
      // person, audited — and can never hold the role himself (services/identity/src/committee-membership.ts).
      'posh.committee.manage',
      // OB-681 (owner, 3 Nov 2026): the owner ASKS to give the chartered accountant's role; the IT custodian approves it
      // (services/identity/src/ca-role-grant.ts). The owner does not gain the CA's settings permissions.
      'identity.ca.grant.request',
      // ── R3 lane 1 (GST liability and returns) ──
      // OB-143 "A": the owner alone switches reverse charge on; OB-149 "A": the owner alone switches the 30-day e-invoice
      // guard on; A19: the owner sets how many days before the 3-year bar he is warned. He reads, records and pays
      // reverse charge like the accountant.
      'finance.rcm.switch', 'finance.einvoice.guard.switch', 'finance.gst.timebar.set',
      'finance.rcm.read', 'finance.rcm.record', 'finance.rcm.pay',
      // ── end R3 lane 1 ──
      // ── R3 lane 2 (A17 · A24 · C14) ──
      // A17: upload the month's GSTR-2B, read the ITC review, accept / reject / keep pending each line (IMS).
      'finance.itc.import', 'finance.itc.read', 'finance.itc.action',
      // A24 · OB-143 "A": read the TDS register, record a challan, and SWITCH TDS on or off — the owner's act, once the
      // CA has filled the payee / section / rate list (the list itself is the CA's: `finance.tds.configure`).
      'finance.tds.read', 'finance.tds.challan.record', 'finance.tds.switch',
      // C14: record a card / UPI dispute and its answer and outcome; read the register and its overdue exceptions.
      'payment.dispute.record', 'payment.dispute.read',
      // ── end R3 lane 2 ──
      // ── R3 lane 3 (till, batch and traceability) ──────────────────────────────────────────────────────────────────
      // B16 (OB-140 "A"): record a government health-warning picture; confirm a tobacco product's packs carry it.
      // D-26: record and answer a lot-trace request (the 24-hour clock).
      'catalogue.tobacco.picture.record', 'catalogue.tobacco.warning.confirm', 'quality.lottrace.request',
      // ── R3 Lane 4 (store operations and people) — begin
      // D-14: the owner sets the minimum days (OB-147); raises and records an on-shelf availability count.
      'inventory.osa.configure', 'inventory.osa.task.raise', 'inventory.osa.count.record',
      // D-11: check a direct delivery in at the door (no cash, OB-141) and keep the vendors' route sheets.
      'inventory.dsd.checkin', 'inventory.dsd.route.manage',
      // D-11: the owner approves the store computer's grant, so he must hold what it relays (no escalation, OB-36).
      'inventory.dsd.sync',
      // D-19: the owner keeps the store → zone register (zone prices stay switched off until a second person approves).
      'price.zone.manage',
      // C21: record my own fingerprint-attendance consent, and mark my own attendance (fingerprint only with consent).
      'workforce.consent.self', 'workforce.attendance.mark',
      // D-9: the owner sets the service standard per role (OB-142), and drafts the week's roster from the forecast.
      'workforce.standard.set', 'workforce.schedule.draft',
      // OB-686 (owner, 3 Nov 2026): the owner sets the labour-cost guide (his number; no built-in 12% — "not set" until he does).
      'workforce.labour.guide.set',
      // ── R3 Lane 4 — end
      // ── R3 follow-up (OB-193 to OB-200) — begin
      // OB-197 (C21): the OWNER alone records that he signed the fingerprint-attendance consent notice; until he has,
      // fingerprint attendance is not in use. No other role holds this.
      'workforce.consent.notice.sign',
      // ── R3 follow-up — end
      // ── R4 Lane 1 (pay and EPR registers) — begin
      // C15 · C16 · C19 · OB-208: read the payroll legal settings, and fill one on the CA's written confirmation (each names
      // who confirmed it). B20–B22 · OB-212: read and record the EPR registers, and set the registration / exemption /
      // brand-owner answers the CA or EPR consultant confirms. Nothing here approves, locks or releases pay (OB-209).
      'payroll.legal.read', 'payroll.legal.configure',
      'epr.register.read', 'epr.register.record', 'epr.settings.configure',
      // ── R4 Lane 1 — end
      // R4 · OB-228: the OWNER alone switches pay release on or off, with a written reason. No other role holds this.
      'payroll.release.switch',
      // ── R4 Lane 3 (customer insight, offers and demand) — begin
      // D-22: draft a batch of personal offers, and APPROVE (or reject) a batch — only a person issues an offer (P-05).
      'loyalty.offer.draft', 'loyalty.offer.approve',
      // D-22: record that a member was seen to be 18 or over (no date of birth is kept).
      'customer.age.confirm',
      // M17-FR-02 (OB-221): pay out, or let lapse, an earned referral reward — a compensating entry on the liability.
      'loyalty.referral.settle',
      // D-24 (OB-220): record and withdraw the store's festivals and local events.
      'inventory.calendar.manage',
      // ── R4 Lane 3 — end
      // ── R4 Lane 2 (online store and customer app) — begin
      // B23 · A26: set the online store's details and publish listings; WF-16: return windows, collections, counts,
      // dispositions (the refund itself stays order.refund.issue, approved by a second person).
      'online.store.read', 'online.store.manage', 'online.return.manage', 'online.return.collect',
      // ── R4 Lane 2 — end
      // ── OB-288 lane 2 · P2 (store-box offline queues) — begin
      // The box's relay hops for work done at the store with the line down — held by the owner only so he may approve
      // granting them to the store computer (no escalation, OB-36). Each route re-verifies the PERSON named from their own
      // grants and re-runs head office's rules, so these grant no dispatch, receipt, production or check of their own.
      'inventory.transfer.sync', 'production.sync', 'facilities.foodsafety.sync',
      // ── OB-288 lane 2 · P2 — end
      // ── OB-288 lane 4 · P1 (AI governance and agents) — begin
      // A person's approve/reject on an AI proposal (it commits nothing — the ordinary route still does); the AI-incident
      // register (raise, own, close); the approved-model register (AI-NFR-01: only a model that passed the evaluation); and
      // running the evaluation set (AI-NFR-09). The owner holds all four.
      'ai.proposal.decide', 'ai.incident.manage', 'ai.model.approve', 'ai.evaluation.run',
      // ── OB-288 lane 4 · P1 — end
      // ── CR-01 OI-12 (OB-712) — begin: the owner asks for an auto-approve limit (or to start auto-approval), may confirm one
      // SOMEBODY ELSE asked (never his own — the route refuses it), and may stop all auto-approval at once.
      'ai.autoapprove.read', 'ai.autoapprove.propose', 'ai.autoapprove.confirm', 'ai.autoapprove.stop',
      // ── CR-01 OI-12 — end
    ],
  },
  {
    id: STORE_MANAGER_ROLE_ID,
    name: 'Store manager', nameTa: 'கடை மேலாளர்',
    // Everything needed to run the shop, and **nothing that closes a month or grants a role**.
    // Separation of duties is not a policy document; it is which codes are absent from this list.
    permissions: [
      // OB-829 A and OB-830 A (owner, 16 Nov 2026, in writing): read goods receipts, and see supplier bills view only — so
      // the manager can be one of the two people who give these to the purchase roles (ADR-0034: both must hold it).
      'inventory.goodsreceipt.read', 'purchase.invoice.read',
      // M27-FR-03 / Item 3: record a concession docket line at the till; corrections are the engine's SoD call.
      'concession.tag.record',
      'identity.self.read', 'identity.role.request', 'org.branch.read', 'payroll.ess.self',
      // CR-01 step 4c-1 · OB-740 "B": a store manager asks for a change to what a role may do (the owner approves), or
      // approves one the owner asked for (ADR-0034).
      'identity.role.adjust',
      'catalogue.pack.read',
      'catalogue.merge.propose',
      'catalogue.category.propose',
      // OB-773 (owner, 15 Nov 2026, choice 3 B): the manager PROPOSES a change to an item, a barcode or a GST rate; it is made
      // only when the owner approves it (kind `catalogue_change`). Not `catalogue.pack.publish`: nothing changes on his word.
      'catalogue.change.propose',
      'store.pack.read',
      'ai.proposal.read', 'ai.suggestion.dismiss',
      // ── OB-288 lane 4 · P1 — begin: the manager approves or rejects A03's (and the buyer's A02) drafts — a decision on
      // record that commits nothing; the transfer, markdown or order still goes through its own route and approvals.
      'ai.proposal.decide',
      // ── OB-288 lane 4 · P1 — end
      // ── CR-01 OI-12 — begin: the manager sees the auto-approve limits and may STOP all auto-approval at once (with a
      // reason); he sets no limit and starts nothing.
      'ai.autoapprove.read', 'ai.autoapprove.stop',
      // ── CR-01 OI-12 — end
      'price.change.propose',
      'promotion.simulate', 'promotion.launch', 'promotion.read',
      'b2b.credit.check', 'b2b.account.read', 'b2b.commission.read', 'b2b.document.issue', 'b2b.document.read',
      // ── OB-288 commercial desks (M22 · M24 · M27) — begin
      // M22-FR-01: the manager who takes B2B orders READS the contract they are priced from; never proposes or approves one.
      'b2b.contract.read',
      // ── OB-288 commercial desks — end
      // ── OB-288 floor-device follow-ups (OB-375 · OB-378) — begin
      // The manager READS the kiosk minutes and the self-checkout watch numbers in force; only the owner enters them.
      'floor.settings.read',
      // ── OB-288 floor-device follow-ups — end
      // FUL-10: reads a customer's record and PROPOSES merges / household links; approving a merge is the owner's.
      'customer.profile.read', 'customer.identity.manage',
      'purchase.invoice.capture', 'purchase.invoice.match', 'purchase.commitment.read',
      'purchase.order.propose', 'purchase.order.receive', 'purchase.supplier.block',
      'purchase.performance.record', 'purchase.contract.manage',
      'purchase.import.record', 'purchase.import.read',
      // SP-7c (M06-FR-01): the purchase user PROPOSES a supplier and reads the list — never approves one, never pays one.
      'purchase.supplier.manage', 'supplier.view',
      'export.read',
      'supplier.portal.manage', 'supplier.portal.submit', 'supplier.portal.review',
      'inventory.movement.append', 'inventory.availability.read',
      // SP-3b: the store manager is the supervisor who approves (or rejects) a handheld's adjustment request — never the raiser.
      'inventory.adjustment.approve',
      // WF-08 (round 8): the store manager plans a stock count and names variance causes (approval stays a separate person).
      'inventory.count.plan',
      // D05-FR-03 (round 8): the store manager sets the online safety-stock buffer for the store.
      'inventory.online.buffer.set',
      // SP-8 (F08): the floor indent chain — a manager raises, approves (never their own) and reads the register.
      'inventory.indent.request', 'inventory.indent.approve', 'inventory.indent.read',
      'production.recipe.manage', 'production.plan.commit', 'production.release', 'production.read', 'production.cost.read',
      'pos.sale.sync', 'pos.return.sync', 'pos.sale.read', 'pos.exception.read', 'pos.return.record', 'pos.return.approve', 'pos.override.approve', 'pos.restricted.check',
      'cash.movement.record', 'cash.till.read', 'till.shift.read', 'till.overshort.review',
      'till.dayclose.sync', 'till.dayclose.read',
      'lp.case.manage', 'lp.case.read', 'lp.rule.manage',
      'customer.consent.read', 'customer.consent.write', 'privacy.request.manage', 'privacy.erasure.approve', 'privacy.erasure.execute', 'loyalty.points.read', 'loyalty.points.write', 'loyalty.member.enrol',
      'loyalty.value.issue', 'loyalty.value.redeem', 'loyalty.value.read',
      'loyalty.coupon.issue', 'loyalty.coupon.redeem', 'loyalty.coupon.read',
      'service.case.manage', 'service.case.read', 'customer.segment.read', 'customer.segment.manage',
      'customer.campaign.send', 'customer.campaign.read',
      'order.promise', 'order.reservation.read', 'order.read', 'order.lifecycle.manage', 'order.backorder.manage',
      'order.payment.record', 'order.refund.issue', 'order.refund.approve',
      // M23-FR-02 · OB-678 (owner, 2 Nov 2026, in writing): a GST credit note to a business customer counts as a refund under
      // the money limits (OB-290) — this is the authority to APPROVE one (store manager up to his refund limit, owner unlimited).
      'finance.creditnote.approve',
      // M19-FR-01 / Item 2: work any substitution-exception queue and manage them (reassign, escalation sweep).
      'order.exception.work', 'order.exception.manage',
      'delivery.attempt.record', 'delivery.run.read', 'delivery.dispatch.manage',
      'delivery.serviceability.manage', 'delivery.serviceability.read',
      'fulfilment.pack.record', 'fulfilment.pack.read',
      // HA-1: hand a wave to a picker at head office, and read a store's open assignments (the box pulls them).
      'fulfilment.wave.assign', 'fulfilment.assignment.read',
      // ── OB-288 fulfilment & delivery — begin
      // OB-313: the manager approves (or declines) an order held below the owner's contribution threshold; D09-FR-06: a
      // manager other than the proposer approves an own-fleet settlement. The owner alone enters the numbers.
      'delivery.contribution.approve', 'delivery.settlement.approve',
      // ── OB-288 fulfilment & delivery — end
      'finance.period.read', 'reporting.dashboard.read', 'reporting.report.read',
      'scrap.review.read', 'waste.view', 'count.view', 'shelf.count.record', 'shelf.count.read', 'planogram.compliance.read', 'planogram.publish', 'merchandising.space.read', 'merchandising.display.manage', 'merchandising.range.manage', 'merchandising.range.read', 'approvals.delegation.grant', 'approvals.delegation.read', 'workforce.roster.read', 'workforce.roster.manage', 'workforce.task.read', 'workforce.checklist.read', 'workforce.completion.sync', 'workforce.incentive.read', 'workforce.sop.read',
      // D-8 (R2): complete the store tasks assigned to me, in my own sign-in.
      'workforce.task.complete.own',
      'platform.health.read', 'platform.alert.manage', 'platform.alert.acknowledge', 'platform.device.manage',
      'facilities.schedule.manage', 'facilities.task.record', 'facilities.overdue.read',
      'facilities.asset.manage', 'facilities.asset.read', 'facilities.reading.record', 'facilities.incident.record',
      'compliance.obligation.manage', 'compliance.obligation.read',
      'compliance.risk.manage', 'compliance.risk.read',
      // ── OB-288 gates lane (QG-03 · QG-06 · QG-12) — begin
      // Record and read security findings, and read the gate register. Deciding a gate is the owner's (§36) — absent here.
      'compliance.finding.record', 'compliance.finding.read', 'compliance.gate.read',
      // ── OB-288 gates lane — end
      // ── OB-288 P5 (finance bridge, migration controls, integration contracts) — begin
      // M31-FR-04: the store manager records a customer's "do not contact me" at the desk (with a reason), or lifts it.
      'notification.suppression.manage',
      // ── OB-288 P5 — end
      'quality.coldchain.assess', 'quality.lottrace.read',
      'quality.recall.initiate', 'quality.recall.read',
      'quality.hold.manage', 'quality.hold.release',
      // ── Lane 2 · P1 (recall and trace) — begin
      // M10-FR-04 · OB-297: the consent-checked call list of the customers a recall must reach, and sending its SMS notice
      // once the owner has switched recall messages on.
      'quality.recall.notice.read', 'quality.recall.notice.send',
      // ── Lane 2 · P1 — end
      // ── FU-2 · OB-387 (recall "phoned" ticks) — begin
      // The store manager phones the customers on the call list and ticks each one (who, when; append-only).
      'quality.recall.notice.phoned',
      // ── FU-2 · OB-387 — end
      // ── FU-2 · OB-393 (free samples approved by a store manager other than the giver) — begin
      // Approve or reject a free sample before its stock leaves and its GST give-back is placed — never one they gave.
      'inventory.freesample.approve',
      // ── FU-2 · OB-393 — end
      // ── OB-288 lane 1 · P1 (identity, authority, configuration) — begin
      // The store manager reads the approval rules and may ask for a change — never to their own role's limits (§28).
      'approvals.rules.read', 'approvals.rules.propose',
      // ── OB-288 lane 1 · P1 — end
      // R3 lane 3: B16 — confirm a tobacco product's packs carry the warning picture; D-26 — record and answer a lot-trace request.
      'catalogue.tobacco.warning.confirm', 'quality.lottrace.request',
      'price.integrity.audit', 'selfcheckout.operate',
      'owner.alert.read', 'owner.kpi.read', 'owner.brief.manage',
      'refund.exception.read',
      'notification.send.check',
      'backup.verify.read', 'backup.drill.record', 'platform.backup.record',
      'branch.transition.evaluate', 'branch.transition.execute',
      // Round 26 · OB-97: head office staff (given ALL stores — the route refuses a one-store grant) do the "store computer
      // replaced" act; the owner approves it. Never the IT/platform role (absent there, OB-91/OB-95).
      'store.computer.replace',
      'document.template.manage', 'document.template.read', 'document.issue', 'document.retention.dispose',
      'pos.suspend.write', 'pos.suspend.read',
      'pos.quotation.write', 'pos.quotation.read',
      // ── R7-C · OB-506 (quotations rung up at the till) — begin
      'pos.quotation.convert',
      // ── R7-C · OB-506 — end
      'finance.einvoice.generate', 'finance.einvoice.read',
      'finance.gstr.generate', 'finance.gstr.read',
      // The migration operator PROPOSES a history exclusion (MG-07); only the OWNER approves it, and
      // never one they proposed themselves — so the proposer must be a role other than the owner.
      'migration.parallel.record', 'migration.parallel.read', 'migration.exclusion.propose',
      // MG-05 / MG-10 (cutover readiness, OB-239): the manager may be the load operator, accept an exception list, read a
      // load, and — when the owner names them the daily reconciler — sign a parallel-run day (the route checks the name).
      'migration.load.record', 'migration.load.accept', 'migration.load.read', 'migration.parallel.sign',
      // The manager works the night's exception list and records the totals the operator produced (MG-04 /
      // MG-06); signing a total stays the owner's and the CA's. The box's relayed decisions come in under
      // `migration.decision.sync`, which re-checks the decider's OWN authority.
      'migration.cleaning.read', 'migration.reconciliation.read',
      'migration.exception.record', 'migration.exception.resolve', 'migration.controltotal.record', 'migration.decision.sync',
      'migration.screen.read',
      // R2 C18: the manager reads the working-time limits and the statutory registers for their branches.
      'hr.compliance.read', 'hr.register.read',
      // ── R3 Lane 4 (store operations and people) — begin
      // D-14: raise and record an on-shelf availability count (a difference goes to a second person's approval).
      'inventory.osa.task.raise', 'inventory.osa.count.record',
      // D-11: check a direct delivery in at the door (no cash, OB-141) and keep the vendors' route sheets.
      'inventory.dsd.checkin', 'inventory.dsd.route.manage',
      // C21: record my own fingerprint-attendance consent, and mark my own attendance (fingerprint only with consent).
      'workforce.consent.self', 'workforce.attendance.mark',
      // D-9: the manager drafts the week's roster from the forecast and commits it (workforce.roster.manage, P-05).
      'workforce.schedule.draft',
      // ── R3 Lane 4 — end
      // ── R4 Lane 1 (pay and EPR registers) — begin
      // B20 · B21 · B22: the store manager marks own-brand packaging, records take-backs, recyclers, handovers and bin
      // counts, and reads the EPR registers; never sets the registration or brand-owner answers (`epr.settings.configure`).
      'epr.register.read', 'epr.register.record',
      // ── R4 Lane 1 — end
      // ── R4 Lane 3 (customer insight, offers and demand) — begin
      // D-22: draft a batch of personal offers (the OWNER approves it) and record a member's adult check.
      'loyalty.offer.draft', 'customer.age.confirm',
      // M17-FR-02 (OB-221): pay out, or let lapse, an earned referral reward.
      'loyalty.referral.settle',
      // D-24: record and withdraw the store's festivals and local events.
      'inventory.calendar.manage',
      // ── R4 Lane 3 — end
      // ── R4 Lane 2 (online store and customer app) — begin
      // B23: read the online store's duties and publish a complete listing; WF-16: work online returns.
      'online.store.read', 'online.store.manage', 'online.return.manage', 'online.return.collect',
      // ── R4 Lane 2 — end
      // ── OB-288 LP, workforce, facilities and adoption — begin
      // OB-301: the manager records a staff member's own customer account (never their own).
      'lp.staffaccount.record',
      // M25-FR-03/04 · QG-09 · D11-FR-06 · OB-323: assign and record training (competency by a second person), read the
      // adoption gate, read and acknowledge their own SOPs, record an emergency drill, make an appointment letter.
      'workforce.training.manage', 'workforce.adoption.read', 'workforce.help.read', 'workforce.sop.ack.self', 'hr.appointmentletter.issue',
      // ── OB-288 LP, workforce, facilities and adoption — end
    ],
  },
  {
    id: INTERNAL_COMMITTEE_ROLE_ID,
    name: 'Internal Committee member', nameTa: 'உள்ளகக் குழு உறுப்பினர்',
    // R2 C20 — the POSH Act Internal Committee. The ONLY role that may record or read a complaint: not the owner, not a
    // manager, not IT. Every read and write it makes is sealed into the audit trail. It also generates the annual report
    // (counts only) the owner files with the District Officer. A member usually holds another role too (their job).
    permissions: [
      'identity.self.read',
      'posh.complaint.record', 'posh.complaint.read', 'posh.report.generate', 'posh.report.read',
    ],
  },
  {
    id: SECURITY_REVIEWER_ROLE_ID,
    name: 'Security reviewer', nameTa: 'பாதுகாப்பு ஆய்வாளர்',
    // OB-406 (option B): the narrowest staff role — exactly what the named security reviewer needs to SIGN, and nothing else.
    //   • `compliance.risk.read` — the Risk acceptance screen and its reads (the blocked gates, the acceptances, who the
    //     reviewer is), the reviewer's own signature (`POST /v1/compliance/risks/:riskId/acceptance/review`, whose authority
    //     is the owner's naming, checked there), and the reviewer's signature on switching on a floor device (OB-407, an
    //     approval of kind `floor_device_review` that only the NAMED reviewer's counts);
    //   • `identity.self.read` — the person's own sign-in, and the approvals inbox where that floor-device signature is given.
    // No business action: no price, refund, purchase, stock, cash or till code, no `compliance.risk.manage` (register or
    // accept a risk alone), no `compliance.reviewer.name` (the owner names the reviewer), and no grant or platform code. Under
    // OB-95 it counts as a business role (it is not platform administration), so it is never held with the IT role.
    // OB-690 (owner, 4 Nov 2026): the reviewer reads the Operational alerts page and his alert inbox (`platform.health.read`,
    // reads only) and ticks an alert as seen (`platform.alert.acknowledge`) — never raises, escalates or changes a rule.
    permissions: [
      'identity.self.read',
      'compliance.risk.read',
      'platform.health.read',
      'platform.alert.acknowledge',
    ],
  },
  {
    id: 'cashier',
    name: 'Cashier', nameTa: 'கல்லாவர்',
    // The narrowest role in the product, and the one most people hold (P-07).
    permissions: [
      // M27-FR-03 / Item 3: record a concession docket line at the till; corrections are the engine's SoD call.
      'concession.tag.record',
      // PA-06 = DF-3-a: the store computer's own identity (a cashier grant at its store) reads that store's setup file.
      'store.pack.read',
      'identity.self.read', 'payroll.ess.self', 'catalogue.pack.read',
      // The store box's sync identity holds this role. It pulls the catalogue pack under `catalogue.pack.read`
      // and, since Stage C3b, the migration screen's feed under `migration.screen.read` — a READ of the
      // register the box's own screen shows; it grants no decision (those stay with the decider's own grants).
      'migration.screen.read',
      'pos.sale.sync', 'pos.return.sync', 'migration.decision.sync', 'pos.sale.read', 'pos.return.record', 'pos.restricted.check',
      // M27-FR-03 hop: the box relays the till's concession docket lines to the synced route under this identity.
      'concession.tag.sync',
      // SP-2a hop: the box relays approvals DECIDED on the manager's screen to the cloud's decisions register under
      // this identity. The route re-verifies the DECIDER's own authority from their grants — this grants no decision.
      'approvals.decision.sync',
      // SP-2b hops: the box relays deliveries booked in and blind counts captured on the manager's screen. The routes
      // re-verify the RECEIVER / COUNTER and own every judgement (rules, cost, expected, threshold) — these grant nothing.
      'inventory.receipt.sync', 'inventory.count.sync',
      // SP-3a hop: the box relays the warehouse handheld's put-aways and picks to the synced movement route.
      'inventory.movement.sync',
      // SP-3c-i hop: the box relays the PICKER handheld's line outcomes and wave packs to head office's wave register. The
      // routes re-verify the PICKER / PACKER from THEIR grants and record-and-flag — this grants no pick or pack of its own.
      'fulfilment.pick.sync',
      // HA-1: the box PULLS the store's open wave and route assignments for its picker and driver phones — a read of what head
      // office handed this store; it grants no assignment of its own.
      'fulfilment.assignment.read',
      // SP-3c-ii hop: the box relays the DRIVER handheld's stop outcomes, end-of-shift settlement and counted cash handover to
      // head office's route register. The routes re-verify the DRIVER from THEIR grants, run the order's own state machine and
      // record-and-flag — this grants no delivery, settlement or cash authority of its own.
      'delivery.stop.sync',
      // SP-8 (F08): floor staff raise an indent for the shelf and read where it is; a different person approves and issues.
      'inventory.indent.request', 'inventory.indent.read',
      // SP-8b hop: the box relays the floor's indent and its independent receipt from the served Indents screen.
      'inventory.indent.sync',
      // SP-8c-ii hop: the box relays the shelf count taken on the merchandising screen. The route re-verifies the COUNTER
      // from their grants and judges the shelf against head office's own map — this grants no count of its own.
      'shelf.count.sync',
      // PF-07 hop: the box relays the till's voids (with the reason and the cashier it verified) to head office's
      // loss-prevention record, where the store's rules run on them — this grants no case or rule authority of its own.
      'lp.activity.sync',
      // SP-3b hop: the box relays the handheld's adjustment REQUESTS; the route records them pending — this grants no approval.
      'inventory.adjustment.sync',
      // SP-4c hop: the box relays the till's cash movements and shift closes (F10). The routes re-verify the custodian /
      // cashier from THEIR grants and record-and-flag — these grant no cash authority of their own.
      'cash.movement.sync', 'till.shift.sync',
      // SP-7a hop: the box relays supplier invoices captured on the buyer's screen. The route re-verifies the CAPTURER and
      // the APPROVER from THEIR grants and record-and-flags — this grants no capture or approval of its own.
      'purchase.invoice.sync',
      // M01-FR-02: the box pulls the PUBLISHED document templates (the receipt header/footer in force) into the
      // lane's pack under this identity — a read of what head office put in force, never of drafts or names.
      'org.template.pull',
      'cash.movement.record', 'cash.till.read', 'till.shift.read',
      'customer.consent.read', 'loyalty.points.read', 'loyalty.points.write',
      'loyalty.value.issue', 'loyalty.value.redeem', 'loyalty.value.read',
      'loyalty.coupon.redeem', 'loyalty.coupon.read',
      // ── Round 4c · OB-560 (owner, 31 Oct 2026, option A) — begin: the cashier enrols a customer at the till's counter (the
      // Loyalty page: the customer's own consent, their number checked on their own phone). Enrolling grants no points,
      // no price and no money; leaving the programme stays the customer's own choice, recorded by the same word.
      'loyalty.member.enrol',
      // ── Round 4c · OB-560 — end
      // M19-FR-01 / Item 2: the service desk works the customer-service exception queue (a short-picked line —
      // the customer got less than they ordered). Which queues a role staffs is decided in
      // services/orders/src/exception-ownership.ts; this only opens the door, and never to reassign or sweep.
      'order.exception.work',
      // D-8 (R2): floor staff complete the store tasks assigned to THEM, in their own sign-in (only the assignee may).
      'workforce.task.complete.own',
      // ── R3 Lane 4 (store operations and people) — begin
      // C21: record my own fingerprint-attendance consent, and mark my own attendance (fingerprint only with consent).
      'workforce.consent.self', 'workforce.attendance.mark',
      // ── R3 Lane 4 — end
      // ── OB-288 LP, workforce, facilities and adoption — begin
      // M25-FR-04: a cashier reads the SOPs for their own role and acknowledges them, for themselves only.
      'workforce.help.read', 'workforce.sop.ack.self',
      // ── OB-288 LP, workforce, facilities and adoption — end
    ],
  },
  {
    id: PLATFORM_ADMIN_ROLE_ID,
    name: 'Platform administrator', nameTa: 'தள நிர்வாகி',
    // §28 / M33-FR-01 / SEC-11 — the platform-administration function, held *apart* from running
    // the shop. This role runs the platform: settings and feature flags, devices/terminals and app
    // versions (including the remote kill of a broken release, A-10), time-bound support access,
    // tenant export, branding, and licence/entitlements. It **posts no business transaction**.
    //
    // Separation of duties here is not a policy paragraph; it is the shape of this list. Every code
    // below is in the `platform.*` namespace (plus the universal self-read), and *not one*
    // `pos.*`, `cash.*`, `finance.*`, `price.*`, `purchase.*`, `loyalty.value.*`, `scrap.*`,
    // `order.*` or `inventory.*` committing code is present — nor `identity.role.grant`, which is
    // the owner's maker-checker authority. The refusal that an administrator cannot bank a sale,
    // post a journal, approve a purchase order or grant a role is exactly that absence, enforced by
    // the same default-deny kernel as every other role (proved in
    // tests/security/the-platform-admin-cannot-post-a-business-transaction.test.ts).
    permissions: [
      // M35-FR-01: the operator (or the backup script under the operator's credential) records each backup as a fact.
      'platform.backup.record',
      'identity.self.read',
      'platform.health.read',
      'platform.alert.manage', 'platform.alert.acknowledge',
      'platform.device.manage',
      'platform.flag.read', 'platform.flag.write',
      'platform.support.request', 'platform.support.grant', 'platform.support.read',
      'platform.setup.read', 'platform.setup.write',
      'platform.tenant.export',
      'platform.branding.read', 'platform.branding.write',
      'platform.entitlement.read', 'platform.entitlement.manage',
      'platform.plan.read', 'platform.subscription.read', 'platform.billing.webhook',
      'platform.job.read', 'platform.job.manage',
      'platform.service.read', 'platform.service.manage',
      'platform.partner.manage', 'platform.partner.read',
      // OB-15-c · M02-FR-01: give a NAMED person — never a shared account, never somebody already holding a role — a
      // sign-in at the identity server, and see who has one. It grants no authority: roles stay the owner's
      // maker-checker act (`identity.role.grant` is absent here, by design).
      'platform.person.provision', 'platform.person.read',
      // ── OB-288 P4 (multi-tenant SaaS and rollout) — begin
      // M36-FR-01: read the usage meter. M36-FR-03: ASK to close the shop's account (the owner approves).
      'platform.metering.read', 'platform.tenant.close',
      // ── OB-288 P4 — end
    ],
  },
  {
    id: 'accountant',
    name: 'Accountant', nameTa: 'கணக்காளர்',
    // Posts journals; **cannot close the period they posted into** — that refusal is in the
    // finance service and this list is what makes it reachable rather than theoretical.
    permissions: [
      'identity.self.read', 'payroll.ess.self',
      // OB-830 A (owner, 16 Nov 2026, in writing): see supplier bills, view only — the accountant already matches bills.
      'purchase.invoice.read',
      // CR-01 OI-12 (OB-712; the second person per OB-659): the accountant confirms or refuses an auto-approve limit the
      // owner asked for. Asks for none and stops nothing.
      'ai.autoapprove.read', 'ai.autoapprove.confirm',
      'finance.journal.post', 'finance.posting.configure', 'finance.period.read', 'finance.period.sign', 'finance.creditnote.issue',
      'settlement.batch.import', 'settlement.review.read', 'settlement.investigation.manage',
      // M19-FR-01 / Item 2: the finance / payment-reconciliation exception queue (which queues a role staffs is
      // decided in services/orders/src/exception-ownership.ts; this permission only opens the door).
      'order.exception.work',
      'lp.case.read',
      // The §28 authority to approve a store day-close REOPEN (M14-FR-04) — finance oversight signs off
      // reopening a locked trading day; the store manager who reopens must be a different person.
      'till.dayclose.read', 'till.dayclose.approve',
      'b2b.account.manage', 'b2b.account.read', 'b2b.receivable.record', 'b2b.credit.check',
      'b2b.commission.record', 'b2b.commission.read', 'b2b.document.read',
      'concession.contract.manage', 'concession.sale.record', 'concession.charge.read', 'concession.tag.record',
      'scrap.sale.record', 'scrap.review.read',
      'purchase.invoice.match', 'purchase.commitment.read', 'purchase.import.read',
      // SP-7c (M06-FR-01 "Purchase Approver / Finance approve supplier + bank" · M23-FR-01): finance approves a supplier
      // somebody else proposed, reads the list, and records / approves a payment.
      'purchase.supplier.approve', 'purchase.supplier.pay', 'supplier.view',
      'export.read', 'audit.retention.read',
      'reporting.dashboard.read', 'reporting.report.read',
      // GT-05 (MG-07): finance reads the migrated history it reconciles against.
      'migration.history.read',
      // ── R3 lane 1 (GST liability and returns) ──
      // A14: the accountant records a reverse-charge purchase (the self-invoice follows from the CA's heads) and marks its
      // tax paid in cash with the challan; never configures a head or switches reverse charge on.
      'finance.rcm.read', 'finance.rcm.record', 'finance.rcm.pay',
      // OB-192 "A" (owner, 18 Oct 2026): the accountant may OPEN the GST returns page — view only. GSTR-3B, the controls,
      // the filing calendar and the annual return are read with `finance.gstr.read`; locking, amending, filing and the
      // switches stay with the owner (`finance.gstr.generate` / `.approve` / `.submit`, the switch codes — none here).
      'finance.gstr.read',
      // ── end R3 lane 1 ──
      // ── R3 lane 2 (A17 · A24 · C14) ── the accountant uploads the GSTR-2B (OB-145 "A") and works the ITC review; reads
      // TDS and records its challans; records and reads card / UPI disputes. Never switches TDS on (the owner's act).
      'finance.itc.import', 'finance.itc.read', 'finance.itc.action',
      'finance.tds.read', 'finance.tds.challan.record',
      'payment.dispute.record', 'payment.dispute.read',
      // ── end R3 lane 2 ──
      // ── OB-288 lane 1 · P1 — begin: the accountant reads the approval rules, may ask for a change, and reviews access.
      'approvals.rules.read', 'approvals.rules.propose', 'identity.access.review',
      // ── OB-288 lane 1 · P1 — end
      // ── OB-288 P2 (catalogue, pricing and product legal guards) — begin
      // M03-FR-03 §28 "tax change with Finance approval": the accountant approves a GST rate change the catalogue keeper asked for.
      'catalogue.tax.approve',
      // ── OB-288 P2 — end
      // ── OB-288 LP, workforce, facilities and adoption — begin
      // M15-FR-03: the accountant records an employee's salary account (never their own) for the duplicate-account control.
      'hr.salaryaccount.record',
      // M25-FR-04: the accountant reads the SOPs for their own role and acknowledges them.
      'workforce.help.read', 'workforce.sop.ack.self',
      // ── OB-288 LP, workforce, facilities and adoption — end
      // ── OB-288 commercial desks (M22 · M24 · M27) — begin
      // M22-FR-01: the accountant proposes B2B contracts and approves the owner's (never their own) — Finance's half of
      // "contract/credit changes approved". The credit override above a limit stays the owner's (OB-290).
      'b2b.contract.manage', 'b2b.contract.read',
      // ── OB-288 commercial desks — end
      // ── OB-288 round 3 — begin
      // OB-395 (owner, 26 Oct 2026): the accountant READS head office's company and branch names (GET /v1/org/nodes) so
      // the Company report shows its figures for them. Read only — no org write (`platform.setup.write`) comes with it.
      'org.branch.read',
      // ── OB-288 round 3 — end
      // ── R10-A · OB-542 · OB-543 (owner, 28 Oct 2026) — begin
      // OB-542: the accountant approves a quotation the OWNER himself makes on a product with no known floor (never received
      // at a cost). Only that kind: anyone else's such quotation still needs the owner (OB-532).
      'pos.quotation.nofloor.ownerquote.approve',
      // OB-543: the accountant reads the goods-receipt screen — least privilege: its own narrow word opens ONLY the screen's
      // receipt list (GET /v1/inventory/goods-receipt-review), not the stock reads `inventory.availability.read` opens. The
      // bill-match word (`purchase.invoice.match`) the accountant already holds above; head office still refuses the person
      // who received the goods (`self_match`).
      'inventory.goodsreceipt.read',
      // ── R10-A · OB-542 · OB-543 — end
      // ── R11-A · OB-602 (owner, 28 Oct 2026) — begin: the accountant approves a quotation BELOW the margin floor that the
      // OWNER himself makes. Only that kind: anyone else's below-floor quotation still needs the owner (`price.change.approve`).
      'pos.quotation.belowfloor.ownerquote.approve',
      // ── R11-A · OB-602 — end
      // ── Round 4c · OB-613 (owner, 31 Oct 2026) — begin: the accountant is the second approver when the OWNER himself asks
      // to change the business structure, move a till's bill numbers to a replacement store computer, or change an
      // approval rule (never a change to the accountant's own limits). Only those owner-raised requests: anyone else's
      // still needs the owner.
      'org.structure.ownerrequest.approve', 'store.computer.replace.ownerrequest.approve', 'approvals.rules.ownerrequest.approve',
      // OB-679 (owner, 2 Nov 2026, in writing): the accountant approves a GST credit note the OWNER raised, at any amount.
      'finance.creditnote.ownerrequest.approve',
      // ── Round 4c · OB-613 — end
      // ── W4 · M11-FR-02 §28 "costing reviewed by Finance" — begin: the accountant READS what each production run's output
      // cost and its yield exceptions (GET /v1/production/costs). Its own narrow word: no production board, plan, recipe,
      // run, release or cost registration comes with it.
      'production.cost.read',
      // ── W4 · M11-FR-02 — end
    ],
  },
  {
    id: 'chartered_accountant',
    name: 'Chartered accountant', nameTa: 'பட்டயக் கணக்காளர்',
    // M23 / C-01 / MG-06 — the external professional who signs the FINANCE and TAX control totals at
    // migration. Deliberately the narrowest of the sign-off roles: it may read the reconciliation and
    // the verification report, and it may sign — and **nothing else**. The rule that a store manager,
    // however senior, cannot sign a tax total is enforced in the reconciliation engine
    // (`packages/migration/src/reconcile.ts` `signControlTotal`, CA_ONLY), and this role is what makes
    // that refusal reachable rather than theoretical: the CA is the one holder for whom it passes.
    permissions: [
      'identity.self.read',
      'migration.reconciliation.read',
      'migration.verification.read',
      'migration.controltotal.sign',
      'migration.verification.sign',
      'migration.parallel.read',
      // MG-06: the CA reads the load record a total came from (who ran it, what was quarantined) before signing it.
      'migration.load.read',
      // ── R3 lane 1 (GST liability and returns) ──
      // A14 · OB-143 "A": the CA alone lists the reverse-charge heads (code, rate, notification entry) and reads them.
      'finance.rcm.configure', 'finance.rcm.read',
      // OB-192 "A" (owner, 18 Oct 2026): the CA may OPEN the GST returns page — view only; nothing that locks, files,
      // amends or switches.
      'finance.gstr.read',
      // ── end R3 lane 1 ──
      // ── R3 lane 2 · A24 · OB-143 "A" ── the CA fills the TDS payee / section / rate list and reads the register; the
      // owner alone switches it on. Nothing else.
      'finance.tds.configure', 'finance.tds.read',
      // ── end R3 lane 2 ──
      // ── R4 Lane 1 (pay and EPR registers) — begin
      // C15 · C16 · C19 · OB-208: the CA fills the payroll legal settings (EPF / ESI rates, ceilings and headcount
      // thresholds; normal hours; the overtime multiplier; minimum-wage classes; the payslip particulars) and reads them.
      // B20–B22 · OB-212: the CA (or EPR consultant through the CA) records the EPR registration and brand-owner answers
      // and reads the registers. Nothing else.
      'payroll.legal.read', 'payroll.legal.configure', 'epr.register.read', 'epr.settings.configure',
      // ── R4 Lane 1 — end
      // ── OB-288 P4 (multi-tenant SaaS and rollout) — begin
      // C9 · OB-324: the CA sets the customer-data volume threshold (with its basis) and reads the watch. Nothing else.
      'privacy.volume.read', 'privacy.volume.threshold.set',
      // ── OB-288 P4 — end
    ],
  },
  {
    id: 'customer',
    name: 'Customer (storefront login)', nameTa: 'வாடிக்கையாளர் (கடை உள்நுழைவு)',
    // M20 / §35 — the second role held by a party OUTSIDE the business: a customer signed into the storefront
    // app. As narrow as the supplier's: it may PLACE an order for itself (which reserves stock and records the
    // checkout's payment answer — the same engines the desk uses, hard rule #3 enforced at the door) and READ
    // its own orders, scoped server-side from what the order records about who placed it — never from an id in
    // the request. No `order.*` desk codes, no `pos.*`, no `cash.*`: a customer cannot move another customer's
    // order, confirm or pick anything, or see the shop's registers. A request for another customer's order is
    // refused AND recorded (hard rule #6).
    permissions: [
      'identity.self.read',
      'storefront.order.place', 'storefront.order.read',
      // FUL-06: the customer's OWN consent and data-subject requests, scoped from the session (never an id sent).
      'customer.privacy.self',
      // ── OB-288 P2 (catalogue, pricing and product legal guards) — begin
      // M03-FR-04: the shop's approved substitutes for a product, shown in the app; D02-FR-04: a search that found nothing
      // (the words only — never who searched).
      'catalogue.substitutes.read', 'catalogue.search.miss.record',
      // ── OB-288 P2 — end
    ],
  },
  {
    id: 'supplier',
    name: 'Supplier (portal login)', nameTa: 'சப்ளையர் (போர்ட்டல் உள்நுழைவு)',
    // M24-FR-01 / §35 — the ONE role held by a party OUTSIDE the business: a supplier logging into the
    // portal to see its own orders and statement. Deliberately the narrowest external role in the product,
    // narrower even than the chartered accountant: it may read ITS OWN portal data and nothing else.
    //
    // Separation is the shape of this list. `supplier.portal.self` is a READ of the caller's own rows,
    // scoped server-side from the session's partner binding (the routes never trust a partner id in the
    // request); it is NOT `supplier.portal.manage`/`.review` (those are the BUYER's configure/review
    // authority) nor `.submit` (buyer-operated today). No `pos.*`, `cash.*`, `finance.*`, `purchase.*`
    // committing code is present — a supplier cannot post a business transaction, only see its own.
    permissions: [
      'identity.self.read',
      'supplier.portal.self',
      // SF-09 (Batch 2): the supplier SUBMITS its own documents (an invoice, an ASN) — scoped to its login's partner binding,
      // kept for a buyer's review, never taking effect on its own. Not a business transaction: a buyer decides.
      'supplier.portal.self.submit',
    ],
  },
  {
    id: 'b2b_customer',
    name: 'Business customer (portal login)', nameTa: 'வணிக வாடிக்கையாளர் (போர்ட்டல் உள்நுழைவு)',
    // M22-FR-04 / §35 — the THIRD role held by a party outside the business: a business customer (a caterer, a
    // canteen) logging into the portal to see its own account, invoices, statement and documents. As narrow as
    // the supplier's: `b2b.portal.self` is a READ of the caller's own rows, scoped server-side from the stored
    // login binding a member of staff made (the routes never trust a customer id in the request). None of the
    // `b2b.*` staff codes — a customer cannot set its own credit limit, record an invoice or issue a document.
    permissions: [
      'identity.self.read',
      'b2b.portal.self',
    ],
  },
  {
    id: 'concessionaire',
    name: 'Concessionaire (counter login)', nameTa: 'சலுகைக் கடைக்காரர் (கவுன்டர் உள்நுழைவு)',
    // M27-FR-02 "only the concessionaire accesses it" · OB-676 "A" (owner, 2 Nov 2026, in writing) — the FOURTH role held by
    // a party outside the business: a concessionaire trading a counter inside the store, signed in to see its OWN counter's
    // sales, stock and invoices. As narrow as the supplier's: `concession.portal.self` is a READ of the caller's own rows,
    // scoped server-side from its approved outside-login invite (the routes never trust a concessionaire id in the
    // request). None of the `concession.*` staff codes — it cannot record a sale, change a contract or issue an invoice.
    permissions: [
      'identity.self.read',
      'concession.portal.self',
    ],
  },
  {
    id: PROVIDER_RELAY_ROLE_ID,
    name: 'Message provider relay (machine)', nameTa: 'செய்தி வழங்குநர் ரிலே (இயந்திரம்)',
    permissions: ['notification.delivery.report'],
  },
  {
    // PA-12 round 6: the backup job's OWN machine identity. The job reports its outcome — success and failure — and
    // nothing else: no business data, no health raise, no alert rules. The operator provisions its sign-in (never in the
    // repo, hard rule #4: docs/runbooks/backup-and-recovery.md); the owner approves the grant (he holds the permission).
    id: BACKUP_JOB_ROLE_ID,
    name: 'Backup job (machine)', nameTa: 'காப்புப் பணி (இயந்திரம்)',
    permissions: ['platform.backup.record'],
  },
  // ── OB-288 P6 (store floor devices and self-checkout) — begin
  {
    // R8-4 to R8-7: the floor-device gateway's OWN machine identity — carries signed device batches, and nothing else.
    id: FLOOR_DEVICE_GATEWAY_ROLE_ID,
    name: 'Floor-device gateway (machine)', nameTa: 'தள சாதன நுழைவாயில் (இயந்திரம்)',
    permissions: ['device.event.ingest'],
  },
  // ── OB-288 P6 — end
  // ── OB-288 integration follow-ups — begin
  {
    // OB-331: the CI scanner's OWN machine identity — pushes a scan's findings report to the register, and nothing else.
    id: FINDINGS_PUSH_ROLE_ID,
    name: 'CI findings push (machine)', nameTa: 'CI கண்டுபிடிப்புகள் அனுப்பல் (இயந்திரம்)',
    permissions: ['compliance.finding.push'],
  },
  // ── OB-288 integration follow-ups — end
  // ── OB-423 (QG-10 release evidence) — begin
  {
    // OB-423: the release script's OWN machine identity — adds a release's QG-10 evidence line to the gate register, and
    // nothing else (least privilege: not even a read of the register).
    id: QG10_EVIDENCE_PUSH_ROLE_ID,
    name: 'Release QG-10 evidence (machine)', nameTa: 'வெளியீடு QG-10 சான்று (இயந்திரம்)',
    permissions: ['compliance.qg10.evidence.push'],
  },
  // ── OB-423 — end
  {
    id: STORE_COMPUTER_ROLE_ID,
    name: 'Store computer', nameTa: 'கடைக் கணினி',
    permissions: [
      // what it PULLS: its own setup, the published catalogue and templates, and the feeds the store's screens serve
      'store.pack.read', 'catalogue.pack.read', 'org.template.pull', 'inventory.indent.read', 'fulfilment.assignment.read',
      'loyalty.points.read', 'migration.screen.read',
      // what it REPORTS about its own store — how far each queue has synced, what it holds and has not sent (round 6 · EA-01)
      'store.computer.report',
      // what it RELAYS from the till and the store's screens and phones (head office re-verifies each person named)
      'pos.sale.sync', 'pos.return.sync', 'till.dayclose.sync', 'till.shift.sync', 'cash.movement.sync',
      'workforce.completion.sync', 'concession.tag.sync', 'approvals.decision.sync', 'delivery.stop.sync', 'fulfilment.pick.sync', 'inventory.movement.sync', 'inventory.receipt.sync',
      'inventory.adjustment.sync', 'inventory.count.sync', 'inventory.indent.sync', 'purchase.invoice.sync', 'shelf.count.sync',
      'migration.decision.sync', 'lp.activity.sync',
      // CR-01 step 4a · ADR-0033: a privilege change confirmed by the person's own PIN on the store PC's office screens,
      // sealed there with the dedicated privilege-seal key. Head office checks the seal and re-runs the PERSON's own route
      // as that person (their authority, §28 two people) — these grant nothing themselves.
      'identity.grants.sync', 'identity.people.sync',
      // R3 Lane 4 · D-11: a direct delivery checked in on the warehouse handheld (head office re-verifies the receiver).
      'inventory.dsd.sync',
      // ── R4 gap lane "driver" (WF-16) — begin
      // A return collection recorded on the driver's phone (head office re-verifies the driver, the booking and the quantities).
      'online.return.collect.sync',
      // ── R4 gap lane "driver" — end
      // ── OB-288 lane 2 · P2 (store-box offline queues) — begin
      // A transfer sent or counted in, a production or weighed run, a batch released for sale, and a food-safety check
      // recorded with the line down (§31) — head office re-verifies each person and re-runs its own rules.
      'inventory.transfer.sync', 'production.sync', 'facilities.foodsafety.sync',
      // What the box PULLS so that work can be done with the line down: the production board and recipes, the food-safety
      // checks in force for its store, and the transfers with an end at its store (reads only).
      'production.read', 'facilities.overdue.read', 'inventory.availability.read',
      // ── OB-288 lane 2 · P2 — end
      // ── OB-288 integration follow-ups — begin
      // OB-333: a NARROW release-only right — relay a quality-hold RELEASE a person decided at the store (head office
      // re-checks that person's own quality.hold.release), and read which batches are held. Never place a hold.
      'quality.hold.release.sync',
      // M10-FR-02 "evidence captured offline; queued": relay a quality SAMPLE a person recorded on a held batch at the store
      // (head office re-checks that person's own quality.hold.manage, and that the hold is still the one the store saw).
      'quality.sample.record.sync',
      // ── OB-288 integration follow-ups — end
      // ── OB-288 customer & delivery follow-ups — begin
      // OB-350: bring a customer's scan-and-go basket up at a till lane, for the cashier the box verified — once. The till
      // re-prices every line from its own pack; nothing here takes money.
      'storefront.scango.recall',
      // ── OB-288 customer & delivery follow-ups — end
      // ── OB-288 LP, workforce, facilities and adoption — begin
      // M25-FR-04 "help works offline": the box pulls the help library for its help page and relays an acknowledgement a
      // person gave there (head office re-checks that person's own right to acknowledge).
      'workforce.help.pull', 'workforce.sop.ack.sync',
      // M26-FR-02 "readings cache/queue" · M28-FR-01 "queued; approval on sync": the box pulls its store's monitored
      // equipment and relays a manual reading and a captured stock loss (head office re-checks each person; a big loss
      // waits there for a second person).
      'facilities.asset.read', 'facilities.reading.sync', 'inventory.writeoff.sync',
      // ── OB-288 LP, workforce, facilities and adoption — end
      // ── OB-288 wave-5 follow-ups — begin
      // OB-365: what it RELAYS of its own till sign-in log — sign-ins, refusals and sign-outs; never a token or a PIN.
      'identity.tillsignin.sync',
      // ── OB-288 wave-5 follow-ups — end
      // ── OB-288 P6 (store floor devices and self-checkout) — begin
      // R8-3 · R8-7: the box relays a paid self-checkout basket's evidence (head office re-checks the colleague it names).
      'selfcheckout.basket.sync',
      // ── OB-288 P6 — end
      // ── OB-288 floor-device follow-ups (OB-373) — begin
      // OB-373: the box relays each copy of a bill printed at its tills by number (head office re-checks the person it names).
      'pos.billcopy.sync',
      // ── OB-288 floor-device follow-ups — end
      // ── Round 7 · R7-D (OB-507) — begin
      // M25-FR-01: an attendance mark (clock-in / clock-out) a person made on the store computer's self-service page with the
      // line down (head office re-checks that person's own right to mark, their store, and refuses a conflict by name).
      'workforce.attendance.sync',
      // ── Round 7 · R7-D — end
      // the GST portal's poll/verify, relayed for the operator (no maker-checker decision; re-authorised on this permission)
      'finance.einvoice.generate',
      // ── R7-C · OB-506 (quotations rung up at the till) — begin
      // The cashier keys a quotation's number at the till; the box asks head office to CONVERT it (once — a second bill is
      // told which bill has it) and the till rings the lines. Convert only: the box never issues or withdraws a quotation.
      'pos.quotation.convert',
      // ── R7-C · OB-506 — end
      // ── R8-B · OB-523 (a cancelled bill frees its quotation) — begin
      // The till cancels a bill that rang a quotation up; the box relays the release (queued on its disk, sent once) and head
      // office frees the quotation — only from the bill it is on. Free only: the box never issues or withdraws a quotation.
      'pos.quotation.free',
      // ── R8-B · OB-523 — end
      // ── R9-B · OB-537 (handheld records carry their build) — begin
      // A queue till's basket stays on the box; the box relays the build it was made on (queued on its disk, sent once) and
      // head office flags a withdrawn or too-old one. Report only: nothing here changes a basket, a version or stock.
      'platform.handheldbuild.sync',
      // ── R9-B · OB-537 — end
    ],
  },
];


// ── Round 4c · OB-615 → OB-622 / OB-623 / OB-571 (wave 2) — begin ─────────────────────────────────────────────────────
// The roadmap §28 roles for buying, stock and online orders, each written with exactly the roadmap's SCOPE, MAY and MUST
// NOT, every permission word with the reason it is there, and the words deliberately LEFT OUT with theirs.
//
//   • OB-615 (owner, 31 Oct 2026): the four buying and stock roles were written down and held back until the owner had read
//     their permissions. OB-622 (owner, 1 Nov 2026, in writing): "all four approved as shown" — they are LIVE: they can be
//     given on Users & roles through the normal maker-checker grant. The Purchase approver has NO money limit until the
//     owner sets one on the Approval rules page: its row is absent from the limits in force, so `authorityOf` says
//     "not set" and the purchase-order routes approve no money for it (packages/approvals/src/authority-rules.ts).
//   • OB-623 (owner, 1 Nov 2026, in writing): the Receiver/QC and the Warehouse user hold the stock-movement word, but each
//     may post ONLY its own kinds of movement — judged on head office's server for every route that word opens
//     (services/api/src/w2-movement-jobs.ts). The owner and the store manager keep what they have.
//   • OB-571 (owner, 31 Oct 2026, in writing — "A"): the roadmap's Picker/Delivery row (§28: assigned orders;
//     pick/pack/deliver/proof/COD; cannot change catalogue price or reroute without policy) as a Picker role and a Delivery
//     role, so a picker and a driver can each use their own handheld. Each holds the ONE word its phone's job needs — the
//     word the phone sign-in asks for and head office re-checks on every record (edge/store-edge/src/handheld-sign-in.ts).
//
// Every word here is one a route already checks; nothing new is invented. The words every member of staff holds for
// themselves (their own sign-in, their own payslip and rota) are the first two of each role.

const selfService: readonly WaitingPermission[] = [
  { permission: 'identity.self.read', why: 'Sign in and see what they themselves may do.' },
  { permission: 'payroll.ess.self', why: 'See their own payslip and their own rota — the same as every member of staff.' },
];

/**
 * OB-941 (owner, 2 Dec 2026, in writing — question 1, "A"): the six roles below read Help and procedures and acknowledge a
 * sheet, with the two words the cashier holds for it (M25-FR-04). The built-in catalogue is what head office enforces at
 * every start (with the shop's recorded two-person adjustments applied on top), so this is the change itself.
 */
const helpAndProcedures: readonly WaitingPermission[] = [
  { permission: 'workforce.help.read', why: 'Open Help and procedures and read the sheets for their own role — the same as the cashier (OB-941, owner, 2 Dec 2026, in writing).' },
  { permission: 'workforce.sop.ack.self', why: 'Press "I have read this" on a sheet — for themselves only, never for anybody else (OB-941, owner, 2 Dec 2026, in writing).' },
];

/** A roadmap §28 role, written in full — what the Users & roles page and the owner read; the catalogue carries its words. */
export interface Section28Role extends RoleAwaitingOwnerApproval {
  /** The owner's written decision that made the role live. */
  readonly liveBy: string;
}

const section28Role = (r: Omit<Section28Role, 'permissions'>): Section28Role =>
  Object.freeze({ ...r, permissions: Object.freeze(r.words.map((w) => w.permission)) });

export const PURCHASE_USER_ROLE_ID = 'purchase_user';
export const PURCHASE_APPROVER_ROLE_ID = 'purchase_approver';
export const RECEIVER_QC_ROLE_ID = 'receiver_qc';
export const WAREHOUSE_USER_ROLE_ID = 'warehouse_user';
export const PICKER_ROLE_ID = 'picker';
export const DELIVERY_ROLE_ID = 'delivery_driver';

export const SECTION_28_ROLES: readonly Section28Role[] = Object.freeze([
  section28Role({
    id: PURCHASE_USER_ROLE_ID, name: 'Purchase user', nameTa: 'கொள்முதல் பயனர்', liveBy: 'OB-622 (owner, 1 Nov 2026, in writing)',
    roadmap: { scope: 'Assigned suppliers/categories', may: 'Requisition/RFQ/PO draft', mustNot: 'Cannot receive, match and pay same transaction' },
    limitedBy: ['suppliers', 'categories'],
    words: [
      ...selfService,
      ...helpAndProcedures,
      { permission: 'org.branch.read', why: 'See the stores, to say which store an order is for.' },
      { permission: 'catalogue.pack.read', why: 'See the products, to put them on a requisition or a draft order.' },
      { permission: 'supplier.view', why: 'See the supplier list, to choose who to ask.' },
      { permission: 'purchase.commitment.read', why: 'See the requisitions, the quotes side by side, and the orders already placed (read only).' },
      { permission: 'purchase.order.propose', why: 'Raise a requisition, record a supplier\'s quote (RFQ) and draft a purchase order — every draft still needs a Purchase approver; and change the reorder settings (owner, 1 Nov 2026).' },
      { permission: 'inventory.availability.read', why: 'READ the stock (read only) so Buying → Reorder shows what is on hand and sold beside the reorder settings (OB-943, owner, 2 Dec 2026, in writing). It moves, counts or adjusts no stock: every movement, count and adjustment asks for other words, which this role does not hold.' },
    ],
    withheld: [
      { permission: 'purchase.supplier.manage', why: 'Adding or editing a supplier stays with the store manager (owner, 1 Nov 2026).' },
      { permission: 'purchase.order.approve', why: 'Approving an order is the Purchase approver\'s.' },
      { permission: 'purchase.order.receive', why: 'MUST NOT receive the same order — receiving is the Receiver/QC\'s.' },
      { permission: 'purchase.invoice.capture', why: 'MUST NOT match the same order — entering a supplier bill is kept apart.' },
      { permission: 'purchase.invoice.match', why: 'MUST NOT match the same order — matching a bill is Finance\'s.' },
      { permission: 'purchase.supplier.pay', why: 'MUST NOT pay the same order — paying a supplier is Finance\'s.' },
    ],
    // Answered by the owner, 1 Nov 2026: no supplier.manage (the manager keeps adding and editing suppliers); reorder settings yes.
    questions: [],
  }),
  section28Role({
    id: PURCHASE_APPROVER_ROLE_ID, name: 'Purchase approver', nameTa: 'கொள்முதல் ஒப்புதல் அளிப்பவர்', liveBy: 'OB-622 (owner, 1 Nov 2026, in writing)',
    roadmap: { scope: 'Configured limits', may: 'PO/contract/rate approval', mustNot: 'Cannot approve own supplier/bank creation' },
    limitedBy: ['money limit'],
    words: [
      ...selfService,
      ...helpAndProcedures,
      { permission: 'org.branch.read', why: 'See the stores an order is for.' },
      { permission: 'catalogue.pack.read', why: 'See the products on an order before approving it.' },
      { permission: 'supplier.view', why: 'See the supplier an order or contract is with.' },
      { permission: 'purchase.commitment.read', why: 'See the orders, quotes, contracts and what is already committed (read only).' },
      { permission: 'purchase.order.approve', why: 'Approve, issue or cancel a purchase order (and a standing order) — up to the money limit the owner sets for this role on the Approval rules page; until he sets one it is "not set" and approves no money.' },
      { permission: 'purchase.supplier.approve', why: 'One permission for supplier deals (owner, 1 Nov 2026): approve a supplier contract and its rates, a rebate scheme and its claims, a supplier\'s offer funding, a new supplier and a change of where a supplier is paid — never one they created or asked for themselves (head office refuses that by name).' },
      { permission: 'inventory.availability.read', why: 'READ the stock (read only) so Buying → Reorder shows what is on hand and sold before an order is approved — the same as the Purchase user (OB-946, owner, 3 Dec 2026, in writing). It moves, counts or adjusts no stock: every movement, count and adjustment asks for other words, which this role does not hold.' },
    ],
    withheld: [
      { permission: 'purchase.order.propose', why: 'Drafting the order is the Purchase user\'s: one person drafts, another approves.' },
      { permission: 'purchase.supplier.manage', why: 'MUST NOT approve their own supplier creation — so they do not create suppliers.' },
      { permission: 'purchase.supplier.bank', why: 'MUST NOT approve their own bank change — so they do not enter bank details.' },
      { permission: 'purchase.supplier.pay', why: 'Paying is Finance\'s, not the approver\'s.' },
    ],
    // Answered by the owner, 1 Nov 2026: keep purchase.supplier.approve as one permission for supplier deals.
    questions: [],
  }),
  section28Role({
    id: RECEIVER_QC_ROLE_ID, name: 'Receiver / QC', nameTa: 'பெறுநர் / தரச் சோதனை', liveBy: 'OB-622 (owner, 1 Nov 2026, in writing); its stock moves narrowed by OB-623',
    roadmap: { scope: 'Assigned locations', may: 'Receive/count/QC/quarantine', mustNot: 'Cannot change PO price or approve supplier payment' },
    limitedBy: ['locations'],
    words: [
      ...selfService,
      ...helpAndProcedures,
      { permission: 'org.branch.read', why: 'See the stores and their receiving places.' },
      { permission: 'catalogue.pack.read', why: 'See the products arriving.' },
      { permission: 'supplier.view', why: 'See who the delivery is from.' },
      { permission: 'purchase.commitment.read', why: 'See the order a delivery is against and the deliveries still due (read only — no price is changed here).' },
      { permission: 'purchase.order.receive', why: 'Record the goods received against a purchase order.' },
      { permission: 'inventory.dsd.checkin', why: 'Check in a direct delivery at the door (no cash is paid).' },
      { permission: 'inventory.goodsreceipt.read', why: 'Open the goods-receipt list.' },
      { permission: 'inventory.availability.read', why: 'See stock and the count sheets.' },
      { permission: 'inventory.movement.append', why: 'Only its own kinds of stock movement (OB-623): book a delivery at the receiving door, record and complete a goods receipt, and enter a count. Any other kind is refused by head office by name; a count difference above the limit still waits for a second person.' },
      { permission: 'quality.hold.manage', why: 'Put a batch in quarantine and record the quality samples taken from it.' },
      { permission: 'quality.coldchain.assess', why: 'Check the cold chain of a chilled or frozen delivery.' },
      { permission: 'quality.lottrace.read', why: 'Trace which batches came in on which delivery.' },
    ],
    withheld: [
      { permission: 'purchase.order.propose', why: 'MUST NOT change an order\'s price — amending an order is the Purchase user\'s.' },
      { permission: 'purchase.order.approve', why: 'MUST NOT change an order\'s price — approving an order is the Purchase approver\'s.' },
      { permission: 'purchase.supplier.pay', why: 'MUST NOT approve a supplier payment.' },
      { permission: 'purchase.invoice.match', why: 'Matching the bill to what was received is Finance\'s — never the person who received it.' },
      { permission: 'inventory.adjustment.approve', why: 'A count difference is approved by another person, never the counter.' },
      { permission: 'quality.hold.release', why: 'Releasing a batch from quarantine for sale stays with the store manager (owner, 1 Nov 2026).' },
    ],
    questions: [],
  }),
  section28Role({
    id: WAREHOUSE_USER_ROLE_ID, name: 'Warehouse user', nameTa: 'கிடங்கு பயனர்', liveBy: 'OB-622 (owner, 1 Nov 2026, in writing); its stock moves narrowed by OB-623',
    roadmap: { scope: 'Assigned locations', may: 'Put-away/pick/transfer/count', mustNot: 'Cannot self-approve material variances' },
    limitedBy: ['locations'],
    words: [
      ...selfService,
      ...helpAndProcedures,
      { permission: 'org.branch.read', why: 'See the stores and their warehouse places.' },
      { permission: 'catalogue.pack.read', why: 'See the products being moved.' },
      { permission: 'inventory.availability.read', why: 'See the bins, the put-away suggestions, the transfers and the count sheets.' },
      { permission: 'inventory.movement.append', why: 'Only its own kinds of stock movement (OB-623): put away, move between bins, pick and put back; issue stock from the back store to the floor and take the floor\'s returns back; send and receive a transfer; and enter a count — on the warehouse handheld or the office page. Any other kind is refused by head office by name.' },
    ],
    withheld: [
      { permission: 'inventory.adjustment.approve', why: 'MUST NOT self-approve a material variance: a count difference or a transfer shortfall is approved by another person.' },
      { permission: 'inventory.count.plan', why: 'Planning a count and naming the cause of a difference is the store manager\'s.' },
    ],
    questions: [],
  }),
  section28Role({
    id: PICKER_ROLE_ID, name: 'Picker', nameTa: 'பொருள் எடுப்பவர்', liveBy: 'OB-571 (owner, 31 Oct 2026, in writing — "A")',
    roadmap: { scope: 'Assigned orders', may: 'Pick/pack/deliver/proof/COD', mustNot: 'Cannot change catalogue price or reroute without policy' },
    limitedBy: ['assigned work'],
    words: [
      ...selfService,
      ...helpAndProcedures,
      { permission: 'fulfilment.pack.record', why: 'Pick and pack the online orders on the waves handed to them, on the picker handheld: each line picked, short, swapped for the shop\'s approved substitute or failed on quality, at the price the shop set; then the order packed with its temperature and seal evidence. Head office takes it only for a wave assigned to them.' },
    ],
    withheld: [
      { permission: 'fulfilment.wave.assign', why: 'Building waves and handing them out is the store manager\'s — a picker works only what is assigned to them.' },
      { permission: 'order.lifecycle.manage', why: 'Changing an order or a customer\'s substitution choice is the desk\'s; the picker records only what the shop\'s rules allow at the shelf.' },
      { permission: 'price.change.propose', why: 'MUST NOT change a catalogue price.' },
      { permission: 'delivery.dispatch.manage', why: 'MUST NOT reroute: planning and reassigning routes is the store manager\'s.' },
      { permission: 'delivery.attempt.record', why: 'Delivering is the Delivery role\'s; a person who does both jobs is given both roles.' },
    ],
    questions: [],
  }),
  section28Role({
    id: DELIVERY_ROLE_ID, name: 'Delivery driver', nameTa: 'டெலிவரி ஓட்டுநர்', liveBy: 'OB-571 (owner, 31 Oct 2026, in writing — "A")',
    roadmap: { scope: 'Assigned orders', may: 'Pick/pack/deliver/proof/COD', mustNot: 'Cannot change catalogue price or reroute without policy' },
    limitedBy: ['assigned work'],
    words: [
      ...selfService,
      ...helpAndProcedures,
      { permission: 'delivery.attempt.record', why: 'Deliver the orders on the route handed to them, on the delivery handheld: each stop departed, at the door, delivered with proof (a photo or the customer\'s signature), partly delivered, or failed with a reason; the cash on delivery taken; the end-of-shift settlement and the cash counted in. Head office takes it only for a route assigned to them.' },
    ],
    withheld: [
      { permission: 'delivery.dispatch.manage', why: 'MUST NOT reroute without policy: planning, assigning and reassigning routes is the store manager\'s.' },
      { permission: 'delivery.settlement.approve', why: 'Approving a route\'s settlement is another person\'s, never the driver\'s.' },
      { permission: 'order.payment.record', why: 'Cash on delivery is recorded on the stop and counted in at the handover; recording a payment on an order is the desk\'s.' },
      { permission: 'price.change.propose', why: 'MUST NOT change a catalogue price.' },
      { permission: 'online.return.collect', why: 'Collecting an online return at the door is not in §28\'s "Pick/pack/deliver/proof/COD" — left with the store manager until the owner decides.' },
      { permission: 'fulfilment.pack.record', why: 'Picking and packing is the Picker role\'s; a person who does both jobs is given both roles.' },
    ],
    questions: ['A route can carry an online return to collect at the door (WF-16), which needs online.return.collect. §28\'s Picker/Delivery row says "Pick/pack/deliver/proof/COD". Add it to the Delivery driver (so a route with a collection can go to a driver), or leave collections with the store manager?'],
  }),
]);

/** The live catalogue head office enforces and every store setup carries: the roles above plus the §28 roles' words. */
export const ROLE_CATALOGUE: readonly Role[] = Object.freeze([
  ...BASE_ROLES,
  ...SECTION_28_ROLES.map((r): Role => Object.freeze({ id: r.id, name: r.name, nameTa: r.nameTa, permissions: r.permissions })),
]);

/**
 * Roles written down but waiting for the owner's approval before anybody may hold one (OB-615) — none now: OB-622 approved
 * all four as shown. The refusal stays wired (services/identity/src/roles-awaiting-approval.ts) for the next role written
 * from the roadmap, so a role is never live before the owner has read it.
 */
export const ROLES_AWAITING_OWNER_APPROVAL: readonly RoleAwaitingOwnerApproval[] = Object.freeze([]);
// ── Round 4c · OB-615 → OB-622 / OB-623 / OB-571 — end

// ── CR-01 step 4c-1 · ADR-0034 · OB-730 "A" · OB-740 "B" · OB-741 "A" — begin
/**
 * What can never be changed from a screen, and who takes part in a change to what a role may do. Written here, beside the
 * roles, so the one place the authority model is written down also says what a screen may not touch. Head office refuses
 * every item (services/identity/src/role-adjustments.ts) — the screen hiding them is only a courtesy.
 */
export const ROLE_ADJUSTMENT_POLICY: RoleAdjustmentPolicy = Object.freeze({
  ownerRoleId: OWNER_ROLE_ID,
  platformAdminRoleId: PLATFORM_ADMIN_ROLE_ID,
  checkerRoleWhenOwnerAsks: STORE_MANAGER_ROLE_ID,
  lockedRoles: Object.freeze({
    // a. the machines (OB-36: each holds exactly the routes it calls)
    [STORE_COMPUTER_ROLE_ID]: 'machine_role', [PROVIDER_RELAY_ROLE_ID]: 'machine_role', [BACKUP_JOB_ROLE_ID]: 'machine_role',
    [FLOOR_DEVICE_GATEWAY_ROLE_ID]: 'machine_role', [FINDINGS_PUSH_ROLE_ID]: 'machine_role', [QG10_EVIDENCE_PUSH_ROLE_ID]: 'machine_role',
    // b. outside parties — not staff
    customer: 'outside_party_role', supplier: 'outside_party_role', b2b_customer: 'outside_party_role', concessionaire: 'outside_party_role',
    // c. the POSH Internal Committee (R2 C20)
    [INTERNAL_COMMITTEE_ROLE_ID]: 'posh_committee',
    // d. the security reviewer — "nothing else" (OB-406)
    [SECURITY_REVIEWER_ROLE_ID]: 'security_reviewer',
  } satisfies Record<string, LockReason>),
  lockedPermissions: Object.freeze([
    // c. the committee's own area, never added to anybody else nor taken from the committee
    { match: 'posh.', reason: 'posh_committee' },
    // f. who may change roles, who may approve, and what AI may do on its own and how it is stopped (hard rule 5, OI-12)
    { match: 'identity.role.', reason: 'controls_roles_approvals_or_ai' },
    { match: 'identity.ca.grant.request', reason: 'controls_roles_approvals_or_ai' },
    { match: 'approvals.', reason: 'controls_roles_approvals_or_ai' },
    { match: 'ai.agent.enable', reason: 'controls_roles_approvals_or_ai' },
    { match: 'ai.killswitch.set', reason: 'controls_roles_approvals_or_ai' },
    { match: 'ai.budget.set', reason: 'controls_roles_approvals_or_ai' },
    { match: 'ai.model.approve', reason: 'controls_roles_approvals_or_ai' },
    // CR-01 step 6b (OI-12): proposing, confirming, reading and stopping the owner's auto-approve rules — what an AI agent's
    // draft may commit on its own (hard rule 5).
    { match: 'ai.autoapprove.', reason: 'controls_roles_approvals_or_ai' },
  ] as const),
});
// ── CR-01 step 4c-1 — end

/**
 * OB-804 A (owner, 16 Nov 2026, in writing): a role the owner asks to give a person is approved by a store manager in their
 * own session — the owner is always one of the two. A store manager never approves giving the owner's own role, the IT
 * administrator's, the chartered accountant's (its own route, approved by the IT custodian), or any role ADR-0034 locks.
 */
export const OWNER_ASKED_GRANT_RULE: OwnerAskedGrantRule = Object.freeze({
  ownerRoleId: OWNER_ROLE_ID,
  checkerRoleId: STORE_MANAGER_ROLE_ID,
  notApprovedByTheChecker: new Set<string>([PLATFORM_ADMIN_ROLE_ID, 'chartered_accountant', ...Object.keys(ROLE_ADJUSTMENT_POLICY.lockedRoles)]),
});
