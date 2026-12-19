# Test report

Product: Hanoi Artisan Bridge. Version tested automatically: `main` at `b1083b9a` (18 December 2026). Report date: 19 December 2026.
Test plan: [test-plan.md](test-plan.md).

## 1. Summary

| What | Result |
|---|---|
| Automated tests on GitHub (Windows and macOS) | 4,299 passed, 0 failed, 194 skipped, on each system |
| AI conversation checks | 127 of 127 pass on our catalogue copy; 121 of 127 on the sample data |
| Manual cases, AI Tour Matching | 80 cases: 50 passed, 22 failed, 8 skipped |
| Manual cases, workshop and agency | 84 cases: 19 passed, 1 failed, 64 not run |
| Bug log | 58 entries: 38 fixed, 2 in progress, 16 not fixed, 2 without a status |
| Acceptance criteria in the specification | 27: 26 have an automated test, 1 was replaced by a later team decision |

**Main risks:** the booking, payment and cancellation cases have automated tests but have not been run by hand, and the failed AI cases
have no recorded retest on the current version.

## 2. Automated tests

Run on every pull request and on `main`: sample-data check, all tests, type check and production build.
[CI run for `b1083b9a`](https://github.com/JustACertainBlue/dbiz3-team-g/actions/runs/50262437306): 537 test files passed, 26 skipped.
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
| AC-ADM-FILTER | Agency and workshop filters apply together | `adm/integration/dashboard-flow.test.ts` |
| AC-AIT-ORDER | The request is read before results are ranked | `unit/clarification.test.ts` |
| AC-AIT-FAIL | Matching still works from rules when the AI fails | `integration/ait-manual-sheet-1812.test.ts` |
| AC-AIT-CLARIFY | A missing group size is asked for | `unit/clarification.test.ts` |
| AC-AUT-OTP | A wrong or expired code creates no account | `integration/aut-registration-flow.test.ts` |
| AC-AUT-SESSION | A disabled account is refused on its next request | `contract/auth-session-modules.test.ts` |
| AC-AUT-PERSONAL | A member can edit their own details, not their role | `unit/account-service.test.ts` |
| AC-AUT-ROUTING | A temporary password must be changed first | `integration/aut-lifecycle.test.ts` |
| AC-BKG-HOLD | A valid booking is held for 72 hours | `unit/bkg-create-booking.test.ts` |
| AC-BKG-RACE | Two requests for one slot give one booking | `unit/bkg-create-race.test.ts` |
| AC-BKG-EXPIRY | Confirming and expiring at once has one outcome | `unit/bkg-expire-holds.test.ts` |
| AC-BKG-HOURS | No opening hours means no availability | `unit/bkg-operating-hours.test.ts` |
| AC-BKG-COMPLETE | A tour is completed only under the arrival rule | `unit/bkg-change-status.test.ts` |
| AC-EXP-GUEST | A guest sees no price, contact or AI menu | `unit/explore-details.test.ts`, `unit/guest-landing.test.ts` |
| AC-EXP-QUOTE | A second quote request reuses the first | `unit/explore-handoff.test.ts` |
| AC-EXP-CONSENT | No tracking without consent | `unit/explore-runtime.test.ts` |
| AC-EXP-VERSION | New ranking settings go live only after all checks | `unit/explore-learning.test.ts` |
| AC-IAC-PAIR | One active chat per agency and workshop | `unit/iac-open-chat.test.ts` |
| AC-IAC-NAV | Leaving the page does not close a chat | `unit/iac-close-after.test.ts` |
| AC-IAC-CLOSED | A closed chat stays unchanged; a new one opens | `unit/iac-close-after.test.ts` |
| AC-IAC-FILE | Five valid files are accepted, a bad batch is refused | `unit/iac-attach-validate.test.ts` |
| AC-PRF-DRAFT | An incomplete profile stays a draft | `prf/unit/provider-service.test.ts` |
| AC-PRF-REVISION | The approved profile stays public during a review | `contract/prf-exp-catalog.test.ts` |
| AC-PRF-LOCK | Fields locked while a booking is active | **Replaced.** On 9 December the team removed the lock; each booking keeps its own terms ([deviation 52](../build/ui-v3-spec-deviations.md)). The new rule is tested in `prf/unit/experience-service.test.ts`. The specification still has the old text. |
| AC-PRF-DELETE | Past bookings archive, active bookings block deletion | `prf/unit/experience-service.test.ts` |

A wider check of each business rule was done on 5 November: [business-rule audit](../build/g3-br-audit.md) and
[account rules](../build/aut-br-test-map.md). It has not been repeated since.

## 4. Manual tests: AI Tour Matching

All cases with steps and results: [ai-tour-matching-cases.csv](manual/ai-tour-matching-cases.csv). The sheet does not record the test
date, tester or version.

| Group | Passed | Failed | Skipped |
|---|---|---|---|
| 1. Access | 1 | 0 | 4 |
| 2. Entering a request | 3 | 4 | 0 |
| 3. Strict limits (budget, size, date) | 6 | 1 | 3 |
| 4. Wishes in free text | 3 | 4 | 0 |
| 5. Changing the request | 5 | 1 | 0 |
| 6. Showing results | 9 | 1 | 0 |
| 7. More suggestions | 1 | 4 | 0 |
| 8. No result or missing data | 3 | 3 | 0 |
| 9. Unusual input and security | 5 | 4 | 0 |
| 10. Chat screen | 8 | 0 | 0 |
| 11. Speed | 2 | 0 | 1 |
| 12. Links to chat, calendar and quote | 4 | 0 | 0 |
| **Total** | **50** | **22** | **8** |

### Failed cases

An automated test shows that the behaviour is now checked. It does not replace a retest on the real screen with a live AI.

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

## 5. Manual tests: workshop and agency

All cases: [provider-agency-cases.csv](manual/provider-agency-cases.csv). The sheet does not record the test date, tester or version.

| Group | Passed | Failed | Not run |
|---|---|---|---|
| 1. Access | 2 | 0 | 8 |
| 2. Finding and contacting a workshop | 8 | 0 | 0 |
| 3. Messages in both directions | 9 | 1 | 1 |
| 4. Workshop creates and edits a booking | 0 | 0 | 11 |
| 5. Agency handles a booking | 0 | 0 | 7 |
| 6. Payment and completion | 0 | 0 | 9 |
| 7. Cancellation and expiry | 0 | 0 | 7 |
| 8. Both sides stay in step | 0 | 0 | 11 |
| 9. Workshop preview | 0 | 0 | 3 |
| 10. Wording and layout | 0 | 0 | 7 |
| **Total** | **19** | **1** | **64** |

The failed case is MSG-08: choosing a second file in chat replaces the first, so files picked one at a time cannot be sent together.
It is still open.

## 6. Bug log from testing on the live site

Members used the live site, logged problems and assigned a person to fix them. The log has no dates. The dates below are the merge dates
of the pull requests that match each entry, matched afterwards from their descriptions. "Status" is copied from the log.

| Status in the log | Entries | With a matching pull request |
|---|---|---|
| Fixed | 38 | 37 |
| In progress | 2 | 1 |
| Not fixed | 16 | 7 |
| No status | 2 | 2 |

For 10 entries not marked as fixed, a matching change has been merged, so they need a retest and a status update.
The other 10 remain open or cannot be assessed: rows 19, 22, 23, 30, 31, 40, 42, 50, 56 and 57.

| Row | Problem or request | Found by | Assigned to | Status | Pull request, merged | Note |
|---|---|---|---|---|---|---|
| 2 | Images missing on village, workshop and experience cards and pages | Ng Thư | KLinh | Fixed | [#291](https://github.com/JustACertainBlue/dbiz3-team-g/pull/291), 2026-11-25<br>[#309](https://github.com/JustACertainBlue/dbiz3-team-g/pull/309), 2026-11-28<br>[#310](https://github.com/JustACertainBlue/dbiz3-team-g/pull/310), 2026-11-28 |  |
| 3 | AI matching: too much text, asks for everything before suggesting | Ng Thư | Ng Thư | Fixed | [#362](https://github.com/JustACertainBlue/dbiz3-team-g/pull/362), 2026-12-09<br>[#398](https://github.com/JustACertainBlue/dbiz3-team-g/pull/398), 2026-12-17 |  |
| 4 | Chat should use the full screen | Ng Thư | KLinh | In progress | [#376](https://github.com/JustACertainBlue/dbiz3-team-g/pull/376), 2026-12-12 | Sheet says in progress; retest and update the sheet |
| 5 | Search "Gốm Bát Tràng" returns nothing although "Gốm" does | Vũ Thư | Vũ Thư | Fixed | [#364](https://github.com/JustACertainBlue/dbiz3-team-g/pull/364), 2026-12-09 |  |
| 6 | Extra "Xem lịch trống" buttons that do nothing | Ng Thư | Vũ Thư | Fixed | [#343](https://github.com/JustACertainBlue/dbiz3-team-g/pull/343), 2026-12-09 |  |
| 7 | Workshop profile shows "similar experiences" block meant for agencies | KLinh | KLinh | Fixed | [#322](https://github.com/JustACertainBlue/dbiz3-team-g/pull/322), 2026-11-30 |  |
| 8 | Past days can still be selected; unneeded "selected day" box on the overview | KLinh | KLinh | Fixed | [#319](https://github.com/JustACertainBlue/dbiz3-team-g/pull/319), 2026-11-30 |  |
| 9 | "See all experiences" shown for a workshop with one experience | KLinh | KLinh | Fixed | [#322](https://github.com/JustACertainBlue/dbiz3-team-g/pull/322), 2026-11-30 |  |
| 10 | Profile photos cannot be opened and repeat | KLinh | KLinh | Fixed | [#320](https://github.com/JustACertainBlue/dbiz3-team-g/pull/320), 2026-11-30 | PR adds the photo viewer; repeated photos not confirmed |
| 11 | Section bar stays fixed while scrolling the workshop profile | KLinh | KLinh | Fixed | [#320](https://github.com/JustACertainBlue/dbiz3-team-g/pull/320), 2026-11-30 |  |
| 12 | Highlight boxes too large and uneven | KLinh | KLinh | Fixed | [#320](https://github.com/JustACertainBlue/dbiz3-team-g/pull/320), 2026-11-30 |  |
| 13 | Overview: four unbalanced boxes, unneeded full-calendar button | KLinh | KLinh | Fixed | [#319](https://github.com/JustACertainBlue/dbiz3-team-g/pull/319), 2026-11-30 |  |
| 14 | Create booking: only one agency can be chosen, duplicate guest error, no discount field | KLinh | KLinh | Fixed | [#321](https://github.com/JustACertainBlue/dbiz3-team-g/pull/321), 2026-11-30<br>[#353](https://github.com/JustACertainBlue/dbiz3-team-g/pull/353), 2026-12-09 |  |
| 15 | Edit workshop profile: several layout problems | KLinh | KLinh | Fixed | [#341](https://github.com/JustACertainBlue/dbiz3-team-g/pull/341), 2026-12-08 |  |
| 16 | Workshop experience page: several layout problems | KLinh | KLinh | Fixed | [#322](https://github.com/JustACertainBlue/dbiz3-team-g/pull/322), 2026-11-30 |  |
| 17 | Edit experience: redesign requested | KLinh | KLinh | Fixed | [#342](https://github.com/JustACertainBlue/dbiz3-team-g/pull/342), 2026-12-08 |  |
| 18 | Message button on a booking opens the wrong workshop chat | – | Hoàng | Fixed | [#332](https://github.com/JustACertainBlue/dbiz3-team-g/pull/332), 2026-12-09 |  |
| 19 | Registration promises an OTP although email is not configured | – | Hoàng | In progress | – | Still open: real email is not configured |
| 20 | An invalid past date still shows availability | – | Vũ Thư | Fixed | [#350](https://github.com/JustACertainBlue/dbiz3-team-g/pull/350), 2026-12-09 |  |
| 21 | AI neither asks for more information nor suggests | – | Ng Thư | Fixed | [#362](https://github.com/JustACertainBlue/dbiz3-team-g/pull/362), 2026-12-09<br>[#398](https://github.com/JustACertainBlue/dbiz3-team-g/pull/398), 2026-12-17 |  |
| 22 | Booking history shows 100đ and a separate agreed-price adjustment | – | – | Not fixed | – | Open |
| 23 | The agreed-price adjustment is not understandable | – | – | Not fixed | – | Open |
| 24 | Calendar: day 30 is bold without any booking | – | – | Not fixed | [#380](https://github.com/JustACertainBlue/dbiz3-team-g/pull/380), 2026-12-13 | Calendar rebuilt after the report; retest |
| 25 | Show a QR code on the payment screen | – | TrLinh | Not fixed | [#399](https://github.com/JustACertainBlue/dbiz3-team-g/pull/399), 2026-12-18 | Demo QR image added, not a payment gateway; retest |
| 26 | After logging in as a workshop, Back returns to the agency account | – | – | Not fixed | [#399](https://github.com/JustACertainBlue/dbiz3-team-g/pull/399), 2026-12-18 | PR covers Back after logout; retest this exact case |
| 27 | Login accepts a workshop account when "agency" is selected | – | KLinh | Fixed | [#358](https://github.com/JustACertainBlue/dbiz3-team-g/pull/358), 2026-12-09 | The role choice was removed |
| 28 | Changing date or guests reloads the whole page | Ng Thư | KLinh | Fixed | [#383](https://github.com/JustACertainBlue/dbiz3-team-g/pull/383), 2026-12-13 | Full-page skeleton removed |
| 29 | Keep the navigation bar visible when scrolling up | Ng Thư | Vũ Thư | Fixed | [#355](https://github.com/JustACertainBlue/dbiz3-team-g/pull/355), 2026-12-09<br>[#369](https://github.com/JustACertainBlue/dbiz3-team-g/pull/369), 2026-12-11 |  |
| 30 | Admin dashboard: uneven gaps between blocks | Ng Thư | Ng Thư | Not fixed | – | Open |
| 31 | Admin dashboard: limit the date filter to 31 days | Ng Thư | Ng Thư | Not fixed | – | Open: no such limit found in the code |
| 32 | Remove the "back to booking history" link on the calendar | Ng Thư | Ng Thư | Fixed | [#399](https://github.com/JustACertainBlue/dbiz3-team-g/pull/399), 2026-12-18 |  |
| 33 | Wording fix (shown only in a screenshot) | Ng Thư | Vũ Thư | Fixed | – | No matching pull request identified |
| 34 | Keep the experience section tabs visible while scrolling | Vũ Thư | Vũ Thư | Fixed | [#388](https://github.com/JustACertainBlue/dbiz3-team-g/pull/388), 2026-12-13 |  |
| 35 | Agency calendar: greyed invalid days can still be clicked | Vũ Thư | Vũ Thư | Fixed | [#373](https://github.com/JustACertainBlue/dbiz3-team-g/pull/373), 2026-12-11 |  |
| 36 | Sticky navigation missing on some agency screens | Vũ Thư | Vũ Thư | Fixed | [#355](https://github.com/JustACertainBlue/dbiz3-team-g/pull/355), 2026-12-09<br>[#369](https://github.com/JustACertainBlue/dbiz3-team-g/pull/369), 2026-12-11 |  |
| 37 | "Find experiences" from the calendar loses the chosen date | Vũ Thư | Vũ Thư | Fixed | [#389](https://github.com/JustACertainBlue/dbiz3-team-g/pull/389), 2026-12-13 |  |
| 38 | Searching "gốm" also returns "đan" | Vũ Thư | Vũ Thư | Not fixed | [#390](https://github.com/JustACertainBlue/dbiz3-team-g/pull/390), 2026-12-13 | Merged fix found; retest and update the sheet |
| 39 | Chat still shows messages tagged as demo | – | – | Fixed | [#365](https://github.com/JustACertainBlue/dbiz3-team-g/pull/365), 2026-12-09 |  |
| 40 | No description, screenshot only | – | – | Not fixed | – | Not assessable from the log |
| 41 | Going back after logout shows a logout box instead of Explore | Ng Thư | Ng Thư | Fixed | [#399](https://github.com/JustACertainBlue/dbiz3-team-g/pull/399), 2026-12-18 |  |
| 42 | Edit workshop profile asks for data again; saving is slow | TrLinh | – | Not fixed | – | Open |
| 43 | Use Vietnamese date format and the same wording in every search bar | Ng Thư | Vũ Thư | Fixed | [#370](https://github.com/JustACertainBlue/dbiz3-team-g/pull/370), 2026-12-11<br>[#371](https://github.com/JustACertainBlue/dbiz3-team-g/pull/371), 2026-12-11<br>[#397](https://github.com/JustACertainBlue/dbiz3-team-g/pull/397), 2026-12-17 | Dates confirmed in the PRs; wording not confirmed |
| 44 | Calendar: remove the selected-day legend, colour days by priority | – | TrLinh | Not fixed | [#380](https://github.com/JustACertainBlue/dbiz3-team-g/pull/380), 2026-12-13<br>[#381](https://github.com/JustACertainBlue/dbiz3-team-g/pull/381), 2026-12-13 | Merged change found; retest and update the sheet |
| 45 | Link the workshop name; add "Làng" before village names | – | Ng Thư | Fixed | [#367](https://github.com/JustACertainBlue/dbiz3-team-g/pull/367), 2026-12-10 | PR covers the link; "Làng" prefix not confirmed |
| 46 | Overview: remove "view workshop profile", same calendar layout as agency | – | TrLinh | Not fixed | [#381](https://github.com/JustACertainBlue/dbiz3-team-g/pull/381), 2026-12-13<br>[#386](https://github.com/JustACertainBlue/dbiz3-team-g/pull/386), 2026-12-13 | Merged change found; retest and update the sheet |
| 47 | Move the Preview button next to Edit | – | KLinh | Fixed | [#374](https://github.com/JustACertainBlue/dbiz3-team-g/pull/374), 2026-12-12 |  |
| 48 | Add contact information to the experience page; remove calendar from the profile | – | KLinh | Fixed | [#374](https://github.com/JustACertainBlue/dbiz3-team-g/pull/374), 2026-12-12 |  |
| 49 | Booking request: mark required fields; clear message for a past date | – | Ng Thư | Fixed | [#399](https://github.com/JustACertainBlue/dbiz3-team-g/pull/399), 2026-12-18 | PR covers the required marks; the message is not confirmed |
| 50 | New booking request appears in chat only after a reload | – | TrLinh | Not fixed | – | Open: /messages refreshes every 15 seconds in the code; retest |
| 51 | Fill in the group and experience automatically when creating a booking | – | KLinh | Fixed | [#376](https://github.com/JustACertainBlue/dbiz3-team-g/pull/376), 2026-12-12 |  |
| 52 | Send automatic chat messages when a booking changes | – | KLinh | Fixed | [#376](https://github.com/JustACertainBlue/dbiz3-team-g/pull/376), 2026-12-12 |  |
| 53 | Agency payment screen: lock the note, add QR, rename the button | – | Ng Thư | Fixed | [#399](https://github.com/JustACertainBlue/dbiz3-team-g/pull/399), 2026-12-18 |  |
| 54 | Rework the cancellation flow | – | TrLinh | Not fixed | [#395](https://github.com/JustACertainBlue/dbiz3-team-g/pull/395), 2026-12-16 | Merged change found; retest and update the sheet |
| 55 | Pages load slowly and show a skeleton | – | KLinh | Fixed | [#383](https://github.com/JustACertainBlue/dbiz3-team-g/pull/383), 2026-12-13 |  |
| 56 | Improve Explore, using HanoiGo as reference | – | KLinh | Not fixed | – | Open: improvement request |
| 57 | Chat: choosing another file drops the files chosen before | – | Vũ Thư | Not fixed | – | Open: confirmed in the code (`src/app/messages/page.tsx`) |
| 58 | Keep the section tabs visible while scrolling | – | – | No status | [#388](https://github.com/JustACertainBlue/dbiz3-team-g/pull/388), 2026-12-13 | No status in the sheet; same subject as row 34 |
| 59 | Use one date format | – | – | No status | [#370](https://github.com/JustACertainBlue/dbiz3-team-g/pull/370), 2026-12-11 | No status in the sheet; same subject as row 43 |
## 7. Feedback from outside the team

On 10 November 2026 a student from another team (H) completed an 8-step check on an iPhone 11 over 4G. Details:
[deliverables checklist](../build/deliverables-checklist.md). No feedback from a real tour agency or craft workshop is recorded yet.

## 8. What is left to do

1. Run the 64 remaining workshop and agency cases, starting with booking, payment and cancellation.
2. Retest the 22 failed AI cases on the live site and record date, tester and result.
3. Fix MSG-08 and decide on the other open bug-log entries.
4. Retest the 10 entries that have a merged change but are not marked as fixed.
5. Update the specification for AC-PRF-LOCK.
