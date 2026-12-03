# PROD guide: Xưởng D2 columns (`provider_profiles.highlights`, `experiences.show_on_profile`)

Owner of the run: Khánh Linh (human). The agent has **not** run anything on DEV or PROD; it only applied the migration, the
check and the undo on a throw-away local PostgreSQL (`hab_tmp_xuong_d`, Postgres.app) and ran the app tests against it.
PROD project ref: **`pdeioligjeksgfnodgzs`**. Run from `~/Desktop/dbiz3-prod` (its `.env.local` holds the PROD values; do not paste them anywhere).

## 1. What the migration does

File: `supabase/migrations/20261203100000_hab_workshop_highlights_profile_visibility.sql` (forward only, in one transaction by `db:migrate`).

| Change | Type | Rule |
|---|---|---|
| `provider_profiles.highlights` | `jsonb`, nullable, no default | `provider_highlights_shape_chk`: NULL, or an array of 1–4 items, each a non-empty string or an object with a non-empty string `title` and, when present, a string `sub` (same rule as `villages.highlights`) |
| `experiences.show_on_profile` | `boolean NOT NULL DEFAULT true` | constant default: no table rewrite, every existing experience stays visible |

Additive only. No existing column, row or constraint changes. Lock: two short `ALTER TABLE` (`lock_timeout` 5 s in the file).
The old application keeps working with the new columns present (it ignores them), so **apply before merging D2**.

## 2. Order (apply before merge)

1. D1 (`fix/xuong-d-sua-ho-so`) is merged or at least pushed; D2 (`fix/xuong-d2-cot-moi`) is pushed and its PR is open. **Do not merge D2 yet.**
2. Run §3 on PROD. All checks must pass.
3. Merge D2. Deploy as usual.
4. If anything is wrong after step 2 and before step 3: §4 (undo). After step 3 prefer a new fix over the undo (owners may already have typed data).

## 3. Apply (dry run → apply → dry run → checks)

```bash
cd ~/Desktop/dbiz3-prod
git fetch origin
git switch fix/xuong-d2-cot-moi && git pull --ff-only
npm ci
```

Dry run (applies in a transaction, then ROLLBACK; the ledger is not written):

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

Expected (from `scripts/db/migrate.mjs`, not run by the agent): `[dry-run] project ref pdeioligjeksgfnodgzs (PROD); nothing will be committed`; `[dry-run] N applied in the ledger, M pending: …20261203100000_hab_workshop_highlights_profile_visibility.sql` (plus any other file you have not applied yet: read them before going on); `[dry-run] OK    <name>` for each; last line `[dry-run] rolled back; ledger unchanged`. Any `[dry-run] ERROR`, or another project ref: stop.

Apply:

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --target-prod
```

Expected: `[apply] project ref pdeioligjeksgfnodgzs (PROD)` and `Applied: 20261203100000_hab_workshop_highlights_profile_visibility.sql`.

Dry run again (must report `0 pending: none`):

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

Checks (read only). Load the `PG*` variables of **PROD** into this shell with the snippet of `docs/build/prod-migrate-supabase.md` §1.2 B.1 (run from `~/Desktop/dbiz3-prod`; it prints only the ref), and confirm it prints `ref: pdeioligjeksgfnodgzs` before going on:

```bash
psql -X -f supabase/manual/20261203100000_hab_workshop_highlights_profile_visibility_check.sql
```

Expected: 8 rows (5 on the columns, 3 on the `hab_app` role and its SELECT/UPDATE privilege on the two new columns), `ok` = `t` on every one. Then the constraint check, which must fail and change nothing:

```bash
psql -X -c "BEGIN; UPDATE public.provider_profiles SET highlights = '[1]'::jsonb WHERE provider_id = (SELECT provider_id FROM public.provider_profiles LIMIT 1); ROLLBACK;"
```

Expected: `ERROR: … violates check constraint "provider_highlights_shape_chk"`. Then clear the variables: `unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSSLROOTCERT`.

## 4. Undo (only if needed, by hand)

File: `supabase/manual/20261203100000_hab_workshop_highlights_profile_visibility_undo.sql`: drops the constraint and both columns and deletes the ledger row, in one transaction.
**It deletes what owners typed in the two columns.** First count (read only):

```bash
psql -X -c "SELECT count(*) AS profiles_with_highlights FROM public.provider_profiles WHERE highlights IS NOT NULL" -c "SELECT count(*) AS hidden_experiences FROM public.experiences WHERE show_on_profile = false"
```

If both are 0 (or you accept losing them): `psql -X -f supabase/manual/20261203100000_hab_workshop_highlights_profile_visibility_undo.sql`. Afterwards run `CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run`: the migration must be listed as pending again. If D2 code is already deployed, roll the application back first (it writes the columns on Save).

## 5. What was verified locally (agent) and what was not

- Verified on `hab_tmp_xuong_d`: migration applies; the five checks return `t`; `'[1]'` and a five-item array are refused by `provider_highlights_shape_chk`; the undo removes both columns and the migration applies again afterwards; `tests/postgres-local/workshop-columns.test.ts` (the service writes `'true'/'false'`, JSON text, `''`→NULL and `'1965'` into the real column types).
- **Not verified:** anything on DEV or PROD, including the ledger row (the local database has no `hab_internal.migrations`: it was migrated by running the files with `psql`), the `hab_app` privileges on PROD for the new columns: migration `20261107043615` grants `SELECT` on all public tables and `INSERT, UPDATE, DELETE` per table (table-level, so new columns are covered), but that is read from the file, not checked on PROD (`npm run db:check:app` after the apply is a read-only way to look); and the exact `--dry-run` output (taken from the source of `migrate.mjs`, not run).
- `data/schema.sql` is human-owned and was **not** edited; it does not list the two columns (it already lacked `founded_year` and `parking_note`).
