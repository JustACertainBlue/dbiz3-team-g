import { demoRepository } from '../db/application-store'

export type RegistrationStatus = { status: 'pending' | 'revise' | 'rejected'; reason: string; reviewed_at: string }

/**
 * Screens 18b/18c: what an Agency whose password was just verified is told about its registration.
 * Call only after the password matched (the login route does). Returns only these three fields; null for any other account.
 */
export async function registrationStatusForLogin(email: string): Promise<RegistrationStatus | null> {
  const repo = demoRepository()
  // Egress round 7: keyed reads of only the columns used (the unique index user_accounts_email_uq is on lower(email)).
  const account = await repo.findBy('user_accounts', { 'lower(email)': email.trim().toLowerCase() }, ['user_id', 'role_code', 'account_status'])
  if (!account || account.role_code !== 'Tour_Agency') return null
  if (account.account_status !== 'Pending Approval' && account.account_status !== 'Rejected') return null
  const request = await repo.findBy('agency_registration_requests', { agency_user_id: account.user_id }, ['registration_request_id', 'current_version_no', 'current_status'])
  const reviews = request
    ? (await repo.select('agency_review_records', { where: { registration_request_id: request.registration_request_id, registration_version_no: request.current_version_no }, columns: ['decision', 'comments', 'decided_at'] }))
      .sort((a, b) => String(b.decided_at).localeCompare(String(a.decided_at)))
    : []
  const last = reviews[0]
  if (account.account_status === 'Rejected') return { status: 'rejected', reason: last?.comments ?? '', reviewed_at: last?.decided_at ?? '' }
  if (request?.current_status === 'Request More Information' || last?.decision === 'Request More Information') return { status: 'revise', reason: last?.comments ?? '', reviewed_at: last?.decided_at ?? '' }
  return { status: 'pending', reason: '', reviewed_at: '' }
}
