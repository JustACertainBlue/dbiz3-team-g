# PROD guide: H26, the remaining sample / test leftovers seen by the H25 PROD survey (13/12)

Owner of the run: Khánh Linh (human). Written 13/12 by the agent after phase 1 (read only) and "DUYỆT" with answers 1–6.
The agent has **not** run anything on DEV or PROD. Every script ran on a throw-away local PostgreSQL (`hab_tmp_h26`, Postgres.app 17, all 23
migrations, synthetic seed + planted leftovers). PROD project ref: **`pdeioligjeksgfnodgzs`**. Run from `~/Desktop/dbiz3-prod` with the **owner**
connection in the `PG*` variables as in `docs/build/prod-migrate-supabase.md` §1.2 B.1. Branch needed: `fix/h26-dau-vet-con-lai` (or `main` after the PR).
The data fix needs **no deploy**. The hidden fake company e-mail (§5) comes with the next normal deploy.

## 1. What changes, where it shows, what is only reported

| # | Data (H25 survey) | Shown to | H26 does |
|---|---|---|---|
| 1 | `experiences.cancellation_policy` notes "Dữ liệu mẫu: …" (52) | the workshop itself: "Ghi chú" of the edit form, and the old detail page of a non-public experience. Explore, village and AI pages read only `rules`, so they never showed it | drops the leading "Dữ liệu mẫu:" / "Dữ liệu mẫu." and keeps the rest of the text **as it is** (no capital letter added). An empty remainder drops the `notes` key. Every experience. Lock `provider:<id>` |
| 1b | the same notes copied into `bookings.conditions_snapshot` | no screen (the snapshot policy line reads `before_hours` only) | **not changed** (decision 1: history of each booking). Counted in S3 |
| 2 | 5 names / 29 descriptions "[T-Hoang-…]" | Explore, village, AI **only** while the experience is public (`catalog.ts` rule: not archived, workshop Verified + published, village active, owner account Active) | a tester-tagged experience that is **still public** gets `archived_at = now()` (hidden, not deleted). If it has an On hold / Booked booking, it is **kept and listed**, because the app refuses to archive it (BR-019). Bookings, chats and messages of tester experiences are counted, never changed |
| 3 | `agency_profiles` description / street "giả lập …" (1), `contact_info` business e-mail `@example.invalid` (13) | `/agency/[id]`, the company page | data **not changed**. S3 counts the profiles per account status. The fake business e-mail is hidden by the app (§5) |
| 4 | reasons / comments "hab-demo-84 … simulated fixture", "Synthetic test account …" | `agency_review_records.comments`: HDT, plus the company itself (login popup, `/register/revise`). `provider_verification_reviews.revision_comments`: the workshop dashboard notice, `/admin/providers/[id]`. `account_status_history.reason`: `/admin/users/[id]`, but only when `changed_by` is no known account | **only rows that match a marker** get a neutral sentence (table below). Locks `registration:<id>`, `provider:<id>`, `user:<id>` |
| 5a | `business_registration_number` `DEMO84-0000N` (17) | `/admin/providers/[id]` (HDT, UBND), the workshop's edit form, the old profile page (owner / HDT / UBND) | `DEMO84-<digits>` → `HKD-HN-<same digits>` (e.g. `DEMO84-00001` → `HKD-HN-00001`). Checked first: the form has no format rule, Zod `max(100)`, DB `varchar(80)`, no CHECK. The only rule is `provider_registration_number_uq` (unique among Verified versions): a new number already used by another workshop is **kept and listed**. Lock `provider:<id>` |
| 5b | `stored_files.file_name` `demo84-illustration-*.jpg` (48) | as text only for a workshop certificate (`/admin/providers/[id]`, workshop edit form), a company registration document (`/admin/agencies/[id]`) and a chat attachment (`/messages`). A gallery image uses the name as `alt` only | changes **only** the files whose name is shown as text: `demo84-illustration-<rest>` → `hinh-anh-<rest>`, other `demo84-<rest>` → `<rest>`, extension kept. `stored_files.file_name` only; **Storage objects and `storage_key` are never touched**. The others are counted (S3). Locks of the owning row (`provider:` / `registration:` / `chat:`) |
| 5c | `registration_submission_versions` "[DEMO] Du lịch Di sản 01", "[DEMO] Điều hành tour mẫu 1" | HDT: `/admin/agencies/[id]`, the review list, `/admin`; the company on `/register/revise` | drops the leading "[DEMO]". If `full_name` / `company_name` **still** has a marker (e.g. "Điều hành tour mẫu 1"), it becomes the account's **current** `user_accounts.full_name` / `agency_profiles.company_name` when that value is clean. Otherwise the prefix is dropped, the rest is kept, and the row is listed. Lock `registration:<id>` |

Neutral sentences (part 4, `pg_temp.h26_neutral`):

| table | value | sentence |
|---|---|---|
| `agency_review_records` | decision Approve / Request More Information / Reject | "Duyệt hồ sơ." / "Cần bổ sung hồ sơ." / "Từ chối hồ sơ." |
| `provider_verification_reviews` | decision Approve / Request Revision | "Duyệt hồ sơ." / "Cần bổ sung hồ sơ." |
| `account_status_history` | to_status Approved / Rejected / Disabled / Pending Approval | "Duyệt hồ sơ." / "Từ chối hồ sơ." / "Khoá tài khoản." / "Chờ duyệt hồ sơ." |
| `account_status_history` | to_status Active (from Disabled / other) | "Mở lại tài khoản." / "Kích hoạt tài khoản." |
| any other value | — | kept, listed in S4 |

A "leftover" is a value that matches `pg_temp.h25_markers()` (`supabase/manual/h25_demo_rules.sql`). H26 narrowed it: the bare word "mẫu" is no longer a marker,
so "đan theo mẫu" and "chọn mẫu thêu" are real Vietnamese. Only these phrases count: "Dữ liệu mẫu", "mẫu <digit>", "Nghệ nhân / tour / Yêu cầu / Xưởng / Công ty /
tài khoản mẫu", "dữ liệu giả", "giả lập", "simulated", "Synthetic", "fixture", "kiểm thử" inside `[…]` or at the start of a sentence, plus the old ones (DEMO, demo84,
minh họa, Lorem, example.invalid, Xưởng N, "không phải … thật"). The H25 survey (`h25_demo_survey.sql`) uses the same list, so run again it no longer
reports the meaningful "mẫu".

## 2. Files (`supabase/manual/`, none is a migration)
`h26_rules.sql` (all rules + lock order, session `pg_temp` functions; includes `h25_demo_rules.sql`), `h26_plan.sql` (temp tables `h26_target`, `h26_manual`,
`h26_counts`), `h26_survey.sql` (read only, ends in ROLLBACK), `h26_backup.sh <folder>` (cells to change, outside the repo), `h26_apply.sql` (one transaction,
`lock_timeout 5s`; the plan runs once to find the app locks, the locks are taken, then the plan runs **again** under them and must stay inside the locked set.
**ROLLBACK unless `-v apply=1 -v expect=<n>`**. It STOPs if a planned cell differs from what is written or a row other than the planned cells changed),
`h26_restore.sql -v dir=<folder>` (ROLLBACK unless `-v apply=1`; restores only cells that still hold what H26 wrote).
No `audit_logs`; `updated_at` untouched (as H16–H25). The survey reads the tables of the plan once each (manual, not part of the app; `statement_timeout 120s`).
The app gets no new whole-table read: `egress-budget` is green.

## 3. Order (survey → backup → dry run → real → survey; restore if needed)
The backup can hold names and texts written by people: keep the folder outside the repository, and never paste it in a chat, a log or the build log.
```bash
cd ~/Desktop/dbiz3-prod
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h26_survey.sql | tee ~/Desktop/h26-survey-before.txt
```
```bash
BK="$HOME/Desktop/h26-backup-$(date +%Y%m%d-%H%M)"; bash supabase/manual/h26_backup.sh "$BK"
```
```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h26_apply.sql
```
```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v apply=1 -v expect=N -f supabase/manual/h26_apply.sql
```
```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h26_survey.sql | tee ~/Desktop/h26-survey-after.txt
```
`N` = **S2 `rows_to_change`** of the survey. It must equal the backup row count and the dry run's **A2** `planned` = `changed`. Run the backup right before the real run.
If anything changed in between, the real run stops on `expect` and nothing is written.

What to read in the survey: **S1** cells per part and column. **S2** `rows_to_change`. **S3** report counts: notes still holding a marker after the fix, bookings
snapshots with "Dữ liệu mẫu" (not changed), tester experiences per public / owner status, their bookings / chats / messages, descriptions with a marker but no tester
tag, company profiles with a leftover per account status, fake company e-mails, account reasons actually shown (`changed_by` unknown), demo84 files not shown as text.
**S4** ids kept for a decision by hand (no names). **S5** how many of each neutral sentence part 4 writes.
After the real run: S2 = **0**. S4 still lists what was kept on purpose.

Restore (if needed): dry run, then the real run.
```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$BK" -f supabase/manual/h26_restore.sql
```
```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$BK" -v apply=1 -f supabase/manual/h26_restore.sql
```
R1 shows restored / skipped. A cell edited after H26 (a workshop saved its policy, an admin wrote again …) is skipped and listed in R2.
For part 2, restore puts `archived_at` back to NULL for every hidden experience that is still archived.

## 4. Check in the app (after 30 s, the catalog cache)
- A workshop that had "Dữ liệu mẫu: …": edit an experience → "Ghi chú" starts with "hủy trước …".
- Explore / village / AI: no "[T-Hoang-…]" card.
- `/admin/providers/<id>` of a former DEMO84 workshop: "Số đăng ký kinh doanh HKD-HN-0000N", certificate name without "demo84".
- `/admin/agencies/<id>` of a former "[DEMO]" company: name without "[DEMO]", decision history "Duyệt hồ sơ." / "Cần bổ sung hồ sơ.".

## 5. App change that comes with the deploy (no data change)
`/agency/[agencyId]`: a fake business e-mail (h21 definition, now shared in `src/lib/contact/fake-contact.ts`) is left out of `GET /api/prf/agency/[id]` for
**every viewer except the company itself** (workshop, UBND, HDT, other companies). The company still sees the value, with the line "Email này chưa phải email thật,
hãy cập nhật trong hồ sơ.". The edit form is unchanged.

## 6. Later / not in H26
- The team can replace `HKD-HN-0000N` with the workshops' **real** registration numbers later, with a script of the H21 kind (CSV outside the repo, plan, backup,
  apply with `expect`, restore).
- Out of scope, reported only: `/agency/[agencyId]` and `GET /api/prf/agency/[id]` have no sign-in check. A guest who types the URL sees the company's address and
  description (`src/lib/prf/visibility.ts` public base fields).
- Skipped by decision: `villages.source_code`, `user_accounts.email`, the internal JSON keys `demo_dataset` / `illustrative` of `bookings.conditions_snapshot`.
