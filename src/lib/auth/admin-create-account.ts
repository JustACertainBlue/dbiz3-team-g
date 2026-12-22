// "Tạo tài khoản" popup of the account list (human decision 2026-12-19): the admin types name, email and password. HDT creates
// a UBND (plus its village name, every UBND has one), a UBND creates a Provider in its own village. Phone, address and contact
// are left empty: the owner fills them in later. Order: save, then email; a failed email does not undo the account.
import type { SessionContext } from './session'
import { AuthError, createManagedAccount, passwordInput } from './lifecycle'
import { accountEmailConfigured, accountEmailSender, type AccountEmailSender } from '../email/account-email'
import { logger } from '../log'

export async function createAccountAndNotify(session: SessionContext, input: unknown, send?: AccountEmailSender) {
  if (!session.authenticated || session.role !== 'ADMIN' || !session.permissions.includes('manage_users')) throw new AuthError('Forbidden', 403)
  const data = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const password = typeof data.password === 'string' ? data.password : ''
  passwordInput(password, password)
  // spec-AUT EARS / ADR 0001: no email service, no account.
  if (!send && !accountEmailConfigured()) throw new AuthError('Email chưa được cấu hình. Chưa thể tạo tài khoản vì hệ thống chưa gửi được email đăng nhập.', 503)
  const kind = session.adminType === 'HDT' ? 'ubnd' : 'provider'
  const fields = { name: data.name, email: data.email, ...(kind === 'ubnd' ? { village_name: data.village_name } : { village_id: session.assignedVillageId }) }
  const created = await createManagedAccount(session, kind, fields, () => {}, password)
  let status: 'Success' | 'Dev outbox' | 'Fail'
  try {
    status = await (send ?? accountEmailSender())({ to: String(data.email).trim().toLowerCase(), name: String(data.name).trim(), password })
  } catch (error) {
    status = 'Fail'
    logger.error('account email failed', { user_id: created.user_id }, error)
  }
  return { ...created, email_delivery_status: status }
}
