import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { SEED_NOW } from '@/lib/booking/clock'
import { createBooking } from '@/lib/booking/create-booking'
import { updateBooking } from '@/lib/booking/update-booking'
import { bookingActions } from '@/lib/booking/booking-actions'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { markGroupArrival } from '@/lib/booking/mark-arrival'
import { expireDueHolds } from '@/lib/booking/expire-holds'
import { readFileSync } from 'node:fs'
import { editBlockedRedirect } from '@/lib/booking/edit-form-logic'

// Xưởng H12 B: a booking is editable only while it is "Chờ thanh toán" = status 'On hold' (deviation on spec-BKG FR-007 / BKG144, hàng 48).
const provider = DEMO_IDENTITIES.provider
const options = { now: () => new Date(SEED_NOW) }
const row = (id: string) => demoRepository().find('bookings', r => r.booking_id === id)!
async function onHold(startAt = '2026-10-12T09:00:00+07:00') {
  return (await createBooking(provider, {
    experience_id: 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', agency_id: '02e568d8-d65e-54b1-a554-b411150d1dcb', start_at: startAt, duration: 60, group_size: 10, agreed_price: 2000000,
    booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
  }, options)).booking_id
}
const BOOKED = '4bf17b30-9819-5c47-b745-06be7171087b'

describe('actions and redirect', () => {
  it('the edit (pencil) action exists only for On hold', () => {
    const start = '2026-10-12T09:00:00+07:00', now = new Date(SEED_NOW)
    expect(bookingActions('On hold', now, start, 'provider').update).toBe(true)
    for (const status of ['Booked', 'Completed', 'Cancelled']) expect(bookingActions(status, now, start, 'provider').update, status).toBe(false)
    expect(bookingActions('Booked', now, start, 'provider')).toMatchObject({ cancel: true }) // Đã thanh toán keeps "Huỷ đặt chỗ" and "Đoàn đã đến"
  })
  it('/edit of any other status goes back to the detail page with a notice', () => {
    expect(editBlockedRedirect('On hold', '/provider/p/bookings/b')).toBeNull()
    for (const status of ['Booked', 'Completed', 'Cancelled']) expect(editBlockedRedirect(status, '/provider/p/bookings/b'), status).toBe('/provider/p/bookings/b?edit=blocked')
  })
})

describe('server: update-booking', () => {
  beforeEach(() => demoRepository().reset())
  it('On hold: saves, including agreed_conditions (audited)', async () => {
    const id = await onHold()
    const result = await updateBooking(provider, id, { group_size: 9, agreed_conditions: '  Đón khách tại cổng  ' }, options)
    expect(row(id).agreed_conditions).toBe('Đón khách tại cổng')
    expect(row(id).group_size).toBe('9')
    const audit = demoRepository().all('audit_logs').find(a => a.audit_id === result.audit_log_id)!
    expect(JSON.parse(audit.change_or_result)).toHaveProperty('agreed_conditions')
  })
  it('agreed_conditions: a string of at most 1000 characters; empty clears it', async () => {
    const id = await onHold()
    await expect(updateBooking(provider, id, { agreed_conditions: 'x'.repeat(1001) }, options)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    await expect(updateBooking(provider, id, { agreed_conditions: 5 }, options)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    await updateBooking(provider, id, { agreed_conditions: 'abc' }, options)
    await updateBooking(provider, id, { agreed_conditions: '' }, options)
    expect(row(id).agreed_conditions ?? '').toBe('')
  })
  it('Booked (Đã thanh toán) is refused and nothing is written', async () => {
    const before = JSON.stringify(row(BOOKED)), audits = demoRepository().all('audit_logs').length
    await expect(updateBooking(provider, BOOKED, { group_size: 9 }, options)).rejects.toMatchObject({ code: 'INVALID_TRANSITION' })
    expect(JSON.stringify(row(BOOKED))).toBe(before); expect(demoRepository().all('audit_logs').length).toBe(audits)
  })
  it('Completed and Cancelled are refused', async () => {
    const id = await onHold()
    demoRepository().update('bookings', r => r.booking_id === id, { status: 'Cancelled' })
    await expect(updateBooking(provider, id, { group_size: 9 }, options)).rejects.toMatchObject({ code: 'BOOKING_TERMINAL' })
    demoRepository().update('bookings', r => r.booking_id === BOOKED, { status: 'Completed' })
    await expect(updateBooking(provider, BOOKED, { group_size: 8 }, options)).rejects.toMatchObject({ code: 'BOOKING_TERMINAL' })
  })
  it('the status changed while the form was open (On hold → Booked): the save is refused, no write', async () => {
    const id = await onHold()
    demoRepository().update('bookings', r => r.booking_id === id, { status: 'Booked' })
    const before = JSON.stringify(row(id))
    await expect(updateBooking(provider, id, { group_size: 8, agreed_conditions: 'x' }, options)).rejects.toMatchObject({ code: 'INVALID_TRANSITION' })
    expect(JSON.stringify(row(id))).toBe(before)
  })
  it('hold_expires_at is never extended by an edit', async () => {
    const id = await onHold(), hold = row(id).hold_expires_at
    await updateBooking(provider, id, { start_at: '2026-10-19T09:00:00+07:00' }, options)
    expect(row(id).hold_expires_at).toBe(hold)
  })
})

// H12 B: the guard sits in the content-editing branch of F-SCHED-04 only; every status path is its own function and keeps working.
describe('status transitions are not blocked', () => {
  beforeEach(() => demoRepository().reset())
  it('updateBooking is called only by PATCH /api/bkg/bookings/[id]; status, arrival and hold expiry never go through it', () => {
    const files = ['src/lib/booking/change-status.ts', 'src/lib/booking/mark-arrival.ts', 'src/lib/booking/expire-holds.ts', 'src/lib/booking/transitions.ts', 'src/lib/booking/booker-info.ts']
    for (const file of files) expect(readFileSync(file, 'utf8'), file).not.toContain('updateBooking')
    expect(readFileSync('src/app/api/bkg/bookings/[bookingId]/route.ts', 'utf8')).toContain('updateBooking(')
  })
  it('On hold → Booked ("Đã nhận tiền")', async () => {
    const id = await onHold()
    await changeBookingStatus(provider, id, { target_status: 'Booked' }, options)
    expect(row(id).status).toBe('Booked')
  })
  it('On hold → Cancelled by the workshop and by the agency', async () => {
    const a = await onHold(), b = await onHold('2026-10-19T09:00:00+07:00')
    await changeBookingStatus(provider, a, { target_status: 'Cancelled', cancellation_reason: 'x' }, options)
    await changeBookingStatus(DEMO_IDENTITIES.agency, b, { target_status: 'Cancelled', cancellation_reason: 'y' }, options)
    expect([row(a).status, row(b).status]).toEqual(['Cancelled', 'Cancelled'])
  })
  it('Booked → Cancelled', async () => {
    await changeBookingStatus(provider, BOOKED, { target_status: 'Cancelled', cancellation_reason: 'x' }, options)
    expect(row(BOOKED).status).toBe('Cancelled')
  })
  it('Booked → Completed ("Đoàn đã đến", from the start time)', async () => {
    await markGroupArrival(provider, BOOKED, { now: () => new Date('2026-10-05T09:30:00+07:00') })
    expect(row(BOOKED).status).toBe('Completed')
  })
  it('hold expiry still turns an On hold booking into Cancelled', async () => {
    const id = await onHold()
    await expireDueHolds(new Date(Date.parse(row(id).hold_expires_at) + 60_000))
    expect(row(id).status).toBe('Cancelled')
  })
})
