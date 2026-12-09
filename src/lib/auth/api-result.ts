import { NextResponse } from 'next/server'
import { AuthError } from './lifecycle'
import { passwordBusyResponse } from './password-busy-response'
import { logRouteError } from '../log/route-error'
export async function authResult(work: () => unknown | Promise<unknown>) {
  try { return NextResponse.json(await work(), { headers: { 'Cache-Control': 'no-store' } }) }
  catch (error) { const busy = passwordBusyResponse(error, message => ({ error_message: message, error: message })); if (busy) return busy; logRouteError(error, { route: '/api/auth', op: 'auth request' }); return NextResponse.json({ error_message: error instanceof AuthError ? error.message : 'Không thể hoàn tất yêu cầu.', error: error instanceof AuthError ? error.message : 'Không thể hoàn tất yêu cầu.' }, { status: error instanceof AuthError ? error.status : 400 }) }
}
