import { NextResponse } from 'next/server'
import {
  getAgencyPreferenceProfile,
  saveAgencyPreferenceProfile,
  rerankExploreForAgency,
  publicPreferenceProfile,
} from '@/lib/preferences/preference-service'
import { loadExperiences } from '@/lib/db/seed-loader'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { internalErrorBody, INTERNAL_ERROR_MESSAGE } from '@/lib/log/route-error'

// AIT BR-001 / BR-015 (checklist §3 #46): only the authenticated Tour Agency itself reads or writes its
// preference profile. Guest → 401, other roles and other Agencies → 403 (as the other AIT routes).
async function denied(request: Request, agencyId: string): Promise<NextResponse | null> {
  const session = (await sessionContextFromRequest(request))
  if (!session.authenticated) return NextResponse.json({ error: 'Unauthorized', redirectTo: '/login' }, { status: 401 })
  if (session.role !== 'Tour_Agency' || session.agencyId !== agencyId) {
    return NextResponse.json({ error: 'Only the Tour Agency itself can access its preference profile' }, { status: 403 })
  }
  return null
}

export async function GET(
  request: Request,
  { params }: { params: { agencyId: string } }
) {
  const refusal = (await denied(request, params.agencyId))
  if (refusal) return refusal
  try {
    const profile = await getAgencyPreferenceProfile(params.agencyId)
    const experiences = await loadExperiences()
    const reranked = await rerankExploreForAgency(params.agencyId, experiences)

    return NextResponse.json({
      profile: publicPreferenceProfile(profile),
      reranked_explore: reranked,
    })
  } catch (err: any) {
    return NextResponse.json(internalErrorBody(err, { route: '/api/ait/preferences/[agencyId]', op: 'read preferences' }, { error: INTERNAL_ERROR_MESSAGE }), { status: 500 })
  }
}

export async function POST(
  request: Request,
  { params }: { params: { agencyId: string } }
) {
  const refusal = (await denied(request, params.agencyId))
  if (refusal) return refusal
  try {
    const body = await request.json()
    const profile = await saveAgencyPreferenceProfile({
      agencyId: params.agencyId,
      sessionId: body.session_id,
      tourPreferenceProfile: body.tour_preference_profile || body,
    })

    const experiences = await loadExperiences()
    const reranked = await rerankExploreForAgency(params.agencyId, experiences)

    return NextResponse.json({
      profile: publicPreferenceProfile(profile),
      reranked_explore: reranked,
    }, { status: 200 })
  } catch (err: any) {
    return NextResponse.json(internalErrorBody(err, { route: '/api/ait/preferences/[agencyId]', op: 'save preferences' }, { error: INTERNAL_ERROR_MESSAGE }), { status: 500 })
  }
}
