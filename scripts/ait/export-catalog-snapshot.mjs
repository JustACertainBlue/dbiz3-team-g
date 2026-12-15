// Export a frozen, anonymised snapshot of the team catalog for the AI matching tests.
//
// Run on your own machine (the connection string never leaves it and is never printed):
//   1. Put the team database URI in .env.local as SNAPSHOT_DATABASE_URL=postgresql://...
//      (a read-only or pooler URI is enough; the script only runs SELECT inside a READ ONLY transaction).
//   2. node scripts/ait/export-catalog-snapshot.mjs [outDir]
//      Default outDir: tests/fixtures/catalog-snapshot
//   3. Run the contract tests on it:  HAB_SEED_OVERLAY_DIR=tests/fixtures/catalog-snapshot npx vitest run tests/contract/ai-matching
//
// Only catalog tables are exported. Columns are limited to the ones the demo seed has, and personal or
// sensitive fields (emails, phones, password hashes, tax/registration numbers, contact details, artisan
// names, chat links, booking conditions) are blanked or replaced with neutral placeholders.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import nextEnv from '@next/env'
import pg from 'pg'
import { databaseConfig, safeDatabaseError } from '../db/config.mjs'

nextEnv.loadEnvConfig(process.cwd())

const outDir = resolve(process.argv[2] || 'tests/fixtures/catalog-snapshot')
const seedDir = resolve('data/seed')

// table -> how to scrub a row. Rows keep only the columns that the demo seed CSV has.
const TABLES = [
  'villages',
  'provider_profiles',
  'provider_profile_versions',
  'experiences',
  'experience_discount_rules',
  'provider_operating_hours',
  'experience_slots',
  'provider_version_media',
  'profile_media',
  'stored_files',
  'ranking_parameter_versions',
  'bookings',
  'user_accounts',
]

function csvCell(value) {
  if (value === null || value === undefined) return ''
  let text
  if (value instanceof Date) text = value.toISOString()
  else if (typeof value === 'object') text = JSON.stringify(value)
  else text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function toCsv(columns, rows) {
  return [columns.join(','), ...rows.map(row => columns.map(column => csvCell(row[column])).join(','))].join('\n') + '\n'
}

function seedHeader(table) {
  const file = join(seedDir, `${table}.csv`)
  if (!existsSync(file)) return null
  return readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/, 1)[0].split(',')
}

function firstSeedValue(table, column) {
  const file = join(seedDir, `${table}.csv`)
  const [header, first] = readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/)
  return first?.split(',')[header.split(',').indexOf(column)] || null
}

async function main() {
  if (!process.env.SNAPSHOT_DATABASE_URL) throw new Error('SNAPSHOT_DATABASE_URL is not set in .env.local')
  const config = databaseConfig({ ...process.env, DATABASE_URL: process.env.SNAPSHOT_DATABASE_URL, DATABASE_APP_URL: process.env.SNAPSHOT_DATABASE_URL }, 'migration')
  config.application_name = 'hab-ait-snapshot'
  const client = new pg.Client(config)
  // Keep dates, times and numerics as Postgres prints them; timestamps become ISO strings, JSON and arrays JSON text.
  for (const oid of [1082, 1083, 1700]) client.setTypeParser(oid, value => value)
  await client.connect()
  try {
    await client.query('BEGIN TRANSACTION READ ONLY')
    const existing = await client.query(`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1) ORDER BY ordinal_position`, [TABLES])
    const liveColumns = {}
    for (const row of existing.rows) (liveColumns[row.table_name] ||= []).push(row.column_name)

    const data = {}
    for (const table of TABLES) {
      const live = liveColumns[table]
      if (!live) { console.log(`skip ${table}: not in the database`); continue }
      const header = seedHeader(table) || live
      const columns = header.filter(column => live.includes(column))
      const quoted = columns.map(column => `"${column}"`).join(', ')
      data[table] = { header, rows: (await client.query(`SELECT ${quoted} FROM public."${table}"`)).rows }
    }
    await client.query('ROLLBACK')

    // --- scrub ---
    const providerUsers = new Set((data.provider_profiles?.rows || []).map(row => row.user_id))
    let providerNo = 0
    if (data.user_accounts) {
      data.user_accounts.rows = data.user_accounts.rows.filter(row => providerUsers.has(row.user_id)).map(row => {
        providerNo += 1
        return { user_id: row.user_id, role_code: row.role_code, account_status: row.account_status, full_name: `Chủ cơ sở ${providerNo}`, email: `provider-${providerNo}@snapshot.invalid`, password_hash: '', admin_type: '', title: '', phone: '', avatar_file_id: '', must_change_password: 'false', created_at: row.created_at, updated_at: row.updated_at }
      })
    }
    let artisanNo = 0
    for (const row of data.provider_profile_versions?.rows || []) {
      row.business_registration_number = ''
      row.contact_information = { phone_number: '', business_email: '' }
      if (row.artisan_names !== undefined && row.artisan_names !== null) row.artisan_names = [`Nghệ nhân ${++artisanNo}`]
    }
    const seedAgency = firstSeedValue('agency_profiles', 'agency_id')
    for (const row of data.bookings?.rows || []) {
      row.agency_id = seedAgency
      row.source_chat_session_id = null
      row.conditions_snapshot = null
    }
    for (const row of data.profile_media?.rows || []) if (row.agency_id) row.agency_id = null
    data.profile_media && (data.profile_media.rows = data.profile_media.rows.filter(row => row.provider_id || row.experience_id))
    for (const row of data.stored_files?.rows || []) row.uploaded_by = null

    mkdirSync(outDir, { recursive: true })
    const summary = {}
    for (const [table, { header, rows }] of Object.entries(data)) {
      writeFileSync(join(outDir, `${table}.csv`), toCsv(header, rows), 'utf8')
      summary[table] = rows.length
    }
    writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({ format: 'hab-ait-catalog-snapshot-v1', exported_at: new Date().toISOString(), rows: summary }, null, 2) + '\n')
    console.log(`Snapshot written to ${outDir}`)
    console.table(summary)
  } finally {
    await client.end()
  }
}

main().catch(error => {
  console.error(error?.code ? safeDatabaseError(error) : (error?.message || 'Snapshot export failed').replace(/postgres(ql)?:\/\/\S+/gi, '[redacted]'))
  process.exitCode = 1
})
