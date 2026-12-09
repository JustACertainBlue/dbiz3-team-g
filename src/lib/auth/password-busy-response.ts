import { NextResponse } from 'next/server'
import { PASSWORD_BUSY_MESSAGE, PasswordBusyError } from './password-pool'

/** 503 + Retry-After when the password workers are saturated; null for any other error. `body` shapes the JSON per route. */
export function passwordBusyResponse(error: unknown, body: (message: string) => Record<string, unknown>): NextResponse | null {
  if (!(error instanceof PasswordBusyError)) return null
  return NextResponse.json(body(PASSWORD_BUSY_MESSAGE), { status: 503, headers: { 'Retry-After': String(error.retryAfterSeconds), 'Cache-Control': 'no-store' } })
}
