import { createHash } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { demoRepository, withApplicationStore } from '@/lib/db/application-store'
import { invalidateReadCache } from '@/lib/db/read-cache'
import { sessionContextFor, type SessionContext } from '@/lib/auth/session'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { countingStore } from '../helpers/counting-store'
import { oldListMatchingSessions, oldLoadOverview, oldLoadReviewQueue, queueProjection } from '../helpers/egress6-oracle'
import { EGRESS6_FROM, EGRESS6_TO } from '../helpers/egress6-data'

// Egress round 6: /admin reads aggregates (adminOverview) instead of whole bookings / history / chats tables, catalog tables
// through the read cache, two columns of the accounts it needs, and a light agency review queue (no documents, Storage or
// accounts); screen 22 history reads only the first Agency message of the company's own sessions. Every result is compared
// with the code of main d49b9207 (tests/helpers/egress6-oracle.ts); reads are counted with the counting store.
vi.mock('@/lib/storage/object-store', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/storage/object-store')>()
  return { ...actual, objectExists: vi.fn(actual.objectExists) }
})
const objectStore = await import('@/lib/storage/object-store')
const loaders = await import('@/lib/adm/v3-loaders')
const matching = await import('@/lib/matching/session-service')
const review = await import('@/lib/auth/agency-review')

const id = (text: string) => { const h = createHash('md5').update(text).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}` }
const STATUSES = ['On hold', 'Booked', 'Completed', 'Cancelled', 'Booked', 'Completed']
const BOUNDARY: Record<number, string> = {
  1: '2026-11-14T16:59:59.999Z', 2: '2026-11-14T17:00:00.000Z', 3: '2026-12-15T16:59:59.999Z',
  4: '2026-12-15T17:00:00.000Z', 5: '2026-11-30T16:59:59.999Z', 6: '2026-11-30T17:00:00.000Z',
}
const iso = (base: string, hours: number) => new Date(Date.parse(base) + hours * 3_600_000).toISOString()

/** 120 bookings over Sept–Dec 2026 in all statuses (six exactly on a Hanoi day boundary), a chat for every third one plus
 *  40 chats without a booking, status history with some bookings moved to Booked twice. */
function enrichBookings() {
  const providers = json().all('provider_profiles'), agencies = json().all('agency_profiles'), experiences = json().all('experiences')
  for (let i = 1; i <= 120; i++) {
    const provider = providers[i % providers.length], agency = agencies[(i * 7) % agencies.length]
    const experience = experiences.find(row => row.provider_id === provider.provider_id)!
    const status = STATUSES[i % 6], created = BOUNDARY[i] ?? iso('2026-09-01T00:00:00+07:00', i * 25)
    const chatId = i % 3 === 0 ? id(`u6-chat-b-${i}`) : ''
    if (chatId) json().insert('chat_sessions', { chat_session_id: chatId, agency_id: agency.agency_id, provider_id: provider.provider_id, source: 'Explore', matching_session_id: '', experience_id: experience.experience_id, quote_request_id: '', booking_id: '', status: 'Closed', started_at: iso(created, -24), last_message_at: '', closed_at: iso(created, -22), closed_by: agency.user_id })
    const bookingId = id(`u6-booking-${i}`)
    json().insert('bookings', { booking_id: bookingId, agency_id: agency.agency_id, provider_id: provider.provider_id, experience_id: experience.experience_id, source_chat_session_id: chatId, start_at: iso('2028-01-01T00:00:00+07:00', i * 2), duration_minutes: '60', group_size: String(1 + (i % 12)), agreed_price_total: String(500000 + (i % 9) * 100000), conditions_snapshot: '{}', status, created_at: created, updated_at: created, hold_expires_at: iso(created, 72), end_at: iso('2028-01-01T01:00:00+07:00', i * 2), arrival_at: '' })
    const history = (n: number, from: string, to: string, at: string) => json().insert('booking_status_history', { history_id: id(`u6-h${n}-${i}`), booking_id: bookingId, from_status: from, to_status: to, changed_by: agency.user_id, changed_at: at, reason: to === 'Cancelled' ? 'Generated' : '' })
    history(1, '', 'On hold', created)
    if (status === 'Booked' || status === 'Completed') history(2, 'On hold', 'Booked', iso(created, (i % 5) * 24 + 3))
    if (status === 'Completed') history(3, 'Booked', 'Completed', iso(created, 20 * 24))
    if (status === 'Cancelled') history(4, 'On hold', 'Cancelled', iso(created, 48))
    if (status === 'Booked' && i % 4 === 1) { history(5, 'Booked', 'On hold', iso(created, 6 * 24)); history(6, 'On hold', 'Booked', iso(created, (20 + (i % 40)) * 24)) }
  }
  for (let j = 1; j <= 40; j++) {
    const provider = providers[j % providers.length], agency = agencies[(j * 3) % agencies.length]
    json().insert('chat_sessions', { chat_session_id: id(`u6-chat-x-${j}`), agency_id: agency.agency_id, provider_id: provider.provider_id, source: 'Explore', matching_session_id: '', experience_id: '', quote_request_id: '', booking_id: '', status: 'Closed', started_at: iso('2026-09-01T08:00:00+07:00', j * 61), last_message_at: '', closed_at: iso('2026-09-01T10:00:00+07:00', j * 61), closed_by: agency.user_id })
  }
}

/** 25 AI matching sessions of the demo agency (more than the limit of 20) and 6 of another one; every 7th has no Agency message. */
function enrichMatching() {
  const other = json().all('agency_profiles').find(row => row.agency_id !== DEMO_IDENTITIES.agency.agencyId)!.agency_id
  for (const [agencyId, count, tag] of [[DEMO_IDENTITIES.agency.agencyId!, 25, 'a'], [other, 6, 'b']] as const) {
    for (let s = 1; s <= count; s++) {
      const sessionId = id(`u6-ms-${tag}-${s}`), started = iso('2026-10-01T09:00:00+07:00', s * 5 + (tag === 'b' ? 1 : 0))
      json().insert('matching_sessions', { matching_session_id: sessionId, agency_id: agencyId, conversation_context: JSON.stringify({ notes: 'x'.repeat(500) }), started_at: started, last_activity_at: iso(started, ((s * 13) % 40) / 60 + 0.5), status: 'active' })
      for (let m = 1; m <= 6; m++) {
        const agencyTurn = m % 2 === 1 && s % 7 !== 0
        json().insert('matching_messages', { message_id: id(`u6-mm-${tag}-${s}-${m}`), matching_session_id: sessionId, sender: agencyTurn ? 'Agency' : 'Assistant', text: agencyTurn ? `Câu ${m} của phiên ${s}${tag}` : `Gợi ý ${m}`, sent_at: iso(started, m / 60) })
      }
    }
  }
}

const metered = async <T>(work: () => Promise<T>) => { const { store, meter } = countingStore(); const result = await withApplicationStore(store, work); return { result, meter } }
let hdt: SessionContext, ubnd: SessionContext, ubndBatTrang: SessionContext
const RANGES: Array<[string, string]> = [[EGRESS6_FROM, EGRESS6_TO], ['2026-11-01', '2026-11-30'], ['2026-11-30', '2026-12-01'], ['2026-10-05', '2026-11-04'], ['2026-09-01', '2026-09-01']]
const previousTtl = process.env.HAB_READ_CACHE_SECONDS

beforeAll(async () => {
  hdt = await sessionContextFor(DEMO_IDENTITIES.hdt)
  ubnd = await sessionContextFor(DEMO_IDENTITIES.ubnd)
  const batTrang = json().all('villages').find(row => row.source_code === 'DEMO-HN-BATTRANG')!.village_id
  ubndBatTrang = { ...ubnd, assignedVillageId: batTrang }
})
afterAll(() => { if (previousTtl === undefined) delete process.env.HAB_READ_CACHE_SECONDS; else process.env.HAB_READ_CACHE_SECONDS = previousTtl; invalidateReadCache() })

describe('egress round 6 | /admin overview from SQL aggregates', () => {
  beforeEach(() => { json().reset(); enrichBookings(); delete process.env.HAB_READ_CACHE_SECONDS; invalidateReadCache() })

  for (const [label, session] of [['HDT', () => hdt], ['UBND (own village)', () => ubnd], ['UBND (Bát Tràng)', () => ubndBatTrang]] as const) {
    it(`${label}: every range gives the same numbers as the old loadOverview`, async () => {
      for (const [from, to] of RANGES) {
        const expected = await oldLoadOverview(session(), from, to)
        expect(await loaders.loadOverview(session(), from, to), `${from}..${to}`).toEqual(expected)
      }
      const expected = await oldLoadOverview(session(), EGRESS6_FROM, EGRESS6_TO)
      expect(expected.monthly.some(month => month.total > 0)).toBe(true)
    })
  }

  it('reads no bookings / history / chats rows, no table whole (catalog cached), and at most the accounts of its organizations', async () => {
    process.env.HAB_READ_CACHE_SECONDS = '300'
    await metered(() => loaders.loadOverview(hdt, EGRESS6_FROM, EGRESS6_TO)) // warm the catalog cache, as a running server has it
    const { meter } = await metered(() => loaders.loadOverview(hdt, EGRESS6_FROM, EGRESS6_TO))
    expect(meter.scans).toEqual({})
    expect(meter.byTable.booking_status_history).toBeUndefined()
    expect(meter.byTable.chat_sessions).toBeUndefined()
    expect(meter.byTable.bookings ?? 0).toBeLessThanOrEqual(40) // aggregate rows only: months × statuses, one per workshop / company
    const organizations = json().all('agency_profiles').length + json().all('provider_profiles').length
    expect(meter.byTable.user_accounts ?? 0).toBeLessThanOrEqual(organizations)
    expect(meter.byTable.user_accounts ?? 0).toBeLessThan(json().all('user_accounts').length)
  })

  it('store: adminOverview returns the totals behind the page (fixture store)', async () => {
    const providers = json().all('provider_profiles').filter(row => row.village_id === ubndBatTrang.assignedVillageId).map(row => row.provider_id)
    const totals = await demoRepository().adminOverview!({ from: EGRESS6_FROM, to: EGRESS6_TO, today: '2026-12-20', providerIds: providers })
    expect(totals.monthly.every(row => row.month >= '2026-11' && row.month <= '2026-12')).toBe(true)
    expect(totals.providerTotals.every(row => providers.includes(row.provider_id))).toBe(true)
    expect(totals.scopeAgencyIds).not.toBeNull()
    expect((await demoRepository().adminOverview!({ from: EGRESS6_FROM, to: EGRESS6_TO, today: '2026-12-20', providerIds: null })).scopeAgencyIds).toBeNull()
  })
})

describe('egress round 6 | review queue: light agency items, catalog workshops', () => {
  beforeEach(() => { json().reset(); delete process.env.HAB_READ_CACHE_SECONDS; invalidateReadCache(); vi.mocked(objectStore.objectExists).mockClear() })

  it('agencyReviewQueueItems equals agencyReviews projected on id, kind, name, status, submitted, fields, history', async () => {
    const expected = queueProjection(await review.agencyReviews(hdt) as never)
    expect(expected.length).toBeGreaterThan(5)
    vi.mocked(objectStore.objectExists).mockClear()
    const { result, meter } = await metered(() => review.agencyReviewQueueItems(hdt))
    expect(result).toEqual(expected)
    expect(objectStore.objectExists).not.toHaveBeenCalled()
    for (const table of ['registration_documents', 'stored_files', 'user_accounts']) expect(meter.byTable[table], table).toBeUndefined()
    expect(Object.keys(meter.scans).filter(table => table !== 'agency_profiles')).toEqual([]) // agency_profiles: catalog (cache off here)
    await expect(review.agencyReviewQueueItems(ubnd)).rejects.toThrow()
  })

  for (const [label, session] of [['HDT', () => hdt], ['UBND', () => ubnd]] as const) {
    it(`${label}: loadReviewQueue equals the old one and reads no table whole once the catalog is warm`, async () => {
      const expected = await oldLoadReviewQueue(session())
      expect(await loaders.loadReviewQueue(session())).toEqual(expected)
      process.env.HAB_READ_CACHE_SECONDS = '300'
      await metered(() => loaders.loadReviewQueue(session()))
      vi.mocked(objectStore.objectExists).mockClear()
      const { meter } = await metered(() => loaders.loadReviewQueue(session()))
      expect(meter.scans).toEqual({})
      expect(objectStore.objectExists).not.toHaveBeenCalled()
    })
  }
})

describe('egress round 6 | screen 22 history: the first Agency message of the company\'s own sessions', () => {
  beforeEach(() => { json().reset(); enrichMatching() })

  it('equals the old listMatchingSessions for every agency (limit 20, sessions without an Agency message left out)', async () => {
    for (const agency of json().all('agency_profiles')) {
      const expected = await oldListMatchingSessions(agency.agency_id, 20)
      expect(await matching.listMatchingSessions(agency.agency_id, 20), agency.agency_id).toEqual(expected)
    }
    expect((await oldListMatchingSessions(DEMO_IDENTITIES.agency.agencyId!, 20)).length).toBe(20)
  })

  it('reads one row per own session from matching_messages, nothing of other companies, no table whole', async () => {
    const own = json().all('matching_sessions').filter(row => row.agency_id === DEMO_IDENTITIES.agency.agencyId).length
    const { meter } = await metered(() => matching.listMatchingSessions(DEMO_IDENTITIES.agency.agencyId!, 20))
    expect(meter.scans).toEqual({})
    expect(meter.byTable.matching_messages ?? 0).toBeLessThanOrEqual(own)
    expect(meter.byTable.matching_messages ?? 0).toBeGreaterThan(0)
  })

  it('store: firstAgencyMessages gives the earliest Agency message of each session (fixture store)', async () => {
    const sessions = Array.from({ length: 25 }, (_, n) => id(`u6-ms-a-${n + 1}`)) // the generated ones (the seed has sessions of this agency too)
    const rows = await demoRepository().firstAgencyMessages!(sessions)
    expect(new Set(rows.map(row => row.matching_session_id)).size).toBe(rows.length)
    expect(rows.every(row => /^Câu 1 /.test(row.text))).toBe(true)
    expect(Object.keys(rows[0]).sort()).toEqual(['matching_session_id', 'sent_at', 'text'])
  })
})

describe('egress round 6 | PostgreSQL statements and read metrics', () => {
  const fakeDatabase = (tables: Record<string, string[]>, answer: (sql: string) => Record<string, unknown>[]) => {
    const sqls: string[] = []
    const meta = { rows: Object.entries(tables).map(([name, columns]) => ({ schema: 'public', name, columns: columns.map(column => ({ name: column, nullable: true })), keys: [columns[0]] })), rowCount: 1 }
    const database = { query: async (sql: string) => { if (sql.includes('pg_class')) return meta; sqls.push(sql); const rows = answer(sql); return { rows, rowCount: rows.length } }, transaction: async () => { throw new Error('no') }, close: async () => {} }
    return { database, sqls }
  }

  it('adminOverview: aggregate statements by Hanoi time, nothing SELECT *, counted as op="aggregate"', async () => {
    const { AsyncPostgresStore } = await import('@/lib/db/async-store')
    const { getMetrics, resetMetricsForTests } = await import('@/lib/observability/metrics')
    resetMetricsForTests()
    const { database, sqls } = fakeDatabase({ bookings: ['booking_id', 'created_at', 'status'], booking_status_history: ['history_id'], chat_sessions: ['chat_session_id'] },
      sql => sql.includes('GROUP BY') && sql.includes('to_char') ? [{ month: '2026-12', status: 'Booked', n: 2 }] : [])
    const store = new AsyncPostgresStore(database as never)
    const totals = await store.adminOverview({ from: EGRESS6_FROM, to: EGRESS6_TO, today: '2026-12-20', providerIds: null })
    expect(totals.monthly).toEqual([{ month: '2026-12', status: 'Booked', count: 2 }])
    expect(sqls.length).toBeGreaterThan(0)
    for (const sql of sqls) expect(sql).not.toMatch(/SELECT \*/)
    expect(sqls.some(sql => sql.includes("AT TIME ZONE 'Asia/Ho_Chi_Minh'") && sql.includes('GROUP BY'))).toBe(true)
    expect(await getMetrics().registry.metrics()).toMatch(/db_rows_read_total\{table="bookings",op="aggregate"\} 1/)
  })

  it('firstAgencyMessages: DISTINCT ON the session, three columns, counted as op="list"', async () => {
    const { AsyncPostgresStore } = await import('@/lib/db/async-store')
    const { getMetrics, resetMetricsForTests } = await import('@/lib/observability/metrics')
    resetMetricsForTests()
    const row = { matching_session_id: 's1', sent_at: '2026-10-01T00:00:00.000Z', text: 'Xin chào' }
    const { database, sqls } = fakeDatabase({ matching_messages: ['message_id', 'matching_session_id', 'sender', 'text', 'sent_at'] }, () => [row])
    const store = new AsyncPostgresStore(database as never)
    expect(await store.firstAgencyMessages(['s1'])).toEqual([row])
    expect(sqls).toHaveLength(1)
    expect(sqls[0]).toMatch(/SELECT DISTINCT ON \(matching_session_id\) matching_session_id, sent_at, text FROM/)
    expect(sqls[0]).toMatch(/sender = 'Agency'/)
    expect(sqls[0]).toMatch(/ORDER BY matching_session_id, sent_at, message_id/)
    expect(await store.firstAgencyMessages([])).toEqual([])
    expect(sqls).toHaveLength(1)
    expect(await getMetrics().registry.metrics()).toMatch(/db_rows_read_total\{table="matching_messages",op="list"\} 1/)
  })
})
