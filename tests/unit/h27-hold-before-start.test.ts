/**
 * H27 (Khánh Linh, approved 20/12): the hold never runs past 24 h before the slot.
 *   hold_expires_at = min(created + 72 h, start − 24 h); no hold when start − 24 h <= now ("Ca này bắt đầu trong vòng 24 giờ …").
 *   Workshop edit to another start: hold = min(current hold, new start − 24 h), never longer; refused when new start − 24 h <= now.
 *   Chat cards: while the booking is On hold, "Giữ chỗ đến …" and the "updated" footnote show the CURRENT hold.
 * spec-BKG BR-004, AC-BKG-HOLD-SHORT, AC-BKG-HOLD-MOVE (#406); open questions #89 (later start: never extended) and #90 (new start within 24 h: refused).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }))
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { SEED_NOW } from '@/lib/booking/clock'
import { createBooking } from '@/lib/booking/create-booking'
import { updateBooking } from '@/lib/booking/update-booking'
import { encodeBookingEvent, eventCardView, parseBookingEvent, type BookingEventPayload } from '@/lib/booking/booking-event-card'
import { dayAvailability, nextOpenDate } from '@/lib/booking/day-availability'
import { HOLD_CUTOFF_HOURS, HOLD_HOURS, TOO_CLOSE_TO_HOLD, holdEndsAt, holdAfterMove } from '@/lib/provider/hold-hours'

const HOUR = 3_600_000
const T0 = Date.parse('2026-12-20T13:38:00+07:00')
const at = (iso: string) => Date.parse(iso)

describe('H27 rule: holdEndsAt(created, start)', () => {
  it('constants: 72 h cap, 24 h before the slot', () => {
    expect(HOLD_HOURS).toBe(72)
    expect(HOLD_CUTOFF_HOURS).toBe(24)
    expect(TOO_CLOSE_TO_HOLD).toBe('Ca này bắt đầu trong vòng 24 giờ nên không thể giữ chỗ chờ thanh toán. Hãy nhắn công ty lữ hành để thống nhất.')
  })
  it('slot far away: created + 72 h', () => {
    expect(holdEndsAt(T0, T0 + 200 * HOUR)).toBe(T0 + 72 * HOUR)
    expect(holdEndsAt(T0, T0 + 96 * HOUR)).toBe(T0 + 72 * HOUR)
  })
  it('slot within 96 h: start − 24 h (the bug of 21/12 10:00: hold ends 10:00 Sunday 20/12, not Wednesday 23/12)', () => {
    const created = at('2026-12-19T13:38:00+07:00'), start = at('2026-12-21T10:00:00+07:00')
    expect(holdEndsAt(created, start)).toBe(at('2026-12-20T10:00:00+07:00'))
    expect(holdEndsAt(T0, T0 + 30 * HOUR)).toBe(T0 + 6 * HOUR)
  })
  it('slot within 24 h (boundary included): no hold', () => {
    expect(holdEndsAt(T0, T0 + 24 * HOUR)).toBeNull()
    expect(holdEndsAt(T0, T0 + 3 * HOUR)).toBeNull()
  })
  it('move to another start: min(current hold, new start − 24 h), never longer; null when new start − 24 h <= now', () => {
    const hold = T0 + 72 * HOUR
    expect(holdAfterMove(hold, T0 + 50 * HOUR, T0)).toBe(T0 + 26 * HOUR)
    expect(holdAfterMove(hold, T0 + 300 * HOUR, T0)).toBe(hold)
    expect(holdAfterMove(hold, T0 + 24 * HOUR, T0)).toBeNull()
  })
})

// Seed: the demo workshop opens on Mondays only, 08:00–17:00 (Bát Tràng 60 min, max 12). Mondays: 12/10, 19/10/2026.
const provider = DEMO_IDENTITIES.provider
const clock = (iso: string) => ({ now: () => new Date(iso) })
const body = (startAt: string) => ({
  experience_id: 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', agency_id: '02e568d8-d65e-54b1-a554-b411150d1dcb', start_at: startAt, duration: 60,
  group_size: 10, agreed_price: 2000000, booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
})
const row = (id: string) => demoRepository().find('bookings', r => r.booking_id === id)!

describe('H27 createBooking', () => {
  beforeEach(() => demoRepository().reset())
  afterEach(() => vi.restoreAllMocks())

  it('slot 33 h ahead: hold = start − 24 h', async () => {
    const result = await createBooking(provider, body('2026-10-12T09:00:00+07:00'), clock('2026-10-11T00:00:00+07:00'))
    expect(Date.parse(result.hold_expires_at)).toBe(at('2026-10-11T09:00:00+07:00'))
    expect(Date.parse(row(result.booking_id).hold_expires_at)).toBe(at('2026-10-11T09:00:00+07:00'))
  })
  it('slot far away: still created + 72 h', async () => {
    const result = await createBooking(provider, body('2026-10-12T09:00:00+07:00'), clock(SEED_NOW))
    expect(Date.parse(result.hold_expires_at) - Date.parse(result.created_at)).toBe(72 * HOUR)
  })
  it('slot 9 h ahead: refused with the approved sentence, nothing written', async () => {
    const before = demoRepository().all('bookings').length
    await expect(createBooking(provider, body('2026-10-12T09:00:00+07:00'), clock('2026-10-12T00:00:00+07:00')))
      .rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE', message: TOO_CLOSE_TO_HOLD })
    expect(demoRepository().all('bookings').length).toBe(before)
  })
})

describe('H27 updateBooking: moving the slot', () => {
  beforeEach(() => demoRepository().reset())
  afterEach(() => vi.restoreAllMocks())

  it('to an earlier slot: the hold is cut to new start − 24 h, and the "updated" card says so', async () => {
    const id = (await createBooking(provider, body('2026-10-19T09:00:00+07:00'), clock('2026-10-09T00:00:00+07:00'))).booking_id // hold 12/10 00:00
    await updateBooking(provider, id, { start_at: '2026-10-12T09:00:00+07:00' }, clock('2026-10-09T05:00:00+07:00'))
    expect(Date.parse(row(id).hold_expires_at)).toBe(at('2026-10-11T09:00:00+07:00'))
    const updated = demoRepository().all('chat_messages').filter(m => m.booking_id === id).map(m => parseBookingEvent(m.text)).find(p => p?.event === 'updated')!
    expect(updated.changes.find(change => change.field === 'hold')).toBeTruthy()
    expect(eventCardView(updated, 'agency').footnote).toBe('Hạn giữ chỗ mới: đến 09:00 Chủ nhật, 11/10/2026.')
  })
  it('to a slot whose 24 h mark has passed: refused, nothing changed', async () => {
    const id = (await createBooking(provider, body('2026-10-19T09:00:00+07:00'), clock('2026-10-09T00:00:00+07:00'))).booking_id
    const before = { ...row(id) }
    await expect(updateBooking(provider, id, { start_at: '2026-10-12T09:00:00+07:00' }, clock('2026-10-11T12:00:00+07:00')))
      .rejects.toMatchObject({ code: 'SLOT_UNAVAILABLE', message: expect.stringContaining('trong vòng 24 giờ') })
    expect(row(id).start_at).toBe(before.start_at)
    expect(row(id).hold_expires_at).toBe(before.hold_expires_at)
  })
})

const card: Omit<BookingEventPayload, 'type' | 'v' | 'event'> = {
  booking_id: 'b-1', experience_name: 'Nặn gốm', agency_name: 'Công ty A', provider_name: 'Xưởng B', start_at: '2026-12-21T10:00:00+07:00',
  end_at: '2026-12-21T11:00:00+07:00', group_size: 10, total: 2000000, discount_percent: 0, hold_expires_at: '2026-12-23T13:38:00+07:00',
  slot_label: 'Ca sáng', address: '', reason: '', changes: [],
}
const ev = (kind: BookingEventPayload['event'], extra: Partial<BookingEventPayload> = {}) => parseBookingEvent(encodeBookingEvent({ ...card, event: kind, ...extra }))!
const fixed = { status: 'On hold', paid_reported: false, hold_expires_at: '2026-12-20T10:00:00+07:00' }

describe('H27 chat cards follow the current hold while On hold', () => {
  it('created: current hold when On hold, the sent value otherwise or with no state', () => {
    expect(eventCardView(ev('created'), 'agency', fixed).hold).toBe('Giữ chỗ đến 10:00 Chủ nhật, 20/12/2026')
    expect(eventCardView(ev('created'), 'agency', { ...fixed, status: 'Cancelled' }).hold).toBe('Giữ chỗ đến 13:38 Thứ Tư, 23/12/2026')
    expect(eventCardView(ev('created'), 'agency').hold).toBe('Giữ chỗ đến 13:38 Thứ Tư, 23/12/2026')
  })
  it('updated: "không đổi" with the current hold; "Hạn giữ chỗ mới" when this edit cut it; the hold change is not a change line', () => {
    expect(eventCardView(ev('updated'), 'provider', fixed).footnote).toBe('Thời gian giữ chỗ không đổi: đến 10:00 Chủ nhật, 20/12/2026.')
    // as written by updateBooking: the payload carries the new (cut) hold
    const cut = ev('updated', { hold_expires_at: '2026-12-20T10:00:00+07:00', changes: [{ field: 'hold', before: '2026-12-23T13:38:00+07:00', after: '2026-12-20T10:00:00+07:00' }] })
    expect(eventCardView(cut, 'provider').footnote).toBe('Hạn giữ chỗ mới: đến 10:00 Chủ nhật, 20/12/2026.')
    expect(eventCardView(cut, 'provider').changes).toEqual([])
  })
  it('the messages page passes the booking state to the card view (no new query: the column is already read)', () => {
    expect(readFileSync('src/app/messages/page.tsx', 'utf8')).toMatch(/eventCardView\(event, viewer, message\.booking_state\)/)
    expect(readFileSync('src/lib/iac/chat-service.ts', 'utf8')).toMatch(/CARD_BOOKING_COLUMNS = \[[^\]]*'hold_expires_at'/)
  })
})

describe('H27 workshop create form: slots within 24 h are locked', () => {
  const input = {
    experience: { experience_id: 'e1', max_participants: 12 }, hours: [1, 2, 3, 4, 5, 6, 7].map(weekday => ({ weekday, local_start: '08:00:00', local_end: '17:00:00' })),
    slots: [{ label: 'Ca sáng', start: '09:00', end: '10:00', weekdays: [1, 2, 3, 4, 5, 6, 7] }, { label: 'Ca chiều', start: '14:00', end: '15:00', weekdays: [1, 2, 3, 4, 5, 6, 7] }],
    bookings: [], duration: 60, guests: 5, holdCutoffHours: HOLD_CUTOFF_HOURS,
  }
  const now = at('2026-12-20T12:00:00+07:00')
  it('tomorrow 09:00 (21 h) is "soon", 14:00 (26 h) is open', () => {
    expect(dayAvailability({ ...input, now, date: '2026-12-21' })).toEqual({ state: 'open', starts: ['14:00'], soon: ['09:00'] })
  })
  it('a day whose remaining slots are all within 24 h is "soon" and skipped by nextOpenDate', () => {
    expect(dayAvailability({ ...input, now: at('2026-12-20T15:00:00+07:00'), date: '2026-12-21' })).toEqual({ state: 'soon', starts: [], soon: ['09:00', '14:00'] })
    expect(nextOpenDate({ ...input, now: at('2026-12-20T15:00:00+07:00') })).toBe('2026-12-22')
  })
  it('without the option (AIT date availability) nothing changes', () => {
    const { holdCutoffHours: _unused, ...plain } = input
    expect(dayAvailability({ ...plain, now, date: '2026-12-21' })).toEqual({ state: 'open', starts: ['09:00', '14:00'] })
  })
})

describe('H27 workshop create form rendering', () => {
  const experience = { experience_id: 'e1', name: 'Nặn gốm', duration_minutes: 60, max_participants: 12, price_per_person: 200000, conditions: { notice_period: 24, cancellation_policy: { a: 1 } }, rules: [] }
  const slots = [{ experience_id: 'e1', start: '09:00', end: '10:00', label: 'Ca sáng', weekdays: [1, 2, 3, 4, 5, 6, 7] }, { experience_id: 'e1', start: '14:00', end: '15:00', label: 'Ca chiều', weekdays: [1, 2, 3, 4, 5, 6, 7] }]
  const hours = [1, 2, 3, 4, 5, 6, 7].map(weekday => ({ weekday, local_start: '08:00:00', local_end: '17:00:00' }))
  const render = async (nowIso: string, initial: Record<string, string>) => {
    const { default: CreateBookingForm } = await import('@/app/provider/[providerId]/bookings/new/CreateBookingForm')
    return renderToStaticMarkup(React.createElement(CreateBookingForm, {
      providerId: 'p1', experiences: [experience], slots, availability: { hours, bookings: [], nowIso },
      initialAgency: { agency_id: 'a1', company_name: 'Công ty A' }, initial: { experienceId: 'e1', guests: '5', ...initial },
    } as never))
  }
  it('the 21 h slot is a disabled option "(còn dưới 24 giờ)" with a help line', async () => {
    const markup = await render('2026-12-20T12:00:00+07:00', { date: '2026-12-21' })
    expect(markup).toMatch(/<option value="09:00" disabled="">09:00 \(còn dưới 24 giờ\)<\/option>/)
    expect(markup).toMatch(/<option value="14:00">14:00<\/option>/)
    expect(markup).toContain('Ca ghi “còn dưới 24 giờ” không thể giữ chỗ chờ thanh toán.')
  })
  it('a day with only such slots: the note and the button is disabled', async () => {
    const markup = await render('2026-12-20T15:00:00+07:00', { date: '2026-12-21' })
    expect(markup).toContain('Các ca còn lại của ngày này bắt đầu trong vòng 24 giờ nên không thể giữ chỗ chờ thanh toán. Hãy nhắn công ty lữ hành để thống nhất.')
    expect(markup).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/)
  })
  it('the button shows the real hold once a time is chosen, "Tạo và giữ chỗ" before', async () => {
    expect(await render('2026-12-19T13:38:00+07:00', { date: '2026-12-21', time: '14:00' })).toMatch(/>Tạo và giữ chỗ đến 14:00, Chủ nhật 20\/12<\/button>/)
    expect(await render('2026-12-01T08:00:00+07:00', { date: '2026-12-21', time: '14:00' })).toMatch(/>Tạo và giữ chỗ đến 08:00, Thứ Sáu 04\/12<\/button>/)
    expect(await render('2026-12-19T13:38:00+07:00', { date: '2026-12-21' })).toMatch(/>Tạo và giữ chỗ<\/button>/)
  })
})

describe('H27 texts no longer promise a flat 72 h', () => {
  const src = (path: string) => readFileSync(path, 'utf8')
  it('explore detail (SlotTable), request form, policy block and FAQ say "tối đa" and "24 giờ trước"', () => {
    expect(src('src/app/explore/experiences/[id]/SlotTable.tsx')).toContain('Xưởng nhận lời thì giữ chỗ tối đa {HOLD_HOURS} giờ, thanh toán trước giờ trải nghiệm {HOLD_CUTOFF_HOURS} giờ')
    expect(src('src/app/explore/v3/RequestButton.tsx')).toContain('Xưởng nhận lời thì giữ chỗ tối đa {HOLD_HOURS} giờ, cần thanh toán trước giờ trải nghiệm {HOLD_CUTOFF_HOURS} giờ.')
    expect(src('src/lib/explore/v3-detail.ts')).toContain('xưởng giữ chỗ cho đoàn tối đa ${HOLD_HOURS} giờ, chậm nhất đến ${HOLD_CUTOFF_HOURS} giờ trước giờ trải nghiệm')
    expect(src('src/lib/prf/faq-auto.ts')).toContain('bạn có tối đa ${HOLD_HOURS} giờ để thanh toán, chậm nhất ${HOLD_CUTOFF_HOURS} giờ trước giờ trải nghiệm')
  })
  it('workshop experience form and edit form', () => {
    expect(src('src/app/provider/[providerId]/experiences/ExperienceFormBody.tsx')).toContain('<strong>Tối đa {PROVIDER_HOLD_HOURS} giờ, đến {HOLD_CUTOFF_HOURS} giờ trước ca</strong>')
    expect(src('src/app/provider/[providerId]/bookings/[bookingId]/edit/EditBookingForm.tsx'))
      .toContain('Đổi ngày giờ không gia hạn thời gian giữ chỗ; nếu ca mới sớm hơn, hạn rút về {HOLD_CUTOFF_HOURS} giờ trước ca mới.')
  })
})

describe('H27 agency booking detail (Việc 3)', () => {
  it('the experience name links to its detail page, keeps the title style, underline on hover, focus-visible', async () => {
    const { default: ExperienceCard } = await import('@/app/agency/[agencyId]/bookings/[bookingId]/ExperienceCard')
    const html = renderToStaticMarkup(React.createElement(ExperienceCard, { experienceId: 'e-42', name: 'Đi thăm quan xưởng gốm', image: null, providerLine: 'Xưởng', address: '', tags: [] }))
    expect(html).toMatch(/<p class="v3a-name"><a class="v3a-name-link" href="\/explore\/experiences\/e-42">Đi thăm quan xưởng gốm<\/a><\/p>/)
    const css = readFileSync('src/app/agency/[agencyId]/bookings/[bookingId]/agency-booking-v3.css', 'utf8')
    expect(css).toMatch(/\.v3a-name-link\{[^}]*color:inherit[^}]*text-decoration:none/)
    expect(css).toMatch(/\.v3a-name-link:hover\{[^}]*text-decoration:underline/)
    expect(css).toMatch(/\.v3a-name-link:focus-visible\{[^}]*outline/)
  })
  it('"Đổi ngày hoặc số khách" (H28 label; aria-label "Nhắn xưởng để đổi ngày hoặc số khách") is a full-width secondary button with a message icon; same ChatOpenButton', () => {
    const page = readFileSync('src/app/agency/[agencyId]/bookings/[bookingId]/page.tsx', 'utf8')
    expect(page).toMatch(/<ChatOpenButton className="v3a-btn v3a-btn--s v3a-btn--block" bookingId=\{booking\.booking_id\} label="Nhắn xưởng để đổi ngày hoặc số khách">/)
    expect(page).toContain('<span className="v3a-btn__txt">Đổi ngày hoặc số khách</span>')
    expect(page).toMatch(/<MessageCircle[^>]*aria-hidden="true"/)
    expect(page).toContain('experienceId={booking.experience_id}')
    expect(page).not.toContain('v3a-chat-link')
    expect(readFileSync('src/app/agency/[agencyId]/bookings/[bookingId]/agency-booking-v3.css', 'utf8')).toMatch(/\.v3a-btn--block\{[^}]*width:100%/)
  })
})
