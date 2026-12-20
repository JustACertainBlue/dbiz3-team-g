import { appendFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, it } from 'vitest'
import { withApplicationStore } from '@/lib/db/application-store'
import { invalidateReadCache, readCacheTtlMs } from '@/lib/db/read-cache'
import { localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { meterPool, type ReadStat } from '../helpers/pg-meter'
import { installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'
import { EGRESS7_GENERATE, egress7AccountEmail } from '../helpers/egress7-data'

// Egress round 7 read meter: rows and bytes that (1) the registration status told at login, (2) one AI matching turn
// (POST /api/ait/sessions/[id]/messages, fake model) and (3) opening /account (GET /api/auth/account + the avatar) pull from
// PostgreSQL. Opt-in, on a throw-away LOCAL database that this file reseeds and fills with generated rows (no production data):
//   HAB_MEASURE=1 HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_egress7 npx vitest run tests/postgres-local/egress7-reads.test.ts
// HAB_MEASURE_OUT=<file> appends one JSON line per scenario. The same file runs before and after round 7.
const enabled = localPgEnabled() && process.env.HAB_MEASURE === '1'
const agencyCookie = { cookie: 'hab_demo_account=agency' }

describe.skipIf(!enabled)('egress round 7 read meter | generated accounts, registrations and AI sessions on a local database', () => {
  let pg: LocalPg, stat: { start(): void; stop(): ReadStat }
  const results: Record<string, ReadStat> = {}
  const measure = async (label: string, work: () => Promise<unknown>) => {
    invalidateReadCache()
    await withApplicationStore(pg.store, async () => { await work() }) // warm the in-process read cache, as a running server has it
    stat.start()
    await withApplicationStore(pg.store, async () => { await work() })
    results[label] = stat.stop()
    if (process.env.HAB_MEASURE_OUT) appendFileSync(process.env.HAB_MEASURE_OUT, JSON.stringify({ label, ...results[label] }) + '\n')
  }

  beforeAll(async () => {
    process.env.HAB_READ_CACHE_SECONDS = String(readCacheTtlMs({ NODE_ENV: 'production' }) / 1000)
    pg = openLocalPg(6)
    await pg.reseed()
    await pg.pool.query(EGRESS7_GENERATE)
    stat = meterPool(pg.pool)
  })
  afterAll(async () => {
    restoreRealClients()
    console.log(JSON.stringify(Object.fromEntries(Object.entries(results).map(([label, value]) => [label, { rows: value.rows, bytes: value.bytes, queries: value.queries }])), null, 2))
    await pg?.close()
  })

  it('registration status at login, one AI turn, opening /account', async () => {
    const counts = (await pg.pool.query(`SELECT (SELECT count(*) FROM public.user_accounts)::int AS accounts, (SELECT count(*) FROM public.agency_registration_requests)::int AS requests,
      (SELECT count(*) FROM public.agency_review_records)::int AS reviews, (SELECT count(*) FROM public.matching_sessions)::int AS matching_sessions`)).rows[0]
    console.log('generated', JSON.stringify(counts))

    const { registrationStatusForLogin } = await import('@/lib/auth/registration-status')
    await measure('registration-status', async () => {
      const status = await registrationStatusForLogin(egress7AccountEmail(6).toUpperCase())
      if (status?.status !== 'revise') throw new Error(`unexpected registration status ${JSON.stringify(status)}`)
    })

    installFakeModel({ conversational_reply: 'Mình đã ghi nhận yêu cầu của đoàn.' })
    const sessions = await import('@/app/api/ait/sessions/route')
    const messages = await import('@/app/api/ait/sessions/[id]/messages/route')
    const created = await withApplicationStore(pg.store, async () => (await (await sessions.POST(new Request('http://localhost/api/ait/sessions', { method: 'POST', headers: { ...agencyCookie, 'content-type': 'application/json' }, body: '{}' }))).json()) as { session_id: string })
    let turn = 0
    await measure('ait-turn', async () => {
      turn += 1
      const response = await messages.POST(new Request(`http://localhost/api/ait/sessions/${created.session_id}/messages`, {
        method: 'POST', headers: { ...agencyCookie, 'content-type': 'application/json' }, body: JSON.stringify({ text: `Đoàn ${10 + turn} khách muốn làm gốm ở Bát Tràng` }),
      }) as never, { params: { id: created.session_id } } as never)
      if (response.status !== 201) throw new Error(`messages ${response.status} ${await response.text()}`)
      await response.text()
    })

    const account = await import('@/app/api/auth/account/route')
    const avatar = await import('@/app/api/auth/account/avatar/route')
    await measure('account-open', async () => {
      const view = await account.GET(new Request('http://localhost/api/auth/account', { headers: agencyCookie }))
      if (view.status !== 200) throw new Error(`/api/auth/account ${view.status}`)
      await view.json()
      await avatar.GET(new Request('http://localhost/api/auth/account/avatar', { headers: agencyCookie }))
    })
  }, 180_000)
})
