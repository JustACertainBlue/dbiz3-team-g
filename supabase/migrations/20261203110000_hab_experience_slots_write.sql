-- Xưởng E2 (human decision 2026-12-03, Khánh Linh Q1–Q7): the workshop adds, edits and deletes the time slots of an Experience.
-- 20261118120000 created public.experience_slots read only for the app login (GRANT SELECT + policy hab_backend_select).
-- This migration gives hab_app INSERT, UPDATE and DELETE on that one table, with one permissive policy per command (same
-- pattern as 20261125100000: TO hab_app, USING/WITH CHECK (true); the server decides what a Provider may write, in code,
-- inside the Provider lock). No column, row or constraint changes. Nothing is granted to anon, authenticated or PUBLIC.
-- Backward compatible: code that only reads experience_slots (the application on main before E2) keeps working unchanged.
-- Forward only through the ledger; the manual undo is supabase/manual/20261203110000_hab_experience_slots_write_undo.sql.
SET LOCAL lock_timeout = '5s';

GRANT INSERT, UPDATE, DELETE ON public.experience_slots TO hab_app;

DROP POLICY IF EXISTS hab_backend_insert ON public.experience_slots;
CREATE POLICY hab_backend_insert ON public.experience_slots FOR INSERT TO hab_app WITH CHECK (true);
DROP POLICY IF EXISTS hab_backend_update ON public.experience_slots;
CREATE POLICY hab_backend_update ON public.experience_slots FOR UPDATE TO hab_app USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS hab_backend_delete ON public.experience_slots;
CREATE POLICY hab_backend_delete ON public.experience_slots FOR DELETE TO hab_app USING (true);
