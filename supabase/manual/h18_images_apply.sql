-- H18 (Entry 167): copy the workshop images the old experience page appended into each experience's own profile_media.
-- Same file_id (no new file, Storage untouched); display_order continues after the experience's own images in the order the old page showed;
-- category = provider_version_media.category; files the page could not show are skipped; idempotent (profile_media_id is md5 of experience+file,
-- and a file the experience already has is not in the plan).
-- ONE transaction, lock_timeout 5s. By default it ends in ROLLBACK (dry run). It COMMITs only with  -v apply=1 .
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h18_images_apply.sql              (dry run)
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v apply=1 -f supabase/manual/h18_images_apply.sql   (real)
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
BEGIN;
SET LOCAL lock_timeout = '5s';
\ir h18_images_sets.sql
CREATE TEMP TABLE h18_done(profile_media_id uuid);
WITH ins AS (
  INSERT INTO public.profile_media(profile_media_id, file_id, agency_id, provider_id, experience_id, category, display_order)
  SELECT profile_media_id, file_id, NULL, NULL, experience_id, category, display_order FROM h18_plan
  ON CONFLICT (profile_media_id) DO NOTHING RETURNING profile_media_id)
INSERT INTO h18_done SELECT profile_media_id FROM ins;
\echo '== inserted =='
SELECT (SELECT count(*) FROM h18_plan) AS planned, (SELECT count(*) FROM h18_done) AS inserted, (SELECT count(DISTINCT experience_id) FROM h18_plan) AS experiences;
DO $do$
DECLARE planned integer := (SELECT count(*) FROM h18_plan); done integer := (SELECT count(*) FROM h18_done); bad integer;
BEGIN
  IF planned <> done THEN RAISE EXCEPTION 'H18: planned % row(s), inserted %. Rolled back.', planned, done; END IF;
  -- after the copy every experience with a page shows (own images after the insert) = (own before) + (planned) images, none lost
  SELECT count(*) INTO bad FROM h18_exp x WHERE
    (SELECT count(DISTINCT s.url_key) FROM public.profile_media pm JOIN h18_shown s ON s.file_id = pm.file_id WHERE pm.experience_id = x.experience_id)
    <> (SELECT count(*) FROM h18_own o WHERE o.experience_id = x.experience_id) + (SELECT count(*) FROM h18_plan p WHERE p.experience_id = x.experience_id);
  IF bad > 0 THEN RAISE EXCEPTION 'H18: % experience(s) would show a different number of images. Rolled back.', bad; END IF;
  SELECT count(*) INTO bad FROM public.profile_media pm WHERE pm.profile_media_id IN (SELECT profile_media_id FROM h18_plan)
    AND pm.experience_id IS NULL;
  IF bad > 0 THEN RAISE EXCEPTION 'H18: inserted row without an experience. Rolled back.'; END IF;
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
