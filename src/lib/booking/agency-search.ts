import { demoRepository } from '../db/application-store'

export interface AgencyOption { agency_id: string; company_name: string }
export const MAX_QUERY = 60
export const AGENCY_LIMIT = 20

// Screen 35 "Công ty lữ hành" (Xưởng H8): every Approved Tour Agency can be chosen, found by name on the server.
// One query: name ILIKE + ORDER BY name + LIMIT 20 (no whole-table read, egress budget). Nothing about chats.
export async function searchActiveAgencies(text: string): Promise<AgencyOption[]> {
  const rows = await demoRepository().activeAgencies(text.trim().slice(0, MAX_QUERY), AGENCY_LIMIT)
  return rows.map(row => ({ agency_id: row.agency_id, company_name: row.company_name }))
}

/** One Approved Tour Agency by id (to fill the box when the page opens with ?agency_id= or from a request card); keyed reads only. */
export async function activeAgencyById(agencyId: string): Promise<AgencyOption | null> {
  if (!agencyId) return null
  const repository = demoRepository()
  const profile = (await repository.where('agency_profiles', { agency_id: agencyId }))[0]
  const account = profile && (await repository.where('user_accounts', { user_id: profile.user_id }))[0]
  return profile && account?.account_status === 'Approved' ? { agency_id: profile.agency_id, company_name: profile.company_name } : null
}
