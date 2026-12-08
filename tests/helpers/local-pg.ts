import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Pool } from 'pg'
import { parse } from 'csv-parse/sync'
import { createDbClient, type DbClient } from '@/lib/db/client'
import { AsyncPostgresStore } from '@/lib/db/async-store'
import type { DemoRow } from '@/lib/demo/types'

// Local PostgreSQL harness (egress round 3). Opt-in with HAB_LOCAL_PG_URL, accepted ONLY for localhost / 127.0.0.1 / ::1
// and only for a throw-away database whose name contains "egress", "scratch" or "tmp" (checked again against
// current_database() before anything is emptied). It is never read from .env files: pass it inline, e.g.
//   HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_egress_r3 npm run test:postgres:local
// The database must already be migrated (supabase/migrations/*.sql). reseed() empties the public and hab_runtime
// tables of that database and reloads data/seed/*.csv.
export const LOCAL_PG_URL = process.env.HAB_LOCAL_PG_URL
const THROWAWAY = /^hab_[a-z0-9_]*(egress|scratch|tmp)[a-z0-9_]*$/

export const localPgEnabled = (): boolean => {
  if (!LOCAL_PG_URL) return false
  const url = new URL(LOCAL_PG_URL)
  if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname)) throw new Error(`HAB_LOCAL_PG_URL must point to localhost, got ${url.hostname}`)
  if (!THROWAWAY.test(decodeURIComponent(url.pathname.slice(1)))) throw new Error('HAB_LOCAL_PG_URL must name a throw-away database (hab_*egress*, hab_*scratch* or hab_*tmp*)')
  return true
}

export interface LocalPg {
  pool: Pool
  db: DbClient
  store: AsyncPostgresStore
  /** Empty every application table of the throw-away database and reload the synthetic seed. */
  reseed(): Promise<void>
  close(): Promise<void>
}

export function openLocalPg(max = 8): LocalPg {
  if (!localPgEnabled()) throw new Error('HAB_LOCAL_PG_URL is not set')
  const pool = new Pool({ connectionString: LOCAL_PG_URL, max, application_name: 'hab-local-test' })
  const db = createDbClient(pool)
  const store = new AsyncPostgresStore(db)
  const seedDirectory = join(process.cwd(), 'data', 'seed')
  const files = readdirSync(seedDirectory).filter(name => name.endsWith('.csv')).sort()
  const seed = new Map(files.map(file => [file.slice(0, -4), parse(readFileSync(join(seedDirectory, file), 'utf8'), { columns: true, skip_empty_lines: true, bom: true }) as DemoRow[]]))
  return {
    pool, db, store,
    async reseed() {
      const client = await pool.connect()
      try {
        const current = (await client.query('SELECT current_database() AS name')).rows[0].name as string
        if (!THROWAWAY.test(current)) throw new Error(`Refusing to reseed ${current}: not a throw-away database`)
        await client.query('BEGIN')
        await client.query('SET LOCAL session_replication_role = replica') // seed order and FKs do not matter
        const columns = await client.query(`SELECT table_schema AS schema, table_name AS name, column_name AS column, is_nullable = 'YES' AS nullable
          FROM information_schema.columns WHERE table_schema IN ('public','hab_runtime') ORDER BY ordinal_position`)
        const tables = new Map<string, Map<string, boolean>>(), schemas = new Map<string, string>()
        for (const row of columns.rows) {
          if (!tables.has(row.name)) tables.set(row.name, new Map())
          tables.get(row.name)!.set(row.column, row.nullable); schemas.set(row.name, row.schema)
        }
        const base = await client.query(`SELECT schemaname AS schema, tablename AS name FROM pg_tables WHERE schemaname IN ('public','hab_runtime')`)
        await client.query(`TRUNCATE ${base.rows.map(row => `"${row.schema}"."${row.name}"`).join(',')} CASCADE`)
        for (const [name, rows] of seed) {
          const known = tables.get(name)
          if (!known) continue
          for (const row of rows) {
            // H4: the seed CSV has no `categories` column and triggers are off here, so give it the value the trigger would.
            if (name === 'experiences' && known.has('categories') && !('categories' in row)) (row as Record<string, string>).categories = `{"${row.category}"}`
            const keys = Object.keys(row).filter(key => known.has(key))
            await client.query(`INSERT INTO "${schemas.get(name)}"."${name}" (${keys.map(key => `"${key}"`).join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')})`,
              keys.map(key => (row[key] === '' && known.get(key) ? null : row[key])))
          }
        }
        await client.query('COMMIT')
      } catch (error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
    },
    close: () => pool.end(),
  }
}
