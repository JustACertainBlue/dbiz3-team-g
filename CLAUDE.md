# CLAUDE.md — Hanoi Artisan Bridge (DBIZ3, Group G)

Claude Code reads this file at the start of every session. The shared rules for every
AI agent are in AGENTS.md and are imported here; they always win over anything below.

@AGENTS.md

## 0. How to talk to the team

- Reply to humans in **Vietnamese**, keeping technical terms in English (FR, BR, On hold,
  pull request, slice, ...). Code, comments, commit messages and repo docs stay in English.
- Be explicit about evidence: say "verified by running X" or "inferred from Y, not verified".
- When the spec is silent or ambiguous: stop, quote the spec line, and list the question.
  Never fill the gap with your own requirement (AGENTS.md rule 2, constitution principle I).

## 1. What this project is (one paragraph)

Responsive B2B web platform connecting **Tour Agencies** with **verified Local Providers** of
Hanoi craft-village experiences: Explore, AI Tour Matching, Request Quote, in-app Chat,
Provider-owned Booking lifecycle, and scoped dashboards for ADMIN (`admin_type` HDT | UBND).
Course: DBIZ3 AI-native Product Development, VJCBI College – FTU. We are in **Sessions 8–11
(build phase)**: turning the approved spec into running code with Spec Kit, one thin slice at a time.

Full digest: `docs/build/claude-context/01-project-overview.md`.

## 2. Source-of-truth order (highest first)

1. `docs/prd.md` — MVP scope (MoSCoW).
2. `docs/spec/docs/function-list.md` (86 functions) + `docs/spec/docs/consistency-contract.md`
   (shared roles, states, field names).
3. Module specs `docs/spec/specs/spec-{AUT,PRF,AIT,EXP,BKG,ADM,IAC}.md` — §5 FR, §5.1 I/O
   contract, §5.2 BR, §10 open questions.
4. Screen specs `docs/spec/screens/` (Markdown). PNG mockups are legacy and NOT authoritative.
5. `data/` — data model, `schema.sql` (PostgreSQL), deterministic synthetic seed.

Spec files are **nested** in `docs/spec/specs/`, so `start_feature.py` needs `--spec`
(see §4). Never edit `specs/<feature>/spec.md`: it is a read-only snapshot of `docs/spec/`.

## 3. Hard rules for Claude Code in this repo (on top of AGENTS.md §4)

1. `docs/spec/` and `data/` are human-owned. Propose changes as text; edit only when the
   human asks for that exact change in the current prompt (settings.json will ask first).
2. Test-first is non-negotiable: write the BR/acceptance-scenario test, run it, show it
   **failing for the right reason**, and only then write code. Never edit a test to make it
   pass; if a test looks wrong, stop and say which and why.
3. Agent never pushes (no branch, no tag), never opens, approves or merges a PR and never writes through `gh api`:
   the human does. Give the human the commands instead. It may run `git merge origin/main` as a single command on a
   feature branch to resolve conflicts (2026-11-08, build log §4 row 78). Enforced by the `PreToolUse` hook
   `.claude/hooks/block-git-push.mjs` (Node, same on macOS and Windows; rule since 2026-12-13, build log Entry 176;
   it agrees with constitution V). Never `git reset --hard`, `git clean`,
   or delete files without asking. Never press "Merge pull request". Never commit on a teammate's feature branch unless the
   human says that branch is now theirs.
4. No new dependency that `plan.md` does not list without asking.
5. Same failure after 3 fix attempts → stop, write it in the build log, ask the human.
6. Every agent run that changes `specs/`, `src/` or `tests/` gets a build-log entry
   (`docs/build/build-log.md`). Draft it for the human at the end of the run.
7. "Tests pass" is not "feature works". Before claiming a slice is done, run it through the
   API/UI path the user will use (see `05-review-playbook.md`; AIT round 2 is the cautionary tale).
8. Synthetic data only; secrets only in `.env` (git-ignored). Mock keys are fine; real keys never.

## 4. The build loop (Session 8 Workshop Guide, Part B)

| # | Step | What to run | Gate |
|---|---|---|---|
| 1 | Prepare | `git switch main && git pull` → `uv run tools/start_feature.py --spec docs/spec/specs/spec-<MOD>.md <MOD> --name core` → `git switch -c <printed folder name>` → read-only field-to-data check | every NOT FOUND fixed in docs/spec or data before Step 2 |
| 2 | Plan | `/speckit-plan` with the team's stack argument | team approves 8-point plan review |
| 3 | Tasks | `/speckit-tasks` asking for a test task before every code task | every BR in slice has a test task |
| 4 | Analyze | `/speckit-analyze` (read-only) | CRITICAL fixed; HIGH fixed or logged |
| 5 | Tests first | `/speckit-implement` Setup + Foundational + test tasks only | tests fail for the right reason |
| 6 | Code | `/speckit-implement` code tasks only | all tests pass, no test edited |
| 7 | Verify | quickstart from a clean clone + click the demo path | on ≥2 laptops (macOS + Windows) |
| 8 | Log & review | build log, commit `feat(<MOD>): US-x ...`, PR, review by a non-author | then merge |

Before `/speckit-plan`, `/speckit-tasks`, `/speckit-implement`: `uv run tools/start_feature.py --check`.
After a fresh clone or switching feature: `uv run tools/start_feature.py --use specs/<folder>`.
Second feature onward reuses the stack and structure of `specs/001-*/plan.md`, and starts only
after the first feature's Setup + Foundational phases are merged (otherwise scaffolds conflict).

Details, arguments to paste, and the MVP Alpha gates G1–G8: `docs/build/claude-context/02-build-workflow.md`.

## 5. Where we are now (update this section when it changes)

- Deadline: tag `mvp-alpha` on `main` with `docs/build/mvp-alpha-checklist.md` filled in. The tag
  `mvp-alpha` already exists (created by Ng Thu on `1004f50`): keep it, do not move it; a new tag
  (e.g. `alpha-r2`) only if the human asks.
State checked on 22 Dec 2026 at `main` after PR #439. CI green on Windows and macOS (run of #439): 595 test files passed,
36 skipped; 4,827 tests passed, 227 skipped. Current results: `docs/test/test-report.md`; what each function maps to in code
and tests: `docs/spec/docs/traceability-matrix.md`; who owns what: `docs/team-allocation.md`. The dated bullets below are
history from November: where they disagree with those files or with the code, those files and the code win.
- **Now**: the site runs on Render (https://hanoi-artisan-bridge.onrender.com) with Supabase PostgreSQL and private Storage.
  Five functions were removed (ADR 0004), AI Matching v2 is rule-first (ADR 0003), either side can cancel a Booking with a
  refund, and a slot that starts in 24 hours or less can be neither requested nor held.
- **MVP Alpha checklist** on `main`: G1, G2, G4, G5, G7, G8 ticked; **G3 open** (EXP BR-014 by
  decision; PRF BR-013 UI-only; partial BRs; P1 acceptance scenarios not re-audited) and **G6 open by
  decision** (no merged PR had a non-author review). Full BR→test table: `docs/build/g3-br-audit.md`.
  The checklist still describes AUT as not merged (line 26, §3 #31) and every module on the demo
  cookie (§3 #9, #21, #25): stale since PR #11, not yet updated.
  The human works alone ("tự làm hết, không nhờ nhóm"): no messages to the team unless asked.
- **Since 5 Nov**: IAC rounds 1–3 (#44, #45/#46, #48); push guard hook (#47, #49) and the agent push
  rule (CLAUDE.md §3 rule 3, AGENTS.md rule 5); **AUT merged** by JustACertainBlue (PR #11 from
  linh-daotruc, `06b1fae`, 6 Nov; ported onto the shared JSON runtime and Next 14 / React 18 /
  Vitest 2, see `specs/AUT-INTEGRATION.md` and `docs/build/pr11-integration.md`); provider UX
  completion (PR #50 by JustACertainBlue, `a8c5141`). Stop the dev server before `npm run demo:reset`:
  it keeps the data in memory and writes it back.

- **On `main` — all seven modules**: AIT (`specs/001-ait-core`; round 3 PR #33), PRF
  (`specs/002-prf-core`; slices A–B PR #38–#40), EXP (`specs/001-exp-core`; slice C PR #41), BKG
  (`specs/004-bkg-core`, `011-bkg-manage`, `012-bkg-list`, `013-bkg-schedule`; PR #17–#28), ADM
  (`specs/003-adm-core`, PR #34), IAC (`specs/014-iac-core`, `015-iac-close`, `016-iac-attach`; PR #44,
  #45/#46, #48), AUT (`specs/001-aut-registration` … `010-aut-manage-accounts` + `specs/AUT-INTEGRATION.md`,
  PR #11). Most PRs since #33 were merged without a GitHub review.
- **Not merged**: `member/spec-consistency`, `ngthu/update-specs` (leftovers that would overwrite
  spec-BKG and the seed). PR #16 (`003-iac-core`, mizaki311) closed unmerged as superseded by #44.
- **BKG**: owned by the human running this session; code complete (US-1..US-6, F-SCHED-01..10,
  build-log Entry 31). Still missing: post-merge non-author reviews of PR #17, #22, #25, #28. Read
  `docs/build/claude-context/04-bkg-brief.md` before doing anything on BKG.
- **IAC**: complete (F-CHAT-01..05, spec-IAC #18–#50, build-log Entries 45–47): one shared chat
  service `src/lib/iac/*` used by Explore, AIT and BKG — at most one Active Chat per Agency–Provider
  pair, Chat writes share `withBookingWriteLock`; routes `/api/iac/chats…` (`/messages`, `/close`,
  `/attachments`); `/messages` = COM048 / COM065 with the COM125 / COM126 attach dialog; files in
  `.demo-data/chat-files/`. Not built: Provider start from a Quote Request (checklist §3 #51); limits
  §3 #50, #52, #56.
- **Auth** (since PR #11, read in `src/lib/auth/session.ts`): `sessionContextFromRequest` uses the
  product session cookie `hab_session` from `/login` (`/api/auth/login`; bcrypt; `must_change_password`
  gate). The `hab_demo_account` cookie works **only under `NODE_ENV=test`**; in `npm run dev` it is
  ignored (Guest). So the curl steps in older quickstarts (`-H "Cookie: hab_demo_account=…"`) no longer
  work against the dev server: log in first and send `hab_session`. Never add client-supplied identity
  headers (PR #35, checklist §3 #30).
- **Runtime**: live APIs and pages read and write PostgreSQL through `src/lib/db/application-store.ts` and files through
  `src/lib/storage/object-store.ts`; there is no JSON fallback. The JSON runtime (`src/lib/demo/json-repository.ts`) now
  serves ordinary tests only. Email: `src/lib/email/`, Brevo on the live site, `HAB_EMAIL_MODE=dev-outbox` on a laptop
  (`docs/env/email.md`).
- **Known drift**: `specs/002-prf-core/plan.md` lists Next.js 15, Drizzle, Cloudinary and msw,
  while `package.json` has Next.js 14 and none of those (checklist §3 #36). Point this out to the PRF
  owner; do not silently ignore either file.

## 6. Context files (read on demand, not all at once)

| File | Read when |
|---|---|
| `docs/build/claude-context/01-project-overview.md` | you need product, roles, modules, data facts |
| `docs/build/claude-context/02-build-workflow.md` | running any Spec Kit step or filling the checklist |
| `docs/build/claude-context/03-module-status.md` | before touching or reviewing any module |
| `docs/build/claude-context/04-bkg-brief.md` | any BKG work |
| `docs/build/claude-context/05-review-playbook.md` | Step 7 verify / reviewing a teammate's PR |
| `docs/build/claude-context/06-lessons-learned.md` | before your first run in a session |
| `docs/build/claude-context/07-session10-11-requirements.md` | integration, deployment, MVP RC (Session 10–11 deliverables, PR review criteria) |

Project slash commands: `/team-status`, `/bkg-start`, `/verify-module <MOD>`.

## 7. Commands

- Environment: `uv run tools/check_env.py --repo`
- Seed: `python data/scripts/generate_seed.py`, `python data/scripts/validate_seed.py`
- Spec snapshot: `uv run tools/start_feature.py --check | --refresh | --use specs/<folder>`
- App (one shared Next.js app, Node ≥ 22): `npm ci` (install exactly from `package-lock.json`),
  `npm test` (Vitest), `npm run lint` (`tsc --noEmit`), `npm run dev`.
- Demo data: `npm run demo:seed` (create `.demo-data/runtime.json` from `data/seed/*.csv`),
  `npm run demo:reset` (overwrite it from the seed again).
- Login: `/login` sets the product session cookie `hab_session` (demo identities are offered in
  development only). The test-only cookie `hab_demo_account` (guest | agency | provider | ubnd | hdt,
  `src/lib/auth/demo-session.ts`) works only when `NODE_ENV=test`.
- `tsconfig.tsbuildinfo` is git-ignored since PR #30; `npm run lint` no longer dirties the tree.
- Use `git --no-pager ...` for log/grep/diff so output is not trapped in a pager.
- `.claude/skills/speckit-*` is a verbatim copy of `.agents/skills/speckit-*` (Spec Kit 1.0.1,
  integration agy). If Spec Kit is upgraded, re-copy; do not edit either copy by hand.
