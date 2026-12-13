# PROD guide: H25, demo leftovers survey and the "[DEMO] Nghệ nhân mẫu N" artisan names

Owner of the run: Khánh Linh (human). Written 13/12 by the agent in **overnight mode** (no "DUYỆT" round; the choices it made alone are in §6).
The agent has **not** run anything on DEV or PROD. Every script ran on a throw-away local PostgreSQL (`hab_tmp_h25`, Postgres.app 17, all 23
migrations applied, synthetic seed). PROD project ref: **`pdeioligjeksgfnodgzs`**. Run from `~/Desktop/dbiz3-prod` with the **owner** connection in
the `PG*` variables as in `docs/build/prod-migrate-supabase.md` §1.2 B.1. Branch needed: `fix/h25-ra-soat-demo` (or `main` after the PR).
**No app deploy is needed for the data fix**; the two text fixes in `src/` (§5) arrive with the next normal deploy.

## 1. Why and what changes
The experience detail, "Thông tin & liên hệ", row "Xưởng tổ chức" shows "nghệ nhân [DEMO] Nghệ nhân mẫu 6" for Xưởng chạm gỗ Phúc Mộc. The note comes from
`provider_profile_versions.artisan_names` (jsonb array) of the published version (`src/lib/explore/v3-detail.ts`, H20). H16/H17/H21 cleaned the chat texts,
the status-change reasons, the addresses and the contacts, but not this column; the current `data/seed` has no such names (the PROD rows come from an older load).

`h25_artisan_apply.sql` changes **only** `artisan_names`:

| version | holds a fake name | owner name usable | label | result |
|---|---|---|---|---|
| published (Verified) | yes | yes | `thay` | every fake name → the owner's `user_accounts.full_name`; real names stay; duplicates dropped (owner spelling kept) |
| working (Draft / Pending Verification / Revision Required) | yes | yes | `thay` | same |
| published or working | no | – | `giu` | kept (a working version the workshop already fixed is kept) |
| published or working | yes | no (empty, or itself a marker) | `chu_xuong_khong_ro` | **kept**, listed by `provider_id` for a manual decision |
| any version of a workshop never published | yes | – | `khong_ban_cong_khai` | **kept**, counted and listed |
| Superseded | – | – | – | never looked at |

Fake artisan name (one definition, `supabase/manual/h25_demo_rules.sql`): an element containing `[DEMO]` or `Nghệ nhân mẫu` (case-insensitive). Examples:
`["[DEMO] Nghệ nhân mẫu 6"]` → `["Phan Văn Tiến"]`; `["[DEMO] Nghệ nhân mẫu 1", "[DEMO] Nghệ nhân mẫu 2"]` → `[owner]`; `["Nguyễn Thị Hoa", "[DEMO] Nghệ nhân mẫu 3"]` →
`["Nguyễn Thị Hoa", owner]`.

## 2. Files (`supabase/manual/`, none is a migration)
`h25_demo_rules.sql` (markers, private columns, fake artisan, usable owner, fixed list; session `pg_temp` functions),
`h25_demo_survey.sql` (read only: part 1 scan of every text column, part 2 artisan plan), `h25_artisan_plan.sql` (labels, before/after per version),
`h25_artisan_backup.sh <folder>` (old + planned names of the versions to change, outside the repo), `h25_artisan_apply.sql` (one transaction, `lock_timeout 5s`,
app lock `provider:<id>` of every workshop with a fake name taken before the plan, **ROLLBACK unless `-v apply=1 -v expect=<n>`**),
`h25_artisan_restore.sql -v dir=<folder>` (ROLLBACK unless `-v apply=1`). No `audit_logs`, `updated_at` untouched (as H16–H21).

**Part 1 of the survey is the only full-table scan of H25**, and it is manual: every `text` / `varchar` / `jsonb` (and `text[]` / `varchar[]`) column of every base
table of `public`, found through `information_schema`, scanned **once** each with `~*` against the markers
`DEMO | demo84 | mẫu | giả lập | minh họa | minh hoạ | không phải … thật | Synthetic | fixture | Lorem | example.invalid | Nghệ nhân mẫu | Xưởng N`.
It prints table, column, matching rows and at most 3 distinct examples cut to 60 characters. Columns whose name holds email / phone / contact / password / token
(and otp / verifier / hash / secret) print **the count only**. Skipped: `audit_logs`, every schema but `public` (`hab_internal.*`, `hab_runtime.*`), and expired rows of
`sessions`, `password_reset_tokens`, `registration_otp_challenges`, `registration_resubmission_tokens`. `statement_timeout 120s` per statement; run it at a quiet time.
No app code reads whole tables because of H25 (`egress-budget` unchanged).

## 3. Order (survey → backup → dry run → real → survey; restore if needed)
The backup holds people's names: keep the folder outside the repository; never paste it in a chat, a log or the build log.
Every `psql` starts with the guard `[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] &&`.
```bash
cd ~/Desktop/dbiz3-prod
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h25_demo_survey.sql | tee ~/Desktop/h25-survey-before.txt
BK="$HOME/Desktop/h25-backup-$(date +%Y%m%d-%H%M)"; bash supabase/manual/h25_artisan_backup.sh "$BK"                         # refuses unless PGUSER names the PROD ref
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h25_artisan_apply.sql                              # dry run, ends in ROLLBACK
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v apply=1 -v expect=N -f supabase/manual/h25_artisan_apply.sql     # real; N = S4 versions_to_change
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h25_demo_survey.sql | tee ~/Desktop/h25-survey-after.txt
```
Expected: **S1** columns scanned (149 on the local schema) and columns with a leftover. **S2** one line per column with a leftover; on PROD at least
`provider_profile_versions | artisan_names`. **S3** labels per kind; **S4** `versions_to_change` = backup row count = dry-run **A2** `planned` = `changed`;
**S5** `provider_id` + version + label of every version that changes or is kept for a decision (no names). After the real run: **S4 = 0** and no `thay` in S3; S2 still lists
`artisan_names` only for the versions kept on purpose (`chu_xuong_khong_ro`, `khong_ban_cong_khai`, Superseded). The app caches catalog reads 30 s: after 30 s open
Xưởng chạm gỗ Phúc Mộc's experience and check "Xưởng tổ chức … nghệ nhân <owner name>", the same name as the owner box.

The apply STOPs and changes nothing when: `apply=1` without `expect`; `expect` is not a number or differs from what would change; a planned workshop was not locked
(a fake name appeared between lock and plan: run again); a version ends different from the plan; a planned list is empty, still fake or Superseded.

## 4. Undo
```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$BK" -f supabase/manual/h25_artisan_restore.sql              # dry run
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$BK" -v apply=1 -f supabase/manual/h25_artisan_restore.sql   # real
```
Prints `restored` / `skipped` and the skipped `provider_id` + version: a version is put back only while its `artisan_names` is still exactly what H25 wrote
(a workshop that saved its profile since, or a revision approved since, is skipped and kept). The two text changes of §5 are undone by reverting the commit.

## 5. Code and seed (this branch)
- `src/app/provider/[providerId]/experiences/new/page.tsx`: loading text "Đang tải phiên demo…" → "Đang tải…" (the wording of the other pages).
- `src/app/image-credits/page.tsx`: "… minh họa nghề truyền thống trong dữ liệu mẫu. Ảnh không xác nhận danh tính, cơ sở hay dịch vụ của những nhà cung cấp giả lập. …" →
  "… minh họa nghề truyền thống. Ảnh không xác nhận danh tính, cơ sở hay dịch vụ của bất kỳ nhà cung cấp nào trên trang. …" (the disclaimer stays).
- `data/seed`: **no change needed**: the only markers are synthetic `@example.invalid` e-mails and the internal `villages.source_code` `DEMO-HN-*` (see §6).
- Guard: `tests/unit/h25-no-demo-text.test.ts` scans every `data/seed/*.csv` value and every string / JSX text of `src/` (TypeScript parser), with an explained exception list.

## 6. Open for Khánh Linh ("cần chốt"; in the survey only, nothing changed)
| Leftover | Where it shows | Why not fixed | Proposal |
|---|---|---|---|
| `villages.source_code` `DEMO-HN-*` | API field `village_code` only; no page renders it | `data/` owner decision; code used as an id-like value | keep, or rename to `HN-*` in the seed and by a manual script |
| `@example.invalid` e-mails (`user_accounts`, registration tables, `agency_profiles.contact_info`, `registration_submission_versions.contact_information`) | login e-mails, review screens | synthetic by rule (AGENTS.md rule 3); changing login e-mails breaks logins | keep in seed; on PROD H21 already replaced the workshop contacts |
| "Tệp mẫu không có nội dung." (`src/lib/iac/chat-service.ts`) | 404 of a seed chat attachment | fixed text of spec-IAC #40 (Closed) | keep, or change the spec first |
| `agency_review_records.comments` "Synthetic test account created by db:set-test-passwords" | admin review history of a test agency, only if `db:set-test-passwords` ever ran on PROD (not checked by the agent) | it marks a test account, the survey will say whether any is left | remove with the test account (as H10/H13), not rewrite |
| artisan names with `chu_xuong_khong_ro` / `khong_ban_cong_khai` | – | no usable owner name / not public | type the right name by hand or let the workshop fix it |
| any other column the PROD survey lists | – | the agent has not seen PROD | decide per column; a fix gets its own manual script |

## 7. Verified locally / not verified
Verified on `hab_tmp_h25` by `tests/postgres-local/h25-demo-scan.test.ts` (10 tests, synthetic data): the survey scans every column once, changes nothing, prints
≤ 60-character examples and no personal data (e-mail / phone / contact columns: count only), skips `audit_logs` and expired OTP rows; the artisan plan
(labels, count); backup refuses a folder in the repo and a non-PROD `PGUSER`; dry run changes nothing; `apply=1` needs a matching `expect`; the real run gives exactly
the expected lists (published, working still fake, working fixed by the workshop kept, Superseded kept, unusable owner kept, unpublished kept, nothing else changed);
a second run changes nothing; restore puts back all but a version changed since. **Not verified**: anything on DEV/PROD, the real PROD columns and counts.
