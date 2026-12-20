/**
 * H28 (Khánh Linh, approved 20/12): a Tour Agency cannot send a booking request for a slot that starts within 24 h or has started.
 * Derived from spec-BKG BR-004 / FR-003 (a Booking cannot be created fewer than 24 h before start_at, so a request for such a
 * slot can never become a Booking); the spec itself only states the rule for Booking creation.
 *   Server: 409 SLOT_UNAVAILABLE "Ca này bắt đầu trong vòng 24 giờ nên không gửi được yêu cầu. Hãy nhắn xưởng để trao đổi."
 *   /slots, slotRows: a started slot is dropped; a slot within 24 h is kept with soon = true.
 *   RequestButton, SlotTable: soon slots are locked "(còn dưới 24 giờ)", a yellow notice with a "Nhắn xưởng" ChatButton under the
 *   list; a day with only soon slots locks "Gửi yêu cầu đặt chỗ".
 * Also: agency booking detail, the H27 chat button reads "Đổi ngày hoặc số khách" and shows only while On hold.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
const cookie = vi.hoisted(() => ({ account: 'agency' }))
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: cookie.account }) }) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  redirect: () => { throw new Error('redirect') },
  notFound: () => { throw new Error('notFound') },
}))

import { NextRequest } from 'next/server'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { createBookingRequest } from '@/lib/booking/booking-request'
import { createBooking } from '@/lib/booking/create-booking'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { requestSlotsOn } from '@/lib/booking/free-slots'
import { slotRows, type SlotRow } from '@/lib/explore/v3-detail'
import { loadExperienceSlots, loadExploreRuntime } from '@/lib/explore/seed-repository'
import { REQUEST_TOO_CLOSE, slotTiming } from '@/lib/provider/hold-hours'
import { GET as getSlots } from '@/app/api/bkg/requests/slots/route'
import { POST as postRequest } from '@/app/api/bkg/requests/route'
import RequestButton from '@/app/explore/v3/RequestButton'
import SlotTable from '@/app/explore/experiences/[id]/SlotTable'
import AgencyDetail from '@/app/agency/[agencyId]/bookings/[bookingId]/page'
import { addSlots } from '../helpers/slots'

const agency = DEMO_IDENTITIES.agency
const provider = DEMO_IDENTITIES.provider
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const MONDAY = '2026-11-30' // the demo workshop is open on Mondays; Ca sáng 09:00–10:00
const at = (iso: string) => new Date(iso)
const input = (extra: Record<string, unknown> = {}) => ({ experience_id: EXPERIENCE, date: MONDAY, slot_start: '09:00', slot_end: '10:00', group_size: 10, note: '', ...extra })
const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { code?: string; message?: string; statusCode?: number }) => error)
const quoteMessages = () => demoRepository().all('chat_messages').filter(m => m.message_kind === 'Quote Request')
const addMondayAfternoon = () => demoRepository().insert('experience_slots', { slot_id: 'slot-mon-pm', experience_id: EXPERIENCE, label: 'Ca chiều', start_time: '14:00:00', end_time: '15:00:00', weekdays: '[1]' })

const NOTICE = 'Ca bắt đầu trong vòng 24 giờ không gửi yêu cầu được. Nhắn xưởng để hỏi trực tiếp.'
const submitDisabled = /<button[^>]*type="submit"[^>]*disabled|<button[^>]*disabled[^>]*type="submit"/

describe('H28 | slotTiming and the server message', () => {
  it('started when start <= now, soon when start − 24 h <= now, else open', () => {
    const start = Date.parse('2026-11-30T09:00:00+07:00')
    expect(slotTiming(start, start)).toBe('started')
    expect(slotTiming(start + 60_000, start)).toBe('started')
    expect(slotTiming(start - 60_000, start)).toBe('soon')
    expect(slotTiming(start - 24 * 3_600_000, start)).toBe('soon')
    expect(slotTiming(start - 24 * 3_600_000 - 60_000, start)).toBe('open')
  })
  it('the message tells the agency to message the workshop', () => {
    expect(REQUEST_TOO_CLOSE).toBe('Ca này bắt đầu trong vòng 24 giờ nên không gửi được yêu cầu. Hãy nhắn xưởng để trao đổi.')
  })
})

describe('H28 | createBookingRequest refuses a slot within 24 h or already started', () => {
  beforeEach(() => { demoRepository().reset(); addSlots(); addMondayAfternoon() })

  it('23 h 30 before the start: 409 SLOT_UNAVAILABLE with the message; no chat and no message written', async () => {
    const chats = demoRepository().all('chat_sessions').length
    const error = await failure(createBookingRequest(agency, input(), { now: () => at('2026-11-29T09:30:00+07:00') }))
    expect(error).toMatchObject({ code: 'SLOT_UNAVAILABLE', statusCode: 409, message: REQUEST_TOO_CLOSE })
    expect(quoteMessages()).toEqual([])
    expect(demoRepository().all('chat_sessions').length).toBe(chats)
  })
  it('exactly 24 h before: refused; 24 h 01 before: sent', async () => {
    expect(await failure(createBookingRequest(agency, input(), { now: () => at('2026-11-29T09:00:00+07:00') }))).toMatchObject({ code: 'SLOT_UNAVAILABLE' })
    expect(await failure(createBookingRequest(agency, input(), { now: () => at('2026-11-29T08:59:00+07:00') }))).toBeNull()
    expect(quoteMessages()).toHaveLength(1)
  })
  it('a slot of today that has already started: 409 too', async () => {
    const error = await failure(createBookingRequest(agency, input(), { now: () => at('2026-11-30T09:30:00+07:00') }))
    expect(error).toMatchObject({ code: 'SLOT_UNAVAILABLE', statusCode: 409, message: REQUEST_TOO_CLOSE })
  })
})

describe('H28 | free slots for the request form', () => {
  beforeEach(() => { demoRepository().reset(); addSlots(); addMondayAfternoon() })

  it('requestSlotsOn: open slots soon=false; slots within 24 h soon=true; started slots dropped', async () => {
    expect(await requestSlotsOn(EXPERIENCE, MONDAY, Date.parse('2026-11-21T09:00:00+07:00'))).toEqual([
      { start: '09:00', end: '10:00', label: 'Ca sáng', soon: false }, { start: '14:00', end: '15:00', label: 'Ca chiều', soon: false }])
    expect(await requestSlotsOn(EXPERIENCE, MONDAY, Date.parse('2026-11-29T12:00:00+07:00'))).toEqual([
      { start: '09:00', end: '10:00', label: 'Ca sáng', soon: true }, { start: '14:00', end: '15:00', label: 'Ca chiều', soon: false }])
    expect(await requestSlotsOn(EXPERIENCE, MONDAY, Date.parse('2026-11-30T09:00:00+07:00'))).toEqual([
      { start: '14:00', end: '15:00', label: 'Ca chiều', soon: true }])
  })
  it('slotRows with now: started rows dropped, soon rows flagged; without now unchanged', async () => {
    const [seed, slotData] = await Promise.all([loadExploreRuntime(), loadExperienceSlots()])
    const rows = slotRows(seed, slotData, EXPERIENCE, MONDAY, null, Date.parse('2026-11-30T09:30:00+07:00'))
    expect(rows.map(row => [row.label, row.soon])).toEqual([['Ca chiều', true]])
    expect(slotRows(seed, slotData, EXPERIENCE, MONDAY, null).map(row => [row.label, row.soon])).toEqual([['Ca sáng', undefined], ['Ca chiều', undefined]])
  })

  describe('through the routes (real clock fixed)', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-30T09:30:00+07:00')) })
    afterEach(() => { vi.useRealTimers() })
    it('GET /api/bkg/requests/slots hides the started slot and flags the soon one', async () => {
      const response = await getSlots(new NextRequest(`http://localhost/api/bkg/requests/slots?experience_id=${EXPERIENCE}&date=${MONDAY}`))
      expect((await response.json()).data.slots).toEqual([{ start: '14:00', end: '15:00', label: 'Ca chiều', soon: true }])
    })
    it('POST /api/bkg/requests for a soon slot: 409 with the message', async () => {
      const response = await postRequest(new NextRequest('http://localhost/api/bkg/requests', {
        method: 'POST', headers: { 'content-type': 'application/json', cookie: 'hab_demo_account=agency' },
        body: JSON.stringify(input({ slot_start: '14:00', slot_end: '15:00' })),
      }))
      expect(response.status).toBe(409)
      expect((await response.json()).error).toEqual({ code: 'SLOT_UNAVAILABLE', message: REQUEST_TOO_CLOSE })
    })
  })
})

describe('H28 | RequestButton dialog', () => {
  // SYS-02: a past date hides the slot list, so freeze the clock before the fixture day.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-29T09:00:00+07:00')) })
  afterEach(() => { vi.useRealTimers() })
  const render = (props: Record<string, unknown>) => renderToStaticMarkup(React.createElement(RequestButton, { experiences: [{ id: 'e', name: 'N', max: 12 }], date: MONDAY, guests: 5, initialOpen: true, ...props }))
  it('a soon slot is a disabled option labelled "(còn dưới 24 giờ)"; the notice with a "Nhắn xưởng" button shows under the list', () => {
    const markup = render({ initialSlots: [{ start: '09:00', end: '10:00', label: 'Ca sáng', soon: true }, { start: '14:00', end: '15:00', label: 'Ca chiều', soon: false }] })
    expect(markup).toMatch(/<option[^>]*disabled[^>]*value="09:00"[^>]*>Ca sáng 09:00–10:00 \(còn dưới 24 giờ\)<\/option>|<option[^>]*value="09:00"[^>]*disabled[^>]*>Ca sáng 09:00–10:00 \(còn dưới 24 giờ\)<\/option>/)
    expect(markup).toMatch(/<option value="14:00">Ca chiều 14:00–15:00<\/option>/)
    expect(markup).toContain(NOTICE)
    expect(markup).toMatch(/<button[^>]*class="v3-soon__btn"[^>]*>[\s\S]*?Nhắn xưởng<\/button>/)
    expect(markup.indexOf(NOTICE)).toBeGreaterThan(markup.indexOf('</select>'))
  })
  it('no soon slot: no notice', () => {
    const markup = render({ initialSlots: [{ start: '14:00', end: '15:00', label: 'Ca chiều', soon: false }] })
    expect(markup).not.toContain(NOTICE)
    expect(markup).not.toContain('còn dưới 24 giờ')
  })
  it('a preselected slot that is soon is not chosen; submit stays locked', () => {
    const markup = render({ slotTime: '09:00 – 10:00', initialSlots: [{ start: '09:00', end: '10:00', label: 'Ca sáng', soon: true }] })
    expect(markup).not.toMatch(/<option[^>]*selected[^>]*value="09:00"|<option[^>]*value="09:00"[^>]*selected/)
    expect(markup).toMatch(submitDisabled)
  })
  it('disabled: the opening button "Gửi yêu cầu đặt chỗ" is locked and the dialog does not open', () => {
    const markup = renderToStaticMarkup(React.createElement(RequestButton, { experiences: [{ id: 'e', name: 'N', max: 12 }], date: MONDAY, disabled: true }))
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>Gửi yêu cầu đặt chỗ<\/button>/)
  })
})

describe('H28 | SlotTable', () => {
  const row = (id: string, label: string, time: string, soon?: boolean): SlotRow => ({ id, label, time, minutes: 60, fit: '', free: true, ...(soon === undefined ? {} : { soon }) })
  const render = (slots: SlotRow[], extra: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(SlotTable, { experienceId: 'e1', date: MONDAY, name: 'Gốm', slots, guests: 10, max: 14,
    price: { kind: 'group', guests: 10, total: 2000000, old: null, note: '' } as never, perGuest: [], guide: false, cancel: '', isAgency: true, dateLong: 'Thứ Hai, 30/11/2026', week: '', ...extra }))
  it('a soon row: radio disabled, label "(còn dưới 24 giờ)"; the first open row is chosen; the notice shows with "Nhắn xưởng"', () => {
    const markup = render([row('a', 'Ca sáng', '09:00 – 10:00', true), row('b', 'Ca chiều', '14:00 – 15:00', false)])
    expect(markup).toContain('Ca sáng (còn dưới 24 giờ)')
    expect(markup).toMatch(/<input type="radio"[^>]*aria-label="Chọn Ca sáng"[^>]*disabled=""/)
    expect(markup).toContain('Đã chọn: <b>Ca chiều, 14:00 – 15:00</b>')
    expect(markup).toContain(NOTICE)
    expect(markup).toMatch(/<button[^>]*class="v3-soon__btn"[^>]*>[\s\S]*?Nhắn xưởng<\/button>/)
    expect(markup).not.toMatch(/<button[^>]*disabled[^>]*>Gửi yêu cầu đặt chỗ<\/button>/)
  })
  it('only soon rows: "Gửi yêu cầu đặt chỗ" is locked', () => {
    const markup = render([row('a', 'Ca sáng', '09:00 – 10:00', true)])
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>Gửi yêu cầu đặt chỗ<\/button>/)
    expect(markup).toContain(NOTICE)
  })
  it('no soon row: no notice, nothing locked (04 unchanged)', () => {
    const markup = render([row('b', 'Ca chiều', '14:00 – 15:00')])
    expect(markup).not.toContain(NOTICE)
    expect(markup).not.toContain('còn dưới 24 giờ')
  })
  it('the notice is yellow with a clock icon; its button is the H27 secondary block button (green border, white, full width)', () => {
    const css = readFileSync('src/app/explore/v3/request-v3.css', 'utf8')
    expect(css).toMatch(/\.v3-soon\{[^}]*background:#FFF8E1/)
    expect(css).toMatch(/\.v3-soon__btn\{[^}]*width:100%[^}]*\}/)
    expect(css).toMatch(/\.v3-soon__btn\{[^}]*background:#fff[^}]*box-shadow:inset 0 0 0 1\.5px #165235/)
    expect(readFileSync('src/app/explore/v3/SoonNotice.tsx', 'utf8')).toMatch(/<Clock[^>]*aria-hidden="true"/)
    expect(readFileSync('src/app/explore/v3/SoonNotice.tsx', 'utf8')).toContain("import ChatButton from './ChatButton'")
  })
})

describe('H28 | pages pass the clock to slotRows', () => {
  it('explore detail and the owner preview call slotRows with now', () => {
    expect(readFileSync('src/app/explore/experiences/[id]/page.tsx', 'utf8')).toMatch(/slotRows\(seed, slotData, view\.id, query\.date, query\.guests, Date\.now\(\)\)/)
    expect(readFileSync('src/app/provider/[providerId]/experiences/[experienceId]/page.tsx', 'utf8')).toMatch(/const slots = date \? slotRows\(seed, slotData, view\.id, date, guests, Date\.now\(\)\) : \[\]/)
  })
})

describe('H28 | agency booking detail: "Đổi ngày hoặc số khách" only while On hold', () => {
  const AGENCY = agency.agencyId!
  beforeEach(() => { demoRepository().reset(); cookie.account = 'agency' })
  async function booking() {
    const { booking_id } = await createBooking(provider, {
      experience_id: EXPERIENCE, agency_id: AGENCY, start_at: '2099-01-05T09:00:00+07:00', duration: 60, group_size: 10, agreed_price: 1_425_000,
      booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
    }, { now: () => new Date('2098-12-31T09:00:00+07:00') })
    return booking_id
  }
  const html = async (id: string) => renderToStaticMarkup(await AgencyDetail({ params: { agencyId: AGENCY, bookingId: id } }) as never)
  const BUTTON = /<button[^>]*class="v3a-btn v3a-btn--s v3a-btn--block"[^>]*aria-label="Nhắn xưởng để đổi ngày hoặc số khách"[^>]*><svg[^>]*><\/svg><span class="v3a-btn__txt">Đổi ngày hoặc số khách<\/span><\/button>/

  it('On hold: the button reads "Đổi ngày hoặc số khách", icon first, full label kept in aria-label', async () => {
    const markup = (await html(await booking())).replace(/<path[^>]*><\/path>/g, '')
    expect(markup).toMatch(BUTTON)
  })
  it('Booked: no button; "Cần hỏi gì thêm?" stays', async () => {
    const id = await booking()
    await changeBookingStatus(provider, id, { target_status: 'Booked' }, { now: () => new Date('2098-12-31T10:00:00+07:00') })
    const markup = await html(id)
    expect(markup).not.toContain('Nhắn xưởng để đổi ngày hoặc số khách')
    expect(markup).not.toContain('Đổi ngày hoặc số khách')
    expect(markup).toContain('Cần hỏi gì thêm?')
  })
  it('the label sits on one line, centred with the icon (gap 8px, nowrap, ellipsis)', () => {
    const css = readFileSync('src/app/agency/[agencyId]/bookings/[bookingId]/agency-booking-v3.css', 'utf8')
    expect(css).toMatch(/\.v3a-btn--block\{[^}]*display:inline-flex[^}]*justify-content:center[^}]*gap:8px/)
    expect(css).toMatch(/\.v3a-btn__txt\{[^}]*white-space:nowrap[^}]*overflow:hidden[^}]*text-overflow:ellipsis/)
  })
})
