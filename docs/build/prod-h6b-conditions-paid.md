# PROD guide: Xưởng H6b, columns `bookings.agreed_conditions` and `bookings.paid_reported_at`

Owner of the run: Khánh Linh (human). The agent has **not** run anything on DEV or PROD; it applied, checked, undid and re-applied
the migration on a throw-away local PostgreSQL (`hab_tmp_h6b`, Postgres.app) with synthetic rows (§6).
PROD project ref: **`pdeioligjeksgfnodgzs`**. Run from `~/Desktop/dbiz3-prod` (its `.env.local` holds the PROD values; do not paste them anywhere).

## 1. What the migration does

File: `supabase/migrations/20261208100000_hab_booking_conditions_paid.sql` (forward only, one transaction by `db:migrate`).

| Change | Rule |
|---|---|
| `bookings.agreed_conditions text NULL` | the conditions the workshop typed when it held the place; NULL when none |
| `bookings.paid_reported_at timestamptz NULL` | first time the Tour Agency reported the payment; NULL until then |
| Backfill of `agreed_conditions` | from the **creation** message of each booking ("Đặt chỗ chờ thanh toán: …" or the older "Booking Tạm giữ / On hold / Chờ thanh toán: …"), only when the marker `. Điều kiện đã thống nhất: ` occurs **exactly once** and the rest is not empty. Otherwise NULL, never guessed |
| Backfill of `paid_reported_at` | the **earliest** "Công ty báo đã thanh toán…" message of the booking |

Both backfills write only rows that are still NULL, so they can be repeated. No GRANT is needed: `hab_app` already has table-level
INSERT/UPDATE/DELETE on every `public` table (`20261107043615`) and the policy `hab_server_write`; the check file proves it with `has_column_privilege`.
Lock: `lock_timeout` 5 s (`ADD COLUMN` without a default is a catalog change, no table rewrite).

**Backward compatible.** The application on `main` before H6b does not know the columns and keeps working. So the migration can be applied before the merge.
**The reverse is not true.** The H6b application reads and writes the columns: against a database without them, creating a booking and the "báo đã thanh toán" press fail
("Unmapped persisted field"). So **apply the migration on PROD BEFORE merging or deploying H6b.**

## 2. Read-only survey before the apply (optional, `psql -X`, owner URI)

```sql
SELECT count(*) FILTER (WHERE message_kind='Booking Update') AS booking_update_messages,
       count(*) FILTER (WHERE message_kind='Booking Update' AND text LIKE '%. Điều kiện đã thống nhất: %') AS with_conditions_marker,
       count(*) FILTER (WHERE message_kind='Booking Update' AND text ~ '^(Đặt chỗ chờ thanh toán|Booking (Tạm giữ|On hold|Chờ thanh toán)): '
         AND (length(text)-length(replace(text,'. Điều kiện đã thống nhất: ',''))) = length('. Điều kiện đã thống nhất: ')) AS will_be_backfilled,
       count(*) FILTER (WHERE message_kind='Booking Update' AND text LIKE '%. Điều kiện đã thống nhất: %'
         AND NOT (text ~ '^(Đặt chỗ chờ thanh toán|Booking (Tạm giữ|On hold|Chờ thanh toán)): '
         AND (length(text)-length(replace(text,'. Điều kiện đã thống nhất: ',''))) = length('. Điều kiện đã thống nhất: '))) AS marker_but_stays_null,
       count(DISTINCT booking_id) FILTER (WHERE text LIKE 'Công ty báo đã thanh toán%') AS bookings_with_paid_report
FROM public.chat_messages;
```

`marker_but_stays_null` are conditions that stay only in the (now hidden) chat message; list them if you want to copy them by hand.

## 3. Order (apply before merge)

1. H6b (`feat/xuong-h6b-bo-the-trang-thai`) is pushed and its PR is open. **Do not merge it yet.**
2. Apply **both** H6b migrations on PROD (this file §4 and `docs/build/prod-h6b-slot-label.md`). Every check must pass.
3. Merge H6b.
4. **Manual Deploy on Render.**
5. Run the backfill re-run (§5). It catches every payment report and every condition the OLD application wrote between the apply and the deploy.
6. Run the check file again: "paid reports still missing from the column = 0" must be `t`.

## 4. Apply (dry run → apply → dry run → checks)

```bash
cd ~/Desktop/dbiz3-prod
git fetch origin
git switch feat/xuong-h6b-bo-the-trang-thai && git pull --ff-only
npm ci
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

Expected: `[dry-run] project ref pdeioligjeksgfnodgzs (PROD)`, the two H6b files listed as pending (plus any other file you have not applied: read them first), `OK` for each, last line `rolled back; ledger unchanged`. Anything else, or another ref: stop.

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --target-prod
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

The second dry run must say `0 pending: none`. Checks (read only), with the `PG*` variables of PROD loaded as in `docs/build/prod-migrate-supabase.md` §1.2 B.1:

```bash
psql -X -f supabase/manual/20261208100000_hab_booking_conditions_paid_check.sql
```

Expected: 8 rows, all `t` (before the deploy the last row is `t` only if no payment report was made yet: it becomes meaningful after §5). Then `unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSSLROOTCERT`.

## 5. Backfill re-run (after the deploy)

```bash
psql -X -f supabase/manual/20261208100000_hab_booking_conditions_paid_backfill_rerun.sql
psql -X -f supabase/manual/20261208100000_hab_booking_conditions_paid_check.sql
```

It prints how many rows each statement wrote (both can be 0) and is safe to run twice.

## 6. Undo (only if needed, by hand)

File: `supabase/manual/20261208100000_hab_booking_conditions_paid_undo.sql`: drops both columns and deletes the ledger row, one transaction.
**Roll the application back first** (the H6b application writes the columns). After the H6b deploy no chat message is written any more, so
the conditions and payment reports made since then exist only in these columns. Export them before the undo (read only):

```sql
SELECT booking_id, agreed_conditions, paid_reported_at FROM public.bookings WHERE agreed_conditions IS NOT NULL OR paid_reported_at IS NOT NULL;
```

Afterwards `db:migrate --dry-run` must list the migration as pending again.

## 7. What was verified locally (agent) and what was not

- Verified on `hab_tmp_h6b` with synthetic rows: conditions from all 4 prefixes; the marker twice → NULL; a multi-line condition kept whole; a message without conditions → NULL; two payment reports → the earlier time; the check file all `t`; undo (columns gone, ledger row gone) and apply again; the re-run writes only rows still NULL (2 after clearing them by hand). 20 parallel runs of two simultaneous "báo đã thanh toán" presses on real connections leave one `paid_reported_at` and no message (`tests/postgres-local/concurrency.test.ts`).
- **Not verified:** anything on DEV or PROD, including the ledger table (the local database got an empty `hab_internal.migrations` only to run the undo file), the real `hab_app` role of PROD (read from `20261107043615`, not checked), the exact `--dry-run` output (taken from `migrate.mjs`, not run), and how many PROD messages match the backfill (run §2 first).
- `data/schema.sql` is human-owned and was **not** edited.
