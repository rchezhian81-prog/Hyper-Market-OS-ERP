# Runbook — the demo deployment pipeline and the store practice environment (Option 1, 1 October 2026)

_Owner direction (1 Oct 2026): connect the existing automatic deployment to the already-purchased demo VPS, deploy the
current tested `main`, verify it, prepare a complete store practice environment on synthetic data, prove the deployed
workflow, and record staff/device results under SP-10. **No new server. No rebuilt deployment system.** No private key,
secret value, server address or password appears in this document or anywhere in the repository (hard rule #4)._

Every step below is marked **EXECUTED** (done from the build session, with evidence in the repository) or **PREPARED**
(written and tested here; a person with access to the box or to GitHub settings performs it). The build session cannot
reach the box, GitHub's environment secrets, the store PC or a phone, so every step on those is PREPARED.

---

## 0. Where things stand (EXECUTED — confirmed on 1 October 2026)

| Fact | Evidence |
|---|---|
| `main` was at **`ed35952`** (PR #670, 1 Oct 2026) when this was confirmed; its pipeline run is green on all three verification jobs. This runbook and the smoke command merged after it as **`0bf098a`** (PR #671), so the release to deploy is `0bf098a` or later | GitHub Actions runs 36842090658 and the `main` run for `0bf098a` |
| The release job ran on that merge and its deploy step was **skipped**: "No demo box is configured" — the `demo` environment holds no `DEPLOY_*` secrets | the same run, job *Deploy the merged release to the demo box* |
| The demo box was stood up on **28 September** at commit **`e72b4ae`** (`docs/STATUS.md`, "demo stood up on VM3"); `main` is **78 commits** ahead of it | `git rev-list --count e72b4ae..main` |
| What the box lacks from those 78 commits that the first release will meet: the release script itself (`infra/deploy/release.sh`, 29 Sep), the compose **`proxy`** service on 443/80, migrations **0012** (row-level security) and **0013** (tenants register), the **application database role** (`APP_DB_USER`), and seven new settings in `.env.pilot` | `git diff e72b4ae main --stat -- infra db/migrations`; template diff in §2 step C |
| The work done on the box during the stand-up (demo sign-in page, demo data bridge, the fixed-UUID demo tenant, `HOSTED-DEMO-RESULTS.md`, ADR 0016) was **never pushed**: `origin` has no `claude/pilot-hosted-standup` branch and no `pilot-rc-1` tag | `git ls-remote --heads origin`; `git ls-remote --tags origin` |
| `main`'s pilot seed still names the demo tenant with the label `pilot-demo`; the ledger stores tenant ids as UUIDs, which is the bug fixed on the box and not here | `db/seed/pilot/dataset.ts` (`PILOT_DEMO_TENANT`), `packages/migration/src/tenant-bootstrap.ts` (the refusal text) |
| The deployed-workflow smoke test exists and passes against the production API assembly on real PostgreSQL | `scripts/demo-smoke.ts`, `tests/integration/the-demo-smoke-script-proves-the-loop.test.ts` |
| Automatic deployment is built, tested and documented | `docs/runbooks/automatic-deployment.md`, `tests/integration/the-release-script-deploys-and-rolls-back.test.ts` |

**Honest headline:** the demo box runs software from 28 September that predates every store-management fix of 30 Sep
to 1 Oct (including H-13, the "sale did not reduce stock" defect seen on that demo). Nothing deploys until the one-time
steps in §2 are done by the administrator. The pipeline, the release script with rollback, the smoke test and this
runbook are ready.

---

## 1. Reconcile the server work (EXECUTED 3 Oct 2026 — the branch was pushed by the administrator, reviewed and merged behind the public proxy, PR #678)

The box holds work the repository does not. It must be reviewed and merged **before** anything from `main` is re-seeded
onto the box, and before the first release (the release script checks out a commit and refuses a dirty checkout).

**On the box, as the administrator** (nothing here touches the running containers):

```bash
cd /opt/sre/app
git status                                   # see what the stand-up changed; .env.pilot must NOT be listed (it is git-ignored)
git switch -c claude/pilot-hosted-standup    # or the branch the on-server session already made
git add -A -n                                # DRY RUN: read the list; if any file under infra/compose/.env* or any key file appears, STOP and exclude it
git add -A
git commit -m "hosted stand-up work from the demo box (28 Sep 2026)"
git push -u origin claude/pilot-hosted-standup
```

Then tell the build session the branch is up. It will review the diff against `main`, keep what is useful (the UUID demo
tenant, the sign-in page, the hosted results and ADR 0016), exclude anything with an address or a secret, and merge it
through a pull request like any other change. Until that merge, **do not re-run the seed from `main` on the box**.

---

## 2. Connect automatic deployment (EXECUTED 3 Oct 2026 by the administrator — the pipeline deployed `2f9714c`, run 37125939387; evidence in `docs/evidence/demo-deployment-2026-10-03.md`; the ordered one-sheet version is `demo-deployment-handover.md`)

Follow `docs/runbooks/automatic-deployment.md`. The ordered list below adds what that runbook assumes but the box, as
stood up on 28 September, does not yet have. Secret **names** are exact; **values** are never written anywhere but the
place named.

**A. Save the server work first** — §1 above.

**B. Bring the checkout to `main`** (the running stack keeps running from its old build until the release job runs):

```bash
cd /opt/sre/app && git fetch origin main && git checkout main && git pull --ff-only
```

**C. Add the settings the new release needs to `infra/compose/.env.pilot`** (the template `infra/compose/.env.pilot.example`
at `main` shows each with a comment; names only here):

| Setting | What to put | Why |
|---|---|---|
| `APP_DB_USER` | a plain role name, e.g. `sre_pilot_app` | the API now refuses to run as the database superuser (row-level security, migration 0012) |
| `DATABASE_URL` | re-composed to connect as `APP_DB_USER` (same password as `POSTGRES_PASSWORD`), not as `POSTGRES_USER` | same reason |
| `SRE_PUBLIC_HOST`, `SRE_TLS`, `SRE_DEFAULT_SNI` | the box's domain and a certificate-notice email, or the box's public IP for a self-made certificate (demo only) | the stack now brings its own HTTPS front (the `proxy` service, ADR-0018) |
| `SRE_AUTH_ROUTE`, `SRE_AUTH_UPSTREAM`, `HTTPS_PORT`, `HTTP_PORT` | leave at the template defaults | customer sign-in answers 503 by name (KL-15); the proxy listens on 443/80 |
| `EDGE_TENANT_ID` | leave as it is — the demo tenant's fixed UUID the stand-up set | the store token and the smoke test read it |

**D. Inspect ports 443 and 80 FIRST, then choose.** The stand-up put HTTPS in front by hand (before the compose `proxy`
existed), and the VPS may serve other applications. `sudo ss -ltnp '( sport = :80 or sport = :443 )'` and the running
service list say what is there. **Configuration A** (nothing else, or only the hand-installed front for this demo): stop and
disable that front so the stack's proxy can bind 443/80. **Configuration B** (another application is served through the
existing front): keep it; set `HTTPS_PORT=127.0.0.1:8443` / `HTTP_PORT=127.0.0.1:8088` so the stack binds loopback only,
and add one site to the existing front forwarding the demo hostname to `https://127.0.0.1:8443` with the Host header kept
(limitation: the API's per-IP limits are then shared by every visitor). The exact commands, the two configurations and the
front snippets are in **`demo-deployment-handover.md`** steps C and F — the one sheet the administrator follows.

**E. Create the application database role on the EXISTING database** (a fresh volume would do this itself; yours was
initialised before the script existed). The three statements are in `docs/runbooks/pilot-deployment.md`, section
"Row-level security — one step for an EXISTING database": `CREATE ROLE … LOGIN NOSUPERUSER NOBYPASSRLS`, the two
`GRANT`s, and `REASSIGN OWNED BY <administrator> TO <app role>`. Use the compose project of the demo (`-p sre-pilot`
with the pilot compose files, as in the stand-up runbook). Type the password into the terminal only.

**F. Take a backup before the first upgrade** — `pnpm run db:backup` as the stand-up did (encrypted; the private key stays
off-server with the owner). Keep the backup file name. The release script never touches data and never runs
`down -v`; its rollback puts the **previous commit's containers** back on the **same** data, which the migration suite
proves is safe (every migration is additive and idempotent). The backup is for the case nobody expects.

**G. The deploy user, the forced-command key and `deploy.conf`** — `docs/runbooks/automatic-deployment.md` steps 1 to 6
(on the box: `deploy` user in the `docker` group, owner of `/opt/sre`; `deploy.conf` copied from
`infra/deploy/deploy.conf.example` with `SRE_BUILD_ENV="PILOT_DEMO_BANNER=1 PILOT_DEMO_LANE_BASE=/store-lane"` as the example has it; on your own computer: the key pair
`sre-pipeline-key`; on the box again: the public key as the forced command line from `infra/deploy/authorized_keys.example`).

**H. GitHub → the repository → Settings → Environments → New environment `demo` → Environment secrets:**

| Secret | Value |
|---|---|
| `DEPLOY_HOST` | the box's address |
| `DEPLOY_USER` | `deploy` (only if another name was used) |
| `DEPLOY_PORT` | the SSH port (only if not 22) |
| `DEPLOY_SSH_KEY` | the entire contents of the private key file `sre-pipeline-key` |
| `DEPLOY_HOST_KEY` | the one line `ssh-keyscan -t ed25519 -p <port> <the box's address>` printed |

Then delete `sre-pipeline-key` from your computer (step 8 of that runbook).

**I. Trigger the first release:** GitHub → Actions → the latest `main` run → *Re-run all jobs* (or merge the next pull
request). The job *Deploy the merged release to the demo box* must end **green** with the summary line
"Deployed <sha> to the demo box". A **red** job prints, in words, whether it was refused, rolled back, or needs a person
(the table in `automatic-deployment.md`, "When it goes red").

---

## 3. Verify the deployed release (EXECUTED 3 Oct 2026 — the administrator's output: commit, readyz, migrations, public 200 · 401 · 302 · 200; `docs/evidence/demo-deployment-2026-10-03.md`)

The commit to expect is the head of `main` at the time of the run — **`0bf098a`** (PR #671, 1 October 2026) or later;
it must not be older than `0bf098a`, which is where `pnpm run demo:smoke` first exists (full id in the Actions run; the
release log records the full 40 characters).

```bash
tail -3 /opt/sre/releases.log                         # last line: result=deployed sha=<main head> previous=<the old commit>
git -C /opt/sre/app rev-parse HEAD                    # the same sha
curl -s http://127.0.0.1:8081/readyz                  # {"ready":true,…}
cd /opt/sre/app/infra/compose && docker compose -p sre-pilot -f docker-compose.yml -f docker-compose.pilot.yml --env-file .env.pilot ps
docker compose -p sre-pilot -f docker-compose.yml -f docker-compose.pilot.yml --env-file .env.pilot logs migrate | tail -5   # 13 migrations applied once; a re-run applies 0
cd /opt/sre/app && STANDUP_ENV_FILE=infra/compose/.env.pilot pnpm run standup:check                                     # GREEN on every piece
curl -skI https://<the box's name or address>/customer/ | head -3                                                       # 200 on the public origin
curl -sk https://<the box's name or address>/v1/livez                                                                   # the API through the proxy
curl -skI https://<the box's name or address>/pos/ | head -1                                                            # 404 by name: staff screens are NOT public (KL-15)
```

Open `https://<the box>/customer/` in a browser: the **DEMO / PILOT — NOT PRODUCTION** banner must be visible.

**Rollback, if ever needed** (custodian, on the box): `sudo -u deploy /opt/sre/app/infra/deploy/release.sh <previous sha>`
— the same refusals and checks apply; data is untouched.

---

## 4. The store practice environment (PREPARED; physical steps named)

The staff screens are **not** served by the demo box. By design (ADR-0004, ADR-0018, KL-15) the till, the ERP screens
and the handhelds are served by a **store computer in the shop**, which keeps trading when the internet is down and sends
its records to the demo box. So the practice environment is: the demo box (head office) + one store PC + phones.

### 4.1 Physical steps still required (nobody can do these from a build session)

1. A PC in the shop with 8 GB RAM, Node 22 and pnpm, its clock set to Asia/Kolkata, on the shop network. A USB barcode
   scanner (keyboard-wedge) plugged in. Optionally a receipt printer (EX-09; printing is built, the printer is not attached).
2. A **staff-only WPA2/WPA3 wifi** (OA-16) that the store PC and the phones share; nothing else on it.
3. Two or three Android phones with Chrome (one each for the warehouse, picker and driver screens).
4. The demo box reachable from the store PC over HTTPS (the public origin: `/v1/*` is what the store PC talks to).

### 4.2 The store PC (follow `docs/runbooks/in-store-install.md`; the deltas for the practice environment are below)

```bash
git clone <the repository> sre && cd sre && git checkout <the deployed sha> && pnpm install   # the SAME commit as the demo box (from /opt/sre/releases.log)
```

Make a small settings file for the installer to copy from (it copies the tenant, the key and the cloud address — never
a token). The two values come from the box's `.env.pilot` and are typed in by the administrator, never sent in a chat:

```
# till/cloud.env — on the store PC only
EDGE_TENANT_ID=<the demo tenant's UUID, from the box's .env.pilot>
PACK_SIGNING_KEY=<the box's PACK_SIGNING_KEY — the till must trade on packs the box signs>
CLOUD_API_URL=https://<the box's name or address>
```

```bash
pnpm run till:install -- --lane lane-1 --from-compose-env till/cloud.env
```

Then **on the box** mint the store token (`pnpm run token:store -- --tenant <the demo tenant UUID> --user pilot-store-edge --ttl-hours 720`)
and put it into the store PC's `till/till.env` as `CLOUD_API_TOKEN` by hand. The store computer signs in as the seeded
`pilot-store-edge` machine identity, which holds the **store computer** role (OB-36 "A", 10 Oct 2026): exactly the sync
and relay permissions a store computer needs, and nothing a person uses. No person's login is used for it.

Add to `till/till.env`:

```
EDGE_STORE_PACK_SOURCE=head-office
EDGE_STORE_ID=pilot-demo-branch
EDGE_DEVICE_PORT=8092
EDGE_DEVICE_HOST=<the store PC's address on the staff wifi>
```

### 4.3 The store setup — from head office, like any store (since PA-06 3b, 10 Oct 2026)

The store computer takes **its whole setup from head office** (OB-26 "A"): it asks
`GET /v1/store-packs/pilot-demo-branch` under its own credential, checks the signature, the shop, the store, that it is
newer and not out of date, keeps it on its disk (`store-pack.json` in its data folder) and uses it — through a restart
and with the internet off. It asks again on every sync pass, so a change made at head office reaches the store on the
next pass; a setup head office signs again unchanged renews the one held (it never runs out of date while head office
can be reached). The hosted demo box does exactly the same (`infra/compose/docker-compose.pilot.yml`).

**There is no file to build or copy any more.** The demo-only builder (`pnpm run demo:store-pack`) is retired. What the
setup carries, and where head office keeps each part:

| Part of the setup | Head office's record (set by the seed for the demo, by the owner for a real shop) |
|---|---|
| The store: name, trading-day cut-off, tolerances, back store | Store settings — `POST /v1/stores/:storeId/settings` |
| Working rules, day-close checklist, merchandising figures (OB-08) | Store rules — `POST /v1/stores/:storeId/rules` |
| Loss-prevention limits the day close is judged by | `POST /v1/loss-prevention/rules/:kind` |
| Products, prices, barcodes, categories, stock on hand | The published catalogue, the product master, the stock ledger |
| People and what each may do | The grants that reach this store and the role catalogue |
| Buying tolerances | The three-way-match policy (OC-13) |
| Orders, receipts, supplier invoices, approvals waiting, counts | Head office's own registers |
| The warehouse phone: bins, stock in them, deliveries waiting (OB-37) | The bin register and the issued orders that name this store as the place they are delivered to |
| The phones the store may enrol | The fleet register — `POST /v1/platform/devices/:deviceId/register` (§4.4) |

**Nobody is named on a screen.** Every ERP screen runs as the person who signed in (OB-16); the warehouse, picker and
driver phones run as the person who signed in on the phone with their staff ID and till PIN (OB-30); the buying screen
buys as the signed-in person. The picker's waves and the driver's routes come from head office's assignments feed.

To check it on the box's log: `store setup: version …, from head office` after the first pass; the manager's screen
shows the branch name and the day-close checklist from head office.

### 4.4 Enrolling the phones (handhelds)

Per `in-store-install.md` Step 6, performed by `pilot-platform-admin` or `pilot-owner` through the demo box's API
(these two hold `platform.device.manage`):

1. Register each phone: `POST /v1/platform/devices/<deviceId>/register` (kind `handheld`). Use ids like `hh-warehouse-1`,
   `hh-picker-1`, `hh-driver-1`.
2. Issue each phone's one-time code: **Tills & devices** → the phone's row → **Give an enrolment code** → **Make the
   code** (or `POST /v1/platform/devices/<deviceId>/enrolment`). The page shows the code **once**; type it on the phone. Nothing is copied anywhere: the store setup carries the store's phones with only the
   code's fingerprint and expiry, and the store computer has it after its next sync pass (a minute or so).
3. On the phone, trust the store PC once (OB-422 · `in-store-install.md` Step 6 step 4: install its `authority.crt` and
   compare the fingerprint), then, on the staff wifi, open `https://<the store PC's address>:8092/warehouse/` (or
   `/picker/`, `/driver/`; plain http is refused):
   it is sent to **Enrol this handheld**; type the device id and the code; it comes back on the screen it asked for.
4. The phone's list **Sent from this handheld / phone** shows each action as *saved here* → *with the store computer* →
   *posted at head office*, or *refused* with the reason.

### 4.5 What stays disabled (verified by the build, not by trust)

Live card/UPI capture, GST / e-invoice / e-way-bill filing, payroll bank-file release and payroll approve/lock, bulk and
sensitive-category product publish, customer SMS/WhatsApp/email, production AI, "delete my data" execution, and all
real data. `tests/integration/pilot-feature-safety.test.ts` and the step-up guards hold these off; the DEMO banner is
baked into every shell by `SRE_BUILD_ENV="PILOT_DEMO_BANNER=1 PILOT_DEMO_LANE_BASE=/store-lane"` in `deploy.conf`.

---

## 5. Prove the deployed workflow (EXECUTED 3 Oct 2026 on the box — smoke 16/16 on `2f9714c`, `EXIT=0`; the script was also EXECUTED here on the real stack)

```bash
cd /opt/sre/app && pnpm run demo:smoke -- --env-file infra/compose/.env.pilot --report /opt/sre/smoke-$(date +%F).json
```

It creates a **fresh synthetic tenant** through the same bootstrap the operator tool uses (refused on a production box,
refused on the demo tenant), then runs, through the real routes against the API the box is serving, with a real store
box started inside the command and the till's own session model:

supplier (proposed, approved by a second person) → purchase order (proposed, issued by a second person) → delivery at
the back store, 2 of 12 damaged and **quarantined** → QC returns them → floor indent → manager approval against real
stock → back-store issue (**in transit, not received**) → independent floor receipt → the till pulls head office's pack
and **sells one by barcode** → the sale banks and **the shelf falls by exactly one** → an eligible **resale return**,
manager-approved, **puts it back** → float, pickup, blind close → **cash office: 1,000 in the drawer, no over/short** →
invoice matched, debit note, payables and the day book **balanced**, ledger = register → the dashboard shows the day →
the same sale re-sent **banks once**.

Sixteen steps, each PASS / FAIL with what was seen, exit code 0 only when all pass, no token or key printed. The report
file holds the tenant id, the run label, the commit of the checkout it ran from and every step — send its contents back
(it contains no secret). Proven here: `tests/integration/the-demo-smoke-script-proves-the-loop.test.ts` runs the same
function against the production API assembly on real PostgreSQL (16/16 on 1 Oct 2026).

What the smoke does **not** cover and the practice must: the phones (enrolment, warehouse scan, pick, delivery) and
the screens in a browser — those are SP-10 (§7).

---

## 6. Access (PREPARED; no secret here by design)

| What | Where | Who / how |
|---|---|---|
| Public origin (customer app, guest; the API) | `https://<the box>` — the address is in the owner's own records and in the GitHub `demo` environment, never in the repository | anyone; browse as a guest; the DEMO banner shows |
| Till | `http://127.0.0.1:8091/pos/` on the store PC | the cashier signs in with **staff ID** = the demo user id (`pilot-cashier`) **and their till PIN**, set on the store PC with the administrator's command (`till/start-till.sh till-pin --user pilot-cashier --by "<name>"`, in-store-install Step 2b) — the cashier types it themselves, hidden; the store PC checks it (ADR-0020) |
| ERP screens (manager, buying, goods receipt, indents, cash office, day book, suppliers, …) | `http://127.0.0.1:8091/<screen>/` on the store PC | run as the person who signed in at the front door (OB-16). Opened directly on the store PC with no front door, a screen names nobody and saves nothing — use the hosted demo's screens for the ERP part of the practice, see §4.3 |
| Handhelds | `https://<store PC>:8092/warehouse/`, `/picker/`, `/driver/` on the staff wifi | enrolled by device code, §4.4; then each person signs in on the phone with their staff ID and **the same till PIN** (OB-30) — issue one for each phone user like the cashier's |
| Demo accounts (synthetic) | `pilot-owner`, `pilot-manager`, `pilot-cashier`, `pilot-accountant`, `pilot-ca`, `pilot-platform-admin`, `pilot-warehouse-supervisor`, `pilot-warehouse` (plain warehouse role, UAT-06), `pilot-supplier` | seeded by `db/seed/pilot`; roles as in `db/seed/pilot/dataset.ts` |
| Queue till, B2B portal (hosted demo) | `https://<the box>/queue-pos/`, `/b2b/` | behind the demo sign-in (Round 3). The queue till is the store box's handheld door: enrol the browser once with a code issued on the Tills & devices page (§4.4), then sign in with staff ID and till PIN; it opens only while the owner has queue-busting switched on. The B2B portal shows a business customer's own account to a `b2b_customer` login |

Role restrictions are enforced by head office on every write: a cashier cannot set a price, a buyer cannot approve
their own supplier, an issuer cannot receive their own issue. Those refusals are part of the practice.

### 6.1 What the seed sets up for the screens (Round 3 of the screen gap audit, 31 Oct 2026)

`pnpm run seed:pilot -- --operator "<your name>"` now also leaves head office with, each through its own route and each
person's own sign-in: both demo suppliers **approved in the supplier master** (proposed by `pilot-manager`, approved by
`pilot-accountant`), so buying accepts them; the demo till **`lane-1` registered** at the demo store with its own
bill-number prefix **`D1L1-`**; a **warehouse supervisor** (`pilot-warehouse-supervisor`, store-manager role) so a transfer
can be proposed by one person and sent by another; an **online order** (`order-demo-online-1`) with its pick wave and its
delivery route assigned (to `pilot-manager` until the roadmap's Picker/Delivery role exists); and **business customers
switched on** (OB-559). Re-running it changes nothing that already landed.

### 6.2 Till PINs on the hosted demo box (Round 3)

The day close, a manager's approval at the till and the handhelds ask for a person's **own till PIN**. On the demo box, in
your own SSH session (never through a chat tool), with each person beside you:

    pnpm run demo:till-pins -- --by "<your name>"                # pilot-cashier, pilot-manager, pilot-owner, pilot-accountant in turn
    pnpm run demo:till-pins -- --by "<your name>" --user pilot-manager   # one person again

It runs the store box's own PIN command inside the demo's edge container (the same line as in-store-install Step 2b): hand
the keyboard to the person whose turn it is and look away — they type their new six digits twice, hidden. Nobody else sees
it, nothing prints or keeps it, and the box records who issued it. It refuses a box whose settings are not the demo tenant.

### 6.3 A fresh seed of the demo copy (Round 3 — after the stock counts were corrected, #852)

The ledgers are append-only, so a corrected dataset does not change what the seed laid down earlier (the demo still holds
the old opening stock, 1000 times too much). To start the DEMO copy over — never anything else:

    pnpm run demo:reseed -- --operator "<your name>" --this-is-the-demo pilot-demo

It refuses, before changing anything, a settings file that names another tenant or is production-marked, a run with no
name or without the typed confirmation, and a database whose ledger holds **any** tenant other than the demo. When it runs
it stops the services that write; **keeps** the old ledger as database `<name>_retired_<UTC time>` (renamed, never
deleted); **keeps** the demo store box's old disk as a file under `/opt/sre/retired/` (`--keep-dir` to choose) before the
box starts empty (the bill-number witness is not touched, so no bill number repeats); makes an empty database; and brings
the stack up (the migrations run first). Then, each its own act: `pnpm run seed:pilot`, `pnpm run demo:publish-pack`, and
`pnpm run demo:till-pins` (the old disk held the old PINs). The demo sign-in's logins live outside the database and stay.


### 6.4 Before the staff session UAT-06 (14 November 2026)

The seed now also lays down what the session's sheets use (`docs/design/usability-session-UAT-06.md`): a plain
warehouse worker `pilot-warehouse` (records, never approves); a chilled practice product **Demo Curd 400g**
(`8900000000159`, 2–8 °C) with 24 in stock and the store's chilled receiving checklist; an **issued** order from Demo Foods
Distributors (`po-uat06-demo-foods`: rice 10, biscuits 12, oil 6, curd 12) for the warehouse to receive; and **one
approval waiting for the manager** (a write-off of six leaking oil pouches, ₹540, raised by the warehouse supervisor).
Everything is new under new keys, so re-running the seed adds exactly these and changes nothing that landed before.
Once, any day before the session, on the demo box in your own SSH session (never through a chat tool):

    pnpm run seed:pilot -- --operator "<your name>"
    pnpm run demo:till-pins -- --by "<your name>" --user pilot-warehouse     # the warehouse person types their own PIN
    pnpm run demo-login:add -- --login <their login> --user pilot-warehouse --by "<your name>"   # only if they also use the office pages

Then check on the manager's *Approvals* page that the oil write-off is waiting. The approval escalates to the owner after
48 hours; it can still be decided, but run the seed within two days of the session for a clean row.
---

## 7. Practice script, role by role (PREPARED)

Run each on a different day or in sequence; each row names what the person should see. Record every session in
`docs/registers/sp10-staff-uat.md` with the software version.

| # | Role (demo account) | Where | Do | What you should see |
|---|---|---|---|---|
| 1 | Buyer (`pilot-manager`) | ERP `/buying/` | Propose a supplier; try to approve it yourself; have the owner approve. Propose a purchase order for 12 of one product. | your own approval is refused; the owner's lands; the order shows "proposed" then "issued" with the commitment |
| 2 | Receiver (`pilot-manager`) | Warehouse phone | Receive the delivery by scanning the barcode; mark two damaged; tap "Delivery complete". Put away the good stock. | each scan "saved here" → "with the store computer" → "posted"; head office's goods receipt shows 10 sellable, 2 held |
| 3 | QC / checker (`pilot-manager` on a second screen, or the owner) | ERP `/goods-receipt/` | Decide the damaged line: return to supplier. Try as the receiver first. | the receiver's own decision is refused; the checker's is recorded once |
| 4 | Floor staff (`pilot-cashier`) + manager + back store | ERP `/indents/` and the warehouse phone | Raise an indent for the shelf; manager approves; back store issues by scanning bin and item; the floor counts it in. | requested / approved / issued (in transit) / received shown separately; the shelf stock appears only after the floor receipt |
| 5 | Cashier (`pilot-cashier`) | Till | Sign in with staff ID and till PIN (try a wrong PIN first); take the float; scan and sell; pull the network cable and sell again; reconnect. | the wrong PIN signs nobody in; both sales complete; the unsent counter rises then falls; stock at head office falls by two |
| 6 | Cashier + manager | Till | Return one item with the receipt (the manager approves with their own badge and till PIN; first let the cashier try to approve it herself); try a return without a receipt; an exchange. | the cashier's own approval says Not approved; with the manager's PIN the refund settles; stock back; the no-receipt and exchange flows follow the prompts |
| 7 | Cashier + cash office (`pilot-accountant`) | Till, ERP `/cash-office/` | Bank a pickup; close the till blind; sign off the over/short. | the count sheet shows no expected figure; the cash office sees the chain |
| 8 | Picker (`pilot-manager`) | Picker phone | Scan the bin, scan the item, confirm; flag a quality fail; pack the crate. | each line listed with its state; head office's wave shows the lines and the pack with no flags |
| 9 | Driver (`pilot-manager`) | Driver phone | Deliver one stop with proof and cash; fail the other back to the store; end of shift: count and hand over. | seven items listed "with the store computer"; the order's journey at head office matches |
| 10 | Accountant (`pilot-accountant`) | ERP `/finance/`, `/day-book/` | Post the payables and the day book. | every journal balances; the ledger agrees with the supplier register |
| 11 | Owner (`pilot-owner`) | Owner app on the store PC (`/owner/`) | Read the day. | "Sales today" equals what the till rang |

Cross-cutting, once per person: the DEMO banner is visible; a refused action says why; English and Tamil both render.

---

## 8. Recording (PREPARED)

- Every session: `docs/registers/sp10-staff-uat.md` — who, device, software version (box commit from `/opt/sre/releases.log`,
  store PC commit from `git rev-parse HEAD`), step results, defects. **A green pipeline and a passing smoke never fill a
  row there.**
- The smoke report files (`/opt/sre/smoke-<date>.json`) are the machine column; paste their contents into the pull
  request that records the session.

## 9. Known limitations of this practice environment

- The warehouse pack section's `ordered[].quantityMinor` is shown by the handheld as WHOLE UNITS, while the receiving
  service's quantities are in thousandths (the seeded receipt's `100_000` = 100 units). The DF-2 builder writes whole
  units for the handheld, as the hand-written file did. DF-3 must settle ONE scale for every pack section (found 4 Oct 2026).

- The demo box is still on the 28 September release until §2 is done; this document is written for the release at `0bf098a` (PR #671) or later.
- The ERP screens have no interactive staff sign-in on a store PC of their own: they run as the person the front door signed in (OB-16). Opened directly on the store PC, a screen names nobody and saves nothing (the store setup no longer names a person per screen — PA-06 3b).
  The till authenticates the cashier with a staff ID and till PIN the store PC verifies (ADR-0020, closes
  GAP-POS-LOGIN-01); a manager's approval at the till is the manager's own PIN, checked by the store PC, for that one
  refund (ADR-0021) — so `pilot-manager` needs a till PIN on the store PC too. Reopening a closed day takes the
  approver's own till PIN at the store computer (2b-vi-c-4), so whoever approves reopens (`pilot-owner` or the
  accountant) needs a till PIN on the box as well; on the internet copy the person reopening needs none.
- The store computer signs in to head office as `pilot-store-edge`, a machine identity with the store computer role (OB-36 "A").
- Head office assigns waves and routes to phones since 3 Oct 2026 (HA-1: `POST /v1/fulfilment/waves/:waveId/assignment`, `POST /v1/delivery/routes/:routeId/assignment`; the box pulls the open ones). The pack file's `wave` / `route` sections below are the hand-written override and still work for a first practice session; the screen says which source it is holding. A head-office screen for assigning is not built yet — the two routes are called through the API (the seed assigns the demo's online order, §6.1).
- No TLS on the shop-network leg to the phones (OA-16: staff-only wifi is the control).
- Receipt printing, weighing scales and cash drawers are built but not attached (EX-09).
- The seed in `main` names the demo tenant with a label; the fixed-UUID fix lives on the box until §1 is merged.
