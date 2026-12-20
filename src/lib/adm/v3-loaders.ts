// Server-side loaders of the admin screens in mockup v3 (38 overview, 41 review list). They read the shared
// repository and apply the existing scope rules; the pure logic is in v3-overview.ts and v3-review-queue.ts.
import { demoRepository } from '@/lib/db/application-store'
import { agencyReviewQueueItems } from '@/lib/auth/agency-review'
import { adminProviderQueue } from '@/lib/prf/provider-review-view'
import { hanoiDate } from '@/lib/time/hanoi-time'
import { loadAgencies, loadProviders } from '@/lib/db/seed-loader'
import { catalogRows } from '@/lib/explore/seed-repository'
import { providerReviewState } from '@/lib/prf/provider-review-view'
import type { SessionContext } from '@/lib/auth/session'
import { overviewFromTotals } from './v3-overview'
import { buildReviewQueue, type ProviderQueueRow } from './v3-review-queue'

export type AdminKind = 'HDT' | 'UBND'

/** HDT = whole city; UBND = its assigned village. Anyone else gets null. */
export function adminScope(session: SessionContext): { adminType: AdminKind; villageId: string | null } | null {
  if (!session.authenticated || session.role !== 'ADMIN') return null
  if (session.adminType === 'HDT') return { adminType: 'HDT', villageId: null }
  if (session.adminType === 'UBND' && session.assignedVillageId) return { adminType: 'UBND', villageId: session.assignedVillageId }
  return null
}

export const hanoiToday = () => hanoiDate(new Date())

// Egress round 6: the numbers come from SQL aggregates (ApplicationStore.adminOverview), not from every booking, chat and
// status change; workshops and companies come from the catalog read cache. Same result as buildOverview (tests/unit/egress-round6).
export async function loadOverview(session: SessionContext, from: string, to: string) {
  const scope = adminScope(session)
  if (!scope) throw new Error('FORBIDDEN')
  const [agencies, providers, providerRows, versions] = await Promise.all([loadAgencies(), loadProviders(), catalogRows('provider_profiles'), catalogRows('provider_profile_versions')])
  const scoped = (scope.villageId ? providers.filter(p => p.village_id === scope.villageId) : providers).map(p => ({
    provider_id: p.provider_id, business_name: p.business_name, village_id: p.village_id, account_status: p.account_status,
    review_status: providerReviewState(providerRows.find(r => r.provider_id === p.provider_id) ?? {}, versions).review_status,
  }))
  const today = hanoiToday()
  const totals = await demoRepository().adminOverview!({ from, to, today, providerIds: scope.villageId ? scoped.map(p => p.provider_id) : null })
  return overviewFromTotals({
    villageId: scope.villageId, from, to, today, providers: scoped, totals,
    agencies: agencies.map(a => ({ agency_id: a.agency_id, company_name: a.company_name, account_status: a.account_status })),
  })
}

export async function loadReviewQueue(session: SessionContext) {
  const scope = adminScope(session)
  if (!scope) throw new Error('FORBIDDEN')
  // Egress round 6: catalog tables through the read cache (a write of this process drops it), not read whole each time.
  const [providers, versions, villages] = await Promise.all([catalogRows('provider_profiles'), catalogRows('provider_profile_versions'), catalogRows('villages')])
  const { rows } = adminProviderQueue(providers, versions, villages, scope.villageId ?? null)
  const workshops: ProviderQueueRow[] = rows.map(r => ({
    provider_id: r.provider_id,
    name: String(r.version?.business_name || r.provider_id),
    villageName: String(r.village?.name || ''),
    reviewStatus: r.state.review_status,
    submitted: String(r.version?.submitted_at || ''),
  }))
  const agencies = scope.adminType === 'HDT' ? await agencyReviewQueueItems(session) : []
  return { adminType: scope.adminType, rows: buildReviewQueue(scope.adminType, agencies, workshops, new Date().toISOString()) }
}
