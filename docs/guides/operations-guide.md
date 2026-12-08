# Operations guide — running SRE Retail OS in the shop

_For the owner, and for the person who looks after the shop's computers. Owner, 2 Dec 2026: "the user guide and operation
guide for each requirement and feature." English; plain words._

**What this guide is.** How to **run** the system: the parts it is made of, a normal day and month, no internet, the
store PC going down, updates, backups, staff, handhelds, devices, remote access, the side-by-side run with Bpal,
incidents and recalls, and who to call. It does **not** explain each screen — that is the role guides (Sheets 5 to 19,
in `docs/sop/`, on each person's **Help and procedures** page). Every topic below says what it is, when you do it, the
steps, what you should see, what to do if not, and **where the detail is** (a link to the runbook or sheet part — this
guide never repeats a long passage).

**Three rules for everything here** (from the owner guide for the store computer, its top):
1. Never photograph or send the files `.env.real` or `till.env`, a till PIN, the backup passphrase or the BitLocker
   recovery key. Every photo asked for below is of a screen or the blue PowerShell window.
2. Nobody types on the store PC for you, and no AI is given control of it. Each person signs in as themselves (hard
   rule 4: no shared logins).
3. Red text, or a word such as `FAIL`, `NOT DONE`, `NOT UPDATED`, `REFUSED` or `RED`: stop, do not try other things, and
   send a photo of the whole window (topic 14).

**How a `store-computer` step is typed on the store PC.** Open **PowerShell as administrator** and type
`cd "C:\Program Files\SRE Retail OS"`, then `.\runtime\node\node.exe .\scripts\store-computer.mjs <step>`. Below, a step
written as `store-computer <step>` means that line. (Source: `docs/runbooks/store-computer-windows-services.md`,
"Typing a `store-computer` command".)

## Contents

1. [The parts of the system](#1-the-parts-of-the-system)
2. [A normal day](#2-a-normal-day)
3. [A normal month](#3-a-normal-month)
4. [Working with no internet](#4-working-with-no-internet)
5. [The store PC is down](#5-the-store-pc-is-down)
6. [Updates](#6-updates)
7. [Backups and restoring](#7-backups-and-restoring)
8. [Staff: people, roles, PINs, leavers](#8-staff-people-roles-pins-leavers)
9. [Handhelds: enrolling and a lost phone](#9-handhelds-enrolling-and-a-lost-phone)
10. [Printers, scales, scanners and the cash drawer](#10-printers-scales-scanners-and-the-cash-drawer)
11. [Remote access from your phone](#11-remote-access-from-your-phone)
12. [The side-by-side run with Bpal, the Bpal load and the switch-over](#12-the-side-by-side-run-with-bpal-the-bpal-load-and-the-switch-over)
13. [Security incidents and product recalls](#13-security-incidents-and-product-recalls)
14. [Who to call, and what to send](#14-who-to-call-and-what-to-send)

---

## 1. The parts of the system

**In one picture, in words.** The **store PC** (the shop's Windows 11 Pro computer — never the Windows Server that runs
Bpal) is the heart of the shop. It holds the shop's own database and serves every screen in the shop. The **tills**
are screens on that PC (the till on the PC itself, at `http://127.0.0.1:8091/pos/`). The **handhelds** (warehouse
scanner, picker phone, driver phone, a queue till) talk to the store PC over the shop's **staff wifi**, never the
guest wifi. **Head office** is the cloud side: the books, GST, reports across days, approvals that need a second
person, and the record of every device and role. The store PC sends to head office when the internet is there, and
keeps trading when it is not.

| Part | What it is | Where you see it |
|---|---|---|
| Store PC — three Windows services | **SRE-Database** (the shop's database), **SRE-API** (the office side), **SRE-Till** (the till and the screens). Windows starts them at boot and restarts them if they stop. | Windows key → type **Services** → three rows starting **SRE Retail OS**, each **Running** and **Automatic** |
| Desktop shortcuts | **SRE Till** (the till), **SRE Office** (the office pages), **SRE Import & export** (the Import page for the Bpal load) | the Windows desktop |
| About screen | the shop's tenant id, the store, this till and the version running | `http://127.0.0.1:8091/about/` (this PC only, no sign-in) |
| Tills | sell, refund, float, pickups, close the till — Sheets 5 and 6 | **SRE Till** |
| Office screens | everything else, by role — Sheets 7 to 19 | **SRE Office**; each person signs in with their own staff ID and PIN |
| Handhelds | receive, put away, count (Sheets 10–11), pick (Sheet 13), deliver (Sheet 14) | the phone's browser, on the staff wifi (topic 9) |
| Head office | books, GST, approvals, device register, reports | reached through the office screens; the badge says **Connected** or **Head office cannot be reached — working from the store computer** |
| Backup drive | a USB drive that stays plugged in, plus your own daily drive you take home | topic 7 |
| Remote door (off until you turn it on) | your phone reaches Today, reports and approvals from outside | topic 11 |

**Who is who.** You (the owner) decide and approve. The store manager runs the day. The accountant keeps the books.
The **person who looks after the computers** (the platform administrator, Sheet 19) reads the device and connection
screens; the IT role and a shop role are never held by one person (OB-91). The second technical custodian named for
incidents and releases is Mr Sivakumar (D4).

_Detail:_ `docs/runbooks/store-computer-windows-services.md` (the services, setup program, shortcuts, About screen);
`docs/runbooks/store-pc-move-checklist.md` (the check that the three services run).

---

## 2. A normal day

Today the shop runs **side by side with Bpal** (OB-800): Bpal bills every customer and stays the legal record; the
trained person keys each bill on the new till too (Sheet 2), and you compare the two every evening (Sheet 3). The day
below is that day. When real trading is switched on later (owner guide Part 32), the evening check is replaced by the
normal till close and day close only.

### Opening (owner or store manager, before the doors open)

1. Switch the store PC on if it is off and sign in to **your own** Windows account. The three services and the till
   start by themselves. Wait two minutes.
2. Open any office page (**SRE Office**). Look at the banner at the top: **it must not be red.** A red banner names what
   is wrong (for example the last backup is too old, or the backup drive is filling). If red, send a photo before
   trading on the new till.
3. Optional, the fuller check: `store-computer status`. **When it is fine:** the last line says `ALL OK — nothing needs
   you.` Then `store-computer backup-status`: **When it is fine:** `OK — the last good backup is less than 2 hours old.`
4. Each cashier signs in on the till with **their own** staff ID and PIN and takes the float: **More → Cash drawer →
   Take float (open the till)** (Sheet 5, "Opening the till: the float").
5. The store manager opens **Today**: **Needs attention** lists what waits (approvals, sales not yet sent, recalls,
   exceptions) — Sheet 7.

### During the day

- Cashiers: Sheet 5 (selling) and Sheet 6 (refunds, pickups, safe drops). In the side-by-side run, Sheet 2 (mirror
  keying: each bill keyed with the old bill number, "Paid on old system").
- Store manager: **Approvals**, receiving, counts, prices — Sheet 7. Stock room: Sheets 10–11. Buying: Sheet 12.
- You: **Approvals** several times a day (Sheet 16, B2). Lock the PC when you leave it (**Windows key + L**), never
  sign out of Windows.
- If the new till stops: Sheet 1 (old till only) — never restart the PC yourself during trading.

### Evening check and day close

1. Each cashier closes their own till: **More → Close till**, a blind count (Sheet 6, "Closing your till").
2. The store manager closes the day: **Today → Close the day → Check what is still open**, deal with each line, then the
   button that names the day; it says **… is closed and locked.** (Sheet 7, "Closing the day").
3. You: **Cash over / short** — sign off any drawer over or short (Sheet 16, B5).
4. You: **the evening check against Bpal** — Sheet 3 (the two Bpal reports for the day, **Load and compare**, a reason on
   every difference, **Sign the day**). The first time: owner guide Part 31.
5. You: **your own daily backup copy** onto your own drive, then take the drive home (topic 7, step 3).
6. If you switch the PC off at night, use **Start → Power → Shut down** (never pull the plug).

**If something is not as written:** an open till that cannot be closed, a day that will not close, a difference you
cannot explain — write it on the sheet's table, sign out, and send the photos in topic 14 the next morning. Nothing in
the system is deleted: a mistake is corrected by a new record, never by changing an old one (hard rule 2).

_Detail:_ owner guide Part 30 (the daily routine) and Part 31 (the evening check), in
`docs/runbooks/store-computer-owner-guide-windows.md`; Sheets 1, 2, 3, 5, 6, 7, 16.

---

## 3. A normal month

| When | Who | What | Where it is explained |
|---|---|---|---|
| Every Monday | You | `store-computer backup-status` — write the "about how many more days fit" number in the workbook. Under 30 days it turns **RED**. | topic 7; owner guide Part 28, step 2 |
| Early each month | Accountant | GST for the month: **GST returns** (GSTR-1 file prepared by one person, approved by another; downloaded as the **GSTN file**, uploaded on the GST portal by hand; the portal's number recorded with **Record it filed by hand (ARN)**). **Input tax credit (GSTR-2B)**: upload the month's 2B file and accept, reject or keep each line. Nothing is filed to the portal from the system. | Sheet 15, B4; Sheet 18, item 4 |
| Through the month | Accountant | **Day book** (each day posted), **Tally files** (downloaded and imported in Tally), **Card, UPI and bank** and **Bank reconciliation** | Sheet 15, B3 and Part C |
| Month end | Accountant, then you | **Month-end**: the accountant presses **Ask for the signature**; the signature is given on **Approvals**; you press **Close the month**. After that no day of that month can be posted or changed; reopening needs **Ask for approval** and a reason. | Sheet 15, Part C; Sheet 18, item 2 |
| Once a month, a quiet morning | You (or the person who looks after the computers) | **The restore test**: prove the newest backup comes back — `store-computer restore-check --from <the backup drive>\<the newest manifest>`; type the backup passphrase. Only `restored_and_reconciled` is a pass. Write the date, your name and that word in the workbook and record it as an attestation on **Licences, controls and findings**. | topic 7; `docs/runbooks/backup-and-recovery.md`, Part 6 |
| Each quarter | You | The incident checks: the CERT-In and payment-provider phone numbers written down **off** the system; a backup restored in the last three months; you can pull the AI kill switch yourself (**AI control**). | `docs/runbooks/security-incident.md`, Part 8 |
| When asked | You | **Access review** — who holds which role; **Save the permission matrix (CSV)**. **Quality gates** — GO, HOLD or REWORK with evidence. | Sheet 18, item 36; Sheet 16, part C |

**If a month will not close:** **Month-end** shows **What is stopping this month closing** on **Finance** — work each
line (often a card or UPI payment with no answer: **Reconciliation**). Never close it by hand anywhere else.

---

## 4. Working with no internet

**What it is.** The shop trades with no internet and no head office (P-01, hard rule 1). Everything a sale needs is on
the store PC. What needs head office waits, and the screens say so — never silently (P-08).

| Still works with no internet | Waits for the internet (says so on screen) |
|---|---|
| Selling, cash, the float, pickups, safe drops, closing a till (Sheets 5–6) | Gift cards, phone baskets and quotations at the till (Sheet 6, "When something goes wrong") |
| Coupons at the till — the store PC checks them (Sheet 5) | Approvals that need head office, price saves at head office: **No connection — nothing was decided. Try again.** (Sheet 16, D) |
| Office screens on the store PC; what you save is kept and sent later (Sheet 9, "When something goes wrong") | Lists read from head office: **Head office cannot be reached** — nothing on them is current |
| Handhelds: receiving, picking, delivery — each scan saved on the phone first (Sheets 10, 13, 14) | Starting a recall on **Recalls & trace**: **Head office could not be reached. Nothing was changed — try again.** (the tills already refuse a recalled batch they were told about, even offline) |
| The evening check against Bpal — it runs on the store PC (owner guide Part 31) | Sending new prices to the tills (**Send to the tills** goes when the internet is back) |
| | Card and UPI: the shop's own card machine and UPI work as they always do; the till never invents an approval |

**What to watch.**
- The till's top says **Selling offline — head office cannot be reached**, and **Unsent:** counts the sales waiting.
  Nothing is lost; they go when head office answers. Write the number down if the outage is long.
- The office badge says **Head office cannot be reached — working from the store computer**.
- A figure head office could not give says **Not known** with the reason — never a zero.
- When the internet is back, **Unsent** falls to 0 by itself. If it does not fall within the hour, send a photo of the
  till's top strip and of **Today** (topic 14).

**The one that is not "no internet":** **the store box is not answering — sales cannot be saved on this lane** means
the **store PC** itself does not answer. Take no money on that till: topic 5.

_Detail:_ `docs/requirements/index.md` (offline and synchronisation matrix, roadmap §31); Sheet 6 and Sheet 9 "When
something goes wrong"; `docs/runbooks/backup-and-recovery.md`, Part 5.

---

## 5. The store PC is down

**What it is.** The PC is off, frozen or restarting, a power cut switched it off, or the till says **the store box is
not answering**. The sale is never forced through: the till refuses rather than lose a sale.

**What the staff do — Sheet 1 (SOP-01):**
1. Keep billing on the **old till (Bpal)**, as always.
2. Stop keying into the new till. Do not restart the PC, close windows or unplug anything.
3. Write the time it stopped in Sheet 1's table and tell the owner.
4. Do not ring the missed items on the new till later — the evening check records the gap.
5. Start again only when the owner says it is back, and write that time too.

**What you do:**
1. If the power went: the PC, its screen and the router are on a UPS (owner guide Part 27). When power is back, switch
   the PC on and sign in; the services and the till start by themselves. Wait two minutes, open **SRE Till**.
2. If the PC is on but the till does not answer: open `http://127.0.0.1:8091/about/`. If it does not open, restart the
   PC once (**Start → Power → Restart**), wait two minutes, try again.
3. Check the services: **Windows key → Services** — three **SRE Retail OS** rows, **Running**. Or
   `store-computer services-status`.
4. **When it is back:** the till opens, and the last sale rung before the stop is still there. Tell the staff the time
   (Sheet 1, step 6).
5. **If it is not back after one restart:** do not try other things. Send the photos in topic 14 (the Services window,
   the About page or its error, and `services-status`).

**The database is never lost with the PC on a UPS and a backup drive in:** a committed sale is never lost (zero data
loss for committed local sales, back within 30 minutes — roadmap §32). If the PC itself is dead, the shop is restored
from the backup drive onto a replacement PC (topic 7, "Restoring") by the person who looks after the computers.

_Detail:_ `docs/sop/sop-01-pc-down.en.md`; owner guide Part 27 (UPS and the power-cut test);
`docs/runbooks/store-computer-windows-services.md` ("Check"); `docs/runbooks/store-pc-move-checklist.md` ("If
something goes wrong").

---

## 6. Updates

**How a new version arrives.** Every change merged into the product is built and published as a **signed** release on
GitHub ("Store PC 1.0.…": `SRE-Setup.exe` and `update.json`). The store PC asks for a newer version by itself, at most
every six hours, when its hourly backup runs. It never installs anything by itself: **only the owner presses Update**,
with his own PIN.

**How to check the version.** `http://127.0.0.1:8091/about/` shows the release running. The **Software update** page
(SRE Office → About → **Software update**, `http://127.0.0.1:8091/update/`) shows **This PC runs**, **Newest found**,
**Checked at** and **What the check said**: **Up to date**, **A new version is ready: …**, **A newer version exists but
cannot be installed**, **Could not check for a new version**, or **This PC has not checked for a new version yet.**

**Installing one (owner only):**
1. Plug in the backup drive that stays in the PC (it is used first).
2. Close every till (every cashier's **Close till**).
3. Open **Software update**, sign in with your own PIN. If it says **A new version is ready**, type your PIN again and
   press **Update to …**.
4. Within 5 minutes the store PC starts: it backs up, installs, checks, and puts the old version back by itself if
   anything fails. The till pauses for a few minutes.
5. The page ends with one of: **Updated** (nothing to do) · **The update did not work — the old version was put back by
   itself** (nothing to do now; send a photo) · **The update was not started** (it says why; nothing was changed) ·
   **THE UPDATE FAILED AND THE OLD VERSION COULD NOT BE PUT BACK** (red — call for help now; the page names the backup
   taken first).

**Why an update waits or is refused** (the real conditions, from the page and the updater):

| You see | Why | What to do |
|---|---|---|
| **A till shift is open. Close every till first, then update.** | A cashier has not closed their till (OB-718). Also when the till does not answer at all: it is then not known that every till is closed. | Close every till; press Update again |
| **Only the owner may update the store computer.** | Somebody else is signed in (OB-719) | You do it, signed in as yourself |
| **Your PIN was not confirmed.** | Wrong PIN | Type it again (the till's guess limits apply) |
| **There is no newer signed version to install.** / **This PC has not checked for a new version yet.** | Nothing newer, or no check yet | Wait; the check runs with the hourly backup |
| **The licence is in reduced mode: no new version is installed until a licence (or a renewal) is loaded on the Licence screen. The till keeps selling.** | The shop's licence has run out | Load the renewal on the Licence screen (`docs/runbooks/licensing.md`) |
| **The update was not started:** … the automatic backup is not set up / the backup drive cannot be used / the backup before the update did not work | **No backup drive, no update.** | Plug the drive in; set up the hourly backup (topic 7) |
| **The update was not started:** … the request was made … more than 60 minutes ago | An old request is never acted on | Press **Update** again when the shop is ready |
| **The update was not started:** … not enough room on the program's disk / the data disk | Disk full | Send a photo |
| **The update was not started:** … GitHub did not answer (no internet?) / unsigned / another key / altered / not the one the owner was shown | The download could not be trusted, or there was no internet | Nothing was changed; try later; if it repeats, send a photo |
| **The updater is not set up on this PC, so a request would wait and nothing would be installed. Run SRE-Setup.exe once more as administrator.** | The updater task is missing | Run SRE-Setup.exe as administrator once |

**How to go back.** If anything fails during an update, the old version is **put back by itself** and the page says so.
The previous version is kept whole on the PC (`C:\Program Files\SRE Retail OS kept\<version>`), and the **rollback
drill** (pilot gate G9) proves it can be put back on the same data. The shop's data is never rolled back; only the
program is.

**Going back after an update that said Updated (owner only, D-172).** If the new version misbehaves, the same
**Software update** page has a part **Go back to the previous version**:
1. Plug in the backup drive; close every till.
2. Open **Software update**, sign in with your own PIN. Press **Go back to 1.0.…** (the version kept at the last update).
3. A sheet opens: **Go back from version … to version …?** It says every till must be closed, a backup is taken first,
   only the program changes and the newer version stays kept. Type your PIN and press **Yes, go back to …** (or
   **Cancel**).
4. Within 5 minutes the store PC does it the same safe way as its automatic undo: it backs up, keeps the newer version
   too, puts the earlier one back, checks it — and puts the newer one back by itself if anything fails. The till pauses
   for a few minutes.
5. The page ends with one of: **Went back** (nothing to do; the newer version is offered again as an update when you are
   ready) · **Going back did not work — the version you had was put back by itself** (send a photo) · **Going back was
   not started** (it says why; nothing was changed) · **GOING BACK FAILED AND THE VERSION YOU HAD COULD NOT BE PUT BACK**
   (red — call for help now).

The page offers **no button**, and says why, when: **There is no earlier version kept on this PC** (before the first
update) · **Version … cannot be put back: the shop's data has moved on in a way it cannot read** (the new version changed
the database in a way the earlier one does not know — going back is refused so no data is at risk; use Sheet 1 and call,
topic 14) · **This PC has not yet looked for an earlier version** (it looks at every update and every check). It waits
for the same reasons as an update (an open till, no backup drive, a request older than 60 minutes), and only the owner
may do it.

**Going back while the licence is in reduced mode (OB-959, owner's decision of 8 Dec 2026).** In reduced mode the page
shows the red words **The licence is in reduced mode: no new version is installed …** where the Update button was — an
update stays refused — but **Go back to …** is still offered, with every other rule the same (owner only, your own PIN,
no till shift open, a backup first). Going back does **not** end reduced mode: the licence lives in the shop's data, and
the earlier version reads the same licence. The page and the store computer check that the earlier version carries the
same licence check; if it does not, the page says **Version … is kept on this PC, but the licence is in reduced mode and
that version would not keep it** and offers no button (load the renewal on the Licence screen first). Every request is
written down as made in reduced mode.

**The rollback drill (G9), once, with you watching.** Every till closed, the backup drive in, the backup passphrase at
hand: `store-computer drill --by "Your Name" --to E:\sre-real` (changes nothing), then the same with `--run`; after
10–15 minutes `store-computer drill-result` says **G9 PASSED** or **G9 NOT PASSED**. It needs a previous version on the
PC, so it can run only after the first update from the Software update page.

_Detail:_ `docs/runbooks/store-computer-windows-services.md` ("One-click update", "The rollback drill on Windows
services"); `docs/runbooks/rollback-drill.md`; `docs/runbooks/automatic-deployment.md` (how releases are built and
signed — for the person who looks after the computers).

---

## 7. Backups and restoring

**What it is.** An **encrypted** backup of everything (the database, the till's saved sales, the settings) **every
hour** onto a USB drive that **stays plugged in**, plus **your own daily copy** onto your own drive that you take home.
**Nothing is ever deleted** — no backup is removed by the system (OB-262). A backup only counts once it has been
restored and checked.

**Set up once (owner guide Part 8 and Part 28):**
1. Your own drive: `store-computer backup --to E:\sre-real` (use your drive's letter — never C:, never the data disk;
   only a USB or removable drive is taken). **The first time it asks you to choose the backup passphrase** — write it
   on paper and lock it away with the BitLocker key. If it is forgotten, nobody can open the backups.
2. The drive that stays in: `store-computer schedule-backup --to G:\sre-auto --every 60`. **When it worked:**
   `AUTOMATIC BACKUP ON — every 60 minutes …` and `BACKUP DONE —`.

**Every day:**
1. Morning: `store-computer backup-status` — `OK — the last good backup is less than 2 hours old.` (or look at the office
   banner: not red).
2. Evening, at closing: `store-computer backup --to E:\sre-real` on **your own** drive, then unplug it and take it home.

**What you should see / what to do if not:**
- **RED — the backup drive has room for about … more day(s)** (under 30 days): decide what to keep, or plug in a bigger
  drive. The system never deletes a backup by itself.
- Room **NOT KNOWN**: before the first backup, or the drive cannot be read — plug it in and let the first backup run.
- The office banner says the last backup is too old (over two hours): the drive was unplugged or is full — plug it in.
- `Access is denied` or a refusal of the drive: the line under it says the one thing to do; then send a photo.

**Restoring.**
- **The monthly restore test** (topic 3): `store-computer restore-check --from <drive>\<newest manifest>` — it restores
  into a **new, empty, temporary** database, never the real one, compares every table and the money with the backup's
  own record, and removes the temporary copy. Only `restored_and_reconciled` is a pass; `NOT ACCEPTED`: stop, do not
  rely on that backup, send a photo.
- **A real restore** (the PC is dead or the database is damaged) is done by the person who looks after the computers,
  onto an **empty** database, never over live data — `docs/runbooks/backup-and-recovery.md`, Part 4. It is finished
  only when the rows and the money match the backup exactly.
- **A lost passphrase:** a new one can be set without losing anything (`store-computer new-backup-passphrase`; the old
  key is kept so old backups still open with the old paper if found) — at the PC's own keyboard, never by remote.

_Detail:_ owner guide Parts 8 and 28; `docs/runbooks/store-computer-windows-services.md` ("A new backup passphrase, when
the old one is lost"); `docs/runbooks/backup-and-recovery.md` (Parts 1, 2, 4, 6).

---

## 8. Staff: people, roles, PINs, leavers

**What it is.** Every person signs in as themselves with a staff ID and their own six-digit PIN (hard rule 4). What
they may open comes from their **role**; giving or taking a role always needs a second person (you can never approve
your own request).

| Job | Who | Steps (screen) | Where it is explained |
|---|---|---|---|
| **Add a person** | You or the store manager | **Users & roles → Add a person on this store PC**: **Their full name**, **Their staff id**, **Add this person**, your own PIN. It says **Added — for this store PC only. Next: give them a role below, then set their till PIN.** Also add them on **Staff list and shifts** with their role — a help sheet shows to a person only then. | Sheet 16, B4 (steps 21–23); Sheet 18, item 9 |
| **Give a role** | One asks, another approves | **Users & roles**: **Person**, **Role**, **Stores**, **Why** → **Ask for this role**. A role the owner asked for is approved by the store manager; one somebody else asked for, by you. | Sheet 16, B4 (step 22) |
| **Set a PIN** | The person themselves, at the keyboard | **Users & roles → Till PINs**: **Staff id**, **Set a new PIN**, your own PIN; then **Hand over the keyboard. The person types their NEW 6-digit PIN.** — look away. It says **The new PIN is set. It works now; the old one has stopped.** | Sheet 16, B4 (step 23) |
| **A forgotten PIN** | Cashier + owner | Sheet 4 (SOP-04): the cashier stops guessing (five wrong PINs lock the staff ID for fifteen minutes), bills on the old till; the owner sets a new PIN typed by the person themselves (screen above, or the command in Sheet 4). Never write the PIN down. | `docs/sop/sop-04-forgotten-pin.en.md` |
| **Someone leaves** | One asks, another approves | **Users & roles**: on their line **They have left** (a second person approves; then it is done at once). **Cancel their PIN** stops a PIN at once. **Sign someone out everywhere, now** cuts off their sign-ins and phones. On **Staff list and shifts** they are marked as left — never deleted. | Sheet 16, B4 (steps 23–26); Sheet 9, "Staff list and shifts" |
| **A PIN may be known to someone else** | Owner | **Cancel their PIN**, then set a new one with the person. | Sheet 4, step 6; Sheet 16, step 23 |
| **Help sheets for a role** | Store manager or owner | **Help and procedures → For managers → The shop's own sheets → Publish**; the person reads it and presses **I have read this**; **Training and adoption** shows who has. | Sheet 9 and Sheet 18, item 20 |

**What you should see if it goes wrong:** **You asked for this, so a different person must decide it (§28).** — ask the
other person. **This is their only role. Taking it back means they have left — use "They have left".**

**Where sign-ins and keys live (what the owner needs to know).** On the store PC, each person's own staff ID and PIN
stand behind every name on the records; only a fingerprint of a PIN is kept, never the PIN. Head office's own sign-in
server (the identity server) is run by the administrator, from the server itself, never through a chat or a
remote-support tool; until an administrator switches it on for a server, that server still uses the pilot sign-in
(`docs/runbooks/identity-server.md`, "Supported is not the same as switched on"). No secret is ever in the code, a file
you send, or a screen: **Keys and credentials** shows each key's owner and rotation state, never its value. The day a
key may have leaked: **revoke first, investigate second**, and record it as an incident (topic 13;
`docs/runbooks/environments-and-secrets.md`, "The day a secret leaks"). The shop owns the code, the data, the backups
and the credentials (OD-09).

---

## 9. Handhelds: enrolling and a lost phone

**What it is.** A handheld (warehouse scanner, picker phone, driver phone, queue till) has no login of its own: it is
**enrolled once** to the store PC, then each person signs in on it with their own staff ID and the same PIN as the till.
It talks to the store PC over **https** on the **staff wifi** only.

**Enrolling one (the person who looks after the computers, with the owner):**
1. The store PC's handheld door must be open (done once at install; it prints a **fingerprint** to write down).
2. Register the device at head office: **Tills & devices → Register a till or device** (**Device id**, **Kind**
   **Handheld** or **Phone**, **Name people will see**, **Store**) → **Register it** → **Send now**.
3. Give it its one-time enrolment code: on **Tills & devices**, on the handheld's row press **Give an enrolment code**,
   read the sheet, press **Make the code** (the owner, the store manager or the platform administrator — whoever manages
   devices). The code shows **once**, with **Works once, until …** (a day). Type it on the handheld in step 5 straight
   away, then press **Done — hide the code**. Leaving or reloading the page loses it; nothing keeps it (head office keeps
   only its fingerprint, and records who made it). Lost it, or it ran out? Make a new one — it replaces the old. With no
   internet the page says **Head office cannot be reached, so no code was made**: wait for the line. A till, a printer, a
   blocked or retired device has no button.
4. On the **store PC itself**, open `http://127.0.0.1:8091/handheld-seal/`: scan its QR code on the handheld (or copy
   **authority.crt** by cable), install it on the phone as a CA certificate, and check the phone shows the **same
   fingerprint** as the store PC. **If it differs, stop and remove it.**
5. On the handheld open `https://<store PC address>:8092/` → **Enrol this handheld** → device id and code.
6. Each person signs in with their own staff ID and PIN, and presses **Sign out** before handing it over. A sign-in
   lasts 4 hours (warehouse, picker) or 12 hours (driver).

**A lost or stolen phone, or one leaving the shop:**
1. **Tills & devices**: on its row press **Block** (or **Retire**) and give a short reason → **Send now**. It is refused
   at its next request.
2. If somebody was signed in on it: **Users & roles → Sign someone out everywhere, now** for that person.
3. A stolen device is a security incident (topic 13): write down the time.
4. **Bring back** on **Tills & devices** returns a found device; a new code for the same device replaces the old one.

**Never** change a phone's date or time (it ends the sign-in), never hand a signed-in phone over while the wifi is down,
and never press "proceed anyway" on a certificate warning.

_Detail:_ `docs/runbooks/in-store-install.md`, Step 6 (enrolling, sign-in lengths, a lost handheld) and Step 6b (a
handheld used as a queue till); Sheets 10, 13, 14 (using them).

---

## 10. Printers, scales, scanners and the cash drawer

What exists today, honestly:

| Device | What exists | What you do | Where |
|---|---|---|---|
| **Barcode scanner** | A scanner plugged into the till PC scans straight into the till (the handhelds use their own camera or scanner). | Plug it in; scan an item on the till. | owner guide Part 13 |
| **Bill printer** | Bills print through the printer's own **Windows driver** (any receipt printer Windows can print to), 80 mm roll by default, 58 mm also works. A second print says **DUPLICATE**. Used when real trading is switched on; in the side-by-side run Bpal prints the customer's bill. | Install the printer in Windows with its driver; print a Windows test page in Tamil. If a bill does not print, the sale is still saved: **Print bill** again, or **More → Reprint the last bill**. | owner guide Part 32; Sheet 5 |
| **Weighing scales** | Loose goods are sold from the **scale's label** barcode. **Weighing scales** lists each scale's Legal Metrology stamp; a till whose scale stamp has run out sells nothing by weight. A loose item scanned without a scale label is refused. | Keep each stamp's date current on **Weighing scales**. | Sheet 9 / Sheet 18, item 45; Bpal export sheet, section 4, step 7 |
| **Cash drawer** | Cash movements are recorded on the till: **Take float**, **Pickup**, **Cash loan**, **Safe drop**, **Open drawer (no sale)** (only with a manager's own PIN), **Close till** with a blind count. | As in Sheets 5 and 6. | Sheets 5, 6 |
| **Card machine and UPI** | The shop's own card machine and UPI, any bank. The cashier types the approval number from the slip (never the card number — hard rule 3). Used when real trading is switched on. | Tick each against the machine's settlement slip at **Close the day**. | owner guide Part 32; Sheet 7 |
| **Electronic shelf labels, floor devices, kiosk** | Screens exist (**Electronic shelf labels**, **Shelf labels and floor devices**, **Tills & devices**); no label or device maker is connected yet — those screens work through a stand-in. **Not in use yet.** | Nothing. | Sheet 18, item 45 |

**A device not working:** the sale is never lost to a device. Check it is switched on and plugged in, then see its
health on **Tills & devices** (the ones needing a look come first). Send a photo of that screen (topic 14).

---

## 11. Remote access from your phone

**What it is.** Off until you turn it on. From your phone, anywhere, you see **Today**, the **reports** and your
**approvals**, and approve or reject (each marked as done remotely). Never the till, software update, users and roles,
device set-up or price publishing. The store PC dials out to a small server you rent in India; nothing on the store PC
is opened to the internet. **Selling is never affected.**

**Setting it up** (once, in eight steps: rent the server, the domain, its "A record", the server setup, your sign-in,
the authenticator app, turning the link on at the store PC, checking from your phone on mobile data) —
`docs/runbooks/remote-access-for-the-owner.md`. Never use the demo server for it.

**Every day:** **Today**'s bottom line says **Remote access: connected.**, **Remote access: not connected since …**
(check the shop's internet; it dials again by itself) or **Remote access: turned off.**

**Turning it off or on** (at the store PC): `store-computer remote-access off`, `… remote-access on`,
`… remote-access status`. **A lost phone:** run `remote-access off` at once, then ask for the steps to remove the
authenticator for your sign-in.

**Outside access for a support person** is different: on **Outside access** a support person asks from their own
sign-in to see part of your live data; you approve or reject, it ends by itself, **End it now** ends it early (Sheet
16, part C).

---

## 12. The side-by-side run with Bpal, the Bpal load and the switch-over

**What it is.** Bpal stays the shop's record until you say otherwise in writing (OB-800). The new system is loaded from
Bpal's own reports, runs beside it for the whole store, and is compared every evening.

**A. The Bpal load (once, with the store manager and the accountant):**
1. **The backup check first (MG-02):** Bpal's own backup, restored on another PC, opens and shows the latest bill.
   Write down the day. If it does not open: **STOP** and call the Bpal vendor.
2. **Export from Bpal**, for the whole shop (department **All**), as Excel: **A** the EANCODE report, **B** the HSN report,
   **C** the Product wise Detail Report (five files, three months each) and **D** the **Stock Report → Stock Summary →
   Product Summary** for the opening stock, with **To Date = the day the side-by-side run starts**, taken that evening
   after the last bill (OB-940). Never email or WhatsApp these files.
3. On the store PC, **SRE Import & export**: sign in; choose **all** the files together — nothing to press, the page reads
   and checks them by itself (OB-950). Read the **check panel** at the top: green **✓ All checks passed**, or red lines
   saying exactly what is wrong (a file, a report, the Stock Report against its total row). The first time, a red line
   asks the backup check day: type it. Check the **as at** day shown and compare **The Stock Report adds up: … ₹…** with
   Bpal's total.
4. Fix the gaps, best sellers first (barcode, sold loose, price, label facts). The accountant fixes the **GST rate
   (Finance)** tile.
5. **Load, by two people:** you **Prepare a load** (only when nothing is red); the store manager signs in, the load opens
   by itself with the same check panel, he presses **Accept** and his PIN; you sign in and press **Load**. It says **Loaded. Publish the price list to the till next**.
   **Download what was set aside** lists what did not load and why — nothing is dropped silently.
6. Publish the prices: `store-computer publish-catalogue --as owner-01 --store <store code>`, then the first sale test.

_Detail:_ `docs/runbooks/bpal-full-load-export-sheet.md` (the list and the steps); owner guide Part 22 and Part 24;
`docs/runbooks/real-data-load.md` (the later full migration — suppliers, customers, open orders, the books' openings —
which waits for your written GO).

**B. Every day of the side-by-side run:** Sheet 2 at the counter (each bill also keyed on the new till, with the old
bill number); Sheet 3 in the evening (Bpal's item-wise and bill-wise reports for the day → **Moving from the old
system → Running both → Load and compare** → a reason on every difference → **Sign the day**). Payments and loyalty
are **not compared** (Bpal takes every payment). Bpal's evening exports: Bpal export sheet, section 3.

**C. The switch-over.** Real trading is one setting, never written by the installer; the exact steps come **with** your
real-trading GO, not before (owner guide Part 32). Before it: the shop's address for the bill, real HSN codes, the bill
printer, and your CA's confirmation of the four bill rules. **Moving from the old system** holds the switch-over
checks and **the one button back to the old system**; **Old system checks** holds the twelve migration controls MG-01
to MG-12 in order. The cut-over weekend plan (who is there, when to stop and go back, the old system kept read-only
for at least ninety days): `docs/runbooks/cutover-weekend.md`; the go-live phases: `docs/runbooks/store-go-live-checklist.md`.

---

## 13. Security incidents and product recalls

### A security incident

**What counts:** someone signed in as another person; a customer got someone else's data; card details seen anywhere;
a device missing or stolen; a ransom message or files you cannot open; payments or refunds you cannot account for; an
unfamiliar person at the back office or the PC. **Not an incident:** internet down with the till still selling.

**The first ninety seconds** (`docs/runbooks/security-incident.md`, Part 0):
1. **Write down the time** you first knew. CERT-In gives **six hours** from then.
2. **Switch nothing off, delete nothing.** If something must be isolated, pull its **network cable**, not its power.
3. **Tell the second custodian (Mr Sivakumar) and the owner** — two people, from the start.

**Then:** suspend the account involved (never delete it); stop every assistant on **AI control** if AI may be involved;
block a lost device (topic 9). Record it on **Incidents & recovery drills** with a named owner; **CERT-In reports and
capacity** keeps the six-hour clock (a person decides whether to report, with the reason). **Report on what you know**
— an incomplete report at hour two is correct; a complete one at hour nine is late. The shop keeps trading.

**What only you can do** (Part 7): note the time you were told; decide whether to report (when borderline, report);
decide whether to tell customers and approve the words; ask at the end which control should have caught it. Card data
never comes from the system's storage (hard rule 3): if it appears, tell the payment provider at once (Part 5).
Evidence is kept permanently (hard rule 6).

### A product recall

**What it is.** A supplier, FSSAI or your own quality check says "stop selling this batch".
1. Have in hand: the **batch number**, the **product**, **who told you and when** (write it down). Only a product and no
   batch: treat every batch of it as recalled.
2. **Stop the sale first, within minutes:** open **Waste, expiry & returns → Recalls & trace**; on **Start or open a
   recall**: **Batch (as printed)**, the reason → **Start the recall**. The tills stop selling it — even with the internet out, from their own copy. The
   screen says whether **The tills already refuse it** or **NOT yet blocked at the tills** (and why). Pull the stock you
   can see into a marked "DO NOT SELL — RECALL" area; throw nothing away yet. (**Stop selling this everywhere** on
   **Products** also blocks an item at once — Sheet 7.)
3. **Trace the batch:** **Trace** → **Trace a batch, a bill or a customer** → **A batch → who bought it (forward)**;
   **What the shop cannot say (gaps)** shows what is missing. Keep the result (**Download to Excel** on the list) — it is
   never deleted.
4. **Reach the people:** **Call list** and **SMS notices** — only customers who agreed to messages are messaged; phone
   the others; a notice at the entrance and the shelf for walk-in customers.
5. **Close with evidence:** received = sold + returned + quarantined + disposed; dispose as instructed and photograph
   it; close it on **Waste, expiry & returns → Expiry & recalls** → **Close this recall** (the evidence, **Got back**,
   **Destroyed**). That screen will not close it while stock is still out there unless you write why; **Close with
   evidence** on Recalls & trace asks for the evidence only.

_Detail:_ `docs/runbooks/product-recall.md` (step by step on these two screens, with their real buttons); Sheet 7
("Expiry & recalls"), Sheet 8 ("Recalls & trace").

---

## 14. Who to call, and what to send

**Who:**
1. **Staff → the store manager** for anything on the floor: a till message they do not understand, a refused action,
   a handheld problem (each sheet's "When something goes wrong" says what to do first).
2. **Store manager → the owner** for an approval, a PIN, a role, the PC down (Sheet 1), a recall, anything that looks
   like an incident.
3. **Owner → the person who looks after the computers** (and Claude, in the working conversation) for a red banner, a
   failed update, a backup refusal, a PC that does not come back after one restart.
4. **A security incident:** the owner **and** the second custodian (Mr Sivakumar) at once (topic 13); then CERT-In, the
   payment provider and the CA as the incident runbook says.
5. **Bpal problems** (its backup will not open, a report is missing): the Bpal vendor.

**What to send — photos of these, whole and readable:**

| Situation | Photo of |
|---|---|
| A red banner on the office pages | the whole page with the banner |
| A PowerShell step failed | the **whole** blue PowerShell window, every line readable |
| The till stopped or refused | the till's top strip (offline badge and **Unsent:**) and the message |
| The store PC does not come back | the **Services** window (the three SRE rows) and `http://127.0.0.1:8091/about/` (or its error) |
| An update | the **Software update** page as it ended |
| A backup | the `backup-status` or `restore-check` window |
| A device | **Tills & devices** (the device's row) |
| Sales not going to head office | **Today** (**Needs attention**) and **Connections** |
| The evening check | **Running both** after **Load and compare**, before you write the reasons (the first day) |

**Never send:** the files `.env.real` or `till.env`, a till PIN, the backup passphrase, the BitLocker recovery key, a
window that holds a secret, Bpal's export files (they hold prices and costs), or a customer's details. Before you
send, check the photo shows only the screen asked for.

---

_Sources consolidated here (read them for the detail):_ `docs/runbooks/store-computer-owner-guide-windows.md`,
`store-computer-windows-services.md`, `backup-and-recovery.md`, `rollback-drill.md`, `in-store-install.md`,
`store-pc-move-checklist.md`, `remote-access-for-the-owner.md`, `security-incident.md`, `product-recall.md`,
`real-data-load.md`, `bpal-full-load-export-sheet.md`, `cutover-weekend.md`, `store-go-live-checklist.md`,
`automatic-deployment.md`, `environments-and-secrets.md`, `identity-server.md`, `licensing.md` (all in `docs/runbooks/`),
and Sheets 1 to 4 (`docs/sop/sop-01` to `sop-04`). Which guide covers each screen and each requirement:
`docs/guides/coverage.md`.
