# Bpal full load — what to export, and the steps on the store PC
## Bpal முழு ஏற்றம் — என்ன எடுப்பது, கடை கணினியில் என்ன செய்வது

_One page. Print it. For the owner (OB-800, 15 Nov 2026: no pilot department — the whole store, every department, is
loaded from Bpal and run alongside it). Made from the owner guide, Part 22 and Part 24. The Tamil headings are not yet
checked by a Tamil reader._

---

### 1. Before anything is read: the backup check (MG-02) — முதலில்: காப்பு நகல் சோதனை

Do this **first**. Nothing is read from Bpal until it is done.

1. Take Bpal's own backup, the way your Bpal vendor set it up for you.
2. **Restore it on another PC** — never on the PC that bills customers.
3. Open Bpal on that other PC. Check that it **opens**, and that the **latest bill** is there (the last bill number and
   date from the shop's billing PC).
4. Write it down:

   | Day checked | Latest bill number | Its date | Checked by |
   |---|---|---|---|
   | | | | |

The Import page asks this day the first time you read the files.

**If it does not open, or the latest bill is missing: STOP.** Call your Bpal vendor. Do not export.

---

### 2. The list: what to export from Bpal, department by department — துறை வாரியாக Bpal-இல் இருந்து எடுக்க வேண்டியவை

**Read this first.** Bpal's reports have **no department**. You take **each report once, for the whole shop**: if a report
asks for a department, group or category, choose **All** (or leave it blank). The store PC then sorts every item into its
department by itself, from the item's HSN code. So for **every** department the files are the **same three reports** (A, B, C), plus the one stock report D on the evening the side-by-side run starts.
The table below shows, department by department, what you take and what you check afterwards.

**The reports (A, B, C, and D for the opening stock)** (from Bpal's **report screens only**; save each as **Excel (.xlsx)**):

| # | Report name in Bpal | What is in it | Dates to type in Bpal (**day first**: dd/mm/yyyy) | Files |
|---|---|---|---|---|
| A | **EANCODE** report | Item Id, Item Name, EanCode (the barcodes) | No dates — all items | 1 |
| B | **HSN** report | Item Id, Hsn Code, Item Quantity, Gst % | The same 12 months as C: `01/11/2025` to today | 1 (or more, if Bpal splits it) |
| C | **Product wise Detail Report** | Purc Date, MRP, Selling, NetCost (the prices) | **3 months per file**, 12 months: `01/11/2025`–`31/01/2026` · `01/02/2026`–`30/04/2026` · `01/05/2026`–`31/07/2026` · `01/08/2026`–`31/10/2026` · `01/11/2026`–today | 5 |
| D | **Stock Report → Stock Summary → Product Summary** (the opening stock, OB-940) | Item Id, Item Name, MRP, Selling, Qty, Amount, Mrp Value, Selling Value, and a total row | **To Date = the day the side-by-side run starts** (Bpal shows these dates **day first**: `02/12/2026` is 2 December 2026); From Date as Bpal offers it. Press **Export**, choose **Excel** | 1 |

**Report D is taken on the evening the side-by-side run starts, after the last bill** (owner, OB-940, 2 Dec 2026: "opening
stock A"). Take it with A, B and C and choose all of them together on the Import page. The page reads the stock "as at"
the report's **To Date** and shows that day. "Amount" is the stock's value at cost; the page keeps it to the paisa. An
item at two prices is on two lines — both load. A line the page cannot take (an item not in A/B/C, tobacco, medicines or
gold, a zero or negative Qty, a negative Amount, a number it cannot read) is **set aside with its reason**, never dropped.
**A line with Qty above zero and Amount 0** (Bpal holds no cost) **loads with its cost "not known"** — never at zero
(owner, OB-958, 8 Dec 2026: "My answer is B"): the check panel counts these lines in amber, **Show: Cost not known** lists
them, **Download the items with cost not known** gives the list, and they are in no stock value until their cost is typed —
on the office screen **Opening stock cost** by one person and approved by a different person (OB-960, step 5a).

**Where each report is in Bpal** (from the owner's photos, 2 Dec 2026 — the program's own title bar says **Relax**).
Every report screen has the same parts: **From Date** / **To Date** (day first), **Go**, and **Export** at the top right.

| # | Where in Bpal | Seen on the owner's photo? | Still to confirm |
|---|---|---|---|
| A | Not yet found — probably under **Master** (the item list with its barcodes) | No | **confirm on the Bpal screen**: a report with Item Id, Item Name and EanCode (barcode) |
| B | Not yet found — probably **Gst Reports** (HSN-wise), or **Stock Report → Tax Wise → Item With Tax Wise Current Stock / HSN Wise Current Stock** | The Tax Wise list, yes; its columns, no | **confirm on the Bpal screen**: a report with Item Id, Hsn Code and Gst % |
| C | **Purchase → Purchase Report → Detail → Product Detail** (the purchase lines) | The menu, yes; its columns, no | **confirm on the Bpal screen**: its columns include Purc Date, MRP, Selling and NetCost (or Net Cost / Purchase Rate) |
| D | **Stock Report → Stock Summary → Product Summary** | Yes (2 Dec 2026): Item Id, Item Name, MRP, Selling, Qty, Amount, Mrp Value, Selling Value | — |

Not needed for the first load (seen on the photos): **Purchase Report → Summary → Product Summary** (quantities and totals
per item, no prices or dates). In the Stock Report (D) an item with two MRPs at once shows on two lines (e.g. 1033, 1051,
1054, 1105) — both load as separate opening stock lines.

**Department by department:**

| Department (as the store PC shows it) | Which items (from the HSN code) | Take from Bpal | After the export, on the Import page |
|---|---|---|---|
| **Packaged groceries** | Packed food and drinks with a barcode: rice, atta, dal, oil, sugar, spices, biscuits, snacks, drinks (HSN chapters 07–12, 15, 17–22, and 0402, 0409) | A + B + C, department **All** | Fix missing barcodes and prices. Label facts can wait (sold at the till only until typed). |
| **Dairy, chilled, frozen and other packed foods** | Milk, curd, paneer, butter, eggs, meat, fish, ice cream, salt — packed (HSN 02, 03, 04, 16, 2105, 2501) | A + B + C, department **All** | Same as above. |
| **Personal care** | Soap, shampoo, cream, toothpaste, toothbrushes, sanitary pads (HSN 33, 3401, 960321, 9619) | A + B + C, department **All** | Fix missing barcodes and prices. |
| **Household and general goods** | Everything else sold as a pack: cleaning, plastics, stationery, kitchenware | A + B + C, department **All** | Fix missing barcodes and prices. |
| **Loose foods (by weight or by count)** | Food sold loose, with no pack barcode: vegetables, fruit, loose rice, dal, sugar | A + B + C, department **All** | Mark each one **By weight (kg)** or **By count**. Type allergens and origin — a loose food does not load without them. |
| **Loose non-food goods** | Anything else sold loose, with no pack barcode | A + B + C, department **All** | Mark each one **By weight (kg)** or **By count**. |
| **Tobacco, Medicines, Gold and silver** | HSN 24, 30, 71 | Nothing extra — they are in A, B and C already | They **never load from Bpal**. They stay on the list saying **Set up on the Products page**. |

- **Day first:** `01/11/2025` means **1 November 2025** — the way Bpal's date boxes write it (its "To Date" box shows
  today as `02/12/2026` on 2 December 2026). If you export in a later month, move every date forward by the same number
  of months.
- **Where to save:** on the store PC, one new folder for this export, for example `C:\SRE-Bpal-export\2026-11-15`. Put
  every file in it (8 files or more, with report D). The file names do not matter — the page tells the files apart by their columns.
- **Never** email, WhatsApp or upload these files. They hold the shop's prices and costs.
- **To check you have every department:** as soon as you choose the files (section 4, step 2) the page's **check panel**
  has a line **"N of the 6 departments found: …"**. It names, in amber, any department above that is **not** in the
  files. A department you sell that is named there means a report was taken for one group only — take it again with
  **All**. (The loose departments appear only once an item is marked **Sold loose**.)

**Please confirm (write ✓ or the right name):** the three report names A, B, C are the ones used so far (owner guide,
Part 22). If Bpal's Reports menu calls any of them something else, or a report has a department box: \_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_.
If a report also has a **date box** we have not listed (for example the EANCODE report): \_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_.

---

### 3. Every evening of the side-by-side run (not for the first load) — பக்கவாட்டு ஓட்டத்தின் ஒவ்வொரு மாலையும்

From the day the till runs beside Bpal, take **two reports for that one day**, **department All**, as **Excel (.xlsx)**,
into a folder for the day (for example `C:\SRE-Bpal-evening\2026-12-01`). The evening check on the store PC (owner guide
Part 31) compares them with the new till, for the whole store.

| Report | What is in it | Name in Bpal |
|---|---|---|
| The **item-wise sales report** for the day | Each item's code or barcode, quantity sold, value and tax | **Sales → Sales Report → Summary → Product Summary**, Period **1. Today**, **Go**, **Export** (seen on the owner's photo, 2 Dec 2026: Item Id, Item Name, Qty, Item Amount, GST, SGST, CGST, IGST, Cess) |
| The **bill-wise** sales report for the day | Each bill's number, date and total (and its items, if Bpal can show them) | Probably **Sales → Sales Report → Sales Man → Bill Wise Sales** — **confirm on the Bpal screen** that it lists every bill (not one salesman's) with bill number, date and total |

If you cannot find either report, **stop and ask**: send a photo of Bpal's Reports menu.

**Not on this list (not taken now):** suppliers, customers and their points, a physical stock count, open purchase
orders, old bills and the trial balance. (The **opening stock** is taken: report D, section 2, once — OB-940.) They belong to the later full migration (docs/runbooks/real-data-load.md), which waits for
the owner's written GO. Do not export them until the owner says so.

---

### 4. On the store PC, in this order — கடை கணினியில், இந்த வரிசையில்

| # | Step | Who | What you should see |
|---|---|---|---|
| 1 | Double-click **SRE Import** on the desktop (first time: owner guide Part 22). Sign in with your staff ID and till PIN. | You | `Signed in: owner-01` at the top. |
| 2 | Choose **all** the files together (hold **Ctrl**, click each) — A, B, C and the Stock Report D. **Nothing to press:** the page reads and checks them by itself (OB-950). The first time only, a red line asks the backup check day (section 1): type it and the page reads again by itself. | You | One **check panel** at the top: green **✓ All checks passed**, or red **✗ N things to fix** with the red lines first, each saying exactly what is wrong (which file, which report, which figure) and what to do. Its lines: every file recognised · reports A, B, C here (and D) · the backup day · how many items are ready · **N of the 6 departments found** · **The Stock Report adds up: … — exactly its total row** (value to the paisa and Qty; a difference is red) · **N Stock Report line(s) set aside: …** by kind, with **Download the opening stock lines** · (amber, when there are any) **N item line(s) load with cost not known — type their cost** (Amount 0 in Bpal, OB-958) · **The opening stock is as at <To Date>** beside today's date. Amber (**!**) lines are for you to look at; they do not stop the load. |
| 3 | **Fix the gaps, best sellers first** (the list starts with them). Open an item, fix it, **Save this fix**. **Barcode or sold loose**: scan the pack — or, for loose goods, choose **By weight (kg)** or **By count**, the scale PLU if any, **Save: sold loose**. **Price**: MRP, selling, cost. **Label facts (needed first)**: loose foods only — every packed good loads with its facts still to read (OB-811 B) and is listed on **Packed goods: facts still to read** until they are typed. **Leave it out of the load**: items no longer sold. | You or the store manager | `Saved for <item>.` The tile numbers go **down**. Tobacco, medicines and gold say **Set up on the Products page** — they never load from Bpal. |
| 4 | **Finance marks the two-rate HSN codes.** The accountant signs in on the same page, opens the tile **GST rate (Finance)**, chooses the right HSN and slab for each item, writes why. Your staff or Bpal vendor makes the **same correction in Bpal** (OB-697). | Accountant (or you) | `Saved for <item>.` The **GST rate (Finance)** tile goes to **0**. Anyone else trying gets `only Finance`. |
| 5 | **Load, by two people.** You: **Prepare a load** (your PIN) — it opens only when no check is red. Store manager: signs in on the same page — the load opens by itself with the **same check panel** and the opening stock line on the load — presses **Accept**, types his PIN in the sheet that opens (a note is not needed). You: sign in, the load opens by itself, press **Load**, your PIN. | You + store manager | `Prepared … with … item(s) — …` and `Opening stock in this load: … line(s) · … pieces · … kg · value ₹… at cost · as at …`; on the load `Checks when it was prepared: All checks passed`; then `Accepted. owner-01 now signs in and presses Load.` then `Loaded. Publish the price list to the till next`. You cannot accept your own load; if a check turned red meanwhile, Accept is refused and the panel says why. **Download what was set aside** gives the list of what did not load and why — stock lines too. |
| 5a | **Type the cost of the items with cost not known** (only when the amber line said there were any — OB-958, OB-960). On the store computer's office screens open **Stock & counts → Opening stock cost**. For each item: type what ONE unit cost (for an item sold by weight, one kg), **Type the cost**, check the sheet (item, quantity, cost each, the value it adds), **Send for approval**. Then the store manager (a different person) opens the same screen and presses **Approve** — or **Refuse** with a reason. Use **Download to Excel** to work through a long list. | You (types) + store manager (approves) — or the other way round, never the same person | The row says `Waiting for approval by a second person`; after the approval the item leaves the list and shows under **Costs typed and approved**; the stock value's "N items have no cost yet" goes down. A cost of ₹0 is refused in words. You cannot approve a cost you typed. |
| 6 | **Publish prices** (owner guide Part 24): `.\runtime\node\node.exe .\scripts\store-computer.mjs publish-catalogue --as owner-01 --store <store-code>`, type `YES`, then your PIN. | You | `done — the catalogue pack version … is published.` and `DONE —`. |
| 7 | **First sale.** On the till, scan three packed items from **different departments**, and weigh one loose item on the scale and scan the **scale's label**. Check each name and price against Bpal. | Cashier, you watching | Within a few minutes the till stops saying it has no price list. Each line matches Bpal. A loose item scanned **without** a scale label is refused: "sold by weight … weigh it on a verified scale and scan the scale's label". |

**Send:** a photo of the till screen with the lines from step 7.

---

### 5. Questions for you — உங்களுக்கான கேள்விகள்

- **Label facts — decided (OB-811 B, 16 Nov 2026).** Every packed good (groceries, dairy and other packed foods,
  personal care, household) loads before its label facts are read and sells **at the till only** — the customer holds
  the printed pack. It is kept off online and scan-and-go and listed until the facts are typed. Loose foods still need
  their allergens and origin before they load.
- **The evening check** (owner guide Part 31) now compares the **whole store**: every department's totals (the same
  departments as this load, from the HSN code) and the whole store's total; loose goods to the gram. Export Bpal's
  item-wise report for **every department** — never one. Whether to allow a small kg rounding difference is asked
  separately; until you decide, even one gram shows as a difference.
