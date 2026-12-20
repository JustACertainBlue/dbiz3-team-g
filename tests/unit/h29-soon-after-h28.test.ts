/**
 * H29 after H28 merged (Khánh Linh 20/12):
 * - Q6: a viewer who is not a Tour Agency (Guest, or signed in as workshop / UBND / Sở) sees only the SoonNotice explanation
 *   line under the slot table, without the "Nhắn xưởng" button (Việc 1: no chat entry for them).
 * - Boundary of the 24 h rule: exactly 24 h 00 before the start → 'soon', POST /api/bkg/requests 409;
 *   24 h 00 + 1 minute → 'open', 201.
 *   Why the exact 24 h is refused: the hold would end at min(created + 72 h, start − 24 h) = created itself, and a hold must end
 *   strictly after it was created (holdEndsAt returns null when start − 24 h <= created; DB CHECK hold_expires_at > created_at).
 * - RequestButton: a 409 SLOT_UNAVAILABLE reloads the day's slots once from /api/bkg/requests/slots (the slot that just became
 *   "soon" shows locked with the SoonNotice); the error box keeps a Vietnamese sentence. The request path's English
 *   "Slot Unavailable: this is not a free slot…" becomes "Ca này không còn trống. Hãy chọn ca khác.".
 * - AI matching several crafts: the 24 h boundary is slotTiming's (a start exactly 24 h away is not open).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: 'agency' }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }))

import { NextRequest } from 'next/server'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { createBookingRequest } from '@/lib/booking/booking-request'
import { holdEndsAt, slotTiming } from '@/lib/provider/hold-hours'
import { POST as postRequest } from '@/app/api/bkg/requests/route'
import SlotTable from '@/app/explore/experiences/[id]/SlotTable'
import RequestButton, { REQUEST_SLOT_GONE, requestFailure } from '@/app/explore/v3/RequestButton'
import { evaluateSameDayCombination } from '@/lib/matching/same-day-availability'
import type { SlotRow } from '@/lib/explore/v3-detail'
import { addSlots } from '../helpers/slots'

const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const MONDAY = '2026-11-30' // demo workshop open on Mondays; Ca sáng 09:00–10:00
const START = Date.parse('2026-11-30T09:00:00+07:00')
const HOUR = 3_600_000
const NOTICE = 'Ca bắt đầu trong vòng 24 giờ không gửi yêu cầu được. Nhắn xưởng để hỏi trực tiếp.'
const CHAT_BUTTON = /class="v3-soon__btn"/

describe('H29 Q6 | SoonNotice for viewers who are not a Tour Agency', () => {
  const row = (id: string, label: string, time: string, soon?: boolean): SlotRow => ({ id, label, time, minutes: 60, fit: '', free: true, ...(soon === undefined ? {} : { soon }) })
  const render = (isAgency: boolean, slots: SlotRow[]) => renderToStaticMarkup(React.createElement(SlotTable, { experienceId: 'e1', date: MONDAY, name: 'Gốm', slots, guests: 10, max: 14,
    price: { kind: 'group', guests: 10, total: 2000000, old: null, note: '' } as never, perGuest: [], guide: false, cancel: '', isAgency, dateLong: 'Thứ Hai, 30/11/2026', week: '' }))
  const soonDay = [row('a', 'Ca sáng', '09:00 – 10:00', true), row('b', 'Ca chiều', '14:00 – 15:00', false)]

  it('not an Agency: the explanation line only, no "Nhắn xưởng" button; "Đăng nhập để đặt chỗ" stays', () => {
    const markup = render(false, soonDay)
    expect(markup).toContain(NOTICE)
    expect(markup).not.toMatch(CHAT_BUTTON)
    expect(markup).not.toContain('>Nhắn xưởng<')
    expect(markup).toContain('Đăng nhập để đặt chỗ')
  })
  it('Agency: unchanged, the line and the "Nhắn xưởng" button', () => {
    const markup = render(true, soonDay)
    expect(markup).toContain(NOTICE)
    expect(markup).toMatch(CHAT_BUTTON)
  })
  it('no soon slot: no notice for anyone', () => {
    expect(render(false, [row('b', 'Ca chiều', '14:00 – 15:00', false)])).not.toContain(NOTICE)
  })
})

describe('H29 | the 24 h boundary (hold ends at creation time → refused)', () => {
  it('slotTiming and holdEndsAt: 24 h 00 → soon / no hold; 24 h 01 → open / hold one minute after creation', () => {
    expect(slotTiming(START - 24 * HOUR, START)).toBe('soon')
    expect(holdEndsAt(START - 24 * HOUR, START)).toBeNull()
    expect(slotTiming(START - 24 * HOUR - 60_000, START)).toBe('open')
    expect(holdEndsAt(START - 24 * HOUR - 60_000, START)).toBe(START - 24 * HOUR)
  })

  describe('POST /api/bkg/requests', () => {
    beforeEach(() => { demoRepository().reset(); addSlots(); vi.useFakeTimers({ toFake: ['Date'] }) })
    afterEach(() => { vi.useRealTimers() })
    const post = () => postRequest(new NextRequest('http://localhost/api/bkg/requests', {
      method: 'POST', headers: { 'content-type': 'application/json', cookie: 'hab_demo_account=agency' },
      body: JSON.stringify({ experience_id: EXPERIENCE, date: MONDAY, slot_start: '09:00', slot_end: '10:00', group_size: 10, note: '' }),
    }))
    it('exactly 24 h 00 before the start: 409 SLOT_UNAVAILABLE', async () => {
      vi.setSystemTime(new Date(START - 24 * HOUR))
      const response = await post()
      expect(response.status).toBe(409)
      expect((await response.json()).error.code).toBe('SLOT_UNAVAILABLE')
    })
    it('24 h 00 + 1 minute before the start: 201', async () => {
      vi.setSystemTime(new Date(START - 24 * HOUR - 60_000))
      expect((await post()).status).toBe(201)
    })
  })
})

describe('H29 | RequestButton after a 409', () => {
  beforeEach(() => { demoRepository().reset(); addSlots() })

  it('the request path says in Vietnamese that the slot is no longer free', async () => {
    expect(REQUEST_SLOT_GONE).toBe('Ca này không còn trống. Hãy chọn ca khác.')
    const error = await createBookingRequest(DEMO_IDENTITIES.agency, { experience_id: EXPERIENCE, date: MONDAY, slot_start: '11:00', slot_end: '12:00', group_size: 10, note: '' },
      { now: () => new Date('2026-11-21T09:00:00+07:00') }).then(() => null, (e: { code?: string; message?: string }) => e)
    expect(error).toMatchObject({ code: 'SLOT_UNAVAILABLE', message: REQUEST_SLOT_GONE })
  })
  it('requestFailure: 409 SLOT_UNAVAILABLE reloads the slots and keeps the Vietnamese server sentence; other errors do not reload', () => {
    expect(requestFailure(409, { error: { code: 'SLOT_UNAVAILABLE', message: 'Ca này bắt đầu trong vòng 24 giờ nên không gửi được yêu cầu. Hãy nhắn xưởng để trao đổi.' } }))
      .toEqual({ reloadSlots: true, message: 'Ca này bắt đầu trong vòng 24 giờ nên không gửi được yêu cầu. Hãy nhắn xưởng để trao đổi.' })
    expect(requestFailure(409, { error: { code: 'SLOT_UNAVAILABLE', message: 'Slot Unavailable: the time slot is full' } })).toEqual({ reloadSlots: true, message: REQUEST_SLOT_GONE })
    expect(requestFailure(409, { error: { code: 'SLOT_UNAVAILABLE' } })).toEqual({ reloadSlots: true, message: REQUEST_SLOT_GONE })
    expect(requestFailure(400, { error: { code: 'VALIDATION_ERROR', message: 'Số khách không hợp lệ' } }).reloadSlots).toBe(false)
  })
  it('the dialog reloads the day once through the same /slots fetch (a reload counter in the effect, also past the test seam)', () => {
    const source = readFileSync('src/app/explore/v3/RequestButton.tsx', 'utf8')
    expect(source.match(/\/api\/bkg\/requests\/slots\?/g)).toHaveLength(1)
    expect(source).toMatch(/if \(failure\.reloadSlots\) setReload\(n => n \+ 1\)/)
    // after #333 (SYS-02) merged: its pastDay guard sits in the same condition and dependency list
    expect(source).toMatch(/\}, \[open, day, pastDay, experienceId, initialSlots, reload\]\)/)
    expect(source).toMatch(/if \(!open \|\| !day \|\| pastDay \|\| \(initialSlots && reload === 0\)\) return/)
  })

  it('SYS-02 + H28: a day carried from Ghép tour AI with only slots within 24 h keeps date and guests but stays locked', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-29T12:00:00+07:00'))
    try {
      const markup = renderToStaticMarkup(React.createElement(RequestButton, {
        experiences: [{ id: 'e1', name: 'Gốm', max: 30 }], date: MONDAY, guests: 20, initialOpen: true, slotTime: '09:00',
        initialSlots: [{ start: '09:00', end: '10:00', label: 'Ca sáng', soon: true }],
      }))
      expect(markup).toContain(`value="${MONDAY}"`)
      expect(markup).toContain('value="20"')
      expect(markup).toContain(NOTICE)
      expect(markup).not.toContain('Ngày đã chọn đã qua')
      expect(markup).not.toMatch(/<option[^>]*selected[^>]*value="09:00"|<option[^>]*value="09:00"[^>]*selected/)
      expect(markup).toMatch(/<button type="submit"[^>]*disabled=""/)
    } finally { vi.useRealTimers() }
  })
})

describe('H29 | AI matching several crafts uses the slotTiming boundary', () => {
  // two crafts (a single craft is never checked); p2 is open all afternoon, so p1's 09:00 start decides
  const crafts = [{ craft: 'pottery', candidates: [{ provider_id: 'p1', duration_minutes: 60 }] }, { craft: 'silk', candidates: [{ provider_id: 'p2', duration_minutes: 60 }] }]
  const calendar = { provider_operating_hours: [
    { provider_id: 'p1', weekday: '1', local_start: '09:00', local_end: '10:00' },
    { provider_id: 'p2', weekday: '1', local_start: '13:00', local_end: '17:00' },
  ], bookings: [] }
  it('the only start exactly 24 h away is soon; one minute earlier it is not', () => {
    const start = Date.parse('2027-01-04T09:00:00+07:00')
    expect(evaluateSameDayCombination(crafts, '2027-01-04', calendar, start - 24 * HOUR)).toBe('soon')
    expect(evaluateSameDayCombination(crafts, '2027-01-04', calendar, start - 24 * HOUR - 60_000)).toBe('unconfirmed')
  })
})
