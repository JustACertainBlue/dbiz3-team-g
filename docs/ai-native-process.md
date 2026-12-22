# How AI agents built Hanoi Artisan Bridge, and where humans stayed in control

One page for reviewers. Every claim links to a file, build-log entry or pull request in this repository.
Counts were taken on 2026-12-21 at `main` = `cddb8837`; the build log, AI use log and bug log counts were updated on 2026-12-22 on top of `0c280bdb`.

## 1. The chain: from spec to running code

| Step | Who decides | Where to look |
|---|---|---|
| Rules for every agent | Humans | [AGENTS.md](../AGENTS.md), [constitution](../.specify/memory/constitution.md) |
| What to build | Humans | [PRD](prd.md), [function list](spec/docs/function-list.md), [module specs](spec/specs/) |
| Plan and tasks per feature | Agent drafts, human approves the plan | 21 feature folders in [`specs/`](../specs/), each with `spec.md`, `plan.md` and `tasks.md` |
| Tests before code | Agent writes, the failing run is recorded | "Red first" lines in the [build log](build/build-log.md) |
| Code | Agent writes, a human starts each run | Build log: 249 entry headings, numbered up to 209 |
| Automatic checks | Machine | [CI](../.github/workflows/ci.yml): seed validation, tests, type check and build on Windows and macOS |
| Push, pull request, merge | Human only | Claude Code is blocked from pushing and merging by [a hook](../.claude/hooks/block-git-push.mjs), with [its own tests](../tests/hooks/block-git-push.test.ts) |

## 2. One requirement followed end to end

Booking update and detail (`specs/011-bkg-manage`):

1. The spec described the result of an update only as "Object; Required".
2. The agent's tests passed, but a person read the demo response and saw numbers returned as text and database
   field names (build log, Entry 16).
3. The gap went back to the spec as question #57 in [spec-BKG](spec/specs/spec-BKG.md), and a human closed it.
4. New tests were added first: T029 and T031 in [tasks.md](../specs/011-bkg-manage/tasks.md).
5. The code followed in T034 and T036 (build log, Entry 19).

Passing tests were not accepted as proof that the feature worked.

## 3. Where humans overruled or corrected the work

| What happened | Human decision | Evidence |
|---|---|---|
| The first AI Tour Matching screen showed three fixed results and never called the matching code, although 70 tests passed | The reviewer requested changes twice; the second round found that later messages did not update the request | [PR #6](https://github.com/JustACertainBlue/dbiz3-team-g/pull/6) |
| An agent pushed a branch by itself, against the constitution | The human caught it and later replaced the simple deny rule with a tested hook; merging stayed human | Build log §4, row 46 |
| Slower polling (30 s) would have saved database traffic but broken the 20-second rule in the spec | Keep the spec; poll every 15 s | Build log, Entry 125 |
| A fix for missing images could hide database outages and show a photo of the wrong craft | Rejected those parts, kept the rest | Build log, Entry 122 |
| The rebuilt AI screen had lost parts of the approved design | The screen's author asked for them back, with a list, before merging | [PR #290](https://github.com/JustACertainBlue/dbiz3-team-g/pull/290) |
| One language model answered none of 22 writing calls in real runs | The AIT owner dropped it; rules now read each message first and a model only helps | [ADR 0003](adr/0003-ai-matching-v2-brain.md) |
| A booking request could still be sent for a slot too close to be held | The reviewer asked about the time zone, the exact 24-hour boundary and the message after a refusal before approving; the last point became a follow-up fix | [PR #411](https://github.com/JustACertainBlue/dbiz3-team-g/pull/411), [PR #417](https://github.com/JustACertainBlue/dbiz3-team-g/pull/417) |
| The built interface differs from the written spec in places | Each difference is listed; 55 of 60 rows name the human who decided or a human decision | [UI deviations](build/ui-v3-spec-deviations.md) |

More agent mistakes, how each was caught and what changed afterwards: [build log](build/build-log.md), section 4.

## 4. Review by someone other than the author

Twenty-eight merged pull requests carry written feedback from a teammate who is not the author:

- October to December: #6, #101, #106, #107, #110, #111, #112, #122, #123, #127, #135, #167, #172 and #290.
- 20 December: #334, #405, #406, #407, #408, #409, #410, #411, #413, #415, #417, #418 and #419, each written before the merge.
- 21 December: #420, also before the merge.

They are comments, not GitHub approvals, and some were written less than a minute before the merge. #411 and #417 show a question, an answer
and then the approval.

## 5. How the team checks a new flow

Most of our review happens by talking and by using the product, not in GitHub comments. Described by the team on 2026-12-19:

1. **Agree first.** For a new flow, members discuss it directly and settle it before it is built.
2. **Run it locally.** The author makes sure the flow works on their own machine before opening the pull request.
3. **Merge** once the code has no conflict and the checks pass.
4. **Test on the real screens.** Members use the flow, write down what is wrong, and the list is fixed in new pull requests.

Written traces of problems logged and fixed this way:

| Problem found after merge | Logged in | Fixed in |
|---|---|---|
| Vũ Việt Hoàng's review of the provider and account screens, 27 November: times shown with seconds, an untranslated status, unsafe forms, a cancelled booking still counted as income | [hoang-v3-review.md](build/hoang-v3-review.md) | PRs #296, #297, #298, #299, #300, #301, merged 28 November |
| jade's manual test sheet for AI Tour Matching, 18 December | [ait-manual-sheet-1812.test.ts](../tests/integration/ait-manual-sheet-1812.test.ts): the failed rows, turned into automated tests | PR #398 |
| Booking chat opened the wrong workshop; wrong guidance after the tour date | [SYS-01](build/audit-fix-SYS01.md), [SYS-05](build/audit-fix-SYS05.md) | PRs #332, #336 |
| UBND role test | [ubnd-bug-report.md](bug-reports/ubnd-bug-report.md) | Reported in PR #228 |
| Shared bug log from testing the live site: 58 entries, all fixed (15 of them passed on the retest of 22 December) | [test report, section 7](test/test-report.md) | 52 of the 58 matched to merged pull requests, listed in the report |
| Cross-test of 20 December: each member tested parts mainly built by others; 18 failed cases | [audit-test-cheo-2012.md](build/audit-test-cheo-2012.md) | PRs #416, #418, #419, #420; details in the [test report, section 6](test/test-report.md) |
| Defects left after the UI v3 merge, shared out among members | [bug-list-sau-v3.md](build/bug-list-sau-v3.md) | Form safety: PR #297 |

## 6. Known gaps

- Written review on GitHub was rare from mid-November to 19 December: among pull requests #264 to #404 only #290 and #334 have it. The
  discussions and screen tests of section 5 took place outside GitHub. Of the pull requests merged on 20 December, #333, #412, #414 and
  #416 have no comment from a teammate; neither have #421 and #422, merged on 21 December.
- The [AI use log](ai-use-log.md) was partly filled in afterwards: the rows for #264 to #399 on 2026-12-19, those for #333, #334 and #401
  to #419 on 2026-12-20 and #420 on 2026-12-22. On 22 December each member stated in a form the AI tool of their own pull requests and
  the changes of others they had checked; those answers were copied in. Every row names an AI tool except #433 and #450, whose authors have not stated it. Counted on 22 December after #452,
  the log has 334 rows: 136 name who checked the change, 195 leave it empty, most of them changes by Vũ Khánh Linh, and 3 say pending.
- From 5 November to 13 December agents could push feature branches, against constitution principle V. It was a recorded deviation (build
  log §4, rows 46 and 78) and it has ended: the hook blocks every push (Entry 176), and [AGENTS.md](../AGENTS.md) rule 5 and the constitution
  now say the same. The hook works in Claude Code only; with other tools the rule depends on the person running them.
