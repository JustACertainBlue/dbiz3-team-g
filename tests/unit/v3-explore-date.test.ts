import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { seed as baseSeed } from './v3-village-fixtures'

;(globalThis as { React?: typeof React }).React = React

let sessionRole: string | null = null
let sessionAgencyId: string | null = null
const TEST_SLOTS = [
  { slot_id: 's1', experience_id: 'e1', label: 'Ca sáng', start_time: '08:00:00', end_time: '09:00:00', weekdays: '[1,2,3,4,5,6,7]' },
]
vi.mock('@/lib/explore/seed-repository', () => ({
  loadExploreRuntime: async () => baseSeed(),
  loadExperienceSlots: async () => TEST_SLOTS,
}))
vi.mock('@/lib/auth/server-session', () => ({
  currentServerSession: async () => ({ role: sessionRole, agencyId: sessionAgencyId }),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => '/explore/search',
  useSearchParams: () => new URLSearchParams(),
  notFound: () => { throw new Error('notFound') },
}))

import { localTodayYmd, PAST_DATE_ERROR, validateFutureDate } from '@/lib/explore/date'
import { hanoiDate } from '@/lib/booking/clock'
import SearchBar from '@/app/explore/v3/SearchBar'
import SearchPage from '@/app/explore/search/page'
import ExperienceEntry from '@/app/explore/experiences/[id]/page'

describe('shared explore date helper (Guest + Agency)', () => {
  it('localTodayYmd formats local yyyy-mm-dd without calling toISOString', () => {
    const localMidnightPlus5Min = new Date(2026, 11, 9, 0, 5, 0)
    const spy = vi.spyOn(localMidnightPlus5Min, 'toISOString')
    expect(localTodayYmd(localMidnightPlus5Min)).toBe('2026-12-09')
    expect(spy).not.toHaveBeenCalled()
    expect(readFileSync('src/lib/explore/date.ts', 'utf8')).not.toContain('toISOString')
  })

  it('/explore/search and /explore/experiences/[id] keep a valid future ?date= without error', async () => {
    sessionRole = 'Tour_Agency'
    sessionAgencyId = 'ag-1'
    const searchHtml = renderToStaticMarkup(await SearchPage({ searchParams: { q: 'gốm', date: '2099-01-15' } }))
    expect(searchHtml).toContain('value="2099-01-15"')
    expect(searchHtml).toContain('Cho ngày Thứ Năm 15/01/2099')
    expect(searchHtml).not.toContain('v3-seg--err')
    expect(searchHtml).not.toContain(PAST_DATE_ERROR)

    const detailHtml = renderToStaticMarkup(await ExperienceEntry({ params: { id: 'e1' }, searchParams: { date: '2099-01-15' } }))
    expect(detailHtml).toContain('value="2099-01-15"')
    expect(detailHtml).toContain('Các ca còn trống ngày')
    expect(detailHtml).not.toContain('v3-seg--err')
    expect(detailHtml).not.toContain(PAST_DATE_ERROR)
  })

  it('validateFutureDate rejects dates before today and accepts today/future/empty', () => {
    const today = '2026-12-09'
    expect(validateFutureDate('', today)).toEqual({ validDate: '', error: '' })
    expect(validateFutureDate('2005-07-14', today)).toEqual({ validDate: '', error: PAST_DATE_ERROR })
    expect(validateFutureDate('2026-12-08', today)).toEqual({ validDate: '', error: PAST_DATE_ERROR })
    expect(validateFutureDate('2026-12-09', today)).toEqual({ validDate: '2026-12-09', error: '' })
    expect(validateFutureDate('2099-01-15', today)).toEqual({ validDate: '2099-01-15', error: '' })
  })
})

describe('SearchBar and detail page date validation', () => {
  it('SearchBar adds min=today (yyyy-mm-dd), keeps valid future date, and shows inline error without storing past date', () => {
    const today = '2026-12-09'
    const validHtml = renderToStaticMarkup(React.createElement(SearchBar, { date: '2099-01-15', today }))
    expect(validHtml).toContain('placeholder="dd"')
    expect(validHtml).toContain('placeholder="mm"')
    expect(validHtml).toContain('placeholder="yyyy"')
    expect(validHtml).toContain('value="15"')
    expect(validHtml).toContain('value="01"')
    expect(validHtml).toContain('value="2099"')
    expect(validHtml).toMatch(/<input[^>]*type="hidden"[^>]*name="date"[^>]*value="2099-01-15"/)
    expect(validHtml).toContain('min="2026-12-09"')
    expect(validHtml).not.toContain('v3-seg--err')
    expect(validHtml).not.toContain(PAST_DATE_ERROR)

    const pastHtml = renderToStaticMarkup(React.createElement(SearchBar, { date: '2005-07-14', today }))
    expect(pastHtml).toContain('v3-seg--err')
    expect(pastHtml).toContain(`role="alert"`)
    expect(pastHtml).toContain(PAST_DATE_ERROR)
    expect(pastHtml).not.toContain('2005-07-14')
  })

  it.each([
    { label: 'Guest', role: null, agencyId: null },
    { label: 'Tour_Agency', role: 'Tour_Agency', agencyId: 'ag-1' },
  ])('/explore/search ignores ?date= in the past ($label), shows red border & inline error, and does not keep it in links', async ({ role, agencyId }) => {
    sessionRole = role
    sessionAgencyId = agencyId
    const html = renderToStaticMarkup(await SearchPage({ searchParams: { q: 'gốm', date: '2005-07-14' } }))
    expect(html).toContain('v3-seg--err')
    expect(html).toContain(PAST_DATE_ERROR)
    expect(html).not.toContain('2005-07-14')
    expect(html).not.toContain('14/07/2005')
    expect(html).not.toContain('Lịch ngày 14/07')
    expect(html).toContain(`min="${hanoiDate(Date.now())}"`)
  })

  it.each([
    { label: 'Guest', role: null, agencyId: null },
    { label: 'Tour_Agency', role: 'Tour_Agency', agencyId: 'ag-1' },
  ])('/explore/experiences/[id] ignores ?date= in the past ($label), hides slots, and marks both date inputs with error', async ({ role, agencyId }) => {
    sessionRole = role
    sessionAgencyId = agencyId
    const html = renderToStaticMarkup(await ExperienceEntry({ params: { id: 'e1' }, searchParams: { date: '2005-07-14' } }))
    expect(html).toContain('Chọn ngày để xem các ca còn trống')
    expect(html).not.toContain('Các ca còn trống ngày')
    expect(html).not.toContain('Ca sáng')
    expect(html).not.toContain('2005-07-14')
    expect(html).not.toContain('14/07/2005')
    expect((html.match(/v3-seg--err/g) ?? []).length).toBe(2)
    expect((html.match(new RegExp(PAST_DATE_ERROR, 'g')) ?? []).length).toBe(2)
  })

  it('ExperienceDetailBody uses shared DateSearchForm and DateField, and blocks invalid submit', () => {
    const bodySrc = readFileSync('src/app/explore/v3/ExperienceDetailBody.tsx', 'utf8')
    const searchSrc = readFileSync('src/app/explore/v3/SearchBar.tsx', 'utf8')
    const dateFieldSrc = readFileSync('src/app/explore/v3/DateField.tsx', 'utf8')
    expect(bodySrc).toContain('<DateSearchForm')
    expect(bodySrc).toContain('<DateField')
    expect(searchSrc).toContain('<DateSearchForm')
    expect(searchSrc).toContain('<DateField')
    expect(dateFieldSrc).toContain('event.preventDefault()')
    expect(dateFieldSrc).toContain('replaceState')
    expect(dateFieldSrc).toContain('validateFutureDate')
  })
})
