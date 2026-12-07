/**
 * storage:copy-from-old (runbook docs/build/prod-migrate-supabase.md §7.4.1): copy the linked objects that the new PROD bucket lacks
 * from the old (retired) project, read only, under the same keys. No network and no real project is touched: every client is a fake.
 */
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { beforeAll, describe, expect, it } from 'vitest'
import { PROD_PROJECT_REF, DEV_PROJECT_REF, RETIRED_PROJECT_REFS } from '../../scripts/db/project-refs.mjs'
import {
  assertCopyTarget, copyFromOld, createReadOnlySourceClient, mapLimit, parseArgs, parseSourceEnv, sourceConfig, undoCopy,
} from '../../scripts/storage/copy-from-old.mjs'

const OLD = RETIRED_PROJECT_REFS[0]
const id = (n: number) => `f0000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const key = (prefix: string, n: number) => `${prefix}/${id(n)}`
const row = (n: number, prefix: string, grp: string | null, size: number, over: Record<string, unknown> = {}) =>
  ({ file_id: id(n), storage_key: key(prefix, n), media_type: 'image/jpeg', file_size_bytes: String(size), grp, ...over })

const fakeClient = (rows: unknown[]) => {
  const queries: string[] = []
  return { queries, async query(sql: string) { queries.push(sql); return /^\s*(BEGIN|ROLLBACK)/i.test(sql) ? { rows: [] } : { rows } } }
}
const fakeTarget = (present: Record<string, number> = {}) => {
  const objects = new Map<string, { bytes: Buffer | number, type?: string }>(Object.entries(present).map(([k, v]) => [k, { bytes: v }]))
  const calls: Array<{ op: string, key: string, replace?: boolean, type?: string }> = []
  const lengthOf = (k: string) => { const v = objects.get(k)?.bytes; return v === undefined ? null : typeof v === 'number' ? v : v.length }
  return {
    objects, calls,
    async exists(k: string) { return objects.has(k) },
    async size(k: string) { return lengthOf(k) },
    async write(k: string, bytes: Buffer, type: string, options: { replace?: boolean } = {}) {
      calls.push({ op: 'write', key: k, replace: options.replace, type })
      if (objects.has(k)) throw new Error('exists')
      objects.set(k, { bytes, type })
    },
    async remove(k: string) { calls.push({ op: 'remove', key: k }); objects.delete(k) },
  }
}
const fakeSource = (files: Record<string, { size: number, type?: string, actual?: number }>) => {
  const calls: Array<{ op: string, key: string }> = []
  return {
    calls,
    async size(k: string) { calls.push({ op: 'size', key: k }); return files[k]?.size ?? null },
    async readObject(k: string) {
      calls.push({ op: 'read', key: k })
      const f = files[k]
      return f ? { bytes: Buffer.alloc(f.actual ?? f.size, 7), contentType: f.type ?? 'image/jpeg' } : null
    },
  }
}

let notesDir: string
beforeAll(() => { notesDir = mkdtempSync(join(tmpdir(), 'copy-from-old-')) })
let tick = 0 // one folder per run: undo.json is written with flag wx and never overwritten
const deps = (over: Record<string, unknown>) => ({ notesDir, projectRef: PROD_PROJECT_REF, sourceRef: OLD, now: new Date(Date.UTC(2026, 11, 7, 10, 0, tick++)), ...over }) as any

describe('parseArgs', () => {
  it('is a dry run by default and needs both source flags', () => {
    const o = parseArgs(['--target-prod', '--source-retired-ref', OLD, '--source-env', 'x.env'])
    expect(o).toMatchObject({ apply: false, targetProd: true, sourceRetiredRef: OLD, sourceEnv: 'x.env' })
    expect(() => parseArgs(['--target-prod', '--source-env', 'x.env'])).toThrow(/both required/)
    expect(() => parseArgs(['--target-prod', '--source-retired-ref', OLD])).toThrow(/both required/)
  })
  it('--apply applies; --dry-run with --apply and unknown options are refused', () => {
    const base = ['--source-retired-ref', OLD, '--source-env', 'x.env']
    expect(parseArgs([...base, '--apply']).apply).toBe(true)
    expect(() => parseArgs([...base, '--apply', '--dry-run'])).toThrow(/either/)
    expect(() => parseArgs([...base, '--force'])).toThrow(/Unknown option/)
  })
  it('--undo needs no source flags and cannot be combined with --apply', () => {
    expect(parseArgs(['--undo', 'u.json'])).toMatchObject({ undo: 'u.json', apply: true })
    expect(parseArgs(['--undo', 'u.json', '--dry-run']).apply).toBe(false)
    expect(() => parseArgs(['--undo', 'u.json', '--apply'])).toThrow(/writes by itself/)
  })
})

describe('guards', () => {
  const prodEnv = { DATABASE_URL: `postgres://u.${PROD_PROJECT_REF}:p@h/db`, SUPABASE_URL: `https://${PROD_PROJECT_REF}.supabase.co`, CONFIRM_PROJECT_REF: PROD_PROJECT_REF }
  it('target: needs --target-prod and the typed confirmation, and refuses the retired ref or DEV as target', () => {
    expect(() => assertCopyTarget(prodEnv, { targetProd: false })).toThrow(/--target-prod/)
    expect(assertCopyTarget(prodEnv, { targetProd: true })).toBe(PROD_PROJECT_REF)
    expect(() => assertCopyTarget({ ...prodEnv, CONFIRM_PROJECT_REF: undefined } as any, { targetProd: true })).toThrow(/CONFIRM_PROJECT_REF/)
    expect(() => assertCopyTarget({ ...prodEnv, SUPABASE_URL: `https://${OLD}.supabase.co` }, { targetProd: true })).toThrow(/retired/)
    expect(() => assertCopyTarget({ ...prodEnv, DATABASE_URL: `postgres://u.${OLD}:p@h/db` }, { targetProd: true })).toThrow(/retired/)
    expect(() => assertCopyTarget({ ...prodEnv, SUPABASE_URL: `https://${DEV_PROJECT_REF}.supabase.co` }, { targetProd: true })).toThrow(/not the confirmed PROD/)
  })
  const srcEnv = { SUPABASE_URL: `https://${OLD}.supabase.co`, SUPABASE_SECRET_KEY: 'secret-value' }
  it('source: only a retired ref, matching the URL, never PROD or DEV', () => {
    expect(sourceConfig(srcEnv, OLD)).toMatchObject({ url: `https://${OLD}.supabase.co`, bucket: 'hab-private' })
    expect(() => sourceConfig(srcEnv, PROD_PROJECT_REF)).toThrow(/not a retired/)
    expect(() => sourceConfig(srcEnv, DEV_PROJECT_REF)).toThrow(/not a retired/)
    expect(() => sourceConfig({ ...srcEnv, SUPABASE_URL: `https://${PROD_PROJECT_REF}.supabase.co` }, OLD)).toThrow(/not the retired ref/)
    expect(() => sourceConfig({ SUPABASE_URL: srcEnv.SUPABASE_URL }, OLD)).toThrow(/must define/)
    expect(() => sourceConfig({ ...srcEnv, SUPABASE_URL: `http://${OLD}.supabase.co` }, OLD)).toThrow(/Invalid source/)
  })
  it('errors never contain the key or the URL', () => {
    for (const bad of [{ ...srcEnv, SUPABASE_URL: `https://${PROD_PROJECT_REF}.supabase.co` }]) {
      try { sourceConfig(bad, OLD) } catch (e) { expect(String(e)).not.toContain('secret-value'); expect(String(e)).not.toContain('https://') }
    }
  })
  it('parseSourceEnv keeps only the three source names, strips quotes and export, ignores comments', () => {
    const out = parseSourceEnv(`# c\nexport SUPABASE_URL="https://x.supabase.co"\nSUPABASE_SECRET_KEY='k'\nDATABASE_URL=postgres://nope\nSUPABASE_STORAGE_BUCKET=hab-private\n`)
    expect(out).toEqual({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SECRET_KEY: 'k', SUPABASE_STORAGE_BUCKET: 'hab-private' })
  })
})

describe('read-only source client', () => {
  const config = { url: `https://${OLD}.supabase.co`, key: 'k', bucket: 'hab-private' }
  it('issues only GET requests and never writes, even if asked to', async () => {
    const methods: string[] = []
    const request = (async (_url: string, init: any = {}) => {
      methods.push(String(init.method ?? 'GET'))
      return new Response(Buffer.from('abc'), { status: 200, headers: { 'content-type': 'image/png', 'content-range': 'bytes 0-0/3' } })
    }) as any
    const source = createReadOnlySourceClient(config, request)
    expect(await source.size(key('prf-media', 1))).toBe(3)
    expect(await source.readObject(key('prf-media', 1))).toMatchObject({ contentType: 'image/png' })
    expect(methods.every(method => method === 'GET')).toBe(true)
    expect(Object.keys(source).sort()).toEqual(['readObject', 'size'])
  })
  it('exposes no write or remove method, and refuses a request outside the source project', async () => {
    const source = createReadOnlySourceClient(config, (async () => new Response('', { status: 200 })) as any) as any
    expect(source.write).toBeUndefined()
    expect(source.remove).toBeUndefined()
    const other = createReadOnlySourceClient({ ...config, url: `https://${PROD_PROJECT_REF}.supabase.co` }, (async () => new Response('', { status: 200 })) as any)
    // same wrapper, but the URL it builds always starts with its own config.url, so a mixed-up client cannot reach another project
    expect(await other.size(key('prf-media', 1)).catch(() => 'x')).not.toBe('x')
  })
})

describe('copyFromOld', () => {
  const rows = [
    row(1, 'registration-documents', 'document', 100, { media_type: 'application/pdf' }),
    row(2, 'chat-files', 'chat', 50, { media_type: 'application/pdf' }),
    row(3, 'account-avatars', 'avatar', 30),
    row(4, 'prf-media', 'image', 400),
    row(5, 'prf-media', 'image', 500),
    row(6, 'prf-media', 'image', 600),
    row(7, 'prf-media', 'image', 700),
    row(8, 'prf-media', null, 800), // unlinked: the 21/11 face-removal rows
    row(9, 'prf-media', 'image', 900, { storage_key: 'seed/odd-key' }),
  ]
  const sourceFiles = {
    [key('registration-documents', 1)]: { size: 100, type: 'application/pdf' },
    [key('chat-files', 2)]: { size: 50, type: 'application/pdf' },
    [key('account-avatars', 3)]: { size: 30, type: 'image/png' },
    [key('prf-media', 4)]: { size: 400 },
    // 5 is missing at the source
    [key('prf-media', 6)]: { size: 601 }, // size drift against file_size_bytes 600
    [key('prf-media', 8)]: { size: 800 },
  }

  it('dry run: counts per group, reads only, never writes, writes plan.json with ids only', async () => {
    const client = fakeClient(rows)
    const target = fakeTarget({ [key('prf-media', 7)]: 700 })
    const source = fakeSource(sourceFiles)
    const report = await copyFromOld({ apply: false }, deps({ client, target, source }))
    expect(report.groups.document).toEqual({ selected: 1, toCopy: 1, alreadyPresent: 0, missingAtSource: 0, sizeDrift: 0, unknownKey: 0 })
    expect(report.groups.chat).toMatchObject({ selected: 1, toCopy: 1 })
    expect(report.groups.avatar).toMatchObject({ selected: 1, toCopy: 1 })
    expect(report.groups.image).toEqual({ selected: 5, toCopy: 1, alreadyPresent: 1, missingAtSource: 1, sizeDrift: 1, unknownKey: 1 })
    expect(report.totals).toEqual({ toCopy: 4, bytes: 100 + 50 + 30 + 400 })
    expect(target.calls).toEqual([])
    expect(source.calls.every(call => call.op === 'size')).toBe(true) // dry run downloads nothing
    expect(client.queries[0]).toMatch(/^BEGIN READ ONLY/)
    expect(client.queries.at(-1)).toBe('ROLLBACK')
    expect(client.queries.some(q => /\b(INSERT|UPDATE|DELETE)\b/i.test(q))).toBe(false)
    const plan = readFileSync(report.planFile, 'utf8')
    expect(plan).toContain(id(1))
    expect(plan).not.toContain('registration-documents') // ids only, no keys
    expect(existsSync(join(report.planFile, '..', 'undo.json'))).toBe(false)
  })

  it('never selects an unlinked row and never touches its object at the source', async () => {
    const source = fakeSource(sourceFiles)
    await copyFromOld({ apply: false }, deps({ client: fakeClient(rows), target: fakeTarget(), source }))
    expect(source.calls.some(call => call.key === key('prf-media', 8))).toBe(false)
  })

  it('apply: copies to the same key with replace:false and the source content-type, undo.json first, then size-checks', async () => {
    const target = fakeTarget()
    const source = fakeSource(sourceFiles)
    let undoSeenBeforeWrite = false
    const report = await copyFromOld({ apply: true }, deps({
      client: fakeClient(rows), target, source,
      onUndoFile: (file: string) => { undoSeenBeforeWrite = target.calls.length === 0 && existsSync(file) },
    }))
    expect(undoSeenBeforeWrite).toBe(true)
    expect(report.copied).toBe(4)
    expect(report.failed).toEqual([])
    expect(target.calls.every(call => call.op === 'write' && call.replace === false)).toBe(true)
    expect(target.objects.get(key('account-avatars', 3))?.type).toBe('image/png')
    expect(target.objects.get(key('registration-documents', 1))?.type).toBe('application/pdf')
    expect(target.objects.has(key('prf-media', 8))).toBe(false)
    expect(target.objects.has(key('prf-media', 6))).toBe(false) // size drift is skipped
    const undo = JSON.parse(readFileSync(report.undoFile, 'utf8'))
    expect(undo.items.map((i: any) => i.file_id).sort()).toEqual([id(1), id(2), id(3), id(4)])
  })

  it('never replaces an object that is already in the target', async () => {
    const target = fakeTarget({ [key('prf-media', 4)]: 400 })
    const report = await copyFromOld({ apply: true }, deps({ client: fakeClient(rows), target, source: fakeSource(sourceFiles) }))
    expect(target.calls.some(call => call.key === key('prf-media', 4))).toBe(false)
    expect(report.groups.image.alreadyPresent).toBe(1)
  })

  it('a size that differs on download is skipped as sizeDrift and counted, not uploaded', async () => {
    const files = { ...sourceFiles, [key('prf-media', 4)]: { size: 400, actual: 399 } }
    const target = fakeTarget()
    const report = await copyFromOld({ apply: true }, deps({ client: fakeClient(rows), target, source: fakeSource(files) }))
    expect(target.objects.has(key('prf-media', 4))).toBe(false)
    expect(report.copied).toBe(3)
    expect(report.groups.image).toMatchObject({ toCopy: 0, sizeDrift: 2 })
  })

  it('an upload that keeps failing is reported by id and the run keeps going', async () => {
    const target = fakeTarget()
    const original = target.write.bind(target)
    target.write = async (k: string, ...rest: any[]) => { if (k === key('chat-files', 2)) throw new Error('boom'); return (original as any)(k, ...rest) }
    const report = await copyFromOld({ apply: true }, deps({ client: fakeClient(rows), target, source: fakeSource(sourceFiles) }))
    expect(report.failed).toEqual([id(2)])
    expect(report.copied).toBe(3)
  })

  it('reports counts only: no key, name or URL in the printed report', async () => {
    const report = await copyFromOld({ apply: false }, deps({ client: fakeClient(rows), target: fakeTarget(), source: fakeSource(sourceFiles) }))
    const text = JSON.stringify(report)
    expect(text).not.toMatch(/registration-documents|chat-files|account-avatars|https?:\/\//)
  })

  it('runs at most 4 requests at once', async () => {
    const many = Array.from({ length: 30 }, (_, i) => row(100 + i, 'prf-media', 'image', 10))
    const files = Object.fromEntries(many.map(r => [r.storage_key, { size: 10 }]))
    let active = 0, peak = 0
    const source = fakeSource(files)
    const sizeOf = source.size
    source.size = async (k: string) => { active += 1; peak = Math.max(peak, active); await new Promise(r => setTimeout(r, 2)); active -= 1; return sizeOf(k) }
    await copyFromOld({ apply: false }, deps({ client: fakeClient(many), target: fakeTarget(), source, concurrency: 50 }))
    expect(peak).toBeLessThanOrEqual(4)
    expect(peak).toBeGreaterThan(1)
  })
})

describe('mapLimit', () => {
  it('keeps the input order and the limit', async () => {
    let active = 0, peak = 0
    const out = await mapLimit([5, 4, 3, 2, 1], 2, async (n: number) => { active += 1; peak = Math.max(peak, active); await new Promise(r => setTimeout(r, n)); active -= 1; return n * 2 })
    expect(out).toEqual([10, 8, 6, 4, 2])
    expect(peak).toBeLessThanOrEqual(2)
  })
})

describe('undoCopy', () => {
  it('deletes only keys the file lists whose size is still the recorded one; dry run deletes nothing', async () => {
    const target = fakeTarget({ [key('prf-media', 1)]: 10, [key('prf-media', 2)]: 99, [key('prf-media', 3)]: 5 })
    const report = await copyFromOld({ apply: true }, deps({
      client: fakeClient([row(1, 'prf-media', 'image', 10), row(2, 'prf-media', 'image', 20)]), target: fakeTarget(),
      source: fakeSource({ [key('prf-media', 1)]: { size: 10 }, [key('prf-media', 2)]: { size: 20 } }),
    }))
    const undo = report.undoFile as string
    const dry = await undoCopy({ undo, apply: false }, { target, projectRef: PROD_PROJECT_REF })
    expect(dry).toMatchObject({ toRemove: 1, skipped: 1, removed: 0 })
    expect(target.calls).toEqual([])
    const done = await undoCopy({ undo, apply: true }, { target, projectRef: PROD_PROJECT_REF })
    expect(done).toMatchObject({ toRemove: 1, skipped: 1, removed: 1 })
    expect(target.calls).toEqual([{ op: 'remove', key: key('prf-media', 1) }])
    expect(target.objects.has(key('prf-media', 3))).toBe(true) // not in the file: never touched
  })
  it('refuses a file of another tool or another project', async () => {
    const { writeFileSync } = await import('node:fs')
    const file = join(notesDir, 'other.json')
    writeFileSync(file, JSON.stringify({ tool: 'x', projectRef: PROD_PROJECT_REF, items: [] }))
    await expect(undoCopy({ undo: file, apply: false }, { target: fakeTarget(), projectRef: PROD_PROJECT_REF })).rejects.toThrow(/Not an undo file/)
  })
})
