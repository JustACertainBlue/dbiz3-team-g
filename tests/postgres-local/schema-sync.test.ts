import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'

// H22 item 1: build the schema twice on a LOCAL throw-away database, once from supabase/migrations/*.sql (in order, as
// scripts/db/migrate.mjs runs them) and once from data/schema.sql, and compare the two catalogs: tables, columns (type,
// NULL, default), constraints, indexes, functions (body and settings) and triggers of the schemas public and hab_runtime.
// Not compared, on purpose: roles, GRANT/REVOKE, row level security and policies (server access, 20261107041154 and later),
// comments, and data (backfills). data/schema.sql documents the structure; access rules stay in the migrations.
// The test DROPS the schemas public, hab_runtime and hab_internal of the database it is given and ends with the migrated
// schema, without data (other local tests call reseed()). Run:
//   HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h22 npm run test:postgres:local -- tests/postgres-local/schema-sync.test.ts
const ROOT = process.cwd()
const MIGRATIONS = join(ROOT, 'supabase', 'migrations')

const CATALOG = `
WITH ext AS (SELECT objid FROM pg_depend WHERE deptype = 'e')
SELECT 'table' AS kind, n.nspname || '.' || c.relname AS name, '' AS def
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r','p') AND n.nspname IN ('public','hab_runtime')
UNION ALL
SELECT 'column', table_schema || '.' || table_name || '.' || column_name,
       concat_ws(' ', (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a
                         WHERE a.attrelid = format('%I.%I', table_schema, table_name)::regclass AND a.attname = column_name),
                 CASE WHEN is_nullable = 'NO' THEN 'NOT NULL' END, 'DEFAULT ' || column_default)
  FROM information_schema.columns WHERE table_schema IN ('public','hab_runtime')
UNION ALL
SELECT 'constraint', con.conrelid::regclass::text || '.' || con.conname, pg_get_constraintdef(con.oid)
  FROM pg_constraint con JOIN pg_namespace n ON n.oid = con.connamespace
  WHERE n.nspname IN ('public','hab_runtime') AND con.conrelid <> 0
UNION ALL
SELECT 'index', schemaname || '.' || indexname, indexdef FROM pg_indexes WHERE schemaname IN ('public','hab_runtime')
UNION ALL
SELECT 'function', p.oid::regprocedure::text, pg_get_functiondef(p.oid)
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public','hab_runtime') AND p.oid NOT IN (SELECT objid FROM ext)
UNION ALL
SELECT 'trigger', t.tgrelid::regclass::text || '.' || t.tgname, pg_get_triggerdef(t.oid)
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE NOT t.tgisinternal AND n.nspname IN ('public','hab_runtime')
UNION ALL
SELECT 'schema', nspname, '' FROM pg_namespace WHERE nspname IN ('public','hab_runtime')
ORDER BY 1, 2`

describe.skipIf(!localPgEnabled())('data/schema.sql builds the same schema as supabase/migrations (H22 item 1)', () => {
  let pg: LocalPg
  beforeAll(() => { pg = openLocalPg(1) })
  afterAll(async () => { if (pg) await pg.close() })

  const reset = async () => {
    const current = (await pg.pool.query('SELECT current_database() AS name')).rows[0].name as string
    if (!/^hab_[a-z0-9_]*(egress|scratch|tmp)[a-z0-9_]*$/.test(current)) throw new Error(`Refusing to drop schemas of ${current}`)
    await pg.pool.query('DROP SCHEMA IF EXISTS hab_internal CASCADE; DROP SCHEMA IF EXISTS hab_runtime CASCADE; DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public')
  }
  const snapshot = async () => (await pg.pool.query(CATALOG)).rows.map(row => `${row.kind} ${row.name} ${row.def}`.trim())

  it('the catalogs are equal', async () => {
    await reset()
    await pg.pool.query(readFileSync(join(ROOT, 'data', 'schema.sql'), 'utf8'))
    const fromFile = await snapshot()

    await reset()
    for (const name of readdirSync(MIGRATIONS).filter(file => /^\d+_.+\.sql$/.test(file)).sort())
      await pg.pool.query(`BEGIN; SET LOCAL search_path = public, extensions;\n${readFileSync(join(MIGRATIONS, name), 'utf8')}\n;COMMIT;`)
    const fromMigrations = await snapshot()

    expect(fromMigrations.length).toBeGreaterThan(500)
    const onlyInFile = fromFile.filter(line => !fromMigrations.includes(line))
    const onlyInMigrations = fromMigrations.filter(line => !fromFile.includes(line))
    expect({ onlyInFile, onlyInMigrations }).toEqual({ onlyInFile: [], onlyInMigrations: [] })
  }, 60_000)
})
