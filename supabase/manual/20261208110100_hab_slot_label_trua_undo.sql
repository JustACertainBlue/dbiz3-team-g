-- UNDO of supabase/migrations/20261208110100_hab_slot_label_trua.sql (docs/build/prod-h6b-slot-label.md §4). Gives every slot that
-- starts 11:00–13:59 and is labelled "Ca trưa" the label of the OLD rule again ("Ca sáng" under 12:00, "Ca chiều" from 12:00).
-- Exact for the rows the migration changed. It also reverts a slot labelled "Ca trưa" by the H6a application after the migration
-- (the same rule applies to it) and a hand-made "Ca trưa" in the window; that is the accepted trade-off (no backup table).
BEGIN;
SET LOCAL lock_timeout = '5s';
UPDATE public.experience_slots SET label = CASE WHEN start_time < '12:00' THEN 'Ca sáng' ELSE 'Ca chiều' END
WHERE start_time >= '11:00' AND start_time < '14:00' AND label = 'Ca trưa';
DELETE FROM hab_internal.migrations WHERE name = '20261208110100_hab_slot_label_trua.sql';
COMMIT;
