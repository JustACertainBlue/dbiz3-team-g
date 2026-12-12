# PROD guide: H19, column `bookings.source_request_message_id` (booking made from a request card)

Owner of the run: Khánh Linh (human). The agent has **not** run anything on DEV or PROD, and has **not** run this migration on any
PostgreSQL (no local PostgreSQL on the agent's machine): it is checked by reading only, and by the fixture-store tests.
PROD project ref: **`pdeioligjeksgfnodgzs`**. Run from `~/Desktop/dbiz3-prod` (its `.env.local` holds the PROD values; never paste them anywhere).
Every `psql` line starts with the guard `[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] &&`: it runs only when the loaded user is the
PROD pooler user `<role>.pdeioligjeksgfnodgzs`.

## 1. What the migration does

File: `supabase/migrations/20261212100000_hab_booking_source_request.sql` (forward only, one transaction by `db:migrate`).

| Change | Rule |
|---|---|
| `bookings.source_request_message_id uuid NULL` | the "Yêu cầu báo giá" card (`chat_messages`, kind `Quote Request`) a workshop created this Booking from; NULL for every other Booking |
| FK → `chat_messages(message_id)` `ON DELETE RESTRICT` | a request card that a Booking was made from cannot be deleted |
| `bookings_source_request_uq` unique partial index (`WHERE … IS NOT NULL`) | at most one Booking per request card (the app also refuses a second one with 409 `REQUEST_USED`) |

No backfill (old Bookings stay NULL: which request they came from was never stored). No GRANT: `hab_app` already has table-level
INSERT/SELECT/UPDATE on `public.bookings`; the check file proves it. Lock: `lock_timeout` 5 s; `ADD COLUMN` without a default is a
catalog change (no table rewrite); the index is built on a column that is NULL everywhere, so it is quick on the current table size.

**Backward compatible.** The application on `main` before H19 does not know the column and keeps working, so the migration can be applied before the merge.
**The reverse is not true.** The H19 application writes and reads the column: against a database without it, creating a Booking
fails ("Unmapped persisted field: bookings.source_request_message_id"). So **apply on PROD BEFORE merging or deploying H19.**

H19 adds no other database change. The automatic chat cards use existing columns (`chat_messages` kind `Booking Update`,
`sender_user_id` NULL for the expiry card, `chat_sessions.source = 'Booking'`: all allowed by the initial schema checks).

## 2. Order (apply before merge)

1. H19 (`fix/h19-chat-toan-man-tin-tu-dong`) is pushed and its PR is open. **Do not merge it yet.**
2. Apply the migration on PROD (§3). Every check must be `t`.
3. Merge H19.
4. **Manual Deploy on Render.**
5. Run the check file again (§3, last command).

## 3. Apply (dry run → apply → dry run → checks)

```bash
cd ~/Desktop/dbiz3-prod
git fetch origin
git switch fix/h19-chat-toan-man-tin-tu-dong && git pull --ff-only
npm ci
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

Expected: `[dry-run] project ref pdeioligjeksgfnodgzs (PROD)`, `20261212100000_hab_booking_source_request.sql` listed as pending
(plus any other file you have not applied: read those first), `OK`, last line `rolled back; ledger unchanged`. Anything else, or another ref: stop.

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --target-prod
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

The second dry run must say `0 pending: none`. Checks (read only), with the `PG*` variables of PROD loaded as in
`docs/build/prod-migrate-supabase.md` §1.2 B.1:

```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/20261212100000_hab_booking_source_request_check.sql
```

Expected: 7 rows, all `ok = t` (column uuid and nullable; FK to `chat_messages`; unique partial index; `hab_app` INSERT and SELECT
on the column; no grant to PUBLIC / anon / authenticated; every linked Booking points at a `Quote Request` message). Then
`unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSSLROOTCERT`.

## 4. After the deploy: what to look at (browser, 1440 px)

- `/messages` as the workshop and as the agency: the list fills the screen under the nav; the thread scrolls on its own.
- Create a Booking from a chat: one "Đặt chỗ chờ thanh toán" card appears in that chat for both sides (agency: one unread).
- A pair with no Active chat (never chatted, or the chat was Closed): the new Booking opens a new Active chat (source `Booking`).
- Old plain-text "Booking Update" messages written before H6b stay hidden, as now.

## 5. Undo (only if H19 must be taken back)

Roll the **application** back first (revert the H19 merge, Manual Deploy): the H19 application needs the column.
The undo drops the column, so which Booking was made from which request is lost: export it first.

```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -c "\copy (SELECT booking_id, source_request_message_id FROM public.bookings WHERE source_request_message_id IS NOT NULL) TO '$HOME/Desktop/h19-source-request-$(date +%Y%m%d-%H%M).csv' CSV HEADER"
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/20261212100000_hab_booking_source_request_undo.sql
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```

The undo drops the index and the column and deletes the ledger row, so the last dry run lists the migration as pending again.
The automatic chat cards already written stay in `chat_messages`; the application before H19 hides every `Booking Update` message.
