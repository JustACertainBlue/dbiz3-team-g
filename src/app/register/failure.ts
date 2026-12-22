// What the form shows when POST /api/register refuses the registration. No OTP was sent in that case, so the page stays here.
import { CHECK_IDENTITY } from '@/lib/auth/registration-refusal'
import { accountMessage } from '../auth-v3/messages'

/** Refusals that are about one field; the API sends them as a single message (contract values, spec-AUT §5.1). */
const FIELD: Record<string, string> = {
  'Registration document required': 'registration_documents',
  'Upload 1–5 documents, up to 10 MB each.': 'registration_documents',
  'Documents must be PDF, JPEG or PNG.': 'registration_documents',
}

export function registrationFailure(answer: unknown): { errors: Record<string, string>; message: string } {
  const data = (answer ?? {}) as { validation_errors?: unknown; error_message?: string; message?: string }
  if (Array.isArray(data.validation_errors)) {
    const errors: Record<string, string> = {}
    for (const { field, message } of data.validation_errors as Array<{ field: string; message: string }>) errors[field] = accountMessage(message)
    return { errors, message: 'Chưa gửi được hồ sơ. Vui lòng kiểm tra các ô được đánh dấu.' }
  }
  const raw = data.error_message || data.message
  const message = accountMessage(raw, 'Chưa gửi được hồ sơ đăng ký. Vui lòng thử lại.')
  // Both fields, whichever it was: the page must not tell them apart.
  if (raw === CHECK_IDENTITY) return { errors: { email: 'Kiểm tra lại email đăng nhập hoặc thử email khác.', tax_id: 'Kiểm tra lại mã số thuế trên giấy phép.' }, message }
  const field = raw ? FIELD[raw] : undefined
  return { errors: field ? { [field]: message } : {}, message }
}
