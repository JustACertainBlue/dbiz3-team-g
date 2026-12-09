import { describe, expect, it } from 'vitest'
import { evaluateSameDayCombination } from '@/lib/matching/same-day-availability'

const crafts = [
  { craft: 'pottery', candidates: [{ provider_id: 'p1', duration_minutes: 60 }] },
  { craft: 'silk', candidates: [{ provider_id: 'p2', duration_minutes: 90 }] },
]

describe('same-day craft availability', () => {
  it('reports a confirmed conflict only when calendar data shows a craft has no opening', () => {
    const result = evaluateSameDayCombination(crafts, '2027-01-04', {
      provider_operating_hours: [
        { provider_id: 'p1', weekday: '1', local_start: '09:00', local_end: '17:00' },
        { provider_id: 'p2', weekday: '2', local_start: '09:00', local_end: '17:00' },
      ],
      bookings: [],
    })
    expect(result).toBe('conflict')
  })

  it('reports unconfirmed when an activity has an opening but travel between providers is not checked', () => {
    const result = evaluateSameDayCombination(crafts, '2027-01-04', {
      provider_operating_hours: [
        { provider_id: 'p1', weekday: '1', local_start: '09:00', local_end: '17:00' },
        { provider_id: 'p2', weekday: '1', local_start: '09:00', local_end: '17:00' },
      ],
      bookings: [],
    })
    expect(result).toBe('unconfirmed')
  })

  it('reports unconfirmed when the catalog has no calendar for a candidate', () => {
    expect(evaluateSameDayCombination(crafts, '2027-01-04', {
      provider_operating_hours: [
        { provider_id: 'p1', weekday: '1', local_start: '09:00', local_end: '17:00' },
      ],
      bookings: [],
    })).toBe('unconfirmed')
  })
})
