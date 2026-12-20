import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { withApplicationStore } from '@/lib/db/application-store'
import { invalidateReadCache } from '@/lib/db/read-cache'
import { sessionContextFor, type SessionContext } from '@/lib/auth/session'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { EGRESS7_GENERATE, egress7AccountEmail } from '../helpers/egress7-data'
import { oldGetMatchingSession, oldLoadConversationState, oldOwnAccount, oldRegistrationStatusForLogin } from '../helpers/egress7-oracle'

// Egress round 7 on PostgreSQL: the keyed reads (findBy) give the same answers as main 6d7da537 on the seed plus generated
// accounts, registrations and AI sessions, and no statement of the registration status or ownAccount selects password_hash.
// Runs inside npm run test:postgres:local (HAB_LOCAL_PG_URL, a throw-away local database).
describe.skipIf(!localPgEnabled())('egress round 7 | findBy answers like 6d7da537 on PostgreSQL', () => {
  let pg: LocalPg
  let sessions: SessionContext[]
  const run = <T>(work: () => Promise<T>) => withApplicationStore(pg.store, work)

  beforeAll(async () => {
    pg = openLocalPg(4)
    await pg.reseed()
    await pg.pool.query(EGRESS7_GENERATE)
    invalidateReadCache()
    sessions = await run(() => Promise.all([DEMO_IDENTITIES.agency, DEMO_IDENTITIES.provider, DEMO_IDENTITIES.ubnd, DEMO_IDENTITIES.hdt].map(identity => sessionContextFor(identity))))
  }, 120_000)
  afterAll(async () => { await pg?.close() })

  it('registration status for every generated account (mixed case, spaces), seed accounts, unknown and empty emails', async () => {
    const { registrationStatusForLogin } = await import('@/lib/auth/registration-status')
    const seed = (await pg.pool.query('SELECT email FROM public.user_accounts WHERE email NOT ILIKE $1', ['e7.%'])).rows.map(row => row.email as string)
    const emails = [...Array.from({ length: 300 }, (_, n) => egress7AccountEmail(n + 1)), egress7AccountEmail(6).toLowerCase(), `  ${egress7AccountEmail(7).toUpperCase()} `, 'nobody@example.invalid', '', ...seed]
    const seen = new Set<string>()
    for (const email of emails) {
      const now = await run(() => registrationStatusForLogin(email))
      expect(now, email).toEqual(await run(() => oldRegistrationStatusForLogin(email)))
      seen.add(now?.status ?? 'null')
    }
    expect([...seen].sort()).toEqual(['null', 'pending', 'rejected', 'revise'])
  }, 120_000)

  it('getMatchingSession and loadConversationState for 200 sessions, an unknown, a malformed and an empty id', async () => {
    const { getMatchingSession } = await import('@/lib/matching/session-service')
    const { loadConversationState } = await import('@/lib/ai/conversation-store')
    const ids = (await pg.pool.query('SELECT matching_session_id FROM public.matching_sessions ORDER BY started_at DESC LIMIT 200')).rows.map(row => row.matching_session_id as string)
    for (const id of [...ids, '00000000-0000-4000-8000-000000000000', 'not-a-uuid', '']) {
      expect(await run(() => getMatchingSession(id)), id).toEqual(await run(() => oldGetMatchingSession(id)))
      expect(await run(() => loadConversationState(id)), id).toEqual(await run(() => oldLoadConversationState(id)))
    }
  }, 120_000)

  it('ownAccount for an agency, a workshop, UBND and HDT; no statement of it or of the registration status selects password_hash', async () => {
    const { ownAccount } = await import('@/lib/auth/account-service')
    const { registrationStatusForLogin } = await import('@/lib/auth/registration-status')
    for (const session of sessions) expect(await run(() => ownAccount(session))).toEqual(await run(() => oldOwnAccount(session)))
    const statements: string[] = []
    const original = pg.pool.query.bind(pg.pool)
    ;(pg.pool as unknown as { query: (...args: unknown[]) => unknown }).query = (...args: unknown[]) => { statements.push(String(args[0])); return (original as (...a: unknown[]) => unknown)(...args) }
    try {
      for (const session of sessions) await run(() => ownAccount(session))
      for (const n of [1, 2, 6, 7, 11]) await run(() => registrationStatusForLogin(egress7AccountEmail(n)))
    } finally { (pg.pool as unknown as { query: unknown }).query = original }
    const accountReads = statements.filter(sql => /FROM "public"\."user_accounts"/.test(sql))
    expect(accountReads.length).toBeGreaterThan(0)
    for (const sql of accountReads) { expect(sql).not.toMatch(/password_hash/); expect(sql).not.toMatch(/SELECT \*/) }
  }, 120_000)
})
