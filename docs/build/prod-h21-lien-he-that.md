# PROD guide: H21, real workshop contacts from the team CSV

Owner of the run: Khánh Linh (human). Decisions of 13/12. The agent has **not** run anything on DEV or PROD and has **not** read the real CSV
(only synthetic CSVs in a temp folder). Every script ran on a throw-away local PostgreSQL (`hab_tmp_h21`, Postgres.app 17, all 23 migrations applied, synthetic seed).
PROD project ref: **`pdeioligjeksgfnodgzs`**. Run from `~/Desktop/dbiz3-prod` with the **owner** connection in the `PG*` variables as in
`docs/build/prod-migrate-supabase.md` §1.2 B.1. Branch needed: `fix/h21-lien-he-that` (or `main` after the PR). **No app deploy is needed**: the pages already hide an empty line.

## 1. Why and what changes
PROD shows `+84900000000` and `demo84-provider-N@example.invalid` in "Thông tin & liên hệ" (workshop page, experience detail) and in the owner card of both pages.
All of these read **only** `provider_profile_versions.contact_information` (jsonb) of the published version (`src/lib/explore/v3-provider.ts:106-107,123`,
`src/lib/explore/v3-detail.ts:164-181`); the owner's name comes from `user_accounts.full_name`, which H21 does not touch (nor the login e-mail).

Only the keys `phone_number` and `business_email` change; every other key of `contact_information` stays. Per CSV row and per field:

| CSV "mới" | stored value | label | result |
|---|---|---|---|
| has a value | anything else | `thay` | replaced (normalised) |
| has a value | the same | `da_dung` | nothing |
| empty | fake | `xoa_gia` | **key removed** → the line is hidden |
| empty | not fake / absent | `giu` | kept |

Fake (one definition, `supabase/manual/h21_contacts_rules.sql`): phone `+84900000000` after normalisation (also `0900000000`, `84900000000`, `+84 900 000 000`);
e-mail ending `@example.invalid` or starting `demo84-`. Phone normalisation: drop spaces, dots, dashes, brackets; 9 digits starting 3/5/7/8/9 → `+84…` (leading 0 lost by Excel);
`0…` → `+84…`; `84…` → `+84…`; must then match `^\+84[1-9][0-9]{8,9}$` (no 0 right after `+84`: `+84 0912 345 678` STOPs). E-mail: trim, lower case, `local@domain.tld`.

Versions: the **published** one (Verified) and the **working** one (Draft / Pending Verification / Revision Required). The working version is changed only where it still holds the
published value or a fake value; if the workshop typed its own value it is kept (`giu_xuong_tu_doi`, counted separately). Superseded versions are never touched.
A workshop without a published version is listed as `khong_ban_cong_khai` and not changed.

The scripts **STOP and change nothing** on: a wrong header line, an empty / duplicate / unknown `provider_id`, an invalid phone, an invalid e-mail, a fake new phone or e-mail,
or a version whose `contact_information` is not a JSON object. The message names the CSV line, the `provider_id` and the column, **never the value**.
`dien_thoai_hien_tai`, `email_hien_tai` and `du_lieu_gia` are read but not used (current values come from the database).

## 2. Files (`supabase/manual/`, none is a migration)
`h21_contacts_rules.sql` (fake + normalisation), `h21_contacts_load.sql` (CSV → temp table, all STOP checks), `h21_contacts_plan.sql` (labels, before/after per version),
`h21_contacts_survey.sql` (read only, counts and labels), `h21_contacts_backup.sh <csv> <folder>` (old + planned contact of the versions to change, outside the repo),
`h21_contacts_apply.sql` (one transaction, app lock `provider:<id>`, **ROLLBACK unless `-v apply=1 -v expect=<n>`**), `h21_contacts_restore.sql -v dir=<folder>` (ROLLBACK unless `-v apply=1`).
No `audit_logs`, `updated_at` untouched (as H16–H18).

## 3. Order (survey → backup → dry run → real → survey; restore if needed)
The CSV holds real contacts: keep it and the backup folder outside the repository, never paste them in a chat, a log or the build log.
Every `psql` starts with the guard `[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] &&`.
```bash
cd ~/Desktop/dbiz3-prod
CSV="$HOME/Desktop/xuong-lien-he.csv"
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v csv="$CSV" -f supabase/manual/h21_contacts_survey.sql | tee ~/Desktop/h21-survey-before.txt
BK="$HOME/Desktop/h21-backup-$(date +%Y%m%d-%H%M)"; bash supabase/manual/h21_contacts_backup.sh "$CSV" "$BK"     # refuses unless PGUSER names the PROD ref
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v csv="$CSV" -f supabase/manual/h21_contacts_apply.sql                              # dry run, ends in ROLLBACK
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v csv="$CSV" -v apply=1 -v expect=N -f supabase/manual/h21_contacts_apply.sql     # real; N = S3 versions_to_change
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v csv="$CSV" -f supabase/manual/h21_contacts_survey.sql | tee ~/Desktop/h21-survey-after.txt
```
Check before the real run: survey **S3** `versions_to_change` = backup row count = dry-run **A2** `planned` = `changed`. **S2** shows the labels per field; **S4** the number of
workshops that will have to fill in the phone / e-mail again when they next save their profile (the form requires both); **S5** lists `provider_id` + label (no values).
After the real run the survey must show **S3 = 0** and no `thay` / `xoa_gia` in S2. The app caches catalog reads 30 s: reload a workshop page after 30 s and check, as an agency,
"Thông tin & liên hệ" and the owner card (a removed value hides its line; a guest still sees no phone / e-mail).

## 4. Undo
```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$BK" -f supabase/manual/h21_contacts_restore.sql              # dry run
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$BK" -v apply=1 -f supabase/manual/h21_contacts_restore.sql   # real
```
Prints `restored` / `skipped` and the skipped `provider_id` + version: a version is put back only while its phone and e-mail are still exactly what H21 wrote
(a workshop that saved its profile since, or a revision approved since, is skipped and kept).

## 5. Verified locally / not verified
Verified on `hab_tmp_h21` by `tests/postgres-local/h21-contacts.test.ts` (19 tests, synthetic CSV): normalisation and fake rules; survey changes nothing and prints no value;
needs-refill count; STOP on 8 kinds of bad CSV (value never printed, nothing changed); Excel CSV (BOM, CRLF) = same plan; backup refuses a folder in the repo and a non-PROD
`PGUSER`; dry run changes nothing; `apply=1` needs a matching `expect`; real run changes exactly the planned versions (published, working, own value kept, Superseded and
workshops outside the CSV untouched, other keys kept, still JSON objects); second run changes nothing; restore puts back all but a version changed since.
`tests/unit/h21-lien-he-trong.test.ts` pins that a missing key hides the line on the three places (behaviour already on main).
**Not verified:** anything on DEV/PROD, the real CSV (not seen by the agent), real numbers.
