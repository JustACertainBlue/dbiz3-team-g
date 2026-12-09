import { beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { AsyncPostgresStore } from '@/lib/db/async-store'
import { searchActiveAgencies, activeAgencyById } from '@/lib/booking/agency-search'
import { createBooking } from '@/lib/booking/create-booking'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { SEED_NOW } from '@/lib/booking/clock'

// Xưởng H12 A: "Công ty lữ hành" lists only companies whose account is active (Approved). Approved + Disabled + test companies in one data set.
const profileTable = (name: string, columns: string[], keys: string[]) => ({ schema: 'public', name, columns: columns.map(column => ({ name: column, nullable: false })), keys })
const setup = () => {
  const repo = demoRepository()
  const accounts = repo.all('user_accounts'), profiles = repo.all('agency_profiles')
  const agencies = profiles.filter(p => accounts.find(u => u.user_id === p.user_id)?.account_status === 'Approved')
  expect(agencies.length).toBeGreaterThanOrEqual(3)
  const [disabled, test, live] = agencies
  repo.update('user_accounts', u => u.user_id === disabled.user_id, { account_status: 'Disabled' })
  repo.update('user_accounts', u => u.user_id === test.user_id, { account_status: 'Disabled' })
  repo.update('agency_profiles', p => p.agency_id === test.agency_id, { company_name: '[T-Tester] Công ty thử' })
  return { disabled, test, live }
}

describe('H12 A: only active companies', () => {
  beforeEach(() => demoRepository().reset())
  it('lists Approved companies; Disabled ones (also the [T-…] test ones) never appear, with or without a search text', async () => {
    const { disabled, test, live } = setup()
    const ids = (await searchActiveAgencies('')).map(row => row.agency_id)
    expect(ids).toContain(live.agency_id)
    expect(ids).not.toContain(disabled.agency_id); expect(ids).not.toContain(test.agency_id)
    expect((await searchActiveAgencies('[T-')).map(row => row.agency_id)).toEqual([])
    expect((await searchActiveAgencies(disabled.company_name)).map(row => row.agency_id)).not.toContain(disabled.agency_id)
  })
  it('a Pending / Rejected company is not listed either', async () => {
    const repo = demoRepository(), { live } = setup()
    repo.update('user_accounts', u => u.user_id === live.user_id, { account_status: 'Pending Approval' })
    expect((await searchActiveAgencies('')).map(row => row.agency_id)).not.toContain(live.agency_id)
    repo.update('user_accounts', u => u.user_id === live.user_id, { account_status: 'Rejected' })
    expect((await searchActiveAgencies('')).map(row => row.agency_id)).not.toContain(live.agency_id)
  })
  it('a company with no user account at all is not listed (inner join, never "unknown = active")', async () => {
    const repo = demoRepository(), { live } = setup()
    repo.update('agency_profiles', p => p.agency_id === live.agency_id, { user_id: '00000000-0000-4000-8000-00000000dead' })
    expect((await searchActiveAgencies('')).map(row => row.agency_id)).not.toContain(live.agency_id)
  })
  it('activeAgencyById refuses a Disabled company', async () => {
    const { disabled, live } = setup()
    expect(await activeAgencyById(disabled.agency_id)).toBeNull()
    expect((await activeAgencyById(live.agency_id))?.agency_id).toBe(live.agency_id)
  })
  it('the server still refuses to create a booking for a Disabled company', async () => {
    const { disabled } = setup()
    await expect(createBooking(DEMO_IDENTITIES.provider, {
      experience_id: 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', agency_id: disabled.agency_id, start_at: '2026-10-12T09:00:00+07:00', duration: 60, group_size: 10, agreed_price: 2000000,
      booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
    }, { now: () => new Date(SEED_NOW) })).rejects.toMatchObject({ code: 'AGENCY_NOT_ELIGIBLE' })
  })
})

describe('H12 A: a Disabled company that already chatted / booked with the workshop', () => {
  beforeEach(() => demoRepository().reset())
  it('the seed has such a company, and it is in no source of the box: not listed, not found by name, not by id, not accepted', async () => {
    const repo = demoRepository(), accounts = repo.all('user_accounts')
    const disabled = repo.all('agency_profiles').filter(a => accounts.find(u => u.user_id === a.user_id)?.account_status === 'Disabled')
    const withHistory = disabled.filter(a => repo.all('chat_sessions').some(c => c.agency_id === a.agency_id) || repo.all('bookings').some(b => b.agency_id === a.agency_id))
    expect(withHistory.length, 'the seed must hold a Disabled company with a chat or booking').toBeGreaterThan(0)
    for (const agency of withHistory) {
      expect((await searchActiveAgencies('')).map(r => r.agency_id)).not.toContain(agency.agency_id)
      expect((await searchActiveAgencies(agency.company_name)).map(r => r.agency_id)).not.toContain(agency.agency_id)
      expect(await activeAgencyById(agency.agency_id)).toBeNull()
    }
  })
  it('a company that chatted and booked, then was Disabled (tester clean-up), disappears from the very next search', async () => {
    const repo = demoRepository(), live = setup().live
    expect((await searchActiveAgencies(live.company_name)).map(r => r.agency_id)).toContain(live.agency_id)
    repo.update('user_accounts', u => u.user_id === live.user_id, { account_status: 'Disabled' })
    expect((await searchActiveAgencies(live.company_name)).map(r => r.agency_id)).not.toContain(live.agency_id)
  })
  it('the list answer is never cached by a browser or a proxy', async () => {
    const { NextRequest } = await import('next/server')
    const { GET } = await import('@/app/api/bkg/agencies/route')
    const response = await GET(new NextRequest('http://localhost/api/bkg/agencies', { headers: { cookie: 'hab_demo_account=provider' } }))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
})

describe('H12 A: the PostgreSQL read path', () => {
  it('one join on user_accounts.account_status = Approved, ILIKE, ORDER BY, LIMIT; only two columns, no whole-table read', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('pg_class')) return { rows: [profileTable('agency_profiles', ['agency_id', 'user_id', 'company_name'], ['agency_id']), profileTable('user_accounts', ['user_id', 'account_status'], ['user_id'])], rowCount: 2 }
      return { rows: [], rowCount: 0 }
    })
    const store = new AsyncPostgresStore({ query: query as never, transaction: async work => work({ query } as never), close: async () => {} })
    await store.activeAgencies('abc', 20)
    const select = query.mock.calls.map(([sql]) => String(sql)).find(sql => sql.includes('company_name ILIKE'))!
    expect(select).toMatch(/JOIN .*"?user_accounts"? u ON u\.user_id=a\.user_id/)
    expect(select).toContain("u.account_status='Approved'")
    expect(select).toContain('LIMIT $2'); expect(select).toContain('SELECT a.agency_id,a.company_name')
    expect(select).not.toContain('SELECT *')
  })
})
