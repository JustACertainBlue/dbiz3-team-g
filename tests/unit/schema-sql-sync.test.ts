import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// H22 item 1: data/schema.sql is the hand-kept, readable copy of the schema that supabase/migrations/*.sql build. It drifted
// (D2, H4, H6b, H11, H15, H17, H19 were never copied in). This static check needs no database: every table, column, constraint,
// index, function and trigger that a migration creates must be named in data/schema.sql. The full comparison of both schemas
// (types, defaults, CHECK bodies, function bodies) runs on a local throw-away database: tests/postgres-local/schema-sync.test.ts.
const ROOT = process.cwd()
const MIGRATIONS = join(ROOT, 'supabase', 'migrations')
const schema = readFileSync(join(ROOT, 'data', 'schema.sql'), 'utf8')
const stripComments = (sql: string) => sql.replace(/--[^\n]*/g, '')

const PATTERNS: Array<[kind: string, pattern: RegExp]> = [
  ['table', /CREATE TABLE (?:IF NOT EXISTS )?(?:\w+\.)?(\w+)/gi],
  ['constraint', /ADD CONSTRAINT (\w+)/gi],
  ['index', /CREATE (?:UNIQUE )?INDEX (?:IF NOT EXISTS )?(\w+)/gi],
  ['function', /CREATE (?:OR REPLACE )?FUNCTION (?:\w+\.)?(\w+)/gi],
  ['trigger', /CREATE TRIGGER (\w+)/gi],
]

const created = readdirSync(MIGRATIONS).filter(name => /^\d+_.+\.sql$/.test(name)).sort().flatMap(file => {
  const sql = stripComments(readFileSync(join(MIGRATIONS, file), 'utf8'))
  return PATTERNS.flatMap(([kind, pattern]) => [...sql.matchAll(pattern)].map(match => ({ file, kind, name: match[1] })))
})

// Columns are checked per table: "table.column", from CREATE TABLE bodies and ALTER TABLE … ADD COLUMN statements.
const statements = (sql: string) => stripComments(sql).split(';')
const tableColumns = (sql: string): Set<string> => {
  const found = new Set<string>()
  for (const statement of statements(sql)) {
    const create = statement.match(/CREATE TABLE (?:IF NOT EXISTS )?(?:\w+\.)?(\w+)\s*\(([\s\S]*)\)\s*$/i)
    if (create) for (const line of create[2].split('\n')) {
      const column = line.match(/^\s*(\w+)\s+(?!KEY\b)\w/i)?.[1]
      if (column && !/^(CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK|EXCLUDE)$/i.test(column)) found.add(`${create[1]}.${column}`)
    }
    const alter = statement.match(/ALTER TABLE (?:ONLY )?(?:\w+\.)?(\w+)/i)
    if (alter) for (const match of statement.matchAll(/ADD COLUMN (?:IF NOT EXISTS )?(\w+)/gi)) found.add(`${alter[1]}.${match[1]}`)
  }
  return found
}
const migrationColumns = readdirSync(MIGRATIONS).filter(name => /^\d+_.+\.sql$/.test(name)).sort()
  .flatMap(file => [...tableColumns(readFileSync(join(MIGRATIONS, file), 'utf8'))].map(name => ({ file, name })))

describe('data/schema.sql names everything the migrations create (H22 item 1)', () => {
  it('finds objects to check (the patterns still match the migration files)', () => {
    expect(created.length).toBeGreaterThan(100)
  })

  it('every table, constraint, index, function and trigger of supabase/migrations appears in data/schema.sql', () => {
    const body = stripComments(schema)
    const missing = created.filter(item => !new RegExp(`\\b${item.name}\\b`).test(body)).map(item => `${item.file}: ${item.kind} ${item.name}`)
    expect(missing).toEqual([])
  })

  it('every column a migration adds is a column of the same table in data/schema.sql', () => {
    const known = tableColumns(schema)
    expect(migrationColumns.length).toBeGreaterThan(400) // the initial schema alone has more; guards against a parser that finds nothing
    expect(migrationColumns.filter(item => !known.has(item.name)).map(item => `${item.file}: column ${item.name}`)).toEqual([])
  })

  it('DO blocks use $$ quoting (a single $ is a syntax error, so psql -f data/schema.sql stops)', () => {
    expect(stripComments(schema).match(/\bDO \$(?!\$)|\bEND \$(?!\$)/g) ?? []).toEqual([])
  })
})
