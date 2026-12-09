import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import bcrypt from 'bcryptjs'
import { createPasswordPool, PasswordBusyError } from '@/lib/auth/password-pool'
import { hashPassword, verifyPassword } from '@/lib/auth/password'

// M2: the worker pool behind hashPassword / verifyPassword. Compatible with every hash already stored
// ($2a / $2b, cost 12); queue full, timeout and a dead worker are NOT reported as "wrong password".
const PASSWORD = 'test-only-cost12-fixture-password' // test-only fixture, not a real password
const HASH_2B = '$2b$12$3KqW8v4obeJUQaSWErdeou/nZOQUjbPxuqs5iwHCJDu1n51jvq1jS'
const HASH_2A = HASH_2B.replace('$2b$', '$2a$') // same digest layout; the two prefixes only differ for non-ASCII/long inputs
const HANG = `const { parentPort } = require('node:worker_threads'); parentPort.on('message', () => {})`
const CRASH = `const { parentPort } = require('node:worker_threads'); parentPort.on('message', () => { throw new Error('boom') })`
const pools: Array<{ close(): Promise<void> }> = []
const track = <T extends { close(): Promise<void> }>(pool: T) => (pools.push(pool), pool)
afterEach(async () => { await Promise.all(pools.splice(0).map(pool => pool.close())); vi.restoreAllMocks() })

describe('M2 | password pool', () => {
  it('verifies stored $2a and $2b cost-12 hashes, right and wrong', async () => {
    // generous timeout: under the full parallel suite a cost-12 check can take seconds; the pool timeout is not what is tested here
    const pool = track(createPasswordPool({ size: 1, timeoutMs: 120_000 }))
    expect(bcrypt.getRounds(HASH_2A)).toBe(12)
    for (const hash of [HASH_2B, HASH_2A]) {
      expect(await pool.compare(PASSWORD, hash)).toBe(true)
      expect(await pool.compare('wrong-test-only-password', hash)).toBe(false)
    }
  }, 120_000)

  it('hashes with the requested cost and the hash verifies with plain bcryptjs', async () => {
    const pool = track(createPasswordPool({ size: 1 }))
    const hash = await pool.hash('Secure123!', 4)
    expect(bcrypt.getRounds(hash)).toBe(4)
    expect(bcrypt.compareSync('Secure123!', hash)).toBe(true)
    expect(await hashPassword('Secure123!')).toMatch(/^\$2[ab]\$04\$/) // TEST_COST under NODE_ENV=test
    expect(await verifyPassword('Secure123!', hash)).toBe(true)
  })

  it('a full queue is refused as busy, not as a wrong password', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const pool = track(createPasswordPool({ size: 1, maxQueue: 1, timeoutMs: 5_000, workerSource: HANG }))
    const first = pool.compare('secret-plain-text', HASH_2B), second = pool.compare('secret-plain-text', HASH_2B)
    first.catch(() => {}); second.catch(() => {})
    await expect(pool.compare('secret-plain-text', HASH_2B)).rejects.toBeInstanceOf(PasswordBusyError)
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-plain-text')
    expect(JSON.stringify(warn.mock.calls)).not.toContain(HASH_2B)
    expect(warn).toHaveBeenCalled()
  })

  it('a job that exceeds the timeout is refused as busy and the stuck worker is replaced', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const pool = track(createPasswordPool({ size: 1, timeoutMs: 200, workerSource: HANG }))
    await expect(pool.compare('secret-plain-text', HASH_2B)).rejects.toBeInstanceOf(PasswordBusyError)
    expect(warn).toHaveBeenCalled()
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-plain-text')
  })

  it('a crashing worker rejects the job (never hangs, never "false") and the pool keeps working', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const pool = track(createPasswordPool({ size: 1, timeoutMs: 5_000, workerSource: CRASH }))
    await expect(pool.compare('secret-plain-text', HASH_2B)).rejects.toBeInstanceOf(PasswordBusyError)
    await expect(pool.compare('secret-plain-text', HASH_2B)).rejects.toBeInstanceOf(PasswordBusyError) // a fresh worker took the next job
  })

  it('resolves bcryptjs inside the worker, never with createRequire().resolve() in the parent (webpack turns that into a number)', () => {
    const source = readFileSync('src/lib/auth/password-pool.ts', 'utf8').split('\n').filter(line => !line.trim().startsWith('//')).join('\n')
    expect(source).not.toMatch(/createRequire\([^)]*\)\.resolve|require\.resolve/)
    expect(source).toContain("createRequire(workerData.cwd + '/package.json')('bcryptjs')")
  })

  it('PasswordBusyError carries 503 and a Retry-After', () => {
    const error = new PasswordBusyError('queue full')
    expect(error.status).toBe(503)
    expect(error.retryAfterSeconds).toBeGreaterThan(0)
  })
})
