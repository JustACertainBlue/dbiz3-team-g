-- H17 (Entry 166): UNDO of h17_booking_terms_fill.sql and/or h17_address_fix.sql from ONE backup folder of h17_backup.sh.
--   psql -X -v ON_ERROR_STOP=1 -v dir=/path/to/backup/folder -f supabase/manual/h17_restore.sql
-- ONE transaction, lock_timeout 5 s, the app's advisory locks. A value is put back only where it is still exactly what the script wrote
-- (a value changed since is kept and counted as skipped). With several folders, restore the NEWEST first (reverse order of the runs).
\set ON_ERROR_STOP on
\if :{?dir}
\else
DO $do$ BEGIN RAISE EXCEPTION 'H17 restore: pass -v dir=<the folder h17_backup.sh wrote>'; END $do$;
\endif
\cd :dir
BEGIN;
SET LOCAL lock_timeout = '5s';
SET client_encoding = 'UTF8';
CREATE TEMP TABLE h17_fill_back(booking_id uuid, old_snapshot text, new_snapshot text);
CREATE TEMP TABLE h17_addr_back(col text, ref text, old_value text, new_value text);
\copy h17_fill_back FROM 'h17_fill_backup.csv' CSV HEADER
\copy h17_addr_back FROM 'h17_addr_backup.csv' CSV HEADER

SELECT count(pg_advisory_xact_lock(hashtextextended('hab:provider:' || provider_id, 0))) AS provider_locks FROM (
  SELECT DISTINCT provider_id FROM public.bookings WHERE booking_id IN (SELECT booking_id FROM h17_fill_back)
     OR booking_id::text IN (SELECT ref FROM h17_addr_back WHERE col = 'bookings.conditions_snapshot.location_address')
  UNION SELECT provider_id FROM public.experiences WHERE experience_id::text IN (SELECT ref FROM h17_addr_back WHERE col = 'experiences.experience_location_address')
  UNION SELECT provider_id FROM public.provider_profile_versions WHERE provider_id::text || '/v' || version_no IN (SELECT ref FROM h17_addr_back WHERE col = 'provider_profile_versions.location_address')
  ORDER BY 1) s;

CREATE TEMP TABLE h17_restored(part text, n integer);
WITH c AS (
  UPDATE public.experiences t SET experience_location_address = a.old_value FROM h17_addr_back a
  WHERE a.col = 'experiences.experience_location_address' AND t.experience_id::text = a.ref AND t.experience_location_address = a.new_value RETURNING 1)
INSERT INTO h17_restored SELECT 'C experiences', count(*) FROM c;
WITH c AS (
  UPDATE public.provider_profile_versions t SET location_address = a.old_value FROM h17_addr_back a
  WHERE a.col = 'provider_profile_versions.location_address' AND t.provider_id::text || '/v' || t.version_no = a.ref AND t.location_address = a.new_value RETURNING 1)
INSERT INTO h17_restored SELECT 'C provider_profile_versions', count(*) FROM c;
WITH c AS (
  UPDATE public.bookings t SET conditions_snapshot = jsonb_set(t.conditions_snapshot, '{location_address}', to_jsonb(a.old_value)) FROM h17_addr_back a
  WHERE a.col = 'bookings.conditions_snapshot.location_address' AND t.booking_id::text = a.ref AND t.conditions_snapshot ->> 'location_address' = a.new_value RETURNING 1)
INSERT INTO h17_restored SELECT 'C bookings', count(*) FROM c;
WITH c AS (
  UPDATE public.bookings t SET conditions_snapshot = f.old_snapshot::jsonb FROM h17_fill_back f
  WHERE t.booking_id = f.booking_id AND t.conditions_snapshot = f.new_snapshot::jsonb RETURNING 1)
INSERT INTO h17_restored SELECT 'A1 bookings', count(*) FROM c;

SELECT r.part, r.n AS restored,
       CASE r.part WHEN 'A1 bookings' THEN (SELECT count(*) FROM h17_fill_back)
                   WHEN 'C experiences' THEN (SELECT count(*) FROM h17_addr_back WHERE col = 'experiences.experience_location_address')
                   WHEN 'C provider_profile_versions' THEN (SELECT count(*) FROM h17_addr_back WHERE col = 'provider_profile_versions.location_address')
                   ELSE (SELECT count(*) FROM h17_addr_back WHERE col = 'bookings.conditions_snapshot.location_address') END - r.n AS skipped
FROM h17_restored r ORDER BY r.part;
COMMIT;
\echo 'H17 restore: COMMIT'
