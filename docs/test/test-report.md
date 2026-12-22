# Test report

Product: Hanoi Artisan Bridge. Version tested automatically: `main` after #450 (22 December 2026). Report date: 22 December 2026.
Test plan: [test-plan.md](test-plan.md).

## 1. Summary

| What | Result |
|---|---|
| Automated tests on GitHub (Windows and macOS) | 4,863 passed, 0 failed, 227 skipped, on each system |
| AI conversation checks | 127 of 127 pass on our catalogue copy; 121 of 127 on the sample data |
| Manual cases, AI Tour Matching, earlier round | 72 cases: all pass after fixes; 22 failed at first |
| Manual cases, AI Tour Matching, 18 December | 43 cases: all pass after fixes; 7 failed at first |
| Manual cases, workshop and agency | 20 cases: 19 passed, 1 failed |
| Manual cases, cross-test of 20 December | 119 cases, 117 run: 97 passed, 18 failed, 2 blocked. Of the 18 failed cases, 16 are fixed and 2 partly fixed on `main` ([section 6](#6-cross-test-of-20-december)) |
| Retest on the live site, 22 December | 38 items (25 cases and 13 bug-log entries): 38 passed, 0 failed ([section 6](#retest-of-22-december)) |
| Bug log | 58 entries, all fixed (15 of them passed on the retest of 22 December) |
| Acceptance criteria in the specification | 35, each with an automated test |

This report lists only manual cases that were run. Where a date, a tester or a total was not recorded, it says so.

## 2. Automated tests

Run on every pull request and on `main`: sample-data check, all tests, type check and production build.
[CI run on `main`](https://github.com/JustACertainBlue/dbiz3-team-g/actions/runs/51106018986) (`c1908cbf`, after #450): 599 test files passed, 36 skipped.
The skipped tests need a database or an external service and are started separately. Their results are not part of this report.

To run them yourself: `npm ci`, `python data/scripts/validate_seed.py`, `npm test`, `npm run lint`.

The [AI conversation checks](ai-matching-contract.md) replay 127 fixed conversations with a simulated AI, so they test our own logic,
not the quality of a live AI model. The catalogue copy is kept on team machines and is not in the repository. On the sample data, the
accepted result is 121; `MANUAL-01`, `VN-07`, `M6-01`, `V4`, `V5` and `V8` do not pass.

## 3. Acceptance criteria and their tests

The criteria are in section 3 of each [module specification](../spec/specs/). Paths are under `tests/`.

| Criterion | What must be true | Test |
|---|---|---|
| AC-ADM-SCOPE | A commune admin sees only their own village | `adm/integration/dashboard-scope.test.ts` |
| AC-ADM-PAIR | Ten bookings by one agency and workshop count as one pair | `adm/unit/collaboration-metrics.test.ts` |
| AC-AIT-ORDER | The request is read before results are ranked | `unit/clarification.test.ts` |
| AC-AIT-FAIL | Matching still works from rules when the AI fails | `integration/ait-manual-sheet-1812.test.ts` |
| AC-AIT-CLARIFY | A missing group size is asked for | `unit/clarification.test.ts` |
| AC-AUT-OTP | A wrong or expired code creates no account | `integration/aut-registration-flow.test.ts` |
| AC-AUT-SESSION | A disabled account is refused on its next request | `contract/auth-session-modules.test.ts` |
| AC-AUT-PERSONAL | A member can edit their own details, not their role | `unit/account-service.test.ts` |
| AC-AUT-ROUTING | A temporary password must be changed first | `integration/aut-lifecycle.test.ts` |
| AC-BKG-HOLD | A valid booking is held for 72 hours | `unit/bkg-create-booking.test.ts` |
| AC-BKG-HOLD-SHORT | A hold ends 24 hours before the start at the latest; a start in 24 hours or less is refused | `unit/h27-hold-before-start.test.ts` |
| AC-BKG-HOLD-MOVE | Moving a held booking earlier shortens the hold | `unit/h27-hold-before-start.test.ts` |
| AC-BKG-HOLD-LATER | Moving a held booking later does not extend the hold | `unit/h27-hold-before-start.test.ts` |
| AC-BKG-HOLD-MOVE-SHORT | A held booking cannot move to a start in 24 hours or less | `unit/h27-hold-before-start.test.ts` |
| AC-BKG-CANCEL-AGENCY | An agency cancellation refunds the percentage in the agreed policy | `unit/bkg-cancellation-refund-workflow.test.ts` |
| AC-BKG-CANCEL-LATE | After the last deadline the refund is 0% | `unit/bkg-cancellation-refund-workflow.test.ts` |
| AC-BKG-CANCEL-PROVIDER | A workshop cancellation refunds 100% | `unit/bkg-cancellation-refund-workflow.test.ts` |
| AC-BKG-REFUND | The workshop confirms the refund was sent, the agency confirms it arrived | `unit/bkg-cancellation-refund-workflow.test.ts` |
| AC-BKG-RACE | Two requests for one slot give one booking | `unit/bkg-create-race.test.ts` |
| AC-BKG-EXPIRY | Confirming and expiring at once has one outcome | `unit/bkg-expire-holds.test.ts` |
| AC-BKG-HOURS | No opening hours means no availability | `unit/bkg-operating-hours.test.ts` |
| AC-BKG-COMPLETE | A tour is completed only under the arrival rule | `unit/bkg-change-status.test.ts` |
| AC-EXP-GUEST | A guest sees no group price, contact or AI menu; the "from" price per guest is public by team decision ([deviation 4](../build/ui-v3-spec-deviations.md)) | `unit/explore-details.test.ts`, `unit/guest-landing.test.ts` |
| AC-EXP-QUOTE | A second quote request reuses the first | `unit/explore-handoff.test.ts` |
| AC-EXP-REQUEST-SOON | A booking request for a start in 24 hours or less is refused | `unit/h28-request-cutoff.test.ts` |
| AC-EXP-CONSENT | No tracking without consent | `unit/explore-runtime.test.ts` |
| AC-EXP-VERSION | New ranking settings go live only after all checks | `unit/explore-learning.test.ts` |
| AC-IAC-PAIR | One active chat per agency and workshop | `unit/iac-open-chat.test.ts` |
| AC-IAC-NAV | Leaving the page does not close a chat | `unit/iac-close-after.test.ts` |
| AC-IAC-CLOSED | A closed chat stays unchanged; a new one opens | `unit/iac-close-after.test.ts` |
| AC-IAC-FILE | Five valid files are accepted, a bad batch is refused | `unit/iac-attach-validate.test.ts` |
| AC-PRF-DRAFT | An incomplete profile stays a draft | `prf/unit/provider-service.test.ts` |
| AC-PRF-REVISION | The approved profile stays public during a review | `contract/prf-exp-catalog.test.ts` |
| AC-PRF-TERMS | An experience stays editable while a booking is active; each booking keeps its own terms | `prf/unit/experience-service.test.ts` |
| AC-PRF-DELETE | Past bookings archive, active bookings block deletion | `prf/unit/experience-service.test.ts` |

A wider check of each business rule was done on 5 November: [business-rule audit](../build/g3-br-audit.md) and
[account rules](../build/aut-br-test-map.md). It has not been repeated since.

## 4. Manual tests: AI Tour Matching

### 4.1 Earlier round

Cases with steps and results: [ai-tour-matching-cases.csv](manual/ai-tour-matching-cases.csv). The sheet does not record the test
date, tester or version.

| Group | Passed first time | Failed first time |
|---|---|---|
| 1. Access | 1 | 0 |
| 2. Entering a request | 3 | 4 |
| 3. Strict limits (budget, size, date) | 6 | 1 |
| 4. Wishes in free text | 3 | 4 |
| 5. Changing the request | 5 | 1 |
| 6. Showing results | 9 | 1 |
| 7. More suggestions | 1 | 4 |
| 8. No result or missing data | 3 | 3 |
| 9. Unusual input and security | 5 | 4 |
| 10. Chat screen | 8 | 0 |
| 11. Speed | 2 | 0 |
| 12. Links to chat, calendar and quote | 4 | 0 |
| **Total** | **50** | **22** |

#### Cases that failed at first

Nguyễn Thị Minh Thư confirmed on 19 December 2026 that all 22 were fixed and pass on retest. The retest date was not recorded. The last column shows
which behaviours also have an automated test.

| Case | What went wrong | Automated test on the current version |
|---|---|---|
| INP-03 | Unrelated crafts and repeated results | Repeats only: `ait-budget-and-suggestions` |
| INP-05 | Text without accents gave a different result | Yes: conversation `MANUAL-06` |
| INP-06 | "lam gôm" was not understood | Yes: conversation `MANUAL-07` |
| INP-07 | English request; no detail recorded | No |
| HARD-05 | No minimum group size in the data | Not applicable: the data has only a maximum |
| SOFT-02 | Reason ignores "little movement" | Choice of results only: conversation `V2` |
| SOFT-03 | Reason ignores children; repeated results | Reading of the request only: conversation `PARSE-infer-01` |
| SOFT-05 | Two crafts came in two messages | Yes: `ait121-additional-suggestions` |
| SOFT-06 | Unknown craft still showed older cards | Reply and options only: `ait-manual-sheet-1812` |
| CHG-04 | "Nearest to the centre" made no difference | Yes: `ait-budget-and-suggestions` |
| RES-07 | Vague answer about lunch | No |
| MORE-01 | No more suggestions once the request is complete | Yes: `ait-budget-and-suggestions` |
| MORE-02 | Choosing a suggestion sent a long technical message | Yes: `ait121-additional-suggestions` |
| MORE-03 | Suggestions had no other crafts to discover | Yes: `ait-budget-and-suggestions` |
| MORE-05 | Text only, no card | Yes: `ait-budget-and-suggestions` |
| FB-03 | Did not say the village is not in the system | No: the test covers the previous AI logic only |
| FB-05 | Wrong answer to a parking question | No: the test covers the previous AI logic only |
| FB-06 | Loaded forever when the AI failed | Yes: the two timeout conversations |
| ROB-03 | Request with HTML was refused | Yes: conversation `MANUAL-09` |
| ROB-06 | "Một triệu rưỡi" was not understood | Yes on our catalogue copy: conversation `MANUAL-01` |
| ROB-07 | "Next weekend" and "next month" not understood | Yes: conversations `MANUAL-02`, `MANUAL-03` |
| ROB-08 | Contradictory request answered at random | No: the test covers the previous AI logic only |

### 4.2 Round of 18 December

Cases with steps and results: [ai-tour-matching-v2-cases.csv](manual/ai-tour-matching-v2-cases.csv). Sheet owner: Nguyễn Thị Minh Thư. The workbook is dated
18 December 2026 and covers the current AI logic.

| Group | Passed first time | Failed first time |
|---|---|---|
| Access | 3 | 0 |
| Entering a request | 7 | 2 |
| Follow-up questions | 3 | 0 |
| Vague wishes | 3 | 2 |
| Filtering and ranking | 6 | 0 |
| Changing the request | 4 | 0 |
| No result | 1 | 1 |
| Request and chat | 4 | 0 |
| Errors and stability | 3 | 1 |
| Layout | 2 | 0 |
| Learning preferences | 0 | 1 |
| **Total** | **36** | **7** |

#### Cases that failed at first

Nguyễn Thị Minh Thư confirmed on 19 December 2026 that all 7 were fixed and pass on retest. The retest date was not recorded. Six also have an automated
test in `tests/integration/ait-manual-sheet-1812.test.ts`; those tests run without a live AI model.

| Case | What went wrong | Automated test |
|---|---|---|
| TC-UI-09 | Pottery outside Bát Tràng: said no workshop fits, although the tester found pottery in another village | Yes |
| TC-UI-11 | Lunch in the Old Quarter: correct in a new chat, but no workshop found when asked in an ongoing chat | Yes |
| TC-UI-19 | "Vì sao hợp" ignored the wish to take photos | Yes |
| TC-UI-20 | Group of 45: repeated text and unrelated date and distance suggestions | Yes |
| TC-UI-32 | Unknown craft (lanterns): listed every craft instead of options to tap | Yes |
| TC-UI-38 | With the network off, results were still returned | No |
| TC-UI-44 | "Rẻ" in a new chat returned an empty activity list | Yes |

The workbook also records three runs of the 127 fixed conversations: 127 of 127 passed with a simulated AI and 127 of 127 with the AI turned off.
With the live AI (17 December), 124 of the 125 that were run passed. The other one, `PARSE-infer-11`, was fixed afterwards and has a unit test, but no live
rerun is recorded.

## 5. Manual tests: workshop and agency

Cases with steps and results: [provider-agency-cases.csv](manual/provider-agency-cases.csv). The sheet does not record the test date, tester or version.

| Group | Passed | Failed |
|---|---|---|
| 1. Access | 2 | 0 |
| 2. Finding and contacting a workshop | 8 | 0 |
| 3. Messages in both directions | 9 | 1 |
| **Total** | **19** | **1** |

The failed case is MSG-08: choosing a second file in chat replaces the first, so files picked one at a time cannot be sent together.
It was fixed on `main` by [#423](https://github.com/JustACertainBlue/dbiz3-team-g/pull/423) on 22 December 2026 and passed on the retest of 22 December 2026 (case PQ-07, step 2, [section 6](#retest-of-22-december)).

## 6. Cross-test of 20 December

The team tested the [live site](https://hanoi-artisan-bridge.onrender.com) on 20 December 2026. The workbook has one tab per tester,
with parts mainly built by other members. Two pairs played the two sides: Nguyễn Thị Minh Thư (agency) with Vũ Minh Thư (workshop), and
Vũ Khánh Linh (agency) with Đào Trúc Linh (workshop). Test data carried the label "[TEST 20/12]"; no real personal data was used and no money was sent.

| Tested by | Area | Mainly built by | Cases | Run | Passed | Failed | Blocked | Not run |
|---|---|---|---|---|---|---|---|---|
| Nguyễn Thị Minh Thư | Explore, search, permissions | Vũ Minh Thư, Vũ Khánh Linh, Đào Trúc Linh, Vũ Việt Hoàng | 21 | 21 | 17 | 4 | 0 | 0 |
| Vũ Minh Thư | Booking, payment, workshop overview, login and account | Nguyễn Thị Minh Thư, Vũ Khánh Linh, Đào Trúc Linh, Vũ Việt Hoàng | 29 | 29 | 27 | 2 | 0 | 0 |
| Vũ Khánh Linh | Cancellation, refund, agency calendar, account creation | Vũ Minh Thư, Đào Trúc Linh, Nguyễn Thị Minh Thư | 16 | 15 | 14 | 0 | 1 | 1 |
| Đào Trúc Linh | Workshop profile, messages, booking history, administration | Nguyễn Thị Minh Thư, Vũ Minh Thư, Vũ Khánh Linh, Vũ Việt Hoàng | 28 | 28 | 23 | 4 | 1 | 0 |
| Vũ Việt Hoàng | AI Tour Matching | Nguyễn Thị Minh Thư | 25 | 24 | 16 | 8 | 0 | 1 |
| **Total** | | | **119** | **117** | **97** | **18** | **2** | **2** |

"Run" includes the blocked cases. Cases with steps and results: [cross-test-2026-12-20-cases.csv](manual/cross-test-2026-12-20-cases.csv). Screenshots are not
included. The cases of the Vũ Việt Hoàng tab were run on the live site by Claude, with Vũ Việt Hoàng's agency account; Vũ Việt Hoàng reviewed the results
(Vũ Việt Hoàng's form, 22 December 2026). The Vũ Minh Thư and Đào Trúc Linh tabs have no test dates. The dates in the Vũ Khánh Linh tab were an automatic series (20 December to 4 January), so the CSV leaves
them out. According to the workbook, 71 of the 86 functions had a manual case; the other 15 are covered by automated tests only.

### Failed cases

All 18 passed on the [retest of 22 December](#retest-of-22-december).

Causes and fixes: [fix record](../build/audit-test-cheo-2012.md).

| Case | What went wrong | Result | Pull request | Automated test |
|---|---|---|---|---|
| AI-04 | Budget "150.000đ" was not read; one card showed an empty picture | Partly fixed: "150.000đ" written without a space is read, and every card over the budget is labelled. The empty picture is not fixed in code. Passed on the retest | [#416](https://github.com/JustACertainBlue/dbiz3-team-g/pull/416) | `integration/ait-manual-sheet-2012` |
| AI-06 | A past date was accepted | Fixed | [#416](https://github.com/JustACertainBlue/dbiz3-team-g/pull/416) | `integration/ait-manual-sheet-2012` |
| AI-10 | An unknown village silently became Bát Tràng | Fixed | [#416](https://github.com/JustACertainBlue/dbiz3-team-g/pull/416) | `integration/ait-manual-sheet-2012` |
| AI-12 | "Gợi ý thêm" always answered that the AI was interrupted | Fixed | [#416](https://github.com/JustACertainBlue/dbiz3-team-g/pull/416) | `integration/ait-manual-sheet-2012` |
| AI-13 | A parking question got an unrelated answer | Fixed | [#416](https://github.com/JustACertainBlue/dbiz3-team-g/pull/416) | `integration/ait-manual-sheet-2012` |
| AI-14 | A very low budget with a premium wish was not pointed out | Fixed | [#416](https://github.com/JustACertainBlue/dbiz3-team-g/pull/416) | `integration/ait-manual-sheet-2012` |
| AI-17 | Chat and quote from a card lost the group size and date | Partly fixed: the message now has the group size, date and budget. It is still sent at once, as spec-IAC §10 #7 and #18 say | [#416](https://github.com/JustACertainBlue/dbiz3-team-g/pull/416), [#333](https://github.com/JustACertainBlue/dbiz3-team-g/pull/333) | `integration/ait-manual-sheet-2012` |
| AI-22 | The reason ignored the wish for photos | Fixed | [#416](https://github.com/JustACertainBlue/dbiz3-team-g/pull/416) | `integration/ait-manual-sheet-2012` |
| EX-01 | Experience form: discount box, error codes, photos, order of the list, delete | Fixed | [#418](https://github.com/JustACertainBlue/dbiz3-team-g/pull/418) | `unit/test-cheo-2012-regressions` |
| EX-07 | A weekday closed and opened again had no slots | Fixed | [#418](https://github.com/JustACertainBlue/dbiz3-team-g/pull/418) | `integration/test-cheo-2012-flows` |
| EX-14 | After login the agency did not return to the experience | Fixed | [#418](https://github.com/JustACertainBlue/dbiz3-team-g/pull/418) | `integration/test-cheo-2012-flows` |
| EX-21 | Phone chat: the keyboard hid the input | Fixed in the styles; passed on the retest (phone not recorded) | [#418](https://github.com/JustACertainBlue/dbiz3-team-g/pull/418) | `unit/test-cheo-2012-mobile-layout` |
| BK-01 | A booking request appeared only after a reload | Fixed; it shows within about 15 seconds | [#418](https://github.com/JustACertainBlue/dbiz3-team-g/pull/418), [#419](https://github.com/JustACertainBlue/dbiz3-team-g/pull/419) | `unit/test-cheo-2012-r3` |
| BK-16 | Booking history scrolled sideways on phones | Fixed in the styles; passed on the retest (phone not recorded) | [#418](https://github.com/JustACertainBlue/dbiz3-team-g/pull/418) | `unit/test-cheo-2012-mobile-layout` |
| PQ-04 | A new booking gave no sign on the Messages icon | Fixed | [#420](https://github.com/JustACertainBlue/dbiz3-team-g/pull/420) | `unit/test-cheo-2012-r4` |
| PQ-08 | The workshop did not see the UBND comment; UBND did not see which fields changed | Fixed | [#420](https://github.com/JustACertainBlue/dbiz3-team-g/pull/420) | `integration/test-cheo-2012-r4-flows` |
| PQ-09 | An agency that changed its tax code was missing from "Hồ sơ cần bạn xem" | Fixed | [#420](https://github.com/JustACertainBlue/dbiz3-team-g/pull/420) | `integration/test-cheo-2012-r4-flows` |
| PQ-12 | The unread number on the Messages icon moved only after a click | Fixed | [#420](https://github.com/JustACertainBlue/dbiz3-team-g/pull/420) | `unit/test-cheo-2012-r4` |

BK-25 was first marked as failed. The tester had typed the address wrong and changed it to passed, so it is not one of the 18.

### Blocked and not run

| Case | State on 20 December | Why | What was done |
|---|---|---|---|
| HC-11 | Blocked | Past days in the agency calendar were not dimmed, so the step could not be checked | Fixed in [#419](https://github.com/JustACertainBlue/dbiz3-team-g/pull/419) (`unit/test-cheo-2012-r3`); passed on the retest |
| PQ-28 | Blocked | The order of workshops before and after the actions was not written down, so nothing could be compared | No code change; passed on the retest |
| HC-16 | Not run | Cleaning up the test accounts comes after the test | Passed on the retest, run last |
| AI-25 | Not run | AI Tour Matching on a phone | Passed on the retest on an Android phone (Chrome); passed on an iPhone on 22 December (confirmed by Nguyễn Thị Minh Thư) |

On 20 December AI-25 was tried only in a browser with a simulated phone screen; the retest used a real Android phone, and Nguyễn Thị Minh Thư then ran it on an iPhone.

### Passed cases to run again

| Case | Why | Retest of 22 December |
|---|---|
| PQ-07 | Recorded as passed, but its second step (files picked one at a time) is defect MSG-08, and the code on `main` still replaces the earlier file | Passed (step 2 was the focus) |
| PQ-18, PQ-19 | The admin overview was rebuilt after the test, in [#421](https://github.com/JustACertainBlue/dbiz3-team-g/pull/421) | Both passed |

### Retest of 22 December

On 22 December 2026 the team ran again, on the live site, every case above that had failed, was blocked or was not run, the three passed cases
to run again, and the 13 bug-log entries that had a merged change but were not marked as fixed. Each tab was given to the person who had found
the problem. All 38 items passed. Cases with steps and results: [retest-2026-12-22-cases.csv](manual/retest-2026-12-22-cases.csv).

| Tab | Cases | Bug-log rows | Passed | Failed | Blocked |
|---|---|---|---|---|---|
| Nguyễn Thị Minh Thư | EX-01, EX-07, EX-14, EX-21 | 4, 25, 26, 30, 31, 59 | 10 | 0 | 0 |
| Vũ Minh Thư | BK-01, BK-16 | 38, 58 | 4 | 0 | 0 |
| Vũ Khánh Linh | HC-11, HC-16 | – | 2 | 0 | 0 |
| Đào Trúc Linh | PQ-04, PQ-07, PQ-08, PQ-09, PQ-12, PQ-18, PQ-19, PQ-28 | 24, 44, 46, 54 | 12 | 0 | 0 |
| Vũ Việt Hoàng | AI-04, AI-06, AI-10, AI-12, AI-13, AI-14, AI-17, AI-22, AI-25 | 19 | 10 | 0 | 0 |
| **Total** | **25** | **13** | **38** | **0** | **0** |

The workbook records only the status for most items: only HC-11 has a test date (22 December 2026), and only AI-25 names the device
(Android, Chrome). The phone cases EX-21 and BK-16 passed, but the workbook does not say which phones were used. Screenshots are not included.
For AI-17 the message to the workshop is still sent at once, as the spec says (spec-IAC §10 #7 and #18); the retest checked only that it carries
the group size and the date.

## 7. Bug log from testing on the live site

Members used the live site, logged problems and assigned a person to fix them. The log has no dates. The dates below are the merge dates
of the pull requests that match each entry, matched afterwards from their descriptions. "Status" is copied from the log, except "Fixed (retest)" for the 13 entries that passed on the retest of 22 December.
"Found by" was empty for 28 entries; Nguyễn Thị Minh Thư named the finder of rows 18, 20, 21, 27, 39, 45, 47, 48, 49, 51, 52, 53 and 55 on 22 December 2026.

| Status in the log | Entries | With a matching pull request |
|---|---|---|
| Fixed | 43 | 37 |
| Fixed (retest) | 15 | 15 |

Of the 15 entries that had a merged change but were not marked as fixed, 13 passed on the retest of 22 December. Rows 50 and 57 are the same
problems as cases BK-01 and PQ-07, which also passed. Nguyễn Thị Minh Thư confirmed on 22 December 2026 that rows 22, 23, 40, 42 and 56 are fixed; no pull request or retest is recorded for them.

| Row | Problem or request | Found by | Assigned to | Status | Pull request, merged | Note |
|---|---|---|---|---|---|---|
| 2 | Images missing on village, workshop and experience cards and pages | Nguyễn Thị Minh Thư | Vũ Khánh Linh | Fixed | [#291](https://github.com/JustACertainBlue/dbiz3-team-g/pull/291), 2026-11-25<br>[#309](https://github.com/JustACertainBlue/dbiz3-team-g/pull/309), 2026-11-28<br>[#310](https://github.com/JustACertainBlue/dbiz3-team-g/pull/310), 2026-11-28 |  |
| 3 | AI matching: too much text, asks for everything before suggesting | Nguyễn Thị Minh Thư | Nguyễn Thị Minh Thư | Fixed | [#362](https://github.com/JustACertainBlue/dbiz3-team-g/pull/362), 2026-12-09<br>[#398](https://github.com/JustACertainBlue/dbiz3-team-g/pull/398), 2026-12-17 |  |
| 4 | Chat should use the full screen | Nguyễn Thị Minh Thư | Vũ Khánh Linh | Fixed (retest) | [#376](https://github.com/JustACertainBlue/dbiz3-team-g/pull/376), 2026-12-12 | Passed on the retest of 22 December (Nguyễn Thị Minh Thư tab) |
| 5 | Search "Gốm Bát Tràng" returns nothing although "Gốm" does | Vũ Minh Thư | Vũ Minh Thư | Fixed | [#364](https://github.com/JustACertainBlue/dbiz3-team-g/pull/364), 2026-12-09 |  |
| 6 | Extra "Xem lịch trống" buttons that do nothing | Nguyễn Thị Minh Thư | Vũ Minh Thư | Fixed | [#343](https://github.com/JustACertainBlue/dbiz3-team-g/pull/343), 2026-12-09 |  |
| 7 | Workshop profile shows "similar experiences" block meant for agencies | Vũ Khánh Linh | Vũ Khánh Linh | Fixed | [#322](https://github.com/JustACertainBlue/dbiz3-team-g/pull/322), 2026-11-30 |  |
| 8 | Past days can still be selected; unneeded "selected day" box on the overview | Vũ Khánh Linh | Vũ Khánh Linh | Fixed | [#319](https://github.com/JustACertainBlue/dbiz3-team-g/pull/319), 2026-11-30 |  |
| 9 | "See all experiences" shown for a workshop with one experience | Vũ Khánh Linh | Vũ Khánh Linh | Fixed | [#322](https://github.com/JustACertainBlue/dbiz3-team-g/pull/322), 2026-11-30 |  |
| 10 | Profile photos cannot be opened and repeat | Vũ Khánh Linh | Vũ Khánh Linh | Fixed | [#320](https://github.com/JustACertainBlue/dbiz3-team-g/pull/320), 2026-11-30 | PR adds the photo viewer; repeated photos not confirmed |
| 11 | Section bar stays fixed while scrolling the workshop profile | Vũ Khánh Linh | Vũ Khánh Linh | Fixed | [#320](https://github.com/JustACertainBlue/dbiz3-team-g/pull/320), 2026-11-30 |  |
| 12 | Highlight boxes too large and uneven | Vũ Khánh Linh | Vũ Khánh Linh | Fixed | [#320](https://github.com/JustACertainBlue/dbiz3-team-g/pull/320), 2026-11-30 |  |
| 13 | Overview: four unbalanced boxes, unneeded full-calendar button | Vũ Khánh Linh | Vũ Khánh Linh | Fixed | [#319](https://github.com/JustACertainBlue/dbiz3-team-g/pull/319), 2026-11-30 |  |
| 14 | Create booking: only one agency can be chosen, duplicate guest error, no discount field | Vũ Khánh Linh | Vũ Khánh Linh | Fixed | [#321](https://github.com/JustACertainBlue/dbiz3-team-g/pull/321), 2026-11-30<br>[#353](https://github.com/JustACertainBlue/dbiz3-team-g/pull/353), 2026-12-09 |  |
| 15 | Edit workshop profile: several layout problems | Vũ Khánh Linh | Vũ Khánh Linh | Fixed | [#341](https://github.com/JustACertainBlue/dbiz3-team-g/pull/341), 2026-12-08 |  |
| 16 | Workshop experience page: several layout problems | Vũ Khánh Linh | Vũ Khánh Linh | Fixed | [#322](https://github.com/JustACertainBlue/dbiz3-team-g/pull/322), 2026-11-30 |  |
| 17 | Edit experience: redesign requested | Vũ Khánh Linh | Vũ Khánh Linh | Fixed | [#342](https://github.com/JustACertainBlue/dbiz3-team-g/pull/342), 2026-12-08 |  |
| 18 | Message button on a booking opens the wrong workshop chat | Nguyễn Thị Minh Thư | Vũ Việt Hoàng | Fixed | [#332](https://github.com/JustACertainBlue/dbiz3-team-g/pull/332), 2026-12-09 |  |
| 19 | Registration promises an OTP although email is not configured | – | Vũ Việt Hoàng | Fixed (retest) | [#405](https://github.com/JustACertainBlue/dbiz3-team-g/pull/405), 2026-12-20<br>[#412](https://github.com/JustACertainBlue/dbiz3-team-g/pull/412), 2026-12-20 | Passed on the retest of 22 December (Vũ Việt Hoàng tab) |
| 20 | An invalid past date still shows availability | Nguyễn Thị Minh Thư | Vũ Minh Thư | Fixed | [#350](https://github.com/JustACertainBlue/dbiz3-team-g/pull/350), 2026-12-09 |  |
| 21 | AI neither asks for more information nor suggests | Vũ Minh Thư | Nguyễn Thị Minh Thư | Fixed | [#362](https://github.com/JustACertainBlue/dbiz3-team-g/pull/362), 2026-12-09<br>[#398](https://github.com/JustACertainBlue/dbiz3-team-g/pull/398), 2026-12-17 |  |
| 22 | Booking history shows 100đ and a separate agreed-price adjustment | – | – | Fixed | – | Confirmed by Nguyễn Thị Minh Thư on 22 December 2026; no matching pull request or retest recorded |
| 23 | The agreed-price adjustment is not understandable | – | – | Fixed | – | Confirmed by Nguyễn Thị Minh Thư on 22 December 2026; no matching pull request or retest recorded |
| 24 | Calendar: day 30 is bold without any booking | – | – | Fixed (retest) | [#380](https://github.com/JustACertainBlue/dbiz3-team-g/pull/380), 2026-12-13 | Passed on the retest of 22 December (Đào Trúc Linh tab) |
| 25 | Show a QR code on the payment screen | – | Đào Trúc Linh | Fixed (retest) | [#399](https://github.com/JustACertainBlue/dbiz3-team-g/pull/399), 2026-12-18 | Passed on the retest of 22 December (Nguyễn Thị Minh Thư tab) |
| 26 | After logging in as a workshop, Back returns to the agency account | – | – | Fixed (retest) | [#399](https://github.com/JustACertainBlue/dbiz3-team-g/pull/399), 2026-12-18 | Passed on the retest of 22 December (Nguyễn Thị Minh Thư tab) |
| 27 | Login accepts a workshop account when "agency" is selected | Nguyễn Thị Minh Thư | Vũ Khánh Linh | Fixed | [#358](https://github.com/JustACertainBlue/dbiz3-team-g/pull/358), 2026-12-09 | The role choice was removed |
| 28 | Changing date or guests reloads the whole page | Nguyễn Thị Minh Thư | Vũ Khánh Linh | Fixed | [#383](https://github.com/JustACertainBlue/dbiz3-team-g/pull/383), 2026-12-13 | Full-page skeleton removed |
| 29 | Keep the navigation bar visible when scrolling up | Nguyễn Thị Minh Thư | Vũ Minh Thư | Fixed | [#355](https://github.com/JustACertainBlue/dbiz3-team-g/pull/355), 2026-12-09<br>[#369](https://github.com/JustACertainBlue/dbiz3-team-g/pull/369), 2026-12-11 |  |
| 30 | Admin dashboard: uneven gaps between blocks | Nguyễn Thị Minh Thư | Nguyễn Thị Minh Thư | Fixed (retest) | [#401](https://github.com/JustACertainBlue/dbiz3-team-g/pull/401), 2026-12-19 | Passed on the retest of 22 December (Nguyễn Thị Minh Thư tab) |
| 31 | Admin dashboard: limit the date filter to 31 days | Nguyễn Thị Minh Thư | Nguyễn Thị Minh Thư | Fixed (retest) | [#401](https://github.com/JustACertainBlue/dbiz3-team-g/pull/401), 2026-12-19 | Passed on the retest of 22 December (Nguyễn Thị Minh Thư tab) |
| 32 | Remove the "back to booking history" link on the calendar | Nguyễn Thị Minh Thư | Nguyễn Thị Minh Thư | Fixed | [#399](https://github.com/JustACertainBlue/dbiz3-team-g/pull/399), 2026-12-18 |  |
| 33 | Wording fix (shown only in a screenshot) | Nguyễn Thị Minh Thư | Vũ Minh Thư | Fixed | – | No matching pull request identified |
| 34 | Keep the experience section tabs visible while scrolling | Vũ Minh Thư | Vũ Minh Thư | Fixed | [#388](https://github.com/JustACertainBlue/dbiz3-team-g/pull/388), 2026-12-13 |  |
| 35 | Agency calendar: greyed invalid days can still be clicked | Vũ Minh Thư | Vũ Minh Thư | Fixed | [#373](https://github.com/JustACertainBlue/dbiz3-team-g/pull/373), 2026-12-11 |  |
| 36 | Sticky navigation missing on some agency screens | Vũ Minh Thư | Vũ Minh Thư | Fixed | [#355](https://github.com/JustACertainBlue/dbiz3-team-g/pull/355), 2026-12-09<br>[#369](https://github.com/JustACertainBlue/dbiz3-team-g/pull/369), 2026-12-11 |  |
| 37 | "Find experiences" from the calendar loses the chosen date | Vũ Minh Thư | Vũ Minh Thư | Fixed | [#389](https://github.com/JustACertainBlue/dbiz3-team-g/pull/389), 2026-12-13 |  |
| 38 | Searching "gốm" also returns "đan" | Vũ Minh Thư | Vũ Minh Thư | Fixed (retest) | [#390](https://github.com/JustACertainBlue/dbiz3-team-g/pull/390), 2026-12-13 | Passed on the retest of 22 December (Vũ Minh Thư tab) |
| 39 | Chat still shows messages tagged as demo | Vũ Việt Hoàng | – | Fixed | [#365](https://github.com/JustACertainBlue/dbiz3-team-g/pull/365), 2026-12-09 |  |
| 40 | No description, screenshot only | – | – | Fixed | – | Confirmed by Nguyễn Thị Minh Thư on 22 December 2026; no matching pull request or retest recorded |
| 41 | Going back after logout shows a logout box instead of Explore | Nguyễn Thị Minh Thư | Nguyễn Thị Minh Thư | Fixed | [#399](https://github.com/JustACertainBlue/dbiz3-team-g/pull/399), 2026-12-18 |  |
| 42 | Edit workshop profile asks for data again; saving is slow | Đào Trúc Linh | – | Fixed | – | Confirmed by Nguyễn Thị Minh Thư on 22 December 2026; no matching pull request or retest recorded |
| 43 | Use Vietnamese date format and the same wording in every search bar | Nguyễn Thị Minh Thư | Vũ Minh Thư | Fixed | [#370](https://github.com/JustACertainBlue/dbiz3-team-g/pull/370), 2026-12-11<br>[#371](https://github.com/JustACertainBlue/dbiz3-team-g/pull/371), 2026-12-11<br>[#397](https://github.com/JustACertainBlue/dbiz3-team-g/pull/397), 2026-12-17 | Dates confirmed in the PRs; wording not confirmed |
| 44 | Calendar: remove the selected-day legend, colour days by priority | – | Đào Trúc Linh | Fixed (retest) | [#380](https://github.com/JustACertainBlue/dbiz3-team-g/pull/380), 2026-12-13<br>[#381](https://github.com/JustACertainBlue/dbiz3-team-g/pull/381), 2026-12-13 | Passed on the retest of 22 December (Đào Trúc Linh tab) |
| 45 | Link the workshop name; add "Làng" before village names | Đào Trúc Linh | Nguyễn Thị Minh Thư | Fixed | [#367](https://github.com/JustACertainBlue/dbiz3-team-g/pull/367), 2026-12-10 | PR covers the link; "Làng" prefix not confirmed |
| 46 | Overview: remove "view workshop profile", same calendar layout as agency | – | Đào Trúc Linh | Fixed (retest) | [#381](https://github.com/JustACertainBlue/dbiz3-team-g/pull/381), 2026-12-13<br>[#386](https://github.com/JustACertainBlue/dbiz3-team-g/pull/386), 2026-12-13 | Passed on the retest of 22 December (Đào Trúc Linh tab) |
| 47 | Move the Preview button next to Edit | Đào Trúc Linh | Vũ Khánh Linh | Fixed | [#374](https://github.com/JustACertainBlue/dbiz3-team-g/pull/374), 2026-12-12 |  |
| 48 | Add contact information to the experience page; remove calendar from the profile | Đào Trúc Linh | Vũ Khánh Linh | Fixed | [#374](https://github.com/JustACertainBlue/dbiz3-team-g/pull/374), 2026-12-12 |  |
| 49 | Booking request: mark required fields; clear message for a past date | Đào Trúc Linh | Nguyễn Thị Minh Thư | Fixed | [#399](https://github.com/JustACertainBlue/dbiz3-team-g/pull/399), 2026-12-18 | PR covers the required marks; the message is not confirmed |
| 50 | New booking request appears in chat only after a reload | – | Đào Trúc Linh | Fixed (retest) | [#418](https://github.com/JustACertainBlue/dbiz3-team-g/pull/418), 2026-12-20<br>[#419](https://github.com/JustACertainBlue/dbiz3-team-g/pull/419), 2026-12-20 | Same as case BK-01, which passed on the retest of 22 December; marked fixed by Nguyễn Thị Minh Thư on 22 December 2026 |
| 51 | Fill in the group and experience automatically when creating a booking | Nguyễn Thị Minh Thư | Vũ Khánh Linh | Fixed | [#376](https://github.com/JustACertainBlue/dbiz3-team-g/pull/376), 2026-12-12 |  |
| 52 | Send automatic chat messages when a booking changes | Nguyễn Thị Minh Thư | Vũ Khánh Linh | Fixed | [#376](https://github.com/JustACertainBlue/dbiz3-team-g/pull/376), 2026-12-12 |  |
| 53 | Agency payment screen: lock the note, add QR, rename the button | Đào Trúc Linh | Nguyễn Thị Minh Thư | Fixed | [#399](https://github.com/JustACertainBlue/dbiz3-team-g/pull/399), 2026-12-18 |  |
| 54 | Rework the cancellation flow | – | Đào Trúc Linh | Fixed (retest) | [#395](https://github.com/JustACertainBlue/dbiz3-team-g/pull/395), 2026-12-16 | Passed on the retest of 22 December (Đào Trúc Linh tab) |
| 55 | Pages load slowly and show a skeleton | Vũ Minh Thư | Vũ Khánh Linh | Fixed | [#383](https://github.com/JustACertainBlue/dbiz3-team-g/pull/383), 2026-12-13 |  |
| 56 | Improve Explore, using HanoiGo as reference | – | Vũ Khánh Linh | Fixed | – | Confirmed by Nguyễn Thị Minh Thư on 22 December 2026; no matching pull request or retest recorded |
| 57 | Chat: choosing another file drops the files chosen before | – | Vũ Minh Thư | Fixed (retest) | [#423](https://github.com/JustACertainBlue/dbiz3-team-g/pull/423), 2026-12-22 | Fixed by #423 (MSG-08); case PQ-07 passed on the retest of 22 December; marked fixed by Nguyễn Thị Minh Thư on 22 December 2026 |
| 58 | Keep the section tabs visible while scrolling | – | – | Fixed (retest) | [#388](https://github.com/JustACertainBlue/dbiz3-team-g/pull/388), 2026-12-13 | Passed on the retest of 22 December (Vũ Minh Thư tab) |
| 59 | Use one date format | – | – | Fixed (retest) | [#370](https://github.com/JustACertainBlue/dbiz3-team-g/pull/370), 2026-12-11 | Passed on the retest of 22 December (Nguyễn Thị Minh Thư tab) |

## 8. Feedback from outside the team

On 10 November 2026 a student from another team (H) completed an 8-step check on an iPhone 11 over 4G. Details:
[deliverables checklist](../build/deliverables-checklist.md).

On 21 December 2026 a tour guide from outside the team filled in a test form on the live site (laptop, Chrome), acting as a tour agency. 8 of the 9 required questions passed: the whole booking flow, the hold deadline, access rights, registration and login, a workshop editing its profile and the UBND approving it, AI Tour Matching, messages and booking cards, and use on a phone (the form names only a laptop as the device). Question 2 (cancellation and refund) has no result; the tester noted, as the most serious problem, that an agency which pressed "Hoàn tất thanh toán" and then cancelled before the workshop confirmed the money got no refund flow. The team fixed this in [#444](https://github.com/JustACertainBlue/dbiz3-team-g/pull/444), merged on 22 December 2026. The tester's conclusion: stable enough to demo.

Around October 2026, before the product was complete, team members interviewed people from craft villages, tour agencies and a commune People's Committee (UBND) about their needs ([team sheet](../team/phan-cong.md), table 3); the repository has no notes of those interviews. No feedback on the web site from a real tour agency or craft workshop is recorded yet.

## 9. What is left to do

1. Mark rows 22, 23, 40, 42, 50, 56 and 57 as fixed in the bug-log sheet.
2. Record which phones were used for EX-21 and BK-16.
