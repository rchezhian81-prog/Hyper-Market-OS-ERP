# Sheet 19 — The platform administrator and the security reviewer: what each may do

**Sheet id:** SOP-19 · **Rules:** hard rule 4 (no shared logins, no secrets anywhere), OB-91 (the IT role and a shop
role are never held by one person), OB-406 (the security reviewer's role) · **Language:** English (Tamil:
`sop-19-it-and-security-roles.ta.md`)
**For:** the platform administrator (Part A), the security reviewer (Part B), and the owner who names them.

## Part A — The platform administrator (IT)

The platform administrator keeps the computers and connections running. They never run the shop: they hold no shop role,
never post a sale, a price, a payment, stock or a refund, and a person who holds a shop role cannot also be given this
role (it is refused by name). The store computer's office screens are for the shop's people: the platform administrator
works from the head-office sign-in, not at the store PC with a till PIN.

1. Sign in with **your own** sign-in only. Never use or share anyone else's, and never type, paste or photograph a key,
   password or code into a screen, a message or a chat.
2. **Your daily screens:** **Store computers**, **Connections**, **Tills & devices** and **Incidents & recovery drills**.
3. **Store computers** — which store computer each till's bill numbers belong to, and **Store computers on the wrong time
   zone**. You can read it; moving bill numbers to a replacement store computer is the owner's approval.
4. **Connections** — whether Tally, the GST portal, the card and UPI providers and WhatsApp last worked; **NEEDS A LOOK**
   comes first. **Your till keeps trading. No connection here can stop a sale.** Under **Secrets the shop's connections
   use**, a secret's value is never shown — only where it is kept.
5. **Tills & devices** — every till, scanner, scale and kiosk and its health. **Register a till or device**: type the
   **Device id (for a till, its lane id)**, choose the **Kind**, type **Name people will see** and the **Store**, press
   **Register it**, then **Send now**. Until an app version policy is set: **Head office has no app version policy yet,
   so it cannot judge the devices.** **Give an enrolment code** (on a registered handheld's or phone's row): press it,
   read the sheet, press **Make the code**. The code shows once, with **Works once, until …** (a day). Type it on the
   handheld at once (**Enrol this handheld** → device id and code), then press **Done — hide the code**. Leaving the page
   loses it; a new code replaces the old one. With no internet it says **Head office cannot be reached, so no code was
   made.**
6. **Incidents & recovery drills** — **Record an incident** with a named owner for each follow-up, and record every
   recovery drill; a missed drill stays on the record. Close an incident in your own name.
7. **Other screens under MORE:** **CERT-In reports and capacity**, **Operational alerts** (tick an alert as seen once you
   are dealing with it), **Failed jobs** (send a job round again once its cause is fixed), **Partner webhooks** (a dead
   letter is kept and sent again only by a person), **Keys and credentials** (owner and rotation state; never a value),
   **Partners and sandboxes** and **Developer guide** (a sandbox holds made-up data only and never reaches the real
   shop), **Shelf labels and floor devices**, **Shop name and colours**, **Store setup**, **Settings**, **Document
   templates**, **Feature switches** and **Trial switches and shop account** (a payments, pricing or offline switch needs
   the owner's approval number), **Users & roles** (sign-ins only — what a person may do is approved by the owner),
   **Outside access** (read only: only the owner decides), and **Approvals**.
8. **Your role cannot do this.** on a part of a screen means it is the owner's or a shop role's work. Leave it.

## Part B — The security reviewer

The security reviewer is the one person the owner names to sign risk decisions. The role opens a few screens and nothing
else: it changes no price, stock, money or person.

9. The owner names the reviewer first, on **Risk acceptance**: **Their sign-in (user id)** and **Their name, as you know
   them**. Until then the screen says **No security reviewer is named. A critical or high risk cannot be accepted — it
   must be fixed.**
10. Sign in at the store computer with **your own** staff ID and PIN (**Staff ID**, **PIN (6 digits)**, **Sign in**).
    Your daily screen is **Risk acceptance**.
11. **Risk acceptance** — quality gates that cannot pass because an open serious risk stands against them. Accepting a
    risk records, in your name and with a written reason, that the business knowingly carries it. **No gates blocked —
    every gate can pass.** means nothing waits.
12. **Approvals** — only what waits for the named security reviewer: **Give the chartered accountant's role (approved by
    the IT custodian)** and **Sign as the security reviewer: switch on cameras, shelf labels, RFID or sensors**. Write
    your reason and press **Approve** or **Reject**. Anyone else trying sees **Only the named security reviewer, …, can
    decide this.**
13. **Licences, controls and findings**, **Incidents & recovery drills**, **CERT-In reports and capacity**, **Store
    computers**, **Tills & devices**, **Connections**, **Partner webhooks**, **Shelf labels and floor devices** and
    **Operational alerts** — read only for you (**Your role can see this register but not record on it.**); you may tick
    an operational alert as seen.

## When something goes wrong

- **Head office cannot be reached**: the lists are not current and nothing was changed. The tills keep selling with no
  internet.
- A key or password may have been seen by someone: tell the owner at once; the owner uses **Sign someone out everywhere,
  now** on **Users & roles**, and the key is changed through **Keys and credentials**. Never send it in a message.

**Requirement IDs covered:** M33 (platform administration: devices, switches, settings, jobs); M32, M32-FR-02,
M32-FR-03, M36-FR-04 (connections, webhooks, keys, partners and sandboxes); M35-FR-02 to M35-FR-04, WF-20 (incidents,
drills, alerts, failed jobs, CERT-In); M36-FR-01, M36-FR-02, M01-FR-03 (trial switches, branding, settings); M02, M36
(outside access); M34-FR-03, M34-FR-04, QG-12 (risk acceptance, licences, controls and findings); D14-FR-05 (floor
devices); M02-FR-03 (approvals).
