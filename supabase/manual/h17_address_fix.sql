-- H17 part C, point 7 (Entry 166): replace the placeholder "Địa điểm minh họa tại <x>, <y> — không phải địa chỉ kinh doanh thật" with the
-- village-level address "<village>, <district>, <city>" of the workshop, in experiences.experience_location_address, every
-- provider_profile_versions.location_address (published and drafts) and the copy in bookings.conditions_snapshot.location_address.
-- STOPS, changing nothing, when any matching value is not in the strict form or its workshop has no complete village (h17_sets.sql, survey C3).
-- ONE transaction, lock_timeout 5 s, the app's advisory locks (provider → booking). Only those columns change (updated_at untouched).
-- By default it ends in ROLLBACK (dry run). It COMMITs only with  -v apply=1 .
--   psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h17_address_fix.sql              (dry run)
--   psql -X -v ON_ERROR_STOP=1 -v apply=1 -f supabase/manual/h17_address_fix.sql   (real)
-- Backup first: h17_backup.sh. Undo: h17_restore.sql.
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\pset null '(none)'
BEGIN;
SET LOCAL lock_timeout = '5s';
\ir h17_sets.sql

SELECT count(pg_advisory_xact_lock(hashtextextended('hab:provider:' || provider_id, 0))) AS provider_locks FROM (SELECT DISTINCT provider_id::text AS provider_id FROM h17_addr ORDER BY 1) s;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:booking:' || ref, 0))) AS booking_locks
FROM (SELECT ref FROM h17_addr WHERE col = 'bookings.conditions_snapshot.location_address' ORDER BY ref) s;
DROP TABLE h17_fill, h17_addr;
\ir h17_sets.sql

DO $do$
DECLARE odd integer := (SELECT count(*) FROM h17_addr WHERE NOT ok);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM h17_addr) THEN RAISE EXCEPTION 'H17 address: no placeholder address found. Nothing to do.'; END IF;
  IF odd > 0 THEN RAISE EXCEPTION 'H17 address: % value(s) match the placeholder but not the expected form, or the workshop has no complete village (survey C3). Nothing changed.', odd; END IF;
END
$do$;

CREATE TEMP TABLE h17_addr_done(col text, ref text);
WITH e AS (
  UPDATE public.experiences t SET experience_location_address = a.new_value FROM h17_addr a
  WHERE a.col = 'experiences.experience_location_address' AND t.experience_id::text = a.ref AND t.experience_location_address = a.old_value
  RETURNING a.col, a.ref)
INSERT INTO h17_addr_done SELECT col, ref FROM e;
WITH v AS (
  UPDATE public.provider_profile_versions t SET location_address = a.new_value FROM h17_addr a
  WHERE a.col = 'provider_profile_versions.location_address' AND t.provider_id::text || '/v' || t.version_no = a.ref AND t.location_address = a.old_value
  RETURNING a.col, a.ref)
INSERT INTO h17_addr_done SELECT col, ref FROM v;
WITH b AS (
  UPDATE public.bookings t SET conditions_snapshot = jsonb_set(t.conditions_snapshot, '{location_address}', to_jsonb(a.new_value)) FROM h17_addr a
  WHERE a.col = 'bookings.conditions_snapshot.location_address' AND t.booking_id::text = a.ref AND t.conditions_snapshot ->> 'location_address' = a.old_value
  RETURNING a.col, a.ref)
INSERT INTO h17_addr_done SELECT col, ref FROM b;

\echo
\echo '== Changed (column | rows) =='
SELECT col, count(*) AS rows_changed FROM h17_addr_done GROUP BY col ORDER BY col;
\echo '== Five examples after the change =='
SELECT a.col, a.ref, a.new_value AS now FROM h17_addr a JOIN h17_addr_done d USING (col, ref) ORDER BY a.col, a.ref LIMIT 5;
DO $do$
DECLARE planned integer := (SELECT count(*) FROM h17_addr); done integer := (SELECT count(*) FROM h17_addr_done);
BEGIN
  IF planned <> done THEN RAISE EXCEPTION 'H17 address: planned % value(s), changed %. Rolled back.', planned, done; END IF;
  IF EXISTS (SELECT 1 FROM public.experiences WHERE normalize(experience_location_address, NFC) ~* 'minh h(ọa|oạ)|không phải địa chỉ|không phải .{0,60}thật')
     OR EXISTS (SELECT 1 FROM public.provider_profile_versions WHERE normalize(location_address, NFC) ~* 'minh h(ọa|oạ)|không phải địa chỉ|không phải .{0,60}thật')
     OR EXISTS (SELECT 1 FROM public.bookings WHERE normalize(conditions_snapshot ->> 'location_address', NFC) ~* 'minh h(ọa|oạ)|không phải địa chỉ|không phải .{0,60}thật') THEN
    RAISE EXCEPTION 'H17 address: a placeholder is still present after the change. Rolled back.'; END IF;
END
$do$;

\if :apply
\echo
\echo 'apply=1: COMMIT'
COMMIT;
\else
\echo
\echo 'DRY RUN: ROLLBACK (nothing was changed). Run again with -v apply=1 to change for real.'
ROLLBACK;
\endif
