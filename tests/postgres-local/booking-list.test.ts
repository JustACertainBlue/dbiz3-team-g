import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { fixtureProviderBookingCounts, fixtureProviderBookingPage, type ProviderBookingFilter, type ProviderBookingPageQuery } from '@/lib/db/booking-list-query'

// Xưởng H14 on a LOCAL PostgreSQL: the SQL of store.providerBookingPage / providerBookingCounts (join experiences and
// agencies, ILIKE, group ORDER BY, LIMIT/OFFSET, GROUP BY) returns exactly what the JS twin used by the fixtures returns.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h14 npm run test:postgres:local
const PROVIDER = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const TODAY = new Date('2026-12-10T00:00:00+07:00')
const DAYS = [-40, -10, -3, -1, 0, 0, 0, 1, 5, 40] // days from today; two on the same day at different hours
const HOURS = [9, 9, 9, 22, 8, 15, 21, 9, 9, 9]
const STATUS = ['Completed', 'Cancelled', 'Completed', 'Booked', 'Booked', 'On hold', 'Booked', 'On hold', 'Booked', 'On hold']

describe.skipIf(!localPgEnabled())('workshop booking list on PostgreSQL (Xưởng H14)', () => {
  let pg: LocalPg
  let baseline: Record<string, number>
  const mine = (row: Record<string, string>) => row.booking_id.startsWith('00000000-0000-4000-8000-')
  const rows = () => Promise.all(['bookings', 'experiences', 'agency_profiles'].map(name => pg.store.all(name)))
  beforeAll(async () => {
    pg = openLocalPg(2); await pg.reseed()
    const [template] = (await pg.store.all('bookings')).filter(row => row.provider_id === PROVIDER)
    baseline = Object.fromEntries(Object.entries(fixtureProviderBookingCounts(await pg.store.all('bookings'), [], [], { providerId: PROVIDER })))
    // The seed Bookings of this Provider stay (other tables reference them); the ten added ones carry ids 00000000-0000-4000-8000-0000000000NN.
    for (let i = 0; i < DAYS.length; i++) {
      const start = new Date(TODAY.getTime() + DAYS[i] * 86_400_000 + HOURS[i] * 3_600_000)
      const created = new Date(TODAY.getTime() - 60 * 86_400_000 + i * 3_600_000)
      await pg.pool.query(
        `INSERT INTO bookings (booking_id,agency_id,provider_id,experience_id,start_at,duration_minutes,group_size,agreed_price_total,conditions_snapshot,status,created_at,updated_at,hold_expires_at,end_at,arrival_at)
         VALUES ($1,$2,$3,$4,$5,90,12,2520000,$6,$7,$8,$11,$9,$10,$12)`,
        [`00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, template.agency_id, PROVIDER, template.experience_id, start.toISOString(),
          template.conditions_snapshot, STATUS[i], created.toISOString(), new Date(created.getTime() + 72 * 3_600_000).toISOString(), new Date(start.getTime() + 90 * 60_000).toISOString(),
          STATUS[i] === 'Completed' ? new Date(start.getTime() + 3 * 3_600_000).toISOString() : created.toISOString(), STATUS[i] === 'Completed' ? start.toISOString() : null]) // Completed needs arrival_at <= updated_at
    }
  })
  afterAll(async () => { if (pg) await pg.close() })

  const filters: [string, Partial<ProviderBookingFilter>][] = [
    ['all', {}], ['Booked', { status: 'Booked' }], ['On hold', { status: 'On hold' }], ['Cancelled', { status: 'Cancelled' }],
    ['day', { from: new Date(TODAY), to: new Date(TODAY.getTime() + 86_400_000) }],
    ['search company', { search: 'CÔNG' }], ['search none', { search: 'zzzz' }], ['search %', { search: '%' }], ['search _', { search: '_' }], ['search \\', { search: '\\' }],
  ]
  for (const order of ['start', 'hold', 'group'] as const) {
    for (const [name, filter] of filters) {
      it(`${order} / ${name}: pages equal the JS twin, page by page, and no row repeats`, async () => {
        const [bookings, experiences, agencies] = await rows()
        const seen: string[] = []
        for (let offset = 0; offset < 12; offset += 3) {
          const query: ProviderBookingPageQuery = { providerId: PROVIDER, ...filter, order, todayStart: TODAY, limit: 3, offset }
          const sql = await pg.store.providerBookingPage(query)
          const twin = fixtureProviderBookingPage(bookings, experiences, agencies, query)
          expect(sql.map(row => row.booking_id), `offset ${offset}`).toEqual(twin.map(row => row.booking_id))
          expect(sql.map(row => [row.experience_name, row.agency_name])).toEqual(twin.map(row => [row.experience_name, row.agency_name]))
          seen.push(...sql.map(row => row.booking_id))
        }
        expect(new Set(seen).size).toBe(seen.length)
      })
    }
  }

  it('group order is upcoming nearest first, then past newest first (same-day rows by hour)', async () => {
    const page = await pg.store.providerBookingPage({ providerId: PROVIDER, order: 'group', todayStart: TODAY, limit: 40, offset: 0 })
    expect(page.filter(mine).map(row => Number(row.booking_id.slice(-12)))).toEqual([5, 6, 7, 8, 9, 10, 4, 3, 2, 1])
  })

  it('counts: one GROUP BY, the status filter is ignored, the search and the day are honoured', async () => {
    const [bookings, experiences, agencies] = await rows()
    for (const [, filter] of filters) {
      const query = { providerId: PROVIDER, ...filter }
      expect(await pg.store.providerBookingCounts(query)).toEqual(fixtureProviderBookingCounts(bookings, experiences, agencies, query))
    }
    expect(await pg.store.providerBookingCounts({ providerId: PROVIDER, status: 'Booked' })).toEqual({ Completed: (baseline.Completed ?? 0) + 2, Cancelled: (baseline.Cancelled ?? 0) + 1, Booked: (baseline.Booked ?? 0) + 4, 'On hold': (baseline['On hold'] ?? 0) + 3 })
  })

  it('returns only the list columns plus the two names', async () => {
    const [row] = await pg.store.providerBookingPage({ providerId: PROVIDER, order: 'start', todayStart: TODAY, limit: 1, offset: 0 })
    expect(Object.keys(row).sort()).toEqual(['agency_id', 'agency_name', 'agreed_price_total', 'booking_id', 'end_at', 'experience_id', 'experience_name', 'group_size', 'hold_expires_at', 'start_at', 'status'])
  })
})
