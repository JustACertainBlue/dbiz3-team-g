import { sessionContextFromRequest } from '@/lib/auth/session'
import {
  getAgencyProfile,
  updateAgencyProfile,
  AgencyError,
} from '@/lib/prf/agency-service'
import { ZodError } from 'zod'
import { internalErrorBody, INTERNAL_ERROR_MESSAGE } from '@/lib/log/route-error'

export async function GET(
  req: Request,
  { params }: { params: { agencyId: string } | Promise<{ agencyId: string }> },
): Promise<Response> {
  try {
    const resolved = await Promise.resolve(params)
    const session = (await sessionContextFromRequest(req))
    const profile = await getAgencyProfile(resolved.agencyId, session)
    return new Response(JSON.stringify(profile), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (error: unknown) {
    const status = error instanceof AgencyError ? error.statusCode : 500
    return new Response(JSON.stringify(internalErrorBody(error, { route: '/api/prf/agency/[agencyId]', op: 'load agency profile' }, { error: error instanceof AgencyError ? error.message : INTERNAL_ERROR_MESSAGE })), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: { agencyId: string } | Promise<{ agencyId: string }> },
): Promise<Response> {
  try {
    const resolved = await Promise.resolve(params)
    const session = (await sessionContextFromRequest(req))

    const body = await req.json()
    const result = await updateAgencyProfile(resolved.agencyId, session, body)
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (error: unknown) {
    if (error instanceof ZodError) {
      return new Response(JSON.stringify({ error: 'Validation Error', issues: error.issues }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (error instanceof AgencyError) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: error.statusCode,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return new Response(JSON.stringify(internalErrorBody(error, { route: '/api/prf/agency/[agencyId]', op: 'update agency profile' }, { error: 'Internal Server Error' })), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}
