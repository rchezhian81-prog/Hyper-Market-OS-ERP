# Product recall runbook

**M10-FR-03/04 · B11 · WF-09.** Written to be followed by a store manager, not a
programmer, on the day a supplier or a regulator says "stop selling this batch." If any
step here does not work exactly as written, that is a defect in this runbook — report it,
do not improvise.

> **The rule this whole document exists for:** a recall is not finished when you take the
> stock off the shelf. It is finished when you can show, on paper, where every unit of the
> batch came from and where every unit went — and that the ones you could not reach are
> named, not forgotten.

---

## Part 0 — Before anything: what you need in your hand

1. **The batch/lot number** being recalled (from the supplier notice, the FSSAI notice, or
   your own quality hold).
2. **The product** it belongs to.
3. **Who told you** (supplier / FSSAI / your own cold-chain breach) and **when** — write it
   down now; the recall record needs it and memory is not evidence.

If you only have a product and not a batch, treat **every batch of that product in the store**
as recalled until the supplier narrows it. It is cheaper to quarantine too much than to sell
one bad unit.

---

## Where the screens are

Two office screens do the whole recall. Both are on the menu under **Waste, expiry & returns**, and both open on the
store computer (owner and store manager; for a store manager **Expiry & recalls** is also under **Your daily work**):

- **Waste, expiry & returns → Recalls & trace** — start or open a recall, trace the batch, the call list, the SMS
  notices. Its four buttons along the top are **Recalls**, **Trace**, **Call list** and **SMS notices**.
- **Waste, expiry & returns → Expiry & recalls** — the same recalls with **still out there** in large figures, and
  **Close this recall** with what came back and what was destroyed.

Both screens read and write at head office. If the internet is down, they say so (**Head office could not be reached.
Nothing was changed — try again.**) and nothing is started; pull the stock off the shelf by hand (Part 1, step 4) and try
again when the line is back. Tills that were already told about a recall keep refusing the batch with the line down.

---

## Part 1 — Stop the bleeding (do this first, within minutes)

The point of sale must refuse the batch **before** you finish the paperwork. Starting a recall is the owner's or the
store manager's (anyone else is refused by head office with plain words).

1. Open **Waste, expiry & returns → Recalls & trace**. On **Recalls** (the first button), under **Start or open a
   recall**, type the **Batch (as printed)** and the reason in **Why (the supplier's notice, the inspector's order)**.
2. Press **Start the recall**. A sheet asks you to confirm (every till of every store will refuse the batch); press
   **Start the recall** on it. The screen then says what head office did: **The tills' catalogue v… now refuses it,
   offline too** (or **The tills already refuse it**, or **NOT yet blocked at the tills** with the reason — then call
   support at once), whether the owners were alerted, and any purchase order still open for the batch.
3. Confirm the block reached this store: lower on the same page, **What this store's tills refuse now** lists the
   batch. That list comes from the store computer's own copy, so it is right even with the internet out. The recall flag
   rides the **priority sync** and the lane honours it **even with the internet cable out** (this is tested — see
   `tests/guardrails/a-recalled-tin-cannot-be-sold.test.ts`). If a lane is offline, it still refuses the batch from its
   cached block.
4. Physically pull the stock you can see into a **quarantine area**, clearly marked
   "DO NOT SELL — RECALL." Do not throw anything away yet — disposal is evidenced later.

(**Start a recall** on **Expiry & recalls** does the same thing. **Stop selling this everywhere** on **Products** blocks
a whole product at once, every batch — use it when you have no batch number.)

At the end of Part 1: **no till in the store can sell the batch**, online or offline.

---

## Part 2 — Trace the batch (the two lists)

The trace is the document the whole recall hangs on. It gives you **one step back** and **one step forward** for the
batch, from what head office has on record.

1. On **Recalls & trace**, press **Trace** (the second button). Under **Trace a batch, a bill or a customer**, set
   **Trace from** to **A batch → who bought it (forward)**, type the batch in **Batch, bill (sale id) or customer
   reference**, and press **Trace**. (Owner and store manager; permission `quality.lottrace.read`. API:
   `GET /v1/quality/lot-trace/<batch>/chain`.)
2. The list shows every step of the batch's road — **Step**, **Date**, **From**, **To**, **Record**, **Quantity**:
   - **Back (where it came from):** the **supplier** and the **goods-receipt note** it came on, with the date and the
     quantity received (and any transfer between stores, or the production run that made it).
   - **Forward (where it went):** every **sale** of the batch, the date, the quantity, and the **customer where one was
     identified**. A **walk-in sale with no named customer is still listed** (as "walk-in") — you cannot phone that
     person, but you must know those units left the store. Anything made from the batch in the kitchen is followed too.
3. Under the list the screen says **Nothing is missing.** or **N gap(s) — read them below.** Read **What the shop cannot
   say (gaps)**. If it says more of the batch **left the shop** than **ever arrived** ("a traceability gap"), or that the
   supplier is not known, STOP — your batch data has a gap; call whoever keeps the goods-inward records before you trust
   the customer list.
4. Keep it: press **Download to Excel** on the list (head office keeps a record of the download), and print or save the
   file. **Expiry & recalls** also shows, on the open recall, how much was **received**, how much is **still out
   there**, the **buyers we can contact** and the **buyers we cannot**.

The saved file is now part of the recall record and **must never be deleted** (hard rule #6).

(To trace the other way — a bill or a customer back to the batches and the suppliers — set **Trace from** to
**A bill → lots and suppliers (backward)** or **A customer → lots and suppliers (backward)**.)

---

## Part 3 — Reach the people

1. On **Recalls & trace**, press **Call list**, type the batch in **Recalled batch** and press **Show the call list**.
   It lists every customer the shop knows bought the batch, the name on record, only the last four digits of the phone,
   and what each said no to. Contact each per their **consent** (M16 — do not message a customer who opted out of
   contact; phone them instead). After each call press **Phoned — tick** (it records who rang and when). Once any
   customer is ticked, the recall can no longer be withdrawn — only closed with evidence.
2. Messages: on **SMS notices**, the owner alone switches recall SMS on or off (**Switch recall SMS on**, with a reason).
   When it is on, **Send to customers who said yes** sends the message only to customers who agreed to service
   messages; the screen names the others to phone.
3. For the **walk-in sales** the call list counts (it says how many sales named nobody), post the recall notice at the
   store entrance and at the shelf the product came from, and on any channel the store uses. You are telling the people
   you cannot name.

---

## Part 4 — Account for every unit and close

A recall closes **only with evidence**. Both screens refuse to close it without the closure evidence; **Expiry &
recalls** also refuses while stock is **still out there** unless you write why you are closing it anyway.

1. Reconcile the three numbers: **received = sold + returned + quarantined + disposed.** If
   they do not add up, the recall is not closed — find the missing units.
2. **Dispose** of the quarantined and returned stock per the supplier/regulator instruction,
   and **photograph or document** the disposal (M28 waste evidence).
3. Close it on **Expiry & recalls**: on the open recall press **Close this recall**, fill **What was actually done with
   the stock** (where the disposal proof, the contact log and the final counts are kept), **Got back** and
   **Destroyed**; if some is still out there, **If some is still out there, why are you closing it?** must be filled.
   (On **Recalls & trace** the same recall closes with **Closure evidence** → **Close with evidence**, which asks only
   for the evidence — use **Expiry & recalls** so the counts are on the record.)
4. Inform the owner. The full recall record — the trace file, the call list ticks, the disposal
   evidence — is **retained, never deleted** (hard rule #6), for the statutory period (A28).

---

## If you are stuck

- **The till still sold a recalled unit.** Treat it as a live safety event: block the batch
  again, check the lane's sync age on its screen, and call support. A sold recalled unit is a
  customer to contact, not a number to bury.
- **The trace shows gaps.** Do not guess. The goods-inward and sales records for the batch
  disagree; the people who keep those records must fix the source data — the trace only ever
  reports what it is given.
- **You don't have a batch number, only a product.** Recall the whole product (**Stop selling
  this everywhere** on **Products**). Narrow later.
- **A recall was started by mistake** (the wrong batch typed). On **Expiry & recalls**, **Withdraw —
  started by mistake** takes it back with a reason — only before any customer is phoned or any stock
  is thrown away. After that it is closed with evidence like any other.
