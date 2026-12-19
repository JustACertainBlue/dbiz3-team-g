import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import { expireDueHolds } from '@/lib/booking/expire-holds'
import { productSessionFromRequest } from '@/lib/auth/product-session'
import { getChatHistory } from '@/lib/iac/chat-service'
import { loadExploreRuntime } from '@/lib/explore/seed-repository'
import { demoRuntime } from '@/lib/explore/demo-runtime'
import { AGENCY, PROVIDER_CHAT, PROVIDER, DEMO_AGENCY } from './iac-fixtures'
import { countingStore } from '../helpers/counting-store'

// H9: the workshop booking detail is a Server Component; it reads the demo-session cookie of the test user.
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: 'provider' }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

// Egress audit (docs/build/drafts/egress-audit.md): Supabase "Shared Pooler Egress" is the bytes the app pulls
// from PostgreSQL. AsyncPostgresStore.all / find / update read whole tables, so the budget is counted in rows.
const ON_HOLD = '54d7a276-90a2-5c70-be22-cb59ea95ea14' // hold until 2026-10-01 08:00 +07:00
const BEFORE_ANY_HOLD_ENDS = new Date('2026-09-20T00:00:00+07:00')
const EXPLORE_SESSION = '2263c184-fffd-5c77-81ec-f67614cbfe4d' // demo Agency's seed Explore session
const report = (label: string, meter: { rows: number; bytes: number; queries: number; scans: Record<string, number> }) => {
  if (process.env.HAB_EGRESS_REPORT) console.info(`EGRESS ${label}: rows=${meter.rows} bytes=${meter.bytes} queries=${meter.queries} scans=${JSON.stringify(meter.scans)}`)
}

describe('egress | hold-expiry sweeper', () => {
  beforeEach(() => json().reset())

  it('a tick with no due hold reads no whole table, takes no lock and writes nothing', async () => {
    const { store, meter } = countingStore()
    await withApplicationStore(store, async () => { expect(await expireDueHolds(BEFORE_ANY_HOLD_ENDS)).toEqual([]) })
    report('sweeper tick (nothing due)', meter)
    expect(meter.scans.bookings ?? 0).toBe(0)
    expect(meter.atomic).toBe(0)
    expect(meter.rows).toBe(0)
  })

  it('a due hold is still cancelled (72 h behaviour unchanged) with at most the one guarded UPDATE touching bookings', async () => {
    const { store, meter } = countingStore()
    const expired = await withApplicationStore(store, () => expireDueHolds(new Date('2026-10-01T08:00:00+07:00')))
    report('sweeper tick (one due)', meter)
    expect(expired).toEqual([ON_HOLD])
    expect(json().find('bookings', row => row.booking_id === ON_HOLD)!.status).toBe('Cancelled')
    // The only remaining bookings read is applyBatch's guarded UPDATE of the expired row (it runs only when a hold is due).
    expect(meter.scans.bookings ?? 0).toBeLessThanOrEqual(1)
  })
})

describe('egress | per-request authentication', () => {
  beforeEach(() => json().reset())
  it('resolving the product session reads sessions / accounts / profiles by key, never whole tables', async () => {
    const account = json().find('user_accounts', row => row.user_id === AGENCY.userId)!
    json().insert('sessions', { session_id: '00000000-0000-4000-8000-0000000000aa', user_id: account.user_id, role_context: account.role_code,
      token_hash: createHash('sha256').update('egress-token').digest('hex'), expires_at: '2099-01-01T00:00:00+07:00', revoked_at: '', created_at: '2026-09-01T00:00:00+07:00' })
    const { store, meter } = countingStore()
    const identity = await withApplicationStore(store, () => productSessionFromRequest(new Request('http://x.test/', { headers: { cookie: 'hab_session=egress-token' } })))
    report('auth per request', meter)
    expect(identity?.userId).toBe(account.user_id)
    for (const table of ['sessions', 'user_accounts', 'agency_profiles', 'provider_profiles']) expect(meter.scans[table] ?? 0, table).toBe(0)
    expect(DEMO_AGENCY).toBeDefined()
  })
})

describe('egress | chat poll (/messages every 10 s)', () => {
  beforeEach(() => json().reset())
  it('loading one Chat history does not read the whole chat_messages table', async () => {
    const { store, meter } = countingStore()
    const history = await withApplicationStore(store, () => getChatHistory(PROVIDER, PROVIDER_CHAT))
    report('chat history poll', meter)
    expect(history.message_history.length).toBeGreaterThan(0)
    expect(meter.scans.chat_messages ?? 0).toBe(0)
  })
})

describe('egress | page data (/explore, /villages, /provider, /agency bookings)', () => {
  const tables = (meter: { scans: Record<string, number> }) => Object.keys(meter.scans)
  beforeEach(() => { json().reset(); vi.stubEnv('HAB_READ_CACHE_SECONDS', '0') })
  afterEach(() => vi.unstubAllEnvs())

  it('the default Explore snapshot skips the unbounded session and interaction tables', async () => {
    const { store, meter } = countingStore()
    await withApplicationStore(store, () => loadExploreRuntime())
    report('loadExploreRuntime()', meter)
    expect(tables(meter)).not.toContain('explore_sessions')
    expect(tables(meter)).not.toContain('explore_interactions')
  })

  it('never copies password hashes into page data', async () => {
    const { store } = countingStore()
    const seed = await withApplicationStore(store, () => loadExploreRuntime())
    expect(seed.user_accounts.length).toBeGreaterThan(0)
    for (const row of seed.user_accounts) expect(row).not.toHaveProperty('password_hash')
  })

  it('/explore loads the catalog once: demoRuntime reuses the page snapshot', async () => {
    const { store, meter } = countingStore()
    await withApplicationStore(store, async () => {
      const seed = await loadExploreRuntime({ exploreSession: EXPLORE_SESSION, ranking: true })
      meter.reset()
      await demoRuntime(seed)
    })
    expect(meter.queries).toBe(0)
  })

  // Egress round 4: the runtime asks for the request's own session only (was every session and interaction).
  it('/explore still sees its own session and that session\'s interactions when the runtime asks for them', async () => {
    const seed = await loadExploreRuntime({ exploreSession: EXPLORE_SESSION, ranking: true })
    expect(seed.explore_sessions!.map(row => row.session_id)).toEqual([EXPLORE_SESSION])
    expect(seed.explore_interactions!.length).toBeGreaterThan(0)
    expect(seed.explore_interactions!.every(row => row.session_id === EXPLORE_SESSION)).toBe(true)
  })
})

describe('egress | scheduler flag', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); delete (globalThis as { __habBookingExpiryTimer?: unknown }).__habBookingExpiryTimer })

  it('scheduler decision: off on a dev machine, on only on Render production or with HAB_ENABLE_SCHEDULERS=1, disable always wins', async () => {
    const { schedulerDecision, schedulersEnabled } = await import('@/lib/scheduler-flag')
    expect(schedulerDecision({})).toMatchObject({ enabled: false })
    expect(schedulerDecision({ NODE_ENV: 'development' })).toMatchObject({ enabled: false })
    expect(schedulerDecision({ NODE_ENV: 'production' })).toMatchObject({ enabled: false }) // `next start` on a laptop
    expect(schedulerDecision({ RENDER: 'true' })).toMatchObject({ enabled: false }) // Render but not production
    expect(schedulerDecision({ NODE_ENV: 'production', RENDER: 'true' })).toMatchObject({ enabled: true })
    expect(schedulerDecision({ NODE_ENV: 'development', HAB_ENABLE_SCHEDULERS: '1' })).toMatchObject({ enabled: true })
    expect(schedulerDecision({ HAB_ENABLE_SCHEDULERS: '0' })).toMatchObject({ enabled: false })
    expect(schedulerDecision({ NODE_ENV: 'production', RENDER: 'true', HAB_DISABLE_SCHEDULERS: '1' })).toMatchObject({ enabled: false })
    expect(schedulerDecision({ HAB_ENABLE_SCHEDULERS: '1', HAB_DISABLE_SCHEDULERS: '1' })).toMatchObject({ enabled: false })
    expect(schedulersEnabled({ NODE_ENV: 'production', RENDER: 'true' })).toBe(true)
    expect(schedulersEnabled({})).toBe(false)
  })

  it('the reason names the switch that decided, never another env value', async () => {
    const { schedulerDecision } = await import('@/lib/scheduler-flag')
    expect(schedulerDecision({ HAB_DISABLE_SCHEDULERS: '1' }).reason).toBe('HAB_DISABLE_SCHEDULERS=1')
    expect(schedulerDecision({ HAB_ENABLE_SCHEDULERS: '1' }).reason).toBe('HAB_ENABLE_SCHEDULERS=1')
    expect(schedulerDecision({ NODE_ENV: 'production', RENDER: 'true' }).reason).toBe('NODE_ENV=production and RENDER=true')
    expect(schedulerDecision({ DATABASE_APP_URL: 'secret' }).reason).not.toContain('secret')
  })

  it('startExpiryTimer: dev default schedules nothing and logs why; Render production and the enable flag start one timer', async () => {
    const { startExpiryTimer } = await import('@/lib/booking/expire-holds')
    const spy = vi.spyOn(globalThis, 'setInterval')
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    expect(startExpiryTimer({ NODE_ENV: 'development' })).toBe(false)
    expect(startExpiryTimer({ NODE_ENV: 'development', HAB_DISABLE_SCHEDULERS: '1', HAB_ENABLE_SCHEDULERS: '1' })).toBe(false)
    expect(spy).not.toHaveBeenCalled()
    expect(info).toHaveBeenCalledTimes(2)
    expect(String(info.mock.calls[0][0])).toMatch(/scanner off/)
    expect(startExpiryTimer({ NODE_ENV: 'production', RENDER: 'true' })).toBe(true)
    expect(String(info.mock.calls[2][0])).toMatch(/scanner (on|started)/)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(startExpiryTimer({ NODE_ENV: 'development', HAB_ENABLE_SCHEDULERS: '1' })).toBe(false) // one timer per process
    clearInterval((globalThis as { __habBookingExpiryTimer?: ReturnType<typeof setInterval> }).__habBookingExpiryTimer)
  })

  it('HAB_ENABLE_SCHEDULERS=1 alone starts a timer', async () => {
    const { startExpiryTimer } = await import('@/lib/booking/expire-holds')
    const spy = vi.spyOn(globalThis, 'setInterval')
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    expect(startExpiryTimer({ NODE_ENV: 'development', HAB_ENABLE_SCHEDULERS: '1' })).toBe(true)
    expect(spy).toHaveBeenCalledTimes(1)
    clearInterval((globalThis as { __habBookingExpiryTimer?: ReturnType<typeof setInterval> }).__habBookingExpiryTimer)
  })
})

describe('egress | short-lived read cache', () => {
  beforeEach(async () => { json().reset(); (await import('@/lib/db/read-cache')).invalidateReadCache() })
  afterEach(() => vi.unstubAllEnvs())
  const catalog = ['experiences', 'villages', 'provider_operating_hours']

  it('reads catalog tables once per TTL, live tables every time, and a write drops the cached table', async () => {
    vi.stubEnv('HAB_READ_CACHE_SECONDS', '30')
    const { invalidateReadCache } = await import('@/lib/db/read-cache')
    const { store, meter } = countingStore()
    await withApplicationStore(store, async () => {
      await loadExploreRuntime()
      const first = { ...meter.scans }, firstBookings = meter.byTable.bookings ?? 0
      await loadExploreRuntime()
      for (const table of catalog) expect(meter.scans[table], table).toBe(first[table])
      // Egress round 4: bookings are still read on every load, but keyed (On hold / Booked), never as a whole-table scan.
      expect(firstBookings).toBeGreaterThan(0)
      expect(meter.byTable.bookings).toBe(2 * firstBookings)
      expect(meter.scans.bookings ?? 0).toBe(0)
      invalidateReadCache(['villages'])
      await loadExploreRuntime()
      expect(meter.scans.villages).toBe(first.villages! + 1)
      expect(meter.scans.experiences).toBe(first.experiences)
    })
  })

  it('HAB_READ_CACHE_SECONDS=0 (the test default) never caches', async () => {
    const { store, meter } = countingStore()
    await withApplicationStore(store, async () => { await loadExploreRuntime(); await loadExploreRuntime() })
    expect(meter.scans.villages).toBe(2)
  })

  it('callers get their own copy: editing a cached row does not leak into the next read', async () => {
    vi.stubEnv('HAB_READ_CACHE_SECONDS', '30')
    const one = await loadExploreRuntime(); one.villages[0].name = 'EDITED'
    expect((await loadExploreRuntime()).villages[0].name).not.toBe('EDITED')
  })
})

describe('egress | /explore page render (report + budget)', () => {
  beforeEach(async () => { json().reset(); (await import('@/lib/db/read-cache')).invalidateReadCache() })
  afterEach(() => vi.unstubAllEnvs())

  it('a warm render reads far fewer rows than a cold one, and a cold one fewer than the old double snapshot', async () => {
    vi.stubEnv('HAB_READ_CACHE_SECONDS', '30')
    const { store, meter } = countingStore()
    await withApplicationStore(store, async () => { const seed = await loadExploreRuntime({ exploreSession: EXPLORE_SESSION, ranking: true }); await demoRuntime(seed) })
    const cold = { rows: meter.rows, bytes: meter.bytes }
    meter.reset()
    await withApplicationStore(store, async () => { const seed = await loadExploreRuntime({ exploreSession: EXPLORE_SESSION, ranking: true }); await demoRuntime(seed) })
    report('/explore cold', { ...meter, rows: cold.rows, bytes: cold.bytes })
    report('/explore warm', meter)
    const OLD_ROWS_PER_RENDER = 2 * 211 // measured before the fix: two 16-table snapshots (see egress-audit.md)
    expect(cold.rows).toBeLessThan(OLD_ROWS_PER_RENDER)
    expect(meter.rows).toBeLessThan(cold.rows / 2)
  })
})

// Round 3: write paths read and lock only the rows (and lock keys) of their invariant, never a whole table.
describe('egress | write paths (no whole-table SELECT ... FOR UPDATE)', () => {
  beforeEach(() => json().reset())
  const WRITE_TABLES = ['bookings', 'booking_status_history', 'chat_sessions', 'chat_participants', 'chat_messages', 'user_accounts', 'sessions', 'audit_logs', 'notifications', 'account_status_history', 'provider_profiles', 'experiences']
  const noScans = (meter: { scans: Record<string, number>; legacy: number; lockKeys: string[] }) => {
    for (const table of WRITE_TABLES) expect(meter.scans[table] ?? 0, `whole-table read of ${table}`).toBe(0)
    expect(meter.legacy, 'legacy full-table path used').toBe(0)
    expect(meter.lockKeys.every(key => key.includes(':')), `bare table-name lock in ${meter.lockKeys}`).toBe(true)
  }
  const booking = (startAt: string) => ({
    experience_id: 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', agency_id: '02e568d8-d65e-54b1-a554-b411150d1dcb', start_at: startAt, duration: 60, group_size: 10,
    agreed_price: 2000000, booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
  })

  it('createBooking and changeBookingStatus lock provider / booking / pair and scan no table', async () => {
    const { createBooking } = await import('@/lib/booking/create-booking')
    const { changeBookingStatus } = await import('@/lib/booking/change-status')
    const { SEED_NOW } = await import('@/lib/booking/clock')
    const { PROVIDER } = await import('./iac-fixtures')
    const { store, meter } = countingStore()
    const created = await withApplicationStore(store, () => createBooking(PROVIDER, booking('2026-10-12T09:00:00+07:00'), { now: () => new Date(SEED_NOW) }))
    report('createBooking', meter)
    noScans(meter)
    expect(meter.lockKeys.some(key => key.startsWith('provider:'))).toBe(true)
    expect(meter.lockKeys.some(key => key.startsWith('pair:'))).toBe(true)
    meter.reset()
    await withApplicationStore(store, () => changeBookingStatus(PROVIDER, created.booking_id, { target_status: 'Booked' }, { now: () => new Date(SEED_NOW) }))
    report('changeBookingStatus', meter)
    noScans(meter)
    expect(meter.lockKeys).toContain(`booking:${created.booking_id}`)
  })

  it('sendMessage locks the pair and the Chat and reads only that Chat', async () => {
    const { sendMessage } = await import('@/lib/iac/chat-service')
    const { store, meter } = countingStore()
    await withApplicationStore(store, () => sendMessage(PROVIDER, PROVIDER_CHAT, 'egress write'))
    report('sendMessage', meter)
    noScans(meter)
    expect(meter.lockKeys).toContain(`chat:${PROVIDER_CHAT}`)
    expect(meter.lockKeys.some(key => key.startsWith('pair:'))).toBe(true)
  })

  it('the hold-expiry sweeper locks each Provider with a due hold and nothing else', async () => {
    const { store, meter } = countingStore()
    await withApplicationStore(store, () => expireDueHolds(new Date('2026-10-01T08:00:00+07:00')))
    report('expire one hold', meter)
    noScans(meter)
    expect(meter.lockKeys.filter(key => key.startsWith('provider:'))).toHaveLength(1)
  })

  it('disabling an account reads and locks that account, its sessions and its history only', async () => {
    const { accountAction } = await import('@/lib/auth/admin-accounts')
    const { sessionContextFor } = await import('@/lib/auth/session')
    const { DEMO_IDENTITIES } = await import('@/lib/auth/demo-session')
    const hdt = await sessionContextFor(DEMO_IDENTITIES.hdt)
    const { store, meter } = countingStore()
    await withApplicationStore(store, () => accountAction(hdt, AGENCY.userId!, 'disable', 'egress test'))
    report('accountAction disable', meter)
    for (const table of ['sessions', 'audit_logs', 'notifications', 'account_status_history']) expect(meter.scans[table] ?? 0, table).toBe(0)
    expect(meter.legacy).toBe(0)
    expect(meter.byTable.user_accounts ?? 0).toBeLessThanOrEqual(2) // the one account (target lookup + the locked row), not the table
  })

  it('a changed password touches that account and its live sessions only', async () => {
    const { changePassword } = await import('@/lib/auth/lifecycle')
    const { hashPassword } = await import('@/lib/auth/password')
    json().update('user_accounts', row => row.user_id === AGENCY.userId, { password_hash: await hashPassword('Old1!password') })
    const { store, meter } = countingStore()
    await withApplicationStore(store, () => changePassword(AGENCY, 'Old1!password', 'New1!password', 'New1!password'))
    report('changePassword', meter)
    for (const table of ['sessions', 'audit_logs', 'user_accounts']) expect(meter.scans[table] ?? 0, table).toBe(0)
    expect(meter.legacy).toBe(0)
  })

  it('the legacy table-name APIs stay marked in the meter (so this test would catch a regression)', async () => {
    const { store, meter } = countingStore()
    await withApplicationStore(store, async () => {
      const { demoRepository } = await import('@/lib/db/application-store')
      await demoRepository().atomic(['bookings'], async () => undefined)
    })
    expect(meter.legacy).toBe(1)
  })
})

describe('egress | workshop booking detail (/provider/[id]/bookings/[id], refreshed every 15 s)', () => {
  beforeEach(() => json().reset())
  const BOOKED = '4bf17b30-9819-5c47-b745-06be7171087b' // Booked, Provider 50f2c8fc…, Agency Tràng An

  it('reads the booking, its history, its agency and the people named in the history by key: no whole table', async () => {
    const React = (await import('react')).default
    ;(globalThis as { React?: typeof React }).React = React
    const { renderToStaticMarkup } = await import('react-dom/server')
    const Page = (await import('@/app/provider/[providerId]/bookings/[bookingId]/page')).default
    const { store, meter } = countingStore()
    const markup = await withApplicationStore(store, async () => renderToStaticMarkup(await Page({ params: { providerId: PROVIDER.providerId!, bookingId: BOOKED } })))
    report('workshop booking detail', meter)
    expect(markup).toContain('Công ty') // rendered, not the "only the owner" fallback
    expect(markup).not.toContain('Chỉ xưởng sở hữu')
    for (const table of ['bookings', 'experiences', 'agency_profiles', 'user_accounts', 'experience_discount_rules', 'booking_status_history']) expect(meter.scans[table] ?? 0, table).toBe(0)
    expect(meter.legacy).toBe(0)
    expect(meter.byTable.booking_status_history ?? 0).toBe(json().all('booking_status_history').filter(row => row.booking_id === BOOKED).length)
    expect(meter.byTable.user_accounts ?? 0).toBeLessThanOrEqual(4) // the people in the history and the agency contact, not the table
    expect(meter.byTable.experience_discount_rules ?? 0).toBeLessThanOrEqual(json().all('experience_discount_rules').filter(row => row.experience_id === 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69').length)
  }, 30_000) // dynamic import + render of the whole page takes ~8 s on a cold run, over the 5 s default
})

describe('egress | H11 "Thông tin thêm" and "Tên nghề" (no new query, no new scan)', () => {
  beforeEach(() => json().reset())
  const OWNER_PROVIDER = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
  const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
  const measure = async <T>(work: () => Promise<T>) => {
    json().reset()
    const { store, meter } = countingStore()
    await withApplicationStore(store, work)
    return { rows: meter.rows, queries: meter.queries, scans: { ...meter.scans }, atomic: meter.atomic, lockKeys: [...meter.lockKeys], legacy: meter.legacy, keyedWrites: meter.keyedWrites }
  }

  it('saving the workshop list costs the same queries, rows, locks and keyed writes as saving the old Đỗ xe text', async () => {
    const { updateProviderProfile } = await import('@/lib/prf/provider-service')
    const { providerSession, SEED_IDS } = await import('../prf/helpers/mockSession')
    const owner = providerSession(SEED_IDS.provider1Verified, SEED_IDS.provider1VerifiedUserId)
    const old = await measure(() => updateProviderProfile(OWNER_PROVIDER, owner, { parking_note: 'Bãi xe' }))
    const next = await measure(() => updateProviderProfile(OWNER_PROVIDER, owner, { extra_info: [{ label: 'Đỗ xe', value: 'Bãi xe' }, { label: 'Wifi', value: 'Có' }] }))
    report('save workshop extra_info', { ...next, bytes: 0 })
    expect(next).toEqual(old)
    expect(next.lockKeys.every(key => key.includes(':')), `bare table-name lock in ${next.lockKeys}`).toBe(true)
    expect(next.lockKeys).toContain(`provider:${OWNER_PROVIDER}`)
  })

  it('saving the experience list costs the same as saving the old Trẻ em text', async () => {
    const { updateExperience } = await import('@/lib/prf/experience-service')
    const { providerSession, SEED_IDS } = await import('../prf/helpers/mockSession')
    const owner = providerSession(SEED_IDS.provider1Verified, SEED_IDS.provider1VerifiedUserId)
    const old = await measure(() => updateExperience(EXPERIENCE, owner, { child_policy: 'Từ 6 tuổi' } as never))
    const next = await measure(() => updateExperience(EXPERIENCE, owner, { extra_info: [{ label: 'Trẻ em', value: 'Từ 6 tuổi' }] } as never))
    report('save experience extra_info', { ...next, bytes: 0 })
    expect(next).toEqual(old)
  })

  it('the AI candidate list carries both lists from rows it already reads: three tables, one scan each, nothing else', async () => {
    const { loadExperiences } = await import('@/lib/db/seed-loader')
    const { store, meter } = countingStore()
    const list = await withApplicationStore(store, () => loadExperiences())
    report('loadExperiences', meter)
    expect(Object.keys(meter.byTable).sort()).toEqual(['experiences', 'provider_profile_versions', 'provider_profiles'])
    for (const table of Object.keys(meter.byTable)) expect(meter.scans[table], table).toBe(1)
    expect(list.length).toBeGreaterThan(0)
  })
})

describe('egress | H15 "Câu hỏi thường gặp" (no new scan, no new lock)', () => {
  beforeEach(() => json().reset())
  const OWNER_PROVIDER = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
  const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
  const measure = async <T>(work: () => Promise<T>) => {
    json().reset()
    const { store, meter } = countingStore()
    await withApplicationStore(store, work)
    return { rows: meter.rows, queries: meter.queries, scans: { ...meter.scans }, atomic: meter.atomic, lockKeys: [...meter.lockKeys], legacy: meter.legacy, keyedWrites: meter.keyedWrites }
  }

  it('saving the workshop FAQ costs the same queries, rows, locks and keyed writes as saving the Thông tin thêm list', async () => {
    const { updateProviderProfile } = await import('@/lib/prf/provider-service')
    const { providerSession, SEED_IDS } = await import('../prf/helpers/mockSession')
    const owner = providerSession(SEED_IDS.provider1Verified, SEED_IDS.provider1VerifiedUserId)
    const old = await measure(() => updateProviderProfile(OWNER_PROVIDER, owner, { extra_info: [{ label: 'Wifi', value: 'Có' }] }))
    const next = await measure(() => updateProviderProfile(OWNER_PROVIDER, owner, { faq: [{ q: 'Có wifi không?', a: 'Có' }] } as never))
    report('save workshop faq', { ...next, bytes: 0 })
    expect(next).toEqual(old)
    expect(next.lockKeys).toContain(`provider:${OWNER_PROVIDER}`)
  })

  it('saving the experience FAQ costs the same as saving the Thông tin thêm list', async () => {
    const { updateExperience } = await import('@/lib/prf/experience-service')
    const { providerSession, SEED_IDS } = await import('../prf/helpers/mockSession')
    const owner = providerSession(SEED_IDS.provider1Verified, SEED_IDS.provider1VerifiedUserId)
    const old = await measure(() => updateExperience(EXPERIENCE, owner, { extra_info: [{ label: 'Trẻ em', value: 'Từ 6 tuổi' }] } as never))
    const next = await measure(() => updateExperience(EXPERIENCE, owner, { faq: [{ q: 'Mưa thì sao?', a: 'Vẫn diễn ra' }] } as never))
    report('save experience faq', { ...next, bytes: 0 })
    expect(next).toEqual(old)
  })

  it('opening the experience form adds only keyed reads (its workshop and village), never a scan of provider_profiles or villages', async () => {
    const { getExperienceById } = await import('@/lib/prf/experience-service')
    const { store, meter } = countingStore()
    await withApplicationStore(store, () => getExperienceById(EXPERIENCE))
    report('getExperienceById', meter)
    expect(meter.scans.provider_profiles ?? 0).toBe(0)
    expect(meter.scans.villages ?? 0).toBe(0)
  })

  it('the public pages read no extra table: faq rides in the provider_profiles and experiences rows the page already loads', async () => {
    const { loadExploreRuntime } = await import('@/lib/explore/seed-repository')
    const base = countingStore()
    await withApplicationStore(base.store, () => loadExploreRuntime())
    const { updateProviderProfile } = await import('@/lib/prf/provider-service')
    const { providerSession, SEED_IDS } = await import('../prf/helpers/mockSession')
    await updateProviderProfile(OWNER_PROVIDER, providerSession(SEED_IDS.provider1Verified, SEED_IDS.provider1VerifiedUserId), { faq: [{ q: 'Có wifi không?', a: 'Có' }] } as never)
    const after = countingStore()
    await withApplicationStore(after.store, () => loadExploreRuntime())
    expect(after.meter.queries).toBe(base.meter.queries)
    expect(Object.keys(after.meter.byTable).sort()).toEqual(Object.keys(base.meter.byTable).sort())
  })
})
