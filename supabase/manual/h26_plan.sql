-- H26: what the H26 scripts would change, computed from the live rows (needs h26_rules.sql first). Can run more than once in one
-- session (h26_apply.sql runs it once to find the locks, then again under the locks). Writes only temp tables:
--   h26_target(part, tbl, pk, col, lock_keys, old_json, new_json)  one row per value to change (the column's value as jsonb)
--   h26_manual(part, tbl, pk, label)                                  leftovers NOT changed, for a decision by hand (no names)
--   h26_counts(part, label, n)                                        counts only (report)
-- Parts (H26 prompt, approved by Khánh Linh 13/12):
--   1  experiences.cancellation_policy notes "Dữ liệu mẫu:" prefix, every experience (bookings.conditions_snapshot: count only)
--   2  experiences with a tester tag that are still on the public catalog (rule of src/lib/explore/catalog.ts eligibleRows) get
--      archived_at = now(), unless they have an On hold / Booked booking (BR-019, the app refuses to archive those: listed);
--      bookings and chats of every tester-tagged experience are counted, never changed
--   4  account_status_history.reason, agency_review_records.comments, provider_verification_reviews.revision_comments that
--      match a marker → the neutral sentence of h26_neutral (no rule → listed)
--   5a provider_profile_versions.business_registration_number DEMO84-<n> → HKD-HN-<n>; a clash with another Verified number or
--      any other DEMO-like value → listed
--   5b stored_files.file_name demo84-… → h26_file_name, only for files whose name is shown as text (certificate of a workshop
--      version, registration document of a company, chat attachment); others counted (image alt only); Storage is not touched
--   5c registration_submission_versions full_name / company_name: "[DEMO]" prefix dropped; when the rest still has a marker it
--      becomes the account's CURRENT value (user_accounts.full_name / agency_profiles.company_name) if that is clean, else listed
DROP TABLE IF EXISTS h26_target, h26_manual, h26_counts;
CREATE TEMP TABLE h26_target(part text, tbl text, pk text, col text, lock_keys text[], old_json jsonb, new_json jsonb);
CREATE TEMP TABLE h26_manual(part text, tbl text, pk text, label text);
CREATE TEMP TABLE h26_counts(part text, label text, n bigint);

-- 1. notes
INSERT INTO h26_target
SELECT '1', 'experiences', e.experience_id::text, 'cancellation_policy', ARRAY['provider:' || e.provider_id],
       to_jsonb(e.cancellation_policy), to_jsonb(pg_temp.h26_policy_fixed(e.cancellation_policy))
FROM public.experiences e WHERE pg_temp.h26_policy_fixed(e.cancellation_policy) IS NOT NULL;
INSERT INTO h26_counts SELECT '1', 'notes_con_dau_vet_sau_khi_sua', count(*) FROM h26_target t
WHERE t.part = '1' AND coalesce(t.new_json ->> 'notes', '') ~* pg_temp.h25_markers();
INSERT INTO h26_counts SELECT '1', 'bookings_snapshot_co_du_lieu_mau (khong sua)', count(*) FROM public.bookings b
WHERE b.conditions_snapshot::text ~* 'dữ liệu mẫu';

-- 2. tester experiences
CREATE TEMP TABLE h26_tester ON COMMIT DROP AS
SELECT e.experience_id, e.provider_id, e.archived_at,
  (e.archived_at IS NULL AND pp.verification_status = 'Verified' AND pp.published_version_no IS NOT NULL AND v.version_status = 'Verified'
   AND vi.is_active AND u.account_status = 'Active') AS cong_khai,
  coalesce(u.account_status, '?') AS chu_xuong,
  EXISTS (SELECT 1 FROM public.bookings b WHERE b.experience_id = e.experience_id AND b.status IN ('On hold', 'Booked')) AS dat_cho_dang_chay
FROM public.experiences e
LEFT JOIN public.provider_profiles pp ON pp.provider_id = e.provider_id
LEFT JOIN public.provider_profile_versions v ON v.provider_id = pp.provider_id AND v.version_no = pp.published_version_no
LEFT JOIN public.villages vi ON vi.village_id = pp.village_id
LEFT JOIN public.user_accounts u ON u.user_id = pp.user_id
WHERE pg_temp.h26_tester(e.name) OR pg_temp.h26_tester(e.description);
INSERT INTO h26_target
SELECT '2', 'experiences', t.experience_id::text, 'archived_at', ARRAY['provider:' || t.provider_id], to_jsonb(t.archived_at), to_jsonb(now())
FROM h26_tester t WHERE t.cong_khai AND NOT t.dat_cho_dang_chay;
INSERT INTO h26_manual SELECT '2', 'experiences', t.experience_id::text, 'cong_khai_nhung_co_dat_cho_dang_chay' FROM h26_tester t
WHERE t.cong_khai AND t.dat_cho_dang_chay;
INSERT INTO h26_counts
SELECT '2', 'trai_nghiem_tester: ' || CASE WHEN t.cong_khai THEN 'cong_khai' ELSE 'khong_cong_khai' END || ', chu_xuong=' || t.chu_xuong, count(*)
FROM h26_tester t GROUP BY 2
UNION ALL SELECT '2', 'dat_cho_cua_trai_nghiem_tester (khong sua)', count(*) FROM public.bookings b WHERE b.experience_id IN (SELECT experience_id FROM h26_tester)
UNION ALL SELECT '2', 'chat_gan_trai_nghiem_tester (khong sua)', count(*) FROM public.chat_sessions c WHERE c.experience_id IN (SELECT experience_id FROM h26_tester)
UNION ALL SELECT '2', 'tin_nhan_gan_trai_nghiem_tester (khong sua)', count(*) FROM public.chat_messages m WHERE m.experience_id IN (SELECT experience_id FROM h26_tester)
UNION ALL SELECT '2', 'mo_ta_co_dau_vet_khong_co_the_tester (khong sua)', count(*) FROM public.experiences e
  WHERE NOT (pg_temp.h26_tester(e.name) OR pg_temp.h26_tester(e.description)) AND (e.name ~* pg_temp.h25_markers() OR e.description ~* pg_temp.h25_markers());
DROP TABLE h26_tester;

-- 3. agency_profiles: report only
INSERT INTO h26_counts
SELECT '3', 'agency_profiles_mo_ta_hoac_dia_chi_dau_vet: tai_khoan=' || coalesce(u.account_status, '?'), count(*)
FROM public.agency_profiles a LEFT JOIN public.user_accounts u ON u.user_id = a.user_id
WHERE a.description ~* pg_temp.h25_markers() OR a.location::text ~* pg_temp.h25_markers() GROUP BY 2
UNION ALL SELECT '3', 'agency_profiles_email_cong_viec_gia (an tren giao dien, khong sua)', count(*) FROM public.agency_profiles a
  WHERE lower(btrim(a.contact_info ->> 'business_email')) LIKE '%@example.invalid' OR lower(btrim(a.contact_info ->> 'business_email')) LIKE 'demo84-%';

-- 4. reasons / comments
INSERT INTO h26_target
SELECT '4', 'account_status_history', h.history_id::text, 'reason', ARRAY['user:' || h.user_id], to_jsonb(h.reason),
       to_jsonb(pg_temp.h26_neutral('account', h.to_status, h.from_status))
FROM public.account_status_history h WHERE h.reason ~* pg_temp.h25_markers() AND pg_temp.h26_neutral('account', h.to_status, h.from_status) IS NOT NULL;
INSERT INTO h26_target
SELECT '4', 'agency_review_records', r.review_id::text, 'comments', ARRAY['registration:' || coalesce(r.registration_request_id, r.major_change_id)],
       to_jsonb(r.comments), to_jsonb(pg_temp.h26_neutral('agency_review', r.decision, NULL))
FROM public.agency_review_records r WHERE r.comments ~* pg_temp.h25_markers() AND pg_temp.h26_neutral('agency_review', r.decision, NULL) IS NOT NULL;
INSERT INTO h26_target
SELECT '4', 'provider_verification_reviews', r.review_id::text, 'revision_comments', ARRAY['provider:' || r.provider_id],
       to_jsonb(r.revision_comments), to_jsonb(pg_temp.h26_neutral('provider_review', r.decision, NULL))
FROM public.provider_verification_reviews r WHERE r.revision_comments ~* pg_temp.h25_markers() AND pg_temp.h26_neutral('provider_review', r.decision, NULL) IS NOT NULL;
INSERT INTO h26_manual
SELECT '4', 'account_status_history', h.history_id::text, 'khong_co_cau_trung_tinh_cho_' || h.to_status FROM public.account_status_history h
WHERE h.reason ~* pg_temp.h25_markers() AND pg_temp.h26_neutral('account', h.to_status, h.from_status) IS NULL
UNION ALL SELECT '4', 'agency_review_records', r.review_id::text, 'khong_co_cau_trung_tinh_cho_' || r.decision FROM public.agency_review_records r
WHERE r.comments ~* pg_temp.h25_markers() AND pg_temp.h26_neutral('agency_review', r.decision, NULL) IS NULL
UNION ALL SELECT '4', 'provider_verification_reviews', r.review_id::text, 'khong_co_cau_trung_tinh_cho_' || r.decision FROM public.provider_verification_reviews r
WHERE r.revision_comments ~* pg_temp.h25_markers() AND pg_temp.h26_neutral('provider_review', r.decision, NULL) IS NULL;
-- /admin/users/[userId] shows the reason only when changed_by is no known account (page.tsx:29)
INSERT INTO h26_counts SELECT '4', 'ly_do_tai_khoan_dau_vet_dang_hien (changed_by khong ro)', count(*) FROM public.account_status_history h
WHERE h.reason ~* pg_temp.h25_markers() AND NOT EXISTS (SELECT 1 FROM public.user_accounts u WHERE u.user_id = h.changed_by);

-- 5a. registration numbers
INSERT INTO h26_target
SELECT '5a', 'provider_profile_versions', v.provider_id || ':' || v.version_no, 'business_registration_number', ARRAY['provider:' || v.provider_id],
       to_jsonb(v.business_registration_number), to_jsonb(pg_temp.h26_brn(v.business_registration_number))
FROM public.provider_profile_versions v
WHERE pg_temp.h26_brn(v.business_registration_number) IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.provider_profile_versions o WHERE o.provider_id <> v.provider_id
                  AND o.business_registration_number = pg_temp.h26_brn(v.business_registration_number));
INSERT INTO h26_manual
SELECT '5a', 'provider_profile_versions', v.provider_id || ':' || v.version_no,
       CASE WHEN pg_temp.h26_brn(v.business_registration_number) IS NULL THEN 'ma_dang_ky_dau_vet_khac_dinh_dang' ELSE 'ma_moi_trung_xuong_khac' END
FROM public.provider_profile_versions v
WHERE v.business_registration_number ~* pg_temp.h25_markers()
  AND (pg_temp.h26_brn(v.business_registration_number) IS NULL
       OR EXISTS (SELECT 1 FROM public.provider_profile_versions o WHERE o.provider_id <> v.provider_id
                  AND o.business_registration_number = pg_temp.h26_brn(v.business_registration_number)));

-- 5b. file names shown as text
CREATE TEMP TABLE h26_file_owner ON COMMIT DROP AS
SELECT d.file_id, 'provider:' || d.provider_id AS lock_key FROM public.provider_version_documents d
UNION SELECT d.file_id, 'registration:' || d.registration_request_id FROM public.registration_documents d
UNION SELECT a.file_id, 'chat:' || m.chat_session_id FROM public.chat_attachments a JOIN public.chat_messages m ON m.message_id = a.message_id;
INSERT INTO h26_target
SELECT '5b', 'stored_files', f.file_id::text, 'file_name',
       (SELECT array_agg(o.lock_key ORDER BY pg_temp.h26_lock_rank(o.lock_key), o.lock_key COLLATE "C") FROM h26_file_owner o WHERE o.file_id = f.file_id),
       to_jsonb(f.file_name), to_jsonb(pg_temp.h26_file_name(f.file_name))
FROM public.stored_files f
WHERE pg_temp.h26_file_name(f.file_name) IS NOT NULL AND EXISTS (SELECT 1 FROM h26_file_owner o WHERE o.file_id = f.file_id);
INSERT INTO h26_counts SELECT '5b', 'file_demo84_khong_hien_ten (chi alt anh, khong sua)', count(*) FROM public.stored_files f
WHERE pg_temp.h26_file_name(f.file_name) IS NOT NULL AND NOT EXISTS (SELECT 1 FROM h26_file_owner o WHERE o.file_id = f.file_id);
DROP TABLE h26_file_owner;

-- 5c. registration versions
CREATE TEMP TABLE h26_reg ON COMMIT DROP AS
SELECT s.registration_request_id, s.version_no, c.col, c.old_value, pg_temp.h26_reg_strip(c.old_value) AS stripped, c.current_value
FROM public.registration_submission_versions s
JOIN public.agency_registration_requests q ON q.registration_request_id = s.registration_request_id
LEFT JOIN public.user_accounts u ON u.user_id = q.agency_user_id
LEFT JOIN public.agency_profiles a ON a.registration_request_id = s.registration_request_id
CROSS JOIN LATERAL (VALUES ('full_name', s.full_name::text, u.full_name::text), ('company_name', s.company_name::text, a.company_name::text)) c(col, old_value, current_value)
WHERE c.old_value ~* pg_temp.h25_markers();
INSERT INTO h26_target
SELECT '5c', 'registration_submission_versions', r.registration_request_id || ':' || r.version_no, r.col, ARRAY['registration:' || r.registration_request_id],
       to_jsonb(r.old_value),
       to_jsonb(CASE WHEN r.stripped !~* pg_temp.h25_markers() THEN r.stripped
                     WHEN pg_temp.h25_owner_ok(r.current_value) THEN btrim(r.current_value) ELSE r.stripped END)
FROM h26_reg r
WHERE r.stripped !~* pg_temp.h25_markers() OR pg_temp.h25_owner_ok(r.current_value) OR r.stripped <> r.old_value;
INSERT INTO h26_manual
SELECT '5c', 'registration_submission_versions', r.registration_request_id || ':' || r.version_no, r.col || '_van_con_dau_vet_gia_tri_hien_tai_khong_sach'
FROM h26_reg r WHERE r.stripped ~* pg_temp.h25_markers() AND NOT pg_temp.h25_owner_ok(r.current_value);
DROP TABLE h26_reg;
