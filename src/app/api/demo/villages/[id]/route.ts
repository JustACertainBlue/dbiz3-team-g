import { NextResponse } from 'next/server'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { eligibleRows, resolveViewer, toCard, type ExploreSeed } from '@/lib/explore/catalog'
import { loadExploreRuntime } from '@/lib/explore/seed-repository'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  // Egress round 4: everything below comes from the page snapshot (catalog cache), loaded once; this route used to
  // find() / all() whole tables once per provider (villages, versions, accounts, experiences).
  const seed = await loadExploreRuntime({ bookings: false })
  const village = seed.villages.find(row => row.village_id === params.id)
  if (!village) return NextResponse.json({ error: 'Village not found' }, { status: 404 })
  const versionOf = (provider: Record<string, string>) =>
    seed.provider_profile_versions.find(version => version.provider_id === provider.provider_id && version.version_no === provider.published_version_no)
  const providers = seed.provider_profiles.filter(row => village.is_active === 'true' && row.village_id === village.village_id && row.verification_status === 'Verified' && Boolean(row.published_version_no)
      && versionOf(row)?.version_status === 'Verified' && seed.user_accounts.find(user => user.user_id === row.user_id)?.account_status === 'Active')
    .map(provider => {
      const version = versionOf(provider)
      const experienceCount = seed.experiences.filter(row => row.provider_id === provider.provider_id && !row.archived_at).length
      return {
        provider_id: provider.provider_id,
        business_name: version?.business_name || 'Local Provider',
        craft_type: version?.craft_type || 'Traditional craft',
        description: version?.description || '',
        location_address: version?.location_address || '',
        experience_count: experienceCount,
      }
    })

  return NextResponse.json({
    village: {
      village_id: village.village_id,
      source_code: village.source_code,
      name: village.name,
      district: village.district,
      city_province: village.city_province,
      is_active: village.is_active === 'true',
    },
    providers,
    featured_experiences: await featuredExperiences(request, seed, providers.map(provider => provider.provider_id)),
  })
}

// VIL030 §3 #4 (#227): the F-EXPLORE-02 card of each eligible Experience of the village's listed Providers — image,
// workshop name, and the price only for a permitted viewer (Tour Agency), exactly as the Explore cards decide it.
async function featuredExperiences(request: Request, seed: ExploreSeed, providerIds: string[]) {
  const session = await sessionContextFromRequest(request)
  const viewer = resolveViewer(seed, session.role === 'Tour_Agency' ? session.agencyId : null, true)
  return eligibleRows(seed)
    .filter(row => providerIds.includes(row.provider.provider_id))
    .slice(0, 6)
    .map(row => toCard(seed, row, viewer))
    .map(card => ({
      experience_id: card.id, name: card.name, category: card.type, duration_minutes: card.duration_minutes,
      max_participants: card.capacity.max_pax, provider_name: card.provider_name, image: card.images[0]?.storage_key ?? null,
      ...(card.price !== null ? { price_per_person: card.price } : {}),
    }))
}
