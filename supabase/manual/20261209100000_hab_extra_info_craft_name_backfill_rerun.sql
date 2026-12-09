-- RE-RUN of the backfill of 20261209100000_hab_extra_info_craft_name.sql (docs/build/prod-h11-extra-info.md §3, step 6).
-- Run it AFTER the H11 application is deployed: it catches every parking_note / child_policy that the OLD application wrote between the
-- migration and the deploy. Idempotent: it only writes rows whose extra_info is still NULL, so it never brings back a row the owner removed
-- (an emptied list is '[]', not NULL). Old text longer than 300 characters is skipped, not cut.
BEGIN;
SET LOCAL lock_timeout = '5s';
WITH p AS (
  UPDATE public.provider_profiles SET extra_info = jsonb_build_array(jsonb_build_object('label', 'Đỗ xe', 'value', btrim(parking_note)))
  WHERE extra_info IS NULL AND parking_note IS NOT NULL AND btrim(parking_note) <> '' AND length(btrim(parking_note)) <= 300
  RETURNING 1)
SELECT count(*) AS provider_rows_written FROM p;
WITH e AS (
  UPDATE public.experiences SET extra_info = jsonb_build_array(jsonb_build_object('label', 'Trẻ em', 'value', btrim(child_policy)))
  WHERE extra_info IS NULL AND child_policy IS NOT NULL AND btrim(child_policy) <> '' AND length(btrim(child_policy)) <= 300
  RETURNING 1)
SELECT count(*) AS experience_rows_written FROM e;
COMMIT;
