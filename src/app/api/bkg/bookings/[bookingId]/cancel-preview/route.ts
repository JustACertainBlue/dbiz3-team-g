import { NextRequest, NextResponse } from 'next/server'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { loadBookingForActor } from '@/lib/booking/booking-access'
import { systemClock } from '@/lib/booking/clock'
import { BookingError } from '@/lib/booking/create-booking'
import { evaluateCancellationRefund } from '@/lib/booking/refund-policy'
import { internalErrorBody } from '@/lib/log/route-error'

type Context = { params: { bookingId: string } }

export async function GET(request: NextRequest, { params }: Context) {
  try {
    const session = await sessionContextFromRequest(request)
    const { booking, view } = await loadBookingForActor(session, params.bookingId)
    const evaluation = evaluateCancellationRefund({ booking, actor: view, now: systemClock() })
    if (!evaluation.ok) {
      return NextResponse.json({ error: { code: 'MISSING_POLICY', message: evaluation.message } }, { status: 400 })
    }
    return NextResponse.json({ data: evaluation })
  } catch (error) {
    if (error instanceof BookingError) {
      return NextResponse.json({ error: { code: error.code, message: error.message } }, { status: error.statusCode })
    }
    return NextResponse.json(
      internalErrorBody(
        error,
        { route: '/api/bkg/bookings/[bookingId]/cancel-preview', op: 'preview booking cancellation' },
        { error: { code: 'PREVIEW_FAILED', message: 'Không thể kiểm tra chính sách hoàn tiền.' } },
      ),
      { status: 500 },
    )
  }
}
