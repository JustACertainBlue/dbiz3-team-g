import { NextRequest, NextResponse } from 'next/server'
import { filterDashboardMetrics } from '@/lib/adm/metrics-service'
import { adminSessionFromRequest } from '@/lib/adm/admin-session'
import { TimePreset, CollaborationSortBy } from '@/lib/adm/types'
import { internalErrorBody, INTERNAL_ERROR_MESSAGE } from '@/lib/log/route-error'

const getSessionFromRequest = adminSessionFromRequest

export async function GET(req: NextRequest) {
  const session = (await getSessionFromRequest(req))
  if (!session || !session.authenticated) {
    return NextResponse.json(
      { error: 'Authentication required. Please provide a valid session.' },
      { status: 401 }
    )
  }

  if (session.role !== 'ADMIN' || !session.adminType) {
    return NextResponse.json(
      { error: 'Forbidden: Admin privileges required to view dashboard.' },
      { status: 403 }
    )
  }

  try {
    const { searchParams } = new URL(req.url)
    const preset = searchParams.get('preset') as TimePreset | null
    const startDate = searchParams.get('startDate') || undefined
    const endDate = searchParams.get('endDate') || undefined
    const villageId = searchParams.get('villageId') || undefined
    const rawAgencyParam = searchParams.getAll('agencyId')
    const agencyIds = rawAgencyParam.flatMap(a => a.split(',')).map(s => s.trim()).filter(Boolean)
    const agencyId = agencyIds.join(',') || undefined

    const rawProviderParam = searchParams.getAll('providerId')
    const providerIds = rawProviderParam.flatMap(p => p.split(',')).map(s => s.trim()).filter(Boolean)
    const providerId = providerIds.join(',') || undefined

    const sortBy = searchParams.get('sortBy') as CollaborationSortBy | null

    const data = await filterDashboardMetrics(session, {
      preset: preset || undefined,
      startDate,
      endDate,
      villageId,
      agencyId,
      providerId,
      agencyIds: agencyIds.length > 0 ? agencyIds : undefined,
      providerIds: providerIds.length > 0 ? providerIds : undefined,
      sortBy: sortBy || undefined,
    })

    return NextResponse.json(data, { status: 200 })
  } catch (err: any) {
    // Scope refusals from scope-guard carry "Forbidden" and stay a 403 with their own message; anything else is a 500 that
    // shows only the generic sentence (the raw message stays in the log, M5).
    const message = typeof err?.message === 'string' ? err.message : ''
    if (message.includes('Forbidden')) {
      return NextResponse.json({ error: message }, { status: 403 })
    }
    return NextResponse.json(internalErrorBody(err, { route: '/api/adm/dashboard', op: 'load dashboard' }, { error: INTERNAL_ERROR_MESSAGE }), { status: 500 })
  }
}
