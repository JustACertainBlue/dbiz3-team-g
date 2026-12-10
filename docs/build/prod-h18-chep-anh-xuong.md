# PROD guide: H18, copy workshop images into each experience (run BEFORE merging H18)

Owner of the run: Khánh Linh (human). Decision of 10/12. The agent has **not** run anything on DEV or PROD; it ran every script on a throw-away local PostgreSQL
(`hab_tmp_h18`, Postgres.app 17, all 22 migrations applied) with the synthetic seed plus 3 extra rows (a PDF, a duplicate, a new image). PROD project ref: **`pdeioligjeksgfnodgzs`**.
Run from `~/Desktop/dbiz3-prod` with the **owner** connection in the `PG*` variables as in `docs/build/prod-migrate-supabase.md` §1.2 B.1. Branch needed: `fix/xuong-h18-xem-truoc-dong-bo` (or `main` after the PR).

## 1. Why
H18 stops the experience page from appending the workshop's images. To keep what pages show today (e.g. Xưởng nón Mai Khê, 4 images), every workshop image the old page appended
becomes a `profile_media` row of that experience: **same `file_id`** (no new file, Storage untouched), `display_order` after the experience's own images in the order the page showed,
`category` from `provider_version_media.category`. Skipped: files the page could not show (not `image/*`, or no servable key), a file the experience already has, and experiences without a public page (archived, workshop not Verified, …).
Idempotent: `profile_media_id` = md5(experience, file), so a second run inserts 0.

## 2. Files (`supabase/manual/`, none is a migration)
`h18_images_survey.sql` (counts, before/after, 5 examples), `h18_images_backup.sh <folder>` (the rows to insert, CSV, outside the repo), `h18_images_apply.sql` (one transaction, **ROLLBACK unless `-v apply=1`**, checks inserted = planned and per-experience image counts),
`h18_images_restore.sql -v dir=<folder>` (deletes exactly the copied rows still unchanged), `h18_images_sets.sql` (helper).

## 3. Order (survey → backup → dry run → real → survey → restore if needed)
Every `psql` starts with the guard `[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] &&`.
```bash
cd ~/Desktop/dbiz3-prod
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h18_images_survey.sql | tee ~/Desktop/h18-survey-before.txt
bash supabase/manual/h18_images_backup.sh ~/Desktop/h18-backup-$(date +%Y%m%d)      # refuses unless PGUSER names the PROD ref
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h18_images_apply.sql              # dry run, ends in ROLLBACK
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v apply=1 -f supabase/manual/h18_images_apply.sql   # real
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h18_images_survey.sql              # H1 rows_to_insert must be 0
```
Check: survey **H1** `rows_to_insert` = backup row count = dry-run `planned` = `inserted`; **H2** before + add = after; **H3** the 5 examples (Mai Khê should become 4 after); **H4** skipped files you expect.
Then deploy H18 and open "Khâu nón lá mini cùng thợ làng": the page shows the same images as before and the "Sửa" form shows the same images in the same order.
The app caches catalog reads 30 s: reload after 30 s.

## 4. Undo
```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir=$HOME/Desktop/h18-backup-YYYYMMDD -f supabase/manual/h18_images_restore.sql
```
Prints `removed` / `skipped` (skipped = rows the owner edited in "Sửa trải nghiệm" since; kept). Undo is only meaningful while the OLD code is deployed (the new code never shows workshop images).

## 5. Verified locally / not verified
Verified on `hab_tmp_h18` by `tests/postgres-local/h18-images-copy.test.ts` (8 tests): survey changes nothing; backup = plan; dry run changes nothing; real run inserts only planned rows (no new `stored_files`, category kept, PDF not copied);
**gallery of the new code == gallery of the old code for every experience with a page** (same files, same order); second run inserts 0; restore removes exactly the copied rows.
**Not verified:** anything on DEV/PROD, real numbers, http(s)/odd `storage_key` rows on PROD (rule copied from `imageRef()`; the survey H4 shows what is skipped).
