// Cross-team test 20/12, sheet of Trúc Linh (round 4).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { unreadTotal } from '@/app/components/header/unread'

// PQ-12 / PQ-04: the unread number on the Tin nhắn icon was read only when the page changed, so a new message (or the booking
// card a workshop's new booking writes into the Chat) showed only after a click.
describe('PQ-12 / PQ-04: the Tin nhắn badge follows new messages without a page change', () => {
  it('adds the unread counts of the summary', () => {
    expect(unreadTotal([{ unread_count: 2 }, { unread_count: 0 }, { unread_count: '3' as unknown as number }, {}])).toBe(5)
    expect(unreadTotal(undefined)).toBe(0)
  })
  it('the header reads the summary again with the shared 15 s poller (stops while the tab is hidden)', () => {
    const header = readFileSync('src/app/components/SessionHeader.tsx', 'utf8')
    expect(header).toMatch(/usePolling\(/)
    expect(header).toMatch(/\/api\/iac\/chats\?view=summary/)
  })
})

import { needsYou, type QueueRow } from '@/lib/adm/v3-review-queue'

// PQ-09: the "Hồ sơ cần bạn xem" box of the Department showed the 3 OLDEST pending items, workshops it cannot decide included,
// so a company that had just sent a tax-id change was not there; it was only in "Duyệt hồ sơ".
describe('PQ-09: the overview box lists what this admin can decide, newest first', () => {
  const row = (key: string, submitted: string, canDecide = true, processed = false) =>
    ({ key, submitted, canDecide, processed }) as unknown as QueueRow
  const rows = [row('old', '2026-09-01'), row('workshop', '2026-12-19', false), row('mid', '2026-11-01'), row('done', '2026-12-20', true, true), row('new', '2026-12-20')]
  it('keeps decidable pending items, newest first, at most 3, and counts them all', () => {
    const box = needsYou(rows)
    expect(box.rows.map(r => r.key)).toEqual(['new', 'mid', 'old'])
    expect(box.total).toBe(3)
    expect(needsYou([...rows, row('n2', '2026-12-21'), row('n3', '2026-12-21T05:00:00Z')]).rows.map(r => r.key)).toEqual(['n3', 'n2', 'new'])
  })
  it('the overview page uses it', () => {
    expect(readFileSync('src/app/admin/page.tsx', 'utf8')).toMatch(/needsYou\(queue\.rows\)/)
  })
})
