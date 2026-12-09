import { NextRequest, NextResponse } from 'next/server'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { searchActiveAgencies } from '@/lib/booking/agency-search'
import { internalErrorBody } from '@/lib/log/route-error'

// Screen 35 (BKG134, Xưởng H8): the company box of "Tạo đặt chỗ" searches the active Tour Agencies by name (20 at most).
// Only a signed-in Local Provider may ask (a company list is not public).
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const session = await sessionContextFromRequest(request)
  if (!session.authenticated) return NextResponse.json({ error: { code: 'UNAUTHENTICATED', message: 'Đăng nhập để tìm công ty lữ hành.' } }, { status: 401 })
  if (session.role !== 'Local_Provider') return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Chỉ xưởng mới tìm được công ty lữ hành để tạo đặt chỗ.' } }, { status: 403 })
  try {
    // A list of who can be booked must never be served from a browser or proxy cache (H12).
    return NextResponse.json({ data: await searchActiveAgencies(new URL(request.url).searchParams.get('q') ?? '') }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return NextResponse.json(internalErrorBody(error, { route: '/api/bkg/agencies', op: 'search agencies' }, { error: { code: 'SEARCH_FAILED', message: 'Chưa tìm được công ty lữ hành.' } }), { status: 500 })
  }
}
