# PROD guide: Xưởng E2 write access to `experience_slots`

Owner of the run: Khánh Linh (human). The agent has **not** run anything on DEV or PROD; it only applied the migration, the
check and the undo on a throw-away local PostgreSQL (`hab_tmp_xuong_e2`, Postgres.app) and ran the app tests against it
connected as the restricted `hab_app` role.
PROD project ref: **`pdeioligjeksgfnodgzs`**. Run from `~/Desktop/dbiz3-prod` (its `.env.local` holds the PROD values; do not paste them anywhere).

## 1. What the migration does

File: `supabase/migrations/20261203110000_hab_experience_slots_write.sql` (forward only, in one transaction by `db:migrate`).

| Change | Rule |
|---|---|
| `GRANT INSERT, UPDATE, DELETE ON public.experience_slots TO hab_app` | the table was created read only by `20261118120000` (`GRANT SELECT` + policy `hab_backend_select`) |
| policies `hab_backend_insert`, `hab_backend_update`, `hab_backend_delete` | `TO hab_app`, `WITH CHECK (true)` / `USING (true)` (same pattern as `20261125100000`); each is `DROP POLICY IF EXISTS` first, so the file can be re-run |

No column, row or constraint changes. Nothing is granted to `anon`, `authenticated` or `PUBLIC`. Lock: `lock_timeout` 5 s in the file.

**Backward compatible.** The application on `main` before E2 only reads `experience_slots`. It keeps working unchanged after the
migration is applied (the read grant and `hab_backend_select` are not touched). So the migration can be applied at any time before
the E2 application is deployed, and the old application can stay deployed for as long as you like afterwards.

**The reverse is not true.** The E2 application writes `experience_slots`. If it runs against a database **without** this migration,
workshops cannot save a slot: creating an experience answers 503 "Chưa lưu được các ca: hệ thống chưa cấp quyền ghi ca cho ứng dụng"
and nothing is created; editing slots answers the same 503; editing anything else still works. So **apply the migration on PROD
BEFORE merging or deploying E2.**

## 2. Order (apply before merge)

1. E2 (`fix/xuong-e2-ca-gio`) is pushed and its PR is open. **Do not merge it yet.**
2. Run §3 on PROD. Every check must pass.
3. Merge E2. Deploy as usual.
4. If anything is wrong after step 2 and before step 3: §4 (undo). After step 3 prefer a new fix over the undo (owners may already have saved slots).

## 3. Apply (dry run → apply → dry run → checks)

```bash
cd ~/Desktop/dbiz3-prod
git fetch origin
git switch fix/xuong-e2-ca-gio && git pull --ff-only
npm ci
```

Dry run (applies in a transaction, then ROLLBACK; the ledger is not written):

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

Expected (from `scripts/db/migrate.mjs`, not run by the agent): `[dry-run] project ref pdeioligjeksgfnodgzs (PROD); nothing will be committed`; `[dry-run] N applied in the ledger, M pending: …20261203110000_hab_experience_slots_write.sql` (plus any other file you have not applied yet, for example `20261203100000_hab_workshop_highlights_profile_visibility.sql` if D2 is not applied: read them before going on); `[dry-run] OK    <name>` for each; last line `[dry-run] rolled back; ledger unchanged`. Any `[dry-run] ERROR`, or another project ref: stop.

Apply:

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --target-prod
```

Expected: `[apply] project ref pdeioligjeksgfnodgzs (PROD)` and `Applied: 20261203110000_hab_experience_slots_write.sql`.

Dry run again (must report `0 pending: none`):

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

Checks (read only). Load the `PG*` variables of **PROD** into this shell with the snippet of `docs/build/prod-migrate-supabase.md` §1.2 B.1 (run from `~/Desktop/dbiz3-prod`; it prints only the ref), and confirm it prints `ref: pdeioligjeksgfnodgzs` before going on:

```bash
psql -X -f supabase/manual/20261203110000_hab_experience_slots_write_check.sql
```

Expected: 8 rows, `ok` = `t` on every one (`has_table_privilege` for INSERT, UPDATE, DELETE and SELECT of `hab_app`; row level security on; the four policies; nothing granted to `PUBLIC`, `anon`, `authenticated`). Then clear the variables: `unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSSLROOTCERT`.

Optional, read only, after the apply: `npm run db:check:app` (looks at the `hab_app` connection without printing credentials).

## 4. Undo (only if needed, by hand)

File: `supabase/manual/20261203110000_hab_experience_slots_write_undo.sql`: drops the three write policies, revokes `INSERT, UPDATE, DELETE` from `hab_app` and deletes the ledger row, in one transaction. It does **not** delete slot rows: slots the workshops already saved stay, and the old application reads them like any other slot.
If the E2 application is already deployed, roll the application back first (after the undo it cannot save slots: §1, "The reverse is not true"). Count what exists (read only):

```bash
psql -X -c "SELECT count(*) AS slots, count(DISTINCT experience_id) AS experiences_with_slots FROM public.experience_slots"
```

Then `psql -X -f supabase/manual/20261203110000_hab_experience_slots_write_undo.sql`. Afterwards run `CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run`: the migration must be listed as pending again, and the check file must report `f` on the three write rows and `t` on the SELECT row.

## 5. What was verified locally (agent) and what was not

- Verified on `hab_tmp_xuong_e2`, with every statement running as `hab_app` (`options=-c role=hab_app`): with the migration, creating an experience writes its slots in the same unit of work; add, change and delete of slots, a duration change that re-times them, the lock of a slot with a future booking and 20 parallel runs of "edit the slot" against "create a booking on it" (never a booking at a deleted slot); after the undo, creating an experience answers 503 with the clear message and leaves no experience behind (rolled back), a slot edit answers 503, other edits and all reads still work; the check file is all true after the apply and shows the three write rows false after the undo; the migration can be applied twice. See `tests/postgres-local/experience-slots.test.ts`.
- **Not verified:** anything on DEV or PROD, including the ledger row (the local database has no `hab_internal.migrations`: the test creates an empty one only to run the undo file), the real `hab_app` role of PROD (read from `20261107043615` and `20261118120000`, not checked), and the exact `--dry-run` output (taken from the source of `migrate.mjs`, not run).
- `data/schema.sql` is human-owned and was **not** edited.
