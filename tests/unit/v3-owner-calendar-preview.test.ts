/**
 * Human review 30/11 (workshop preview, round C3, decision A1): the "Lịch trống" of screen 30 (/provider/[id]) is the calendar of
 * screen 24 in preview mode. The day choice and "Gửi yêu cầu đặt ngày này" are drawn as the agency sees them but sit inside a
 * PreviewLock. No write path; the calendar reads bookings and opening hours by provider_id, never the whole table.
 * OwnerSlotTable (the owner's own slot table of the old screen 33) is deleted.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: 'provider' }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), useParams: () => ({}), usePathname: () => '/', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

import { demoRepository } from '@/lib/demo/json-repository'
import { monthCalendar } from '@/lib/explore/v3-provider'
import { loadProviderCalendarSeed } from '@/lib/explore/seed-repository'
import MonthCalendar from '@/app/explore/providers/[id]/MonthCalendar'
import ProviderProfilePage from '@/app/provider/[providerId]/page'
import { seed as baseSeed } from './v3-village-fixtures'

const BAT_TRANG = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const NOW = new Date('2026-11-18T03:00:00.000Z')
const text = (html: string) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
/** Every `<span|div class="pv3-lock …">…</…>` block, nesting of the same tag followed. */
function locks(html: string): string[] {
  const found: string[] = []
  for (const open of html.matchAll(/<(span|div) class="pv3-lock[^"]*"[^>]*>/g)) {
    const tag = open[1], pattern = new RegExp(`<${tag}[\\s>]|</${tag}>`, 'g')
    pattern.lastIndex = open.index! + open[0].length
    let depth = 1, match: RegExpExecArray | null
    while (depth > 0 && (match = pattern.exec(html))) depth += match[0].startsWith('</') ? -1 : 1
    found.push(html.slice(open.index!, pattern.lastIndex))
  }
  return found
}

describe('screen 24 calendar in preview mode', () => {
  const month = monthCalendar(baseSeed(), 'p1', '2026-11', NOW)
  const render = (preview: boolean) => renderToStaticMarkup(React.createElement(MonthCalendar, {
    month, basePath: '/provider/p1', isAgency: true, initial: '2026-11-24', preview,
    experiences: [{ id: 'e1', name: 'Đan mây tre', max: 14 }],
  }))
  it('the day grid is inside a lock and every day button is disabled', () => {
    const html = render(true)
    const grid = locks(html).find(block => block.includes('v3p-mgrid')) ?? ''
    expect(grid).not.toBe('')
    const days = grid.match(/<button [^>]*class="v3p-mc[^"]*"[^>]*>/g) ?? []
    expect(days.length).toBeGreaterThan(27)
    expect(days.every(tag => /disabled=""/.test(tag))).toBe(true)
  })
  it('shows "Gửi yêu cầu đặt ngày này" as the agency sees it, inside a lock', () => {
    const html = render(true)
    expect(text(html)).toContain('Gửi yêu cầu đặt ngày này')
    expect(locks(html).some(block => block.includes('Gửi yêu cầu đặt ngày này'))).toBe(true)
  })
  it('without preview nothing is locked and free days stay selectable (screen 24 unchanged)', () => {
    const html = render(false)
    expect(locks(html)).toEqual([])
    expect(html).toMatch(/<button [^>]*class="v3p-mc m-free[^"]*"(?![^>]*disabled)/)
  })
  it('the month links stay links (read only), pointing at the page they are on', () => {
    const html = render(true)
    expect(html).toMatch(/<a [^>]*href="\/provider\/p1\?thang=2026-10#lich"/)
    expect(html).toMatch(/<a [^>]*href="\/provider\/p1\?thang=2026-12#lich"/)
    expect(locks(html).some(block => block.includes('?thang='))).toBe(false)
  })
})

describe('loadProviderCalendarSeed', () => {
  beforeEach(() => demoRepository().reset())
  it('returns the bookings and opening hours of that provider only', async () => {
    const all = await demoRepository().all('bookings')
    expect(all.some(row => row.provider_id !== BAT_TRANG)).toBe(true)
    const scoped = await loadProviderCalendarSeed(BAT_TRANG)
    expect(scoped.provider_operating_hours.length).toBeGreaterThan(0)
    expect(scoped.bookings.length).toBe(all.filter(row => row.provider_id === BAT_TRANG).length)
    for (const row of [...scoped.bookings, ...scoped.provider_operating_hours]) expect(row.provider_id).toBe(BAT_TRANG)
  })
})

describe('screen 30 "Lịch trống"', () => {
  beforeEach(() => demoRepository().reset())
  const render = async (searchParams: Record<string, string> = {}) => renderToStaticMarkup(await ProviderProfilePage({ params: { providerId: BAT_TRANG }, searchParams }))
  it('is the calendar of screen 24 (not the owner\'s compact calendar), its grid locked', async () => {
    const section = (await render()).match(/<section id="lich"[\s\S]*?<\/section>/)?.[0] ?? ''
    expect(section).toContain('v3p-mgrid')
    expect(section).not.toContain('pv3-cal')
    expect(locks(section).some(block => block.includes('v3p-mgrid'))).toBe(true)
    expect(section).toContain(`href="/provider/${BAT_TRANG}?thang=`)
  })
  it('follows ?thang=', async () => {
    const section = (await render({ thang: '2027-03' })).match(/<section id="lich"[\s\S]*?<\/section>/)?.[0] ?? ''
    expect(text(section)).toContain('Tháng 3/2027')
  })
  it('reads by provider_id: no whole-table read of bookings, hours or experiences in the page, no owner calendar', () => {
    const page = readFileSync('src/app/provider/[providerId]/page.tsx', 'utf8')
    expect(page).toContain('loadProviderCalendarSeed(')
    expect(page).not.toMatch(/\.all\('(bookings|provider_operating_hours|experiences)'\)/)
    expect(page).not.toMatch(/v3\/MonthCalendar|monthDays|monthWindow/)
    expect(page).toMatch(/<MonthCalendar [^>]*preview/)
  })
})

describe('OwnerSlotTable is gone', () => {
  it('the file is deleted and nothing in src or tests mentions it except this check and the history docs', () => {
    expect(existsSync('src/app/provider/v3/OwnerSlotTable.tsx')).toBe(false)
    const hits: string[] = []
    const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (/\.(tsx?|css)$/.test(name) && !path.endsWith('v3-owner-calendar-preview.test.ts') && readFileSync(path, 'utf8').includes('OwnerSlotTable')) hits.push(path) } }
    walk('src'); walk('tests')
    expect(hits).toEqual([])
  })
})
