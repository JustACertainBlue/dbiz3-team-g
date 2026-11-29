import { describe, expect, it } from 'vitest'
import { withBookingLocks } from '@/lib/booking/write-lock'

// T005 (AC-BKG-RACE support): critical sections of one Provider never interleave; other Providers do not wait.
// Fixture store: the keys are in-process mutexes with the same keys and order as the PostgreSQL advisory locks.
const tick = () => new Promise(resolve => setTimeout(resolve, 5))
const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'

describe('T005 | withBookingLocks (spec-IAC #38, spec-BKG FR-003 to FR-006)', () => {
  it('runs a second section of the same Provider only after the first has finished', async () => {
    const events: string[] = []
    const section = (name: string) => withBookingLocks({ providerId: P1 }, async () => {
      events.push(`${name}:start`)
      await tick()
      events.push(`${name}:end`)
      return name
    })

    const results = await Promise.all([section('a'), section('b')])

    expect(results).toEqual(['a', 'b'])
    expect(events).toEqual(['a:start', 'a:end', 'b:start', 'b:end'])
  })

  it('does not make a section of another Provider wait', async () => {
    const events: string[] = []
    const section = (providerId: string, name: string) => withBookingLocks({ providerId }, async () => {
      events.push(`${name}:start`)
      await tick()
      events.push(`${name}:end`)
    })

    await Promise.all([section(P1, 'a'), section(P2, 'b')])

    expect(events.slice(0, 2)).toEqual(['a:start', 'b:start'])
  })

  it('releases the lock when a section rejects', async () => {
    const failing = withBookingLocks({ providerId: P1 }, async () => {
      await tick()
      throw new Error('boom')
    })
    const next = withBookingLocks({ providerId: P1 }, () => 'after')

    await expect(failing).rejects.toThrow('boom')
    await expect(next).resolves.toBe('after')
  })
})
