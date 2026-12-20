/**
 * H29 Việc 4 (Khánh Linh 20/12): Ghép tour AI with a tour date whose remaining slots all start within 24 hours (today, or early
 * tomorrow). The same rule as booking (spec-BKG BR-004, HOLD_CUTOFF_HOURS, H27 dayAvailability holdCutoffHours):
 * - the day is "soon": not ranked as a bookable day (neutral calendar score, as an unknown calendar), still shown;
 * - the card says "Ngày này còn dưới 24 giờ, hãy nhắn xưởng để hỏi trực tiếp."; the schedule fact for the AI no longer says "Còn trống";
 * - a several-craft day in that window gets the same sentence instead of "chưa xác nhận".
 * No other scoring changes.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { dateFitFor, dateNoteFor, isDateBlocked, SOON_DAY_NOTE } from '@/lib/matching/date-availability'
import { evaluateSameDayCombination } from '@/lib/matching/same-day-availability'
import { calendarScore, NEUTRAL_SCORE } from '@/lib/matching/scoring-engine'
import { matchingNotices, matchResultsView } from '@/app/ai-matching/matching-view'

// 2027-01-05 is a Tuesday; the workshop opens Tuesdays 08:00–12:00 and runs a 3-hour experience for 10 (starts 08:00, 08:30, 09:00).
const exp = { experience_id: 'e1', provider_id: 'p1', max_participants: 10, duration_minutes: 180 }
const hours = [{ provider_id: 'p1', weekday: 2, local_start: '08:00:00', local_end: '12:00:00' }]
const at = (iso: string) => Date.parse(iso)
const fit = (now: number, date = '2027-01-05') => dateFitFor(exp, date, 8, { hours, bookings: [], slots: [] }, now)

describe('H29 date state "soon"', () => {
  it('same day, every remaining start within 24 h → soon (not hidden)', () => {
    expect(fit(at('2027-01-05T07:30:00+07:00'))).toEqual({ state: 'soon' })
    expect(isDateBlocked('soon')).toBe(false)
  })

  it('the evening before, all starts within 24 h → soon; two days before → open', () => {
    expect(fit(at('2027-01-04T09:30:00+07:00'))).toEqual({ state: 'soon' })
    expect(fit(at('2027-01-03T09:30:00+07:00'))).toEqual({ state: 'open' })
  })

  it('some starts still 24 h ahead → open (they can be held)', () => {
    expect(fit(at('2027-01-04T08:15:00+07:00'))).toEqual({ state: 'open' })
  })

  it('every start already begun → past, as before (hidden)', () => {
    expect(fit(at('2027-01-05T09:30:00+07:00')).state).toBe('past')
  })

  it('a soon day scores like an unknown calendar; open / held / closed keep their scores', () => {
    expect(calendarScore('soon')).toBe(NEUTRAL_SCORE)
    expect([calendarScore('open'), calendarScore('held'), calendarScore('closed'), calendarScore('unknown')]).toEqual([100, 60, 40, NEUTRAL_SCORE])
  })

  it('the card note', () => {
    expect(SOON_DAY_NOTE).toBe('Ngày này còn dưới 24 giờ, hãy nhắn xưởng để hỏi trực tiếp.')
    expect(dateNoteFor('soon')).toBe(SOON_DAY_NOTE)
    for (const state of ['open', 'held', 'closed', 'unknown', 'full', 'past', undefined]) expect(dateNoteFor(state)).toBeUndefined()
  })
})

describe('H29 matching response and page', () => {
  it('a recommendation keeps date_note through the view', () => {
    const body = { top_matches: [{ experience_id: 'e1', provider_id: 'p1', experience_name: 'Gốm', date_note: SOON_DAY_NOTE }], additional_suggestions: [{ experience_id: 'e2', provider_id: 'p2' }] }
    const view = matchResultsView(body)
    expect(view.top[0].date_note).toBe(SOON_DAY_NOTE)
    expect(view.additional[0].date_note).toBeUndefined()
  })

  it('the route adds the note to top and additional cards and replaces the schedule fact of a soon day', () => {
    const route = readFileSync('src/app/api/ait/matching/route.ts', 'utf8')
    expect(route.match(/withDateNote\(withFitReason\(/g)).toHaveLength(2)
    expect(route).toMatch(/fit\.state === 'soon'[\s\S]{0,200}schedule: SOON_DAY_NOTE/)
    expect(route).toMatch(/evaluateSameDayCombination\([\s\S]*?exploreSeed,\s*nowMs,?\s*\)/)
  })

  it('the card draws the note', () => {
    const page = readFileSync('src/app/ai-matching/page.tsx', 'utf8')
    expect(page).toMatch(/\{rec\.date_note && <p className="aim__card-note"[^>]*>\{rec\.date_note\}<\/p>\}/)
  })

  it('a several-craft day in the 24 h window: "soon" and the same sentence', () => {
    const crafts = [
      { craft: 'pottery', candidates: [{ provider_id: 'p1', duration_minutes: 60 }] },
      { craft: 'silk', candidates: [{ provider_id: 'p2', duration_minutes: 60 }] },
    ]
    const calendar = {
      provider_operating_hours: [
        { provider_id: 'p1', weekday: '1', local_start: '09:00', local_end: '17:00' },
        { provider_id: 'p2', weekday: '1', local_start: '09:00', local_end: '17:00' },
      ],
      bookings: [],
    }
    expect(evaluateSameDayCombination(crafts, '2027-01-04', calendar, at('2027-01-04T08:00:00+07:00'))).toBe('soon')
    expect(evaluateSameDayCombination(crafts, '2027-01-04', calendar, at('2027-01-01T08:00:00+07:00'))).toBe('unconfirmed')
    expect(evaluateSameDayCombination(crafts, '2027-01-04', calendar)).toBe('unconfirmed')
    expect(matchingNotices({ same_day_combination: 'soon' })).toContain(SOON_DAY_NOTE)
    expect(matchingNotices({ same_day_combination: 'soon' }).join(' ')).not.toContain('chưa xác nhận')
  })
})
