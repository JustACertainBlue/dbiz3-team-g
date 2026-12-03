-- UNDO of supabase/migrations/20261203110000_hab_experience_slots_write.sql. Run by hand ONLY if the application cannot be
-- rolled forward (docs/build/prod-e2-slots.md §4). It takes back the write grant and the three write policies; the read grant
-- and hab_backend_select from 20261118120000 stay. It does NOT delete rows: slots the workshops saved stay in the table, and the
-- application on main before E2 reads them like any other slot. If the E2 application is still deployed, workshops cannot
-- save slots after this undo (the screen answers "chưa cấp quyền ghi ca").
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP POLICY IF EXISTS hab_backend_insert ON public.experience_slots;
DROP POLICY IF EXISTS hab_backend_update ON public.experience_slots;
DROP POLICY IF EXISTS hab_backend_delete ON public.experience_slots;
REVOKE INSERT, UPDATE, DELETE ON public.experience_slots FROM hab_app;
-- Also remove the ledger row (hab_internal.migrations(name, sha256), scripts/db/migrate.mjs), otherwise db:migrate thinks the
-- migration is still applied. The name is the file name.
DELETE FROM hab_internal.migrations WHERE name = '20261203110000_hab_experience_slots_write.sql';
COMMIT;
