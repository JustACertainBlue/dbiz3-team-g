-- BR-008: a village has at most one assigned UBND. Until now only the application enforced it (advisory lock per
-- village in createManagedAccount / createUbndAccount); this makes the database the last line of defence.
-- The application does NOT depend on this migration: its village / village-name advisory locks stay the primary guard.
--
-- Self-check first: if some village already has more than one UBND the migration stops and names them, so the data can
-- be fixed by a human (nothing is deleted or merged here).
DO $$
DECLARE duplicates text;
BEGIN
  SELECT string_agg(format('village %s has %s UBND assignments', village_id, n), '; ' ORDER BY village_id::text)
    INTO duplicates
    FROM (SELECT village_id, count(*) AS n FROM public.ubnd_village_assignments GROUP BY village_id HAVING count(*) > 1) d;
  IF duplicates IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot add UNIQUE (village_id) to ubnd_village_assignments: % . Keep one UBND per village, then re-run.', duplicates
      USING ERRCODE = '23505';
  END IF;
END
$$;

ALTER TABLE public.ubnd_village_assignments
  ADD CONSTRAINT ubnd_village_assignments_village_uq UNIQUE (village_id);
