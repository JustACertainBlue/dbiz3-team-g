-- H26: the ONE definition of every change of the H26 scripts (h26_plan / survey / backup / apply / restore), checked by
-- tests/postgres-local/h26-leftovers.test.ts. Session-only functions (pg_temp): nothing is created in the database.
-- It includes h25_demo_rules.sql: a "leftover" is a value that matches pg_temp.h25_markers() (narrowed by H26, see that file).
--   1. notes     : experiences.cancellation_policy->>'notes' loses a leading "Dữ liệu mẫu:" / "Dữ liệu mẫu." (case-insensitive); the
--                  rest of the text is kept as it is; an empty remainder drops the notes key. Every other key is kept.
--   2. tester    : an experience whose name or description holds a tester tag "[T-<Name>-YYYYMMDD-HHMMSS]".
--   4. neutral   : the neutral sentence that replaces a leftover reason / comment, from the decision or the new status;
--                  NULL = no rule (the row is kept and listed).
--   5a. brn      : business_registration_number "DEMO84-<digits>" → "HKD-HN-<same digits>" (passes the form, Zod max 100,
--                  varchar(80); unique among Verified versions is checked by the plan); any other value → NULL (not changed).
--   5b. file name: "demo84-illustration-<rest>" → "hinh-anh-<rest>", other "demo84-<rest>" → "<rest>"; extension kept.
--   5c. reg name : registration_submission_versions full_name / company_name lose a leading "[DEMO]".
\ir h25_demo_rules.sql

CREATE OR REPLACE FUNCTION pg_temp.h26_notes_fixed(notes text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT regexp_replace(notes, '^\s*dữ liệu mẫu\s*[:.]\s*', '', 'i')
$f$;

-- the whole policy after the fix (NULL when the policy has no notes string to fix)
CREATE OR REPLACE FUNCTION pg_temp.h26_policy_fixed(policy jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE
    WHEN jsonb_typeof(policy) <> 'object' OR jsonb_typeof(policy -> 'notes') <> 'string' THEN NULL
    WHEN pg_temp.h26_notes_fixed(policy ->> 'notes') = policy ->> 'notes' THEN NULL
    WHEN btrim(pg_temp.h26_notes_fixed(policy ->> 'notes')) = '' THEN policy - 'notes'
    ELSE jsonb_set(policy, '{notes}', to_jsonb(pg_temp.h26_notes_fixed(policy ->> 'notes')))
  END
$f$;

CREATE OR REPLACE FUNCTION pg_temp.h26_tester(value text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$
  SELECT coalesce(value ~ '\[T-[A-Za-z]+-[0-9]{8}-[0-9]{6}\]', false)
$f$;

-- kind: 'account' (account_status_history: to_status, from_status), 'agency_review' / 'provider_review' (decision)
CREATE OR REPLACE FUNCTION pg_temp.h26_neutral(kind text, status text, from_status text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE kind
    WHEN 'account' THEN CASE status
      WHEN 'Approved' THEN 'Duyệt hồ sơ.'
      WHEN 'Rejected' THEN 'Từ chối hồ sơ.'
      WHEN 'Disabled' THEN 'Khoá tài khoản.'
      WHEN 'Pending Approval' THEN 'Chờ duyệt hồ sơ.'
      WHEN 'Active' THEN CASE WHEN from_status = 'Disabled' THEN 'Mở lại tài khoản.' ELSE 'Kích hoạt tài khoản.' END
    END
    WHEN 'agency_review' THEN CASE status
      WHEN 'Approve' THEN 'Duyệt hồ sơ.' WHEN 'Request More Information' THEN 'Cần bổ sung hồ sơ.' WHEN 'Reject' THEN 'Từ chối hồ sơ.' END
    WHEN 'provider_review' THEN CASE status
      WHEN 'Approve' THEN 'Duyệt hồ sơ.' WHEN 'Request Revision' THEN 'Cần bổ sung hồ sơ.' END
  END
$f$;

CREATE OR REPLACE FUNCTION pg_temp.h26_brn(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE WHEN value ~ '^DEMO84-[0-9]+$' THEN 'HKD-HN-' || substr(value, 8) END
$f$;

CREATE OR REPLACE FUNCTION pg_temp.h26_file_name(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE
    WHEN value ~* '^demo84-illustration-.' THEN 'hinh-anh-' || substr(value, 21)
    WHEN value ~* '^demo84-.' THEN substr(value, 8)
  END
$f$;

CREATE OR REPLACE FUNCTION pg_temp.h26_reg_strip(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT regexp_replace(value, '^\s*\[DEMO\]\s*', '')
$f$;

-- the app's lock order (src/lib/db/lock-keys.ts): provider → booking → pair → chat → everything else, then plain string order
CREATE OR REPLACE FUNCTION pg_temp.h26_lock_rank(lock_key text) RETURNS integer LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE split_part(lock_key, ':', 1) WHEN 'provider' THEN 1 WHEN 'booking' THEN 2 WHEN 'pair' THEN 3 WHEN 'chat' THEN 4 ELSE 5 END
$f$;

-- the primary key of a target row as text (h26_target.pk), per table; only the tables H26 writes
CREATE OR REPLACE FUNCTION pg_temp.h26_pk_sql(tbl text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE tbl
    WHEN 'experiences' THEN 'experience_id::text'
    WHEN 'account_status_history' THEN 'history_id::text'
    WHEN 'agency_review_records' THEN 'review_id::text'
    WHEN 'provider_verification_reviews' THEN 'review_id::text'
    WHEN 'stored_files' THEN 'file_id::text'
    WHEN 'provider_profile_versions' THEN 'provider_id::text || '':'' || version_no'
    WHEN 'registration_submission_versions' THEN 'registration_request_id::text || '':'' || version_no'
  END
$f$;

-- set ONE column of ONE row to new_json (cast to the column's type), only where the column still holds expect_json;
-- returns the number of rows changed (0 or 1). Used by h26_apply.sql (expect = old) and h26_restore.sql (expect = new).
CREATE OR REPLACE FUNCTION pg_temp.h26_set(tbl text, pk text, col text, expect_json jsonb, new_json jsonb) RETURNS integer LANGUAGE plpgsql AS $f$
DECLARE n integer;
BEGIN
  IF pg_temp.h26_pk_sql(tbl) IS NULL THEN RAISE EXCEPTION 'H26: table % is not one H26 writes', tbl; END IF;
  EXECUTE format('UPDATE public.%1$I t SET %2$I = (jsonb_populate_record(NULL::public.%1$I, jsonb_build_object(%3$L, $1))).%2$I
                  WHERE %4$s = $2 AND to_jsonb(t.%2$I) IS NOT DISTINCT FROM $3', tbl, col, col, pg_temp.h26_pk_sql(tbl))
    USING new_json, pk, expect_json;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $f$;

-- every row of the tables H26 writes, as (tbl, pk, row) — the "nothing else changed" check of apply / restore
CREATE OR REPLACE FUNCTION pg_temp.h26_rows(tbls text[]) RETURNS TABLE(tbl text, pk text, r jsonb) LANGUAGE plpgsql AS $f$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY tbls LOOP
    RETURN QUERY EXECUTE format('SELECT %L::text, (%s)::text, to_jsonb(x) FROM public.%I x', t, pg_temp.h26_pk_sql(t), t);
  END LOOP;
END $f$;
