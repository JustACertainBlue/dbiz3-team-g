import { objectExists } from '@/lib/storage/object-store'
import { randomUUID } from 'node:crypto'
import type { SessionContext } from './session'
import { demoRepository } from '../db/application-store'
import { catalogRows } from '../explore/seed-repository'
import { INSERT_ONLY, type TableScope } from '../db/scope'
import { registrationKey, taxKey } from '../db/lock-keys'
import { authDelivery, deliveredStatus, issueResubmission, type Delivery } from './lifecycle'
import { emailMode } from '../email/config'
import { withDelivery } from '../email/deferred'
import { logger } from '../log'
import { isExpectedError } from '../log/route-error'

const CHANGE_RMI_NEXT_STEP = 'Yêu cầu thay đổi này đã đóng. Vui lòng bổ sung theo góp ý của HDT và gửi thay đổi mới từ hồ sơ Agency.'

function authorize(session: SessionContext) {
  if (!session.authenticated || session.role !== 'ADMIN' || session.adminType !== 'HDT' || !session.permissions.includes('manage_users')) throw new Error('FORBIDDEN')
}
/** Egress round 7: the account fields the review screen shows (VER119 §3), read by key; never the password hash. */
const ACCOUNT_COLUMNS = ['user_id', 'full_name', 'email', 'role_code', 'admin_type', 'account_status', 'created_at', 'last_login']
export async function agencyReviews(session: SessionContext) {
  authorize(session)
  const repo = demoRepository()
  const registrations = (await Promise.all((await repo.all('agency_registration_requests')).map(async row => {
    const version = (await repo.find('registration_submission_versions', item => item.registration_request_id === row.registration_request_id && item.version_no === row.current_version_no))
    return { id: row.registration_request_id, kind: 'registration', name: version?.company_name || row.email, status: row.current_status, submitted: version?.submitted_at || row.created_at, fields: version ? Object.fromEntries(Object.entries(version).filter(([key]) => !['submitted_by','registration_request_id'].includes(key))) : {}, account: row.agency_user_id ? (await repo.findBy('user_accounts', { user_id: row.agency_user_id }, ACCOUNT_COLUMNS)) : undefined, history: (await repo.all('agency_review_records')).filter(item => item.registration_request_id === row.registration_request_id), documents: (await Promise.all((await repo.all('registration_documents')).filter(item => item.registration_request_id === row.registration_request_id && item.version_no === row.current_version_no).map(async item => { const file = (await repo.find('stored_files', file => file.file_id === item.file_id)); return { type: item.document_type, name: file?.file_name || 'Tài liệu chưa có file', available: Boolean(file && /^[0-9a-f-]{36}$/i.test(file.file_id) && file.storage_key === 'registration-documents/' + file.file_id && (await objectExists(file.storage_key))), href: file ? '/api/auth/agency-reviews/documents/' + file.file_id : null } }))) }
  })))
  const changes = (await Promise.all((await repo.all('agency_major_change_requests')).map(async row => {
    const profile = (await repo.find('agency_profiles', item => item.agency_id === row.agency_id))
    return { id: row.major_change_id, kind: 'change', name: profile?.company_name || row.agency_id, status: row.review_status, submitted: row.submitted_at, fields: { company_name: profile?.company_name || '', tax_id: profile?.tax_id || '', proposed_company_name: row.proposed_company_name, proposed_tax_id: row.proposed_tax_id }, account: profile?.user_id ? (await repo.findBy('user_accounts', { user_id: profile.user_id }, ACCOUNT_COLUMNS)) : undefined, history: (await repo.all('agency_review_records')).filter(item => item.major_change_id === row.major_change_id), documents: [] }
  })))
  // VER119 §3 (#225): account id, role (admin_type only for ADMIN), status, organization, created date, last login.
  return (await Promise.all([...registrations, ...changes].map(async ({ account, ...item }) => ({ ...item, account: account ? {
    user_id: account.user_id, name: account.full_name, email: account.email, role: account.role_code,
    ...(account.role_code === 'ADMIN' ? { admin_type: account.admin_type } : {}),
    status: account.account_status,
    organization: (await repo.find('agency_profiles', profile => profile.user_id === account.user_id))?.company_name || String((item.fields as Record<string, unknown>).company_name || ''),
    created_at: account.created_at, last_login: account.last_login,
  } : null }))))
}
/**
 * Egress round 6: the agency items of the admin review queue (/admin "Hồ sơ cần bạn xem", mockup v3 screen 41): the same id,
 * kind, name, status, submitted, fields and history as agencyReviews(), read by key and in light columns, without the
 * documents (no stored_files, no Storage existence check) and without the accounts. /admin/agencies and the API keep agencyReviews.
 */
export async function agencyReviewQueueItems(session: SessionContext) {
  authorize(session)
  const repo = demoRepository()
  const [requests, changes, profiles] = await Promise.all([
    repo.select('agency_registration_requests', { columns: ['registration_request_id', 'current_version_no', 'email', 'current_status', 'created_at'] }),
    repo.select('agency_major_change_requests', { columns: ['major_change_id', 'agency_id', 'review_status', 'submitted_at', 'proposed_company_name', 'proposed_tax_id'] }),
    catalogRows('agency_profiles'),
  ])
  const current = requests.filter(row => row.registration_request_id && row.current_version_no).map(row => ({ registration_request_id: row.registration_request_id, version_no: row.current_version_no }))
  const requestIds = requests.map(row => row.registration_request_id).filter(Boolean), changeIds = changes.map(row => row.major_change_id).filter(Boolean)
  const [versions, requestRecords, changeRecords] = await Promise.all([
    current.length ? repo.select('registration_submission_versions', { where: current }) : Promise.resolve([]),
    requestIds.length ? repo.where('agency_review_records', { registration_request_id: requestIds }) : Promise.resolve([]),
    changeIds.length ? repo.where('agency_review_records', { major_change_id: changeIds }) : Promise.resolve([]),
  ])
  const registrations = requests.map(row => {
    const version = versions.find(item => item.registration_request_id === row.registration_request_id && item.version_no === row.current_version_no)
    return {
      id: row.registration_request_id, kind: 'registration', name: version?.company_name || row.email, status: row.current_status, submitted: version?.submitted_at || row.created_at,
      fields: version ? Object.fromEntries(Object.entries(version).filter(([key]) => !['submitted_by', 'registration_request_id'].includes(key))) : {},
      history: requestRecords.filter(item => item.registration_request_id === row.registration_request_id),
    }
  })
  const legalChanges = changes.map(row => {
    const profile = profiles.find(item => item.agency_id === row.agency_id)
    return {
      id: row.major_change_id, kind: 'change', name: profile?.company_name || row.agency_id, status: row.review_status, submitted: row.submitted_at,
      fields: { company_name: profile?.company_name || '', tax_id: profile?.tax_id || '', proposed_company_name: row.proposed_company_name, proposed_tax_id: row.proposed_tax_id },
      history: changeRecords.filter(item => item.major_change_id === row.major_change_id),
    }
  })
  return [...registrations, ...legalChanges]
}
export async function reviewAgency(session: SessionContext, id: string, kind: string, decision: string, comment: string, delivery?: Delivery) {
  authorize(session)
  if (!['Approve','Reject','Request More Information'].includes(decision) || (decision !== 'Approve' && !comment.trim())) throw new Error('INVALID_REVIEW')
  const now = new Date().toISOString()
  const reviewRepo = demoRepository()
  const scopes: Record<string, TableScope> = { agency_review_records: { where: INSERT_ONLY }, notifications: { where: INSERT_ONLY }, audit_logs: { where: INSERT_ONLY } }
  const locks: string[] = [registrationKey(id)]
  if (kind === 'change') {
    const change = (await reviewRepo.where('agency_major_change_requests', { major_change_id: id }))[0]
    if (!change) throw new Error('STALE_REVIEW')
    scopes.agency_major_change_requests = { where: { major_change_id: id } }
    scopes.agency_profiles = { where: change.proposed_tax_id ? [{ agency_id: change.agency_id }, { tax_id: change.proposed_tax_id }] : { agency_id: change.agency_id } }
    if (change.proposed_tax_id) locks.push(taxKey(change.proposed_tax_id))
  } else {
    const registrationRow = (await reviewRepo.where('agency_registration_requests', { registration_request_id: id }))[0]
    if (!registrationRow) throw new Error('STALE_REVIEW')
    scopes.agency_registration_requests = { where: { registration_request_id: id } }
    scopes.user_accounts = registrationRow.agency_user_id ? { where: { user_id: registrationRow.agency_user_id } } : { where: INSERT_ONLY }
    scopes.agency_review_records = { where: { registration_request_id: id } }
    scopes.registration_resubmission_tokens = { where: { registration_request_id: id } }
  }
  const notificationId = randomUUID()
  const recipientId = (await reviewRepo.transaction({ locks, tables: scopes }, tables => {
    const table = (name: string) => tables[name] ??= []
    let recipient = '', version = ''
    if (kind === 'change') {
      const change = table('agency_major_change_requests').find(row => row.major_change_id === id && row.review_status === 'Pending Review')
      if (!change) throw new Error('STALE_REVIEW')
      const profile = table('agency_profiles').find(row => row.agency_id === change.agency_id)
      if (!profile) throw new Error('MISSING_PROFILE')
      recipient = profile.user_id
      if (decision === 'Approve') {
        if (change.proposed_tax_id && table('agency_profiles').some(row => row.agency_id !== profile.agency_id && row.tax_id === change.proposed_tax_id)) throw new Error('DUPLICATE_TAX_ID')
        if (change.proposed_company_name) profile.company_name = change.proposed_company_name
        if (change.proposed_tax_id) profile.tax_id = change.proposed_tax_id
        profile.updated_at = now
      }
      // spec-AUT FR-018 (#57, #83): Request More Information closes a major change like Reject; the decision record
      // keeps "Request More Information" and the Agency submits a new change. Closed changes carry reviewed_at.
      change.review_status = decision === 'Approve' ? 'Approved' : 'Rejected'
      change.reviewed_at = now
    } else if (kind === 'registration') {
      const registration = table('agency_registration_requests').find(row => row.registration_request_id === id && row.current_status === 'Pending Approval')
      if (!registration) throw new Error('STALE_REVIEW')
      const account = table('user_accounts').find(row => row.user_id === registration.agency_user_id)
      if (!account) throw new Error('AUTH_SETUP_REQUIRED')
      recipient = account.user_id; version = registration.current_version_no
      const lastReview = table('agency_review_records').filter(row => row.registration_request_id === id && row.registration_version_no === version).sort((a,b) => b.decided_at.localeCompare(a.decided_at))[0]
      if (lastReview?.decision === 'Request More Information' && decision !== 'Request More Information') throw new Error('STALE_REVIEW')
      if (decision !== 'Request More Information') {
        registration.current_status = decision === 'Approve' ? 'Approved' : 'Rejected'
        account.account_status = registration.current_status; account.updated_at = now
        for (const token of table('registration_resubmission_tokens')) if (token.registration_request_id === id && !token.used_at) token.invalidated_at = now
      }
      registration.updated_at = now
    } else throw new Error('INVALID_REVIEW')
    table('agency_review_records').push({ review_id: randomUUID(), registration_request_id: kind === 'registration' ? id : '', registration_version_no: version, major_change_id: kind === 'change' ? id : '', hdt_user_id: session.userId!, decision, comments: comment.trim(), decided_at: now })
    table('notifications').push({ notification_id: notificationId, recipient_user_id: recipient, event_type: 'Registration Reviewed', source_type: kind === 'change' ? 'AgencyMajorChange' : 'AgencyRegistration', source_id: id, payload: JSON.stringify(kind === 'change' && decision === 'Request More Information' ? { decision, comment, next_step: CHANGE_RMI_NEXT_STEP } : { decision, comment }), created_at: now, read_at: '', email_delivery_status: 'Fail' })
    table('audit_logs').push({ audit_id: randomUUID(), actor_user_id: session.userId!, action: 'REVIEW_AGENCY', target_type: kind, target_id: id, occurred_at: now, change_or_result: JSON.stringify({ decision, comment }) })
    return recipient
  }))
  const emailStatus = delivery || emailMode() ? await emailDecision() : 'Not configured'
  return { success: true, email_delivery_status: emailStatus, in_app_status: 'Success' }

  // #124: the decision above is already saved, and a failing email must not undo it. The email goes out in its own unit of
  // work: when it fails, the edit link of Request More Information is rolled back and earlier links stay as they were.
  async function emailDecision(): Promise<string> {
    try {
      const send = delivery ?? authDelivery()
      if (kind === 'registration' && decision === 'Request More Information') {
        await withDelivery(send, hand => reviewRepo.transaction({ locks: [registrationKey(id)], tables: {
          agency_registration_requests: { where: { registration_request_id: id }, lock: 'none' },
          registration_resubmission_tokens: { where: { registration_request_id: id } },
        } }, tables => issueResubmission(tables, id, hand, comment)))
      } else {
        const account = (await reviewRepo.where('user_accounts', { user_id: recipientId }))[0]
        if (!account) return 'Fail'
        const outcome = decision === 'Approve' ? 'approved' : decision === 'Reject' ? 'rejected' : 'needs-information'
        await withDelivery(send, async hand => hand({ kind: `${kind}-${outcome}`, to: account.email, comment }))
      }
      await reviewRepo.updateWhere('notifications', { notification_id: notificationId }, { email_delivery_status: 'Success' })
      return deliveredStatus()
    } catch (error) {
      if (!isExpectedError(error)) logger.error('review email failed', { op: 'agency review' }, error)
      return 'Fail'
    }
  }
}
