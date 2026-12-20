// Egress round 6 oracles: VERBATIM copies of the read paths of main d49b9207 (before round 6), used to prove that the new
// reads return the same values. Do not "fix" them: they are the definition of "the old way".
import { demoRepository } from '@/lib/db/application-store'
import { agencyReviews } from '@/lib/auth/agency-review'
import { adminProviderQueue, providerReviewState } from '@/lib/prf/provider-review-view'
import { loadAgencies, loadBookings, loadBookingStatusHistory, loadChatSessions, loadProviders } from '@/lib/db/seed-loader'
import type { SessionContext } from '@/lib/auth/session'
import { adminScope, hanoiToday } from '@/lib/adm/v3-loaders'
import { buildOverview } from '@/lib/adm/v3-overview'
import { buildReviewQueue, type ProviderQueueRow } from '@/lib/adm/v3-review-queue'

export async function oldLoadOverview(session: SessionContext, from: string, to: string) {
  const scope = adminScope(session)
  if (!scope) throw new Error('FORBIDDEN')
  const [bookings, chats, agencies, providers, versions, history] = await Promise.all([
    loadBookings(), loadChatSessions(), loadAgencies(), loadProviders(), demoRepository().all('provider_profile_versions'), loadBookingStatusHistory(),
  ])
  const providerRows = await demoRepository().all('provider_profiles')
  return buildOverview({
    villageId: scope.villageId, from, to, today: hanoiToday(),
    providers: providers.map(p => ({
      provider_id: p.provider_id, business_name: p.business_name, village_id: p.village_id, account_status: p.account_status,
      review_status: providerReviewState(providerRows.find(r => r.provider_id === p.provider_id) ?? {}, versions).review_status,
    })),
    agencies: agencies.map(a => ({ agency_id: a.agency_id, company_name: a.company_name, account_status: a.account_status })),
    bookings, chats, history,
  })
}

export async function oldLoadReviewQueue(session: SessionContext) {
  const scope = adminScope(session)
  if (!scope) throw new Error('FORBIDDEN')
  const repo = demoRepository()
  const [providers, versions, villages] = await Promise.all([repo.all('provider_profiles'), repo.all('provider_profile_versions'), repo.all('villages')])
  const { rows } = adminProviderQueue(providers, versions, villages, scope.villageId ?? null)
  const workshops: ProviderQueueRow[] = rows.map(r => ({
    provider_id: r.provider_id,
    name: String(r.version?.business_name || r.provider_id),
    villageName: String(r.village?.name || ''),
    reviewStatus: r.state.review_status,
    submitted: String(r.version?.submitted_at || ''),
  }))
  const agencies = scope.adminType === 'HDT' ? await agencyReviews(session) : []
  return { adminType: scope.adminType, rows: buildReviewQueue(scope.adminType, agencies, workshops, new Date().toISOString()) }
}

/** The fields of an agencyReviews() item that the review queue uses (round 6 decision: id, kind, name, status, submitted, fields, history). */
export const queueProjection = (items: Array<Record<string, unknown>>) =>
  items.map(({ id, kind, name, status, submitted, fields, history }) => ({ id, kind, name, status, submitted, fields, history }))

export async function oldListMatchingSessions(agencyId: string, limit = 20) {
  const repository = demoRepository()
  const sessions = (await repository.where('matching_sessions', { agency_id: agencyId }))
  const messages = (await repository.where('matching_messages', { sender: 'Agency' }))
  const firstText = new Map<string, { sent_at: string; text: string }>()
  for (const row of messages) {
    const seen = firstText.get(row.matching_session_id)
    if (!seen || Date.parse(row.sent_at) < Date.parse(seen.sent_at)) firstText.set(row.matching_session_id, { sent_at: row.sent_at, text: row.text })
  }
  return sessions
    .filter(row => firstText.has(row.matching_session_id))
    .sort((a, b) => Date.parse(b.last_activity_at) - Date.parse(a.last_activity_at))
    .slice(0, limit)
    .map(row => ({
      session_id: row.matching_session_id,
      title: firstText.get(row.matching_session_id)!.text,
      started_at: row.started_at,
      last_activity_at: row.last_activity_at,
    }))
}
