import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import { createBooking } from '@/lib/booking/create-booking'
import { SEED_NOW } from '@/lib/booking/clock'
import { countingStore } from '../helpers/counting-store'

// Xưởng H8 #4a: "Công ty lữ hành" searches ALL active Tour Agencies on the server (name ILIKE + LIMIT 20), and the server
// accepts an agency that never chatted with the workshop (Khánh Linh, 08/12).
const provider = DEMO_IDENTITIES.provider
const AGENCY_ID = DEMO_IDENTITIES.agency.agencyId!
const PAIR_CHAT_ID = 'f0f0f0f0-0000-4000-8000-000000000001' // tests/setup/booking-pair-chat.ts
const options = { now: () => new Date(SEED_NOW) }
const body = (extra: Record<string, unknown> = {}) => ({
  experience_id: 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', agency_id: AGENCY_ID, start_at: '2026-10-12T09:00:00+07:00', duration: 60, group_size: 10, agreed_price: 2000000,
  booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } }, ...extra,
})
const code = (promise: Promise<unknown>) => promise.then(() => 'OK', (error: { code?: string }) => error.code)

describe('searchActiveAgencies', () => {
  beforeEach(() => demoRepository().reset())
  it('no text: the first 20 active agencies by name, never more', async () => {
    const { searchActiveAgencies } = await import('@/lib/booking/agency-search')
    const list = await searchActiveAgencies('')
    expect(list.length).toBeGreaterThan(0)
    expect(list.length).toBeLessThanOrEqual(20)
    const names = list.map(row => row.company_name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)))
    expect(list.every(row => row.agency_id && row.company_name)).toBe(true)
  })
  it('lists agencies that never chatted with anyone, and only Approved accounts', async () => {
    const { searchActiveAgencies } = await import('@/lib/booking/agency-search')
    const all = demoRepository().all('agency_profiles'), accounts = demoRepository().all('user_accounts')
    const approved = all.filter(a => accounts.find(u => u.user_id === a.user_id)?.account_status === 'Approved')
    const list = await searchActiveAgencies('')
    expect(list.map(row => row.agency_id).sort()).toEqual(approved.slice().sort((a, b) => a.company_name.localeCompare(b.company_name)).slice(0, 20).map(a => a.agency_id).sort())
    const blocked = all.filter(a => accounts.find(u => u.user_id === a.user_id)?.account_status !== 'Approved')
    for (const row of blocked) expect(list.map(item => item.agency_id)).not.toContain(row.agency_id)
  })
  it('text: case-insensitive match inside the name, and % _ \\ are plain characters', async () => {
    const { searchActiveAgencies } = await import('@/lib/booking/agency-search')
    const first = (await searchActiveAgencies(''))[0]
    const piece = first.company_name.slice(1, 4).toUpperCase()
    expect((await searchActiveAgencies(piece)).map(row => row.agency_id)).toContain(first.agency_id)
    expect(await searchActiveAgencies('%')).toEqual([])
    expect(await searchActiveAgencies('_')).toEqual([])
    expect(await searchActiveAgencies('zzzzqqqq')).toEqual([])
  })
  it('text is trimmed and cut to 60 characters', async () => {
    const { searchActiveAgencies, MAX_QUERY } = await import('@/lib/booking/agency-search')
    expect(MAX_QUERY).toBe(60)
    const first = (await searchActiveAgencies(''))[0]
    expect((await searchActiveAgencies(`  ${first.company_name}  `)).map(row => row.agency_id)).toContain(first.agency_id)
    await expect(searchActiveAgencies('a'.repeat(500))).resolves.toBeDefined()
  })
  it('egress: one query, at most 20 rows, no whole table', async () => {
    const { searchActiveAgencies } = await import('@/lib/booking/agency-search')
    const { store, meter } = countingStore()
    await withApplicationStore(store, async () => { await searchActiveAgencies('') ; await searchActiveAgencies('a') })
    expect(meter.scans).toEqual({})
    expect(meter.queries).toBe(2)
    expect(meter.rows).toBeLessThanOrEqual(40)
  })
})

describe('GET /api/bkg/agencies', () => {
  beforeEach(() => demoRepository().reset())
  const call = async (cookie: string | null, q = '') => {
    const { GET } = await import('@/app/api/bkg/agencies/route')
    return GET(new NextRequest(`http://localhost/api/bkg/agencies${q ? `?q=${encodeURIComponent(q)}` : ''}`, { headers: cookie ? { cookie } : {} }))
  }
  it('a Local Provider gets { data: [{ agency_id, company_name }] } of at most 20', async () => {
    const response = await call('hab_demo_account=provider')
    expect(response.status).toBe(200)
    const json = await response.json() as { data: Array<{ agency_id: string; company_name: string }> }
    expect(json.data.length).toBeGreaterThan(0); expect(json.data.length).toBeLessThanOrEqual(20)
    expect(Object.keys(json.data[0]).sort()).toEqual(['agency_id', 'company_name'])
  })
  it('a guest or a Tour Agency is refused', async () => {
    expect((await call(null)).status).toBeGreaterThanOrEqual(401)
    expect((await call('hab_demo_account=agency')).status).toBe(403)
  })
})

describe('createBooking for an agency that never chatted', () => {
  beforeEach(() => demoRepository().reset())
  it('is accepted and opens the pair\'s first chat (source Booking) with the one "created" card (H19, decision Q1)', async () => {
    demoRepository().remove('chat_sessions', r => r.chat_session_id === PAIR_CHAT_ID) // fixture shim: the pair never chatted
    const chats = demoRepository().all('chat_sessions').length, messages = demoRepository().all('chat_messages').length
    expect(await code(createBooking(provider, body(), options))).toBe('OK')
    expect(demoRepository().all('chat_sessions').length).toBe(chats + 1)
    expect(demoRepository().all('chat_sessions').at(-1)).toMatchObject({ agency_id: AGENCY_ID, source: 'Booking', status: 'Active' })
    expect(demoRepository().all('chat_messages').length).toBe(messages + 1)
  })
  it('an agency that is not Approved is still refused', async () => {
    const agency = demoRepository().find('agency_profiles', r => r.agency_id === AGENCY_ID)!
    demoRepository().update('user_accounts', r => r.user_id === agency.user_id, { account_status: 'Suspended' })
    expect(await code(createBooking(provider, body(), options))).toBe('AGENCY_NOT_ELIGIBLE')
  })
  it('a request card still has to belong to a chat of this pair', async () => {
    demoRepository().remove('chat_sessions', r => r.chat_session_id === PAIR_CHAT_ID)
    expect(await code(createBooking(provider, body({ request_message_id: '00000000-0000-4000-8000-000000000999' }), options))).toBe('VALIDATION_ERROR')
  })
})
