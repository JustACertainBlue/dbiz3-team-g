import { sessionContextFromRequest } from '@/lib/auth/session'
import {
  reviewProvider,
  ProviderNotFoundError,
  ForbiddenError,
} from '@/lib/prf/provider-service'
import { VerifyProviderSchema } from '@/lib/prf/validators'
import { ZodError } from 'zod'
import { internalErrorBody } from '@/lib/log/route-error'

export async function POST(
  req: Request,
  { params }: { params: { providerId: string } | Promise<{ providerId: string }> },
): Promise<Response> {
  try {
    const resolvedParams = await Promise.resolve(params)
    const providerId = resolvedParams.providerId

    const session = (await sessionContextFromRequest(req))

    let body: unknown = {}
    try {
      body = await req.json()
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const parsed = VerifyProviderSchema.parse(body)
    const result = await reviewProvider(
      providerId,
      session,
      parsed.decision,
      parsed.revision_comments,
    )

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
    if (error instanceof ForbiddenError || (error as { statusCode?: number }).statusCode === 403) {
      return new Response(JSON.stringify({ error: (error as Error).message || 'Forbidden' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (
      error instanceof ProviderNotFoundError ||
      (error as { statusCode?: number }).statusCode === 404
    ) {
      return new Response(JSON.stringify({ error: 'Provider not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if ((error as { statusCode?: number }).statusCode === 409) {
      // spec-PRF #33: no version in Pending Verification to request a revision on.
      return new Response(JSON.stringify({ error: (error as Error).message }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if ((error as { statusCode?: number }).statusCode === 400) {
      return new Response(JSON.stringify({ error: (error as Error).message }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify(internalErrorBody(error, { route: '/api/prf/provider/[providerId]/verify', op: 'verify provider' }, { error: 'Internal Server Error' })), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}
