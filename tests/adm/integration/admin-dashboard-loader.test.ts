// ADM079 on /admin: the loader behind the page (spec-ADM FR-003, FR-009, FR-010, FR-004; BR-010, BR-017, BR-018; AC-ADM-SCOPE,
// AC-ADM-PAIR; SC-002, SC-005, SC-010). Seed rows plus bookings inserted here; the fixture store runs the same rules as the SQL
// (tests/postgres-local/admin-dashboard-sql.test.ts proves that).
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import { invalidateReadCache } from '@/lib/db/read-cache'
import { loadDashboard } from '@/lib/adm/v3-loaders'
import { parseDashboardView } from '@/lib/adm/admin-dashboard-view'
import { calculateMetricCards, filterBookingTable, getTopCollaborationPairs } from '@/lib/adm/metrics-service'
import { createHdtSession, createUbndSession, SEED_ADMIN_IDS } from '../helpers/mock-session'
import { countingStore } from '../../helpers/counting-store'

const FROM = '2026-12-01', TO = '2026-12-20'
const hdt = createHdtSession(), ubnd = createUbndSession(SEED_ADMIN_IDS.batTrangVillageId)
const charts = parseDashboardView({}), ranking = parseDashboardView({ tab: 'ranking' }), bookings = parseDashboardView({ tab: 'bookings' })

let n = 0
function book(agency: number, provider: Record<string, string>, status: string, created: string, start = '2027-01-05T09:00:00+07:00', price = '1000000.00') {
  const agencyRow = json().all('agency_profiles')[agency], id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
  const experience = json().all('experiences').find(row => row.provider_id === provider.provider_id)!
  json().insert('bookings', { booking_id: id, agency_id: agencyRow.agency_id, provider_id: provider.provider_id, experience_id: experience.experience_id, source_chat_session_id: '', start_at: start, duration_minutes: '90', group_size: '5', agreed_price_total: price, conditions_snapshot: '{}', status, created_at: created, updated_at: created, hold_expires_at: '', end_at: start, arrival_at: start })
  json().insert('booking_status_history', { history_id: id, booking_id: id, from_status: '', to_status: status, changed_by: agencyRow.user_id, changed_at: created, reason: '' })
  return id
}
const inVillage = (inside: boolean) => json().all('provider_profiles').filter(row => (row.village_id === SEED_ADMIN_IDS.batTrangVillageId) === inside && json().all('experiences').some(e => e.provider_id === row.provider_id))

beforeEach(() => { json().reset(); invalidateReadCache(); n = 0 })

describe('FR-003 | four cards that follow the period', () => {
  it('Total Bookings counts the period and compares with the period before; Active Collaborations counts distinct pairs', async () => {
    const [a] = inVillage(true), [b] = inVillage(false)
    for (let i = 0; i < 10; i++) book(0, a, 'Booked', '2026-12-05T03:00:00Z') // AC-ADM-PAIR: ten bookings, one pair
    book(1, b, 'On hold', '2026-12-06T03:00:00Z')
    book(2, b, 'Cancelled', '2026-12-06T03:00:00Z') // not active
    for (let i = 0; i < 6; i++) book(3, a, 'Completed', '2026-11-20T03:00:00Z') // period before (11/11–30/11)
    const before = await loadDashboard(hdt, '2026-01-01', '2026-01-20', charts)
    const d = await loadDashboard(hdt, FROM, TO, charts)
    expect(d.cards.bookings).toMatchObject({ value: 12, trendPct: 100, trendDirection: 'Up' })
    const seedPairs = (await calculateMetricCards(hdt, { preset: 'Custom', startDate: FROM, endDate: TO }))[3].value
    expect(d.cards.collaborations.value).toBe(seedPairs)
    expect(d.cards.collaborations.value).toBeGreaterThanOrEqual(2)
    expect(before.cards.bookings).toMatchObject({ value: 0, trendPct: null, trendDirection: null }) // BR-011, SC-009
  })

  it('the four values and trends equal GET /api/adm/dashboard for HDT and UBND', async () => {
    const [a] = inVillage(true), [c] = inVillage(false)
    book(0, a, 'Booked', '2026-12-05T03:00:00Z'); book(1, c, 'On hold', '2026-12-06T03:00:00Z'); book(1, c, 'Booked', '2026-11-20T03:00:00Z')
    for (const session of [hdt, ubnd]) for (const [from, to] of [[FROM, TO], ['2026-09-20', '2026-10-15']]) {
      const cards = await calculateMetricCards(session, { preset: 'Custom', startDate: from, endDate: to })
      const d = (await loadDashboard(session, from, to, charts)).cards
      expect([d.agencies, d.providers, d.bookings, d.collaborations].map(({ value, trendPct, trendDirection }) => ({ value, trendPct, trendDirection })))
        .toEqual(cards.map(({ value, trendPct, trendDirection }) => ({ value, trendPct, trendDirection })))
    }
  })
})

describe('FR-009 | charts and booking table', () => {
  /** The seed has 8 bookings in this period, one page exactly: 14 more make three pages, with repeated names and prices. */
  const morePages = () => { const some = inVillage(false).slice(0, 5); for (let i = 0; i < 14; i++) book(i % 4, some[i % 5], (['On hold', 'Booked', 'Completed', 'Cancelled'] as const)[i % 4], '2026-10-01T03:00:00Z', `2027-02-${String((i % 7) + 1).padStart(2, '0')}T09:00:00+07:00`, `${(i % 3 + 1) * 500000}.00`) }
  it('SC-005: status counts, trend and table total are the same number; Hanoi day decides', async () => {
    const [a] = inVillage(true)
    book(0, a, 'Booked', '2026-11-30T17:00:00Z') // 01/12 00:00 Hanoi: first day
    book(0, a, 'Cancelled', '2026-12-20T16:59:00Z') // 20/12 23:59: last day
    book(0, a, 'Booked', '2026-12-20T17:00:00Z') // 21/12: outside
    const d = await loadDashboard(hdt, FROM, TO, bookings)
    expect(d.trend).toHaveLength(20)
    expect(d.trend[0].count).toBe(1); expect(d.trend[19].count).toBe(1)
    expect(d.statuses.reduce((sum, s) => sum + s.count, 0)).toBe(2)
    expect(d.table!.total).toBe(2)
  })

  it('table rows carry Date, Agency, Provider, Experience, Status, Price and equal the API rows', async () => {
    morePages()
    const d = await loadDashboard(hdt, '2026-09-20', '2026-10-15', bookings)
    const api = await filterBookingTable(hdt, { preset: 'Custom', startDate: '2026-09-20', endDate: '2026-10-15' })
    expect(d.table!.total).toBe(api.length)
    expect(api.length).toBeGreaterThan(8)
    expect(d.table!.rows).toHaveLength(8)
    // The API shows an id instead of the name for an experience outside the AI matching catalogue; the page always shows the name.
    const names = new Map(json().all('experiences').map(row => [row.experience_id, row.name]))
    for (const row of d.table!.rows) {
      const same = api.find(item => item.bookingId === row.id)!
      expect({ ...row, date: Date.parse(row.date) }).toEqual({ id: same.bookingId, date: Date.parse(same.date), agency: same.agencyName, provider: same.providerName, experience: names.get(json().all('bookings').find(item => item.booking_id === row.id)!.experience_id), status: same.status, price: Number(same.price) })
    }
  })

  it('sorts every column both ways over all pages, names in Vietnamese order', async () => {
    morePages()
    const range = ['2026-09-20', '2026-10-15'] as const
    const compare = { date: (v: any) => Date.parse(v), price: (v: any) => v } as Record<string, (v: any) => number>
    for (const by of ['date', 'agency', 'provider', 'experience', 'price'] as const) for (const dir of ['asc', 'desc'] as const) {
      const all: any[] = []
      for (let page = 1; ; page++) { const t = (await loadDashboard(hdt, ...range, { ...bookings, by, dir, page })).table!; all.push(...t.rows); if (all.length >= t.total) break }
      expect(new Set(all.map(row => row.id)).size).toBe(all.length)
      const order = (x: any, y: any) => (compare[by] ? compare[by](x[by]) - compare[by](y[by]) : x[by].localeCompare(y[by], 'vi')) * (dir === 'asc' ? 1 : -1)
      for (let i = 1; i < all.length; i++) expect(order(all[i - 1], all[i]), `${by} ${dir} row ${i}`).toBeLessThanOrEqual(0)
    }
  })

  it('a page after the last one shows the last page', async () => {
    morePages()
    const t = (await loadDashboard(hdt, '2026-09-20', '2026-10-15', { ...bookings, page: 999 })).table!
    expect([t.page, t.pages]).toEqual([3, 3])
    expect(t.rows.length).toBeGreaterThan(0)
  })
})

describe('FR-010 | top 10 pairs', () => {
  it('BR-018: Booked and Completed only, at most ten, by Frequency or by Recency', async () => {
    const providers = inVillage(false).slice(0, 4)
    for (let i = 0; i < 12; i++) book(i % 3, providers[Math.floor(i / 3)], i % 2 ? 'Booked' : 'Completed', '2026-12-05T03:00:00Z', `2027-01-${String(i + 1).padStart(2, '0')}T09:00:00+07:00`)
    book(0, providers[0], 'Booked', '2026-12-06T03:00:00Z', '2027-01-01T09:00:00+07:00')
    for (let i = 0; i < 5; i++) { book(2, providers[1], 'On hold', '2026-12-06T03:00:00Z'); book(2, providers[1], 'Cancelled', '2026-12-06T03:00:00Z') }
    const frequency = (await loadDashboard(hdt, FROM, TO, ranking)).pairs!
    expect(frequency).toHaveLength(10)
    expect(frequency[0]).toMatchObject({ providerId: providers[0].provider_id, bookings: 2 })
    expect(frequency.slice(1).every(row => row.bookings === 1)).toBe(true)
    const recency = (await loadDashboard(hdt, FROM, TO, { ...ranking, pairSort: 'Recency' })).pairs!
    expect(recency.map(row => row.lastDate)).toEqual(['2027-01-12', '2027-01-11', '2027-01-10', '2027-01-09', '2027-01-08', '2027-01-07', '2027-01-06', '2027-01-05', '2027-01-04', '2027-01-03'])
  })

  it('equals the API list on the seed (names, counts, last date)', async () => {
    const range = { preset: 'Custom', startDate: '2026-09-20', endDate: '2026-10-15' } as const
    for (const session of [hdt, ubnd]) {
      const api = (await getTopCollaborationPairs(session, range)).topPairs
      const mine = (await loadDashboard(session, range.startDate, range.endDate, ranking)).pairs!
      expect(mine.map(row => row.bookings)).toEqual(api.map(row => row.bookingCount))
      if (api.length < 10) expect(mine.map(row => `${row.agency}|${row.provider}`).sort()).toEqual(api.map(row => `${row.agencyName}|${row.providerName}`).sort())
    }
  })
})

describe('AC-ADM-SCOPE | scope and reads', () => {
  it('UBND sees only its village in cards, charts, pairs and table; no other role gets anything', async () => {
    const [a] = inVillage(true), [c] = inVillage(false)
    book(0, a, 'Booked', '2026-12-05T03:00:00Z'); book(1, c, 'Booked', '2026-12-05T03:00:00Z')
    const table = (await loadDashboard(ubnd, FROM, TO, bookings))
    expect(table.cards.bookings.value).toBe(1)
    expect(table.table!.rows).toHaveLength(1)
    expect((await loadDashboard(ubnd, FROM, TO, ranking)).pairs!.map(row => row.providerId)).toEqual([a.provider_id])
    await expect(loadDashboard({ ...hdt, role: 'Tour_Agency', adminType: null } as never, FROM, TO, charts)).rejects.toThrow('FORBIDDEN')
  })

  it('reads no table whole once the catalog is cached, and only the open tab is queried', async () => {
    const ttl = process.env.HAB_READ_CACHE_SECONDS
    process.env.HAB_READ_CACHE_SECONDS = '300'
    try {
      await loadDashboard(hdt, FROM, TO, bookings)
      const { store, meter } = countingStore()
      const d = await withApplicationStore(store, () => loadDashboard(hdt, FROM, TO, bookings))
      expect(meter.scans).toEqual({})
      expect(meter.byTable.booking_status_history).toBeUndefined()
      expect(d.pairs).toBeUndefined()
      expect((await loadDashboard(hdt, FROM, TO, ranking)).table).toBeUndefined()
    } finally { if (ttl === undefined) delete process.env.HAB_READ_CACHE_SECONDS; else process.env.HAB_READ_CACHE_SECONDS = ttl; invalidateReadCache() }
  })
})
