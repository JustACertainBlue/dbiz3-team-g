import { describe, expect, it } from 'vitest'
import { completedToursByExperience, dateFitFor, isDateBlocked } from '@/lib/matching/date-availability'
import { calendarScore, rankCandidates, scoreCandidate, trackRecordScore, NEUTRAL_SCORE } from '@/lib/matching/scoring-engine'
import { dateNotices } from '@/app/ai-matching/matching-view'

// 2027-01-05 and 2027-01-12 are Tuesdays; the workshop opens Tuesdays 08:00–12:00 and runs a 3-hour experience for 10.
const NOW = Date.parse('2026-12-14T05:00:00Z')
const exp = { experience_id: 'e1', provider_id: 'p1', max_participants: 10, duration_minutes: 180 }
const hours = [{ provider_id: 'p1', weekday: 2, local_start: '08:00:00', local_end: '12:00:00' }]
const booking = (status: string, date: string, group = 10, extra: Record<string, unknown> = {}) => ({
  booking_id: `${status}-${date}`, provider_id: 'p1', experience_id: 'e1', status, group_size: group,
  start_at: `${date}T08:00:00+07:00`, end_at: `${date}T11:00:00+07:00`, ...extra,
})
const fit = (bookings: any[], date = '2027-01-05', guests = 8, slots: any[] = []) =>
  dateFitFor(exp, date, guests, { hours, bookings, slots }, NOW)

describe('date availability for matching', () => {
  it('open day, and a day another booking fills (with the next free day)', () => {
    expect(fit([])).toEqual({ state: 'open' })
    // 08:00 taken by Booked; 08:30 / 09:00 also overlap the provider's booking → no start left.
    expect(fit([booking('Booked', '2027-01-05')])).toEqual({ state: 'full', next_open: '2027-01-12' })
    expect(isDateBlocked('full')).toBe(true)
  })

  it('a day blocked only by an On hold booking is "held" and stays visible; Cancelled never blocks', () => {
    expect(fit([booking('On hold', '2027-01-05')])).toEqual({ state: 'held' })
    expect(isDateBlocked('held')).toBe(false)
    expect(fit([booking('Cancelled', '2027-01-05')])).toEqual({ state: 'open' })
  })

  it('no opening hours that weekday is "closed" (kept, scored lower); missing hours or duration is "unknown"', () => {
    expect(fit([], '2027-01-06').state).toBe('closed')
    expect(isDateBlocked('closed')).toBe(false)
    expect(dateFitFor({ ...exp, provider_id: 'p2' }, '2027-01-05', 8, { hours, bookings: [], slots: [] }, NOW)).toEqual({ state: 'unknown' })
    expect(dateFitFor({ ...exp, duration_minutes: 0 }, '2027-01-05', 8, { hours, bookings: [], slots: [] }, NOW)).toEqual({ state: 'unknown' })
    expect(fit([], '2026-12-01').state).toBe('past')
  })

  it('published slots are used when present', () => {
    const slots = [{ experience_id: 'e1', label: 'Sáng', start_time: '08:00', end_time: '11:00', weekdays: '[2]' }]
    expect(fit([], '2027-01-05', 8, slots)).toEqual({ state: 'open' })
    expect(fit([booking('Booked', '2027-01-05', 5)], '2027-01-05', 8, slots).state).toBe('full')
  })

  it('counts completed tours per experience', () => {
    expect(completedToursByExperience([booking('Completed', '2026-11-03'), booking('Completed', '2026-11-10'), booking('Cancelled', '2026-11-17')] as any))
      .toEqual(new Map([['e1', 2]]))
  })
})

describe('new scoring', () => {
  it('a new workshop sits at the neutral score and rises with completed tours', () => {
    expect(trackRecordScore(0)).toBe(NEUTRAL_SCORE)
    expect(trackRecordScore(5)).toBe(85)
    expect(trackRecordScore(20)).toBe(94)
    expect([calendarScore('open'), calendarScore('held'), calendarScore('closed'), calendarScore('unknown')]).toEqual([100, 60, 40, 70])
  })

  it('an open day and more completed tours rank higher; no score comes from the experience name', async () => {
    const base = { provider_id: 'p', craft_type: 'Ceramics', distance_km: 10 }
    const profile = { matching_attributes: [{ type: 'craft_preference', value: 'pottery' }] }
    const lua = await scoreCandidate({ ...base, experience_id: 'a', name: 'Dệt lụa' }, profile)
    const non = await scoreCandidate({ ...base, experience_id: 'b', name: 'Làm nón' }, profile)
    expect(lua.match_score).toBe(non.match_score)
    const ranked = await rankCandidates([
      { ...base, experience_id: 'held', date_state: 'held' },
      { ...base, experience_id: 'open', date_state: 'open' },
      { ...base, experience_id: 'veteran', date_state: 'held', completed_tours: 30 },
    ], profile)
    expect(ranked.map(c => c.experience_id)).toEqual(['open', 'veteran', 'held'])
  })

  it('a workshop of the requested craft always comes before one of another craft', async () => {
    const profile = { matching_attributes: [{ type: 'craft_preference', value: 'silk' }] }
    const ranked = await rankCandidates([
      { experience_id: 'near-other', provider_id: 'p', craft_type: 'Ceramics', distance_km: 1, completed_tours: 50, date_state: 'open' },
      { experience_id: 'far-silk', provider_id: 'p', craft_type: 'Silk/Textile', distance_km: 40 },
    ], profile)
    expect(ranked[0].experience_id).toBe('far-silk')
  })
})

describe('date notices on the page', () => {
  it('names the full workshops with the nearest free day, the held ones and the closed ones', () => {
    expect(dateNotices({
      wanted_date: '2027-01-05',
      date_unavailable: [{ village_name: 'Bát Tràng', next_open: '2027-01-19' }, { village_name: 'Vạn Phúc', next_open: '2027-01-12' }],
      date_unavailable_count: 3,
      date_held: [{ village_name: 'Chuông' }],
      date_closed: [{ village_name: 'Phú Vinh' }],
    })).toEqual([
      '3 xưởng phù hợp (Bát Tràng và Vạn Phúc…) đã kín lịch ngày 5/1 nên mình chưa đưa vào; ngày trống gần nhất là 12/1.',
      'Ngày 5/1 ở Chuông đang có đoàn khác giữ chỗ; nếu họ không xác nhận thì chỗ sẽ trống lại, bạn nên hỏi xưởng trước khi chốt.',
      'Phú Vinh chưa đăng giờ mở cửa cho ngày 5/1, bạn nên hỏi xưởng trước khi chốt.',
    ])
    expect(dateNotices({})).toEqual([])
  })
})
