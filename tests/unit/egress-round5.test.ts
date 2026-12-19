import { randomUUID } from 'node:crypto'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import type { SessionContext } from '@/lib/auth/session'
import type { DemoRow } from '@/lib/demo/types'
import { countingStore } from '../helpers/counting-store'
import { oldListChats } from '../helpers/chat-list-oracle'
;(globalThis as { React?: typeof React }).React = React

// Egress round 5: /messages polls only what changed, the header badge reads a summary, the agency booking detail does
// not load blocking bookings. Every result is compared with "the old way": the list of main 0fb92385 (chat-list-oracle)
// and the old client merge of a full latest page (mergeLatestPage). Reads are counted with the counting store.
let viewer: SessionContext
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => undefined, set: () => {} }), headers: () => new Headers() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))
vi.mock('@/lib/auth/server-session', () => ({ currentServerSession: async () => viewer }))

const { AGENCY, PROVIDER, AGENCY_CHAT, PROVIDER_CHAT, PHU_VINH, AGENCY_BOOKING } = await import('./iac-fixtures')
const service = await import('@/lib/iac/chat-service')
const view = await import('@/app/messages/chat-view')

const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
const event = (kind: string, bookingId: string) => JSON.stringify({ type: 'booking_event', v: 1, event: kind, booking_id: bookingId, experience_name: 'Trải nghiệm', group_size: 4, total: 1000000 })
const request = (experienceId: string) => JSON.stringify({ type: 'booking_request', v: 1, experience_id: experienceId, experience_name: 'Trải nghiệm', date: '2027-02-10', group_size: 4 })
function addMessage(chatId: string, at: string, fields: Partial<DemoRow> = {}): DemoRow {
  const row = { message_id: randomUUID(), chat_session_id: chatId, sender_user_id: AGENCY.userId!, text: 'Tin nhắn', message_kind: 'User Text', experience_id: '', quote_request_id: '', booking_id: '', sent_at: at, ...fields }
  json().insert('chat_messages', row)
  json().update('chat_sessions', chat => chat.chat_session_id === chatId, { last_message_at: at })
  return row
}
const strip = (value: object | null) => { if (!value) return value; const { poll_cursor: _cursor, ...rest } = value as Record<string, unknown>; return rest }

/** Four more chats of the demo agency (one per published workshop other than Phú Vinh), ending with: an attachment-only
 *  message, a request card, an event card, a hold reminder; the provider's chat ends with 6 hold reminders (hidden to it). */
function enrich() {
  const providers = json().all('provider_profiles').filter(row => row.published_version_no && row.provider_id !== PHU_VINH).slice(0, 4)
  const chats = providers.map((provider, n) => {
    const chatId = randomUUID(), started = `2026-10-0${n + 1}T08:00:00+07:00`
    const experience = json().all('experiences').find(row => row.provider_id === provider.provider_id)!
    json().insert('chat_sessions', { chat_session_id: chatId, agency_id: AGENCY.agencyId!, provider_id: provider.provider_id, source: 'Explore', matching_session_id: '', experience_id: experience.experience_id, quote_request_id: '', booking_id: '', status: 'Closed', started_at: started, last_message_at: '', closed_at: `2026-10-0${n + 1}T20:00:00+07:00`, closed_by: AGENCY.userId! })
    json().insert('chat_participants', { chat_session_id: chatId, user_id: AGENCY.userId!, last_read_message_id: '', unread_count: String(n) })
    json().insert('chat_participants', { chat_session_id: chatId, user_id: provider.user_id, last_read_message_id: '', unread_count: '0' })
    for (let m = 1; m <= 8; m++) addMessage(chatId, `2026-10-0${n + 1}T09:${String(m).padStart(2, '0')}:00+07:00`, { text: `Tin ${m}`, sender_user_id: m % 2 ? AGENCY.userId! : provider.user_id })
    const last = `2026-10-0${n + 1}T10:00:00+07:00`
    if (n === 0) {
      const message = addMessage(chatId, last, { message_kind: 'Attachment', text: '', sender_user_id: provider.user_id })
      const fileId = randomUUID()
      json().insert('stored_files', { file_id: fileId, file_name: 'lich-trinh.pdf', media_type: 'application/pdf', file_size_bytes: '1200', storage_key: `chat-files/${fileId}` })
      json().insert('chat_attachments', { attachment_id: randomUUID(), message_id: message.message_id, file_id: fileId })
    }
    if (n === 1) addMessage(chatId, last, { message_kind: 'Quote Request', text: request(experience.experience_id) })
    if (n === 2) addMessage(chatId, last, { message_kind: 'Booking Update', text: event('booked', AGENCY_BOOKING), sender_user_id: '', booking_id: AGENCY_BOOKING })
    if (n === 3) addMessage(chatId, last, { message_kind: 'Booking Update', text: event('hold_reminder', AGENCY_BOOKING), sender_user_id: '', booking_id: AGENCY_BOOKING })
    return chatId
  })
  for (let m = 0; m < 6; m++) addMessage(PROVIDER_CHAT, `2026-10-09T10:0${m}:00+07:00`, { message_kind: 'Booking Update', text: event('hold_reminder', AGENCY_BOOKING), sender_user_id: '', booking_id: AGENCY_BOOKING })
  return chats
}
const metered = async <T>(work: () => Promise<T>) => { const { store, meter } = countingStore(); const result = await withApplicationStore(store, work); return { result, meter } }

describe('egress round 5 | A. chat list reads the last K messages per chat, not every message', () => {
  beforeEach(() => { json().reset(); enrich() })

  for (const [label, session] of [['Tour Agency', AGENCY], ['Local Provider', PROVIDER]] as const) {
    it(`${label}: the list equals the old one; no table read whole; at most K messages per chat (+ the whole of an all-hidden chat)`, async () => {
      const expected = await oldListChats(session)
      expect(expected.length).toBeGreaterThan(0)
      const { result, meter } = await metered(() => service.listChats(session))
      expect(result).toEqual(expected)
      expect(meter.scans).toEqual({})
      const hiddenTail = label === 'Local Provider' ? json().all('chat_messages').filter(row => row.chat_session_id === PROVIDER_CHAT).length : 0
      expect(meter.byTable.chat_messages ?? 0).toBeLessThanOrEqual(service.LIST_LATEST_MESSAGES * expected.length + hiddenTail)
      const old = await metered(() => oldListChats(session))
      expect(meter.rows).toBeLessThan(old.meter.rows)
      expect(meter.queries).toBeLessThan(old.meter.queries)
    })
  }

  it('K is 5; a chat whose last K messages are all hidden to the reader is read further, for that chat only', async () => {
    expect(service.LIST_LATEST_MESSAGES).toBe(5)
    const entry = (await service.listChats(PROVIDER)).find(chat => chat.chat_session_id === PROVIDER_CHAT)!
    const expected = (await oldListChats(PROVIDER)).find(chat => chat.chat_session_id === PROVIDER_CHAT)!
    expect(entry.last_message_preview).toBe(expected.last_message_preview)
    expect(entry.last_message_kind).not.toBe('Booking Update')
  })
})

describe('egress round 5 | B. a thread poll reads only what is new', () => {
  beforeEach(() => json().reset())

  it('the first page carries a server cursor (server time + newest message id); a bad cursor is refused', async () => {
    const page = await service.getChatHistory(AGENCY, AGENCY_CHAT)
    expect(page.poll_cursor).toMatch(/^\d{4}-\d\d-\d\dT[^~]+Z~[0-9a-f-]*$/)
    expect(page.poll_cursor!.split('~')[1]).toBe(page.message_history.at(-1)?.message_id ?? '')
    await expect(service.getChatUpdates(AGENCY, AGENCY_CHAT, 'not-a-cursor')).rejects.toThrow(/cursor/)
  })

  it('a poll without anything new reads no message, writes nothing, and the thread stays as the old poll left it', async () => {
    const first = await service.getChatHistory(AGENCY, AGENCY_CHAT)
    const { result, meter } = await metered(() => service.getChatUpdates(AGENCY, AGENCY_CHAT, first.poll_cursor!))
    expect(result.message_history).toEqual([])
    expect(meter.byTable.chat_messages ?? 0).toBe(0)
    expect(meter.keyedWrites).toBe(0)
    expect(meter.scans).toEqual({})
    expect(strip(view.mergeUpdates(first, result))).toEqual(strip(view.mergeLatestPage(first, await service.getChatHistory(AGENCY, AGENCY_CHAT))))
  })

  it('one new message: it alone comes back, the unread reset is written once, the merge equals the old merge', async () => {
    const first = await service.getChatHistory(AGENCY, AGENCY_CHAT)
    const chat = json().find('chat_sessions', row => row.chat_session_id === AGENCY_CHAT)!
    const providerUser = json().find('chat_participants', row => row.chat_session_id === AGENCY_CHAT && row.user_id !== AGENCY.userId)!.user_id
    addMessage(AGENCY_CHAT, ago(500), { sender_user_id: providerUser, text: 'Tin mới' })
    json().update('chat_participants', row => row.chat_session_id === AGENCY_CHAT && row.user_id === AGENCY.userId, { unread_count: '1' })
    const { result, meter } = await metered(() => service.getChatUpdates(AGENCY, AGENCY_CHAT, first.poll_cursor!))
    expect(result.message_history.map(message => message.text)).toEqual(['Tin mới'])
    expect(meter.keyedWrites).toBe(1)
    expect(meter.byTable.chat_messages ?? 0).toBeLessThanOrEqual(2) // the window + the newest id under the write lock
    expect(json().find('chat_participants', row => row.chat_session_id === AGENCY_CHAT && row.user_id === AGENCY.userId)!.unread_count).toBe('0')
    expect(strip(view.mergeUpdates(first, result))).toEqual(strip(view.mergeLatestPage(first, await service.getChatHistory(AGENCY, AGENCY_CHAT))))
    expect(chat.status).toBe('Active')
  })

  it('a message sent earlier but committed after the last poll still arrives next time, once, in Q6 order', async () => {
    const providerUser = json().find('chat_participants', row => row.chat_session_id === AGENCY_CHAT && row.user_id !== AGENCY.userId)!.user_id
    let history = await service.getChatHistory(AGENCY, AGENCY_CHAT)
    addMessage(AGENCY_CHAT, ago(1_000), { sender_user_id: providerUser, text: 'B' })
    const poll1 = await service.getChatUpdates(AGENCY, AGENCY_CHAT, history.poll_cursor!)
    history = view.mergeUpdates(history, poll1)!
    addMessage(AGENCY_CHAT, ago(2_000), { sender_user_id: providerUser, text: 'A' }) // sent before B, committed after poll 1
    const poll2 = await service.getChatUpdates(AGENCY, AGENCY_CHAT, poll1.poll_cursor)
    history = view.mergeUpdates(history, poll2)!
    const texts = history.message_history.map(message => message.text)
    expect(texts.slice(-2)).toEqual(['A', 'B'])
    expect(new Set(history.message_history.map(message => message.message_id)).size).toBe(history.message_history.length)
    expect(strip(history)).toEqual(strip(view.mergeLatestPage(history, await service.getChatHistory(AGENCY, AGENCY_CHAT))))
    expect(service.POLL_OVERLAP_MS).toBe(60_000)
  })

  it('H19: a hold that expires without a new message changes the card of an older message, as the old poll did', async () => {
    const bookingId = randomUUID()
    const base = json().find('bookings', row => row.booking_id === AGENCY_BOOKING)!
    json().insert('bookings', { ...base, booking_id: bookingId, status: 'On hold', arrival_at: '', paid_reported_at: '', hold_expires_at: ago(-3_600_000), source_request_message_id: '' })
    addMessage(AGENCY_CHAT, ago(120_000), { message_kind: 'Booking Update', text: event('created', bookingId), sender_user_id: '', booking_id: bookingId })
    const first = await service.getChatHistory(AGENCY, AGENCY_CHAT)
    expect(first.message_history.at(-1)!.booking_state?.status).toBe('On hold')
    json().update('bookings', row => row.booking_id === bookingId, { status: 'Cancelled' }) // expired: no message written here
    const updates = await service.getChatUpdates(AGENCY, AGENCY_CHAT, first.poll_cursor!)
    expect(updates.message_history).toEqual([])
    const merged = view.mergeUpdates(first, updates)!
    expect(merged.message_history.at(-1)!.booking_state?.status).toBe('Cancelled')
    expect(strip(merged)).toEqual(strip(view.mergeLatestPage(first, await service.getChatHistory(AGENCY, AGENCY_CHAT))))
    expect(Object.keys(updates.card_states).length).toBeGreaterThan(0)
  })

  it('50 or more new messages: the client reloads the page as the old poll did (merge returns null)', () => {
    const current = { chat_session_id: 'c', chat_status: 'Active' as const, message_history: [], has_more_messages: false }
    const many = Array.from({ length: 50 }, (_, i) => ({ message_id: `m${i}`, sent_at: ago(1000 - i), message_kind: 'User Text', booking_id: '' }))
    expect(view.mergeUpdates(current as any, { chat_session_id: 'c', chat_status: 'Active', message_history: many, card_states: {}, request_bookings: {}, poll_cursor: 'x' } as any)).toBeNull()
  })
})

describe('egress round 5 | C/D. list poll and header badge read a summary', () => {
  beforeEach(() => { json().reset(); enrich() })

  it('nothing changed: no message read, no entry rebuilt, the merged list equals the old list', async () => {
    const first = await service.listChats(AGENCY)
    const cursor = service.serverCursor(new Date())
    const { result, meter } = await metered(() => service.listChatChanges(AGENCY, cursor))
    expect(result.changed_chats).toEqual([])
    expect(meter.byTable.chat_messages ?? 0).toBe(0)
    expect(meter.scans).toEqual({})
    expect(view.mergeChatChanges(first, result)).toEqual(await oldListChats(AGENCY))
  })

  it('a new message, a late commit and an unread reset elsewhere all reach the merged list', async () => {
    let list = await service.listChats(AGENCY)
    const poll1 = await service.listChatChanges(AGENCY, service.serverCursor(new Date()))
    list = view.mergeChatChanges(list, poll1)!
    const providerUser = json().find('chat_participants', row => row.chat_session_id === AGENCY_CHAT && row.user_id !== AGENCY.userId)!.user_id
    addMessage(AGENCY_CHAT, ago(3_000), { sender_user_id: providerUser, text: 'Muộn' }) // sent before poll 1's cursor, committed after it
    json().update('chat_participants', row => row.user_id === AGENCY.userId && row.chat_session_id !== AGENCY_CHAT, { unread_count: '0' })
    const poll2 = await service.listChatChanges(AGENCY, poll1.poll_cursor)
    expect(poll2.changed_chats.map(chat => chat.chat_session_id)).toEqual([AGENCY_CHAT])
    list = view.mergeChatChanges(list, poll2)!
    expect(list).toEqual(await oldListChats(AGENCY))
    expect(list[0].last_message_preview).toBe('Muộn')
  })

  for (const [label, session] of [['Tour Agency', AGENCY], ['Local Provider', PROVIDER]] as const) {
    it(`${label}: the badge total from the summary equals the total of the old list, with light reads only`, async () => {
      const expected = (await oldListChats(session)).reduce((sum, chat) => sum + chat.unread_count, 0)
      const { result, meter } = await metered(() => service.chatSummary(session))
      expect(result.reduce((sum, row) => sum + row.unread_count, 0)).toBe(expected)
      expect(meter.byTable.chat_messages ?? 0).toBe(0)
      expect(Object.keys(meter.byTable).sort()).toEqual(['chat_participants', 'chat_sessions'])
    })
  }

  it('routes: ?view=summary, ?since=<cursor>, ?after_cursor=<cursor>; a malformed cursor is a 400', async () => {
    const list = await import('@/app/api/iac/chats/route')
    const messages = await import('@/app/api/iac/chats/[id]/messages/route')
    const get = (url: string) => new Request(`http://localhost${url}`, { headers: { cookie: 'hab_demo_account=agency' } })
    const summary = await (await list.GET(get('/api/iac/chats?view=summary'))).json()
    expect(summary.data.chat_summary.length).toBeGreaterThan(0)
    expect(summary.data.poll_cursor).toBeTruthy()
    const changes = await (await list.GET(get(`/api/iac/chats?since=${encodeURIComponent(summary.data.poll_cursor)}`))).json()
    expect(changes.data.changed_chats).toEqual([])
    const full = await (await list.GET(get('/api/iac/chats'))).json()
    expect(full.data.chat_list.length).toBe(summary.data.chat_summary.length)
    expect((await list.GET(get('/api/iac/chats?since=bad'))).status).toBe(400)
    const page = await (await messages.GET(get(`/api/iac/chats/${AGENCY_CHAT}/messages`), { params: { id: AGENCY_CHAT } })).json()
    const updates = await (await messages.GET(get(`/api/iac/chats/${AGENCY_CHAT}/messages?after_cursor=${encodeURIComponent(page.data.poll_cursor)}`), { params: { id: AGENCY_CHAT } })).json()
    expect(updates.data.message_history).toEqual([])
    expect((await messages.GET(get(`/api/iac/chats/${AGENCY_CHAT}/messages?after_cursor=bad`), { params: { id: AGENCY_CHAT } })).status).toBe(400)
  })
})

describe('egress round 5 | safety net of the client poll', () => {
  it('first poll, every 20th poll and a poll after a hidden tab (gap > 1.5 intervals) reload in full; others are deltas', () => {
    expect(view.FULL_RELOAD_EVERY_POLLS).toBe(20)
    let state = view.pollKind(null, 0)
    expect(state.kind).toBe('full')
    const kinds: string[] = []
    for (let i = 1; i <= 40; i++) { state = view.pollKind(state.next, i * 15_000); kinds.push(state.kind) }
    expect(kinds.filter(kind => kind === 'full').length).toBe(2)
    expect(kinds[18]).toBe('delta')
    expect(kinds[19]).toBe('full')
    expect(view.pollKind(state.next, 40 * 15_000 + 23_000).kind).toBe('full')
  })
})

describe('egress round 5 | agency booking detail (AutoRefresh) loads no blocking bookings', () => {
  beforeEach(() => json().reset())

  it('the HTML is unchanged and only the booking itself is read from bookings', async () => {
    viewer = AGENCY
    const { default: Page } = await import('@/app/agency/[agencyId]/bookings/[bookingId]/page')
    const render = async () => renderToStaticMarkup(await Page({ params: { agencyId: AGENCY.agencyId!, bookingId: AGENCY_BOOKING } } as any))
    const html = await render()
    await expect(html.replace(/\d{2}:\d{2}:\d{2}/g, 'hh:mm:ss')).toMatchFileSnapshot('../fixtures/egress5/agency-booking-detail.html')
    const { meter } = await metered(render)
    expect(meter.scans.bookings ?? 0).toBe(0) // catalog tables come from the read cache (off under tests), bookings never whole
    expect(meter.byTable.bookings ?? 0).toBeLessThanOrEqual(4) // only the booking, by key: page gate, access check, detail, re-read after expiry (7 before: + blocking bookings)
  })
})

describe('egress round 5 | store and metric', () => {
  it('recentChatMessages: the newest `limit` of each chat and/or those after a time; fixtures and SQL agree', async () => {
    json().reset()
    const { demoRepository } = await import('@/lib/db/application-store')
    addMessage(AGENCY_CHAT, '2026-10-20T09:00:00+07:00', { text: 'Thêm một tin' }) // the fixture chat has one message only
    const rows = await demoRepository().recentChatMessages({ chatIds: [AGENCY_CHAT, PROVIDER_CHAT], limit: 1 })
    expect(rows.map(row => row.chat_session_id).sort()).toEqual([AGENCY_CHAT, PROVIDER_CHAT].sort())
    const all = json().all('chat_messages').filter(row => row.chat_session_id === AGENCY_CHAT).sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at) || a.message_id.localeCompare(b.message_id))
    expect(rows.find(row => row.chat_session_id === AGENCY_CHAT)!.message_id).toBe(all.at(-1)!.message_id)
    const after = await demoRepository().recentChatMessages({ chatIds: [AGENCY_CHAT], after: all.at(-2)!.sent_at })
    expect(after.map(row => row.message_id)).toEqual([all.at(-1)!.message_id])
  })

  it('PostgreSQL: one windowed SELECT, counted as db_rows_read_total{table="chat_messages",op="list"}', async () => {
    const { AsyncPostgresStore } = await import('@/lib/db/async-store')
    const { getMetrics, resetMetricsForTests } = await import('@/lib/observability/metrics')
    resetMetricsForTests()
    const sqls: string[] = []
    const rows = [{ message_id: 'm1', chat_session_id: 'c1', sent_at: '2026-10-01T00:00:00.000Z', rn: 1 }]
    const meta = { rows: [{ schema: 'public', name: 'chat_messages', columns: ['message_id', 'chat_session_id', 'sent_at'].map(name => ({ name, nullable: false })), keys: ['message_id'] }], rowCount: 1 }
    const database = { query: async (sql: string) => { if (sql.includes('pg_class')) return meta; sqls.push(sql); return { rows, rowCount: rows.length } }, transaction: async () => { throw new Error('no') }, close: async () => {} }
    const store = new AsyncPostgresStore(database as never)
    const result = await store.recentChatMessages({ chatIds: ['c1'], limit: 5 })
    expect(result).toEqual([{ message_id: 'm1', chat_session_id: 'c1', sent_at: '2026-10-01T00:00:00.000Z' }])
    expect(sqls).toHaveLength(1)
    expect(sqls[0]).toMatch(/row_number\(\) OVER \(PARTITION BY chat_session_id ORDER BY sent_at DESC, message_id DESC\)/)
    expect(await getMetrics().registry.metrics()).toMatch(/db_rows_read_total\{table="chat_messages",op="list"\} 1/)
  })
})
