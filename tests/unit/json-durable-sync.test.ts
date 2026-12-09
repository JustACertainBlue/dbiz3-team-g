import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, cpSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { buildSync } from 'esbuild'
import { JsonDemoRepository } from '../../src/lib/demo/json-repository'

describe('durable JSON synchronization', () => {
  it('refreshes stale readers and serializes independent processes without lost inserts', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hab-sync-'))
    try {
      mkdirSync(join(root, 'data'))
      cpSync(join(process.cwd(), 'data', 'seed'), join(root, 'data', 'seed'), { recursive: true })
      const first = new JsonDemoRepository(root, { volatile: false })
      const second = new JsonDemoRepository(root, { volatile: false })
      first.insert('sync_probe', { id: 'first' })
      second.insert('sync_probe', { id: 'second' })
      expect(first.all('sync_probe')).toHaveLength(2)
      const bundle = buildSync({ entryPoints: ['src/lib/demo/json-repository.ts'], bundle: true, platform: 'node', format: 'cjs', write: false }).outputFiles[0].text
      const script = bundle + ';const repo = new module.exports.JsonDemoRepository(process.argv[2], {volatile:false});for(let i=0;i<15;i++)repo.insert("sync_probe",{id:process.argv[3]+i});'
      const results = await Promise.allSettled(['a', 'b', 'c'].map(prefix => new Promise<void>((resolve, reject) => {
        const child = spawn(process.execPath, ['-', root, prefix], { stdio: ['pipe', 'ignore', 'pipe'] })
        let error = ''
        let stderrEnded = false
        let closed = false
        let exitCode: number | null = null
        let settled = false
        const finish = (err?: Error) => {
          if (settled || !stderrEnded || !closed) return
          settled = true
          if (err) reject(err)
          else if (exitCode === 0) resolve()
          else reject(new Error(error || `child exited with code ${exitCode}`))
        }
        child.stderr.on('data', data => { error += data })
        child.stderr.on('end', () => { stderrEnded = true; finish() })
        child.on('error', err => { stderrEnded = true; closed = true; finish(err) })
        child.on('close', code => { exitCode = code; closed = true; finish() })
        child.stdin.end(script)
      })))
      const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
      if (failed) throw failed.reason
      expect(first.all('sync_probe')).toHaveLength(47)
      expect(new Set(first.all('sync_probe').map(row => row.id)).size).toBe(47)
      expect(second.all('sync_probe')).toHaveLength(47)
    } finally {
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          rmSync(root, { recursive: true, force: true })
          break
        } catch (err) {
          const code = (err as NodeJS.ErrnoException | undefined)?.code
          if ((code === 'ENOTEMPTY' || code === 'EBUSY' || code === 'EPERM') && attempt < 4) {
            await sleep(200 * (attempt + 1))
            continue
          }
          throw err
        }
      }
    }
  }, 20000)
})
