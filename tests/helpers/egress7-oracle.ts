// Egress round 7 oracles: verbatim copies of the code of main 6d7da537 (before findBy), used to compare results only.
// Only the store import is re-pointed to '@/lib/db/application-store'; the bodies are unchanged.
import type { SessionContext } from '@/lib/auth/session'
import { demoRepository } from '@/lib/db/application-store'
import type { RegistrationStatus } from '@/lib/auth/registration-status'
import type { MatchingSession } from '@/lib/matching/session-service'
import { emptyConversationState, normalizeConversationState, type AitConversationState } from '@/lib/ait/conversation-state'

// src/lib/auth/registration-status.ts @ 6d7da537
export async function oldRegistrationStatusForLogin(email: string): Promise<RegistrationStatus | null> {
  const repo = demoRepository()
  const account = await repo.find('user_accounts', row => row.email.toLowerCase() === email.trim().toLowerCase())
  if (!account || account.role_code !== 'Tour_Agency') return null
  if (account.account_status !== 'Pending Approval' && account.account_status !== 'Rejected') return null
  const request = await repo.find('agency_registration_requests', row => row.agency_user_id === account.user_id)
  const reviews = request
    ? (await repo.all('agency_review_records')).filter(row => row.registration_request_id === request.registration_request_id && row.registration_version_no === request.current_version_no)
      .sort((a, b) => String(b.decided_at).localeCompare(String(a.decided_at)))
    : []
  const last = reviews[0]
  if (account.account_status === 'Rejected') return { status: 'rejected', reason: last?.comments ?? '', reviewed_at: last?.decided_at ?? '' }
  if (request?.current_status === 'Request More Information' || last?.decision === 'Request More Information') return { status: 'revise', reason: last?.comments ?? '', reviewed_at: last?.decided_at ?? '' }
  return { status: 'pending', reason: '', reviewed_at: '' }
}

// src/lib/matching/session-service.ts @ 6d7da537
export async function oldGetMatchingSession(sessionId: string): Promise<MatchingSession | null> {
  const row = (await demoRepository().find('matching_sessions', item => item.matching_session_id === sessionId))
  if (!row) return null
  return {
    matching_session_id: row.matching_session_id,
    session_id: row.matching_session_id,
    agency_id: row.agency_id,
    started_at: new Date(row.started_at),
    last_activity_at: new Date(row.last_activity_at),
    status: row.status === 'closed' ? 'closed' : 'active',
  }
}

// src/lib/ai/conversation-store.ts @ 6d7da537
export async function oldLoadConversationState(sessionId: string): Promise<AitConversationState> {
  const row = await demoRepository().find('matching_sessions', item => item.matching_session_id === sessionId)
  if (!row?.conversation_context) return emptyConversationState()
  try {
    const raw = typeof row.conversation_context === 'string' ? JSON.parse(row.conversation_context) : row.conversation_context
    return normalizeConversationState(raw)
  } catch {
    return emptyConversationState()
  }
}

// src/lib/auth/account-service.ts @ 6d7da537
export async function oldOwnAccount(session: SessionContext) {
  if (!session.authenticated || !session.userId) throw new Error('UNAUTHENTICATED')
  const row = (await demoRepository().find('user_accounts', account => account.user_id === session.userId))
  if (!row) throw new Error('UNAUTHENTICATED')
  const repo = demoRepository()
  const agency = session.agencyId ? (await repo.find('agency_profiles', item => item.agency_id === session.agencyId)) : undefined
  const provider = session.providerId ? (await repo.find('provider_profiles', item => item.provider_id === session.providerId)) : undefined
  const version = provider ? (await repo.find('provider_profile_versions', item => item.provider_id === provider.provider_id && item.version_no === provider.current_version_no)) : undefined
  // Admin header (UI v3, human decision 2026-11-18): a UBND admin's unit is "UBND xã <village>" from the village
  // assignment (read only). HDT and unassigned UBND accounts get no organisation.
  const assignment = session.adminType === 'UBND' ? (await repo.find('ubnd_village_assignments', item => item.ubnd_user_id === session.userId)) : undefined
  const village = assignment ? (await repo.find('villages', item => item.village_id === assignment.village_id)) : undefined
  const unit = village?.name ? `UBND xã ${village.name}` : ''
  return { full_name: row.full_name, title: row.title, phone: row.phone, email: row.email, account_status: row.account_status, created_at: row.created_at, role: session.role, admin_type: session.adminType, data_scope: session.dataScope, organization: agency?.company_name || version?.business_name || unit, business_href: session.agencyId ? `/agency/${session.agencyId}` : session.providerId ? `/provider/${session.providerId}` : null }
}
