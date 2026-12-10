-- H18 (Entry 167): UNDO of h18_images_apply.sql. Deletes the profile_media rows listed in h18_images_backup.csv (written BEFORE the copy by
-- h18_images_backup.sh), only when the row is still exactly what the copy wrote (same experience, file, category, order). A row the owner changed
-- since (edited in "Sửa trải nghiệm", which rewrites profile_media) is not deleted and is reported as skipped. Storage and stored_files are untouched.
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir=/path/to/backup/folder -f supabase/manual/h18_images_restore.sql
\set ON_ERROR_STOP on
\if :{?dir}
\else
DO $do$ BEGIN RAISE EXCEPTION 'H18 restore: pass -v dir=<the folder h18_images_backup.sh wrote>'; END $do$;
\endif
\cd :dir
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TEMP TABLE h18_back(profile_media_id uuid, experience_id uuid, file_id uuid, category text, display_order integer);
\copy h18_back FROM 'h18_images_backup.csv' CSV HEADER
WITH d AS (
  DELETE FROM public.profile_media pm USING h18_back b
  WHERE pm.profile_media_id = b.profile_media_id AND pm.experience_id = b.experience_id AND pm.file_id = b.file_id
    AND pm.category = b.category AND pm.display_order = b.display_order RETURNING pm.profile_media_id)
SELECT (SELECT count(*) FROM d) AS removed, (SELECT count(*) FROM h18_back) - (SELECT count(*) FROM d) AS skipped;
COMMIT;
\echo 'images restore: COMMIT'
