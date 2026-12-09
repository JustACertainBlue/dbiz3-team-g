# PROD guide: Xưởng H15, columns `faq` (workshop, experience)

Owner of the run: Khánh Linh (human). The agent has **not** run anything on DEV or PROD; it applied, checked, undid and re-applied
the migration on a throw-away local PostgreSQL (`hab_tmp_h15`, Postgres.app) with the synthetic seed (§6).
PROD project ref: **`pdeioligjeksgfnodgzs`**. Run from `~/Desktop/dbiz3-prod` (its `.env.local` holds the PROD values; do not paste them anywhere).

## 1. What the migration does

File: `supabase/migrations/20261209110000_hab_faq.sql` (forward only, one transaction by `db:migrate`; it comes after H11's `20261209100000`).

| Change | Rule |
|---|---|
| `provider_profiles.faq jsonb NULL` | "Câu hỏi thường gặp" of the workshop: `[{"q": …, "a": …}]`. NULL = never saved, the public page shows the generated questions. `[]` = the owner deleted every row, the section and its tab are hidden |
| `experiences.faq jsonb NULL` | the same for an experience |
| CHECK `provider_faq_shape_chk`, `experience_faq_shape_chk` | NULL, or an array of at most 10 objects; `q` 1–120 and `a` 1–600 characters, strings with a non-space character. Unique questions inside one list are checked by the application only |
| Backfill | **none**: every row starts NULL |

No GRANT is needed: `hab_app` already has table-level INSERT/UPDATE/DELETE on every `public` table (`20261107043615`); the check file proves it with `has_column_privilege`.
Lock: `lock_timeout` 5 s (`ADD COLUMN` without a default is a catalog change, no table rewrite).

**Backward compatible.** The application on `main` before H15 does not know the columns and keeps working. So the migration can be applied before the merge.
**The reverse is not true.** The H15 application reads and writes the columns: against a database without them, saving a workshop or an experience fails
("Unmapped persisted field"). So **apply the migration on PROD BEFORE merging or deploying H15.**

## 2. Order (apply before merge)

1. H15 (`feat/xuong-h15-cau-hoi-thuong-gap`) is pushed and its PR is open. **Do not merge it yet.**
2. Apply the migration on PROD (§3). Every check must pass.
3. Merge H15.
4. **Manual Deploy on Render.**
5. Nothing else: there is no backfill and no re-run.

## 3. Apply (dry run → apply → dry run → checks)

```bash
cd ~/Desktop/dbiz3-prod
git fetch origin
git switch feat/xuong-h15-cau-hoi-thuong-gap && git pull --ff-only
npm ci
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

Expected: `[dry-run] project ref pdeioligjeksgfnodgzs (PROD)`, `20261209110000_hab_faq.sql` listed as pending (plus any other file you have not applied: read them first), `OK` for it, last line `rolled back; ledger unchanged`. Anything else, or another ref: stop.

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --target-prod
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

The second dry run must say `0 pending: none`. Checks (read only), with the `PG*` variables of PROD loaded as in `docs/build/prod-migrate-supabase.md` §1.2 B.1:

```bash
psql -X -f supabase/manual/20261209110000_hab_faq_check.sql
```

Expected: 7 rows, all `t`. Then `unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSSLROOTCERT`.

## 4. After the deploy: what to look at

- A workshop that never saved a FAQ still shows the generated questions on its public page (nothing changed for it).
- Edit a test workshop: "Sửa hồ sơ xưởng" opens with the generated questions already in the block; "Lưu hồ sơ" stays dimmed until something changes; saving another field leaves `faq` NULL:

```sql
SELECT provider_id, faq FROM public.provider_profiles WHERE faq IS NOT NULL;   -- only workshops whose owner changed the block
```

- Deleting every question and saving gives `[]` (not NULL); the workshop page then has no "Câu hỏi thường gặp" tab and no section.

## 5. Undo (only if needed, by hand)

File: `supabase/manual/20261209110000_hab_faq_undo.sql`: drops the two columns (and their CHECK constraints) and deletes the ledger row, one transaction.
**Roll the application back first** (the H15 application reads and writes the columns). Lists typed after the deploy exist only in these columns. Export first (read only):

```sql
SELECT provider_id, faq FROM public.provider_profiles WHERE faq IS NOT NULL;
SELECT experience_id, faq FROM public.experiences WHERE faq IS NOT NULL;
```

Afterwards `db:migrate --dry-run` must list the migration as pending again.

## 6. What was verified locally (agent) and what was not

- Verified on `hab_tmp_h15` (`tests/postgres-local/faq.test.ts`, 5 tests): undo (columns and ledger row gone) then apply, applied twice with no change and every row NULL; the CHECK constraints refuse a non-array, a non-object item, an empty or blank or missing or non-string `q` / `a`, a 121-character `q`, a 601-character `a` and 11 rows, and accept 0, 1, 10 rows, a 120/600-character item and SQL NULL; the check file is 7/7 `t` for `hab_app`; as `hab_app` through the application store: a list is saved, read back, replaced and emptied to `[]`, an experience list likewise, a bad list is a 400 that writes nothing, a save that does not send `faq` leaves NULL, `GET` gives `faq_default`.
- **Not verified:** anything on DEV or PROD, including the ledger table (the local database got an empty `hab_internal.migrations` only to run the undo file), the real `hab_app` role of PROD (read from `20261107043615`, not checked), and the exact `--dry-run` output (taken from `migrate.mjs`, not run).
- `data/schema.sql` is human-owned and was **not** edited. Backlog: add the two columns there.
