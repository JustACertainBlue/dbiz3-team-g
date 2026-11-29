// T006: Chat writes and Booking writes of one Agency–Provider pair meet on the pair key (research R4, Q9).
import { describe, expect, it } from 'vitest'
import { withChatWriteLock } from '@/lib/iac/chat-lock'
import { withBookingLocks } from '@/lib/booking/write-lock'

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const P = '11111111-1111-4111-8111-111111111111'

describe('T006 | shared pair lock (spec-IAC #38, spec-BKG FR-008)', () => {
  it('a paused Chat write delays a later Booking write of the same pair until it resumes', async () => {
    const order: string[] = []
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const chat = withChatWriteLock({ agencyId: A, providerId: P }, async () => { await gate; order.push('chat') })
    const booking = withBookingLocks({ providerId: P, agencyId: A }, () => { order.push('booking') })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(order).toEqual([])
    release()
    await Promise.all([chat, booking])
    expect(order).toEqual(['chat', 'booking'])
  })

  it('a Chat write of another pair does not wait', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const chat = withChatWriteLock({ agencyId: A, providerId: P }, async () => { await gate })
    const other = await withChatWriteLock({ agencyId: A, providerId: '22222222-2222-4222-8222-222222222222' }, () => 'free')
    expect(other).toBe('free')
    release()
    await chat
  })
})
