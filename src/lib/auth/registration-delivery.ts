import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { emailMode } from '../email/config'
import { sendEmail, EmailSendError } from '../email/send'
import { renderOtpEmail } from '../email/templates'
import { RegistrationError, type OtpDelivery } from './registration-service'

/** OTP emails: the configured provider, or the explicit local dev-outbox of PR #11. */
export function registrationDelivery(): OtpDelivery {
  const mode = emailMode()
  if (!mode) {
    // Same wording as the other email flows (lifecycle.ts) — spec-AUT EARS line, ADR 0001.
    throw new RegistrationError('Email chưa được cấu hình. Đăng ký Agency và mã OTP tạm thời chưa dùng được (Email delivery is not configured).', 503)
  }
  if (mode !== 'dev-outbox') return message => async () => {
    try { await sendEmail(renderOtpEmail(message)) }
    catch (error) { if (error instanceof EmailSendError) throw new RegistrationError(error.message, 502); throw error }
  }
  return message => {
    const directory = join(process.cwd(), '.demo-data', 'otp-outbox')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, `${message.registration_request_id}-${randomUUID()}.json`), JSON.stringify(message), { mode: 0o600 })
  }
}
