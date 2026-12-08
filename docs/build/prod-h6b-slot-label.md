# PROD guide: Xưởng H6b, slot label "Ca trưa"

Owner of the run: Khánh Linh (human). The agent has **not** run anything on DEV or PROD; it applied, checked, undid and re-applied the
migration on a throw-away local PostgreSQL (`hab_tmp_h6b`) with slots at 10:59, 11:00, 11:15, 11:30, 11:45, 11:59, 12:00, 12:15, 12:30, 13:30, 13:59, 14:00.
PROD project ref: **`pdeioligjeksgfnodgzs`**. Same shell setup as `docs/build/prod-h6b-conditions-paid.md`.

## 1. What the migration does

File: `supabase/migrations/20261208110100_hab_slot_label_trua.sql`. Data only, no schema change.

H6a changed the rule that names a slot from its start time: **11:00–13:59 is "Ca trưa"** (before: "Ca sáng" under 12:00, "Ca chiều" from 12:00).
Slots are labelled by the server (workshops cannot type a label), so a label equal to what the **old** rule gives for that start time is an automatic one and is relabelled to "Ca trưa".
Any other label is never touched (a "Ca đặc biệt" at 11:45, a "Ca chiều" at 11:15, a "Ca sáng" at 12:15 stay).

Backward compatible: the application only displays the stored label. Apply any time before or after the merge; see the order in `prod-h6b-conditions-paid.md` §3.

## 2. Survey before (read only)

```sql
SELECT label, count(*) FROM public.experience_slots WHERE start_time >= '11:00' AND start_time < '14:00' GROUP BY label ORDER BY 2 DESC;
```

Rows labelled `Ca sáng`/`Ca chiều` that are consistent with the old rule are the ones that will change.

## 3. Apply

Applied together with the other H6b migration (`prod-h6b-conditions-paid.md` §4). Check (read only): `psql -X -f supabase/manual/20261208110100_hab_slot_label_trua_check.sql` → 3 rows, all `t`.

## 4. Undo (only if needed, by hand)

`supabase/manual/20261208110100_hab_slot_label_trua_undo.sql`: gives every slot that starts 11:00–13:59 and is labelled "Ca trưa" the label of the old rule again, and deletes the ledger row.
Exact for the rows the migration changed. It also reverts a slot the H6a application labelled "Ca trưa" after the migration, and a hand-made "Ca trưa" inside the window; there is no backup table (human decision 08/12).

## 5. Outstanding: content files that still write the old labels

A later content load can bring the old label back. These sources must be corrected by the team before the next load (not changed here, outside this task):

- `scripts/db/dev-load-content.mjs` — reads a draft folder of CSV files (`FILES` at line 25: `experiences.csv`, `providers.csv`, `villages.csv`, `agencies.csv`, `users.csv`); slots arrive as JSON in a column of `experiences.csv` (`slot.label`, `start`, `end`, `weekdays`, validated at lines 76–98) and are inserted at line 266. The draft folder is outside git; check every slot starting 11:00–13:59 for "Ca sáng"/"Ca chiều".
- `scripts/db/prod-content-load.mjs` — loads a snapshot `.demo-data/prod-content/*.json` exported from DEV (`--export`, slots read at line 164): once DEV is relabelled by this migration and exported again the snapshot is correct; an older snapshot still carries the old labels.
- DEV and PROD content that was loaded earlier is covered by this migration.
