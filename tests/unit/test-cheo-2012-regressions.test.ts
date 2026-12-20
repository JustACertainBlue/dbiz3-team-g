import { describe, expect, it } from 'vitest'
import { userMessage } from '@/lib/prf/user-message'
import { experienceLoginHref } from '@/app/explore/v3/login-href'
import { setDayOpen } from '@/lib/prf/provider-edit-form'

// Cross-team test 20/12/2026 (Test-cheo-Hanoi-Artisan-Bridge): regressions of the Fail cases fixed on fix/cross-test-2012.
// The AI cases of the same sheet are covered by PR #416 (tests/integration/ait-manual-sheet-2012.test.ts).

describe('EX-14: sign-in from an experience comes back to it', () => {
  it('links to /login with the experience, day and group size as next', () => {
    const href = experienceLoginHref('abc-1', { date: '2026-12-27', guests: 20 })
    expect(href.startsWith('/login?next=')).toBe(true)
    expect(decodeURIComponent(href.slice('/login?next='.length))).toBe('/explore/experiences/abc-1?date=2026-12-27&guests=20')
    expect(experienceLoginHref('abc-1')).toBe(`/login?next=${encodeURIComponent('/explore/experiences/abc-1')}`)
  })
})

describe('EX-07: a day closed and opened again in the form keeps its hours', () => {
  const week = [{ weekday: 1, local_start: '07:00', local_end: '16:00' }, { weekday: 2, local_start: '07:00', local_end: '16:00' }]
  it('takes the hours the day had when the form opened', () => {
    const before = [...week, { weekday: 7, local_start: '06:30', local_end: '11:30' }]
    expect(setDayOpen(week, 7, true, before).find(row => row.weekday === 7)).toEqual({ weekday: 7, local_start: '06:30', local_end: '11:30' })
  })
  it('a day that was closed before still opens with 08:00-17:00', () => {
    expect(setDayOpen(week, 7, true).find(row => row.weekday === 7)).toEqual({ weekday: 7, local_start: '08:00', local_end: '17:00' })
  })
})

describe('EX-01: messages on the experience screens', () => {
  it('drops the rule code and says known messages in Vietnamese', () => {
    expect(userMessage('Image must be at least 800 px wide (BR-008)')).toBe('Ảnh cần rộng ít nhất 800 px.')
    expect(userMessage('Cần ít nhất một ca trong ngày (BR-020)')).toBe('Cần ít nhất một ca trong ngày')
    expect(userMessage('Internal Server Error')).toBe('Hệ thống đang gặp lỗi, bạn thử lại sau ít phút nhé.')
    expect(userMessage('', 'Không thể xử lý.')).toBe('Không thể xử lý.')
    expect(userMessage('Something new')).toBe('Something new')
  })
})
