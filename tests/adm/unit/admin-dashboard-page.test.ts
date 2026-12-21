// ADM079 page (/admin): spec-ADM FR-003, FR-009, FR-010 and screen-spec-ADM079 #5–#8, #14–#17, SR-003…SR-005, rendered for HDT and UBND.
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { invalidateReadCache } from '@/lib/db/read-cache'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { sessionContextFor, type SessionContext } from '@/lib/auth/session'
import { SEED_ADMIN_IDS } from '../helpers/mock-session'
;(globalThis as { React?: typeof React }).React = React

let viewer: SessionContext
vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, refresh() {}, replace() {} }), usePathname: () => '/admin', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') } }))
vi.mock('@/lib/auth/server-session', () => ({ currentServerSession: async () => viewer }))
const { default: AdminPage } = await import('@/app/admin/page')

const RANGE = { from: '2026-09-20', to: '2026-10-15' }
const render = async (params: Record<string, string> = {}, as?: SessionContext) => { viewer = as ?? await sessionContextFor(DEMO_IDENTITIES.hdt); return renderToStaticMarkup(await AdminPage({ searchParams: { ...RANGE, ...params } })) }
beforeEach(() => { json().reset(); invalidateReadCache() })

describe('always on the page', () => {
  it('four cards: agencies, workshops, bookings, active collaborations; the period fields come before them', async () => {
    const html = await render()
    const cards = [...html.matchAll(/class="av3-kpi__name">([^<]+)</g)].map(m => m[1])
    expect(cards).toEqual(['Công ty lữ hành', 'Xưởng nghề', 'Đặt chỗ', 'Đang hợp tác'])
    expect(html.indexOf('Từ ngày')).toBeLessThan(html.indexOf('av3-kpi__name'))
    expect(html).toContain('Hồ sơ cần bạn xem')
    expect(html).toContain('Giao dịch T10/2026')
  })
  it('a card without a valid previous period says so and shows no percentage (BR-011, SC-009)', async () => {
    const html = await render({ from: '2026-01-01', to: '2026-01-10' })
    expect(html).toContain('Chưa có kỳ trước để so sánh')
    expect(html).not.toMatch(/NaN|Infinity/)
  })
  it('three tabs, the open one marked', async () => {
    const html = await render()
    for (const label of ['Biểu đồ', 'Xếp hạng', 'Danh sách đặt chỗ']) expect(html).toContain(`>${label}</a>`)
    expect(html).toMatch(/aria-current="page"[^>]*>Biểu đồ</)
  })
})

describe('tab Biểu đồ (FR-009)', () => {
  it('line chart by day, status chart with counts and percentages, chat funnel', async () => {
    const html = await render()
    expect(html).toContain('Đặt chỗ mới theo ngày')
    expect(html).toContain('<polyline')
    expect(html).toContain('Trạng thái đặt chỗ')
    for (const name of ['Hoàn thành tour', 'Đã thanh toán', 'Chờ thanh toán', 'Đã huỷ']) expect(html).toContain(name)
    expect(html).toMatch(/\d+(,\d)?%/)
    expect(html).toContain('Từ trò chuyện đến hoàn thành tour')
  })
  it('a period without bookings explains the empty charts', async () => {
    const html = await render({ from: '2026-01-01', to: '2026-01-10' })
    expect(html.match(/Chưa có đặt chỗ trong khoảng thời gian này\./g)!.length).toBeGreaterThanOrEqual(2)
    expect(html).not.toContain('<polyline')
  })
})

describe('tab Xếp hạng (FR-010)', () => {
  it('ranked list of pairs with both names, count and last date; sort by Frequency or Recency', async () => {
    const html = await render({ tab: 'ranking' })
    expect(html).toContain('10 cặp hợp tác nhiều nhất')
    for (const heading of ['Công ty lữ hành', 'Xưởng nghề', 'Số đặt chỗ', 'Ngày tour gần nhất']) expect(html).toContain(`>${heading}</th>`)
    expect(html).toMatch(/aria-current="true"[^>]*>Nhiều nhất</)
    expect(await render({ tab: 'ranking', pairs: 'recency' })).toMatch(/aria-current="true"[^>]*>Gần đây nhất</)
    expect(html.match(/<tbody>.*<\/tbody>/s)![0].match(/<tr/g)!.length).toBeLessThanOrEqual(10)
  })
})

describe('tab Danh sách đặt chỗ (FR-009 (3), BR-013)', () => {
  it('six sortable columns with aria-sort, eight rows a page, no link to a booking', async () => {
    const html = await render({ tab: 'bookings' })
    const head = html.match(/<thead>.*<\/thead>/s)![0]
    expect([...head.matchAll(/<a [^>]*>([^<]+)/g)].map(m => m[1])).toEqual(['Ngày tour', 'Công ty lữ hành', 'Xưởng nghề', 'Trải nghiệm', 'Trạng thái', 'Giá'])
    expect(head.match(/aria-sort="(ascending|descending)"/g)).toHaveLength(1)
    const body = html.match(/<tbody>.*<\/tbody>/s)![0]
    expect(body.match(/<tr/g)).toHaveLength(8)
    expect(body).not.toMatch(/<a |<button/)
    expect(html).toMatch(/Hiển thị 1–8 \/ \d+ đặt chỗ/)
  })
})

describe('AC-ADM-SCOPE', () => {
  it('a village in the address bar changes nothing for UBND', async () => {
    const as = { ...await sessionContextFor(DEMO_IDENTITIES.ubnd), assignedVillageId: SEED_ADMIN_IDS.batTrangVillageId }
    expect(await render({ tab: 'bookings', villageId: SEED_ADMIN_IDS.vanPhucVillageId }, as)).toBe(await render({ tab: 'bookings' }, as))
  })
})
