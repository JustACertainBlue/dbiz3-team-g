-- H25: replace the fake artisan names ("[DEMO] Nghệ nhân mẫu N") in provider_profile_versions.artisan_names with the workshop
-- owner's user_accounts.full_name. Rules: h25_demo_rules.sql (fake name, usable owner, fixed list); h25_artisan_plan.sql (which
-- versions: the published one, and the working one only while it still holds a fake name; Superseded never).
-- ONE transaction, lock_timeout 5s, the app's advisory lock provider:<id> (src/lib/db/lock-keys.ts, hashed like
-- AsyncPostgresStore.lock) for every workshop that has a fake name, taken BEFORE the plan is computed; the plan must stay inside
-- the locked set. Only artisan_names changes: updated_at and audit_logs are not touched (as H16–H21). Prints no name.
-- By default it ends in ROLLBACK (dry run). It COMMITs only with -v apply=1 AND -v expect=<versions_to_change of the survey>.
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h25_artisan_apply.sql                          (dry run)
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v apply=1 -v expect=<n> -f supabase/manual/h25_artisan_apply.sql (real)
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\if :apply
\if :{?expect}
\else
DO $$ BEGIN RAISE EXCEPTION 'H25: apply=1 needs -v expect=<versions_to_change printed by h25_demo_survey.sql>'; END $$;
\endif
\endif
\if :{?expect}
\else
\set expect ''
\endif
BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT set_config('h25.expect', :'expect', true) AS expect;
\ir h25_demo_rules.sql

-- the app's locks, in the app's string order, for every workshop with a fake name in a version that is not Superseded
CREATE TEMP TABLE h25_locked AS
SELECT DISTINCT v.provider_id::text COLLATE "C" AS provider_id FROM public.provider_profile_versions v
WHERE v.version_status <> 'Superseded' AND pg_temp.h25_has_fake(v.artisan_names);
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:provider:' || provider_id, 0))) AS provider_locks
FROM (SELECT provider_id FROM h25_locked ORDER BY 1) s;
\ir h25_artisan_plan.sql

\echo '== H25 A1: versions per label =='
SELECT kind, label, count(*) AS n FROM h25_plan WHERE label <> 'giu' OR kind = 'dang_lam' GROUP BY kind, label ORDER BY kind, label;

CREATE TEMP TABLE h25_before AS
SELECT v.provider_id::text AS provider_id, v.version_no, v.artisan_names AS names FROM public.provider_profile_versions v;

CREATE TEMP TABLE h25_done(provider_id text, version_no integer);
WITH upd AS (
  UPDATE public.provider_profile_versions v SET artisan_names = t.new_names
  FROM h25_target t
  WHERE v.provider_id::text = t.provider_id AND v.version_no = t.version_no AND v.artisan_names = t.old_names
  RETURNING v.provider_id::text, v.version_no)
INSERT INTO h25_done SELECT * FROM upd;

\echo '== H25 A2: versions changed =='
SELECT (SELECT count(*) FROM h25_target) AS planned, (SELECT count(*) FROM h25_done) AS changed, nullif(current_setting('h25.expect'), '') AS expect;

DO $do$
DECLARE planned integer := (SELECT count(*) FROM h25_target); done integer := (SELECT count(*) FROM h25_done);
  expect text := nullif(current_setting('h25.expect'), ''); bad integer;
BEGIN
  -- STOP: a workshop to change was not locked before the plan (a fake name appeared in between)
  SELECT count(*) INTO bad FROM h25_target t WHERE t.provider_id NOT IN (SELECT provider_id FROM h25_locked);
  IF bad > 0 THEN RAISE EXCEPTION 'H25: % version(s) to change belong to a workshop that was not locked. Run again. Rolled back.', bad; END IF;
  IF planned <> done THEN RAISE EXCEPTION 'H25: planned % version(s), changed %. Rolled back.', planned, done; END IF;
  IF expect IS NOT NULL AND expect !~ '^[0-9]+$' THEN RAISE EXCEPTION 'H25: -v expect must be a number. Rolled back.'; END IF;
  IF expect IS NOT NULL AND expect::integer <> done THEN
    RAISE EXCEPTION 'H25: the survey said % version(s) to change (-v expect), this run would change %. Run the survey again. Rolled back.', expect, done;
  END IF;
  -- every version holds exactly what the plan says: new_names for a target, its old value for every other one
  SELECT count(*) INTO bad FROM h25_before b
  LEFT JOIN public.provider_profile_versions v ON v.provider_id::text = b.provider_id AND v.version_no = b.version_no
  LEFT JOIN h25_target t ON t.provider_id = b.provider_id AND t.version_no = b.version_no
  WHERE v.provider_id IS NULL OR v.artisan_names IS DISTINCT FROM coalesce(t.new_names, b.names);
  IF bad > 0 THEN RAISE EXCEPTION 'H25: % version(s) differ from the plan. Rolled back.', bad; END IF;
  -- a changed version keeps a non-empty list without a fake name; a Superseded version is never a target
  SELECT count(*) INTO bad FROM h25_target t JOIN public.provider_profile_versions v ON v.provider_id::text = t.provider_id AND v.version_no = t.version_no
  WHERE pg_temp.h25_has_fake(t.new_names) OR jsonb_array_length(t.new_names) = 0 OR v.version_status = 'Superseded';
  IF bad > 0 THEN RAISE EXCEPTION 'H25: % planned list(s) are empty, still fake or Superseded. Rolled back.', bad; END IF;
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
