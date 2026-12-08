# PROD guide: Xưởng H4 activity types (`experiences.categories`, `experiences.category_other`)

Owner of the run: Khánh Linh (human). The agent has **not** run anything on DEV or PROD; it applied the migration, the check and
the undo only on a throw-away local PostgreSQL (`hab_tmp_h4`, Postgres.app, cloned from `hab_tmp_xuong_e2`) and ran the app tests
against it. PROD project ref: **`pdeioligjeksgfnodgzs`**. Run from `~/Desktop/dbiz3-prod` (its `.env.local` holds the PROD values; do not paste them anywhere).

## 1. What the migration does

File: `supabase/migrations/20261208100000_hab_experience_categories.sql` (forward only, one transaction by `db:migrate`, `lock_timeout` 5 s).

| Change | Type | Rule |
|---|---|---|
| `experiences.categories` | `text[] NOT NULL DEFAULT '{}'` | `experience_categories_chk`: `cardinality >= 1` and `categories <@` the five values. Backfilled `ARRAY[category]` for every row |
| `experiences.category_other` | `varchar(60)` NULL | `experience_category_other_chk`: NULL or not blank after `btrim` |
| trigger `experiences_sync_categories_trg` (function `experiences_sync_categories`, SECURITY INVOKER) | BEFORE INSERT OR UPDATE | INSERT with empty `categories` → `ARRAY[category]`; UPDATE that changes `category` but not `categories` (old code) → `ARRAY[NEW.category]`; always `category = categories[1]`; a duplicate element raises `experience_categories_distinct` |

The old `category` column and `experience_category_chk` stay. **Backward compatible: apply BEFORE merging H4.** The application on `main`
only reads and writes `category`; with the migration present it keeps working (tested: insert and update with only `category`).
Dropping `category` and the trigger is left for a later round, after every deployed version reads `categories`.

## 2. Order

1. H4 is pushed and its PR is open. **Do not merge yet.**
2. Run §3 on PROD. Every check must pass.
3. Merge H4, deploy as usual.
4. If something is wrong after step 2 and before step 3: §4 (undo). After step 3 prefer a new fix: owners may already have chosen several types.

## 3. Apply (dry run → apply → dry run → checks)

```bash
cd ~/Desktop/dbiz3-prod
git fetch origin
git switch feat/xuong-h4-loai-hoat-dong && git pull --ff-only
npm ci
```

Dry run (applies in a transaction, then ROLLBACK):

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

Apply:

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --target-prod
```

Dry run again (must report `0 pending: none`):

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

Checks (read only; load the `PG*` variables of PROD as in `docs/build/prod-migrate-supabase.md` §1.2 B.1 and confirm `ref: pdeioligjeksgfnodgzs`):

```bash
psql -X -f supabase/manual/20261208100000_hab_experience_categories_check.sql
```

Expected: 12 rows, `ok` = `t` on every one (columns, constraints, trigger, backfill, `has_table_privilege` and `has_column_privilege` of `hab_app`). After owners use the screen, rows 6 and 8 may turn `f`: that is data, not a fault.

## 4. Undo (only if needed, by hand)

File: `supabase/manual/20261208100000_hab_experience_categories_undo.sql`: drops the trigger and function first, then the two CHECKs and the two columns, and deletes the ledger row, in one transaction. Dropping the columns deletes extra types and "Khác" texts owners saved; `category` keeps the first type. If the H4 application is already deployed, roll the application back first (after the undo it cannot save `categories`). Count what would be lost (read only):

```bash
psql -X -c "SELECT count(*) FILTER (WHERE cardinality(categories) > 1) AS several_types, count(*) FILTER (WHERE category_other IS NOT NULL) AS with_other FROM public.experiences"
```

Afterwards `db:migrate --dry-run` must list the migration as pending again.

## 5. What was verified locally (agent) and what was not

- Verified on `hab_tmp_h4` as `hab_app` (`options=-c role=hab_app`): migration applies and re-applies; check file 12/12 true; old-style insert/update (only `category`) fills `categories`; several types, `category_other`, duplicates, unknown values, blank and over-long "Khác" behave as above; the service writes and reads `text[]` through the application store (string literal `{"A","B"}` in, array out); undo then re-apply works.
- **Not verified:** anything on DEV or PROD; the ledger row and `db:migrate` itself (the local database has no real ledger; a scratch one was created only to run the undo file).
- `data/schema.sql` is human-owned and was **not** edited (same as D2/E2); the migration is ahead of it. Backlog: add the two columns there.
- Later round: drop `experiences.category` and the trigger.
