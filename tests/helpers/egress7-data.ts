// Egress round 7: deterministic generated rows for a throw-away LOCAL database (no production data). Run after reseed().
// - 3,000 Tour Agency accounts (a 60-character bcrypt-like password_hash each) in five statuses;
// - a registration request for every Pending Approval / Rejected one (some Request More Information), each with one review
//   record per submitted version (decided_at increasing, so the latest decision of the current version is unambiguous);
// - 1,500 AI matching sessions of another company with a 2 KB conversation_context.
// Ids are md5-derived uuids; session_replication_role = replica, so foreign keys to generated parents are not checked.
export const EGRESS7_HDT_USER = '00000000-0000-4000-8000-0000000000e7'
export const egress7AccountEmail = (i: number) => `e7.Agency${i}@Example.invalid`

export const EGRESS7_GENERATE = String.raw`
BEGIN;
SET LOCAL session_replication_role = replica;
CREATE TEMP TABLE e7 ON COMMIT DROP AS SELECT i,
  (substr(md5('e7-acct-'||i),1,8)||'-'||substr(md5('e7-acct-'||i),9,4)||'-4'||substr(md5('e7-acct-'||i),14,3)||'-8'||substr(md5('e7-acct-'||i),18,3)||'-'||substr(md5('e7-acct-'||i),21,12))::uuid AS user_id,
  (substr(md5('e7-req-'||i),1,8)||'-'||substr(md5('e7-req-'||i),9,4)||'-4'||substr(md5('e7-req-'||i),14,3)||'-8'||substr(md5('e7-req-'||i),18,3)||'-'||substr(md5('e7-req-'||i),21,12))::uuid AS request_id,
  (ARRAY['Approved','Pending Approval','Rejected','Approved','Disabled'])[1 + i % 5] AS status,
  1 + i % 3 AS version_no,
  timestamptz '2026-06-01 08:00+07' + i * interval '37 minutes' AS created
FROM generate_series(1, 3000) AS i;
INSERT INTO public.user_accounts (user_id, email, password_hash, role_code, admin_type, account_status, full_name, title, phone, must_change_password, created_at, updated_at)
SELECT user_id, 'e7.Agency'||i||'@Example.invalid', '$2b$10$'||md5('e7-hash-'||i)||substr(md5('e7-salt-'||i),1,21), 'Tour_Agency', NULL, status,
  'Người liên hệ '||i, 'Điều hành', '09'||lpad((10000000 + i)::text, 8, '0'), false, created, created + interval '1 day'
FROM e7;
INSERT INTO public.agency_registration_requests (registration_request_id, email, pending_password_hash, current_status, agency_user_id, current_version_no, created_at, updated_at)
SELECT request_id, 'e7.Agency'||i||'@Example.invalid', NULL,
  CASE WHEN status = 'Rejected' THEN 'Rejected' WHEN i % 3 = 0 THEN 'Request More Information' ELSE 'Pending Approval' END,
  user_id, version_no, created, created + interval '2 days'
FROM e7 WHERE status IN ('Pending Approval', 'Rejected');
INSERT INTO public.agency_review_records (review_id, registration_request_id, registration_version_no, major_change_id, hdt_user_id, decision, comments, decided_at)
SELECT (substr(md5('e7-rev-'||i||'-'||v),1,8)||'-'||substr(md5('e7-rev-'||i||'-'||v),9,4)||'-4'||substr(md5('e7-rev-'||i||'-'||v),14,3)||'-8'||substr(md5('e7-rev-'||i||'-'||v),18,3)||'-'||substr(md5('e7-rev-'||i||'-'||v),21,12))::uuid,
  request_id, v, NULL, '${'00000000-0000-4000-8000-0000000000e7'}'::uuid,
  CASE WHEN v < version_no THEN 'Request More Information' WHEN status = 'Rejected' THEN 'Reject' WHEN i % 3 = 0 THEN 'Request More Information' ELSE 'Request More Information' END,
  'Nhận xét phiên bản '||v||' của hồ sơ '||i, created + v * interval '1 day'
FROM e7 CROSS JOIN generate_series(1, 3) AS v
WHERE status IN ('Pending Approval', 'Rejected') AND (v < version_no OR (v = version_no AND (status = 'Rejected' OR i % 3 = 0)));
INSERT INTO public.matching_sessions (matching_session_id, agency_id, conversation_context, started_at, last_activity_at, status)
SELECT (substr(md5('e7-ms-'||s),1,8)||'-'||substr(md5('e7-ms-'||s),9,4)||'-4'||substr(md5('e7-ms-'||s),14,3)||'-8'||substr(md5('e7-ms-'||s),18,3)||'-'||substr(md5('e7-ms-'||s),21,12))::uuid,
  '00000000-0000-4000-8000-00000000a0e7'::uuid, jsonb_build_object('notes', repeat('ghi chú ', 256), 'turn', s),
  timestamptz '2026-07-01 09:00+07' + s * interval '1 hour', timestamptz '2026-07-01 09:30+07' + s * interval '1 hour', CASE WHEN s % 9 = 0 THEN 'closed' ELSE 'active' END
FROM generate_series(1, 1500) AS s;
COMMIT;
`
