# PROD guide: Xưởng H11, columns `extra_info` (workshop, experience) and `craft_name`

Owner of the run: Khánh Linh (human). The agent has **not** run anything on DEV or PROD; it applied, checked, undid and re-applied
the migration on a throw-away local PostgreSQL (`hab_tmp_h11`, Postgres.app) with synthetic rows (§7).
PROD project ref: **`pdeioligjeksgfnodgzs`**. Run from `~/Desktop/dbiz3-prod` (its `.env.local` holds the PROD values; do not paste them anywhere).

## 1. What the migration does

File: `supabase/migrations/20261209100000_hab_extra_info_craft_name.sql` (forward only, one transaction by `db:migrate`).

| Change | Rule |
|---|---|
| `provider_profiles.extra_info jsonb NULL` | "Thông tin thêm" of the workshop: `[{"label": …, "value": …}]`. NULL = never edited, the old `parking_note` still shows. `[]` = the owner removed every row, nothing shows |
| `experiences.extra_info jsonb NULL` | the same for an experience (old `child_policy`) |
| `provider_profile_versions.craft_name varchar(60) NULL` | the name typed when the craft group is `Other` ("Nghề khác"). **Versioned** like `craft_type`: a change creates a revision that waits for UBND |
| CHECK `provider_extra_info_shape_chk`, `experience_extra_info_shape_chk` | NULL, or an array of at most 10 objects; `label` 1–40 and `value` 1–300 characters, strings with a non-space character. Unique names inside one list are checked by the application only |
| CHECK `provider_craft_name_chk` | `craft_name` is NULL or not blank |
| Backfill | the old text becomes the first row (`Đỗ xe` from `parking_note`, `Trẻ em` from `child_policy`), only where `extra_info` is still NULL and the trimmed text is 1–300 characters. Longer text is **skipped, not cut** |

`parking_note` and `child_policy` stay and are **not** written back by the application (decision 09/12, Q2). No GRANT is needed:
`hab_app` already has table-level INSERT/UPDATE/DELETE on every `public` table (`20261107043615`); the check file proves it with `has_column_privilege`.
Lock: `lock_timeout` 5 s (`ADD COLUMN` without a default is a catalog change, no table rewrite; the backfill touches only rows with old text).

**Backward compatible.** The application on `main` before H11 does not know the columns and keeps working. So the migration can be applied before the merge.
**The reverse is not true.** The H11 application reads and writes the columns: against a database without them, saving a workshop or an experience fails
("Unmapped persisted field"). So **apply the migration on PROD BEFORE merging or deploying H11.**

## 2. Read-only survey before the apply (optional, `psql -X`, owner URI)

```sql
SELECT 'provider_profiles' AS t,
       count(*) FILTER (WHERE btrim(parking_note) <> '' AND length(btrim(parking_note)) <= 300) AS will_be_backfilled,
       count(*) FILTER (WHERE length(btrim(parking_note)) > 300) AS longer_than_300_skipped
FROM public.provider_profiles
UNION ALL
SELECT 'experiences',
       count(*) FILTER (WHERE btrim(child_policy) <> '' AND length(btrim(child_policy)) <= 300),
       count(*) FILTER (WHERE length(btrim(child_policy)) > 300)
FROM public.experiences;
```

`longer_than_300_skipped` keep showing the old column until their owner edits them; list them if you want to shorten them by hand.

## 3. Order (apply before merge)

1. H11 (`feat/xuong-h11-thong-tin-them`) is pushed and its PR is open. **Do not merge it yet.**
2. Apply the migration on PROD (§4). Every check must pass.
3. Merge H11.
4. **Manual Deploy on Render.**
5. Run the backfill re-run (§5). It catches every `parking_note` / `child_policy` the OLD application wrote between the apply and the deploy.
6. Run the check file again: both "… = 0" rows must be `t`.

## 4. Apply (dry run → apply → dry run → checks)

```bash
cd ~/Desktop/dbiz3-prod
git fetch origin
git switch feat/xuong-h11-thong-tin-them && git pull --ff-only
npm ci
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

Expected: `[dry-run] project ref pdeioligjeksgfnodgzs (PROD)`, `20261209100000_hab_extra_info_craft_name.sql` listed as pending (plus any other file you have not applied: read them first), `OK` for it, last line `rolled back; ledger unchanged`. Anything else, or another ref: stop.

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --target-prod
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

The second dry run must say `0 pending: none`. Checks (read only), with the `PG*` variables of PROD loaded as in `docs/build/prod-migrate-supabase.md` §1.2 B.1:

```bash
psql -X -f supabase/manual/20261209100000_hab_extra_info_craft_name_check.sql
```

Expected: 12 rows, all `t`. Then `unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSSLROOTCERT`.

## 5. Backfill re-run (after the deploy)

```bash
psql -X -f supabase/manual/20261209100000_hab_extra_info_craft_name_backfill_rerun.sql
psql -X -f supabase/manual/20261209100000_hab_extra_info_craft_name_check.sql
```

It prints how many rows each statement wrote (both can be 0) and is safe to run twice. It never undoes an owner's emptied list (`[]` is not NULL).

## 6. Undo (only if needed, by hand)

File: `supabase/manual/20261209100000_hab_extra_info_craft_name_undo.sql`: drops the three columns (and their CHECK constraints) and deletes the ledger row, one transaction.
**Roll the application back first** (the H11 application reads and writes the columns). Lists and craft names typed after the deploy exist only in these columns,
and `parking_note` / `child_policy` may be stale (H11 does not write them back). Export first (read only):

```sql
SELECT provider_id, extra_info FROM public.provider_profiles WHERE extra_info IS NOT NULL;
SELECT experience_id, extra_info FROM public.experiences WHERE extra_info IS NOT NULL;
SELECT provider_id, version_no, craft_type, craft_name FROM public.provider_profile_versions WHERE craft_name IS NOT NULL;
```

Afterwards `db:migrate --dry-run` must list the migration as pending again.

## 7. What was verified locally (agent) and what was not

- Verified on `hab_tmp_h11` with synthetic rows (`tests/postgres-local/extra-info.test.ts`, 7 tests): undo (columns gone) then apply; the old text becomes the first row (trimmed); text of 301 characters, blank text and rows already set are left alone; applying twice changes nothing; the re-run catches text written after the migration and never touches an `[]`; it is idempotent; the CHECK constraints refuse a non-array, a non-object item, an empty or blank or missing or non-string name/content, a 41-character name, a 301-character content and 11 rows, and accept 0, 1, 10 rows, a 40/300-character item and SQL NULL; blank `craft_name` refused; the check file is all `t` for `hab_app`; as `hab_app` through the application store: a list is saved, read back, replaced and emptied to `[]`, an experience list likewise, a bad list is a 400 that writes nothing, "Nghề khác" + name creates a Pending revision that copies `craft_name` while the published version keeps NULL, another group clears the name.
- **Not verified:** anything on DEV or PROD, including the ledger table (the local database got an empty `hab_internal.migrations` only to run the undo file), the real `hab_app` role of PROD (read from `20261107043615`, not checked), the exact `--dry-run` output (taken from `migrate.mjs`, not run), and how many PROD rows match the backfill (run §2 first).
- `data/schema.sql` is human-owned and was **not** edited.
