# PROD guide: H13, delete tester data at every workshop (A) and clean the "Synthetic fixture" title (B)

Owner of the run: Khánh Linh (human). Decision of 09/12. The agent has **not** run anything on DEV or PROD; it ran every script on a throw-away local PostgreSQL
(`hab_tmp_h13`, Postgres.app 17, all 20 files of `supabase/migrations` applied, giving the 49 tables of `public`) with synthetic rows (§7). PROD project ref: **`pdeioligjeksgfnodgzs`**. Run from `~/Desktop/dbiz3-prod` with the **owner**
connection loaded in the `PG*` variables exactly as in `docs/build/prod-migrate-supabase.md` §1.2 B.1 (do not paste the values anywhere). No migration, no code change, no deploy:
only these scripts. They need the branch `chore/h13-don-du-lieu-test` (or `main` after the PR is merged): `git fetch origin && git switch chore/h13-don-du-lieu-test && git pull --ff-only`.
H10 (`prod-h10-xoa-tester.md`) is unchanged; H13 generalises it from one pair to every tester Agency.

## 1. Part A: what is deleted

**Tester Agency** = an `agency_profiles` row whose
- `company_name` starts with `[T-` or `[Tester]` (leading spaces ignored), **or**
- its user's `full_name` starts with `[T-` or `[Tester]`, **or**
- its user's e-mail matches `*-tester@`, `t-*-agency@` or `t-*-hdt@` + `example.invalid` (case-insensitive).

This is `isTesterAccount` of `scripts/db/provision-role-accounts.mjs` (#349) restricted to the Agency side. **The workshop name is not used**: the Agency decides.
Accounts are matched through the Agency profile; nothing is deleted from `user_accounts`.

Everything those Agencies have with **any** workshop is deleted, including messages a real workshop wrote in those chats:

| Deleted (in this order, FK order) | Rows chosen by |
|---|---|
| `chat_participants` | chat of a tester Agency |
| `chat_attachments` | message of such a chat |
| `chat_messages` | such a chat (the trigger `chat_message_immutable_trg` is off for this transaction only) |
| `chat_sessions` | `agency_id` of a tester Agency (Active and Closed, any workshop) |
| `booking_status_history` | booking of a tester Agency |
| `bookings` | `agency_id` of a tester Agency (all statuses; a held / booked slot is freed at once) |
| `quote_requests` | `agency_id` of a tester Agency (any workshop) |
| `stored_files` | file of a deleted attachment that **nothing else** uses (avatar, profile media, documents, cover… count as "something else": kept and reported as shared) |

**Kept:** accounts (already Disabled), Agency and provider profiles, Experiences and slots, `matching_*`, `preference_*`, `explore_*`, `recommendation_results`, **`audit_logs`**,
and **Supabase Storage objects** (only the `stored_files` row goes; the survey prints the keys for the build-log).

**The delete stops, changing nothing,** when: no tester Agency matches; a row of a **non-tester** Agency points into the set (another Agency's chat or message that references a tester
booking or quote, a non-tester booking whose source chat is a tester chat, a non-tester participant whose last read message is a tester message); a `notifications` row has a tester
booking, chat or quote as `source_id`; a table deletes a different number of rows than it counted; or any row of the set is left.

## 2. Part B: what changes

`user_accounts.title` ("Chức danh") is shown under the name on **Tài khoản của tôi** (`AccountView.tsx`: organisation · title) and pre-fills the "Chức danh" field. The text
"Synthetic fixture — not a real account" is **not in the repository** (no seed, script or code writes it); it is data in that column on some accounts.
Rows whose title **contains** `synthetic fixture` or `not a real account` (case-insensitive) get the default title of their role. Only the `title` column changes:

| `role_code` | new title |
|---|---|
| `Local_Provider` (workshop) | `Chủ xưởng` |
| `Tour_Agency` (travel company) | `Đại diện đơn vị` |
| any other (`ADMIN` HDT / UBND) | `Chuyên viên` |

Real titles (e.g. `Đại diện đơn vị`) never match and keep showing as designed. **No code change** (`AccountView` is untouched).
Re-seeding from the repository cannot bring the text back (nothing in `data/seed` or `scripts/` contains it). If it reappears, the source is outside the repository: ask who typed or loaded it.

## 3. Files (all in `supabase/manual/`, none is a migration)

| File | Does |
|---|---|
| `h13_tester_survey.sql` | read only: tester Agencies that match, rows per workshop, rows per table, stray rows, file keys; part B by role and DISTINCT titles |
| `h13_tester_backup.sh <folder>` | `\copy` of exactly the rows to delete (8 CSV) **and** `h13_title_backup.csv` (user_id, title, role) into a folder **outside the repo**; prints only counts and paths |
| `h13_tester_delete.sql` | part A: one transaction, `lock_timeout 5s`, advisory locks in the order of `src/lib/db/lock-keys.ts`; **ends in ROLLBACK unless `-v apply=1`** |
| `h13_title_fix.sql` | part B: one transaction; **ends in ROLLBACK unless `-v apply=1`**; checks planned = changed and that no fixture text is left |
| `h13_tester_restore.sql` | undo of A (`-v dir=<folder>`) |
| `h13_title_restore.sql` | undo of B (`-v dir=<folder>`); skips a title the user has edited since |
| `h13_tester_sets.sql`, `h13_title_sets.sql` | shared helpers; never run on their own |

Part A needs the **table owner** (it disables the `chat_messages` trigger inside its own transaction). Check: `psql -X -c "SELECT tableowner, current_user FROM pg_tables WHERE tablename='chat_messages'"` → equal.

## 4. Order (survey → backup → dry run → real → survey)

Run in a quiet moment (waits up to 5 s for the app's advisory locks). No Render stop is needed.

### 4.1 Survey (read only)

```bash
cd ~/Desktop/dbiz3-prod
psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h13_tester_survey.sql | tee ~/Desktop/h13-survey-before.txt
```
Check, in this order:
1. **A1 list of companies**: every row must be a tester company. A real company there means the rule is wrong: **stop**, do not continue.
2. A2 (per workshop) and A3 (per table): the numbers you expect. A5 (stray): **all 0**. Note the A6 `storage_key` list for the build-log.
3. B1 (accounts by role), B2 (DISTINCT titles that will be replaced), B3 (every title in use: a real title must not be in B2).

Only the survey is allowed to show you anything; the later scripts print counts, never chat text.

### 4.2 Backup (read only, writes files outside the repo)

```bash
bash supabase/manual/h13_tester_backup.sh ~/Desktop/h13-backup-$(date +%Y%m%d)
```
Prints 8 table lines plus `title (part B)`. **Every N must equal the survey** (A3 and B1 total). The folder holds chat text (files mode 600): keep it private, do not commit it. The script refuses a folder inside the repo or a non-empty one.

### 4.3 Dry run (really changes, then ROLLBACK)

```bash
psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h13_tester_delete.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h13_title_fix.sql
```
Expected, A: `counted before = deleted` on all 8 rows, "Left after the delete" all 0, last line `DRY RUN: ROLLBACK`. B: the role table of §2 and `DRY RUN: ROLLBACK`. Anything else, or an `ERROR` (e.g. a stray row): stop, nothing changed.

### 4.4 Real run

```bash
psql -X -v ON_ERROR_STOP=1 -v apply=1 -f supabase/manual/h13_tester_delete.sql | tee ~/Desktop/h13-delete.txt
psql -X -v ON_ERROR_STOP=1 -v apply=1 -f supabase/manual/h13_title_fix.sql | tee ~/Desktop/h13-title.txt
```
Expected: same tables, last lines `apply=1: COMMIT`.

### 4.5 Survey again

```bash
psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h13_tester_survey.sql
```
A3 every `rows_to_delete` **0**; B1 `accounts_total` **0**. (The tester companies are still listed in A1: the accounts stay.) Then `unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSSLROOTCERT`.

### 4.6 Look at the app (1440 px)
1. A tester Agency: `/messages` is empty, booking history is empty.
2. A real workshop owner that had chats or bookings with a tester: `/messages` and the booking list no longer show the tester company; the slots are free.
3. A real Agency with the same workshop still has its chats and bookings.
4. **Tài khoản của tôi** of the workshop "Xưởng nón Mai Khê": the line under the name is `<workshop name> · Chủ xưởng` (no "Synthetic fixture").

## 5. Undo (only if needed)

```bash
psql -X -v ON_ERROR_STOP=1 -v dir=$HOME/Desktop/h13-backup-YYYYMMDD -f supabase/manual/h13_tester_restore.sql
psql -X -v ON_ERROR_STOP=1 -v dir=$HOME/Desktop/h13-backup-YYYYMMDD -f supabase/manual/h13_title_restore.sql
```
A: one transaction; prints `COPY n` per table (same numbers as the backup); stops, changing nothing, if a row already exists (second run) or a restored booking collides with a new one. B: restores the old title only where the title is still the role default.
`audit_logs` and Storage were never touched, so they need no restore.

## 6. If the survey surprises you
- A real company in A1: do not run anything. Tell the agent which company and why; the rule (§1) is changed first.
- A5 not 0: a non-tester Agency or a notification refers to tester data. The delete will stop; decide with the agent.
- B2 shows a title you want to keep: tell the agent; the match strings are in `h13_title_sets.sql`.

## 7. What was verified locally (agent) and what was not
- Verified on `hab_tmp_h13` by `tests/postgres-local/h13-tester-delete.test.ts` (13 tests): three tester pairs over two workshops (one tester by company name, one by its user's `[T-…]` name, one only by e-mail with no data) and two real pairs of a real company. Survey lists exactly the 3 tester companies and not the real one; read only; a shared file is kept; "no tester matches" stops; backup refuses the repo and prints no chat text; dry run unchanged; a stray chat message and a stray notification stop the delete; apply removes the 8 tables' tester rows at both workshops (also the workshop's own messages) and nothing else, `audit_logs` and accounts stay, trigger re-enabled; restore equals row by row and a second restore fails. Part B: survey by role and DISTINCT title; backup 3 rows; dry run unchanged; apply changes only `title` of those 3 rows to the role default (every other column and row identical, a real title untouched); restore puts the old titles back and keeps one the user edited.
- **Not verified:** anything on DEV or PROD, that the PROD owner role owns `chat_messages`, which companies the rule matches on PROD (the survey tells you), the number of rows, and where the "Synthetic fixture" text came from.
- `data/schema.sql`, `data/seed` and `docs/spec/` were **not** edited.
