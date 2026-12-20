-- H29: what the H29 scripts would change, from the live rows and the CSV in h29_csv (needs h29_rules.sql and h29_load_csv.sql
-- first). Can run more than once in one session (h29_apply.sql runs it once to find the locks, then again under them).
-- Writes only temp tables:
--   h29_found(tbl, pk, ma, cot, n, cau, lock_key, chu, trai_nghiem, cong_khai, tai_khoan)  every sentence with a marker
--   h29_problems(dong, ma, cot, cau_so, loi)                                              CSV rows that cannot be applied
--   h29_edits(tbl, pk, col, jkey, n, txt, lock_key)                                       valid CSV rows, one per sentence
--   h29_target(tbl, pk, col, lock_keys, old_json, new_json)                               one row per column to change
-- Scope (Việc 2b + 3): agency_profiles description / location.<key> (every account status, reported per status), experiences
-- name / description without a tester tag (public or not, reported). Only a sentence listed in h29_found may be replaced.
DROP TABLE IF EXISTS h29_found, h29_problems, h29_edits, h29_target;
CREATE TEMP TABLE h29_found(tbl text, pk text, ma text, cot text, n integer, cau text, lock_key text, chu text, trai_nghiem text, cong_khai boolean, tai_khoan text);
CREATE TEMP TABLE h29_problems(dong bigint, ma text, cot text, cau_so text, loi text);
CREATE TEMP TABLE h29_edits(tbl text, pk text, col text, jkey text, n integer, txt text, lock_key text);
CREATE TEMP TABLE h29_target(tbl text, pk text, col text, lock_keys text[], old_json jsonb, new_json jsonb);

-- 1. sentences with a marker
INSERT INTO h29_found
SELECT 'agency_profiles', a.agency_id::text, pg_temp.h29_short(a.agency_id), s.cot, s.n, s.cau, 'agency:' || a.agency_id, a.company_name, NULL, NULL,
       coalesce(u.account_status, '?')
FROM public.agency_profiles a
LEFT JOIN public.user_accounts u ON u.user_id = a.user_id
CROSS JOIN LATERAL (
  SELECT 'agency_profiles.description'::text AS cot, d.n, d.cau FROM pg_temp.h29_sentences(a.description) d
  UNION ALL
  SELECT 'agency_profiles.location.' || e.key, l.n, l.cau
  FROM jsonb_each(CASE WHEN jsonb_typeof(a.location) = 'object' THEN a.location ELSE '{}'::jsonb END) e
  CROSS JOIN LATERAL pg_temp.h29_sentences(CASE WHEN jsonb_typeof(e.value) = 'string' THEN e.value #>> '{}' END) l
) s
WHERE s.cau ~* pg_temp.h25_markers();

INSERT INTO h29_found
SELECT 'experiences', e.experience_id::text, pg_temp.h29_short(e.experience_id), s.cot, s.n, s.cau, 'provider:' || e.provider_id,
       coalesce(v.business_name, '?'), e.name,
       coalesce(e.archived_at IS NULL AND pp.verification_status = 'Verified' AND pp.published_version_no IS NOT NULL
                AND v.version_status = 'Verified' AND vi.is_active AND u.account_status = 'Active', false),
       coalesce(u.account_status, '?')
FROM public.experiences e
LEFT JOIN public.provider_profiles pp ON pp.provider_id = e.provider_id
LEFT JOIN public.provider_profile_versions v ON v.provider_id = pp.provider_id AND v.version_no = pp.published_version_no
LEFT JOIN public.villages vi ON vi.village_id = pp.village_id
LEFT JOIN public.user_accounts u ON u.user_id = pp.user_id
CROSS JOIN LATERAL (
  SELECT 'experiences.name'::text AS cot, 1 AS n, btrim(e.name) AS cau
  UNION ALL
  SELECT 'experiences.description', d.n, d.cau FROM pg_temp.h29_sentences(e.description) d
) s
WHERE NOT (pg_temp.h26_tester(e.name) OR pg_temp.h26_tester(e.description)) AND s.cau ~* pg_temp.h25_markers();

-- 2. CSV rows → sentences to replace (or problems)
CREATE TEMP TABLE h29_rows ON COMMIT DROP AS
SELECT row_number() OVER () AS dong, lower(btrim(coalesce(c.ma, ''))) AS ma, btrim(coalesce(c.cot, '')) AS cot, btrim(coalesce(c.cau_so, '')) AS cau_so,
       coalesce(c.cau_moi, '') AS cau_moi
FROM h29_csv c;

CREATE TEMP TABLE h29_resolved ON COMMIT DROP AS
SELECT r.*, CASE WHEN r.cot LIKE 'agency_profiles.%' THEN 'agency_profiles' WHEN r.cot LIKE 'experiences.%' THEN 'experiences' END AS tbl,
  CASE WHEN r.cot = 'agency_profiles.description' OR r.cot = 'experiences.description' THEN 'description'
       WHEN r.cot = 'experiences.name' THEN 'name'
       WHEN r.cot ~ '^agency_profiles\.location\.[A-Za-z0-9_]+$' THEN 'location' END AS col,
  CASE WHEN r.cot ~ '^agency_profiles\.location\.' THEN substr(r.cot, length('agency_profiles.location.') + 1) END AS jkey,
  CASE WHEN r.cau_so ~ '^[0-9]{1,4}$' THEN r.cau_so::integer END AS n,
  (SELECT array_agg(x.pk) FROM (
     SELECT a.agency_id::text AS pk FROM public.agency_profiles a WHERE r.cot LIKE 'agency_profiles.%' AND r.ma ~ '^[0-9a-f]{8}$' AND pg_temp.h29_short(a.agency_id) = r.ma
     UNION ALL
     SELECT e.experience_id::text FROM public.experiences e WHERE r.cot LIKE 'experiences.%' AND r.ma ~ '^[0-9a-f]{8}$' AND pg_temp.h29_short(e.experience_id) = r.ma) x) AS pks
FROM h29_rows r;

INSERT INTO h29_problems
SELECT dong, ma, cot, cau_so, loi FROM (
  SELECT r.*, CASE
    WHEN r.col IS NULL THEN 'cot_khong_hop_le'
    WHEN r.n IS NULL THEN 'cau_so_khong_hop_le'
    WHEN coalesce(cardinality(r.pks), 0) = 0 THEN 'ma_khong_tim_thay'
    WHEN cardinality(r.pks) > 1 THEN 'ma_trung_nhieu_dong'
    WHEN count(*) OVER (PARTITION BY r.ma, r.cot, r.n) > 1 THEN 'dong_lap_lai'
    WHEN NOT EXISTS (SELECT 1 FROM h29_found f WHERE f.tbl = r.tbl AND f.pk = r.pks[1] AND f.cot = r.cot AND f.n = r.n) THEN 'cau_khong_co_dau_vet'
    WHEN r.cau_moi ~* pg_temp.h25_markers() THEN 'cau_moi_con_dau_vet'
    WHEN r.cau_moi ~ '[\n\r]' THEN 'cau_moi_co_xuong_dong'
  END AS loi FROM h29_resolved r) p
WHERE loi IS NOT NULL;

INSERT INTO h29_edits
SELECT r.tbl, r.pks[1], r.col, r.jkey, r.n, r.cau_moi, f.lock_key
FROM h29_resolved r JOIN h29_found f ON f.tbl = r.tbl AND f.pk = r.pks[1] AND f.cot = r.cot AND f.n = r.n
WHERE NOT EXISTS (SELECT 1 FROM h29_problems p WHERE p.dong = r.dong);
DROP TABLE h29_rows, h29_resolved;

-- 3. one target per column (the sentences of one column are replaced together, numbers refer to the current text)
INSERT INTO h29_target
SELECT g.tbl, g.pk, g.col, ARRAY[g.lock_key],
  CASE g.col WHEN 'name' THEN to_jsonb(x.name) ELSE to_jsonb(x.description) END,
  CASE g.col WHEN 'name' THEN to_jsonb(btrim(g.edits -> 0 ->> 'text', E' \t\r\n')) ELSE to_jsonb(pg_temp.h29_replace(x.description, g.edits)) END
FROM (SELECT tbl, pk, col, min(lock_key) AS lock_key, jsonb_agg(jsonb_build_object('n', n, 'text', txt)) AS edits FROM h29_edits
      WHERE tbl = 'experiences' GROUP BY tbl, pk, col) g
JOIN public.experiences x ON x.experience_id::text = g.pk;

INSERT INTO h29_target
SELECT 'agency_profiles', g.pk, 'description', ARRAY[g.lock_key], to_jsonb(a.description), to_jsonb(nullif(pg_temp.h29_replace(a.description, g.edits), ''))
FROM (SELECT pk, min(lock_key) AS lock_key, jsonb_agg(jsonb_build_object('n', n, 'text', txt)) AS edits FROM h29_edits
      WHERE tbl = 'agency_profiles' AND col = 'description' GROUP BY pk) g
JOIN public.agency_profiles a ON a.agency_id::text = g.pk;

INSERT INTO h29_target
SELECT 'agency_profiles', k.pk, 'location', ARRAY[min(k.lock_key)], to_jsonb(a.location),
       a.location || jsonb_object_agg(k.jkey, to_jsonb(pg_temp.h29_replace(a.location ->> k.jkey, k.edits)))
FROM (SELECT pk, jkey, min(lock_key) AS lock_key, jsonb_agg(jsonb_build_object('n', n, 'text', txt)) AS edits FROM h29_edits
      WHERE tbl = 'agency_profiles' AND col = 'location' GROUP BY pk, jkey) k
JOIN public.agency_profiles a ON a.agency_id::text = k.pk
GROUP BY k.pk, a.location;

-- 4. results the app would refuse: an empty required value or a value too long for its column
INSERT INTO h29_problems
SELECT NULL, pg_temp.h29_short(t.pk::uuid), t.tbl || '.' || t.col, NULL, loi FROM (
  SELECT t.*, CASE
    WHEN t.col IN ('name', 'description') AND t.tbl = 'experiences' AND btrim(coalesce(t.new_json #>> '{}', '')) = '' THEN 'ket_qua_trong'
    WHEN t.col = 'name' AND length(t.new_json #>> '{}') > 255 THEN 'ten_qua_dai'
    WHEN t.tbl = 'agency_profiles' AND t.col = 'description' AND length(coalesce(t.new_json #>> '{}', '')) > 1000 THEN 'mo_ta_qua_1000_ky_tu'
    WHEN t.col = 'location' AND EXISTS (SELECT 1 FROM jsonb_each(t.new_json) e WHERE e.value = to_jsonb(''::text) AND t.old_json -> e.key <> to_jsonb(''::text)) THEN 'dia_chi_trong'
  END AS loi FROM h29_target t) t
WHERE loi IS NOT NULL;
