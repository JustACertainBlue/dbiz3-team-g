import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { SEED_NOW } from '@/lib/booking/clock'
import { createBooking } from '@/lib/booking/create-booking'
import { updateBooking } from '@/lib/booking/update-booking'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { processBookingRefund } from '@/lib/booking/refund-booking'
import { evaluateCancellationRefund, parseAgreedCancellationPolicy } from '@/lib/booking/refund-policy'
import { eventCardActions, eventCardView, parseBookingEvent } from '@/lib/booking/booking-event-card'

const provider = DEMO_IDENTITIES.provider
const agency = DEMO_IDENTITIES.agency
const EXP_ID = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const BASE_NOW = new Date(SEED_NOW)

async function makeBooking(opts: {
  startAt?: string
  price?: number
  policy?: Record<string, unknown>
  booked?: boolean
} = {}) {
  const created = await createBooking(
    provider,
    {
      experience_id: EXP_ID,
      agency_id: agency.agencyId!,
      start_at: opts.startAt ?? '2026-10-12T09:00:00+07:00',
      duration: 60,
      group_size: 10,
      agreed_price: opts.price ?? 2_000_000,
      booking_conditions: {
        notice_period: 24,
        cancellation_policy: opts.policy ?? { before_hours: 24, refund_percent: 75 },
      },
    },
    { now: () => BASE_NOW },
  )
  if (opts.booked) {
    await changeBookingStatus(provider, created.booking_id, { target_status: 'Booked' }, { now: () => BASE_NOW })
  }
  return created.booking_id
}

const bookingRow = (id: string) => demoRepository().find('bookings', r => r.booking_id === id)!
const bookingEvents = (id: string) =>
  demoRepository().all('chat_messages').filter(r => r.booking_id === id && r.message_kind === 'Booking Update')
const errorCode = (promise: Promise<unknown>) =>
  promise.then(() => 'OK', (err: { code?: string }) => err.code ?? 'ERROR')

describe('Booking cancellation, agreed refund policy & messaging workflow', () => {
  beforeEach(() => {
    demoRepository().reset()
  })

  describe('A. Policy agreement & snapshot immutability', () => {
    it('records policy_agreed_at and policy_agreed_by at booking creation and supports different agreed percentages', async () => {
      const id75 = await makeBooking({ startAt: '2026-10-12T09:00:00+07:00', policy: { before_hours: 24, refund_percent: 75 } })
      const id60 = await makeBooking({ startAt: '2026-10-12T14:00:00+07:00', policy: { before_hours: 48, refund_percent: 60 } })

      const row75 = bookingRow(id75)
      const row60 = bookingRow(id60)
      expect(row75.policy_agreed_by).toBe(provider.userId)
      expect(row75.policy_agreed_at).toBeTruthy()
      expect(parseAgreedCancellationPolicy(row75.conditions_snapshot)?.rules[0]).toEqual({ beforeHours: 24, refundPercent: 75 })
      expect(parseAgreedCancellationPolicy(row60.conditions_snapshot)?.rules[0]).toEqual({ beforeHours: 48, refundPercent: 60 })
    })

    it('keeps booking snapshot unchanged when the general experience policy changes later', async () => {
      const id = await makeBooking({ policy: { before_hours: 36, refund_percent: 65 }, booked: true })
      await demoRepository().applyBatch([
        {
          table: 'experiences',
          where: { experience_id: EXP_ID },
          changes: { cancellation_policy: JSON.stringify({ before_hours: 12, refund_percent: 10 }) },
        },
      ])
      const evalResult = evaluateCancellationRefund({
        booking: bookingRow(id),
        actor: 'agency',
        now: new Date('2026-10-10T08:00:00+07:00'),
      })
      expect(evalResult).toMatchObject({ ok: true, refundPercent: 65, refundAmount: 1_300_000 })
    })

    it('records an audit_logs entry when On hold policy is updated instead of erasing history', async () => {
      const id = await makeBooking({ policy: { before_hours: 24, refund_percent: 70 } })
      const res = await updateBooking(
        provider,
        id,
        { booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 48, refund_percent: 50 } } },
        { now: () => BASE_NOW },
      )
      expect(res.audit_log_id).toBeTruthy()
      const log = demoRepository().find('audit_logs', r => r.audit_id === res.audit_log_id)
      expect(log?.change_or_result).toContain('70')
      expect(log?.change_or_result).toContain('50')
    })

    it('does NOT default to 80% when cancellation policy is missing or invalid', async () => {
      const id = await makeBooking({ policy: { notes: 'Không có tỷ lệ' }, booked: true })
      const evalResult = evaluateCancellationRefund({
        booking: bookingRow(id),
        actor: 'agency',
        now: new Date('2026-10-10T08:00:00+07:00'),
      })
      expect(evalResult.ok).toBe(false)
      expect(await errorCode(changeBookingStatus(agency, id, { target_status: 'Cancelled', cancellation_reason: 'Đổi lịch' }, { now: () => BASE_NOW }))).toBe('VALIDATION_ERROR')
      expect(bookingRow(id).status).toBe('Booked')
    })
  })

  describe('B. Local Provider cancellation & two-step refund lifecycle', () => {
    it('cancels Booked booking with 100% refund of actual paid amount, emits cards, and completes 2-step refund', async () => {
      const id = await makeBooking({ price: 2_500_000, policy: { before_hours: 24, refund_percent: 50 }, booked: true })

      const cancelRes = await changeBookingStatus(
        provider,
        id,
        { target_status: 'Cancelled', cancellation_reason: 'Nghệ nhân ốm đột xuất' },
        { now: () => BASE_NOW },
      )
      expect(cancelRes.booking_status).toBe('Cancelled')
      expect(cancelRes.refund_status).toBe('pending')
      expect(cancelRes.refund_percentage).toBe(100)
      expect(cancelRes.refund_amount).toBe(2_500_000)

      const cancelCard = parseBookingEvent(bookingEvents(id).at(-1)!.text)!
      expect(cancelCard.event).toBe('cancelled_provider')
      const view = eventCardView(cancelCard, 'agency')
      expect(view.title).toBe('Xưởng đã hủy đặt chỗ')
      expect(view.lead).toContain('2.500.000 ₫ (100%)')
      expect(view.lead.toLowerCase()).not.toContain('cọc')

      // Agency cannot confirm receipt before provider marks refund sent
      expect(await errorCode(processBookingRefund(agency, id, 'confirm_received', { now: () => BASE_NOW }))).toBe('INVALID_TRANSITION')

      // Provider confirms refund sent
      const sentRes = await processBookingRefund(provider, id, 'mark_sent', { now: () => BASE_NOW })
      expect(sentRes.refund_status).toBe('sent')
      expect(bookingRow(id).refund_status).toBe('sent')

      // Duplicate mark_sent rejected
      expect(await errorCode(processBookingRefund(provider, id, 'mark_sent', { now: () => BASE_NOW }))).toBe('INVALID_TRANSITION')

      const sentCard = parseBookingEvent(bookingEvents(id).at(-1)!.text)!
      expect(sentCard.event).toBe('refund_sent')
      expect(eventCardView(sentCard, 'agency').title).toBe('Xưởng đã xác nhận hoàn tiền')
      expect(eventCardView(sentCard, 'agency').lead).toContain('2.500.000 ₫')
      expect(eventCardView(sentCard, 'agency').lead.toLowerCase()).not.toContain('cọc')

      // Agency confirms receipt
      const recvRes = await processBookingRefund(agency, id, 'confirm_received', { now: () => BASE_NOW })
      expect(recvRes.refund_status).toBe('received')
      expect(bookingRow(id).refund_status).toBe('received')

      // Duplicate confirm_received rejected
      expect(await errorCode(processBookingRefund(agency, id, 'confirm_received', { now: () => BASE_NOW }))).toBe('INVALID_TRANSITION')

      const recvCard = parseBookingEvent(bookingEvents(id).at(-1)!.text)!
      expect(recvCard.event).toBe('refund_received')
      expect(eventCardView(recvCard, 'provider').title).toBe('Đã nhận được tiền hoàn lại')
      expect(eventCardView(recvCard, 'provider').lead.toLowerCase()).not.toContain('cọc')
    })

    it('cancelling unpaid On hold booking sets refund_status to none with 0 refund', async () => {
      const id = await makeBooking({ price: 1_800_000, booked: false })
      const res = await changeBookingStatus(provider, id, { target_status: 'Cancelled', cancellation_reason: 'Lịch trùng' }, { now: () => BASE_NOW })
      expect(res.refund_status).toBe('none')
      expect(res.refund_amount).toBe(0)
      expect(await errorCode(processBookingRefund(provider, id, 'mark_sent', { now: () => BASE_NOW }))).toBe('INVALID_TRANSITION')
    })
  })

  describe('C & D & E. Travel Agency cancellation before, at, and after deadline', () => {
    it('cancels before deadline using agreed percentage (supports rules format too)', async () => {
      const id = await makeBooking({
        startAt: '2026-10-12T09:00:00+07:00',
        price: 2_000_000,
        policy: { rules: [{ threshold_hours: 24, fee_percentage: 35 }] }, // 65% refund
        booked: true,
      })
      const beforeCutoff = new Date('2026-10-11T08:59:59+07:00')
      const res = await changeBookingStatus(
        agency,
        id,
        { target_status: 'Cancelled', cancellation_reason: 'Khách đổi lịch' },
        { now: () => beforeCutoff },
      )
      expect(res.refund_status).toBe('pending')
      expect(res.refund_percentage).toBe(65)
      expect(res.refund_amount).toBe(1_300_000)

      const card = parseBookingEvent(bookingEvents(id).at(-1)!.text)!
      const view = eventCardView(card, 'provider')
      expect(view.title).toBe('Công ty du lịch đã hủy đặt chỗ')
      expect(view.lead).toContain('65%')
      expect(view.lead).toContain('1.300.000 ₫')
      expect(view.lead.toLowerCase()).not.toContain('cọc')
    })

    it('treats exact cutoff and after cutoff as 0% refund with no refund obligation', async () => {
      const idAt = await makeBooking({ startAt: '2026-10-12T09:00:00+07:00', price: 2_000_000, policy: { before_hours: 24, refund_percent: 75 }, booked: true })
      const atCutoff = new Date('2026-10-11T09:00:00+07:00')
      const resAt = await changeBookingStatus(agency, idAt, { target_status: 'Cancelled', cancellation_reason: 'Hủy sát giờ' }, { now: () => atCutoff })
      expect(resAt.refund_status).toBe('none')
      expect(resAt.refund_percentage).toBe(0)
      expect(resAt.refund_amount).toBe(0)

      const card = parseBookingEvent(bookingEvents(idAt).at(-1)!.text)!
      const view = eventCardView(card, 'provider')
      expect(view.title).toBe('Công ty du lịch đã hủy đặt chỗ')
      expect(view.lead).toContain('quá thời hạn được hoàn tiền')
      expect(view.lead.toLowerCase()).not.toContain('cọc')
      expect(await errorCode(processBookingRefund(provider, idAt, 'mark_sent', { now: () => atCutoff }))).toBe('INVALID_TRANSITION')

      // Timezone equivalence check: 2026-10-11T02:00:00Z === 2026-10-11T09:00:00+07:00
      const idUtc = await makeBooking({ startAt: '2026-10-12T09:00:00+07:00', price: 1_000_000, policy: { before_hours: 24, refund_percent: 75 }, booked: true })
      const utcAfter = new Date('2026-10-11T02:00:01Z')
      const resUtc = await changeBookingStatus(agency, idUtc, { target_status: 'Cancelled', cancellation_reason: 'Muộn 1 giây' }, { now: () => utcAfter })
      expect(resUtc.refund_status).toBe('none')
      expect(resUtc.refund_amount).toBe(0)
    })
  })

  describe('F & G. Authorization, concurrency & Messaging CTA', () => {
    it('blocks unauthorized provider/agency and prevents concurrent duplicate refund_sent cards', async () => {
      const id = await makeBooking({ price: 2_000_000, booked: true })
      const otherProvider = { ...provider, providerId: '00000000-0000-4000-8000-000000000099', userId: 'other-p' }
      const otherAgency = { ...agency, agencyId: '00000000-0000-4000-8000-000000000098', userId: 'other-a' }

      expect(await errorCode(changeBookingStatus(otherProvider, id, { target_status: 'Cancelled', cancellation_reason: 'x' }, { now: () => BASE_NOW }))).toBe('FORBIDDEN')
      expect(await errorCode(changeBookingStatus(otherAgency, id, { target_status: 'Cancelled', cancellation_reason: 'x' }, { now: () => BASE_NOW }))).toBe('FORBIDDEN')

      await changeBookingStatus(provider, id, { target_status: 'Cancelled', cancellation_reason: 'Bảo trì' }, { now: () => BASE_NOW })

      const [r1, r2] = await Promise.allSettled([
        processBookingRefund(provider, id, 'mark_sent', { now: () => BASE_NOW }),
        processBookingRefund(provider, id, 'mark_sent', { now: () => BASE_NOW }),
      ])
      const fulfilled = [r1, r2].filter(r => r.status === 'fulfilled')
      const rejected = [r1, r2].filter(r => r.status === 'rejected')
      expect(fulfilled).toHaveLength(1)
      expect(rejected).toHaveLength(1)
      expect(bookingEvents(id).filter(m => parseBookingEvent(m.text)?.event === 'refund_sent')).toHaveLength(1)

      const sentPayload = parseBookingEvent(bookingEvents(id).at(-1)!.text)!
      const actions = eventCardActions(sentPayload, 'agency', { status: 'Cancelled', paid_reported: true, hold_expires_at: '' }, { providerId: provider.providerId!, agencyId: agency.agencyId! }, BASE_NOW)
      expect(actions).toEqual([{ kind: 'view', label: 'Xem đặt chỗ', href: `/agency/${agency.agencyId}/bookings/${id}` }])
    })
  })
})
