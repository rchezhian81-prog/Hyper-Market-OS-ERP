# Sheet 12 — Buying: requisitions, quotes, orders, suppliers and the budget

**Sheet id:** SOP-12 · **Roles:** Purchase user, Purchase approver (OB-622) · **Language:** English (Tamil:
`sop-12-buying.ta.md`)
**For:** the Purchase user and the Purchase approver, every working day.

**What these two jobs do in the system.** The **Purchase user** raises what the shop needs (a requisition), records
each supplier's quote, compares them and proposes the purchase order. The **Purchase approver** checks a proposed order
and issues it to the supplier, and approves a new supplier and supplier deals. **One person proposes, a different
person issues** — nobody issues their own order or approves their own supplier. Neither job receives goods, enters or
matches a supplier bill, or pays a supplier. The approver issues orders only up to the money limit the owner sets for
the role on **Approval rules**; until he sets one, head office issues nothing in the approver's name.

## Signing in

1. Open the office screens on the store computer. The page says **Welcome back.**
2. Type your **Staff ID** and your own **PIN (6 digits)**, and press **Sign in**. Never use anyone else's; never tell
   anyone yours (Sheet 4 if you forget it).
3. **Your daily work** on the left shows **Buying**, **Requisitions and quotes** and **Suppliers**. The rest is under
   **More**.
4. Press **Sign out** (bottom left) when you leave. If the page says **Your office sign-in has ended. Enter your PIN
   again.**, type your PIN again.

## Daily: raise a requisition and compare quotes (Purchase user)

1. Open **Requisitions and quotes**. Under **Raise a requisition**, type a **Requisition number**, choose the
   **Product** and type the **Quantity (items, or kg / litres)** — whole items, or up to three decimals of a kg or a
   litre (2.5). **Add a line** for each more item. Press **Raise the requisition**. It says **Requisition raised.**
2. Press **Open** on the requisition. Under **Record a supplier's quote**, choose the **Supplier**, type the **Quote
   number**, and for each line the **Price per item, kg or litre (₹)** and the **Lead time (days)**. Leave a line blank
   if that supplier did not quote it. Press **Record the quote**. It says **Quote recorded.** Do this for each supplier.
3. Read the **Comparison**: each line marked **Cheapest** or **Fastest**, and **Cheapest overall** / **Fastest
   overall**. A quote that misses a line is listed under **Could not be compared in full (a line is missing):**.
4. Under **Raise the order from a quote**, choose the **Quote**, the store in **Deliver to**, type an **Order number**,
   and press **Propose the order**. It says **Order proposed — a second person issues it on the Buying page.**

## Daily: raise an order directly (Purchase user)

1. Open **Buying** and the **Raise an order** tab. Choose the **Supplier** and **Deliver to store**.
2. Choose the **Item**, type **How many** and the **Agreed price per item, before GST (in rupees)**. Press **Add this
   item**. Repeat. The GST at the item's rate and the **Total with GST** are shown.
3. Press **Raise the order**. It says **Order proposed — waiting for a second person to approve it**.
4. A very large order stops first: **Not raised yet — this order is worth … more than … (the owner's limit, OB-821).**
   Check the quantities and prices; only if they are right, press **Yes, raise this order**.
5. An order sent back to you is on **Approvals** under **Orders sent back to you**: change it, write **What you
   changed (required)** and press **Resubmit the order**. To take it back: **Withdraw my order**, with the reason.

## Daily: issue a proposed order (Purchase approver)

1. Open **Approvals** (under **More**, **Today & approvals**). Under **Purchase orders waiting to be issued**, read the
   **Supplier**, each **Item**, **How many**, **Agreed price**, **Value** and the **Total**, and who **Raised by**.
2. If it is right, type **Why this order is approved (required)** and press **Issue this order**. It says **Issued —
   the order goes to the supplier.**
3. If it is wrong, type **Your reason or note (required for every button)** and press **Send back to raiser** (they
   can change and resubmit it) or **Reject** (the order ends).
4. If it says **You raised this order, so a second person must issue it.**, you cannot issue it. If it says **Over this
   month's budget — only the owner can issue it.**, leave it for the owner. If it says **Head office did not issue
   it:**, read the reason (for example, your money limit is not set or is too small) and tell the owner.

## Daily: suppliers

1. Open **Suppliers**. The ones that **Needs a person** are at the top, each with the reason in words (for example
   **Proposed — a different person must approve it**, **Owed money but no verified bank account to pay**).
2. **Purchase approver** — under **Approve a proposed supplier**, choose **Which supplier**, write **Why you are
   approving it (this is the record)** (what you checked), and press **Approve the supplier**. It says **Supplier
   approved — it is now active.** A supplier you proposed yourself shows **proposed by you — someone else must approve it**.
3. **Purchase user** — the page says **You can see the suppliers, but adding one needs the purchasing permission.**
   Adding or editing a supplier is the store manager's.
4. **A supplier's papers, bank account and hold**: choose the supplier and press **Show this supplier's papers** to
   read them.

## The other Buying tabs

- **Check against the order** — type the **Purchase order number** and the **Invoice number**, press **Compare them**:
  each item's **Ordered**, **Arrived**, **Invoiced** and **May be paid**, or **Do not pay this yet**.
- **Budget (open to buy)** — choose the **Month** (and a store), press **Show this month**: each category's budget,
  **Committed (issued orders)**, **Waiting for approval** and **Open to buy**. **Setting a budget is the owner's — your
  role can read the budgets but not change them.** An approver may also issue a waiting order from here (**Issue this
  order**); an order over budget goes to the owner.
- **Open orders** — press **Show what is on order**: what is still to come, by buying scope, supplier and store. The
  **Purchase approver** may change an issued order (**Change this order** → **Save the change**) or cancel part of it
  (**Cancel this quantity**), always with **Why**. Head office keeps every earlier version.
- **Reorder** — the reorder settings for each item; **Set an item's reorder settings** → **Save the settings**
  (Purchase user). The stock column shows what is on hand (the Purchase user and the Purchase approver may read stock,
  never change it — owner's decisions OB-943 and OB-946).
- **Supplier invoice** — paste a supplier's lines and type the paper's total, then **Check this invoice** to see
  whether it adds up. Entering supplier bills is kept apart from buying: give the paper bill to the accountant.

## Less frequent (under More)

- **Supplier scorecard** — choose a **Supplier** and days, press **Show the scorecard**: how it really performed;
  **Show the price variance** for what each delivery cost against the agreed price.
- **Standing orders** — **Show the agreements**: agreed prices, a ceiling and dates; each delivery is still an
  ordinary order.
- **Supplier rebates** — **Show the rebates**: what each scheme earned, received and is still owed.
- **Requests for quotation** — the requests sent to suppliers and their answers (sending one is not these roles').
- **Supplier claims** — claims between the shop and its suppliers over deliveries (read).
- **Products**, **Product details**, **Categories**, **Category rules**, **Duplicates and merges**, **GST and cess
  rates**, **Shelf tags**, **App content**, **Organisation** — read, to look an item or place up.
- **My payslip**, **My self-service** — your own pay and rota.
- **Help and procedures** — your sheets (this one), in English and Tamil; read, then press **I have read this**
  (owner's decision OB-941).
- **Stock screens you may look at (read only, owner's decisions OB-943 for the Purchase user and OB-946 for the Purchase
  approver):** **Stock health**, **Stock ledger**,
  **Goods receipt review**, **Dock diary**, **Warehouse**, **Transfers**, **Adjust a quantity**, **Packaging and
  crates**, **Store events** and **Products nobody can sell**. Use them to see what is on hand, what arrived and what
  is slow before you order. You can look only: any change (a move, a count, an adjustment, a transfer, a receipt) says
  your role may not do it — ask the warehouse person or the store manager.

## When something goes wrong

| The screen says | What to do |
|---|---|
| **Give the requisition (or order, or quote) a number first. Nothing was sent.** | Type the number, press again. |
| **Each line needs a product and a quantity above 0 …** | Fix the line's quantity (whole items, or up to 3 decimals of kg / litre). |
| **That quote does not cover every line like for like, so no order can be raised from it.** | Choose a complete quote, or ask the supplier to quote every line. |
| **Write why this order is approved first.** | Type the reason, press **Issue this order** again. |
| **You proposed this supplier, so you cannot approve it.** | A different person approves it. |
| **Your role cannot read stock.** (Reorder tab) | It should not appear: both buying roles read stock (OB-943, OB-946). Tell the owner — your role is not set right. |
| **Head office refused:** / **Head office did not issue it:** | Read the reason; nothing was saved. Tell the owner. |
| **Head office cannot be reached — nothing was saved …** | Buying needs head office. Try again when the line is back. |

**No internet?** Buying, quotes, orders and suppliers are head-office work: with no line these pages save nothing and
say so. The shop still trades: the tills never wait for buying. Call the **store manager** or the **owner**.

**Requirement IDs covered:** M06-FR-01 (supplier records and approval), M06-FR-02 and WF-03 (requisition, quotes,
comparison, purchase order, second-person issue, standing orders), M06-FR-03 (scorecard, rebates), M06-FR-04 (open
orders, changes and cancellations, budget), M07-FR-04 (check against the order), M24-FR-01 and M24-FR-02 (requests for
quotation and supplier claims, read), M09-FR-02 (reorder settings).
