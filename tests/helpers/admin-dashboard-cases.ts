// The cases that the fixture store (JS) and PostgreSQL (SQL) must answer alike: admin dashboard reads of spec-ADM FR-003/009/010.
import type { ApplicationStore } from '@/lib/db/application-store'

export async function dashboardReads(store: ApplicationStore, from: string, to: string, prevFrom: string, prevTo: string, providerIds: string[] | null, ranked: Record<'agency_id' | 'provider_id' | 'experience_id', string[]>) {
  const totals = await store.adminDashboardTotals!({ from, to, prevFrom, prevTo, providerIds })
  const pairs = [await store.adminTopPairs!({ from, to, providerIds, sort: 'Frequency' }), await store.adminTopPairs!({ from, to, providerIds, sort: 'Recency' })]
  const pages = []
  for (const dir of ['asc', 'desc'] as const) {
    for (const by of ['start_at', 'status', 'agreed_price_total'] as const) pages.push(await store.adminBookingPage!({ from, to, providerIds, by, dir, limit: 8, offset: 8 }))
    for (const by of ['agency_id', 'provider_id', 'experience_id'] as const) pages.push(await store.adminBookingPage!({ from, to, providerIds, by, ranked: ranked[by], dir, limit: 8, offset: 0 }))
  }
  const key = (row: { day: string; status: string }) => `${row.day}|${row.status}`
  return {
    ...totals,
    daily: [...totals.daily].sort((a, b) => (key(a) < key(b) ? -1 : 1)),
    scopeAgencyIds: totals.scopeAgencyIds && [...totals.scopeAgencyIds].sort(),
    pairs: pairs.map(list => list.map(row => ({ ...row, last_at: Date.parse(row.last_at) }))),
    pages: pages.map(rows => rows.map(row => ({ ...row, start_at: Date.parse(row.start_at), agreed_price_total: Number(row.agreed_price_total) }))),
  }
}
