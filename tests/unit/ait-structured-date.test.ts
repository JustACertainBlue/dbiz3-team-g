import { describe, expect, it } from 'vitest'
import { resolveStructuredDate } from '@/lib/ai/tour-date'

describe('pure structured date resolution in Asia/Ho_Chi_Minh', () => {
  // Tuesday, 2026-12-08 (Asia/Ho_Chi_Minh)
  const tuesdayDec8 = new Date('2026-12-08T02:00:00Z')

  it('resolves "thứ bảy này", "cuối tuần sau", "tháng sau", "20/12", and "05/01"', () => {
    expect(resolveStructuredDate({ kind: 'weekday', weekday: 'sat', which: 'this' }, tuesdayDec8)).toEqual({
      iso: '2026-12-12',
    })
    expect(resolveStructuredDate({ kind: 'weekend', which: 'next' }, tuesdayDec8)).toEqual({
      iso: '2026-12-19',
    })
    expect(resolveStructuredDate({ kind: 'relative_month', which: 'next', day: null }, tuesdayDec8)).toEqual({
      iso: '2027-01-01',
    })
    expect(resolveStructuredDate({ kind: 'absolute', day: 20, month: 12, year: null }, tuesdayDec8)).toEqual({
      iso: '2026-12-20',
    })
    expect(resolveStructuredDate({ kind: 'absolute', day: 5, month: 1, year: null }, tuesdayDec8)).toEqual({
      iso: '2027-01-05',
    })
  })

  it('rejects explicit past years and invalid calendar dates', () => {
    expect(resolveStructuredDate({ kind: 'absolute', day: 10, month: 10, year: 2026 }, tuesdayDec8)).toEqual({
      error: 'past_date',
      display: '10/10/2026',
    })
    expect(resolveStructuredDate({ kind: 'absolute', day: 31, month: 2, year: null }, tuesdayDec8)).toEqual({
      error: 'invalid_date',
      display: '31/02',
    })
  })
})
