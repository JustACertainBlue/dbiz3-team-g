import { NextResponse } from 'next/server'

// Liveness: the process answers. No database, no configuration (Render's health check points here, not at /readyz).
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export function GET() {
  return NextResponse.json({ status: 'pass' }, { headers: { 'Cache-Control': 'no-store' } })
}
