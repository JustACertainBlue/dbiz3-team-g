-- H21: what changes, per workshop version and per field. Needs h21_contacts_rules.sql and h21_contacts_load.sql first.
-- Versions looked at: the published one (provider_profiles.published_version_no, version_status Verified) and the one working version
-- (Draft / Pending Verification / Revision Required, at most one: provider_one_working_version_uq). Superseded versions are history: never touched.
-- Labels (Khánh Linh 13/12):
--   thay               new value in the CSV, different from the stored one → replace (or add the key)
--   da_dung            new value in the CSV, already stored → nothing to do
--   xoa_gia            no new value, the stored value is fake → REMOVE the key (the page then hides the line)
--   giu                no new value, the stored value is not fake (or absent) → keep
--   giu_xuong_tu_doi   working version only: the workshop already typed its own non-fake value (differs from the published one) → keep
--   khong_ban_cong_khai the workshop has no published version → nothing is changed for it
-- Only the keys phone_number and business_email of contact_information change; every other key stays.
CREATE TEMP TABLE h21_fields(field text PRIMARY KEY);
INSERT INTO h21_fields VALUES ('phone_number'), ('business_email');

CREATE TEMP TABLE h21_pub AS
SELECT c.provider_id, v.version_no, v.contact_information AS contact
FROM h21_csv c
JOIN public.provider_profiles p ON p.provider_id::text = c.provider_id
JOIN public.provider_profile_versions v ON v.provider_id = p.provider_id AND v.version_no = p.published_version_no AND v.version_status = 'Verified';

CREATE TEMP TABLE h21_work AS
SELECT c.provider_id, v.version_no, v.contact_information AS contact
FROM h21_csv c
JOIN public.provider_profiles p ON p.provider_id::text = c.provider_id
JOIN public.provider_profile_versions v ON v.provider_id = p.provider_id AND v.version_status IN ('Draft', 'Pending Verification', 'Revision Required')
  AND v.version_no IS DISTINCT FROM p.published_version_no;

CREATE TEMP TABLE h21_plan AS
WITH wanted AS (
  SELECT c.provider_id, f.field, CASE f.field WHEN 'phone_number' THEN c.phone_new ELSE c.email_new END AS new_value
  FROM h21_csv c CROSS JOIN h21_fields f)
SELECT w.provider_id, pub.version_no, 'cong_khai'::text AS kind, w.field, pub.contact, w.new_value,
  CASE WHEN w.new_value IS NOT NULL THEN CASE WHEN pub.contact->>w.field = w.new_value THEN 'da_dung' ELSE 'thay' END
       WHEN pg_temp.h21_is_fake(w.field, pub.contact->>w.field) THEN 'xoa_gia'
       ELSE 'giu' END AS label
FROM wanted w JOIN h21_pub pub USING (provider_id)
UNION ALL
SELECT w.provider_id, wk.version_no, 'dang_lam', w.field, wk.contact, w.new_value,
  CASE WHEN NOT ((wk.contact->>w.field) IS NOT DISTINCT FROM (pub.contact->>w.field) OR pg_temp.h21_is_fake(w.field, wk.contact->>w.field)) THEN 'giu_xuong_tu_doi'
       WHEN w.new_value IS NOT NULL THEN CASE WHEN wk.contact->>w.field = w.new_value THEN 'da_dung' ELSE 'thay' END
       WHEN pg_temp.h21_is_fake(w.field, wk.contact->>w.field) THEN 'xoa_gia'
       ELSE 'giu' END
FROM wanted w JOIN h21_work wk USING (provider_id) JOIN h21_pub pub USING (provider_id)
UNION ALL
SELECT c.provider_id, NULL, 'cong_khai', '-', NULL, NULL, 'khong_ban_cong_khai'
FROM h21_csv c WHERE NOT EXISTS (SELECT 1 FROM h21_pub pub WHERE pub.provider_id = c.provider_id);

-- a version to change must hold a JSON object (never write into NULL or a non-object)
DO $do$
DECLARE msg text;
BEGIN
  SELECT string_agg(DISTINCT format('provider_id %s, version %s', provider_id, version_no), '; ') INTO msg
  FROM h21_plan WHERE label IN ('thay', 'xoa_gia') AND (contact IS NULL OR jsonb_typeof(contact) <> 'object');
  IF msg IS NOT NULL THEN RAISE EXCEPTION 'H21: contact_information is not a JSON object, DỪNG, không đổi gì: %', msg; END IF;
END
$do$;

-- one row per version to change: the contact before and after
CREATE TEMP TABLE h21_target AS
SELECT provider_id, version_no, kind, contact AS old_contact,
  (contact - coalesce(array_agg(field) FILTER (WHERE label = 'xoa_gia'), '{}'::text[]))
    || coalesce(jsonb_object_agg(field, new_value) FILTER (WHERE label = 'thay'), '{}'::jsonb) AS new_contact
FROM h21_plan WHERE label IN ('thay', 'xoa_gia')
GROUP BY provider_id, version_no, kind, contact;
