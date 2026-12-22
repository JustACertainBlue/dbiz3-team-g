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
import { BOOKINGS_PER_PAGE, COLUMN_FIELD, dailySeries, previousRange, statusShares, type DashboardView } from './admin-dashboard-view'
import { calculateTrendPercentage } from './trend-calculator'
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
  return overviewIn(await overviewScope(session), from, to)
}

/** The workshops the admin may see, every company, and the workshop ids to filter by (null = whole city). */
async function overviewScope(session: SessionContext) {
  const scope = adminScope(session)
  if (!scope) throw new Error('FORBIDDEN')
  const [agencies, providers, providerRows, versions] = await Promise.all([loadAgencies(), loadProviders(), catalogRows('provider_profiles'), catalogRows('provider_profile_versions')])
  const scoped = (scope.villageId ? providers.filter(p => p.village_id === scope.villageId) : providers).map(p => ({
    provider_id: p.provider_id, business_name: p.business_name, village_id: p.village_id, account_status: p.account_status,
    review_status: providerReviewState(providerRows.find(r => r.provider_id === p.provider_id) ?? {}, versions).review_status,
  }))
  return { villageId: scope.villageId, agencies, providers, scoped, providerIds: scope.villageId ? scoped.map(p => p.provider_id) : null }
}

async function overviewIn({ villageId, agencies, scoped, providerIds }: Awaited<ReturnType<typeof overviewScope>>, from: string, to: string) {
  const today = hanoiToday()
  const totals = await demoRepository().adminOverview!({ from, to, today, providerIds })
  return overviewFromTotals({
    villageId, from, to, today, providers: scoped, totals,
    agencies: agencies.map(a => ({ agency_id: a.agency_id, company_name: a.company_name, account_status: a.account_status })),
  })
}

/**
 * ADM079 as spec-ADM FR-003, FR-009 and FR-010 describe it: four cards that follow the period and compare it with the one before,
 * the daily trend, the status breakdown and, for the open tab only, the top 10 pairs or one page of the booking table.
 */
export async function loadDashboard(session: SessionContext, from: string, to: string, view: DashboardView) {
  const scope = await overviewScope(session), { agencies, providers, providerIds } = scope, previous = previousRange(from, to)
  const [overview, period] = await Promise.all([
    overviewIn(scope, from, to),
    demoRepository().adminDashboardTotals!({ from, to, prevFrom: previous.from, prevTo: previous.to, providerIds }),
  ])
  const card = (value: number, before: number) => ({ value, ...calculateTrendPercentage(value, before || null) }) // no previous value: no trend (BR-011)
  // Companies and workshops are counted as they stood at the end of each period; a village counts the companies that worked with it (#22).
  const relevant = period.scopeAgencyIds && new Set(period.scopeAgencyIds), ours = providerIds && new Set(providerIds)
  const scopedAgencies = agencies.filter(a => !relevant || relevant.has(a.agency_id)), scopedProviders = providers.filter(p => !ours || ours.has(p.provider_id))
  const existing = (rows: Array<{ created_at?: string }>, day: string) => rows.filter(row => !row.created_at || hanoiDate(row.created_at) <= day).length
  const total = period.daily.reduce((sum, row) => sum + row.count, 0)
  const agencyNames = new Map(agencies.map(a => [a.agency_id, a.company_name])), providerNames = new Map(providers.map(p => [p.provider_id, p.business_name]))

  return {
    cards: {
      agencies: { ...card(existing(scopedAgencies, to), existing(scopedAgencies, previous.to)), pending: scopedAgencies.filter(a => a.account_status === 'Pending Approval').length },
      providers: { ...card(existing(scopedProviders, to), existing(scopedProviders, previous.to)), active: overview.cards.providers.active, pending: overview.cards.providers.pending },
      bookings: card(total, period.previousBookings),
      collaborations: card(period.activePairs, period.previousActivePairs),
    },
    trend: dailySeries(from, to, period.daily),
    statuses: statusShares(period.daily),
    funnel: overview.funnel,
    transactions: overview.transactions,
    pairs: view.tab === 'ranking' ? await topPairs() : undefined,
    table: view.tab === 'bookings' ? await bookingTable() : undefined,
  }

  async function topPairs() {
    const rows = await demoRepository().adminTopPairs!({ from, to, providerIds, sort: view.pairSort })
    return rows.map(row => ({
      agencyId: row.agency_id, providerId: row.provider_id, bookings: row.bookings, lastDate: hanoiDate(row.last_at),
      agency: agencyNames.get(row.agency_id) ?? row.agency_id, provider: providerNames.get(row.provider_id) ?? row.provider_id,
    }))
  }

  async function bookingTable() {
    const pages = Math.max(1, Math.ceil(total / BOOKINGS_PER_PAGE)), page = Math.min(view.page, pages)
    const experienceNames = new Map((await catalogRows('experiences')).map(row => [row.experience_id, String(row.name)]))
    // Name columns sort in Vietnamese order: the ids go to SQL in that order.
    const named = { agency: agencyNames, provider: providerNames, experience: experienceNames }[view.by as string]
    const ranked = named && [...named].sort((a, b) => a[1].localeCompare(b[1], 'vi') || a[0].localeCompare(b[0])).map(([id]) => id)
    const rows = await demoRepository().adminBookingPage!({ from, to, providerIds, by: COLUMN_FIELD[view.by], ranked, dir: view.dir, limit: BOOKINGS_PER_PAGE, offset: (page - 1) * BOOKINGS_PER_PAGE })
    return {
      total, page, pages,
      rows: rows.map(row => ({
        id: row.booking_id, date: row.start_at, agency: agencyNames.get(row.agency_id) ?? row.agency_id, provider: providerNames.get(row.provider_id) ?? row.provider_id,
        experience: experienceNames.get(row.experience_id) ?? row.experience_id, status: row.status, price: Number(row.agreed_price_total),
      })),
    }
  }
}
export type Dashboard = Awaited<ReturnType<typeof loadDashboard>>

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
