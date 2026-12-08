import { NextResponse } from 'next/server'
import { checkReadiness } from '@/lib/observability/readiness'

// Readiness: 200 only when DATABASE_APP_URL is set and SELECT 1 works (cached 30 s). The body never carries error detail.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET() {
  const result = await checkReadiness()
  const headers = { 'Cache-Control': 'no-store' }
  return result.ok
    ? NextResponse.json({ status: 'pass' }, { headers })
    : NextResponse.json({ status: 'fail', checks: result.checks }, { status: 503, headers })
}
