import { revalidatePaths } from '@/lib/revalidate-paths'
import { sessionContextFromRequest } from '@/lib/auth/session'
import {
  getExperienceById,
  updateExperience,
  deleteExperience,
  ExperienceError,
} from '@/lib/prf/experience-service'
import { ZodError } from 'zod'
import { demoRepository } from '@/lib/db/application-store'
import { internalErrorBody } from '@/lib/log/route-error'

export async function GET(
  req: Request,
  { params }: { params: { experienceId: string } | Promise<{ experienceId: string }> },
): Promise<Response> {
  try {
  const resolved = await Promise.resolve(params)
  const session=(await sessionContextFromRequest(req))
  if(!session.authenticated || session.role!=='Local_Provider')return new Response(JSON.stringify({error:'Chỉ chủ xưởng được xem thông tin quản lý.'}),{status:403})
  const stored=resolved.experienceId?(await demoRepository().where('experiences',{experience_id:resolved.experienceId}))[0]:undefined
  if(!stored || stored.provider_id!==session.providerId)return new Response(JSON.stringify({error:'Không tìm thấy trải nghiệm của xưởng.'}),{status:404})
  const experience = await getExperienceById(resolved.experienceId)
  return new Response(JSON.stringify(experience), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
  } catch (error: unknown) {
    // The row can go between the two reads (ExperienceError 404); anything else is a logged 500 with a JSON body.
    if (error instanceof ExperienceError) return new Response(JSON.stringify({ error: error.message }), { status: error.statusCode, headers: { 'Content-Type': 'application/json' } })
    return new Response(JSON.stringify(internalErrorBody(error, { route: '/api/prf/experience/[experienceId]', op: 'read experience' }, { error: 'Internal Server Error' })), { status: 500, headers: { 'Content-Type': 'application/json' } })
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: { experienceId: string } | Promise<{ experienceId: string }> },
): Promise<Response> {
  try {
    const resolved = await Promise.resolve(params)
    const session = (await sessionContextFromRequest(req))

    const body = await req.json().catch(() => null)
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new ExperienceError('Dữ liệu gửi lên không hợp lệ.', 400)
    const result = await updateExperience(resolved.experienceId, session, body)
    // H18: the preview, the public detail and the workshop pages (their cards) show the save at once.
    const providerId = resolved.experienceId ? (await demoRepository().where('experiences', { experience_id: resolved.experienceId }))[0]?.provider_id : undefined
    revalidatePaths([`/explore/experiences/${resolved.experienceId}`, ...(providerId ? [`/provider/${providerId}/experiences/${resolved.experienceId}`, `/provider/${providerId}/experiences`, `/provider/${providerId}`, `/explore/providers/${providerId}`] : [])])
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (error: unknown) {
    if (error instanceof ExperienceError) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: error.statusCode,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return new Response(JSON.stringify(internalErrorBody(error, { route: '/api/prf/experience/[experienceId]', op: 'update experience' }, { error: 'Internal Server Error' })), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: { experienceId: string } | Promise<{ experienceId: string }> },
): Promise<Response> {
  try {
    const resolved = await Promise.resolve(params)
    const session = (await sessionContextFromRequest(req))

    const result = await deleteExperience(resolved.experienceId, session)
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (error: unknown) {
    if (error instanceof ExperienceError) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: error.statusCode,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return new Response(JSON.stringify(internalErrorBody(error, { route: '/api/prf/experience/[experienceId]', op: 'archive experience' }, { error: 'Internal Server Error' })), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}
