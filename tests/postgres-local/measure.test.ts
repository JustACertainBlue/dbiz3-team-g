import { appendFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Pool } from 'pg'
import { createDbClient } from '@/lib/db/client'
import { AsyncPostgresStore } from '@/lib/db/async-store'
import { localPgEnabled, LOCAL_PG_URL } from '../helpers/local-pg'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'csv-parse/sync'
import { withApplicationStore } from '@/lib/db/application-store'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoSessionContextFor, sessionContextFor } from '@/lib/auth/session'
import { authenticateAccount } from '@/lib/auth/product-session'
import { hashPassword } from '@/lib/auth/password'
import { accountAction } from '@/lib/auth/admin-accounts'
import { changePassword, createManagedAccount, requestPasswordReset, resetPassword } from '@/lib/auth/lifecycle'
import { createBooking } from '@/lib/booking/create-booking'
import { updateBooking } from '@/lib/booking/update-booking'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { expireDueHolds } from '@/lib/booking/expire-holds'
import { SEED_NOW } from '@/lib/booking/clock'
import { sendMessage, closeChat } from '@/lib/iac/chat-service'

// Query meter for the write paths on a local PostgreSQL: statements, rows and bytes the application pulls from the
// database per call, and the whole-table SELECTs among them. Opt-in: HAB_MEASURE=1 HAB_LOCAL_PG_URL=… (writes JSON lines
// to HAB_MEASURE_OUT when set). The same file runs unchanged on the code before and after round 3.
const AGENCY_ID = '02e568d8-d65e-54b1-a554-b411150d1dcb', PROVIDER_ID = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', HOLD = '54d7a276-90a2-5c70-be22-cb59ea95ea14'
const PROVIDER_CHAT = '35ed4094-fa5a-55a6-ba1d-c03e56adfe79'
const PASSWORD = 'Aa1!concurrent'
const THROWAWAY = /^hab_[a-z0-9_]*(egress|scratch|tmp)[a-z0-9_]*$/

interface Stat { statements: number; rows: number; bytes: number; wholeTable: string[] }
describe.skipIf(!localPgEnabled() || process.env.HAB_MEASURE !== '1')('query meter | write paths', () => {
  it('measures each write function', async () => {
    const pool = new Pool({ connectionString: LOCAL_PG_URL, max: 4 })
    let recording: Stat | undefined
    const wrapped = new WeakSet<object>()
    const connect = pool.connect.bind(pool) as () => Promise<any>
    ;(pool as any).connect = async () => {
      const client = await connect()
      if (!wrapped.has(client)) {
        wrapped.add(client)
        const query = client.query.bind(client)
        client.query = async (...args: any[]) => {
          const result = await query(...args)
          const sql = String(typeof args[0] === 'string' ? args[0] : args[0]?.text ?? '')
          if (recording && /^\s*(SELECT|INSERT|UPDATE|DELETE)/i.test(sql) && !sql.includes('pg_class') && !sql.includes('pg_advisory') && !sql.includes('current_database')) {
            recording.statements += 1
            if (/^\s*SELECT/i.test(sql)) {
              recording.rows += result.rows?.length ?? 0
              recording.bytes += JSON.stringify(result.rows ?? []).length
              if (/FROM "[a-z_]+"\."[a-z_]+"(\s+FOR UPDATE)?\s*$/i.test(sql.trim())) recording.wholeTable.push(/FROM "[a-z_]+"\."([a-z_]+)"/i.exec(sql)![1])
            } else recording.statements += 0
          }
          return result
        }
      }
      return client
    }
    const originalQuery = pool.query.bind(pool) as (...args: any[]) => Promise<any>
    ;(pool as any).query = async (...args: any[]) => {
      const client = await (pool as any).connect()
      try { return await client.query(...args) } finally { client.release() }
    }
    void originalQuery
    const db = createDbClient(pool), store = new AsyncPostgresStore(db)
    const files = readdirSync(join(process.cwd(), 'data', 'seed')).filter(name => name.endsWith('.csv')).sort()
    const seed = new Map(files.map(file => [file.slice(0, -4), parse(readFileSync(join(process.cwd(), 'data', 'seed', file), 'utf8'), { columns: true, skip_empty_lines: true, bom: true }) as Array<Record<string, string>>]))
    const reseed = async () => {
      const client = await new Pool({ connectionString: LOCAL_PG_URL, max: 1 }).connect()
      try {
        const current = (await client.query('SELECT current_database() AS name')).rows[0].name as string
        if (!THROWAWAY.test(current)) throw new Error(`Refusing to reseed ${current}`)
        await client.query('BEGIN'); await client.query('SET LOCAL session_replication_role = replica')
        const columns = await client.query(`SELECT table_schema AS schema, table_name AS name, column_name AS column, is_nullable = 'YES' AS nullable FROM information_schema.columns WHERE table_schema IN ('public','hab_runtime')`)
        const tables = new Map<string, Map<string, boolean>>(), schemas = new Map<string, string>()
        for (const row of columns.rows) { if (!tables.has(row.name)) tables.set(row.name, new Map()); tables.get(row.name)!.set(row.column, row.nullable); schemas.set(row.name, row.schema) }
        const base = await client.query(`SELECT schemaname AS schema, tablename AS name FROM pg_tables WHERE schemaname IN ('public','hab_runtime')`)
        await client.query(`TRUNCATE ${base.rows.map(row => `"${row.schema}"."${row.name}"`).join(',')} CASCADE`)
        for (const [name, rows] of seed) {
          const known = tables.get(name); if (!known) continue
          for (const row of rows) { const keys = Object.keys(row).filter(key => known.has(key)); await client.query(`INSERT INTO "${schemas.get(name)}"."${name}" (${keys.map(key => `"${key}"`).join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')})`, keys.map(key => (row[key] === '' && known.get(key) ? null : row[key]))) }
        }
        await client.query(`INSERT INTO chat_sessions (chat_session_id,agency_id,provider_id,source,status,started_at,closed_at,closed_by) VALUES ('f0f0f0f0-0000-4000-8000-000000000001',$1,$2,'Explore','Closed','2026-09-01T08:00:00+07:00','2026-09-02T08:00:00+07:00','ac233721-7dd3-5466-941b-dc7d5d1b0bfa')`, [AGENCY_ID, PROVIDER_ID])
        await client.query('COMMIT')
      } finally { client.release(true) }
    }
    const results: Record<string, Stat> = {}
    const measure = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
      recording = { statements: 0, rows: 0, bytes: 0, wholeTable: [] }
      try { return await work() } finally { results[name] = recording!; recording = undefined }
    }
    const now = () => new Date(SEED_NOW)
    const body = (startAt: string) => ({ experience_id: EXPERIENCE, agency_id: AGENCY_ID, start_at: startAt, duration: 60, group_size: 4, agreed_price: 2000000, booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } } })
    await reseed()
    await withApplicationStore(store, async () => {
      const provider = await sessionContextFor(DEMO_IDENTITIES.provider), hdt = await demoSessionContextFor('hdt'), agency = await sessionContextFor(DEMO_IDENTITIES.agency)
      await db.query('UPDATE user_accounts SET password_hash=$1 WHERE user_id=$2', [await hashPassword(PASSWORD), DEMO_IDENTITIES.agency.userId])
      const email = (await db.query('SELECT email FROM user_accounts WHERE user_id=$1', [DEMO_IDENTITIES.agency.userId])).rows[0].email as string
      await store.all('provider_profiles') // warm the metadata cache outside the measurement
      const created = await measure('createBooking', () => createBooking(provider, body('2026-10-12T09:00:00+07:00'), { now }))
      await measure('updateBooking (move)', () => updateBooking(provider, created.booking_id, { start_at: '2026-10-12T13:00:00+07:00' }, { now }))
      await measure('changeBookingStatus (confirm)', () => changeBookingStatus(provider, created.booking_id, { target_status: 'Booked' }, { now }))
      await measure('sendMessage', () => sendMessage(provider, PROVIDER_CHAT, 'measure'))
      await measure('closeChat', () => closeChat(provider, PROVIDER_CHAT, {}))
      await measure('expireDueHolds (one due)', () => expireDueHolds(new Date('2026-10-01T09:00:00+07:00')))
      await measure('login (authenticateAccount)', () => authenticateAccount(email, PASSWORD))
      await measure('changePassword', () => changePassword(agency, PASSWORD, `${PASSWORD}2`, `${PASSWORD}2`))
      let token = ''
      await measure('requestPasswordReset', () => requestPasswordReset(email, message => { token = message.token }))
      await measure('resetPassword', () => resetPassword(token, PASSWORD, PASSWORD))
      await measure('accountAction (disable)', () => accountAction(hdt, DEMO_IDENTITIES.agency.userId!, 'disable', 'measure'))
      await measure('createManagedAccount (UBND, new village)', () => createManagedAccount(hdt, 'ubnd', { name: 'UBND Đo', email: 'measure@example.invalid', phone: '0912345678', village_name: 'Làng Đo Đạc' }, () => undefined))
    })
    await pool.end()
    const lines = Object.entries(results).map(([name, stat]) => JSON.stringify({ name, ...stat, wholeTable: [...new Set(stat.wholeTable)] }))
    console.log(lines.join('\n'))
    if (process.env.HAB_MEASURE_OUT) appendFileSync(process.env.HAB_MEASURE_OUT, `${lines.join('\n')}\n`)
    expect(lines.length).toBeGreaterThan(0)
  }, 120000)
})
