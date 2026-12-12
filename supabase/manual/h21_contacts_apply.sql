-- H21: put the team's real workshop contacts into provider_profile_versions.contact_information (phone_number, business_email only).
-- Rules: h21_contacts_rules.sql (fake values, normalisation) and h21_contacts_plan.sql (which versions, which labels).
-- ONE transaction, lock_timeout 5s, the app's advisory lock provider:<id> for every workshop of the CSV (src/lib/db/lock-keys.ts),
-- taken BEFORE the plan is computed. updated_at and audit_logs are not touched (as H16–H18). Prints no phone number or e-mail.
-- By default it ends in ROLLBACK (dry run). It COMMITs only with -v apply=1 AND -v expect=<versions_to_change of the survey>.
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v csv="$HOME/Desktop/xuong-lien-he.csv" -f supabase/manual/h21_contacts_apply.sql                          (dry run)
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v csv="$HOME/Desktop/xuong-lien-he.csv" -v apply=1 -v expect=<n> -f supabase/manual/h21_contacts_apply.sql (real)
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\if :apply
\if :{?expect}
\else
DO $$ BEGIN RAISE EXCEPTION 'H21: apply=1 needs -v expect=<versions_to_change printed by h21_contacts_survey.sql>'; END $$;
\endif
\endif
\if :{?expect}
\else
\set expect ''
\endif
BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT set_config('h21.expect', :'expect', true) AS expect;
\ir h21_contacts_rules.sql
\ir h21_contacts_load.sql

-- the app's locks (hashed like AsyncPostgresStore.lock: hashtextextended('hab:'||key, 0)), in the app's string order, then the plan
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:provider:' || provider_id, 0))) AS provider_locks
FROM (SELECT DISTINCT p.provider_id::text COLLATE "C" AS provider_id FROM public.provider_profiles p JOIN h21_csv c ON c.provider_id = p.provider_id::text ORDER BY 1) s;
\ir h21_contacts_plan.sql

\echo '== H21 A1: fields per label =='
SELECT kind, field, label, count(*) AS n FROM h21_plan GROUP BY kind, field, label ORDER BY kind, field, label;

CREATE TEMP TABLE h21_outside_before AS
SELECT md5(coalesce(string_agg(v.provider_id::text || ':' || v.version_no || ':' || coalesce(v.contact_information::text, '-'), '|' ORDER BY v.provider_id::text COLLATE "C", v.version_no), '')) AS h
FROM public.provider_profile_versions v WHERE v.provider_id::text NOT IN (SELECT provider_id FROM h21_csv);
CREATE TEMP TABLE h21_inside_before AS
SELECT v.provider_id::text AS provider_id, v.version_no, v.contact_information AS contact
FROM public.provider_profile_versions v WHERE v.provider_id::text IN (SELECT provider_id FROM h21_csv);

CREATE TEMP TABLE h21_done(provider_id text, version_no integer);
WITH upd AS (
  UPDATE public.provider_profile_versions v SET contact_information = t.new_contact
  FROM h21_target t
  WHERE v.provider_id::text = t.provider_id AND v.version_no = t.version_no AND v.contact_information = t.old_contact
  RETURNING v.provider_id::text, v.version_no)
INSERT INTO h21_done SELECT * FROM upd;

\echo '== H21 A2: versions changed =='
SELECT (SELECT count(*) FROM h21_target) AS planned, (SELECT count(*) FROM h21_done) AS changed, nullif(current_setting('h21.expect'), '') AS expect;

DO $do$
DECLARE planned integer := (SELECT count(*) FROM h21_target); done integer := (SELECT count(*) FROM h21_done);
  expect text := nullif(current_setting('h21.expect'), ''); bad integer;
BEGIN
  IF planned <> done THEN RAISE EXCEPTION 'H21: planned % version(s), changed %. Rolled back.', planned, done; END IF;
  IF expect IS NOT NULL AND expect !~ '^[0-9]+$' THEN RAISE EXCEPTION 'H21: -v expect must be a number. Rolled back.'; END IF;
  IF expect IS NOT NULL AND expect::integer <> done THEN
    RAISE EXCEPTION 'H21: the survey said % version(s) to change (-v expect), this run would change %. Run the survey again. Rolled back.', expect, done;
  END IF;
  -- nothing outside the CSV changed
  IF (SELECT h FROM h21_outside_before) IS DISTINCT FROM (SELECT md5(coalesce(string_agg(v.provider_id::text || ':' || v.version_no || ':' || coalesce(v.contact_information::text, '-'), '|' ORDER BY v.provider_id::text COLLATE "C", v.version_no), ''))
      FROM public.provider_profile_versions v WHERE v.provider_id::text NOT IN (SELECT provider_id FROM h21_csv)) THEN
    RAISE EXCEPTION 'H21: a workshop outside the CSV changed. Rolled back.';
  END IF;
  -- inside the CSV: a planned version now holds exactly new_contact, every other version is unchanged
  SELECT count(*) INTO bad FROM h21_inside_before b JOIN public.provider_profile_versions v ON v.provider_id::text = b.provider_id AND v.version_no = b.version_no
  LEFT JOIN h21_target t ON t.provider_id = b.provider_id AND t.version_no = b.version_no
  WHERE v.contact_information IS DISTINCT FROM coalesce(t.new_contact, b.contact);
  IF bad > 0 THEN RAISE EXCEPTION 'H21: % version(s) of the CSV workshops differ from the plan. Rolled back.', bad; END IF;
  -- only phone_number / business_email changed
  SELECT count(*) INTO bad FROM h21_target t WHERE (t.old_contact - 'phone_number' - 'business_email') IS DISTINCT FROM (t.new_contact - 'phone_number' - 'business_email');
  IF bad > 0 THEN RAISE EXCEPTION 'H21: another key of contact_information would change. Rolled back.'; END IF;
END
$do$;
\if :apply
\echo
\echo 'apply=1: COMMIT'
COMMIT;
\else
\echo
\echo 'DRY RUN: ROLLBACK (nothing was changed). Run again with -v apply=1 -v expect=<n> to change for real.'
ROLLBACK;
\endif
