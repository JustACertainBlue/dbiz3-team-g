# PROD guide: H10, delete the tester conversations and bookings

Owner of the run: Khánh Linh (human). Decision of 08/12: delete every conversation, message and booking (and the data attached to them) between the Tour Agency
**"[Tester] Công ty du lịch"** and the workshop **"Xưởng mây tre Vĩnh Lạc"** on PROD. Tester **accounts stay**. Nothing of any other pair is touched.
The agent has **not** run anything on DEV or PROD; it ran every script on a throw-away local PostgreSQL (`hab_tmp_h10`, Postgres.app) with synthetic rows (§8).
PROD project ref: **`pdeioligjeksgfnodgzs`**. Run from `~/Desktop/dbiz3-prod` with the **owner** connection loaded in the `PG*` variables exactly as in
`docs/build/prod-migrate-supabase.md` §1.2 B.1 (do not paste the values anywhere). No migration, no code change, no deploy: only these scripts. They need the branch
`chore/h10-xoa-du-lieu-tester` (or `main` after the PR is merged): `git fetch origin && git switch chore/h10-xoa-du-lieu-tester && git pull --ff-only`.

## 1. What is deleted and what is kept

Pair P = (Agency "[Tester] Công ty du lịch", workshop "Xưởng mây tre Vĩnh Lạc"), matched by **exact** name (Unicode-normalised). 0 or more than 1 match: the scripts stop and list similar names (`ILIKE '%tester%'`, `ILIKE '%vĩnh lạc%'`).

| Deleted (in this order, FK order) | Rows chosen by |
|---|---|
| `chat_participants` | chat of P |
| `chat_attachments` | message of a chat of P |
| `chat_messages` | chat of P |
| `chat_sessions` | `agency_id` + `provider_id` of P (Active and Closed) |
| `booking_status_history` | booking of P |
| `bookings` | `agency_id` + `provider_id` of P (all statuses; an On hold / Booked one frees its slot at once) |
| `quote_requests` | the Agency's request for an Experience of the workshop |
| `stored_files` | file of a deleted attachment that **nothing else** uses (avatar, profile media, documents, cover… count as "something else"; such a file is kept and reported as shared) |

**Kept on purpose:** accounts, `agency_profiles`, `provider_profiles` and versions, Experiences and slots, `matching_*`, `preference_*`, `explore_*`, `recommendation_results`,
and **`audit_logs`** (the `chat.close` and `booking.update` rows about these chats and bookings stay; their `target_id` now points at rows that no longer exist, no FK).
**Supabase Storage objects stay** (decision A): only the `stored_files` row goes, so the objects `chat-files/<file_id>` are orphans. The survey prints their keys: copy them into the build-log (Entry 156) so they can be removed later.

**The delete stops, changing nothing,** when a row **outside** P points **into** P (another chat's message that mentions a tester booking or quote, another pair's chat or booking that references them, a `notifications` row whose `source_id` is one of them),
when a table deletes a different number of rows than it counted, or when any row of P is left. The survey prints these "stray" counts: they must all be 0.

## 2. Files (all in `supabase/manual/`, none is a migration)

| File | Does |
|---|---|
| `h10_tester_survey.sql` | read only: ids, e-mails, bookings, rows per table, stray rows, file keys |
| `h10_tester_backup.sh <folder>` | `\copy` of exactly the rows to delete into 8 CSV files in a folder **outside the repo**; prints only row counts and paths |
| `h10_tester_delete.sql` | one transaction, `lock_timeout 5s`, advisory locks in the order of `src/lib/db/lock-keys.ts`; **ends in ROLLBACK unless `-v apply=1`** |
| `h10_tester_restore.sql` | undo: loads the CSV files back (`-v dir=<folder>`) |
| `h10_tester_sets.sql` | shared helper (finds the pair, builds the row sets); never run on its own |

The delete needs the **table owner** (it switches off the trigger `chat_message_immutable_trg`, which refuses every DELETE on `chat_messages`, for this transaction only; a COMMIT or ROLLBACK re-enables it). The `hab_app` login cannot do that: use the owner URI.
Quick check (read only): `psql -X -c "SELECT tableowner, current_user FROM pg_tables WHERE tablename='chat_messages'"` → both columns equal.

## 3. Order

Run in a quiet moment (the delete waits up to 5 s for the same advisory locks the app uses, then gives up). No Render stop is needed.

### 3.1 Survey (read only)

```bash
cd ~/Desktop/dbiz3-prod
psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h10_tester_survey.sql | tee ~/Desktop/h10-survey-before.txt
```
Check: the agency e-mail and the workshop are the ones you mean; the booking list (id, date, status); `rows_to_delete` per table; **every "stray" row is 0**; note the `storage_key` list for the build-log.
Name mismatch → the script stops with the similar names; rerun with `-v agency_name='…' -v provider_name='…'`.

### 3.2 Backup (read only, writes files outside the repo)

```bash
bash supabase/manual/h10_tester_backup.sh ~/Desktop/h10-backup-$(date +%Y%m%d)
```
Prints 8 lines "table, N rows, path". **N must equal `rows_to_delete` of the survey.** The folder holds chat text (files mode 600): keep it private, do not commit it, delete it when the restore window is over.
The script refuses a folder inside the repo or a non-empty one.

### 3.3 Dry run of the delete (really deletes, then ROLLBACK)

```bash
psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h10_tester_delete.sql
```
Expected: table `tbl | counted before | deleted` with the two numbers equal on all 8 rows, table "Left after the delete" all 0, last line `DRY RUN: ROLLBACK`. Anything else, or an `ERROR`: stop (nothing changed).

### 3.4 Delete for real

```bash
psql -X -v ON_ERROR_STOP=1 -v apply=1 -f supabase/manual/h10_tester_delete.sql | tee ~/Desktop/h10-delete.txt
```
Expected: same tables, last line `apply=1: COMMIT`.

### 3.5 Survey again (must be 0)

```bash
psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h10_tester_survey.sql
```
Every `rows_to_delete` is **0**. (The pair is still found: the accounts stay.) Then `unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSSLROOTCERT`.

### 3.6 Look at the app (1440 px)

1. Log in as the tester Agency: `/messages` shows no conversation with "Xưởng mây tre Vĩnh Lạc"; booking history ("Lịch sử đặt chỗ") shows no booking of that workshop.
2. Log in as the workshop owner (or a lecturer account of that workshop): `/messages` has no conversation with the tester company; its booking list has no booking of it; the slots of those bookings are free again.
3. A different Agency–workshop pair (any other company that wrote to the same workshop; the same company with another workshop) still shows its conversations and bookings.

## 4. Undo (only if needed)

Run after the delete and before anything new is created between the same two parties:

```bash
psql -X -v ON_ERROR_STOP=1 -v dir=$HOME/Desktop/h10-backup-YYYYMMDD -f supabase/manual/h10_tester_restore.sql
```
One transaction; prints `COPY n` per table (same numbers as the backup). It stops, changing nothing, if a row already exists (second run), if a restored booking now collides with another booking of the same workshop (exclusion constraint or capacity trigger), or if the pair has since got a new **Active** chat (`chat_one_active_pair_uq`): close that chat first. The CSV columns are positional: restore on the same schema version. Storage objects were never deleted, so restored attachments open again.

## 5. What was verified locally (agent) and what was not

- Verified on `hab_tmp_h10` (all 49 migrations applied; Postgres.app 17) by `tests/postgres-local/h10-tester-delete.test.ts` (8 tests) with three synthetic pairs: the tester pair, the same company with another workshop, another company with the same workshop (each: 1 quote, 2 chats, 5 messages, 4 participants, 2 attachments + files, 1 booking, 2 history rows):
  survey prints ids, e-mail, booking date, counts and file keys and changes nothing; 0 matches and 2 matches stop and list similar names; a file also used as an avatar is counted as shared and kept; backup prints no chat text, writes mode-600 files, refuses a folder inside the repo; **dry run leaves every table identical**; a stray message of another chat that mentions a tester booking stops the delete and changes nothing; **apply=1 deletes only the tester pair** (the other two pairs identical row by row), keeps `audit_logs` and the accounts, leaves the trigger enabled; the survey then reads 0; **restore returns the same rows (full-row equality)** and a second restore fails and changes nothing.
- Found while testing: `ON DELETE RESTRICT` is checked immediately even on a DEFERRABLE constraint, so `bookings.source_chat_session_id` is set to NULL for the bookings of the pair before the chats are deleted (the bookings are deleted in the same transaction).
- **Not verified:** anything on DEV or PROD, including that the PROD owner role owns `chat_messages` (check in §2), the exact names on PROD (the survey tells you), and how many rows exist there. The advisory lock key format was copied from `AsyncPostgresStore.lock`, not exercised against a live app request.
- `data/schema.sql` and `docs/spec/` were **not** edited.
