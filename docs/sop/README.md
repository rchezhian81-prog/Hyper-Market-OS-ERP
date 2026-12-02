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
