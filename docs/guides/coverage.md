# Coverage index — every screen and every requirement, and the guide that explains it

_Owner, 2 Dec 2026: "the user guide and operation guide for each requirement and feature." This index says, for every
screen and every requirement, which guide sheet explains it — or that it runs by itself, or is not in use yet, or that
no guide explains it yet (a gap, named, never hidden). Kept true by `tests/guardrails/every-screen-has-a-guide.test.ts`._

**The guides.** The role sheets are in `docs/sop/` (SOP-01 to SOP-19, English and Tamil; on each person's **Help and
procedures** page once published — `docs/sop/README.md` lists them). How to run the system (the store PC, updates,
backups, staff, handhelds, no internet, incidents) is the operations guide, `docs/guides/operations-guide.md` ("Ops §n"
below is its topic n).

**How this was made.** Screens: every item of the office menu (`ERP_NAVIGATION` in `apps/web-erp/src/navigation.ts`),
with the sheets where the screen's own name appears (in bold, as the sheets quote screen names), and the roles that may
open it. Requirements: the module requirements (`docs/requirements/M01.md` … `M36.md`, `M##-FR-##`), the developer
extensions D01–D14 and the workflows WF-01–WF-20 of `docs/requirements/index.md`, each mapped from the requirement IDs
the sheets list at their foot ("Requirement IDs covered") and checked against what the sheet really says; where no sheet
lists one, the screen or operations-guide topic that explains it was looked up by hand, or the row says why there is
none.

## 1. Every screen of the office menu

177 screens. Every one is named in at least one guide sheet. "Who may open it" is worked out from each role's
permissions (`services/api/src/roles.ts`); every role that may open a screen has it named in its own sheet(s).

| Screen id | Screen | Workspace | Who may open it | Explained in |
|---|---|---|---|---|
| `dashboard` | Today | Today & approvals | Owner, Manager, Accountant | SOP-07, SOP-15, SOP-16 |
| `approval-requests` | Approvals | Today & approvals | Owner, Manager, Accountant, CA, Cashier, Purchase, Purchase approver, Receiver/QC, Warehouse, Picker, Driver, IT admin, Security reviewer, Committee | SOP-06, SOP-07, SOP-08, SOP-10, SOP-11, SOP-12, SOP-13, SOP-14, SOP-15, SOP-16, SOP-18, SOP-19 |
| `products` | Products | Products & prices | Owner, Manager, Cashier, Purchase, Purchase approver, Receiver/QC, Warehouse | SOP-06, SOP-07, SOP-08, SOP-11, SOP-12, SOP-17 |
| `pricing` | Pricing | Products & prices | Owner, Manager | SOP-08, SOP-17 |
| `promotions` | Promotions | Products & prices | Owner, Manager | SOP-08, SOP-17 |
| `category-policy` | Category rules | Products & prices | Owner, Manager, Cashier, Purchase, Purchase approver, Receiver/QC, Warehouse | SOP-06, SOP-08, SOP-11, SOP-12, SOP-17 |
| `product-publish-review` | Products to publish | Products & prices | Owner | SOP-17 |
| `product-details` | Product details | Products & prices | Owner, Manager, Cashier, Purchase, Purchase approver, Receiver/QC, Warehouse | SOP-06, SOP-08, SOP-11, SOP-12, SOP-17 |
| `product-categories` | Categories | Products & prices | Owner, Manager, Cashier, Purchase, Purchase approver, Receiver/QC, Warehouse | SOP-06, SOP-08, SOP-11, SOP-12, SOP-17 |
| `product-merges` | Duplicates and merges | Products & prices | Owner, Manager, Cashier, Purchase, Purchase approver, Receiver/QC, Warehouse | SOP-06, SOP-08, SOP-11, SOP-12, SOP-17 |
| `tax-rates` | GST and cess rates | Products & prices | Owner, Manager, Cashier, Purchase, Purchase approver, Receiver/QC, Warehouse | SOP-06, SOP-08, SOP-11, SOP-12, SOP-15, SOP-17 |
| `price-lists` | Price lists | Products & prices | Owner, Manager | SOP-08, SOP-16 |
| `offer-results` | Offer results | Products & prices | Owner, Manager | SOP-08, SOP-17 |
| `shelf-tags` | Shelf tags | Products & prices | Owner, Manager, Cashier, Purchase, Purchase approver, Receiver/QC, Warehouse | SOP-06, SOP-08, SOP-11, SOP-12, SOP-17 |
| `esl` | Electronic shelf labels | Tills, devices & connections | Owner, Manager | SOP-09, SOP-18 — no label maker connected yet (works through a stand-in) |
| `data-quality` | Data quality | Products & prices | Owner, Manager | SOP-08, SOP-17 — not in use yet (the AI switch is on, OB-296) |
| `product-checks` | Product checks | Products & prices | Owner, Manager, Accountant | SOP-08, SOP-15, SOP-17 |
| `buying` | Buying | Buying from suppliers | Owner, Manager, Accountant, Purchase, Purchase approver, Receiver/QC | SOP-07, SOP-08, SOP-10, SOP-12, SOP-15, SOP-17 |
| `suppliers` | Suppliers | Buying from suppliers | Owner, Manager, Accountant, Purchase, Purchase approver, Receiver/QC | SOP-08, SOP-10, SOP-12, SOP-15, SOP-17 |
| `requisitions` | Requisitions and quotes | Buying from suppliers | Owner, Manager, Accountant, Purchase, Purchase approver, Receiver/QC | SOP-08, SOP-10, SOP-12, SOP-15, SOP-17 |
| `supplier-scorecard` | Supplier scorecard | Buying from suppliers | Owner, Manager, Accountant, Purchase, Purchase approver, Receiver/QC | SOP-08, SOP-10, SOP-12, SOP-15, SOP-17 |
| `blanket-orders` | Standing orders | Buying from suppliers | Owner, Manager, Accountant, Purchase, Purchase approver, Receiver/QC | SOP-08, SOP-10, SOP-12, SOP-15, SOP-17 |
| `rebates` | Supplier rebates | Buying from suppliers | Owner, Manager, Accountant, Purchase, Purchase approver, Receiver/QC | SOP-08, SOP-10, SOP-12, SOP-15, SOP-17 |
| `supplier-bills` | Supplier bills | Buying from suppliers | Owner, Manager, Accountant | SOP-07, SOP-15, SOP-17 |
| `supplier-submissions` | Supplier submissions | Buying from suppliers | Owner, Manager | SOP-08, SOP-17 |
| `rfq` | Requests for quotation | Buying from suppliers | Owner, Manager, Accountant, Purchase, Purchase approver, Receiver/QC | SOP-08, SOP-10, SOP-12, SOP-15, SOP-17 |
| `supplier-claims` | Supplier claims | Buying from suppliers | Owner, Manager, Accountant, Purchase, Purchase approver, Receiver/QC | SOP-08, SOP-10, SOP-12, SOP-15, SOP-17 |
| `goods-receipt` | Goods receipt review | Goods coming in | Owner, Manager, Accountant, Receiver/QC, Warehouse | SOP-07, SOP-10, SOP-15, SOP-17 |
| `dock-diary` | Dock diary | Goods coming in | Owner, Manager, Receiver/QC, Warehouse | SOP-08, SOP-10, SOP-17 |
| `indents` | Floor indents | Stock & counts | Owner, Manager, Cashier | SOP-06, SOP-08, SOP-11, SOP-17 |
| `counts` | Stock counts | Stock & counts | Owner, Manager | SOP-08, SOP-11, SOP-17 |
| `floor-heat-map` | Which areas earn most | Shelves & shop floor | Owner, Manager | SOP-08, SOP-17 |
| `planogram-compliance` | Shelves against the plan | Shelves & shop floor | Owner, Manager | SOP-08, SOP-17 |
| `space-setup` | Set up shelves and floor plan | Shelves & shop floor | Owner, Manager | SOP-08, SOP-17 |
| `display-contracts` | Supplier display space | Shelves & shop floor | Owner, Manager | SOP-08, SOP-17 |
| `range-clusters` | Store groups and seasons | Shelves & shop floor | Owner, Manager | SOP-08, SOP-17 |
| `count-plans` | Count plans | Stock & counts | Owner, Manager | SOP-08, SOP-17 |
| `transfers` | Transfers | Stock & counts | Owner, Manager, Receiver/QC, Warehouse | SOP-08, SOP-10, SOP-11, SOP-17 |
| `stock-ledger` | Stock ledger | Stock & counts | Owner, Manager, Receiver/QC, Warehouse | SOP-08, SOP-10, SOP-11, SOP-17 |
| `quarantine` | Quarantine | Stock & counts | Owner, Manager, Receiver/QC | SOP-08, SOP-10, SOP-17 |
| `stock-adjustments` | Adjust a quantity | Stock & counts | Owner, Manager, Receiver/QC, Warehouse | SOP-08, SOP-11, SOP-17 |
| `opening-stock-cost` | Opening stock cost | Stock & counts | Owner, Manager, Receiver/QC, Warehouse | SOP-08, SOP-11, SOP-17 |
| `waste` | Waste & write-off | Waste, expiry & returns | Owner, Manager | SOP-08, SOP-17 |
| `scrap` | Scrap and recycling | Waste, expiry & returns | Owner, Manager, Accountant | SOP-08, SOP-15, SOP-17 |
| `packaging` | Packaging and crates | Stock & counts | Owner, Manager, Receiver/QC, Warehouse | SOP-08, SOP-11, SOP-17 |
| `write-off-capture` | Record a write-off | Waste, expiry & returns | Owner, Manager, Receiver/QC, Warehouse | SOP-08, SOP-11, SOP-17 |
| `stock-health` | Stock health | Stock & counts | Owner, Manager, Receiver/QC, Warehouse | SOP-07, SOP-11, SOP-17 |
| `held-returns` | Returned goods to decide | Waste, expiry & returns | Owner, Manager, Receiver/QC | SOP-08, SOP-10, SOP-17 |
| `unsellable` | Products nobody can sell | Waste, expiry & returns | Owner, Manager, Receiver/QC, Warehouse | SOP-08, SOP-11, SOP-17 |
| `merchandising` | Shelves & space | Shelves & shop floor | Owner, Manager | SOP-08, SOP-17 |
| `expiry` | Expiry & recalls | Waste, expiry & returns | Owner, Manager | SOP-07, SOP-17 |
| `recall-trace` | Recalls & trace | Waste, expiry & returns | Owner, Manager, Receiver/QC | SOP-07, SOP-08, SOP-10, SOP-17 |
| `production` | Production | Fresh food & café | Owner, Manager | SOP-09, SOP-17 |
| `production-recipes` | Recipes | Fresh food & café | Owner, Manager | SOP-09, SOP-17 |
| `production-costs` | Production costs | Fresh food & café | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-17 |
| `warehouse-supervisor` | Warehouse | Stock & counts | Owner, Manager, Receiver/QC, Warehouse | SOP-08, SOP-10, SOP-11, SOP-17 |
| `finance` | Finance | Cash, accounts & GST | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `day-book` | Day book | Cash, accounts & GST | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `finance-close` | Month-end | Cash, accounts & GST | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `tally-files` | Tally files | Cash, accounts & GST | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `settlement` | Card, UPI and bank | Cash, accounts & GST | Owner, Accountant | SOP-15, SOP-18 |
| `bank-reconciliation` | Bank reconciliation | Cash, accounts & GST | Owner, Accountant | SOP-15, SOP-18 |
| `payables-receivables` | Payables and receivables | Cash, accounts & GST | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `posting-map` | Accounts and Tally names | Cash, accounts & GST | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `promotion-funding` | Supplier offer funding | Cash, accounts & GST | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `concessions` | Concessions | Cash, accounts & GST | Owner, Accountant | SOP-15, SOP-18 — not in use yet (switched off, OB-304) |
| `reconciliation` | Reconciliation | Cash, accounts & GST | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `gst-reconciliation` | GST reconciliation | Cash, accounts & GST | Owner, Manager | SOP-09, SOP-18 |
| `gst-returns` | GST returns | Cash, accounts & GST | Owner, Manager, Accountant, CA | SOP-09, SOP-15, SOP-18 |
| `payroll` | Payroll | Staff, rota & tasks | Owner | SOP-18 |
| `payroll-legal` | Payroll legal figures | Staff, rota & tasks | Owner, CA | SOP-15, SOP-18 |
| `my-payslip` | My payslip | My work & pay | Owner, Manager, Accountant, Cashier, Purchase, Purchase approver, Receiver/QC, Warehouse, Picker, Driver | SOP-09, SOP-11, SOP-12, SOP-13, SOP-14, SOP-15, SOP-18 |
| `ess` | My self-service | My work & pay | Owner, Manager, Accountant, Cashier, Purchase, Purchase approver, Receiver/QC, Warehouse, Picker, Driver | SOP-09, SOP-11, SOP-12, SOP-13, SOP-14, SOP-15, SOP-18 |
| `rostering` | Rota | Staff, rota & tasks | Owner, Manager | SOP-09, SOP-18 |
| `staff` | Staff list and shifts | Staff, rota & tasks | Owner, Manager | SOP-09, SOP-18 |
| `certificates` | Staff certificates | Staff, rota & tasks | Owner, Manager | SOP-09, SOP-18 |
| `checklist` | Checklists | Staff, rota & tasks | Owner, Manager | SOP-09, SOP-18 |
| `users` | Users & roles | Setup, people & access | Owner, Manager, IT admin | SOP-09, SOP-16, SOP-19 |
| `organisation` | Organisation | Setup, people & access | Owner, Manager, Accountant, Purchase, Purchase approver, Receiver/QC, Warehouse | SOP-09, SOP-11, SOP-12, SOP-15, SOP-18 |
| `branches` | Open and close branches | Setup, people & access | Owner, Manager | SOP-09, SOP-18 |
| `delegation` | Delegation | Setup, people & access | Owner, Manager | SOP-09, SOP-18 |
| `incidents` | Incidents & recovery drills | Tills, devices & connections | Owner, Manager, IT admin, Security reviewer | SOP-09, SOP-18, SOP-19 |
| `cert-in` | CERT-In reports and capacity | Tills, devices & connections | Owner, Manager, IT admin, Security reviewer | SOP-09, SOP-18, SOP-19 |
| `store-computers` | Store computers | Tills, devices & connections | Owner, Manager, IT admin, Security reviewer | SOP-09, SOP-18, SOP-19 |
| `rollout` | Trial switches and shop account | Setup, people & access | Owner, IT admin | SOP-18, SOP-19 |
| `switches` | Feature switches | Setup, people & access | Owner, IT admin | SOP-18, SOP-19 |
| `scales` | Weighing scales | Tills, devices & connections | Owner, Manager | SOP-09, SOP-18 |
| `support-access` | Outside access | Tills, devices & connections | Owner, IT admin | SOP-16, SOP-18, SOP-19 |
| `fleet` | Tills & devices | Tills, devices & connections | Owner, Manager, IT admin, Security reviewer | SOP-09, SOP-18, SOP-19 |
| `integration-health` | Connections | Tills, devices & connections | Owner, Manager, IT admin, Security reviewer | SOP-09, SOP-18, SOP-19 |
| `partner-webhooks` | Partner webhooks | Tills, devices & connections | Owner, Manager, IT admin, Security reviewer | SOP-09, SOP-18, SOP-19 |
| `keys` | Keys and credentials | Tills, devices & connections | Owner, IT admin | SOP-18, SOP-19 |
| `partners` | Partners and sandboxes | Tills, devices & connections | IT admin | SOP-19 |
| `developer-docs` | Developer guide | Tills, devices & connections | IT admin | SOP-19 |
| `floor-devices` | Shelf labels and floor devices | Tills, devices & connections | Owner, Manager, IT admin, Security reviewer | SOP-09, SOP-18, SOP-19 — no device maker connected yet (works through a stand-in) |
| `facilities` | Facilities | Shelves & shop floor | Owner, Manager | SOP-08, SOP-17 |
| `facilities-setup` | Facilities set-up | Shelves & shop floor | Owner, Manager | SOP-08, SOP-17 |
| `food-safety` | Food-safety checks | Shelves & shop floor | Owner, Manager | SOP-08, SOP-17 |
| `price-integrity` | Price mismatches | Products & prices | Owner, Manager | SOP-08, SOP-17 |
| `store-tasks` | Store tasks | Staff, rota & tasks | Owner, Manager | SOP-07, SOP-18 |
| `my-tasks` | My tasks | My work & pay | Owner, Manager, Cashier | SOP-07, SOP-09, SOP-18 |
| `waste-analytics` | Waste analytics | Reports & figures | Owner, Manager | SOP-09, SOP-17, SOP-18 |
| `schedule` | Staff schedule | Staff, rota & tasks | Owner, Manager | SOP-09, SOP-18 |
| `customers` | Customers | Customers & service | Owner, Manager | SOP-08, SOP-17 |
| `loyalty-desk` | Loyalty | Customers & service | Owner, Manager, Cashier | SOP-06, SOP-08, SOP-17 |
| `do-not-contact` | Do not contact | Customers & service | Owner, Manager | SOP-08, SOP-17 |
| `data-requests` | Customer data requests | Checks & investigations | Owner, Manager | SOP-09, SOP-18 |
| `customer-value` | Customer value | Customers & service | Owner, Manager | SOP-08, SOP-17 |
| `message-queue` | Message queue | Customers & service | Owner, Manager | SOP-08, SOP-17 |
| `compensation-limits` | Compensation limits | Customers & service | Owner, Manager | SOP-08, SOP-17 |
| `compensation` | Compensation | Customers & service | Owner, Manager | SOP-08, SOP-17 |
| `satisfaction` | Customer satisfaction | Customers & service | Owner, Manager | SOP-08, SOP-17 |
| `consent-check` | Check consent | Customers & service | Owner, Manager, Cashier | SOP-06, SOP-08, SOP-17 |
| `gift-cards` | Gift cards | Customers & service | Owner, Manager, Cashier | SOP-06, SOP-08, SOP-17 |
| `campaigns` | Campaigns | Customers & service | Owner, Manager | SOP-08, SOP-17 |
| `basket-affinity` | Bought together | Reports & figures | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `demand-events` | Store events | Stock & counts | Owner, Manager, Receiver/QC, Warehouse | SOP-08, SOP-11, SOP-17 |
| `company-report` | Company report | Reports & figures | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `morning-brief` | Morning brief | Reports & figures | Owner, Manager | SOP-09, SOP-16 |
| `branch-compare` | Compare side by side | Reports & figures | Owner, Manager | SOP-09, SOP-18 |
| `owner-alerts` | Owner alerts and schedules | Reports & figures | Owner, Manager | SOP-09, SOP-18 |
| `findings` | Bill findings and attendance flags | Reports & figures | Owner, Manager | SOP-09, SOP-18 |
| `ai` | AI control | Setup, people & access | Owner | SOP-18 |
| `auto-approve` | Auto-approve limits | Today & approvals | Owner, Manager, Accountant | SOP-08, SOP-15, SOP-17 |
| `migration` | Moving from the old system | Setup, people & access | Owner, Manager | SOP-09, SOP-18 |
| `old-system` | Old system checks | Setup, people & access | Owner, Manager, CA | SOP-09, SOP-15, SOP-16, SOP-18 |
| `store-setup` | Store setup | Setup, people & access | Owner, IT admin | SOP-16, SOP-18, SOP-19 |
| `document-templates` | Document templates | Setup, people & access | Owner, IT admin | SOP-18, SOP-19 |
| `settings` | Settings | Setup, people & access | Owner, IT admin | SOP-16, SOP-18, SOP-19 |
| `branding` | Shop name and colours | Tills, devices & connections | Owner, IT admin | SOP-18, SOP-19 |
| `audit` | Audit log | Setup, people & access | Owner, Accountant | SOP-15, SOP-18 |
| `operations` | Operations | Today & approvals | Owner, Manager | SOP-08, SOP-17 — not in use yet (the AI switch is on, OB-296) |
| `loss-prevention` | Investigations | Checks & investigations | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `reporting` | Reports | Reports & figures | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-16 |
| `service` | Service desk | Customers & service | Owner, Manager | SOP-08, SOP-17 |
| `quotations` | Quotations | Customers & service | Owner, Manager | SOP-08, SOP-17 |
| `b2b` | Business customers | Customers & service | Owner, Manager, Accountant | SOP-08, SOP-15, SOP-17 — not in use yet (switched off, OB-280, OB-384) |
| `stored-value` | Store credit & vouchers | Customers & service | Owner, Manager, Accountant | SOP-08, SOP-15, SOP-17 |
| `service-desk` | Customer cases | Customers & service | Owner, Manager | SOP-08, SOP-17 |
| `ai-drafts` | Assistant drafts | Today & approvals | Owner, Manager | SOP-08, SOP-17 — not in use yet (the AI switch is on, OB-296) |
| `substitution-exceptions` | Delivery exceptions | Online orders & delivery | Owner, Manager | SOP-08, SOP-17 |
| `dispatch` | Dispatch | Online orders & delivery | Owner, Manager | SOP-08, SOP-17 |
| `online-orders` | Online orders | Online orders & delivery | Owner, Manager | SOP-08, SOP-17 |
| `delivery-area` | Delivery area and slots | Online orders & delivery | Owner, Manager | SOP-08, SOP-17 |
| `order-refunds` | Order refunds | Online orders & delivery | Owner, Manager | SOP-08, SOP-17 |
| `return-governance` | Refund exceptions | Online orders & delivery | Owner, Manager, Accountant | SOP-08, SOP-15, SOP-17 |
| `cash-office` | Cash over / short | Cash, accounts & GST | Owner, Manager | SOP-06, SOP-07, SOP-16 |
| `risk-acceptance` | Risk acceptance | Checks & investigations | Owner, Manager, Security reviewer | SOP-09, SOP-18, SOP-19 |
| `compliance-registers` | Licences, controls and findings | Checks & investigations | Owner, Manager, Security reviewer | SOP-09, SOP-18, SOP-19 |
| `gates` | Quality gates | Checks & investigations | Owner, Manager | SOP-09, SOP-16, SOP-18 |
| `access-review` | Access review | Setup, people & access | Owner, Accountant | SOP-15, SOP-18 |
| `approval-rules` | Approval rules | Setup, people & access | Owner, Manager, Accountant | SOP-09, SOP-12, SOP-15, SOP-18 |
| `emergency-access` | Emergency access | Checks & investigations | Owner, Manager | SOP-09, SOP-18 |
| `safety-incidents` | Safety incidents | Staff, rota & tasks | Owner, Manager | SOP-09, SOP-18 |
| `ops-alerts` | Operational alerts | Tills, devices & connections | Owner, Manager, IT admin, Security reviewer | SOP-09, SOP-18, SOP-19 |
| `failed-jobs` | Failed jobs | Tills, devices & connections | Owner, IT admin | SOP-18, SOP-19 |
| `document-retention` | Document retention | Checks & investigations | Owner, Manager | SOP-09, SOP-18 |
| `sales-commission` | Sales commission | Staff, rota & tasks | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `day-reopen` | Reopen a locked day | Cash, accounts & GST | Owner, Manager, Accountant | SOP-07, SOP-09, SOP-15, SOP-18 |
| `data-io` | Import & export | Setup, people & access | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `workforce` | Staff guidance (assistant) | Staff, rota & tasks | Owner, Manager | SOP-09, SOP-18 — not in use yet (the AI switch is on, OB-296) |
| `help` | Help and procedures | My work & pay | Owner, Manager, Accountant, Cashier | SOP-09, SOP-15, SOP-18 |
| `adoption` | Training and adoption | Staff, rota & tasks | Owner, Manager | SOP-09, SOP-18 |
| `training-checks` | Training checks | Staff, rota & tasks | Owner, Manager | SOP-09, SOP-18 |
| `appointment-letters` | Appointment letters | Staff, rota & tasks | Owner, Manager | SOP-09, SOP-18 |
| `related-parties` | Related parties and staff buying | Checks & investigations | Owner, Manager, Accountant | SOP-09, SOP-15, SOP-18 |
| `till` | Till | Open a device screen | Owner, Manager, Cashier | SOP-09, SOP-18 |
| `owner-figures` | Owner — the day in figures | Open a device screen | Owner, Manager | SOP-09, SOP-18 |
| `warehouse-handheld` | Warehouse handheld | Open a device screen | Owner, Manager, Receiver/QC, Warehouse | SOP-09, SOP-10, SOP-18 |
| `picker-handheld` | Picker handheld | Open a device screen | Owner, Manager, Cashier | SOP-06, SOP-09, SOP-18 |
| `driver-handheld` | Delivery handheld | Open a device screen | Owner, Manager, Cashier | SOP-06, SOP-09, SOP-18 |
| `posh-report` | Committee annual report | Staff, rota & tasks | Owner | SOP-18 |
| `posh-committee` | Committee: make the annual report | Staff, rota & tasks | Committee | SOP-18 |
| `itc-review` | Input tax credit (GSTR-2B) | Cash, accounts & GST | Owner, Accountant | SOP-15, SOP-18 |
| `epr` | EPR registers (plastic, e-waste, batteries) | Checks & investigations | Owner, Manager, CA | SOP-09, SOP-15, SOP-18 |
| `online-store` | Online store | Online orders & delivery | Owner, Manager | SOP-08, SOP-17 |
| `product-content` | App content | Products & prices | Owner, Manager, Cashier, Purchase, Purchase approver, Receiver/QC, Warehouse | SOP-06, SOP-08, SOP-11, SOP-12, SOP-17 |

**Screens covered: 176 of 176.**

### The apps outside the office menu

| App | What it is | Explained in |
|---|---|---|
| Till (`apps/pos`) | the cashier's till on the store PC | SOP-05, SOP-06; SOP-01, SOP-02 (the side-by-side run); Ops §2, §4, §5 |
| Queue till (`apps/queue-pos`) | a handheld that takes a basket in the queue, card or UPI only | SOP-05 ("The queue till and baskets from a phone"); Ops §9 |
| Warehouse handheld (`apps/warehouse-app`) | receive, put away, pick, issue, transfer, count | SOP-10, SOP-11; Ops §9 |
| Picker handheld (`apps/picker-app`) | pick and pack online orders | SOP-13; Ops §9 |
| Delivery phone (`apps/delivery-app`) | deliver online orders, cash on delivery | SOP-14; Ops §9 |
| Owner phone (`apps/owner-app`) | the day in figures (menu item `owner-figures`) | SOP-18 (section 8); remote access: Ops §11 |
| Import & export page (`SRE Import & export` shortcut) | the Bpal load and the opening stock | Ops §12; `docs/runbooks/bpal-full-load-export-sheet.md` |
| Software update, About, Handheld seal (store PC pages) | the store PC's own pages at `http://127.0.0.1:8091/` | Ops §1, §6, §9 |
| Customer app (`apps/customer-app`) | the customers' own app and web shop | Not explained yet (gap): no customer guide. The shop's side is explained: **App content**, **Online store**, **Delivery area and slots**, **Loyalty** (SOP-08, SOP-17) |
| Supplier portal (`apps/supplier-app`) | suppliers send bills, delivery notes, quotes | Not explained yet (gap): no supplier guide. The shop's side is explained: **Supplier submissions**, **Requests for quotation**, **Supplier claims** (SOP-08, SOP-12, SOP-17) |
| Business customer portal (`apps/b2b-app`) | business customers' own portal | Not in use yet — business customers are switched off (OB-280, OB-384); SOP-08, SOP-17 item 58 |
| Concession counter app (`apps/concession-app`) | a concession counter's own screen | Not in use yet — concessions are switched off (OB-304); SOP-15, SOP-18 item 6 |
| Price kiosk (`apps/price-kiosk`) and self-checkout (`apps/self-checkout`) | customer-facing price check and self-checkout lane | Not explained yet (gap): no guide; the roadmap places them after the pilot (OB-58, R8). Their health shows on **Tills & devices** (SOP-18 item 45) |

## 2. Every module requirement (M01–M36)

| Requirement | What it is | Status | Explained in |
|---|---|---|---|
| M01-FR-01 | Organizational hierarchy | Explained | SOP-09, SOP-18 |
| M01-FR-02 | Business calendar, currency, number series and document templates | Explained | SOP-18 |
| M01-FR-03 | Feature flags and configuration versioning with rollback | Explained | SOP-16, SOP-18, SOP-19; Ops §6 |
| M01-FR-04 | Branch opening, temporary closure and permanent closure | Explained | SOP-09, SOP-18 |
| M02-FR-01 | Users, authentication and sessions | Explained | SOP-09, SOP-15, SOP-16, SOP-18; Ops §8 |
| M02-FR-02 | Authorization: role, branch, department, value-limit and state | Explained | SOP-18 |
| M02-FR-03 | Maker-checker approval engine, delegation and escalation | Explained | SOP-07, SOP-09, SOP-15, SOP-16, SOP-19 |
| M02-FR-04 | Joiner, mover, leaver and emergency access | Explained | SOP-09, SOP-18; Ops §8, §9 |
| M03-FR-01 | Hierarchy, brand, variants and attributes | Explained | SOP-07, SOP-08, SOP-17 |
| M03-FR-02 | Barcodes, UOM, case-pack and variable weight | Explained | SOP-17 |
| M03-FR-03 | Tax, MRP, ingredients, allergens, origin and storage | Explained | SOP-17 |
| M03-FR-04 | Lifecycle, assortment, substitutes, images, duplicates and bulk | Explained | SOP-17 |
| M04-FR-01 | Store assortment and range review | Explained | SOP-08 ("Store groups and seasons"), SOP-17 item 47 |
| M04-FR-02 | Aisle, rack, bay, shelf and capacity mapping | Explained | SOP-08, SOP-17 |
| M04-FR-03 | Planogram creation, compliance and replenishment tasks | Explained | SOP-08 ("Shelves against the plan"), SOP-17 item 45 |
| M04-FR-04 | Display-space contracts, heat-map readiness, sales per sq ft | Explained | SOP-08, SOP-17 |
| M05-FR-01 | Price lists with effective dates | Explained | SOP-17 |
| M05-FR-02 | MRP, cost, margin-floor and below-cost controls | Explained | SOP-06, SOP-07, SOP-08 |
| M05-FR-03 | Promotions: BOGO, mix-match, multibuy, coupons, bank offers, member pricing | Explained | SOP-08, SOP-17 |
| M05-FR-04 | Simulation, stacking/exclusions, vendor funding, effectiveness | Explained | SOP-08, SOP-09, SOP-15, SOP-17 |
| M06-FR-01 | Supplier onboarding, documents, bank-change verification, risk status | Explained | SOP-12 |
| M06-FR-02 | Requisition, RFQ, quotation comparison, PO, blanket PO, approvals | Explained | SOP-08, SOP-10, SOP-12, SOP-15, SOP-17 |
| M06-FR-03 | Contracts, schemes, rebates, lead times, scorecards | Explained | SOP-08, SOP-12, SOP-15, SOP-17 |
| M06-FR-04 | Central/local procurement, amendments, cancellations, open commitments | Explained | SOP-12 |
| M07-FR-01 | ASN / direct-store-delivery, dock scheduling, receiving | Explained | SOP-07, SOP-08, SOP-10, SOP-17 |
| M07-FR-02 | Count, batch, expiry, MRP, cost, damage, quality capture | Explained | SOP-07, SOP-10 |
| M07-FR-03 | Short / excess / rejected receipt, quarantine, discrepancy approval | Explained | SOP-07, SOP-10, SOP-17 |
| M07-FR-04 | PO-GRN-invoice matching, landed cost, evidence | Explained | SOP-10, SOP-12 |
| M08-FR-01 | Immutable movement ledger; stock by status/location/batch | Explained | SOP-10, SOP-11 |
| M08-FR-02 | Stock states: on-hand, available, reserved, damaged, expired, quarantine, in-transit | Explained | SOP-11 |
| M08-FR-03 | Negative-stock controls, reason-coded adjustments and approval | Explained | SOP-11 |
| M08-FR-04 | Ageing, turns, GMROI, stockout and reconciliation reports | Explained | SOP-07, SOP-11 |
| M09-FR-01 | Put-away, bin movement, pick/pack/dispatch, handheld scanning | Explained | SOP-11; Ops §9 |
| M09-FR-02 | Min/max, safety stock, reorder point, demand-based replenishment | Explained | SOP-11, SOP-12 |
| M09-FR-03 | Warehouse-to-store allocation and inter-store recommendations | Explained | SOP-08, SOP-11, SOP-17 |
| M09-FR-04 | Cycle count, blind physical count, variance investigation | Explained | SOP-11 |
| M10-FR-01 | FEFO allocation, expiry alerts, markdown and disposal | Explained | SOP-08, SOP-11 |
| M10-FR-02 | Quality status, sampling, cold-chain and temperature evidence | Explained | SOP-10 |
| M10-FR-03 | Supplier-to-customer lot traceability | Explained | SOP-08, SOP-10, SOP-17; Ops §13 |
| M10-FR-04 | Recall initiation, affected identification, closure evidence | Explained | SOP-08 ("Recalls & trace"), SOP-17 item 44; Ops §13 (a product recall) |
| M11-FR-01 | Recipes/BOM, raw-material issue, production plan, batch output | Explained | SOP-09, SOP-17 |
| M11-FR-02 | Catch/variable weight, yield, trimming/process loss, costing | Explained | SOP-09, SOP-15, SOP-17 |
| M11-FR-03 | Packing, scale labels, shelf life, quality release, repacking | Explained | SOP-09 ("Production": quality release, Record the run, Repack; "Recipes": how long it keeps), SOP-17 item 63 |
| M11-FR-04 | Bakery, central kitchen, deli, meat/fish configuration (where applicable) | Explained | SOP-09 ("Fresh food & café": Production and Recipes serve each fresh section), SOP-17 item 63 |
| M12-FR-01 | High-speed scan/search, quantity, weight, price enquiry, customer display | Explained | SOP-05; Ops §10 |
| M12-FR-02 | Suspend/recall, quotations, receipts, delivery sales | Explained | SOP-05, SOP-17 |
| M12-FR-03 | Cash/card/UPI/store credit/split tender with explicit offline rules | Explained | SOP-05; Ops §4, §10 |
| M12-FR-04 | Supervisor overrides, age/restricted prompts, lane health | Explained | SOP-05, SOP-06, SOP-07 |
| M13-FR-01 | Receipt and controlled no-receipt returns | Explained | SOP-06 |
| M13-FR-02 | Eligibility, reason, condition, serial/batch, disposition | Explained | SOP-06, SOP-08, SOP-10, SOP-17 |
| M13-FR-03 | Exchange, refund method, store credit, approval thresholds | Explained | SOP-06 |
| M13-FR-04 | Payment reversal, gateway status, financial reconciliation | Explained | SOP-06 (a card or UPI refund done on the machine, its reference typed), SOP-08 ("Order refunds": a refund the bank has not confirmed stays waiting), SOP-15 ("Card, UPI and bank") |
| M14-FR-01 | Register/till assignment, float, loan, pickup, safe drop | Explained | SOP-05, SOP-06; Ops §2 |
| M14-FR-02 | Cashier shift, blind count, denomination, over/short | Explained | SOP-06, SOP-07; Ops §2 |
| M14-FR-03 | Card/UPI/gateway settlement and exception investigation | Explained | SOP-15 ("Card, UPI and bank"), SOP-07 ("Closing the day", steps 5–6), SOP-18 item 3 ("Reconciliation"); Ops §3 |
| M14-FR-04 | Store/day close, locking, controlled reopen, evidence pack | Explained | SOP-07, SOP-09, SOP-15, SOP-18; Ops §2 |
| M15-FR-01 | Void, refund, discount, no-sale and cash-anomaly rules | Explained | SOP-05 (void reasons), SOP-06 ("Open drawer (no sale)" only with a manager), SOP-09 ("Investigations": a run of voids, a suspicious refund), SOP-18 item 32 (owner alert "Large discount on one bill") |
| M15-FR-02 | Coupon, loyalty, delivery, supplier and purchase fraud signals | Not explained yet (gap) | SOP-09 and SOP-18 explain **Investigations** (the cases), but no guide says which coupon, loyalty, delivery, supplier or purchase signals raise a case |
| M15-FR-03 | Employee purchases, related-party, duplicate bank-account controls | Explained | SOP-09, SOP-15, SOP-18 |
| M15-FR-04 | Case management, evidence preservation, outcome feedback | Explained | SOP-09, SOP-15, SOP-18 |
| M16-FR-01 | Unified guest/registered identity, household, contact verification | Explained | SOP-06, SOP-08, SOP-17 |
| M16-FR-02 | Consent purpose, channel preference, withdrawal and history | Explained | SOP-08, SOP-17 |
| M16-FR-03 | Access, correction, export, erasure / retention handling | Explained | SOP-09, SOP-17, SOP-18 |
| M16-FR-04 | Segments, lifetime value, complaints, engagement history | Explained | SOP-09, SOP-17, SOP-18 |
| M17-FR-01 | Earn/burn, tiers, expiry, reversal and liability | Explained | SOP-06, SOP-08, SOP-17 |
| M17-FR-02 | Coupons, referrals, memberships, subscriptions, personalized offers | Not explained yet (gap) | Coupons at the till are explained (SOP-05, step "Coupon"). Referrals, memberships, subscriptions and personal offers are in no guide (the roadmap places referrals after the pilot: OB-58) |
| M17-FR-03 | Gift cards, store credit, fraud limits, balance reconciliation | Explained | SOP-08 ("Gift cards", "Store credit & vouchers"), SOP-05 (paying with a gift card or store credit), SOP-15, SOP-17 item 55 |
| M17-FR-04 | Family pooling and omnichannel consistency | Not explained yet (gap) | Family pooling of points is in no guide |
| M18-FR-01 | Unified order lifecycle and branch/serviceability selection | Explained | SOP-08, SOP-17 |
| M18-FR-02 | Stock reservation, order routing, split/partial order, backorder | Explained | SOP-08 ("Online orders": move an order one step at a time; cancelling gives its stock back), SOP-17 item 59; cross-branch routing is after the pilot (OB-58, R5) |
| M18-FR-03 | Pickup, scheduled/express delivery, dark-store readiness | Explained | SOP-08 ("Delivery area and slots"), SOP-17 item 60 (until the owner types his own figures, delivery orders are refused) |
| M18-FR-04 | Cancellation, substitution, returns, refunds, channel reconciliation | Explained | SOP-08, SOP-17 |
| M19-FR-01 | Wave/single picking, substitution preference, quality checks | Explained | SOP-08, SOP-09, SOP-13, SOP-15, SOP-16, SOP-17, SOP-18 |
| M19-FR-02 | Packing, temperature/handling requirements, dispatch | Explained | SOP-13 |
| M19-FR-03 | Driver/partner assignment, route, geofence, proof of delivery | Explained | SOP-14; Ops §9 |
| M19-FR-04 | COD, failed delivery, return-to-origin, SLA management | Explained | SOP-14 |
| M20-FR-01 | OTP/account, catalogue, search, filters, barcode/voice, multilingual UX | Not explained yet (gap) | The customer app has no customer guide. The shop's side: "App content", "Online store" (SOP-08, SOP-17) |
| M20-FR-02 | Cart, lists, favourites, repeat order, recommendations | Not explained yet (gap) | The customer app has no customer guide |
| M20-FR-03 | Slots, payments, tracking, notifications, digital receipts, support | Not explained yet (gap) | The customer app has no customer guide. The shop's side: "Delivery area and slots", "Online orders" (SOP-08, SOP-17) |
| M20-FR-04 | Ratings, accessibility, privacy centre, account controls | Not explained yet (gap) | The customer app has no customer guide. The shop's side: "Customer data requests" (SOP-18) |
| M21-FR-01 | Campaign segments and consent-safe WhatsApp/SMS/email/push | Explained | SOP-08, SOP-17 |
| M21-FR-02 | Abandoned cart, occasions, win-back, attribution | Explained | SOP-08, SOP-17 |
| M21-FR-03 | Complaint, enquiry, warranty, lost-and-found, compensation approval | Explained | SOP-08, SOP-17 |
| M21-FR-04 | SLA, escalation, resolution and satisfaction | Explained | SOP-08, SOP-17 |
| M22-FR-01 | Customer-specific price, credit, terms and contract | Not in use yet | Business customers are switched off; business bills stay on the old system (OB-280, OB-384); SOP-08, SOP-15 and SOP-17 item 58 say so |
| M22-FR-02 | Quote → sales order → proforma → challan → invoice | Not in use yet | Business customers are switched off; business bills stay on the old system (OB-280, OB-359, OB-384). Quotations at the till are explained (SOP-08 "Quotations", SOP-05) |
| M22-FR-03 | Bulk / recurring orders, salesperson and commission | Explained | SOP-09, SOP-15, SOP-18 |
| M22-FR-04 | B2B portal, outstanding and collection tracking | Not in use yet | The business customer portal is switched off (OB-384); SOP-08, SOP-17 item 58 |
| M23-FR-01 | Ledger mapping, journals, AP/AR, cost/profit centres | Explained | SOP-09, SOP-15, SOP-18 |
| M23-FR-02 | GST configuration, credit/debit notes, tax audit evidence | Explained | SOP-15, SOP-18; Ops §3 |
| M23-FR-03 | Cash/bank/card/UPI/gateway/refund reconciliation | Explained | SOP-15, SOP-18; Ops §3 |
| M23-FR-04 | Tally connector, retry queue, period close, balance validation | Explained | SOP-15 ("Tally files": a day Tally could not be given waits with its reason; "Month-end"), SOP-18 items 1–2 |
| M24-FR-01 | RFQ response, catalogue/cost proposals, ASN and invoice submission | Explained | SOP-08, SOP-12, SOP-15, SOP-17 |
| M24-FR-02 | PO acknowledgement, delivery status, claims and statement | Explained | SOP-08, SOP-12, SOP-15, SOP-17 |
| M24-FR-03 | Access isolation, document expiry and partner audit trail | Runs by itself | Each supplier sees only its own records on its portal; what a supplier sends waits on "Supplier submissions" until a buyer accepts it (SOP-08, SOP-17 item 21) |
| M24-FR-04 | API/EDI readiness for high-volume partners | Explained | SOP-19 ("Partners and sandboxes", "Developer guide") |
| M25-FR-01 | Employee assignment, authorization, shift/roster, attendance | Explained | SOP-09, SOP-18 |
| M25-FR-02 | Daily tasks, opening/closing, handover and escalation | Explained | SOP-09, SOP-18 |
| M25-FR-03 | Training, certification, productivity and incentives | Explained | SOP-09, SOP-18 |
| M25-FR-04 | Role-aware SOP / help centre and acknowledgement | Explained | SOP-06, SOP-09, SOP-15, SOP-16, SOP-18; Ops §8 |
| M26-FR-01 | Asset, warranty, AMC, service and spare tracking | Explained | SOP-08, SOP-17 |
| M26-FR-02 | Refrigeration/cold-room, power/UPS/DG and IoT readiness | Explained | SOP-08 ("Facilities set-up": cold rooms and machines), SOP-17 item 48; the UPS: Ops §5 and owner guide Part 27 |
| M26-FR-03 | Cleaning, pest, fire, safety and maintenance schedules | Explained | SOP-08 ("Facilities", "Food-safety checks"), SOP-17 item 48 |
| M26-FR-04 | Energy, downtime, incidents and compliance evidence | Not explained yet (gap) | Safety incidents are explained (SOP-18), but energy and downtime figures are in no guide |
| M27-FR-01 | Concessionaire contracts, deposits, rent/revenue share, utilities | Not in use yet | Concessions are switched off for this shop (OB-304, owner 23 Oct 2026); SOP-15 and SOP-18 item 6 say so |
| M27-FR-02 | Separate stock ownership and restricted access | Not in use yet | Concessions are switched off for this shop (OB-304); SOP-15, SOP-18 item 6 |
| M27-FR-03 | Counter sales settlement, invoices and reconciliation | Not in use yet | Concessions are switched off for this shop (OB-304) |
| M27-FR-04 | Agreement / insurance / licence expiry alerts | Not in use yet | Concessions are switched off for this shop (OB-304) |
| M28-FR-01 | Wastage, damage, expiry, donation and destruction approvals | Explained | SOP-08, SOP-17 |
| M28-FR-02 | Scrap / recycling sales and evidence | Explained | SOP-08, SOP-15, SOP-17 |
| M28-FR-03 | Carry bags, reusable packaging and packaging inventory | Explained | SOP-08, SOP-17 |
| M28-FR-04 | Waste, energy and sustainability reports | Explained | SOP-09 ("Waste analytics", "EPR registers"), SOP-18 items 29 and 31 |
| M29-FR-01 | Sales, margin, cash, stock, purchase, customer, fulfilment KPIs | Explained | SOP-16 (B1 Today and the Morning brief, B6 Reports), SOP-15 (B5 Reports), SOP-09 ("Reports & figures") |
| M29-FR-02 | Comparisons and drill-through | Explained | SOP-09, SOP-18 |
| M29-FR-03 | Freshness indicator, thresholds, alerts and approval inbox | Explained | SOP-09, SOP-18 |
| M29-FR-04 | Scheduled reports, exports and daily AI narrative | Explained | SOP-16 (B1 step 8: the brief prepared at a fixed time — sending is switched off), SOP-18 item 32 (scheduled reports). The AI narrative is not in use: the shop-wide AI switch is on (OB-296) |
| M30-FR-01 | Template-driven import: validate → preview → approve → commit | Explained | SOP-09, SOP-15, SOP-18; Ops §12 |
| M30-FR-02 | Exports for every authorized master and transaction domain | Explained | SOP-09 and SOP-18 item 44 ("Import & export"), SOP-15 ("Download to Excel" on every list) |
| M30-FR-03 | Duplicate, mandatory-field, reference and reconciliation controls | Explained | Ops §12 (the Bpal load: every row judged, set aside with its reason, two people), SOP-09 ("Import & export": checked row by row) |
| M30-FR-04 | Job history, row-level errors, rollback and data-quality score | Explained | SOP-09 and SOP-18 item 44 ("Import & export"); Ops §12 ("Download what was set aside") |
| M31-FR-01 | Versioned document storage, templates and retention | Explained | SOP-09, SOP-18 |
| M31-FR-02 | Receipt / invoice / PO / GRN / statement generation | Explained | SOP-06 |
| M31-FR-03 | Email / SMS / WhatsApp / push routing, consent and delivery status | Explained | SOP-08 ("Message queue", "Do not contact", "Check consent"), SOP-17 items 52–53 |
| M31-FR-04 | Retry, suppression, cost and template approval controls | Explained | SOP-08, SOP-17, SOP-18 |
| M32-FR-01 | Versioned APIs, OAuth/service identities, webhooks, idempotency | Explained | SOP-19 ("Partner webhooks", "Keys and credentials", "Developer guide"), SOP-18 item 50 |
| M32-FR-02 | Connector SDK, mapping, throttling, retry, dead-letter | Explained | SOP-09, SOP-18, SOP-19 |
| M32-FR-03 | Sandbox, API documentation, secrets, usage monitoring | Explained | SOP-18, SOP-19 |
| M32-FR-04 | Tally, payments, GST, messaging, logistics, hardware adapters | Explained | SOP-09 |
| M33-FR-01 | Tenant/company settings, jobs, feature flags, configuration history | Explained | SOP-16 part C ("Settings"), SOP-18 item 39 ("Feature switches"), SOP-19 ("Failed jobs"); Ops §1 |
| M33-FR-02 | Device, terminal, application version, remote-session controls | Explained | SOP-19 ("Tills & devices", "Store computers"), SOP-18 items 45–46; Ops §6 (versions and updates), Ops §9 (handhelds) |
| M33-FR-03 | Controlled, audited support access with time-bound approval | Explained | SOP-16 part C ("Outside access"), SOP-18 item 49; Ops §11 |
| M33-FR-04 | Status centre, diagnostics, licence/entitlement, service management | Explained | Ops §1 (the About screen, the status check), Ops §6 (the licence in reduced mode); SOP-19 ("Connections", "Operational alerts") |
| M34-FR-01 | Immutable who/what/when/where/before/after records | Explained | SOP-15, SOP-18 |
| M34-FR-02 | Search, export, legal hold and retention | Explained | SOP-18 items 27 ("Document retention") and 43 ("Audit log"), SOP-15 ("Audit log") |
| M34-FR-03 | Licence/certificate register, food-safety, metrology, privacy evidence | Explained | SOP-07, SOP-09, SOP-18, SOP-19 |
| M34-FR-04 | Risk, control, incident, remediation, attestation registers | Explained | SOP-07, SOP-09, SOP-18, SOP-19; Ops §13 |
| M35-FR-01 | Encrypted scheduled backups, immutable/off-site copy, restore tests | Explained | Ops §7 (backups and restoring), Ops §3 (the monthly restore test) |
| M35-FR-02 | RPO/RTO, store/cloud recovery, business-continuity runbooks | Explained | SOP-09, SOP-18, SOP-19; Ops §5, §6, §7 |
| M35-FR-03 | Metrics, logs, traces, sync lag, queue and integration health | Explained | SOP-07, SOP-18, SOP-19; Ops §4 |
| M35-FR-04 | Alert ownership, escalation, incident/postmortem, capacity planning | Explained | SOP-08, SOP-09, SOP-18, SOP-19; Ops §13 |
| M36-FR-01 | Tenant isolation, plans, entitlements, metering, subscription readiness | Explained | SOP-18, SOP-19 |
| M36-FR-02 | White-label / configuration without code forks | Explained | SOP-18, SOP-19 |
| M36-FR-03 | Tenant export, closure, support boundaries, upgrade compatibility | Not in use yet | Selling the product to other shops is P4 (R8); one shop today. The licence and a shop's own export: `docs/runbooks/licensing.md` |
| M36-FR-04 | Partner implementation and developer ecosystem | Explained | SOP-19 |

**Module requirements: 144.** 127 explained · 1 run by themselves (explained where they show) · 8 not in use yet · 8 not explained yet (gaps).

### The modules

| Module | Title | Its requirements |
|---|---|---|
| M01 | Organization, branch and configuration | 4: 4 explained — sheets SOP-09, SOP-16, SOP-18, SOP-19 |
| M02 | Identity, RBAC and approvals | 4: 4 explained — sheets SOP-05, SOP-07, SOP-09, SOP-15, SOP-16, SOP-18, SOP-19 |
| M03 | Product information and master data | 4: 4 explained — sheets SOP-07, SOP-08, SOP-17 |
| M04 | Merchandising, space and planograms | 4: 4 explained — sheets SOP-08, SOP-17 |
| M05 | Pricing and promotions | 4: 4 explained — sheets SOP-06, SOP-07, SOP-08, SOP-09, SOP-15, SOP-16, SOP-17 |
| M06 | Supplier and procurement | 4: 4 explained — sheets SOP-07, SOP-08, SOP-10, SOP-12, SOP-15, SOP-17 |
| M07 | Receiving, QC and three-way match | 4: 4 explained — sheets SOP-07, SOP-08, SOP-10, SOP-12, SOP-15, SOP-17 |
| M08 | Inventory ledger and availability | 4: 4 explained — sheets SOP-06, SOP-07, SOP-08, SOP-10, SOP-11, SOP-17 |
| M09 | Warehouse and replenishment | 4: 4 explained — sheets SOP-08, SOP-11, SOP-12, SOP-17 |
| M10 | Batch, expiry, quality and recall | 4: 4 explained — sheets SOP-07, SOP-08, SOP-10, SOP-11, SOP-17 |
| M11 | Fresh food and internal production | 4: 4 explained — sheets SOP-09, SOP-15, SOP-17 |
| M12 | POS sales and checkout | 4: 4 explained — sheets SOP-05, SOP-06, SOP-07, SOP-17 |
| M13 | Returns, exchanges and refunds | 4: 4 explained — sheets SOP-05, SOP-06, SOP-07, SOP-08, SOP-10, SOP-15, SOP-17 |
| M14 | Till, cash office and day close | 4: 4 explained — sheets SOP-05, SOP-06, SOP-07, SOP-09, SOP-15, SOP-16, SOP-18 |
| M15 | Loss prevention and fraud | 4: 3 explained, 1 not explained yet (gap) — sheets SOP-05, SOP-06, SOP-09, SOP-15, SOP-18 |
| M16 | Customer 360 and consent | 4: 4 explained — sheets SOP-06, SOP-08, SOP-09, SOP-17, SOP-18 |
| M17 | Loyalty, membership and gift value | 4: 2 explained, 2 not explained yet (gap) — sheets SOP-06, SOP-08, SOP-15, SOP-17 |
| M18 | Order management and omnichannel | 4: 4 explained — sheets SOP-08, SOP-17 |
| M19 | Picking, packing and delivery | 4: 4 explained — sheets SOP-08, SOP-09, SOP-13, SOP-14, SOP-15, SOP-16, SOP-17, SOP-18 |
| M20 | Customer mobile app and web commerce | 4: 4 not explained yet (gap) — sheets see the rows above |
| M21 | CRM, marketing and service desk | 4: 4 explained — sheets SOP-08, SOP-17 |
| M22 | B2B and institutional sales | 4: 1 explained, 3 not in use yet — sheets SOP-08, SOP-09, SOP-15, SOP-17, SOP-18 |
| M23 | Finance, tax and accounting bridge | 4: 4 explained — sheets SOP-09, SOP-15, SOP-18 |
| M24 | Supplier and external partner portals | 4: 3 explained, 1 runs by itself — sheets SOP-08, SOP-12, SOP-15, SOP-17 |
| M25 | Workforce, tasks and SOP | 4: 4 explained — sheets SOP-06, SOP-07, SOP-09, SOP-15, SOP-16, SOP-18 |
| M26 | Facilities, assets and utilities | 4: 3 explained, 1 not explained yet (gap) — sheets SOP-08, SOP-17 |
| M27 | Concession and shop-in-shop | 4: 4 not in use yet — sheets SOP-15, SOP-18 |
| M28 | Waste, disposal and sustainability | 4: 4 explained — sheets SOP-08, SOP-15, SOP-17 |
| M29 | Owner command centre and BI | 4: 4 explained — sheets SOP-09, SOP-15, SOP-16, SOP-17, SOP-18 |
| M30 | Import, export and data quality | 4: 4 explained — sheets SOP-09, SOP-15, SOP-18 |
| M31 | Document, notification and communications | 4: 4 explained — sheets SOP-06, SOP-08, SOP-09, SOP-17, SOP-18 |
| M32 | Integration and developer platform | 4: 4 explained — sheets SOP-09, SOP-18, SOP-19 |
| M33 | Platform administration and support | 4: 4 explained — sheets SOP-09, SOP-18, SOP-19 |
| M34 | Audit, risk and compliance evidence | 4: 4 explained — sheets SOP-07, SOP-09, SOP-15, SOP-18, SOP-19 |
| M35 | Backup, disaster recovery and observability | 4: 4 explained — sheets SOP-07, SOP-08, SOP-09, SOP-18, SOP-19 |
| M36 | Commercialization and multi-tenant readiness | 4: 3 explained, 1 not in use yet — sheets SOP-16, SOP-18, SOP-19 |

## 3. The developer extensions (D01–D14)

| Extension | Area | Status | Explained in | Extension lines the sheets list |
|---|---|---|---|---|
| D01 | Product and catalogue | Explained | SOP-17 (products, barcodes, app content), SOP-08 ("App content"); Ops §12 (barcodes from Bpal) | D01-FR-06 |
| D02 | Merchandise planning | Explained | SOP-08 and SOP-17 ("Shelves & shop floor", "Store groups and seasons", "Supplier display space") | D02-FR-02, D02-FR-06 |
| D03 | Supplier and buying | Explained | SOP-12 (buying), SOP-15 (supplier bills), SOP-08 ("Supplier rebates") | D03-FR-02, D03-FR-03 |
| D04 | POS and cash | Explained | SOP-05, SOP-06 (the till, cash, the queue till); Ops §2, §4, §10 | D04-FR-05 |
| D05 | Inventory and quality | Explained | SOP-10, SOP-11 (the stock ledger, counts, quarantine), SOP-08 | D05-FR-03, D05-FR-05 |
| D06 | Pricing and promotions | Explained | SOP-07 ("Change a price"), SOP-08 ("Pricing", "Promotions", "Price mismatches"), SOP-16 (B3) | D06-FR-03 |
| D07 | Customer and loyalty | Explained | SOP-08 ("Customers & service"), SOP-17, SOP-18 ("Customer data requests") | D07-FR-04, D07-FR-05 |
| D08 | Customer app/web | Not explained yet (gap) | The shop's side is explained (SOP-08, SOP-17: "App content", "Online store", "Delivery area and slots"); the customer app itself has no guide | — |
| D09 | OMS and delivery | Explained | SOP-13, SOP-14 (picking and delivery), SOP-08 ("Dispatch", "Delivery exceptions", "Online orders") | D09-FR-05 |
| D10 | Finance and tax | Explained | SOP-15 (the books, GST, Tally, reconciliation, month-end), SOP-18 section 1; Ops §3 | D10-FR-03 |
| D11 | Store and workforce | Explained | SOP-09 and SOP-18 ("Staff, rota & tasks", "Checklists", "Safety incidents", "Training and adoption"), SOP-07 ("Store tasks") | D11-FR-02, D11-FR-04, D11-FR-06 |
| D12 | Platform/admin | Explained | SOP-18 section 6 ("Setup, people & access"), SOP-19 (devices, switches, jobs, outside access); Ops §1, §6, §8 | — |
| D13 | Reporting/owner | Explained | SOP-09 and SOP-18 ("Reports & figures"), SOP-16 (B6 Reports) | — |
| D14 | Hardware/integration | Explained | Ops §10 (scanner, printer, scales, drawer, card machine), SOP-18 item 45, SOP-19 ("Tills & devices", "Shelf labels and floor devices"); electronic shelf labels and kiosks not connected yet | D14-FR-05, D14-FR-06 |

## 4. The workflows (WF-01–WF-20)

| Workflow | Name | Status | Explained in |
|---|---|---|---|
| WF-01 | Product onboarding | Explained | SOP-07, SOP-08, SOP-16, SOP-17 |
| WF-02 | Supplier onboarding | Explained | SOP-08 |
| WF-03 | Purchase planning | Explained | SOP-07, SOP-08, SOP-12, SOP-17 |
| WF-04 | Receiving | Explained | SOP-07, SOP-08, SOP-10, SOP-17 |
| WF-05 | Supplier invoice | Explained | SOP-07, SOP-15, SOP-17 |
| WF-06 | Replenishment | Explained | SOP-06, SOP-08, SOP-11 |
| WF-07 | Stock transfer | Explained | SOP-08, SOP-11, SOP-17 |
| WF-08 | Stock count | Explained | SOP-07, SOP-08, SOP-11, SOP-17 |
| WF-09 | Expiry/recall | Explained | SOP-07, SOP-08; Ops §13 |
| WF-10 | POS sale | Explained | SOP-05; Ops §2, §4 |
| WF-11 | POS return | Explained | SOP-06, SOP-08, SOP-10, SOP-17 |
| WF-12 | Day close | Explained | SOP-05, SOP-06, SOP-07; Ops §2 |
| WF-13 | Customer order | Explained | SOP-08 |
| WF-14 | Fulfilment | Explained | SOP-08, SOP-13, SOP-17 |
| WF-15 | Delivery | Explained | SOP-08, SOP-14 |
| WF-16 | Online cancellation/return | Explained | SOP-08, SOP-17 |
| WF-17 | Customer service | Explained | SOP-08, SOP-17 |
| WF-18 | Finance close | Explained | SOP-09, SOP-15, SOP-18; Ops §3 |
| WF-19 | Migration/cutover | Explained | SOP-09, SOP-16; Ops §12 |
| WF-20 | Release/incident | Explained | SOP-09, SOP-18, SOP-19; Ops §6, §13 |

## 5. In numbers

- Screens of the office menu: **176 of 176** named in a guide sheet; every role that may open a screen has it in its own sheet.
- Requirements mapped: **178 of 178** (144 module requirements, 14 extensions, 20 workflows): 160 explained, 1 run by themselves, 8 not in use yet, 9 not explained yet.
- The gaps (not explained yet) are listed in the rows above with what is missing; each is for a later guide, never hidden.

