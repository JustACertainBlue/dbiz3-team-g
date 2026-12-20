// Which email service is connected. Everything comes from the environment, so changing provider (for example to Resend
// once the team owns a domain) is a settings change on the host, not a code change.
export type EmailProvider = 'brevo' | 'resend'
export type EmailMode = EmailProvider | 'dev-outbox'

const KEY: Record<EmailProvider, string> = { brevo: 'BREVO_API_KEY', resend: 'RESEND_API_KEY' }
const env = (name: string) => (process.env[name] ?? '').trim()

/** Public address of the site, used in email links. Never taken from a request header, which a caller can forge. */
export function publicUrl(): string {
  const value = env('HAB_PUBLIC_URL') || env('RENDER_EXTERNAL_URL')
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' || (url.protocol === 'http:' && process.env.NODE_ENV !== 'production')) return url.origin
  } catch { /* missing or malformed */ }
  return ''
}
export const emailApiKey = (provider: EmailProvider) => env(KEY[provider])
export const emailSender = () => ({ email: env('HAB_EMAIL_FROM'), name: env('HAB_EMAIL_FROM_NAME') || 'Hanoi Artisan Bridge' })

/** null = not configured. A provider counts only when its key, the sender and the public address are all set. */
export function emailMode(): EmailMode | null {
  const mode = env('HAB_EMAIL_MODE')
  if (mode === 'dev-outbox') return process.env.NODE_ENV === 'production' ? null : mode
  if (mode !== 'brevo' && mode !== 'resend') return null
  return emailApiKey(mode) && emailSender().email && publicUrl() ? mode : null
}
