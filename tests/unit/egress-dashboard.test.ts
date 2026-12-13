import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
;(globalThis as { React?: typeof React }).React = React
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: 'provider' }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

import { demoRepository as json } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import ProviderDashboardPage from '@/app/provider/[providerId]/dashboard/page'
import { countingStore } from '../helpers/counting-store'

const BAT_TRANG = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'

// Tổng quan xưởng A: the dashboard reads this provider's rows by key, never a whole table (egress budget, same rule as egress-budget.test.ts).
describe('egress | provider dashboard', () => {
  beforeEach(() => json().reset())
  it('reads bookings, experiences, hours, reviews, agencies and status history by key, not by whole-table scans', async () => {
    const { store, meter } = countingStore()
    const html = await withApplicationStore(store, async () => renderToStaticMarkup(await ProviderDashboardPage({ params: { providerId: BAT_TRANG } })))
    expect(html).toContain('NGÀY ĐÃ CHỌN')
    expect(html).toContain('Các đoàn trong tháng')
    // Operating hours are still loaded by key and drive calendar availability / open-hours text.
    expect(html).toMatch(/Còn trống · \d{2}:\d{2}|Xưởng nghỉ trong ngày này|is-free|is-closed/)
    for (const table of ['bookings', 'experiences', 'provider_operating_hours', 'provider_verification_reviews', 'agency_profiles', 'booking_status_history']) expect(meter.scans[table] ?? 0, table).toBe(0)
    expect(meter.legacy).toBe(0)
  })
})
