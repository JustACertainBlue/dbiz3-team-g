/**
 * H24 (13/12): pages are slow and the Explore skeleton stays on screen. On Render every database call is a network
 * round trip to Supabase, so what the user waits for is the number of calls made one after the other ("rounds").
 * Budgets below = measured after the H24 fix; the numbers before the fix are in the comments (build-log Entry 173).
 * Queries (calls) per page must not grow; whole-table reads must not grow.
 */
import { createHash } from 'node:crypto'
import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import { invalidateReadCache } from '@/lib/db/read-cache'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { expireDueHolds } from '@/lib/booking/expire-holds'
import { countingStore } from '../helpers/counting-store'
import { roundStore } from '../helpers/round-meter'

// The page modules use the automatic JSX runtime in Next, the classic one under Vitest.
;(globalThis as { React?: typeof React }).React = React
const TOKENS: Record<string, string> = {}
let cookieToken = ''
vi.mock('next/headers', () => ({ cookies: () => ({ get: (name: string) => (name === 'hab_session' && cookieToken ? { value: cookieToken } : undefined) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

const AGENCY_USER = 'ac233721-7dd3-5466-941b-dc7d5d1b0bfa'
const AGENCY_ID = '02e568d8-d65e-54b1-a554-b411150d1dcb'
const PROVIDER_USER = 'c2c7fe0d-e2cb-5402-ac90-3cd427c2e669'
const PROVIDER_ID = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'

function login(userId: string, role: string, token: string) {
  json().insert('sessions', { session_id: `00000000-0000-4000-8000-${createHash('md5').update(token).digest('hex').slice(0, 12)}`, user_id: userId, role_context: role,
    token_hash: createHash('sha256').update(token).digest('hex'), expires_at: '2099-01-01T00:00:00+07:00', revoked_at: '', created_at: '2026-09-01T00:00:00+07:00' })
  TOKENS[role] = token
}

async function measure<T>(token: string, work: () => Promise<T>) {
  cookieToken = token
  const { store: counted, meter: count } = countingStore()
  const { store, meter } = roundStore(counted)
  const result = await withApplicationStore(store, work)
  return { result, rounds: meter.rounds, queries: count.queries, scans: { ...count.scans }, byTable: { ...count.byTable } }
}

const villageOf = () => json().find('provider_profiles', row => row.provider_id === PROVIDER_ID)!.village_id

describe('H24 | session resolution (every page and API route)', () => {
  beforeEach(() => { json().reset(); invalidateReadCache(); login(AGENCY_USER, 'Tour_Agency', 'h24-agency'); login(PROVIDER_USER, 'Local_Provider', 'h24-provider') })

  it('reads the account once and makes at most 4 round trips (before: 6, user_accounts read 3 times)', async () => {
    const run = await measure('', () => sessionContextFromRequest(new Request('http://x.test/explore', { headers: { cookie: 'hab_session=h24-agency' } })))
    expect(run.result).toMatchObject({ authenticated: true, role: 'Tour_Agency', agencyId: AGENCY_ID })
    expect(run.byTable.user_accounts).toBe(1)
    expect(run.rounds).toBeLessThanOrEqual(4)
    expect(run.queries).toBeLessThanOrEqual(4)
    expect(Object.keys(run.scans)).toEqual([])
  })

  it('same result as before for the provider, and the password-change gate still reads must_change_password', async () => {
    const provider = await measure('', () => sessionContextFromRequest(new Request('http://x.test/provider', { headers: { cookie: 'hab_session=h24-provider' } })))
    expect(provider.result).toMatchObject({ authenticated: true, role: 'Local_Provider', providerId: PROVIDER_ID, mustChangePassword: false })
    json().update('user_accounts', row => row.user_id === AGENCY_USER, { must_change_password: 'true', password_hash: '$2b$12$realhashnotseed' })
    const gated = await measure('', () => sessionContextFromRequest(new Request('http://x.test/explore', { headers: { cookie: 'hab_session=h24-agency' } })))
    expect(gated.result).toMatchObject({ authenticated: false, role: null })
    const allowed = await measure('', () => sessionContextFromRequest(new Request('http://x.test/api/auth/session', { headers: { cookie: 'hab_session=h24-agency' } })))
    expect(allowed.result).toMatchObject({ authenticated: true, mustChangePassword: true })
  })

  it('a revoked or disabled account is still refused', async () => {
    json().update('user_accounts', row => row.user_id === AGENCY_USER, { account_status: 'Disabled' })
    const run = await measure('', () => sessionContextFromRequest(new Request('http://x.test/explore', { headers: { cookie: 'hab_session=h24-agency' } })))
    expect(run.result).toMatchObject({ authenticated: false })
  })
})

describe('H24 | page data: round trips one after the other (Tour Agency signed in)', () => {
  // Steady state: the seed holds are already past their deadline at today's date, so the first read of the day expires them
  // (a one-time write with its chat card). That write is settled before measuring; what is measured is the ordinary page load.
  beforeEach(async () => { json().reset(); invalidateReadCache(); vi.stubEnv('HAB_READ_CACHE_SECONDS', '0'); login(AGENCY_USER, 'Tour_Agency', 'h24-agency'); await expireDueHolds(new Date()) })

  const pages = [
    // [label, import, props, rounds budget, queries before the fix, whole-table reads before the fix]. Rounds before the fix (fixtures, measured on origin/main 38630125): 7, 8, 7, 7, 17.
    // Queries after must be at least 2 fewer (the session no longer reads the account three times).
    ['Khám phá /explore', () => import('@/app/explore/page'), () => ({ searchParams: {} }), 4, 22, 15],
    ['Chi tiết trải nghiệm', () => import('@/app/explore/experiences/[id]/page'), () => ({ params: { id: EXPERIENCE }, searchParams: {} }), 4, 21, 14],
    // Hồ sơ xưởng: 21 (was 20) = one more query, the cached popularity points that order "Xưởng hợp với" (jade, 22/12).
    ['Hồ sơ xưởng', () => import('@/app/explore/providers/[id]/page'), () => ({ params: { id: PROVIDER_ID }, searchParams: {} }), 4, 21, 13],
    ['Trang làng', () => import('@/app/village/[villageId]/page'), () => ({ params: { villageId: villageOf() }, searchParams: {} }), 4, 20, 13],
    ['Lịch sử đặt chỗ', () => import('@/app/agency/[agencyId]/bookings/page'), () => ({ params: { agencyId: AGENCY_ID }, searchParams: {} }), 8, 30, 21],
  ] as const

  for (const [label, load, props, budget, queriesBefore, scansBefore] of pages) {
    it(`${label}: at most ${budget} rounds, fewer queries than before (${queriesBefore})`, async () => {
      const Page = (await load()).default as (input: unknown) => Promise<unknown>
      const run = await measure('h24-agency', () => Page(props()))
      if (process.env.HAB_EGRESS_REPORT) console.info(`H24 ${label}: rounds=${run.rounds} queries=${run.queries} scans=${JSON.stringify(run.scans)}`)
      expect(run.result).toBeTruthy()
      expect(run.queries).toBeLessThanOrEqual(queriesBefore - 2)
      expect(run.rounds).toBeLessThanOrEqual(budget)
      expect(Object.values(run.scans).reduce((sum, n) => sum + n, 0), 'whole-table reads').toBeLessThanOrEqual(scansBefore)
    }, 30_000)
  }
})
