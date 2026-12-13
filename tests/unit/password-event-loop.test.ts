import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { verifyPassword } from '@/lib/auth/password'
import { createPasswordPool, type PasswordPool } from '@/lib/auth/password-pool'

// M2 (Cảnh 2 of the 25/11 review video): ten logins at once must not freeze the pages other visitors are loading.
// bcryptjs at cost 12 on the main thread held the event loop for about a second. This test measures the event-loop
// delay while ten cost-12 verifications run together. Cost 12 on purpose (the work factor of real accounts); the
// rest of the suite keeps TEST_COST 4.
const PASSWORD = 'test-only-cost12-fixture-password'
// Test-only fixture, precomputed with bcryptjs at cost 12 (same fixture as password-cost.test.ts). Not a real password.
const HASH_2B = '$2b$12$3KqW8v4obeJUQaSWErdeou/nZOQUjbPxuqs5iwHCJDu1n51jvq1jS'

// H22 (flaky on main): when other test runs load the machine, (a) ten cost-12 hashes on two workers can pass the pool's 10 s
// production timeout (PasswordBusyError, not a wrong answer), and (b) the event loop is slow for everyone, hashing or not.
// So the test (a) runs verifyPassword on its own pool with a long timeout (the 10 s rule is the product's busy answer, tested
// elsewhere, not what this test is about) and (b) compares the delay WHILE hashing with the delay of a quiet window measured
// just before on the same machine: hashing may add at most 100 ms to p99. The old main-thread bcrypt held the loop for the
// whole hash (hundreds of ms per call), so it still fails this bound.
// Event-loop delay is sampled with a 10 ms interval timer: each sample is how late the timer fired. (H22: the original
// monitorEventLoopDelay histogram recorded no late sample when bcrypt ran on the main thread here, Node 24 / vitest forks,
// so the old test also passed with main-thread bcrypt. Checked with that mutant: this sampler catches it.)
const p99During = async (work: () => Promise<unknown>) => {
  const late: number[] = []
  let last = performance.now()
  const timer = setInterval(() => { const now = performance.now(); late.push(Math.max(0, now - last - 10)); last = now }, 10)
  const result = await work()
  await new Promise(resolve => setTimeout(resolve, 50)) // let a timer that was held up fire and be counted
  clearInterval(timer)
  const sorted = [...late].sort((x, y) => x - y)
  return { result, p99Ms: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] ?? 0, maxMs: sorted.at(-1) ?? 0 }
}

describe('M2 | password checks do not block the event loop', () => {
  const holder = globalThis as typeof globalThis & { __habPasswordPool?: PasswordPool }
  let previous: PasswordPool | undefined
  beforeAll(() => { previous = holder.__habPasswordPool; holder.__habPasswordPool = createPasswordPool({ timeoutMs: 120_000 }) })
  afterAll(async () => { await holder.__habPasswordPool?.close(); holder.__habPasswordPool = previous })

  it('ten concurrent cost-12 verifications add less than 100 ms to event-loop delay p99 (compared with a quiet window)', async () => {
    await new Promise(resolve => setTimeout(resolve, 50)) // settle before measuring
    const quiet = await p99During(() => new Promise(resolve => setTimeout(resolve, 1_000)))
    const busy = await p99During(() => Promise.all(Array.from({ length: 10 }, (_, i) => verifyPassword(i % 2 ? PASSWORD : 'wrong-test-only-password', HASH_2B))))
    expect(busy.result).toEqual(Array.from({ length: 10 }, (_, i) => i % 2 === 1))
    console.info(`event-loop delay p99: quiet ${quiet.p99Ms.toFixed(1)} ms, hashing ${busy.p99Ms.toFixed(1)} ms (max ${busy.maxMs.toFixed(1)} ms)`)
    expect(busy.p99Ms - quiet.p99Ms).toBeLessThan(100)
  }, 180_000)
})
