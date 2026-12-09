import { monitorEventLoopDelay } from 'node:perf_hooks'
import { describe, expect, it } from 'vitest'
import { verifyPassword } from '@/lib/auth/password'

// M2 (Cảnh 2 of the 25/11 review video): ten logins at once must not freeze the pages other visitors are loading.
// bcryptjs at cost 12 on the main thread held the event loop for about a second. This test measures the event-loop
// delay while ten cost-12 verifications run together. Cost 12 on purpose (the work factor of real accounts); the
// rest of the suite keeps TEST_COST 4.
const PASSWORD = 'test-only-cost12-fixture-password'
// Test-only fixture, precomputed with bcryptjs at cost 12 (same fixture as password-cost.test.ts). Not a real password.
const HASH_2B = '$2b$12$3KqW8v4obeJUQaSWErdeou/nZOQUjbPxuqs5iwHCJDu1n51jvq1jS'

describe('M2 | password checks do not block the event loop', () => {
  it('ten concurrent cost-12 verifications keep event-loop delay p99 under 100 ms', async () => {
    const histogram = monitorEventLoopDelay({ resolution: 10 })
    await new Promise(resolve => setTimeout(resolve, 50)) // settle before measuring
    histogram.enable()
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => verifyPassword(i % 2 ? PASSWORD : 'wrong-test-only-password', HASH_2B)))
    histogram.disable()
    expect(results).toEqual(Array.from({ length: 10 }, (_, i) => i % 2 === 1))
    const p99Ms = histogram.percentile(99) / 1e6
    console.info(`event-loop delay p99 = ${p99Ms.toFixed(1)} ms, max = ${(histogram.max / 1e6).toFixed(1)} ms`)
    expect(p99Ms).toBeLessThan(100)
  }, 60_000)
})
