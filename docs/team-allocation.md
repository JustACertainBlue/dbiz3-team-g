# Team allocation: who owns what

Team G, Hanoi Artisan Bridge. State on 22 December 2026, `main` at `6c1ce1ac` (after PR #436); members confirmed their rows on 22 December 2026.

Built from the repository: the owner columns of the [Alpha checklist](build/mvp-alpha-checklist.md), the [build log](build/build-log.md) and merged pull
requests. It shows who led the code, not who did the most work: testing, design, discussion and presentation leave few traces in Git.

Each member checked their own row in a form on 22 December 2026. Their answers, and work they added, are in the last column of table 1.

## 1. Members

| Member | GitHub account | Main responsibility | Merged pull requests | Confirmed by the member |
|---|---|---|---|---|
| Khánh Linh | `linhkhanh-vu` | Booking and schedule, chat, database and storage, deployment and monitoring, integration of other modules | 238 | Confirmed, 2026-12-22. Also: UI v3 design, moving the database to the new production Supabase project (29 Nov), cutting Supabase egress, documents and build log, tests, cross-test of 20 Dec |
| Ng Thư (jade) | `nguyenthu-0505` | Profiles, AI Tour Matching, Admin dashboard, shared documents, manual AI tests | 30 | Confirmed, 2026-12-22. Also: manual AI tests, UI design and checks of the admin pages, cross-test of 20 Dec (Explore, search, permissions) |
| Viet Hoang | `JustACertainBlue` | Explore, account emails, integration of the account module, sample data | 18 | Confirmed, 2026-12-22. Also: moving the modules to Supabase PostgreSQL and Storage (#72 to #74), AI matching fixes (#333, #416), data package, screen review of 27 Nov |
| Truc Linh | `linh-daotruc` | Accounts (registration, login, account management), calendars, cancellation and refund | 8 | Confirmed, 2026-12-22. Also: QA and acceptance testing, cross-test of 20 Dec, reviews of 8 pull requests (9 Nov), System Configuration and User Flow documents, checking the ERD and database |
| Vũ Thư | `thuvutp-prog` | Explore search and date fields, specification work | 21 | Corrected by the member, 2026-12-22: main work "Explore cho Guest, Explore cho Agency, phần Agency", lead of "Explore cho Agency, UBND". Also: checks of the UBND admin pages, cross-test of 20 Dec, reviews (#419, #423, #424) |
| Tiến Quang | `mizaki311` | Chat specification and first chat version (PR #16, replaced by #44) | 0 | Confirmed, 2026-12-22. Also: checked the screen list |

Pull requests merged up to 22 December 2026 (PR #436), counted with `gh pr list --state merged`. Their sizes differ a lot, so the numbers are not a measure of effort.
Work before the code (product requirements, specification, data model) was shared; the split is in [docs/team/phan-cong.md](team/phan-cong.md), which replaced `PCCV - GROUP G.docx`.

## 2. Modules and code

"Lead" answers questions about the module in the demo. "Also changed by" lists other members with commits in that code.

| Module | Lead | Also changed by | Main code | Feature folders |
|---|---|---|---|---|
| Accounts (AUT) | Truc Linh | Viet Hoang (integration, email), Khánh Linh, Ng Thư, Vũ Thư | `src/lib/auth/`, `src/app/login`, `src/app/register`, `src/app/admin/users` | `specs/*-aut-*` |
| Profiles (PRF) | Ng Thư | Khánh Linh, Viet Hoang | `src/lib/prf/`, `src/app/provider`, `src/app/agency` | `specs/002-prf-core` |
| AI Tour Matching (AIT) | Ng Thư | Khánh Linh, Viet Hoang | `src/lib/ait/`, `src/lib/matching/`, `src/app/ai-matching` | `specs/001-ait-core` |
| Explore (EXP) | Viet Hoang | Khánh Linh, Vũ Thư | `src/lib/explore/`, `src/app/explore` | `specs/001-exp-core` |
| Booking and schedule (BKG) | Khánh Linh | Truc Linh (refund, calendars), Viet Hoang, Ng Thư | `src/lib/booking/` | `specs/004-bkg-core`, `011` to `013` |
| Admin dashboard (ADM) | Ng Thư (jade, 2026-12-22) | Khánh Linh (port), Viet Hoang, Vũ Thư | `src/lib/adm/`, `src/app/admin` | `specs/003-adm-core` |
| Chat (IAC) | Khánh Linh | Tiến Quang (specification), Viet Hoang | `src/lib/iac/`, `src/app/messages` | `specs/014-iac-core` to `016-iac-attach` |
| Email | Viet Hoang | Ng Thư | `src/lib/email/` | – |
| Database and storage | Khánh Linh | Viet Hoang, Ng Thư, Truc Linh, Vũ Thư | `src/lib/db/`, `src/lib/storage/`, `supabase/migrations/` | – |
| Deployment and monitoring | Khánh Linh | Truc Linh | `tools/observability/`, [runbook](build/deploy-runbook.md), [operations](build/van-hanh-giam-sat.md) | – |

To see the authors of any file: `git log --format="%an" -- <path>`. Commits by "Claude" come from AI agents started by a member; the member who opened
the pull request is responsible for them ([AI use log](ai-use-log.md)).

## 3. Shared documents

| Document | Owner |
|---|---|
| [README](../README.md), [user guide](user-guide.md), [PRD](prd.md), [test report](test/test-report.md), [AI process](ai-native-process.md) | Ng Thư |
| [Specification](spec/README.md) | Ng Thư; each module lead for the rules of their module |
| [Data package](../data/README.md) | Viet Hoang |
| [AGENTS.md](../AGENTS.md), [operations](build/van-hanh-giam-sat.md) | Khánh Linh |

## 4. Cross-testing

On 20 December 2026 each member tested parts mainly built by others. Results: [test report, section 6](test/test-report.md).

| Part tested | Tested by | Mainly built by |
|---|---|---|
| Explore, search, permissions | Ng Thư | Vũ Thư, Khánh Linh, Truc Linh, Hoàng |
| Booking, payment, workshop overview, login and account | Vũ Thư | Ng Thư, Khánh Linh, Truc Linh, Hoàng |
| Cancellation, refund, agency calendar, account creation | Khánh Linh | Vũ Thư, Truc Linh, Ng Thư |
| Workshop profile, messages, booking history, administration | Truc Linh | Ng Thư, Vũ Thư, Khánh Linh, Hoàng |
| AI Tour Matching | Hoàng (Claude ran the cases on the live site with Hoàng's agency account; Hoàng reviewed the results) | Ng Thư |
