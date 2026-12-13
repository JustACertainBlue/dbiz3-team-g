-- H25: which artisan_names change, per workshop version. Needs h25_demo_rules.sql first. Writes temp tables only.
-- Versions looked at (as H21): the published one (provider_profiles.published_version_no, version_status Verified) and the one
-- working version (Draft / Pending Verification / Revision Required, not the published number; at most one per workshop).
-- Superseded versions are history: never touched. Owner name = user_accounts.full_name of provider_profiles.user_id (the name
-- shown in the owner box of the workshop and experience pages, src/lib/explore/v3-detail.ts).
-- Labels (H25 prompt; choices for the open cases written in the H25 report):
--   thay                the version holds at least one fake name and the owner name is usable → every fake name becomes the owner
--                       name, real names stay, duplicates dropped (h25_fixed_names)
--   giu                 no fake name (or no list) → keep. For a working version this also covers "the workshop already fixed it"
--   chu_xuong_khong_ro  fake name, but the owner full_name is empty or itself holds a marker → keep, listed for a manual decision
--   khong_ban_cong_khai the workshop has no published version → nothing is changed for it (as H21), counted
CREATE TEMP TABLE h25_versions AS
SELECT p.provider_id::text AS provider_id, v.version_no, 'cong_khai'::text AS kind, v.artisan_names AS names, u.full_name AS owner
FROM public.provider_profiles p
JOIN public.provider_profile_versions v ON v.provider_id = p.provider_id AND v.version_no = p.published_version_no AND v.version_status = 'Verified'
LEFT JOIN public.user_accounts u ON u.user_id = p.user_id
UNION ALL
SELECT p.provider_id::text, v.version_no, 'dang_lam', v.artisan_names, u.full_name
FROM public.provider_profiles p
JOIN public.provider_profile_versions v ON v.provider_id = p.provider_id AND v.version_status IN ('Draft', 'Pending Verification', 'Revision Required')
  AND v.version_no IS DISTINCT FROM p.published_version_no
LEFT JOIN public.user_accounts u ON u.user_id = p.user_id
WHERE p.published_version_no IS NOT NULL;

CREATE TEMP TABLE h25_plan AS
SELECT provider_id, version_no, kind, names,
  CASE WHEN NOT pg_temp.h25_has_fake(names) THEN 'giu'
       WHEN NOT pg_temp.h25_owner_ok(owner) THEN 'chu_xuong_khong_ro'
       ELSE 'thay' END AS label,
  CASE WHEN pg_temp.h25_has_fake(names) AND pg_temp.h25_owner_ok(owner) THEN pg_temp.h25_fixed_names(names, owner) END AS new_names
FROM h25_versions
UNION ALL
-- workshops never published: their versions (any status but Superseded) with a fake name are only counted
SELECT p.provider_id::text, v.version_no, 'chua_cong_khai', v.artisan_names, 'khong_ban_cong_khai', NULL
FROM public.provider_profiles p
JOIN public.provider_profile_versions v ON v.provider_id = p.provider_id AND v.version_status <> 'Superseded'
WHERE p.published_version_no IS NULL AND pg_temp.h25_has_fake(v.artisan_names);

-- one row per version to change: the names before and after
CREATE TEMP TABLE h25_target AS
SELECT provider_id, version_no, kind, names AS old_names, new_names
FROM h25_plan WHERE label = 'thay' AND new_names IS DISTINCT FROM names;
