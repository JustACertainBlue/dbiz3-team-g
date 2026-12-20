// One email over the provider's HTTPS API (Render's free plan blocks the SMTP ports).
import { logger } from '../log'
import { emailApiKey, emailMode, emailSender, type EmailProvider } from './config'

export interface Email { to: string; name?: string; subject: string; text: string; html?: string }
export class EmailSendError extends Error {
  constructor() { super('Chưa gửi được email. Vui lòng thử lại sau.'); this.name = 'EmailSendError' }
}
const TIMEOUT_MS = 8000
/** Reserved names (RFC 2606) of the synthetic seed: a real send would only bounce and hurt the sender's reputation. */
const RESERVED = /[@.](?:invalid|test|localhost)$/i

interface ProviderRequest { url: string; auth: Record<string, string>; body: unknown }
/** The one call to the provider. Returns its HTTP status; throws on a network error or timeout. */
export async function postEmail(provider: EmailProvider, email: Email): Promise<number> {
  const from = emailSender(), key = emailApiKey(provider)
  const request: ProviderRequest = provider === 'brevo'
    ? { url: 'https://api.brevo.com/v3/smtp/email', auth: { 'api-key': key }, body: { sender: from, to: [{ email: email.to, name: email.name }], subject: email.subject, htmlContent: email.html, textContent: email.text } }
    : { url: 'https://api.resend.com/emails', auth: { authorization: `Bearer ${key}` }, body: { from: `${from.name} <${from.email}>`, to: [email.to], subject: email.subject, html: email.html, text: email.text } }
  const response = await fetch(request.url, {
    method: 'POST', headers: { ...request.auth, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(request.body), signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store',
  })
  return response.status
}
export async function sendEmail(email: Email): Promise<void> {
  const provider = emailMode()
  if (provider !== 'brevo' && provider !== 'resend') throw new EmailSendError()
  // The log never holds the address, the text or the key.
  if (RESERVED.test(email.to)) { logger.warn('email not sent: reserved address', { provider }); throw new EmailSendError() }
  let status = 0
  try {
    status = await postEmail(provider, email)
    if (status >= 200 && status < 300) return
  } catch { /* network error or timeout: status stays 0 */ }
  logger.error('email provider refused or did not answer', { provider, status })
  throw new EmailSendError()
}
