import { type SessionContext } from '@/lib/auth/session'
import { currentServerSession } from '@/lib/auth/server-session'
import { demoRepository } from '@/lib/db/application-store'
import { catalogRows } from '@/lib/explore/seed-repository'

// Gate for BKG137 and SCH141: a Tour Agency on its own agencyId (BR-002, BR-008, #33).
export async function agencyPageSession(agencyId: string): Promise<SessionContext | null> {
  const session = (await currentServerSession())
  return session.authenticated && session.role === 'Tour_Agency' && session.agencyId === agencyId ? session : null
}

// Analyze L1: village filter options are the villages of the Agency's own Bookings.
export async function ownVillages(agencyId: string): Promise<{ village_id: string; name: string }[]> {
  // Egress round 4: the agency's bookings by key (only provider_id), providers and villages from the catalog cache; was the
  // whole bookings table plus a whole-table find() of provider_profiles and villages per booking.
  const [own, providerRows, villageRows] = await Promise.all([
    demoRepository().select('bookings', { where: { agency_id: agencyId }, columns: ['provider_id'] }),
    catalogRows('provider_profiles'), catalogRows('villages'),
  ])
  const providers = new Map(providerRows.map(row => [row.provider_id, row])), byId = new Map(villageRows.map(row => [row.village_id, row]))
  const villages = new Map<string, string>()
  for (const booking of own) {
    const provider = providers.get(booking.provider_id)
    const village = provider && byId.get(provider.village_id)
    if (village) villages.set(village.village_id, village.name)
  }
  return [...villages].map(([village_id, name]) => ({ village_id, name })).sort((a, b) => a.name.localeCompare(b.name))
}
