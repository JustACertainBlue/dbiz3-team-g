import { NextResponse, type NextRequest } from 'next/server'
import { canonicalPath } from '@/lib/routing/canonical-path'

// BK-25: send a case variant of a page address ("/Ai-matching") to the real page, which then applies its own
// access rule (a Guest on /ai-matching goes to /login). Only paths whose first segment has a capital letter run here.
export function middleware(request: NextRequest) {
  const target = canonicalPath(request.nextUrl.pathname)
  if (!target) return NextResponse.next()
  const url = request.nextUrl.clone()
  url.pathname = target
  return NextResponse.redirect(url, 308)
}

export const config = { matcher: ['/((?!api|_next|[^/]*\\.)[^/]*[A-Z][^/]*)/:rest*', '/((?!api|_next|[^/]*\\.)[^/]*[A-Z][^/]*)'] }
