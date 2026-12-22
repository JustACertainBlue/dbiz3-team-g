// Egress round 6: DETERMINISTIC synthetic rows for a throw-away LOCAL database (md5-derived ids, no production data), on top of
// data/seed: ~2,000 bookings over seven months in all four statuses (some exactly on a Hanoi day boundary), ~5,000 status
// changes (some bookings moved to Booked twice), ~1,100 chats (a third of the bookings came from one), and 30 AI matching
// sessions per Agency (10 messages each; every 7th session has no Agency message).
export const EGRESS6_FROM = '2026-11-15'
export const EGRESS6_TO = '2026-12-15' // 31 days, the longest range the overview allows (#401)

export const EGRESS6_GENERATE = `
BEGIN;
SET LOCAL session_replication_role = replica;
CREATE TEMP TABLE g_prov ON COMMIT DROP AS
  SELECT p.provider_id, p.user_id, row_number() OVER (ORDER BY p.provider_id) AS n,
    (SELECT e.experience_id FROM public.experiences e WHERE e.provider_id = p.provider_id ORDER BY e.experience_id LIMIT 1) AS experience_id
  FROM public.provider_profiles p;
DELETE FROM g_prov WHERE experience_id IS NULL;
CREATE TEMP TABLE g_prov2 ON COMMIT DROP AS SELECT *, row_number() OVER (ORDER BY n) AS k FROM g_prov;
CREATE TEMP TABLE g_ag ON COMMIT DROP AS SELECT a.agency_id, a.user_id, row_number() OVER (ORDER BY a.agency_id) AS k FROM public.agency_profiles a;
CREATE TEMP TABLE g_book ON COMMIT DROP AS
  SELECT i, md5('e6-booking-' || i)::uuid AS booking_id, p.provider_id, p.experience_id, a.agency_id, a.user_id AS agency_user,
    (ARRAY['On hold','Booked','Completed','Cancelled','Booked','Completed'])[1 + i % 6] AS status,
    CASE i
      WHEN 1 THEN timestamptz '2026-11-14 16:59:59.999Z' WHEN 2 THEN timestamptz '2026-11-14 17:00:00Z'
      WHEN 3 THEN timestamptz '2026-12-15 16:59:59.999Z' WHEN 4 THEN timestamptz '2026-12-15 17:00:00Z'
      WHEN 5 THEN timestamptz '2026-11-30 16:59:59.999Z' WHEN 6 THEN timestamptz '2026-11-30 17:00:00Z'
      ELSE timestamptz '2026-06-01 00:00+07' + i * interval '137 minutes' END AS created_at,
    1 + i % 12 AS group_size, 500000 + (i % 9) * 100000 AS price
  FROM generate_series(1, 2000) i
  JOIN g_prov2 p ON p.k = 1 + i % (SELECT count(*) FROM g_prov2)
  JOIN g_ag a ON a.k = 1 + (i * 7) % (SELECT count(*) FROM g_ag);
CREATE TEMP TABLE g_chat ON COMMIT DROP AS
  SELECT md5('e6-chat-b-' || b.i)::uuid AS chat_session_id, b.agency_id, b.agency_user, b.provider_id, b.experience_id, b.created_at - interval '1 day' AS started_at, b.i
  FROM g_book b WHERE b.i % 3 = 0
  UNION ALL
  SELECT md5('e6-chat-x-' || j)::uuid, a.agency_id, a.user_id, p.provider_id, p.experience_id, timestamptz '2026-06-01 08:00+07' + j * interval '7 hours', NULL
  FROM generate_series(1, 450) j
  JOIN g_prov2 p ON p.k = 1 + j % (SELECT count(*) FROM g_prov2)
  JOIN g_ag a ON a.k = 1 + (j * 3) % (SELECT count(*) FROM g_ag);
INSERT INTO public.chat_sessions (chat_session_id, agency_id, provider_id, source, experience_id, status, started_at, last_message_at, closed_at, closed_by)
  SELECT chat_session_id, agency_id, provider_id, 'Explore', experience_id, 'Closed', started_at, started_at + interval '1 hour', started_at + interval '2 hours', agency_user FROM g_chat;
INSERT INTO public.bookings (booking_id, agency_id, provider_id, experience_id, source_chat_session_id, start_at, duration_minutes, group_size, agreed_price_total, conditions_snapshot, status, created_at, updated_at, hold_expires_at, end_at, arrival_at)
  SELECT booking_id, agency_id, provider_id, experience_id, CASE WHEN i % 3 = 0 THEN md5('e6-chat-b-' || i)::uuid END,
    timestamptz '2028-01-01 00:00+07' + i * interval '2 hours', 60, group_size, price,
    '{"notice_period_hours":24,"cancellation_policy":{"before_hours":24,"refund_percent":80}}', status, created_at,
    CASE WHEN status = 'Completed' THEN timestamptz '2028-01-01 01:00+07' + i * interval '2 hours' ELSE created_at END, created_at + interval '72 hours',
    timestamptz '2028-01-01 01:00+07' + i * interval '2 hours', CASE WHEN status = 'Completed' THEN timestamptz '2028-01-01 00:00+07' + i * interval '2 hours' END
  FROM g_book;
INSERT INTO public.booking_status_history (history_id, booking_id, from_status, to_status, changed_by, changed_at, reason)
  SELECT md5('e6-h1-' || i)::uuid, booking_id, NULL, 'On hold', agency_user, created_at, NULL FROM g_book
  UNION ALL SELECT md5('e6-h2-' || i)::uuid, booking_id, 'On hold', 'Booked', agency_user, created_at + (i % 5) * interval '1 day' + interval '3 hours', NULL FROM g_book WHERE status IN ('Booked', 'Completed')
  UNION ALL SELECT md5('e6-h3-' || i)::uuid, booking_id, 'Booked', 'Completed', agency_user, created_at + interval '20 days 2 hours', NULL FROM g_book WHERE status = 'Completed'
  UNION ALL SELECT md5('e6-h4-' || i)::uuid, booking_id, 'On hold', 'Cancelled', agency_user, created_at + interval '2 days', 'Generated cancellation' FROM g_book WHERE status = 'Cancelled'
  UNION ALL SELECT md5('e6-h5-' || i)::uuid, booking_id, 'Booked', 'On hold', agency_user, created_at + interval '6 days', NULL FROM g_book WHERE status = 'Booked' AND i % 4 = 1
  UNION ALL SELECT md5('e6-h6-' || i)::uuid, booking_id, 'On hold', 'Booked', agency_user, created_at + (20 + i % 40) * interval '1 day', NULL FROM g_book WHERE status = 'Booked' AND i % 4 = 1
  UNION ALL SELECT md5('e6-h7-' || i || '-' || r)::uuid, booking_id, NULL, 'On hold', agency_user, created_at + r * interval '1 minute', NULL FROM g_book, generate_series(1, 1) r WHERE i % 2 = 0;
CREATE TEMP TABLE g_ms ON COMMIT DROP AS
  SELECT md5('e6-ms-' || a.k || '-' || s)::uuid AS matching_session_id, a.agency_id, a.k, s,
    timestamptz '2026-10-01 09:00+07' + (a.k * 40 + s) * interval '5 hours' AS started_at
  FROM g_ag a, generate_series(1, 30) s;
INSERT INTO public.matching_sessions (matching_session_id, agency_id, conversation_context, started_at, last_activity_at, status)
  SELECT matching_session_id, agency_id,
    json_build_object('language', 'vi', 'turns', s, 'preferences', json_build_object('budget', 1000000 + s, 'group', 10, 'notes', repeat('Ghi chú sở thích đoàn khách. ', 40)), 'last_candidates', (SELECT json_agg(x) FROM generate_series(1, 12) x))::jsonb,
    started_at, started_at + (10 + (k * 7 + s * 13) % 50) * interval '1 minute', 'active'
  FROM g_ms;
INSERT INTO public.matching_messages (message_id, matching_session_id, sender, text, sent_at)
  SELECT md5('e6-mm-' || ms.matching_session_id || '-' || m)::uuid, ms.matching_session_id,
    CASE WHEN m % 2 = 1 AND ms.s % 7 <> 0 THEN 'Agency' ELSE 'Assistant' END,
    CASE WHEN m % 2 = 1 AND ms.s % 7 <> 0 THEN 'Đoàn ' || (10 + ms.s) || ' khách muốn trải nghiệm làng nghề, câu số ' || m || ' của phiên ' || ms.s || ' công ty ' || ms.k
      ELSE 'Gợi ý số ' || m || ': ' || repeat('Xưởng phù hợp với nhu cầu của đoàn, có thể nhận khách vào buổi sáng. ', 3) END,
    ms.started_at + m * interval '1 minute'
  FROM g_ms ms, generate_series(1, 10) m;
COMMIT;`
