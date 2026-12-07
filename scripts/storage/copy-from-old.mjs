// Copy the objects the restored PROD database still links to from the OLD (retired) PROD bucket into the NEW PROD bucket, under the
// same keys (runbook docs/build/prod-migrate-supabase.md §7.4.1, branch a, human request 2026-12-07). Dry run by default.
//   CONFIRM_PROJECT_REF=<prod ref> npm run storage:copy-from-old -- --target-prod --source-retired-ref <old ref> --source-env <file> [--apply] [--notes-dir <dir>]
//   CONFIRM_PROJECT_REF=<prod ref> npm run storage:copy-from-old -- --target-prod --undo <dir>/undo.json [--dry-run]
// SOURCE (old project): read only. Its ref must be passed with --source-retired-ref AND be listed in RETIRED_PROJECT_REFS; that is the
// only place a retired ref is accepted, and only for the source role. Its URL and secret key come from the file given with
// --source-env (SUPABASE_URL, SUPABASE_SECRET_KEY, optional SUPABASE_STORAGE_BUCKET); no other .env file is read for it and its values
// never enter process.env. The source client is wrapped so that anything but GET throws before a request is made.
// TARGET (new PROD): --target-prod and CONFIRM_PROJECT_REF=<PROD ref> typed in the shell; DATABASE_URL and SUPABASE_URL must name PROD.
// Which objects: stored_files rows whose object is NOT in the target bucket AND that are linked from registration_documents,
// provider_version_documents, chat_attachments, user_accounts.avatar_file_id, profile_media, provider_version_media or
// villages.cover_image_id. Unlinked rows are never copied (the 21/11 face-removal unlinks). One READ ONLY transaction, always rolled back.
// Copy: the object is read from the source, its byte length must equal stored_files.file_size_bytes (else sizeDrift, not copied), then
// written to the same key with replace:false and the source content-type. The database is never written. Concurrency is at most 4.
// Prints counts only (per group document / chat / avatar / image); ids go to plan.json under .demo-data/ (git-ignored).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PROD_PROJECT_REF, RETIRED_PROJECT_REFS } from '../db/project-refs.mjs'
import { assertTargets, resolveNotesDir } from './refresh-catalog-copies.mjs'
import { createStorageClient } from './client.mjs'

export const DEFAULT_NOTES_DIR = '.demo-data/copy-from-old'
export const TOOL = 'storage:copy-from-old'
export const GROUPS = ['document', 'chat', 'avatar', 'image']
export const MAX_CONCURRENCY = 4
const refuse = message => { throw new Error(message) }
const stamp = date => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')

/** @param {string[]} argv */
export function parseArgs(argv) {
  /** @type {{ apply: boolean, targetProd: boolean, sourceRetiredRef?: string, sourceEnv?: string, undo?: string, notesDir?: string }} */
  const options = { apply: false, targetProd: false }
  let dryRun = false, apply = false
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dry-run') dryRun = true
    else if (arg === '--apply') apply = true
    else if (arg === '--target-prod') options.targetProd = true
    else if (['--source-retired-ref', '--source-env', '--undo', '--notes-dir'].includes(arg)) {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) refuse(`${arg} needs a value.`)
      options[{ '--source-retired-ref': 'sourceRetiredRef', '--source-env': 'sourceEnv', '--undo': 'undo', '--notes-dir': 'notesDir' }[arg]] = value
      index += 1
    } else refuse(`Unknown option ${arg}; use --target-prod, --source-retired-ref <ref>, --source-env <file>, --dry-run (default), --apply, --undo <file> or --notes-dir <dir>.`)
  }
  if (dryRun && apply) refuse('Choose either --dry-run or --apply.')
  if (options.undo && apply) refuse('--undo writes by itself; use --undo <file> --dry-run to preview.')
  if (!options.undo && (!options.sourceRetiredRef || !options.sourceEnv)) refuse('--source-retired-ref <old ref> and --source-env <file> are both required.')
  options.apply = options.undo ? !dryRun : apply
  return options
}

/** Runs before any connection. Target must be PROD (typed confirmation); retired refs in DATABASE_URL / SUPABASE_URL are refused first. */
export function assertCopyTarget(env, { targetProd = false } = {}) {
  if (!targetProd) refuse('storage:copy-from-old only runs on PROD: add --target-prod and type CONFIRM_PROJECT_REF=' + PROD_PROJECT_REF + '. Nothing was changed.')
  return assertTargets(env, { targetProd: true })
}

/** Minimal KEY=VALUE parser (no expansion, no process.env). Only the three names the source needs are kept. */
export function parseSourceEnv(text) {
  const wanted = new Set(['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_STORAGE_BUCKET'])
  const out = {}
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line)
    if (!match || !wanted.has(match[1])) continue
    let value = match[2]
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1)
    out[match[1]] = value
  }
  return out
}

/**
 * Source config. The ref must be the one passed in --source-retired-ref, listed in RETIRED_PROJECT_REFS, and never the PROD ref.
 * Messages carry the ref only, never a URL or key.
 */
export function sourceConfig(env, retiredRef) {
  if (!RETIRED_PROJECT_REFS.includes(retiredRef)) refuse(`--source-retired-ref "${retiredRef}" is not a retired project ref.`)
  if (retiredRef === PROD_PROJECT_REF) refuse('The source can never be the PROD project.')
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) refuse('The source env file must define SUPABASE_URL and SUPABASE_SECRET_KEY.')
  let url
  try { url = new URL(env.SUPABASE_URL) } catch { refuse('The source SUPABASE_URL is not a valid URL.') }
  const ref = url.hostname.match(/^([a-z0-9]+)\.supabase\.co$/i)?.[1]
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || !ref) refuse('Invalid source Supabase project URL.')
  if (ref !== retiredRef) refuse(`The source URL names project "${ref}", not the retired ref given.`)
  return { url: url.origin, key: env.SUPABASE_SECRET_KEY, bucket: env.SUPABASE_STORAGE_BUCKET || 'hab-private' }
}

/** A storage client for the old project that cannot write: every request that is not GET throws before it is sent. */
export function createReadOnlySourceClient(config, request = fetch) {
  const guarded = (input, init = {}) => {
    const method = String(init.method ?? 'GET').toUpperCase()
    if (method !== 'GET') throw new Error(`Refused: the source project is read only (${method}).`)
    if (!String(input).startsWith(config.url + '/storage/v1/')) throw new Error('Refused: request outside the source project.')
    return request(input, init)
  }
  const client = createStorageClient(config, guarded)
  return { size: client.size, readObject: client.readObject }
}

// One group per row, in this order, when a file is linked from more than one place.
const SELECT_ROWS = `SELECT f.file_id::text AS file_id, f.storage_key, f.media_type, f.file_size_bytes::text AS file_size_bytes,
    CASE
      WHEN EXISTS (SELECT 1 FROM public.registration_documents x WHERE x.file_id = f.file_id)
        OR EXISTS (SELECT 1 FROM public.provider_version_documents x WHERE x.file_id = f.file_id) THEN 'document'
      WHEN EXISTS (SELECT 1 FROM public.chat_attachments x WHERE x.file_id = f.file_id) THEN 'chat'
      WHEN EXISTS (SELECT 1 FROM public.user_accounts x WHERE x.avatar_file_id = f.file_id) THEN 'avatar'
      WHEN EXISTS (SELECT 1 FROM public.profile_media x WHERE x.file_id = f.file_id)
        OR EXISTS (SELECT 1 FROM public.provider_version_media x WHERE x.file_id = f.file_id)
        OR EXISTS (SELECT 1 FROM public.villages x WHERE x.cover_image_id = f.file_id) THEN 'image'
    END AS grp
  FROM public.stored_files f
  ORDER BY f.file_id`

const emptyGroup = () => ({ selected: 0, toCopy: 0, alreadyPresent: 0, missingAtSource: 0, sizeDrift: 0, unknownKey: 0 })
// the same allowlist as scripts/storage/client.mjs; a linked row with any other key is counted, never requested
const KNOWN_KEY = /^(prf-media|chat-files|registration-documents|account-avatars)\/[0-9a-f-]{36}$/i

/** Runs `work` over `items` with at most `limit` in flight; results keep the input order. */
export async function mapLimit(items, limit, work) {
  const results = new Array(items.length)
  let next = 0
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) { const index = next; next += 1; results[index] = await work(items[index], index) }
  })
  await Promise.all(runners)
  return results
}

/**
 * @param {{ apply: boolean }} options
 * @param {{ client: any, target: any, source: any, notesDir: string, projectRef: string, sourceRef: string, now?: Date, concurrency?: number, onUndoFile?: (path: string) => void }} deps
 * @returns {Promise<any>} report with counts per group; with --apply also copied, failed and undoFile
 */
export async function copyFromOld(options, { client, target, source, notesDir, projectRef, sourceRef, now = new Date(), concurrency = MAX_CONCURRENCY, onUndoFile }) {
  const limit = Math.min(concurrency, MAX_CONCURRENCY)
  await client.query('BEGIN READ ONLY')
  let rows
  try { rows = (await client.query(SELECT_ROWS)).rows } finally { await client.query('ROLLBACK') } // nothing here ever writes
  const groups = Object.fromEntries(GROUPS.map(name => [name, emptyGroup()]))
  const linked = []
  for (const row of rows.filter(item => GROUPS.includes(item.grp))) {
    if (KNOWN_KEY.test(row.storage_key)) linked.push(row)
    else { groups[row.grp].selected += 1; groups[row.grp].unknownKey += 1 }
  }
  const plan = { toCopy: [], missingAtSource: [], sizeDrift: [] }
  const present = await mapLimit(linked, limit, row => target.exists(row.storage_key))
  const absent = []
  linked.forEach((row, index) => {
    groups[row.grp].selected += 1
    if (present[index]) groups[row.grp].alreadyPresent += 1
    else absent.push(row)
  })
  const sizes = await mapLimit(absent, limit, row => source.size(row.storage_key))
  const copies = []
  absent.forEach((row, index) => {
    const group = groups[row.grp]
    if (sizes[index] === null) { group.missingAtSource += 1; plan.missingAtSource.push({ file_id: row.file_id, group: row.grp }) } else if (sizes[index] !== Number(row.file_size_bytes)) { group.sizeDrift += 1; plan.sizeDrift.push({ file_id: row.file_id, group: row.grp }) } else {
      group.toCopy += 1
      plan.toCopy.push({ file_id: row.file_id, group: row.grp })
      copies.push(row)
    }
  })
  const dir = join(resolve(notesDir), `copy-from-old-${stamp(now)}`)
  mkdirSync(dir, { recursive: true })
  const planFile = join(dir, 'plan.json')
  writeFileSync(planFile, JSON.stringify(plan, null, 2))
  const bytes = copies.reduce((sum, row) => sum + Number(row.file_size_bytes), 0)
  const report = { mode: options.apply ? 'apply' : 'dry-run (reads only; nothing copied)', projectRef, sourceRef, groups, totals: { toCopy: copies.length, bytes }, planFile }
  if (!options.apply) return report

  const undoFile = join(dir, 'undo.json')
  writeFileSync(undoFile, JSON.stringify({ tool: TOOL, projectRef, createdAt: now.toISOString(), items: copies.map(row => ({ file_id: row.file_id, storage_key: row.storage_key, bytes: Number(row.file_size_bytes) })) }, null, 2), { flag: 'wx' })
  onUndoFile?.(undoFile)
  const outcome = await mapLimit(copies, limit, async row => {
    try {
      const object = await source.readObject(row.storage_key)
      if (!object) return { row, status: 'missingAtSource' }
      if (object.bytes.length !== Number(row.file_size_bytes)) return { row, status: 'sizeDrift' }
      for (let attempt = 1; ; attempt += 1) {
        try { await target.write(row.storage_key, object.bytes, object.contentType, { replace: false }); break } catch (error) {
          // a write that timed out may still be stored; a retry without replace is then refused, so the stored size decides
          if ((await target.size(row.storage_key).catch(() => null)) === object.bytes.length) break
          if (attempt >= 3) throw error
        }
      }
      if ((await target.size(row.storage_key)) !== object.bytes.length) throw new Error('size check failed')
      return { row, status: 'copied' }
    } catch { return { row, status: 'failed' } }
  })
  const copied = outcome.filter(item => item.status === 'copied').length
  const failed = outcome.filter(item => item.status === 'failed').map(item => item.row.file_id)
  for (const item of outcome) {
    if (item.status === 'missingAtSource' || item.status === 'sizeDrift') { groups[item.row.grp][item.status] += 1; groups[item.row.grp].toCopy -= 1 } // changed between the dry check and the copy
  }
  return { ...report, groups, copied, failed, undoFile }
}

/** @param {{ undo: string, apply: boolean }} options @param {{ target: any, projectRef: string }} deps @returns {Promise<any>} */
export async function undoCopy(options, { target, projectRef }) {
  const doc = JSON.parse(readFileSync(options.undo, 'utf8'))
  if (!doc || doc.tool !== TOOL || doc.projectRef !== projectRef || !Array.isArray(doc.items)) refuse(`Not an undo file of ${TOOL} for this project.`)
  let toRemove = 0, skipped = 0, removed = 0
  for (const item of doc.items) {
    if ((await target.size(item.storage_key)) !== item.bytes) { skipped += 1; continue }
    toRemove += 1
    if (options.apply) { await target.remove(item.storage_key); removed += 1 }
  }
  return { mode: options.apply ? 'undo' : 'undo (dry run)', toRemove, skipped, removed }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const confirmFromShell = process.env.CONFIRM_PROJECT_REF // typed with the command, not read from a .env file
  const { default: nextEnv } = await import('@next/env')
  nextEnv.loadEnvConfig(process.cwd()) // the TARGET settings of this checkout (DATABASE_URL, SUPABASE_*), as every storage script does
  const projectRef = assertCopyTarget({ ...process.env, CONFIRM_PROJECT_REF: confirmFromShell }, { targetProd: options.targetProd })
  const notesDir = resolveNotesDir(process.cwd(), options.notesDir ?? DEFAULT_NOTES_DIR)
  const { storageClient } = await import('./client.mjs')
  const target = storageClient()
  console.log(JSON.stringify({ projectRef, mode: options.undo ? `undo${options.apply ? '' : ' (dry run)'}` : options.apply ? 'apply' : 'dry-run' }))
  if (options.undo) { console.log(JSON.stringify(await undoCopy(options, { target, projectRef }), null, 2)); return }
  const config = sourceConfig(parseSourceEnv(readFileSync(options.sourceEnv, 'utf8')), options.sourceRetiredRef)
  const source = createReadOnlySourceClient(config)
  const { connection } = await import('../db/shared.mjs')
  const client = connection('migration')
  await client.connect()
  try {
    const report = await copyFromOld(options, { client, target, source, notesDir, projectRef, sourceRef: options.sourceRetiredRef })
    console.log(JSON.stringify(report, null, 2))
    if (!options.apply) console.log('Dry run: nothing was copied and the database was only read.')
    else if (report.failed.length) process.exitCode = 2
  } finally { await client.end() }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1 })
}
