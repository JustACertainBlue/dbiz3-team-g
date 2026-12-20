-- H18 (Entry 167): survey (only temp tables, never writes to the data) for the one-off copy of workshop images into experience images.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h18_images_survey.sql
-- One transaction, always rolled back. Prints, per experience that gets rows, the images its page shows today and after the copy.
\set ON_ERROR_STOP on
\pset null '(none)'
BEGIN;
\ir h18_images_sets.sql
\echo '== H1 totals =='
SELECT (SELECT count(*) FROM h18_exp) AS experiences_with_page, (SELECT count(DISTINCT experience_id) FROM h18_plan) AS experiences_getting_rows, (SELECT count(*) FROM h18_plan) AS rows_to_insert;
\echo
\echo '== H2 images per experience: before = own shown, add = rows to insert, after = what the OLD page shows (= what the NEW page will show) =='
SELECT b AS before, a AS add, b + a AS after, count(*) AS experiences
FROM (SELECT (SELECT count(*) FROM h18_own o WHERE o.experience_id = x.experience_id) AS b, (SELECT count(*) FROM h18_plan p WHERE p.experience_id = x.experience_id) AS a FROM h18_exp x) t
GROUP BY b, a ORDER BY 1, 2;
\echo
\echo '== H3 five examples (name | before | add | after) =='
SELECT x.name, (SELECT count(*) FROM h18_own o WHERE o.experience_id = x.experience_id) AS before, count(p.*) AS add,
       (SELECT count(*) FROM h18_own o WHERE o.experience_id = x.experience_id) + count(p.*) AS after
FROM h18_exp x LEFT JOIN h18_plan p USING (experience_id) GROUP BY x.experience_id, x.name HAVING count(p.*) > 0 ORDER BY count(p.*) DESC, x.name LIMIT 5;
\echo
\echo '== H4 skipped: workshop image files the old page could not show (not copied) =='
SELECT count(*) AS skipped_files FROM h18_exp x JOIN public.provider_version_media m ON m.provider_id = x.provider_id AND m.version_no = x.published_version_no
WHERE NOT EXISTS (SELECT 1 FROM h18_shown s WHERE s.file_id = m.file_id);
\echo
\echo '== H5 already copied (an earlier run): rows of the plan that exist =='
SELECT count(*) AS already_there FROM h18_plan p JOIN public.profile_media pm USING (profile_media_id);
ROLLBACK;
