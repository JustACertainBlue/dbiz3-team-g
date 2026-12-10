# PROD guide: H17, bookings keep their own terms (A1), capacity trigger (migration), placeholder addresses (C)

Owner of the run: Khánh Linh (human). Decisions of 09/12 (H17 phase 2, points 1–7). The agent has **not** run anything on DEV or PROD; it ran
the migration and every script on a throw-away local PostgreSQL (`hab_tmp_h17`, Postgres.app 17, all 22 files of `supabase/migrations`)
with the synthetic seed (§8). PROD project ref: **`pdeioligjeksgfnodgzs`**. Run from `~/Desktop/dbiz3-prod` on the branch
`fix/xuong-h17-sua-trai-nghiem-anh` (or `main` after the merge), with the **owner** connection loaded in the `PG*` variables exactly as in
`docs/build/prod-migrate-supabase.md` §1.2 B.1 (do not paste the values anywhere). Every `psql` / backup line starts with the guard
`[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] &&`: it runs only when the loaded user is the PROD pooler user `<role>.pdeioligjeksgfnodgzs`.

## 1. What changes

| Part | What | How |
|---|---|---|
| Migration `20261209170000_hab_booking_capacity_on_change.sql` | The trigger `booking_group_within_capacity_trg` checked **every** UPDATE of a Booking against the **current** `max_participants`. After H17 a workshop may lower the maximum below an active group; without this change that Booking could no longer be paid, cancelled, completed or expired, and A1 could not fill it. Now only an INSERT, or an UPDATE that changes `group_size` / `experience_id`, is checked. | `CREATE OR REPLACE FUNCTION` (same name, trigger, grants). Undo: `supabase/manual/…_undo.sql`. Check: `…_check.sql` (4 × `t`). Safe before the merge (the old app checks group size itself). |
| A1 `h17_booking_terms_fill.sql` | Every Booking that lacks one of `price_per_person`, `group_discounts`, `location_address` in `conditions_snapshot` gets it from its Experience **now** (Group Discount rules only, by `pax_threshold`). A key the Booking already has is never overwritten, so the script is idempotent. All statuses. | One transaction, app advisory locks, only `conditions_snapshot` (no `updated_at`). Stops if the migration is missing. |
| C `h17_address_fix.sql` | Every value `Địa điểm minh họa tại <x>, <y> — không phải địa chỉ kinh doanh thật` in `experiences.experience_location_address`, **every** `provider_profile_versions.location_address` (published and drafts) and the copy in `bookings.conditions_snapshot.location_address` becomes `<village>, <district>, <city>` from `villages` of the workshop. | Loose match counted (`minh h(ọa\|oạ)`, `không phải địa chỉ`, `không phải … thật`, NFC); only the strict form changes. **Stops, changing nothing**, if any match is in another form or the workshop's village lacks name, district or city (survey C3). |

Code (merged separately): the app writes the three keys at every new Booking and reads them first everywhere (`src/lib/booking/booking-terms.ts`).
Before the merge, a Booking created by the old code lacks the keys: the new code then reads the Experience (as today). That is why A1 runs twice.

## 2. Order

1. Survey (§3). Check A3 and C3.
2. Migration (§4).
3. C: backup `address` → dry run → real → survey (§5). Run C **before** A1, so A1 copies the corrected address.
4. A1 run 1: backup `fill` → dry run → real → survey (§6).
5. Merge H17, **Manual Deploy on Render**.
6. A1 run 2, **right after the deploy**: backup `fill` (new folder) → dry run → real → survey (§6). Catches Bookings the old code created or rewrote between step 4 and the deploy.
7. Look at the app (§7).

```bash
cd ~/Desktop/dbiz3-prod
git fetch origin && git switch fix/xuong-h17-sua-trai-nghiem-anh && git pull --ff-only
npm ci
```

## 3. Survey (read only)

```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h17_survey.sql | tee ~/Desktop/h17-survey-before.txt
```
Read, in this order:
- **A1** Bookings to fill per status and missing key; `bookings_to_fill` / `bookings_total` (before the merge: every Booking).
- **A2** five examples before → after (only the three keys).
- **A3** `above_max` (Bookings above the current maximum) and `migration_20261209170000_applied` (`f` before §4, `t` after).
- **C1** rows per column: `rows_matching`, `live`, `will_change`, `odd`. **C2** five examples before → after.
- **C3** odd rows: **must be empty**. If not, do not run C; send the agent the rows (they are addresses, not personal data) to decide the rule.

## 4. Migration (dry run → apply → dry run → check)

```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
```
Expected: `[dry-run] project ref pdeioligjeksgfnodgzs (PROD)`, `20261209170000_hab_booking_capacity_on_change.sql` pending (plus any file you have not applied: read it first), `OK`, `rolled back; ledger unchanged`.
```bash
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --target-prod
CONFIRM_PROJECT_REF=pdeioligjeksgfnodgzs npm run db:migrate -- --dry-run
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -f supabase/manual/20261209170000_hab_booking_capacity_on_change_check.sql
```
Expected: second dry run `0 pending: none`; check 4 rows, all `t`.

## 5. C: placeholder addresses

```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && bash supabase/manual/h17_backup.sh ~/Desktop/h17-backup-address-$(date +%Y%m%d-%H%M) address
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h17_address_fix.sql
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v apply=1 -f supabase/manual/h17_address_fix.sql | tee ~/Desktop/h17-address.txt
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h17_survey.sql | tee ~/Desktop/h17-survey-after-c.txt
```
Expected: backup `C placeholder addresses N rows` = the total of C1 (A1 line 0 rows). Dry run: rows per column = C1, five examples, `DRY RUN: ROLLBACK`.
Real: same, `apply=1: COMMIT`. Survey: C1 empty.

## 6. A1: fill the Bookings (run 1 before the merge, run 2 right after the deploy)

```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && bash supabase/manual/h17_backup.sh ~/Desktop/h17-backup-fill-$(date +%Y%m%d-%H%M) fill
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h17_booking_terms_fill.sql
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v apply=1 -f supabase/manual/h17_booking_terms_fill.sql | tee ~/Desktop/h17-fill-$(date +%H%M).txt
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h17_survey.sql
```
Expected: backup `A1 bookings to fill N rows` = survey `bookings_to_fill` (C line 0 rows). Dry run: bookings per status, `DRY RUN: ROLLBACK`. Real: `apply=1: COMMIT`.
Survey: `bookings_to_fill` **0**. Run 2 normally fills 0 to a few Bookings; 0 is fine (the script then plans 0 and commits nothing).
`ERROR: H17: apply migration 20261209170000 …` means §4 was skipped: nothing changed. Then `unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSSLROOTCERT`.

## 7. Look at the app (1440 px, after the deploy)

The app keeps reads up to 30 s in memory (`HAB_READ_CACHE_SECONDS`, PR #307): a page opened within 30 s of a script may still show the old address; reload after 30 s.

1. "Sửa trải nghiệm" of an experience with an On hold / Booked Booking: no orange line "… tạm khoá", price, duration, max guests, location and discounts are editable.
2. Change the price of that experience, save. Open the Booking (workshop and Tour Agency side): per-guest price, discount and address are the old ones; the total is unchanged and there is no "Điều chỉnh theo thoả thuận" line that was not there before.
3. Change the duration of an experience whose slot has a future Booking: saved; that Booking keeps its time range.
4. A workshop whose page showed "Địa điểm minh họa …": the "Địa chỉ" row and the experience location are `<village>, <district>, <city>`.
5. Explore detail of an experience: the large tile is the photo marked "Ảnh chính" in "Sửa trải nghiệm"; on the workshop page it is the "Ảnh bìa" of "Sửa hồ sơ xưởng".

## 8. Undo (only if needed; newest folder first)

```bash
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir=$HOME/Desktop/h17-backup-fill-YYYYMMDD-HHMM -f supabase/manual/h17_restore.sql
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir=$HOME/Desktop/h17-backup-address-YYYYMMDD-HHMM -f supabase/manual/h17_restore.sql
[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/20261209170000_hab_booking_capacity_on_change_undo.sql
```
Restore puts a value back only where it is still what the script wrote; it prints `restored` / `skipped` per part. Undo the migration only after the
application is rolled back and no Booking is above its maximum (the undo file prints the query to list them).

## 9. What was verified locally (agent) and what was not

- Verified on `hab_tmp_h17` by `tests/postgres-local/h17-scripts.test.ts` (10 tests): the B5 trigger refuses any update of a Booking above the maximum; the fill refuses
  to run before the migration; the migration lets an update that keeps the group pass and still refuses a bigger group; check file 4 × `t`; undo restores B5 and
  removes the ledger row; survey counts, examples and read only; the address fix stops on an odd value; backup / dry run / apply / restore of C (only the placeholders
  change, to the village address); backup / dry run / apply of A1 (only missing keys, other keys untouched, an existing key kept, a Booking above the maximum filled);
  second run plans 0; restore of A1 exact. Mutation check: (a) new values overriding existing keys → 3 red; (b) odd rows not stopping → 2 red; (c) migration without the
  UPDATE skip → 5 red; each reverted, 10/10 again.
- **Not verified:** anything on DEV or PROD, the number and form of the placeholder rows on PROD (the survey tells you), and that the PROD owner role owns the function.
- `data/schema.sql`, `data/seed` and `docs/spec/` were **not** edited (`data/schema.sql` still shows the B5 body; human-owned).
