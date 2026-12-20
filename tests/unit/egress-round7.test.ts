import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { demoRepository, withApplicationStore, type ApplicationStore } from '@/lib/db/application-store'
import { invalidateReadCache } from '@/lib/db/read-cache'
import { matchesScope, type RowScope } from '@/lib/db/scope'
import type { DemoRow } from '@/lib/demo/types'
import { sessionContextFor, type SessionContext } from '@/lib/auth/session'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { countingStore } from '../helpers/counting-store'
import { oldGetMatchingSession, oldLoadConversationState, oldOwnAccount, oldRegistrationStatusForLogin } from '../helpers/egress7-oracle'
;(globalThis as { React?: typeof React }).React = React

// Egress round 7: keyed reads instead of find() (= SELECT * of the whole table, then a JS filter) for
//   P1  the registration status told at login (user_accounts by lower(email), its request, its review records);
//   P2  matching_sessions in every AI matching turn (getMatchingSession, addMessage, loadConversationState);
//   P3  every user_accounts read by user_id outside product-session.ts, and the other five lookups of ownAccount.
// Results are compared with verbatim copies of main 6d7da537 (tests/helpers/egress7-oracle.ts) or, for the larger services,
// with the same code run on a store whose keyed read returns whole rows the old way; reads are counted with the counting store.
let viewer: SessionContext
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => undefined, set: () => {} }), headers: () => new Headers() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }), usePathname: () => '/admin', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))
vi.mock('@/lib/auth/server-session', () => ({ currentServerSession: async () => viewer }))

const registration = await import('@/lib/auth/registration-status')
const matching = await import('@/lib/matching/session-service')
const conversation = await import('@/lib/ai/conversation-store')
const account = await import('@/lib/auth/account-service')
const agencyService = await import('@/lib/prf/agency-service')
const providerService = await import('@/lib/prf/provider-service')
const agencyReview = await import('@/lib/auth/agency-review')

const id = (text: string) => { const h = createHash('md5').update(text).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}` }
const email = (i: number) => `u7.Agency${i}@Example.invalid`
const STATUS = ['Approved', 'Pending Approval', 'Rejected', 'Approved', 'Disabled']

/** 40 Tour Agency accounts in five statuses; a registration request (with one review per submitted version) for each Pending
 *  Approval / Rejected one; 30 AI sessions of another company (some closed, one with a broken conversation_context). */
function enrich() {
  const hdt = DEMO_IDENTITIES.hdt.userId!
  for (let i = 1; i <= 40; i++) {
    const userId = id(`u7-acct-${i}`), status = STATUS[i % 5], created = new Date(Date.UTC(2026, 5, 1, i)).toISOString()
    json().insert('user_accounts', { user_id: userId, email: email(i), password_hash: `$2b$10$${'h'.repeat(53)}`, role_code: 'Tour_Agency', admin_type: '', account_status: status, full_name: `Người ${i}`, title: 'Điều hành', phone: `09${String(10000000 + i)}`, avatar_file_id: '', must_change_password: 'false', password_changed_at: '', last_login: '', created_at: created, updated_at: created })
    if (status !== 'Pending Approval' && status !== 'Rejected') continue
    const requestId = id(`u7-req-${i}`), versionNo = 1 + (i % 3)
    const current = status === 'Rejected' ? 'Rejected' : i % 3 === 0 ? 'Request More Information' : 'Pending Approval'
    json().insert('agency_registration_requests', { registration_request_id: requestId, email: email(i), pending_password_hash: '', current_status: current, agency_user_id: userId, current_version_no: String(versionNo), created_at: created, updated_at: created })
    for (let v = 1; v <= versionNo; v++) {
      if (v === versionNo && status !== 'Rejected' && i % 4 !== 0) continue // some current versions not decided yet
      const decision = v < versionNo ? 'Request More Information' : status === 'Rejected' ? 'Reject' : 'Request More Information'
      json().insert('agency_review_records', { review_id: id(`u7-rev-${i}-${v}`), registration_request_id: requestId, registration_version_no: String(v), major_change_id: '', hdt_user_id: hdt, decision, comments: `Nhận xét ${v} của ${i}`, decided_at: new Date(Date.UTC(2026, 5, 2 + v, i)).toISOString() })
    }
  }
  const other = json().all('agency_profiles').find(row => row.agency_id !== DEMO_IDENTITIES.agency.agencyId)!.agency_id
  for (let s = 1; s <= 30; s++) {
    const started = new Date(Date.UTC(2026, 6, 1, s)).toISOString()
    json().insert('matching_sessions', { matching_session_id: id(`u7-ms-${s}`), agency_id: s % 2 ? other : DEMO_IDENTITIES.agency.agencyId!, conversation_context: s === 7 ? '{broken' : JSON.stringify({ notes: 'x'.repeat(400), turn: s }), started_at: started, last_activity_at: started, status: s % 9 === 0 ? 'closed' : 'active' })
  }
}

const metered = async <T>(work: () => Promise<T>) => { const { store, meter } = countingStore(); const result = await withApplicationStore(store, work); return { result, meter } }
const settle = async <T>(work: () => Promise<T>) => { try { return { ok: await work() } } catch (error) { return { error: String((error as Error).message) } } }

/** The way 6d7da537 read: a keyed read answered with the WHOLE matching row (no column list), found with a JS scan. */
function legacyKeyedStore(): ApplicationStore {
  const inner = demoRepository() as ApplicationStore & Record<string, any>
  return { ...inner, findBy: async (name: string, where: RowScope) => (await inner.all(name)).find(row => matchesScope(row, where)) } as ApplicationStore
}

/** Records every read of user_accounts made outside the session code (auth/session.ts, product-session.ts), with its columns. */
function accountReadSpy() {
  const inner = demoRepository() as ApplicationStore & Record<string, any>
  const reads: Array<{ method: string; columns: readonly string[] | 'all' }> = []
  const outsideSession = () => !/auth\/(session|product-session)\.ts/.test(new Error().stack ?? '')
  const note = (method: string, name: unknown, columns?: readonly string[]) => { if (name === 'user_accounts' && outsideSession()) reads.push({ method, columns: columns ?? 'all' }) }
  const store: Record<string, unknown> = { ...inner }
  for (const method of ['all', 'find', 'where', 'project'] as const) store[method] = async (name: string, ...rest: any[]) => { note(method, name, method === 'project' ? rest[0] as string[] : undefined); return (inner[method] as (...a: any[]) => Promise<unknown>)(name, ...rest) }
  store.select = async (name: string, query: { columns?: readonly string[] }) => { note('select', name, query.columns); return inner.select!(name, query) }
  store.findBy = async (name: string, where: RowScope, columns?: readonly string[]) => { note('findBy', name, columns); return inner.findBy!(name, where, columns) }
  store.snapshot = async (names: readonly string[]) => { for (const name of names) note('snapshot', name); return inner.snapshot(names) }
  store.transaction = async (spec: any, work: any) => { for (const name of Array.isArray(spec) ? spec : Object.keys(spec.tables)) note('transaction', name, Array.isArray(spec) ? undefined : spec.tables[name].columns); return inner.transaction(spec, work) }
  return { store: store as unknown as ApplicationStore, reads }
}

let agency: SessionContext, provider: SessionContext, ubnd: SessionContext, hdt: SessionContext, guest: SessionContext
beforeAll(async () => {
  agency = await sessionContextFor(DEMO_IDENTITIES.agency)
  provider = await sessionContextFor(DEMO_IDENTITIES.provider)
  ubnd = await sessionContextFor(DEMO_IDENTITIES.ubnd)
  hdt = await sessionContextFor(DEMO_IDENTITIES.hdt)
  guest = await sessionContextFor(DEMO_IDENTITIES.guest)
})
beforeEach(() => { json().reset(); enrich(); invalidateReadCache() })

const emails = () => [
  ...Array.from({ length: 40 }, (_, n) => email(n + 1)), email(6).toUpperCase(), `  ${email(7).toLowerCase()}  `, 'nobody@example.invalid', '',
  ...json().all('user_accounts').filter(row => !row.email.startsWith('u7.')).map(row => row.email),
]
const sessionIds = () => [...json().all('matching_sessions').map(row => row.matching_session_id), id('u7-unknown'), 'not-a-uuid', '']

describe('egress round 7 | P1 registration status at login', () => {
  it('gives the same answer as 6d7da537 for every account, case and spacing, an unknown and an empty email', async () => {
    const statuses = new Set<string>()
    for (const value of emails()) {
      const now = await registration.registrationStatusForLogin(value)
      expect(now, value).toEqual(await oldRegistrationStatusForLogin(value))
      statuses.add(now?.status ?? 'null')
    }
    expect([...statuses].sort()).toEqual(['null', 'pending', 'rejected', 'revise']) // every branch was exercised
  })

  it('reads one account (three columns), its own request and only the review records of its current version', async () => {
    const { result, meter } = await metered(() => registration.registrationStatusForLogin(email(6).toUpperCase()))
    expect(result?.status).toBe('revise')
    expect(meter.scans).toEqual({})
    expect(meter.byTable.user_accounts).toBe(1)
    expect(meter.byTable.agency_registration_requests).toBe(1)
    expect(meter.byTable.agency_review_records ?? 0).toBeLessThanOrEqual(1)
    const empty = await metered(() => registration.registrationStatusForLogin(''))
    expect(empty.result).toBeNull()
    expect(empty.meter.queries).toBe(0)
  })

  it('never reads password_hash', async () => {
    const { store, reads } = accountReadSpy()
    for (const value of emails()) await withApplicationStore(store, () => registration.registrationStatusForLogin(value))
    expect(reads.length).toBeGreaterThan(0)
    for (const read of reads) { expect(read.columns, JSON.stringify(read)).not.toBe('all'); expect(read.columns).not.toContain('password_hash') }
  })
})

describe('egress round 7 | P2 matching_sessions in every AI turn', () => {
  it('getMatchingSession and loadConversationState match 6d7da537 for every session, an unknown, a malformed and an empty id', async () => {
    for (const sessionId of sessionIds()) {
      expect(await matching.getMatchingSession(sessionId), sessionId).toEqual(await oldGetMatchingSession(sessionId))
      expect(await conversation.loadConversationState(sessionId), sessionId).toEqual(await oldLoadConversationState(sessionId))
    }
  })

  it('addMessage adds the message to a known session and refuses an unknown one with the same error', async () => {
    const known = id('u7-ms-2')
    const added = await matching.addMessage(known, 'Agency', 'Đoàn 20 khách')
    expect(json().all('matching_messages').some(row => row.message_id === added.message_id && row.matching_session_id === known)).toBe(true)
    for (const bad of [id('u7-unknown'), 'not-a-uuid']) expect(await settle(() => matching.addMessage(bad, 'Agency', 'x'))).toEqual({ error: 'Matching session not found' })
  })

  it('reads one session row each, never the whole table; getMatchingSession leaves conversation_context out', async () => {
    const sessionId = id('u7-ms-4')
    for (const work of [() => matching.getMatchingSession(sessionId), () => conversation.loadConversationState(sessionId), () => matching.addMessage(sessionId, 'Agency', 'Xin chào')] as Array<() => Promise<unknown>>) {
      const { meter } = await metered(work)
      expect(meter.scans).toEqual({})
      expect(meter.byTable.matching_sessions).toBe(1)
    }
    const { store, reads } = (() => {
      const inner = demoRepository() as ApplicationStore & Record<string, any>
      const seen: Array<readonly string[] | 'all'> = []
      return { store: { ...inner, findBy: async (name: string, where: RowScope, columns?: readonly string[]) => { if (name === 'matching_sessions') seen.push(columns ?? 'all'); return inner.findBy!(name, where, columns) } } as ApplicationStore, reads: seen }
    })()
    await withApplicationStore(store, () => matching.getMatchingSession(sessionId))
    expect(reads).toHaveLength(1)
    expect(reads[0]).not.toBe('all')
    expect(reads[0]).not.toContain('conversation_context')
  })
})

describe('egress round 7 | P3 accounts by user_id and the other lookups of ownAccount', () => {
  it('ownAccount matches 6d7da537 for an agency, a workshop, UBND and HDT', async () => {
    for (const session of [agency, provider, ubnd, hdt]) expect(await account.ownAccount(session)).toEqual(await oldOwnAccount(session))
    expect(await settle(() => account.ownAccount(guest))).toEqual(await settle(() => oldOwnAccount(guest)))
  })

  it('ownAccount reads one row of each table it needs, never a whole table', async () => {
    for (const session of [agency, provider, ubnd, hdt]) {
      const { meter } = await metered(() => account.ownAccount(session))
      expect(meter.scans, String(session.role)).toEqual({})
      for (const [table, rows] of Object.entries(meter.byTable)) expect(rows, table).toBeLessThanOrEqual(1)
    }
  })

  it('agency profile, its update answer, the public workshop profile and the admin workshop page give the same result as whole rows', async () => {
    const legacy = legacyKeyedStore()
    const agencyId = DEMO_IDENTITIES.agency.agencyId!
    const readProfile = () => agencyService.getAgencyProfile(agencyId, agency)
    expect(await readProfile()).toEqual(await withApplicationStore(legacy, readProfile))
    const update = () => agencyService.updateAgencyProfile(agencyId, agency, { team_size: 12 })
    const now = await settle(update)
    json().reset(); enrich()
    expect(now).toEqual(await withApplicationStore(legacy, () => settle(update)))
    const providers = json().all('provider_profiles').map(row => row.provider_id)
    // a workshop whose account is no longer Active must disappear from the public profile, as before
    const disabled = json().all('provider_profiles')[0]
    json().update('user_accounts', row => row.user_id === disabled.user_id, { account_status: 'Disabled' })
    for (const providerId of providers) {
      const read = () => settle(() => providerService.getProviderProfile(providerId, guest))
      expect(await read(), providerId).toEqual(await withApplicationStore(legacy, read))
    }
    expect(await providerService.getProviderProfile(disabled.provider_id, guest)).toBeNull()
    const { default: AdminProviderDetail } = await import('@/app/admin/providers/[id]/page')
    viewer = hdt
    for (const providerId of providers.slice(0, 4)) {
      const render = async () => renderToStaticMarkup(await AdminProviderDetail({ params: { id: providerId } }))
      const html = await render()
      expect(html).toContain('Thông tin tài khoản')
      expect(html).toEqual(await withApplicationStore(legacy, render))
    }
  })

  it('the HDT agency review list shows the same account fields as whole rows, and reads accounts by key', async () => {
    const legacy = legacyKeyedStore()
    const now = await agencyReview.agencyReviews(hdt)
    expect(now.some(item => item.account)).toBe(true)
    expect(now).toEqual(await withApplicationStore(legacy, () => agencyReview.agencyReviews(hdt)))
    const { meter } = await metered(() => agencyReview.agencyReviews(hdt))
    expect(meter.scans.user_accounts).toBeUndefined()
  })

  it('the avatar route reads one account column; agency and workshop services read one account row by key', async () => {
    const { GET } = await import('@/app/api/auth/account/avatar/route')
    const avatar = await metered(() => GET(new Request('http://localhost/api/auth/account/avatar', { headers: { cookie: 'hab_demo_account=agency' } })))
    expect(avatar.meter.scans.user_accounts).toBeUndefined()
    const profile = await metered(() => agencyService.getAgencyProfile(DEMO_IDENTITIES.agency.agencyId!, agency))
    expect(profile.meter.scans.user_accounts).toBeUndefined()
    const workshop = json().all('provider_profiles').find(row => row.verification_status === 'Verified')!
    const publicProfile = await metered(() => providerService.getProviderProfile(workshop.provider_id, guest))
    expect(publicProfile.meter.scans.user_accounts).toBeUndefined()
  })

  it('never reads password_hash outside the session code', async () => {
    const { store, reads } = accountReadSpy()
    await withApplicationStore(store, async () => {
      for (const session of [agency, provider, ubnd, hdt]) await account.ownAccount(session)
      await agencyService.getAgencyProfile(DEMO_IDENTITIES.agency.agencyId!, agency)
      for (const row of json().all('provider_profiles')) await settle(() => providerService.getProviderProfile(row.provider_id, guest))
      const { GET } = await import('@/app/api/auth/account/avatar/route')
      await GET(new Request('http://localhost/api/auth/account/avatar', { headers: { cookie: 'hab_demo_account=agency' } }))
      const { default: AdminProviderDetail } = await import('@/app/admin/providers/[id]/page')
      viewer = hdt
      renderToStaticMarkup(await AdminProviderDetail({ params: { id: json().all('provider_profiles')[0].provider_id } }))
      await agencyService.updateAgencyProfile(DEMO_IDENTITIES.agency.agencyId!, agency, { team_size: 12 })
      await agencyReview.agencyReviews(hdt)
    })
    expect(reads.length).toBeGreaterThan(0)
    for (const read of reads) { expect(read.columns, JSON.stringify(read)).not.toBe('all'); expect(read.columns).not.toContain('password_hash') }
  })
})

describe('egress round 7 | findBy on the fixture store', () => {
  it('returns the first matching row with only the asked columns, undefined for no match or an empty value, without a query', async () => {
    const store = demoRepository() as ApplicationStore
    const row = json().all('user_accounts')[0]
    expect(await store.findBy!('user_accounts', { user_id: row.user_id }, ['email', 'account_status'])).toEqual({ email: row.email, account_status: row.account_status })
    expect(await store.findBy!('user_accounts', { 'lower(email)': row.email.toLowerCase() })).toEqual(row)
    expect(await store.findBy!('user_accounts', { user_id: id('nobody') })).toBeUndefined()
    const { meter, result } = await metered(() => (demoRepository() as ApplicationStore).findBy!('user_accounts', { user_id: '' }, ['email']))
    expect(result).toBeUndefined()
    expect(meter.queries).toBe(0)
  })
})

describe('egress round 7 | PostgreSQL statement and read metric of findBy', () => {
  const fakeDatabase = (tables: Record<string, string[]>, answer: (sql: string) => Record<string, unknown>[] | Error) => {
    const sqls: Array<{ sql: string; values?: unknown[] }> = []
    const meta = { rows: Object.entries(tables).map(([name, columns]) => ({ schema: 'public', name, columns: columns.map(column => ({ name: column, nullable: true })), keys: [columns[0]] })), rowCount: 1 }
    const database = {
      query: async (sql: string, values?: unknown[]) => { if (sql.includes('pg_class')) return meta; sqls.push({ sql, values }); const rows = answer(sql); if (rows instanceof Error) throw rows; return { rows, rowCount: rows.length } },
      transaction: async () => { throw new Error('no') }, close: async () => {},
    }
    return { database, sqls }
  }

  it('WHERE on the scope, ORDER BY the primary key, LIMIT 1, only the asked columns; counted as op="find_by"', async () => {
    const { AsyncPostgresStore } = await import('@/lib/db/async-store')
    const { getMetrics, resetMetricsForTests } = await import('@/lib/observability/metrics')
    resetMetricsForTests()
    const { database, sqls } = fakeDatabase({ user_accounts: ['user_id', 'email', 'password_hash', 'role_code', 'account_status'] }, () => [{ user_id: 'u1', role_code: 'Tour_Agency', account_status: 'Rejected' }])
    const store = new AsyncPostgresStore(database as never) as unknown as Required<ApplicationStore>
    expect(await store.findBy('user_accounts', { 'lower(email)': 'a@b.invalid' }, ['user_id', 'role_code', 'account_status'])).toEqual({ user_id: 'u1', role_code: 'Tour_Agency', account_status: 'Rejected' })
    expect(sqls).toHaveLength(1)
    expect(sqls[0].sql).toBe('SELECT "user_id","role_code","account_status" FROM "public"."user_accounts" WHERE lower("email")=ANY($1) ORDER BY "user_id" LIMIT 1')
    expect(sqls[0].values).toEqual([['a@b.invalid']])
    expect(sqls[0].sql).not.toMatch(/password_hash|\*/)
    expect(await getMetrics().registry.metrics()).toMatch(/db_rows_read_total\{table="user_accounts",op="find_by"\} 1/)
  })

  it('an empty value runs no query; a malformed uuid (22P02) answers undefined; an unknown column is refused', async () => {
    const { AsyncPostgresStore } = await import('@/lib/db/async-store')
    const { database, sqls } = fakeDatabase({ matching_sessions: ['matching_session_id', 'agency_id', 'conversation_context'] }, () => Object.assign(new Error('invalid input syntax for type uuid'), { code: '22P02' }))
    const store = new AsyncPostgresStore(database as never) as unknown as Required<ApplicationStore>
    expect(await store.findBy('matching_sessions', { matching_session_id: '' })).toBeUndefined()
    expect(sqls).toHaveLength(0)
    expect(await store.findBy('matching_sessions', { matching_session_id: 'not-a-uuid' }, ['agency_id'])).toBeUndefined()
    expect(sqls).toHaveLength(1)
    await expect(store.findBy('matching_sessions', { matching_session_id: 'x' }, ['nope'])).rejects.toThrow(/Unmapped persisted field/)
  })
})

describe('egress round 7 | source scan', () => {
  const root = process.cwd()
  const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => { const full = path.join(dir, name); return statSync(full).isDirectory() ? walk(full) : [full] })
  const files = walk(path.join(root, 'src')).filter(file => /\.(ts|tsx)$/.test(file)).map(file => ({ file: path.relative(root, file).split(path.sep).join('/'), text: readFileSync(file, 'utf8') }))

  it('no find() of user_accounts or matching_sessions is left in src/', () => {
    const hits = files.flatMap(({ file, text }) => [...text.matchAll(/\.find\(\s*['"](user_accounts|matching_sessions)['"]/g)].map(match => `${file}: ${match[1]}`))
    expect(hits).toEqual([])
  })

  it('ownAccount and the registration status use no find() or all() at all', () => {
    for (const file of ['src/lib/auth/account-service.ts', 'src/lib/auth/registration-status.ts']) {
      const text = files.find(entry => entry.file === file)!.text
      expect(text, file).not.toMatch(/\.(find|all)\(\s*['"]/)
    }
  })

  it('password_hash is read only by product-session.ts among the files this round touched', () => {
    const touched = ['src/lib/auth/account-service.ts', 'src/lib/auth/registration-status.ts', 'src/app/api/auth/account/avatar/route.ts', 'src/lib/prf/agency-service.ts', 'src/lib/prf/provider-service.ts', 'src/app/admin/providers/[id]/page.tsx', 'src/lib/matching/session-service.ts', 'src/lib/ai/conversation-store.ts', 'src/lib/auth/agency-review.ts']
    for (const file of touched) expect(files.find(entry => entry.file === file)!.text, file).not.toContain('password_hash')
  })
})

void (null as unknown as DemoRow)
