// Credentials email for an account an admin has just created. The provider settings and the HTTPS call are shared with the
// other email flows (config.ts, send.ts; docs/env/email.md). dev-outbox writes a local file, never in production.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { publicUrl, senderMode } from './config'
import { postEmail } from './send'

export type AccountEmail = { to: string; name: string; password: string }
export type AccountEmailStatus = 'Success' | 'Dev outbox'
export type AccountEmailSender = (mail: AccountEmail) => Promise<AccountEmailStatus>

const SUBJECT = 'Tài khoản Hanoi Artisan Bridge của bạn'

export function accountEmailConfigured(): boolean { return senderMode() !== null }

function body(mail: AccountEmail): string {
  const login = `${publicUrl() || 'http://localhost:3000'}/login`
  return [`Xin chào ${mail.name},`, '', 'Quản trị viên đã tạo cho bạn một tài khoản trên Hanoi Artisan Bridge.', '',
    `Trang đăng nhập: ${login}`, `Email: ${mail.to}`, `Mật khẩu tạm: ${mail.password}`, '',
    'Bạn sẽ được yêu cầu đổi mật khẩu ở lần đăng nhập đầu tiên. Không chuyển tiếp email này cho người khác.'].join('\n')
}

/** Errors carry the HTTP status only: never the message, which holds a password. */
export function accountEmailSender(): AccountEmailSender {
  const selected = senderMode()
  if (selected === 'brevo' || selected === 'resend') return async mail => {
    const status = await postEmail(selected, { to: mail.to, name: mail.name, subject: SUBJECT, text: body(mail) })
    if (status < 200 || status >= 300) throw new Error(`Email service answered ${status}`)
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
