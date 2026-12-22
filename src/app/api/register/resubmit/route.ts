import { authResult } from '@/lib/auth/api-result'
import { readResubmission, resubmitRegistration, AuthError } from '@/lib/auth/lifecycle'
import { saveRegistrationFiles,discardRegistrationFiles } from '@/lib/auth/registration-files'
import { publicRefusal } from '@/lib/auth/registration-refusal'
import { RegistrationError } from '@/lib/auth/registration-service'
export async function GET(request: Request) { return (await authResult(async () => (await readResubmission(new URL(request.url).searchParams.get('token') || '')))) }
const hideIdentity = (error: unknown): never => { throw error instanceof AuthError ? new AuthError(publicRefusal(error.message), error.status) : error }
export async function POST(request: Request) { return (await authResult(async () => {
  if (request.headers.get('content-type')?.includes('multipart/form-data')) {
    const form = await request.formData(), token = String(form.get('token') || '')
    ;(await readResubmission(token))
    const data = JSON.parse(String(form.get('data') || '{}'))
    const files = form.getAll('registration_documents').filter((item): item is File => typeof item !== 'string')
    const metadata=files.length?await saveRegistrationFiles(files):[]
    try { return (await resubmitRegistration(token, data, metadata).catch(hideIdentity)) }
    catch (error) { await discardRegistrationFiles(metadata); if (error instanceof RegistrationError) throw new AuthError(error.message, error.status); throw error }
  }
  const body = await request.json(); return (await resubmitRegistration(String(body.token || ''), body.data).catch(hideIdentity))
})) }
