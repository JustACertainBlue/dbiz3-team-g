// Credentials email for an account an admin has just created. Two adapters, chosen by HAB_EMAIL_MODE:
// - brevo: Brevo HTTPS API (BREVO_API_KEY + HAB_EMAIL_FROM, a sender verified in Brevo). HTTPS because Render's free web
//   services block outbound SMTP (render.com/docs/outbound-connections).
// - dev-outbox: a local file, never in production.
// Anything else = not configured. Other email flows (OTP, password reset) are not connected to this adapter.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export type AccountEmail = { to: string; name: string; password: string }
export type AccountEmailStatus = 'Success' | 'Dev outbox'
export type AccountEmailSender = (mail: AccountEmail) => Promise<AccountEmailStatus>

const SUBJECT = 'Tài khoản Hanoi Artisan Bridge của bạn'

function mode(): 'brevo' | 'dev-outbox' | null {
  if (process.env.HAB_EMAIL_MODE === 'brevo' && process.env.BREVO_API_KEY && process.env.HAB_EMAIL_FROM) return 'brevo'
  if (process.env.HAB_EMAIL_MODE === 'dev-outbox' && process.env.NODE_ENV !== 'production') return 'dev-outbox'
  return null
}
export function accountEmailConfigured(): boolean { return mode() !== null }

function body(mail: AccountEmail): string {
  const login = `${(process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '')}/login`
  return [`Xin chào ${mail.name},`, '', 'Quản trị viên đã tạo cho bạn một tài khoản trên Hanoi Artisan Bridge.', '',
    `Trang đăng nhập: ${login}`, `Email: ${mail.to}`, `Mật khẩu tạm: ${mail.password}`, '',
    'Bạn sẽ được yêu cầu đổi mật khẩu ở lần đăng nhập đầu tiên. Không chuyển tiếp email này cho người khác.'].join('\n')
}

/** Errors carry the HTTP status only: never the message, which holds a password. */
export function accountEmailSender(): AccountEmailSender {
  const selected = mode()
  if (selected === 'brevo') return async mail => {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY!, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: 'Hanoi Artisan Bridge', email: process.env.HAB_EMAIL_FROM }, to: [{ email: mail.to, name: mail.name }], subject: SUBJECT, textContent: body(mail) }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) throw new Error(`Email service answered ${response.status}`)
    return 'Success'
  }
  if (selected === 'dev-outbox') return async mail => {
    const directory = join(process.cwd(), '.demo-data', 'auth-outbox')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, `${randomUUID()}.json`), JSON.stringify({ kind: 'account-created', to: mail.to, subject: SUBJECT, text: body(mail) }), { mode: 0o600 })
    return 'Dev outbox'
  }
  throw new Error('Email service is not configured')
}
