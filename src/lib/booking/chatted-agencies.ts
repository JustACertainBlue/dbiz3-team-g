import { demoRepository } from '../db/application-store'

export interface ChattedAgency { agency_id: string; company_name: string }

// Screen 35 offers only Tour Agencies that already have a Chat (any status) with this Provider and whose
// account is Approved (UI v3 decision #1; createBooking enforces the same rule).
// Keyed reads only (Xưởng B): the Provider's chats, then each of those Agencies and its account; no whole-table read.
export async function chattedAgencies(providerId: string): Promise<ChattedAgency[]> {
  const repository = demoRepository()
  const agencyIds = [...new Set((await repository.where('chat_sessions', { provider_id: providerId })).map(row => row.agency_id))].filter(Boolean)
  const agencies = (await Promise.all(agencyIds.map(async agencyId => {
    const profile = (await repository.where('agency_profiles', { agency_id: agencyId }))[0]
    const account = profile && (await repository.where('user_accounts', { user_id: profile.user_id }))[0]
    return profile && account?.account_status === 'Approved' ? { agency_id: profile.agency_id, company_name: profile.company_name } : null
  }))).filter((row): row is ChattedAgency => row !== null)
  return agencies.sort((a, b) => a.company_name.localeCompare(b.company_name))
}
