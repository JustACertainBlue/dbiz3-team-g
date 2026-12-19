# How AI agents built Hanoi Artisan Bridge, and where humans stayed in control

One page for reviewers. Every claim links to a file, build-log entry or pull request in this repository.
Counts were taken on 2026-12-19 at `main` = `b1083b9a`.

## 1. The chain: from spec to running code

| Step | Who decides | Where to look |
|---|---|---|
| Rules for every agent | Humans | [AGENTS.md](../AGENTS.md), [constitution](../.specify/memory/constitution.md) |
| What to build | Humans | [PRD](prd.md), [function list](spec/docs/function-list.md), [module specs](spec/specs/) |
| Plan and tasks per feature | Agent drafts, human approves the plan | 21 feature folders in [`specs/`](../specs/), each with `spec.md`, `plan.md` and `tasks.md` |
| Tests before code | Agent writes, the failing run is recorded | "Red first" lines in the [build log](build/build-log.md) |
| Code | Agent writes, a human starts each run | Build log: 208 entries |
| Automatic checks | Machine | [CI](../.github/workflows/ci.yml): seed validation, tests, type check and build on Windows and macOS |
| Merge | Human only | Agents are blocked from merging by [a hook](../.claude/hooks/block-git-push.mjs), with [its own tests](../tests/hooks/block-git-push.test.ts) |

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
| The built interface differs from the written spec in places | Each difference is listed; 55 of 60 rows name the human who decided or a human decision | [UI deviations](build/ui-v3-spec-deviations.md) |

More agent mistakes, how each was caught and what changed afterwards: [build log](build/build-log.md), section 4.

## 4. Review by someone other than the author

Fourteen merged pull requests carry written feedback from a teammate who is not the author:
#6, #101, #106, #107, #110, #111, #112, #122, #123, #127, #135, #167, #172 and #290.

## 5. Known gaps

- Written review on GitHub became rare after mid-November. Of the 100 most recently merged pull requests, only #290
  has written feedback from another member.
- The [AI use log](ai-use-log.md) had no rows for pull requests #264 to #399, apart from #398. They were rebuilt on 2026-12-19 from GitHub
  and the build log; 33 of the 122 rows still need the author to state the AI tool. Most rows do not yet name the person
  who checked the change. Only that person may fill in the name.
- Constitution principle V says that an agent never pushes. Since November agents may push feature branches. This is a
  recorded deviation (build log §4, rows 46 and 78); the constitution text has not been amended.
