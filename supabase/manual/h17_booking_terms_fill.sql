-- H17 part A, point 1 (Entry 166): fill price_per_person, group_discounts and location_address into bookings.conditions_snapshot for every
-- Booking that lacks one of them (h17_sets.sql: values of its Experience now; a key the Booking already has is never overwritten).
-- Idempotent: a second run finds 0 rows. Run it BEFORE the merge, and AGAIN right after the deploy (catches a Booking the old code rewrote
-- in between). Needs migration 20261209170000 first (a Booking above the current max_participants could not be updated without it).
-- ONE transaction, lock_timeout 5 s, the app's advisory locks (provider → booking, as src/lib/db/lock-keys.ts). Only conditions_snapshot
-- changes (updated_at untouched). By default it ends in ROLLBACK (dry run). It COMMITs only with  -v apply=1 .
--   psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h17_booking_terms_fill.sql              (dry run)
--   psql -X -v ON_ERROR_STOP=1 -v apply=1 -f supabase/manual/h17_booking_terms_fill.sql   (real)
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

DO $do$
BEGIN
  IF pg_get_functiondef('public.booking_group_within_capacity()'::regprocedure) NOT LIKE '%TG_OP = ''UPDATE''%' THEN
    RAISE EXCEPTION 'H17: apply migration 20261209170000_hab_booking_capacity_on_change.sql first (npm run db:migrate). Nothing changed.';
  END IF;
END
$do$;

-- The app's locks, then the set again: a Booking written meanwhile is read fresh.
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:provider:' || provider_id, 0))) AS provider_locks FROM (SELECT DISTINCT provider_id::text AS provider_id FROM h17_fill ORDER BY 1) s;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:booking:' || booking_id, 0))) AS booking_locks FROM (SELECT booking_id FROM h17_fill ORDER BY booking_id::text) s;
DROP TABLE h17_fill, h17_addr;
\ir h17_sets.sql

CREATE TEMP TABLE h17_fill_done(booking_id uuid);
WITH u AS (
  UPDATE public.bookings b SET conditions_snapshot = f.new_snapshot
  FROM h17_fill f WHERE b.booking_id = f.booking_id AND b.conditions_snapshot = f.old_snapshot
  RETURNING b.booking_id)
INSERT INTO h17_fill_done SELECT booking_id FROM u;

\echo
\echo '== Filled (status | bookings) =='
SELECT f.status, count(*) AS bookings FROM h17_fill f JOIN h17_fill_done d USING (booking_id) GROUP BY 1 ORDER BY 1;
DO $do$
DECLARE planned integer := (SELECT count(*) FROM h17_fill); done integer := (SELECT count(*) FROM h17_fill_done);
BEGIN
  IF planned <> done THEN RAISE EXCEPTION 'H17 fill: planned % booking(s), filled %. Rolled back.', planned, done; END IF;
  IF EXISTS (SELECT 1 FROM public.bookings WHERE NOT (conditions_snapshot ?& ARRAY['price_per_person', 'group_discounts', 'location_address'])) THEN
    RAISE EXCEPTION 'H17 fill: a Booking still lacks a key after the fill. Rolled back.'; END IF;
  IF EXISTS (SELECT 1 FROM h17_fill f JOIN public.bookings b USING (booking_id)
             WHERE b.conditions_snapshot - ARRAY['price_per_person', 'group_discounts', 'location_address'] <> f.old_snapshot - ARRAY['price_per_person', 'group_discounts', 'location_address']) THEN
    RAISE EXCEPTION 'H17 fill: another key of conditions_snapshot changed. Rolled back.'; END IF;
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
