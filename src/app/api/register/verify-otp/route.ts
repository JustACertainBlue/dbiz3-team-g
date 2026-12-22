import { NextResponse } from 'next/server'
import { RegistrationError, verifyRegistration } from '@/lib/auth/registration-service'
import { publicRefusal } from '@/lib/auth/registration-refusal'
import { otpVerifySchema } from '@/lib/auth/registration-validation'
import { passwordBusyResponse } from '@/lib/auth/password-busy-response'
import { internalErrorBody } from '@/lib/log/route-error'
export async function POST(request: Request) {
  try {
    const parsed = otpVerifySchema.safeParse(await request.json())
    if (!parsed.success) return NextResponse.json({ otp_verified: false, error_message: 'Invalid OTP request' }, { status: 422 })
    return NextResponse.json((await verifyRegistration(parsed.data.registration_request_id, parsed.data.otp_code)))
  } catch (error) {
    const busy = passwordBusyResponse(error, message => ({ otp_verified: false, error_message: message }))
    if (busy) return busy
    return NextResponse.json(internalErrorBody(error, { route: '/api/register/verify-otp', op: 'verify otp' }, { otp_verified: false, error_message: error instanceof RegistrationError ? publicRefusal(error.message) : 'Verification Failed' }), { status: error instanceof RegistrationError ? error.status : 500 })
  }
}
