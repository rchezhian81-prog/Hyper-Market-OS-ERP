# Sheet 15 — The accountant and the chartered accountant: user guide

**Sheet id:** SOP-15 · **Rules:** hard rule 4 (no shared logins), hard rule 2 (the books are never overwritten) · **Language:**
English (Tamil: `sop-15-accountant-guide.ta.md`)
**For:** the accountant (Parts A to D) and the chartered accountant (Part E).

## Part A — What you do in the system, and signing in

The accountant checks supplier bills against their orders, approves what other people ask for, posts each trading day
into the accounts (the **Day book**), reads the GST figures, makes the Tally files and helps close the month. You never
type a figure into the books: every figure comes from the bills, the tills and the deliveries. A mistake is corrected by
a new entry, never by changing an old one. Money that leaves the shop always needs a second person.

1. At the store computer, the sign-in page says **Welcome back.** Type **your own** staff ID in **Staff ID** and **your
   own** six-digit PIN in **PIN (6 digits)**, then press **Sign in**. You go straight to your own work.
2. Never use anyone else's staff ID or PIN, and never let anyone sign in for you. Press **Sign out** (at the bottom of
   the menu) whenever you leave the desk.
3. If it says **That staff ID and PIN do not match. Try again.**, type both again slowly. After five wrong PINs it says
   **Too many wrong PINs. Wait fifteen minutes, then try again.** If you have forgotten your PIN, tell the owner (Sheet 4).
4. An office sign-in lasts 30 minutes. When it says **Your office sign-in has ended. Enter your PIN again.**, type your
   PIN again; nothing you saved is lost.

**The screen.** On the left is the menu. **YOUR DAILY WORK** holds your five daily screens: **Supplier bills**,
**Approvals**, **Day book**, **GST returns** and **Reports**. Everything else you may open is under **MORE**, grouped by
workspace (for example **Cash, accounts & GST**). The box **Find a screen** finds a screen by a word, for example "Tally"
or "GST". The language button at the top (it shows the word "Tamil" in Tamil letters) switches every screen to Tamil; pressed again (it then says **English**) it switches back. Every list has **Search this
list** and **Download to Excel**.

## Part B — Your daily work, in the order of the day

### B1. Approvals — first thing in the morning

5. Open **Approvals**. **Waiting for you** shows what other people asked for that you may decide. You can never approve
   your own request: it says **You asked for this, so a different person must decide it (§28).**
6. Open a request. Read **Exactly what will happen**, **Why** and the **Amount**. Type **Your reason (the person who asked
   will read it)**, then press **Approve** or **Reject**.
7. You should see **Approved. The person who asked can now go ahead — once.** or **Rejected. The person who asked will
   see your reason.** If it says **Write your reason first — the person who asked will read it.**, type the reason and
   press again. If it says **That request is
   no longer waiting for you**, someone already decided it; the list is read again by itself.
8. Requests you decide as the accountant include: **Check a supplier bill**, **Pay a supplier**, **Close and sign an
   accounting month**, **Change the GST rate of an HSN class**, and the owner's own requests that need the accountant
   (for example **The owner quotes a customer below the margin floor (accountant approves)**).
9. **What you asked for** shows your own requests: **Waiting for a second person**, **Approved by …**, **Rejected by …**,
   or **Expired — it was not used in time. Ask again.**

### B2. Supplier bills — checking each bill against its order

10. Open **Supplier bills**. Under **Bills waiting to be checked against the order** the count says how many wait.
    Handing in and typing a bill is done by the person with that right (the store manager or the buyer); you check them.
11. On a waiting bill press **Check against the order**. Head office compares what was ordered, what arrived and what
    the bill claims. You see **These agree — the bill may be paid**, or **Do not pay this yet** with **What head office
    found** for each line (**Agrees**, **Within the allowed difference**, **Does not agree**).
12. A bill that says **Do not pay this yet** stays **checked — held back, do not pay yet**. Do not pay it. Tell the buyer
    what head office found; the supplier sends a corrected bill or a credit.
13. **Deliveries waiting for their bill:** goods that came with no order, or not on the order, show **Cost not known**.
    Choose **The supplier bill for this delivery** and press **Match this bill to the delivery**. The stock's cost becomes
    the bill's. If it says **No bill on head office's register names these goods yet**, the bill has not been handed in.
    At the month end, such a delivery counts ONCE in purchases (OB-964, OB-965): while its bill is not matched and the
    item has no other cost, that month's **Stock adjustment** waits ("no buying cost"); once the bill is matched — even in
    a later month — that month is valued at the bill's price and can be posted, and the bill adds nothing more. If the
    month was already posted before the bill was matched, it is never posted again: only the difference between the bill
    and what that month counted goes into the bill's own month.
    With no purchase order, matching the bill to the delivery is also its check (OB-966): the bill shows **Checked
    against the delivery (no purchase order)** and is paid for what the delivery brought in — a bill for more than came
    in says **Do not pay this yet** for the extra. **Post the payables to the books** then puts it in the books like any
    checked bill.
    Freight and other charges on such a bill go into the goods' cost exactly as on an order bill (OB-970): 10 units,
    ₹500 + ₹50 freight → ₹55 each, and the goods-received account nets to zero at the month end. Units still in
    quarantine are paid, and carry the freight, only after a second person releases them (OB-971).
14. **Paying a supplier** (the bill is matched and may be paid): under **Record a payment to a supplier** choose the
    **Supplier**, type **Amount to pay (₹)**, choose **How it was paid**, tick the bills it settles, and press **Ask for
    approval**. This records a payment — it does not send any money. A different person approves it on their
    **Approvals** page.
15. After the approval, pay from the bank as usual. Then, under **Approved — record it when paid**, type **Paid on** (day
    / month / year) and the **Reference (UTR, cheque or UPI number)**, and press **Record this payment** on that line.
    You should see **Recorded. Still owed to the supplier: …**. What is recorded is exactly what was approved. If it
    says **The day it was paid cannot be a day still to come.**, correct the day.
16. **Supplier advances** (money paid before the bill) work the same way: **Pay an advance** → **Ask for approval to
    pay** → record it when paid. **Debit notes to a supplier**: type the **Supplier code**, press **Show the debit
    notes**, and issue a raised note to give it its number.

### B3. Day book — posting yesterday into the accounts

17. Open **Day book**. In **Trading day** type the day (day / month / year, for example 31/10/2026) or press
    **Calendar**, then press **Show the day**.
18. Read **What the tills sent for this day** first: the bills, the takings by cash, card and UPI, and the returns, as
    the tills sent them. It says how many bills are **not yet in the books**.
19. Press **Post this day to the accounts**. A sheet **BEFORE THIS IS SENT** says which day will be posted (for example
    **The day 1 December 2026 will be posted to the accounts**) and that it is **In your name**. Press **Post this day**
    (or **Go back** to stop). You should see **Posted.** and the **Journals** with each **Debit** and **Credit**.
20. If it says **The day cannot be posted yet: the shop's account names have not been set up**, or after posting **The
    posting map is not defined — an accountant defines the rules first**, open **MORE → Cash, accounts & GST → Accounts
    and Tally names** first (Part C); nothing was posted. If it says **Nothing new to post — the day is already
    posted, or has no sales.**, nothing is wrong: a day posted twice is one posting.
21. **Exceptions** are lines that could not be posted (for example **Tax rate unknown** or **No posting rule for this
    kind**). Each stays **Open — not in the accounts** until a later posting covers it; it is never dropped. Fix the
    cause (a GST rate, a posting rule) and post the day again.
22. A day of a closed month is posted to the next open month and says **Posted late to the next open period**.
23. **Evidence pack for the CA** at the bottom: for a closed day, download it as CSV or JSON for the chartered
    accountant.

### B4. GST returns — reading the month

24. Open **GST returns**. The tabs are **Monthly GST**, **Yearly returns** and **TDS**. The returns needing attention
    come first; **Every return is settled — nothing needs attention.** means there is nothing to do.
25. **This month's GST, from head office:** pick the **Month** and press **Show**. GSTR-3B is worked out from the tills'
    banked sales less returns — never typed. **Provisional — GSTR-1 for this month is not filed yet** means the
    figures still move as sales reach head office. Read **Needs a person** and the **Filing calendar** (each return's
    **Due** day, and **OVERDUE** when late).
26. Preparing, approving and filing a return is the owner's (one person prepares, a different person approves). Nothing
    is filed to the GST portal from this page: the **GSTN file** is downloaded and uploaded on the portal by hand, and
    the portal's acknowledgement number is recorded with **Record it filed by hand (ARN)**.
27. **Reverse charge** stays **SWITCHED OFF** until the chartered accountant lists the heads and the owner switches it
    on. A reverse-charge purchase is still recorded: under **Record a reverse-charge purchase** fill in the supplier, the
    day, the value and the place of supply, and press **Record the purchase**. While it is switched off no self-invoice
    is issued.
28. Input tax credit: open **MORE → Cash, accounts & GST → Input tax credit (GSTR-2B)**, pick the **Month**, upload the
    **GSTR-2B file from the GST portal (JSON)** and press **Upload**. Accept, reject or keep pending each line. Only
    accepted lines are claimed in GSTR-3B.

### B5. Reports — the figures you need

29. Open **Reports**. **Reports you can run** lists every report; type a word in **Find a report**. Press **Run** beside
    a report (for example **GST**, **Money in the bank**, **Invoice differences**, **Purchases by supplier**, **How
    people paid**, **Margin**). Every number says when it was true.
30. Choose the period at the top (**Today**, **Yesterday**, **This week (Monday to today)**, **Last week (Monday to
    Sunday)**, **This month**, **Last month**, or **From – to (choose the days)**) and press **Show**. **Print / Save as
    PDF** prints it; **Write this out to a file** saves it; **Back to the list** returns.

**At the end of the day:** make sure nothing is left in **Approvals → Waiting for you**, then press **Sign out**.

## Part C — Less frequent work (under MORE)

**Cash, accounts & GST**
- **Accounts and Tally names** — once, before anything posts: which account each kind of posting goes to, and its name
  in Tally. **Kinds waiting for a rule** post nothing until mapped; **Accounts with no Tally name** keep their vouchers
  out of the Tally file. Which account is your decision. **Opening stock cost** (`opening_stock_cost`, OB-963): when a
  cost typed for opening stock the old system had no cost for is approved, it posts its own journal — debit the
  inventory account (the SAME account the month-end stock adjustment uses), credit the opening-balance adjustment
  (suggested `opening_balance_adjustment`, an equity account; confirm it). Until you add the rule, it waits.
- **Tally files** — every week (or as your CA asks): **Show the daily files**, then download a day and import it in
  Tally. **Make the files now** builds any day not yet made. A day Tally could not be given waits with its reason; it is
  never dropped. **Supplier bills for Tally, for a month**: pick the **Month** and press **Make the month's
  supplier-bill file**. **Trial balance for a month**: pick the month and press **Show the trial balance**.
- **Month-end** — at the end of each month. The tabs are **Card and UPI with no answer**, **Profit and loss**, **Stock
  adjustment**, **Budget and assets**, **Close or reopen the month**, **Owed to customers**, **Into the books** and
  **For the CA**. To close, under **Close and sign this month** press **Ask for the signature**; the signature is given
  on **Approvals**; then the owner presses **Close the month**. After that no day of the month can be posted or changed.
  A closed month is reopened only with **Ask for approval** and a reason.
  On **Into the books**, **Opening stock costs typed and approved** lists each approved opening stock cost, whether its
  journal is in the books and, if not, why. After you add the rule, press **Post what is not in the books** once. The
  month-end stock adjustment waits while one is not in the books (else cost of goods sold would take it).
- **Finance** — the month's figures twice (the shop's own record and what the accounts received) and **What is stopping
  this month closing**. Closing is on Month-end, not here.
- **Reconciliation** — opens Month-end on **Card and UPI with no answer**.
- **Card, UPI and bank** — load the provider's **settlement file** and the bank's statement (.csv), record **Cash taken
  to the bank** with the deposit slip number, and see every difference until a named person closes it.
- **Bank reconciliation** — each line of a loaded bank statement, matched to a payout, a cash deposit or a supplier
  payment, or left unmatched as an exception. Load the statement on **Card, UPI and bank** first.
- **Payables and receivables** — what the shop owes suppliers and what credit customers owe, the register beside the
  ledger with the difference shown. **Post the payables to the books** posts them through your mapping.
- **Supplier offer funding** — what a supplier agreed to pay towards an offer; **Record the receipt** when it comes.
- **Concessions** — the shop rents counters (owner, 11 Dec 2026, OB-980; this replaces "not in use" of 23 Oct 2026). The screen is on the menu, Simple shop included. Its figures appear once the owner has the rented-counter part (`dept.concession`) switched on for the shop; until then it says the part is off.
- **GST returns**, **Input tax credit (GSTR-2B)** — see Part B.
- **Reopen a locked day** — only to correct an error found after a day was closed and locked. Give your reason; a
  **different** authorised person approves by keying **their own** till PIN on this screen. Never key their PIN.

**Buying from suppliers** (you read these; the buyer does the work)
- **Buying** — check a supplier's invoice file against the paper total before it is saved (**Check this invoice**).
- **Suppliers** — every supplier and its balance. **Approve a proposed supplier** (made by a different person), and
  **Record a payment to a supplier** (as in step 14).
- **Requisitions and quotes**, **Requests for quotation**, **Standing orders**, **Supplier scorecard** — read only for
  you: what was asked for, quoted, agreed and delivered. The scorecard is built from orders, receipts and bills.
- **Supplier rebates** — what each rebate scheme earned and is owed. **Put earned rebates in the books**, and **Record
  the money** when a supplier pays.
- **Supplier claims** — every claim between the shop and its suppliers: short, damaged or refused goods and debit notes.

**Other screens**
- **Today** — the store's figures for today; tap a figure to go to it.
- **Auto-approve limits** — the limits within which a fixed rule approves an assistant's draft. Every limit needs two
  people. **Stopped — every draft waits for a person** is the normal state.
- **Product checks** — products with no tax mapping, missing allergen details, or no barcode. Read only. A product with
  no GST rate: record the rate on **GST and cess rates** (the owner's screen).
- **Goods receipt review** — what came in the back door, for checking a bill. Read only.
- **Scrap and recycling** — every carton, crate, used oil and damaged stock that leaves the shop, with its money.
- **Production costs** — what each production run's output cost. Read only.
- **Business customers** — switched off for this shop; business bills stay on the old system. Not in use yet.
- **Store credit & vouchers** — the money the shop owes on gift cards and store credit, against the books.
- **Refund exceptions** — refunds that broke a rule (read only).
- **Investigations** and **Related parties and staff buying** — open loss cases, and the owner's list of related people
  and staff salary accounts (**Record it**).
- **Bought together**, **Company report** — reports.
- **Organisation** — the company, store and departments (read only for you).
- **Audit log** — every recorded change: who, when, before and after. Nothing here can be changed.
- **Access review** — who holds which role. **Save the permission matrix (CSV)** for your records.
- **Approval rules** — the money limits and waits; you may ask for a change, the owner approves it.
- **Import & export** — take data out as CSV (**Export**); every export is logged.
- **Sales commission** — commission rates for business salespeople; a rate is in force only after a second person
  approves it.
- **My payslip**, **My self-service** — your own payslip and shifts only.
- **Help and procedures** — this sheet. Read it, then press **I have read this**.

## Part D — When something goes wrong

- **Head office cannot be reached — working from the store computer** (at the top): the internet or head office is
  down. Lists read from head office say **Head office cannot be reached** and nothing on them is current. Wait and try
  again later; nothing was changed. The tills keep selling with no internet — no sale is lost.
- **No connection — not saved. Try again when head office answers; nothing was posted.** (Day book) or **No
  connection — nothing was decided. Try again.** (Approvals): press again later; head office does a request only once.
- **Your role does not include this. Nothing was done.** or **Your role cannot open this**: this is not your work. Ask
  the owner if you need it.
- **Head office refused:** followed by a reason: read the reason; nothing was changed.
- A cash shortage or a till problem: tell the store manager. A computer problem: tell the owner (Sheet 1).

## Part E — The chartered accountant

31. Sign in with **your own** staff ID and PIN as in Part A. Your daily screen is **GST returns**. Under **MORE** you
    also have **Approvals**, **Payroll legal figures**, **Old system checks** and **EPR registers (plastic, e-waste,
    batteries)**.
32. **GST returns:** read the month and the filing calendar as in step 25. Under **Reverse charge → The CA's heads**,
    type each head's **Head code (capitals and digits)**, **Name**, **GST rate (%)** and **Notified under (the CA's
    citation)**, and press **Save the head**; the owner then switches reverse charge on. Under **TDS**, the TDS
    settings are yours to fill.
33. **Payroll legal figures:** fill in each legal figure (EPF and ESI rates, ceilings and headcounts, normal hours, the
    overtime rate, the minimum-wage classes and what every payslip must show), with where it comes from and your
    reference. Until then each says **not confirmed**. Nobody's pay is on this page.
34. **Old system checks:** the twelve migration controls **MG-01** to **MG-12** are steps on this page. Under **The
    figures (control totals)** press **Show the figures**: every figure twice — the old system's and what came across. A
    finance or tax figure is signed only by you, and only by someone who did not run the load.
35. **EPR registers:** the shop's own-brand plastic and the take-back register. Nothing is filed automatically: you
    decide what is uploaded on the CPCB portal (**Download file for the CPCB portal**).
36. **Approvals:** you decide what waits for the chartered accountant, with a reason, as in steps 5 to 7.

**Requirement IDs covered:** M02-FR-03 (approvals, two people); D03-FR-02, WF-05, M06, M07 (supplier bills, three-way
match, payments, debit notes); M23-FR-01, M23-FR-02, M23-FR-03, WF-18, D10-FR-03 (Day book, Tally files, posting map,
GST, settlement, bank, month-end); M14-FR-04 (reopen a locked day); M19-FR-01, M29 (reports); M05-FR-04 (supplier offer
funding); M06-FR-02, M06-FR-03, D03-FR-03, M24-FR-01, M24-FR-02 (buying screens read by the accountant); M27-FR-01
(concessions — the shop rents counters, OB-980); M28-FR-02 (scrap); M11-FR-02 (production costs); M17, M13 (store credit, refund
exceptions); M15-FR-03, M15-FR-04 (investigations, related parties); M22-FR-03 (sales commission); M30-FR-01 (import and
export); M34-FR-01 (audit log); M02-FR-01 (access review); M25-FR-04 (help); MG-01 to MG-12 (old system checks); M23 TDS
and reverse charge; M28 (EPR registers).
