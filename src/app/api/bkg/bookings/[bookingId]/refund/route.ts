import { NextRequest, NextResponse } from 'next/server'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { BookingError } from '@/lib/booking/create-booking'
import { processBookingRefund } from '@/lib/booking/refund-booking'
import { internalErrorBody } from '@/lib/log/route-error'

type Context = { params: { bookingId: string } }

export async function POST(request: NextRequest, { params }: Context) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Body must be JSON' } }, { status: 400 })
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Body must be a JSON object' } }, { status: 400 })
  }
  try {
    const data = await processBookingRefund(
      await sessionContextFromRequest(request),
      params.bookingId,
      (body as Record<string, unknown>).action,
    )
    return NextResponse.json({ data })
  } catch (error) {
    if (error instanceof BookingError) {
      return NextResponse.json({ error: { code: error.code, message: error.message } }, { status: error.statusCode })
    }
    return NextResponse.json(
      internalErrorBody(
        error,
        { route: '/api/bkg/bookings/[bookingId]/refund', op: 'process booking refund' },
        { error: { code: 'REFUND_FAILED', message: 'Không thể xử lý hoàn tiền cho đặt chỗ này.' } },
      ),
      { status: 500 },
    )
  }
}
