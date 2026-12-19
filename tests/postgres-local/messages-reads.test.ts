import { appendFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { withApplicationStore } from '@/lib/db/application-store'
import { invalidateReadCache, readCacheTtlMs } from '@/lib/db/read-cache'
import { sessionContextFor, type SessionContext } from '@/lib/auth/session'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { meterPool, type ReadStat } from '../helpers/pg-meter'
;(globalThis as { React?: typeof React }).React = React

// Egress round 5 read meter: rows and bytes that /messages (first load, a poll without and with a new message), the header
// badge and the agency booking detail (each AutoRefresh) pull from PostgreSQL. Opt-in, on a throw-away LOCAL database that
// this file reseeds and fills with DETERMINISTIC generated chats (no production data):
//   HAB_MEASURE=1 HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_egress5 npx vitest run tests/postgres-local/messages-reads.test.ts
// HAB_MEASURE_OUT=<file> appends one JSON line per scenario. The same file runs before and after round 5: when the list
// route returns no poll_cursor (before), a poll is the old one (whole list + latest page of the open Chat).
let viewer: SessionContext
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => undefined, set: () => {} }), headers: () => new Headers() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))
vi.mock('@/lib/auth/server-session', () => ({ currentServerSession: async () => viewer }))

const enabled = localPgEnabled() && process.env.HAB_MEASURE === '1'
const AGENCY = DEMO_IDENTITIES.agency

/** Generated chats for the demo agency: 3 per published seed provider (1 Active where the pair has none, 2 Closed), 40 messages each
 *  (a request card at 5, an event card every 10th, the last one a hold reminder in every third chat), 5 bookings per pair,
 *  and 120 extra On hold / Booked bookings of other agencies (the Explore snapshot reads those). md5-derived ids. */
const GENERATE = `
BEGIN;
SET LOCAL session_replication_role = replica;
CREATE TEMP TABLE g_pairs ON COMMIT DROP AS
  SELECT p.provider_id, p.user_id AS provider_user, row_number() OVER (ORDER BY p.provider_id) AS n,
    (SELECT e.experience_id FROM public.experiences e WHERE e.provider_id = p.provider_id ORDER BY e.experience_id LIMIT 1) AS experience_id
  FROM public.provider_profiles p WHERE p.published_version_no IS NOT NULL;
DELETE FROM g_pairs WHERE experience_id IS NULL;
INSERT INTO public.bookings (booking_id, agency_id, provider_id, experience_id, start_at, duration_minutes, group_size, agreed_price_total, conditions_snapshot, status, created_at, updated_at, hold_expires_at, end_at, arrival_at)
  SELECT md5('e5-booking-' || g.n || '-' || k)::uuid, '${AGENCY.agencyId}', g.provider_id, g.experience_id,
    timestamptz '2027-02-01 09:00+07' + (g.n * 5 + k) * interval '1 day', 60, 4, 1000000,
    '{"notice_period_hours":24,"cancellation_policy":{"before_hours":24,"refund_percent":80}}',
    (ARRAY['On hold','Booked','Completed','Cancelled','Booked'])[k], timestamptz '2026-12-01 09:00+07',
    CASE WHEN k = 3 THEN timestamptz '2027-02-01 09:00+07' + (g.n * 5 + k) * interval '1 day' ELSE timestamptz '2026-12-01 09:00+07' END,
    timestamptz '2026-12-04 09:00+07', timestamptz '2027-02-01 10:00+07' + (g.n * 5 + k) * interval '1 day',
    CASE WHEN k = 3 THEN timestamptz '2027-02-01 09:00+07' + (g.n * 5 + k) * interval '1 day' END
  FROM g_pairs g, generate_series(1, 5) k;
INSERT INTO public.bookings (booking_id, agency_id, provider_id, experience_id, start_at, duration_minutes, group_size, agreed_price_total, conditions_snapshot, status, created_at, updated_at, hold_expires_at, end_at)
  SELECT md5('e5-other-' || i)::uuid, a.agency_id, g.provider_id, g.experience_id,
    timestamptz '2027-03-01 09:00+07' + i * interval '1 day', 60, 2, 500000,
    '{"notice_period_hours":24,"cancellation_policy":{"before_hours":24,"refund_percent":80}}',
    CASE WHEN i % 2 = 0 THEN 'Booked' ELSE 'On hold' END, now(), now(), now() + interval '72 hours',
    timestamptz '2027-03-01 10:00+07' + i * interval '1 day'
  FROM generate_series(1, 120) i
  JOIN g_pairs g ON g.n = 1 + i % (SELECT count(*) FROM g_pairs)
  CROSS JOIN LATERAL (SELECT agency_id FROM public.agency_profiles WHERE agency_id <> '${AGENCY.agencyId}' ORDER BY agency_id OFFSET i % 3 LIMIT 1) a;
CREATE TEMP TABLE g_chats ON COMMIT DROP AS
  SELECT md5('e5-chat-' || g.n || '-' || c)::uuid AS chat_session_id, g.*, c,
    CASE WHEN c = 1 AND NOT EXISTS (SELECT 1 FROM public.chat_sessions s WHERE s.agency_id = '${AGENCY.agencyId}' AND s.provider_id = g.provider_id AND s.status = 'Active') THEN 'Active' ELSE 'Closed' END AS status,
    timestamptz '2026-11-01 08:00+07' + (g.n * 3 + c) * interval '1 day' AS started_at
  FROM g_pairs g, generate_series(1, 3) c;
INSERT INTO public.chat_sessions (chat_session_id, agency_id, provider_id, source, experience_id, status, started_at, last_message_at, closed_at, closed_by)
  SELECT chat_session_id, '${AGENCY.agencyId}', provider_id, 'Explore', experience_id, status, started_at, started_at + interval '40 minutes',
    CASE WHEN status = 'Closed' THEN started_at + interval '2 hours' END, CASE WHEN status = 'Closed' THEN '${AGENCY.userId}'::uuid END
  FROM g_chats;
INSERT INTO public.chat_participants (chat_session_id, user_id, unread_count)
  SELECT chat_session_id, '${AGENCY.userId}', (n + c) % 4 FROM g_chats
  UNION ALL SELECT chat_session_id, provider_user, (n * c) % 3 FROM g_chats;
INSERT INTO public.chat_messages (message_id, chat_session_id, sender_user_id, text, message_kind, booking_id, sent_at)
  SELECT md5('e5-msg-' || ch.chat_session_id || '-' || m)::uuid, ch.chat_session_id,
    CASE WHEN m % 10 = 0 OR (m = 40 AND ch.c = 3) THEN NULL WHEN m % 2 = 0 THEN ch.provider_user ELSE '${AGENCY.userId}'::uuid END,
    CASE
      WHEN m = 40 AND ch.c = 3 THEN json_build_object('type','booking_event','v',1,'event','hold_reminder','booking_id',md5('e5-booking-' || ch.n || '-1')::text)::text
      WHEN m % 10 = 0 THEN json_build_object('type','booking_event','v',1,'event',(ARRAY['created','paid','booked','completed'])[m / 10],'booking_id',md5('e5-booking-' || ch.n || '-' || (1 + m / 10))::text,'experience_name','Trải nghiệm sinh','group_size',4,'total',1000000)::text
      WHEN m = 5 THEN json_build_object('type','booking_request','v',1,'experience_id',ch.experience_id,'experience_name','Trải nghiệm sinh','date','2027-02-10','group_size',4)::text
      ELSE 'Tin nhắn sinh số ' || m || ' của hội thoại ' || ch.c || ' với xưởng ' || ch.n || '. Nội dung mẫu đủ dài để giống một câu trao đổi thật về lịch, số khách và giá.'
    END,
    CASE WHEN m % 10 = 0 OR (m = 40 AND ch.c = 3) THEN 'Booking Update' WHEN m = 5 THEN 'Quote Request' ELSE 'User Text' END,
    CASE WHEN m % 10 = 0 THEN md5('e5-booking-' || ch.n || '-' || (1 + m / 10))::uuid WHEN m = 40 AND ch.c = 3 THEN md5('e5-booking-' || ch.n || '-1')::uuid END,
    ch.started_at + m * interval '1 minute'
  FROM g_chats ch, generate_series(1, 40) m;
COMMIT;`

describe.skipIf(!enabled)('egress round 5 read meter | generated chats on a local database', () => {
  let pg: LocalPg, stat: { start(): void; stop(): ReadStat }
  const ids: Record<string, string> = {}
  const call = async (handler: (request: Request, context: { params: Record<string, string> }) => Promise<Response>, url: string, params: Record<string, string> = {}) => {
    const response = await handler(new Request(`http://localhost${url}`, { headers: { cookie: 'hab_demo_account=agency' } }), { params })
    if (response.status >= 300) throw new Error(`${url} ${response.status} ${await response.clone().text()}`)
    return response.json() as Promise<any>
  }
  const results: Record<string, ReadStat> = {}
  const measure = async (label: string, work: () => Promise<unknown>) => {
    invalidateReadCache()
    await withApplicationStore(pg.store, async () => { await work() }) // warm the in-process read cache, as a running server has it
    stat.start()
    await withApplicationStore(pg.store, async () => { await work() })
    results[label] = stat.stop()
    if (process.env.HAB_MEASURE_OUT) appendFileSync(process.env.HAB_MEASURE_OUT, JSON.stringify({ label, ...results[label] }) + '\n')
  }

  beforeAll(async () => {
    process.env.HAB_READ_CACHE_SECONDS = String(readCacheTtlMs({ NODE_ENV: 'production' }) / 1000)
    pg = openLocalPg(6)
    await pg.reseed()
    await pg.pool.query(GENERATE)
    stat = meterPool(pg.pool)
    ids.chat = (await pg.pool.query(`SELECT p.chat_session_id FROM public.chat_participants p JOIN public.chat_sessions s USING (chat_session_id)
      WHERE p.user_id = $1 AND s.status = 'Active' ORDER BY (SELECT count(*) FROM public.chat_messages m WHERE m.chat_session_id = p.chat_session_id) DESC, 1 LIMIT 1`, [AGENCY.userId])).rows[0].chat_session_id
    ids.counterpart = (await pg.pool.query(`SELECT user_id FROM public.chat_participants WHERE chat_session_id = $1 AND user_id <> $2`, [ids.chat, AGENCY.userId])).rows[0].user_id
    ids.booking = (await pg.pool.query(`SELECT booking_id FROM public.bookings WHERE agency_id = $1 AND status = 'Booked' ORDER BY booking_id LIMIT 1`, [AGENCY.agencyId])).rows[0].booking_id
    viewer = await withApplicationStore(pg.store, () => sessionContextFor(AGENCY))
  })
  afterAll(async () => {
    console.log(JSON.stringify(Object.fromEntries(Object.entries(results).map(([label, value]) => [label, { rows: value.rows, bytes: value.bytes, queries: value.queries }])), null, 2))
    await pg?.close()
  })

  it('/messages first load, polls, header badge, agency booking detail', async () => {
    const list = await import('@/app/api/iac/chats/route')
    const messages = await import('@/app/api/iac/chats/[id]/messages/route')
    const counts = await pg.pool.query(`SELECT (SELECT count(*) FROM public.chat_participants WHERE user_id = $1)::int AS chats,
      (SELECT count(*) FROM public.chat_messages m JOIN public.chat_participants p USING (chat_session_id) WHERE p.user_id = $1)::int AS messages`, [AGENCY.userId])
    expect(counts.rows[0].chats).toBeGreaterThanOrEqual(15)

    let listCursor = '', threadCursor = ''
    const firstLoad = async () => {
      const [a, b] = await Promise.all([call(list.GET as any, '/api/iac/chats'), call(messages.GET as any, `/api/iac/chats/${ids.chat}/messages`, { id: ids.chat })])
      listCursor = a.data.poll_cursor ?? ''; threadCursor = b.data.poll_cursor ?? ''
    }
    // A poll as the client sends it: the old one (no cursor support) or the new one (server cursors sent back).
    const poll = async () => {
      const [a, b] = await Promise.all([
        call(list.GET as any, listCursor ? `/api/iac/chats?since=${encodeURIComponent(listCursor)}` : '/api/iac/chats'),
        call(messages.GET as any, `/api/iac/chats/${ids.chat}/messages${threadCursor ? `?after_cursor=${encodeURIComponent(threadCursor)}` : ''}`, { id: ids.chat }),
      ])
      listCursor = a.data.poll_cursor ?? ''; threadCursor = b.data.poll_cursor ?? ''
    }
    await measure('messages-first-load', firstLoad) // also leaves the cursors of the last load for the polls
    await measure('messages-poll-no-new', poll)
    await measure('messages-poll-one-new', async () => {
      await pg.pool.query(`WITH m AS (INSERT INTO public.chat_messages (message_id, chat_session_id, sender_user_id, text, message_kind, sent_at)
        VALUES (gen_random_uuid(), $1, $2, 'Tin mới khi đo', 'User Text', now()) RETURNING sent_at)
        UPDATE public.chat_sessions SET last_message_at = (SELECT sent_at FROM m) WHERE chat_session_id = $1`, [ids.chat, ids.counterpart])
      await pg.pool.query(`UPDATE public.chat_participants SET unread_count = unread_count + 1 WHERE chat_session_id = $1 AND user_id = $2`, [ids.chat, AGENCY.userId])
      await poll()
    })
    await measure('header-badge', () => call(list.GET as any, listCursor ? '/api/iac/chats?view=summary' : '/api/iac/chats'))
    const { default: Detail } = await import('@/app/agency/[agencyId]/bookings/[bookingId]/page')
    await measure('agency-booking-detail', async () => renderToStaticMarkup(await Detail({ params: { agencyId: AGENCY.agencyId!, bookingId: ids.booking } } as any)))
  }, 120_000)
})
