import { describe, expect, it } from 'vitest'
import { dayAvailability, nextOpenDate } from '@/lib/booking/day-availability'

// Xưởng B #4: one rule for "the day is closed / past / full", shared with the server checks (operating hours, slots, conflicts).
const hours = [1, 2, 3, 4, 5, 6].map(weekday => ({ weekday, local_start: '08:00:00', local_end: '17:00:00' })) // closed on Sunday (7)
const slots = [{ label: 'Ca sáng', start: '09:00', end: '10:00', weekdays: [1, 2, 3, 4, 5, 6] }, { label: 'Ca chiều', start: '14:00', end: '15:00', weekdays: [2] }]
const experience = { experience_id: 'e1', max_participants: 12 }
const NOW = Date.parse('2026-11-30T08:00:00+07:00') // Monday
const base = { experience, slots, hours, bookings: [], now: NOW, duration: 60, guests: 1 }
const booking = (start: string, end: string, status = 'On hold') => ({ booking_id: 'b1', provider_id: 'p1', experience_id: 'e1', status, start_at: start, end_at: end, group_size: '5' })

describe('dayAvailability', () => {
  it('an open weekday lists the slot starts of that weekday', () => {
    expect(dayAvailability({ ...base, date: '2026-12-01' })).toEqual({ state: 'open', starts: ['09:00', '14:00'] }) // Tuesday
    expect(dayAvailability({ ...base, date: '2026-12-02' })).toEqual({ state: 'open', starts: ['09:00'] })
  })
  it('Sunday has no operating hours: closed', () => {
    expect(dayAvailability({ ...base, date: '2026-12-06' })).toEqual({ state: 'closed', starts: [] })
  })
  it('a weekday on which the experience has no slot: closed', () => {
    const only = [{ label: 'x', start: '09:00', end: '10:00', weekdays: [2] }]
    expect(dayAvailability({ ...base, slots: only, date: '2026-12-02' }).state).toBe('closed')
  })
  it('a past date is past', () => {
    expect(dayAvailability({ ...base, date: '2026-11-29' }).state).toBe('past')
  })
  it('today after the last slot started is past, before it is open', () => {
    expect(dayAvailability({ ...base, date: '2026-11-30', now: Date.parse('2026-11-30T16:00:00+07:00') }).state).toBe('past')
    expect(dayAvailability({ ...base, date: '2026-11-30' })).toEqual({ state: 'open', starts: ['09:00'] })
  })
  it('every slot taken by an On hold booking: full; a Cancelled one does not block', () => {
    const taken = [booking('2026-12-02T09:00:00+07:00', '2026-12-02T10:00:00+07:00')]
    expect(dayAvailability({ ...base, bookings: taken, date: '2026-12-02' })).toEqual({ state: 'full', starts: [] })
    const freed = [booking('2026-12-02T09:00:00+07:00', '2026-12-02T10:00:00+07:00', 'Cancelled')]
    expect(dayAvailability({ ...base, bookings: freed, date: '2026-12-02' }).state).toBe('open')
  })
  it('a slot that does not fit the operating hours is not offered', () => {
    const tight = [{ weekday: 2, local_start: '08:00:00', local_end: '12:00:00' }]
    expect(dayAvailability({ ...base, hours: tight, date: '2026-12-01' })).toEqual({ state: 'open', starts: ['09:00'] })
  })
  it('an experience without slots is open on any operating day, with no list of starts', () => {
    expect(dayAvailability({ ...base, slots: [], date: '2026-12-02' })).toEqual({ state: 'open', starts: [] })
    expect(dayAvailability({ ...base, slots: [], date: '2026-12-06' }).state).toBe('closed')
  })
  it('an empty or invalid date shows no state', () => {
    expect(dayAvailability({ ...base, date: '' })).toEqual({ state: 'none', starts: [] })
  })
})

describe('nextOpenDate', () => {
  it('is the nearest day within 30 days that still has a free slot', () => {
    expect(nextOpenDate(base)).toBe('2026-11-30') // today, 09:00 still ahead
    expect(nextOpenDate({ ...base, now: Date.parse('2026-11-30T16:00:00+07:00') })).toBe('2026-12-01')
  })
  it('Sunday is skipped', () => {
    expect(nextOpenDate({ ...base, now: Date.parse('2026-12-06T07:00:00+07:00') })).toBe('2026-12-07')
  })
  it('nothing in 30 days: empty', () => {
    expect(nextOpenDate({ ...base, hours: [] })).toBe('')
  })
})
