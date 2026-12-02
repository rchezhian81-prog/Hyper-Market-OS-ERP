# `docs/sop/`

Standard operating procedures written for staff who are not computer users: one printable page each, in English and
Tamil. Every sheet below exists in both languages, with the same numbered steps
(`tests/guardrails/the-owner-guide-and-sheets-hold-together.test.ts`).

| Id | Sheet | English | Tamil | Source |
|---|---|---|---|---|
| SOP-01 | The PC is down or the new till has stopped: old till only | `sop-01-pc-down.en.md` | `sop-01-pc-down.ta.md` | OB-255 |
| SOP-02 | Mirror keying for the pilot department | `sop-02-mirror-keying.en.md` | `sop-02-mirror-keying.ta.md` | OB-248, OB-252, OB-256, OB-258, OB-264, OB-266 |
| SOP-03 | The owner's evening check (parallel-run day) | `sop-03-owner-evening-check.en.md` | `sop-03-owner-evening-check.ta.md` | OB-254, MG-10, OB-259, OB-256, OB-264, OB-265 |
| SOP-04 | When a cashier forgets their PIN | `sop-04-forgotten-pin.en.md` | `sop-04-forgotten-pin.ta.md` | hard rule 4, ADR-0020 |
| SOP-05 | Cashier guide, part 1: signing in, opening the till and selling | `sop-05-cashier-till.en.md` | `sop-05-cashier-till.ta.md` | owner, 2 Dec 2026 (user guide per role) |
| SOP-06 | Cashier guide, part 2: refunds, cash, closing the till, your own screens, when something goes wrong | `sop-06-cashier-refunds-close.en.md` | `sop-06-cashier-refunds-close.ta.md` | owner, 2 Dec 2026 (user guide per role) |
| SOP-07 | Store manager guide, part 1: signing in and the daily work | `sop-07-manager-daily.en.md` | `sop-07-manager-daily.ta.md` | owner, 2 Dec 2026 (user guide per role) |
| SOP-08 | Store manager guide, part 2: the other screens — products, buying, stock, floor, customers, orders | `sop-08-manager-more-shop.en.md` | `sop-08-manager-more-shop.ta.md` | owner, 2 Dec 2026 (user guide per role) |
| SOP-09 | Store manager guide, part 3: the other screens — fresh food, accounts, staff, checks, reports, setup, devices | `sop-09-manager-more-office.en.md` | `sop-09-manager-more-office.ta.md` | owner, 2 Dec 2026 (user guide per role) |
| SOP-10 | User guide — stock room, part 1: signing in and receiving goods (Receiver / QC, Warehouse user) | `sop-10-stock-room-receiving.en.md` | `sop-10-stock-room-receiving.ta.md` | OB-622, OB-623, owner 2 Dec 2026 |
| SOP-11 | User guide — stock room, part 2: put away, pick, issue, transfers, counts, stock ledger (Warehouse user, Receiver / QC) | `sop-11-stock-room-moving-and-counting.en.md` | `sop-11-stock-room-moving-and-counting.ta.md` | OB-622, OB-623, owner 2 Dec 2026 |
| SOP-12 | User guide — buying: requisitions, quotes, orders, suppliers, budget (Purchase user, Purchase approver) | `sop-12-buying.en.md` | `sop-12-buying.ta.md` | OB-622, owner 2 Dec 2026 |
| SOP-13 | User guide — the picker handheld | `sop-13-picker.en.md` | `sop-13-picker.ta.md` | OB-571, owner 2 Dec 2026 |
| SOP-14 | User guide — the delivery driver's phone | `sop-14-delivery-driver.en.md` | `sop-14-delivery-driver.ta.md` | OB-571, owner 2 Dec 2026 |
| SOP-15 | The accountant and the chartered accountant: user guide | `sop-15-accountant-guide.en.md` | `sop-15-accountant-guide.ta.md` | owner, 2 Dec 2026 (user guide per role) |
| SOP-16 | The owner: user guide, part 1 — signing in and the daily work | `sop-16-owner-guide-daily.en.md` | `sop-16-owner-guide-daily.ta.md` | owner, 2 Dec 2026 (user guide per role) |
| SOP-17 | The owner: user guide, part 2 — the shop's screens | `sop-17-owner-guide-shop-screens.en.md` | `sop-17-owner-guide-shop-screens.ta.md` | owner, 2 Dec 2026 (user guide per role) |
| SOP-18 | The owner: user guide, part 3 — money, staff, checks, set-up and systems | `sop-18-owner-guide-office-screens.en.md` | `sop-18-owner-guide-office-screens.ta.md` | owner, 2 Dec 2026 (user guide per role) |
| SOP-19 | The platform administrator and the security reviewer: what each may do | `sop-19-it-and-security-roles.en.md` | `sop-19-it-and-security-roles.ta.md` | owner, 2 Dec 2026 (user guide per role) |

**Status, 20 Oct 2026:** written, not yet used in the store. **The pilot prints the English sheets (OB-261).** The Tamil
sheets are kept, each marked at its top "not yet checked by a Tamil reader"; they are read by a Tamil-speaking member of
staff before the pilot grows beyond the first department. SOP-02 has the real "Paid on old system" steps, the old bill
number step and the refund and exchange steps (OB-256, OB-258, OB-264, OB-266); no placeholder is left in any sheet
(`tests/guardrails/the-owner-guide-and-sheets-hold-together.test.ts` fails on one). SOP-03 needs the parallel-run terms
written once (`store-computer parallel-policy`, owner guide Part 23).

The owner's set-up and daily routine are in `docs/runbooks/store-computer-owner-guide-windows.md` (Parts 12–30).

**How to run the system, and which guide covers what (2 Dec 2026).** The sheets above say how each role uses its
screens. How to **run** the system — the store PC, a normal day and month, no internet, the PC down, updates, backups,
staff and PINs, handhelds, devices, remote access, the side-by-side run with Bpal, incidents and recalls, who to call —
is the operations guide, `docs/guides/operations-guide.md`. Which sheet explains each screen and each requirement (and
which requirement is not in use yet, or not explained yet) is `docs/guides/coverage.md`, kept true by
`tests/guardrails/every-screen-has-a-guide.test.ts`.
