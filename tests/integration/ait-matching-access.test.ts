import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST as matching } from '@/app/api/ait/matching/route'
import { authenticateAccount, hashProductSessionToken, PRODUCT_SESSION_COOKIE } from '@/lib/auth/product-session'
import { demoRepository } from '@/lib/db/application-store'
import { demoRepository as fixtureRepository } from '@/lib/demo/json-repository'

// ACC-02..ACC-05: POST /api/ait/matching is for an approved, signed-in Tour Agency only.
// Backend only: no model is called. Same login pattern as tests/contract/auth-session-modules.test.ts.
const T0 = new Date('2026-12-09T02:00:00.000Z')
const AGENCY = 'thanhvien13@example.invalid'
const PROVIDER = 'thanhvien19@example.invalid'
const UBND = 'thanhvien8@example.invalid'
const HDT = 'thanhvien9@example.invalid'
const BODY = { tour_preference_profile: { hard_constraints: { group_size: 10 }, matching_attributes: [] } }

const call = (cookie?: string) => matching(new Request('http://localhost/api/ait/matching', {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
  body: JSON.stringify(BODY),
}) as never)

async function login(email: string) {
  const result = await authenticateAccount(email, 'demo')
  if (!result.ok) throw new Error(`login failed: ${result.reason}`)
  return `${PRODUCT_SESSION_COOKIE}=${result.token}`
}

describe('AIT matching API access by role', () => {
  beforeEach(() => { fixtureRepository().reset(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(T0) })
  afterEach(() => vi.useRealTimers())

  it('control: an approved Agency is accepted', async () => {
    expect((await call(await login(AGENCY))).status).toBe(200)
  })

  it('no session at all → 401', async () => {
    expect((await call()).status).toBe(401)
  })

  it('ACC-02 | a Local Provider gets 403', async () => {
    expect((await call(await login(PROVIDER))).status).toBe(403)
    expect((await call('hab_demo_account=provider')).status).toBe(403)
  })

  it('ACC-03 | Admin HDT and Admin UBND get 403', async () => {
    expect((await call(await login(HDT))).status).toBe(403)
    expect((await call(await login(UBND))).status).toBe(403)
    expect((await call('hab_demo_account=hdt')).status).toBe(403)
    expect((await call('hab_demo_account=ubnd')).status).toBe(403)
  })

  it('ACC-04 | an expired session gets 401', async () => {
    const cookie = await login(AGENCY)
    const session = (await demoRepository().all('sessions')).at(-1)!
    vi.setSystemTime(Date.parse(session.expires_at) + 1)
    expect((await call(cookie)).status).toBe(401)
  })

  it('ACC-04 | a revoked session gets 401', async () => {
    const cookie = await login(AGENCY)
    expect((await call(cookie)).status).toBe(200)
    const token = cookie.slice(PRODUCT_SESSION_COOKIE.length + 1)
    const revoked = fixtureRepository().update(
      'sessions',
      row => row.token_hash === hashProductSessionToken(token),
      { revoked_at: T0.toISOString() },
    )
    expect(revoked).toBeDefined()
    expect((await call(cookie)).status).toBe(401)
  })

  it('ACC-05 | an Agency locked after login gets 401 on the very next request', async () => {
    const cookie = await login(AGENCY)
    expect((await call(cookie)).status).toBe(200)
    fixtureRepository().update('user_accounts', row => row.email === AGENCY, { account_status: 'Disabled' })
    expect((await call(cookie)).status).toBe(401)
  })

  it('ACC-05 | a locked Agency cannot log in again, so no session exists', async () => {
    fixtureRepository().update('user_accounts', row => row.email === AGENCY, { account_status: 'Disabled' })
    const result = await authenticateAccount(AGENCY, 'demo')
    expect(result.ok).toBe(false)
  })
})
