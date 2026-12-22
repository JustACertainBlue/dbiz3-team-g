// Explore personal feed on the real page (fixture store): the agency's own data only, nothing for a Guest, no whole-table read.
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import { invalidateReadCache } from '@/lib/db/read-cache'
import type { SessionContext } from '@/lib/auth/session'
import { countingStore } from '../helpers/counting-store'
import { AGENCY, AGENCY_ID } from '../unit/iac-fixtures'
;(globalThis as { React?: typeof React }).React = React

const cookieJar = new Map<string, string>()
let viewer: SessionContext
vi.mock('next/headers', () => ({ cookies: () => ({ get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined) }), headers: () => new Headers() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/lib/auth/server-session', () => ({ currentServerSession: async () => viewer }))
const GUEST = { authenticated: false, role: 'Guest', agencyId: null, userId: null, providerId: null, villageId: null, adminType: null, permissions: [] } as unknown as SessionContext

const page = async () => {
  const { default: ExplorePage } = await import('@/app/explore/page')
  return renderToStaticMarkup(await ExplorePage({ searchParams: {} }))
}

describe('/explore personal feed', { timeout: 30_000 }, () => {
  beforeEach(() => { json().reset(); invalidateReadCache(); cookieJar.clear() })

  it('Tour Agency: opening an experience brings "Xem tiếp" and a surprise with a reason', async () => {
    viewer = AGENCY
    const { demoRuntime } = await import('@/lib/explore/demo-runtime')
    const { loadExploreRuntime } = await import('@/lib/explore/seed-repository')
    const { listableRows } = await import('@/lib/explore/v3-home')
    const engine = await demoRuntime()
    const session = await engine.startSession({ kind: 'agency', agencyId: AGENCY_ID }, false)
    cookieJar.set('explore_session', session.session_id)
    const quoted = new Set([...json().all('quote_requests'), ...json().all('bookings')].filter(row => row.agency_id === AGENCY_ID).map(row => row.experience_id))
    const target = listableRows(await loadExploreRuntime()).find(row => !quoted.has(row.experience.experience_id))
    if (!target) throw new Error('fixture needs a listable experience the agency has not requested')
    await engine.recordEvent(session.session_id, { event_id: 'e-1', action_type: 'click_card', experience_id: target.experience.experience_id })
    const html = await page()
    expect(html).toContain('Xem tiếp')
    expect(html).toContain(target.experience.name)
    expect(html).toContain('Gợi ý bất ngờ')
    expect(html).toMatch(/bạn chưa tìm tới|Đổi gió với nghề/)
  })

  it('BR-017: a Guest gets no personal shelf', async () => {
    viewer = GUEST
    const html = await page()
    for (const text of ['Xem tiếp', 'Gợi ý bất ngờ']) expect(html).not.toContain(text)
  })

  it('BR-008: an Explore session left by another agency shows nothing of that agency', async () => {
    const { demoRuntime } = await import('@/lib/explore/demo-runtime')
    const other = json().all('agency_profiles').find(row => row.agency_id !== AGENCY_ID && json().all('user_accounts').some(user => user.user_id === row.user_id && user.account_status === 'Approved'))!
    const engine = await demoRuntime()
    const session = await engine.startSession({ kind: 'agency', agencyId: other.agency_id }, false)
    const shown = (await engine.resultsFor(session.session_id))[0].experience_id
    await engine.recordEvent(session.session_id, { event_id: 'o-1', action_type: 'click_card', experience_id: shown })
    cookieJar.set('explore_session', session.session_id); viewer = AGENCY
    expect(await page()).not.toContain('Xem tiếp')
  })

  it('BR-008: history is read by the agency\'s key, never as a whole table', async () => {
    const { loadExploreRuntime } = await import('@/lib/explore/seed-repository')
    const { demoRuntime } = await import('@/lib/explore/demo-runtime')
    const session = await (await demoRuntime()).startSession({ kind: 'agency', agencyId: AGENCY_ID }, false)
    const { store, meter } = countingStore()
    const seed = await withApplicationStore(store, () => loadExploreRuntime({ exploreSession: session.session_id, history: true }))
    for (const table of ['bookings', 'quote_requests']) expect(meter.scans[table] ?? 0, table).toBe(0)
    const own = json().all('bookings').filter(row => row.agency_id === AGENCY_ID).map(row => row.booking_id).sort()
    expect(seed.bookings!.filter(row => row.agency_id === AGENCY_ID).map(row => row.booking_id).sort()).toEqual(own)
    expect(seed.quote_requests!.every(row => row.agency_id === AGENCY_ID)).toBe(true)
    expect(seed.quote_requests!.length).toBe(json().all('quote_requests').filter(row => row.agency_id === AGENCY_ID).length)
  })
})
