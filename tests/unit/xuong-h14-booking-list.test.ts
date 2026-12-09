import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React

const cookie = vi.hoisted(() => ({ account: 'provider' }))
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: cookie.account }) }) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  redirect: () => { throw new Error('redirect') },
  notFound: () => { throw new Error('notFound') },
}))

import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import { listProviderBookings } from '@/lib/booking/list-bookings'
import { holdLeftText, LIST_TABS, providerRowPill } from '@/lib/booking/list-tabs'
import BookingManagementPage from '@/app/provider/[providerId]/bookings/page'
import { countingStore } from '../helpers/counting-store'

// Xưởng H14 (design 08, 09/12): the workshop's booking list. Two groups ("Sắp diễn ra" nearest first, then "Đã qua"
// newest first), sorted, searched, counted and paged in the database, one status label, a whole-row link.
const provider = DEMO_IDENTITIES.provider
const PROVIDER_ID = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const NOW = '2026-12-10T10:00:00+07:00'
const at = (iso: string) => ({ now: () => new Date(iso) })
const html = async (element: Promise<React.ReactElement> | React.ReactElement) => renderToStaticMarkup(await element)
const plain = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

// Replace the Provider's Bookings by a controlled set, cloned from one seed row.
function givenBookings(rows: { id: string; start: string; status?: string; hours?: number; created?: string }[]) {
  const repository = json()
  const template = repository.all('bookings').find(row => row.provider_id === PROVIDER_ID)!
  repository.remove('bookings', row => row.provider_id === PROVIDER_ID)
  for (const row of rows) {
    const start = new Date(row.start)
    const end = new Date(start.getTime() + 90 * 60_000)
    repository.insert('bookings', {
      ...template, booking_id: row.id, status: row.status ?? 'Booked', start_at: row.start, end_at: end.toISOString(), duration_minutes: '90',
      created_at: row.created ?? '2026-12-01T09:00:00+07:00', updated_at: row.created ?? '2026-12-01T09:00:00+07:00',
      hold_expires_at: new Date(Date.parse(row.created ?? '2026-12-01T09:00:00+07:00') + 72 * 3_600_000).toISOString(),
      group_size: '12', agreed_price_total: '2520000.00',
    })
  }
}
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ids = (result: { bookings: { booking_id: string }[] }) => result.bookings.map(row => row.booking_id)

// Today is 10/12 (Hanoi). a..d are upcoming (day >= today), e..g are past.
const MIXED = [
  { id: id(1), start: '2026-12-09T23:30:00+07:00' }, // yesterday, late: past
  { id: id(2), start: '2026-12-10T15:00:00+07:00' }, // today, later hour
  { id: id(3), start: '2026-12-10T08:00:00+07:00' }, // today, earlier hour (already started, still today)
  { id: id(4), start: '2026-12-15T09:00:00+07:00' },
  { id: id(5), start: '2026-11-30T09:00:00+07:00' },
  { id: id(6), start: '2026-12-11T09:00:00+07:00' },
  { id: id(7), start: '2026-12-10T00:00:00+07:00' }, // today at midnight: still upcoming
]
const GROUP_ORDER = [id(7), id(3), id(2), id(6), id(4), id(1), id(5)]

describe('H14 | order=group: "Sắp diễn ra" nearest first, then "Đã qua" newest first', () => {
  beforeEach(() => { json().reset(); givenBookings(MIXED) })

  it('puts today (any hour) and later in the first group, ascending, then past days descending', async () => {
    const result = await listProviderBookings(provider, { order: 'group', page_size: '20' }, at(NOW))
    expect(ids(result)).toEqual(GROUP_ORDER)
    expect(result.bookings.map(row => (row as { group?: string }).group)).toEqual(['upcoming', 'upcoming', 'upcoming', 'upcoming', 'upcoming', 'past', 'past'])
  })

  it('the day boundary is Hanoi midnight, not UTC and not the current hour', async () => {
    const result = await listProviderBookings(provider, { order: 'group', page_size: '20' }, at('2026-12-10T23:59:00+07:00'))
    expect(ids(result).slice(0, 2)).toEqual([id(7), id(3)])
    const next = await listProviderBookings(provider, { order: 'group', page_size: '20' }, at('2026-12-11T00:00:00+07:00'))
    expect(ids(next)).toEqual([id(6), id(4), id(2), id(3), id(7), id(1), id(5)])
    expect((next.bookings[0] as { group?: string }).group).toBe('upcoming')
    expect((next.bookings[2] as { group?: string }).group).toBe('past')
  })

  it('paging runs across the two groups in the same order, with no row lost or repeated', async () => {
    const pages = []
    for (const page of ['1', '2', '3']) pages.push(await listProviderBookings(provider, { order: 'group', page, page_size: '3' }, at(NOW)))
    expect(pages.map(ids)).toEqual([GROUP_ORDER.slice(0, 3), GROUP_ORDER.slice(3, 6), GROUP_ORDER.slice(6)])
    expect(pages.every(page => page.total_count === 7)).toBe(true)
    // page 2 holds the last upcoming rows and the first past rows
    expect(pages[1].bookings.map(row => (row as { group?: string }).group)).toEqual(['upcoming', 'upcoming', 'past'])
  })

  it('a filter keeps the group order; the counts ignore the status filter', async () => {
    json().update('bookings', row => row.booking_id === id(3), { status: 'Completed' })
    json().update('bookings', row => row.booking_id === id(1), { status: 'Completed' })
    const result = await listProviderBookings(provider, { order: 'group', status: 'Booked', page_size: '20' }, at(NOW))
    expect(ids(result)).toEqual([id(7), id(2), id(6), id(4), id(5)])
    expect(result.total_count).toBe(5)
    expect(result.status_counts).toEqual({ 'On hold': 0, Booked: 5, Completed: 2, Cancelled: 0 })
  })

  it('the default order of the API is still start_at ascending (contract #60)', async () => {
    const result = await listProviderBookings(provider, { page_size: '20' }, at(NOW))
    expect(ids(result)).toEqual([id(5), id(1), id(7), id(3), id(2), id(6), id(4)])
  })

  it('tab "Cần xử lý" keeps hold_expires_at first and is not split into groups', async () => {
    givenBookings([
      { id: id(11), start: '2026-12-20T09:00:00+07:00', status: 'On hold', created: '2026-12-09T09:00:00+07:00' },
      { id: id(12), start: '2026-12-12T09:00:00+07:00', status: 'On hold', created: '2026-12-10T08:00:00+07:00' },
      { id: id(13), start: '2026-11-12T09:00:00+07:00', status: 'On hold', created: '2026-12-09T20:00:00+07:00' },
    ])
    const result = await listProviderBookings(provider, { tab: 'todo', order: 'group' }, at(NOW))
    expect(ids(result)).toEqual([id(11), id(13), id(12)])
  })

  it('rejects an unknown order', async () => {
    await expect(listProviderBookings(provider, { order: 'newest' }, at(NOW))).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
  })
})

describe('H14 | search by company or experience, in the database', () => {
  beforeEach(() => { json().reset(); givenBookings(MIXED) })

  it('matches the company name or the experience name, case-insensitively, and counts follow the search', async () => {
    const repository = json()
    const agencies = repository.all('agency_profiles')
    const other = agencies.find(row => row.agency_id !== repository.all('bookings')[0]?.agency_id)!
    repository.update('bookings', row => row.booking_id === id(4), { agency_id: other.agency_id })
    const byCompany = await listProviderBookings(provider, { order: 'group', q: other.company_name.toUpperCase() }, at(NOW))
    expect(ids(byCompany)).toEqual([id(4)])
    expect(byCompany.status_counts.Booked).toBe(1)
    const experience = repository.all('experiences').find(row => row.experience_id === repository.all('bookings').find(b => b.booking_id === id(2))!.experience_id)!
    const byExperience = await listProviderBookings(provider, { order: 'group', q: experience.name.slice(2, 9).toLowerCase(), page_size: '20' }, at(NOW))
    expect(ids(byExperience)).toContain(id(2))
  })

  it('treats % _ and \\ as plain characters and trims the text', async () => {
    for (const q of ['%', '_', '\\', '%%%']) expect((await listProviderBookings(provider, { order: 'group', q }, at(NOW))).total_count, q).toBe(0)
    expect((await listProviderBookings(provider, { order: 'group', q: '   ', page_size: '20' }, at(NOW))).total_count).toBe(7)
  })

  it('refuses a search longer than 100 characters', async () => {
    await expect(listProviderBookings(provider, { order: 'group', q: 'x'.repeat(101) }, at(NOW))).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
  })
})

describe('H14 | labels', () => {
  it('tab names: "Chờ thanh toán" replaces "Đang giữ chỗ"; "Hoàn thành" replaces "Hoàn thành tour"', () => {
    expect(LIST_TABS.map(tab => tab.label)).toEqual(['Tất cả', 'Cần xử lý', 'Chờ thanh toán', 'Đã thanh toán', 'Hoàn thành', 'Đã huỷ'])
  })

  it('one status label per row; Booked after the tour day keeps "Đã thanh toán" and gets an orange note', () => {
    const now = new Date(NOW)
    expect(providerRowPill('On hold', '2026-12-12T09:00:00+07:00', now).label).toBe('Chờ thanh toán')
    expect(providerRowPill('Booked', '2026-12-12T09:00:00+07:00', now)).toMatchObject({ label: 'Đã thanh toán', note: '' })
    expect(providerRowPill('Booked', '2026-12-09T09:00:00+07:00', now)).toMatchObject({ label: 'Đã thanh toán', note: 'Chưa xác nhận đoàn đã đến' })
    expect(providerRowPill('Booked', '2026-12-10T08:00:00+07:00', now).note).toBe('')
    expect(providerRowPill('Completed', '2026-11-12T09:00:00+07:00', now).label).toBe('Hoàn thành')
    expect(providerRowPill('Cancelled', '2026-11-12T09:00:00+07:00', now).label).toBe('Đã huỷ')
  })

  it('"Hết giữ chỗ sau": minutes under 1 h, hours (rounded down) under 48 h, days from 48 h', () => {
    const left = (ms: number) => holdLeftText(new Date(Date.parse(NOW) + ms).toISOString(), new Date(NOW))
    expect(left(59 * 60_000 + 59_000)).toBe('59 phút')
    expect(left(60 * 60_000)).toBe('1 giờ')
    expect(left(18 * 3_600_000 + 59 * 60_000)).toBe('18 giờ')
    expect(left(47 * 3_600_000 + 59 * 60_000)).toBe('47 giờ')
    expect(left(48 * 3_600_000)).toBe('2 ngày')
    expect(left(71 * 3_600_000)).toBe('2 ngày')
    expect(left(-5000)).toBe('0 phút')
  })
})

describe('H14 | the page', () => {
  // 12 rows, page size 10: ten upcoming rows fill page 1 exactly, the two past rows start page 2 (the group boundary is the page break).
  const UPCOMING = Array.from({ length: 10 }, (_, n) => ({ id: id(20 + n), start: `2026-12-${String(11 + n).padStart(2, '0')}T09:00:00+07:00`, status: n === 2 ? 'On hold' : 'Booked', created: '2026-12-07T16:00:00+07:00' }))
  beforeEach(() => { json().reset(); cookie.account = 'provider'; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(NOW)); givenBookings([...UPCOMING, { id: id(31), start: '2026-12-09T09:00:00+07:00' }, { id: id(32), start: '2026-11-30T09:00:00+07:00', status: 'Completed' }]) })
  afterEach(() => vi.useRealTimers())
  const render = (searchParams: Record<string, string> = {}) => html(BookingManagementPage({ params: { providerId: PROVIDER_ID }, searchParams }))

  it('one row = one link with an aria-label; no "Xem chi tiết" link and no "Thanh toán" column', async () => {
    const markup = await render({ page: '1' })
    const rows = [...markup.matchAll(/<a[^>]*class="[^"]*h14-row[^"]*"[^>]*>/g)].map(m => m[0])
    expect(rows).toHaveLength(10)
    for (const row of rows) { expect(row).toMatch(/href="\/provider\/[^"]+\/bookings\/[0-9a-f-]{36}"/); expect(row).toMatch(/aria-label="[^"]+"/) }
    expect(markup).not.toContain('Xem chi tiết')
    expect(markup).not.toMatch(/<th[^>]*>\s*Thanh toán/)
  })

  it('group titles appear on the page that holds a row of that group', async () => {
    const first = plain(await render({ page: '1' })), second = plain(await render({ page: '2' }))
    expect(first).toContain('Sắp diễn ra'); expect(first).not.toContain('Đã qua')
    expect(second).toContain('Đã qua'); expect(second).not.toContain('Sắp diễn ra')
    expect(plain(await render({ page: '2' }))).toContain('Hiển thị 11–12 / 12 đặt chỗ')
  })

  it('a group boundary inside a page prints both titles on that page, upcoming first', async () => {
    givenBookings([...UPCOMING.slice(0, 9), { id: id(31), start: '2026-12-09T09:00:00+07:00' }, { id: id(32), start: '2026-11-30T09:00:00+07:00', status: 'Completed' }])
    const one = await render({ page: '1' })
    expect(one.indexOf('Sắp diễn ra')).toBeGreaterThan(-1)
    expect(one.indexOf('Đã qua')).toBeGreaterThan(one.indexOf('Sắp diễn ra'))
    expect([...one.matchAll(/class="h14-row"/g)]).toHaveLength(10)
  })

  it('shows the hold line, the arrival note, the amount and the search box with its placeholder', async () => {
    const markup = await render({ tab: 'hold' })
    expect(plain(markup)).toContain('Hết giữ chỗ sau 6 giờ')
    expect(markup).toContain('placeholder="Tìm công ty hoặc trải nghiệm"')
    expect(plain(markup)).toContain('2.520.000 ₫')
    expect(plain(await render({ page: '2' }))).toContain('Chưa xác nhận đoàn đã đến')
  })

  it('search, tab and page live in the URL: tab links keep q, page links keep tab and q', async () => {
    const markup = (await render({ tab: 'booked', q: 'a' })).replace(/&amp;/g, '&')
    expect(markup).toMatch(/href="[^"]*tab=hold[^"]*q=a/)
    expect(markup).toMatch(/<input[^>]*name="q"[^>]*value="a"/)
    expect(markup).toMatch(/<input[^>]*type="hidden"[^>]*name="tab"[^>]*value="booked"/)
  })

  it('empty result: "Không có đặt chỗ nào ở mục này."', async () => {
    expect(plain(await render({ tab: 'cancel' }))).toContain('Không có đặt chỗ nào ở mục này.')
  })
})

describe('H14 | egress: the list reads no whole table', () => {
  beforeEach(() => { json().reset(); cookie.account = 'provider'; vi.stubEnv('HAB_READ_CACHE_SECONDS', '0') })
  afterEach(() => vi.unstubAllEnvs())

  it('scans.bookings === 0 and only the page rows come back', async () => {
    const { store, meter } = countingStore()
    const markup = await withApplicationStore(store, () => html(BookingManagementPage({ params: { providerId: PROVIDER_ID }, searchParams: { q: 'a' } })))
    expect(markup).toContain('h14-')
    for (const table of ['bookings', 'experiences', 'agency_profiles', 'user_accounts']) expect(meter.scans[table] ?? 0, table).toBe(0)
    expect(meter.byTable.bookings ?? 0).toBeLessThanOrEqual(10 + 4) // one page (10) + one count row per status
  })
})
