import { toSessionContext, type SessionLike } from '@/lib/auth/session'
import { isFakeContact } from '@/lib/contact/fake-contact'

export interface AgencyLocation {
  street?: string
  ward?: string
  district?: string
  city_province?: string
  [key: string]: unknown
}

export interface AgencyContact {
  contact_person_name?: string
  phone_number?: string
  business_email?: string
  [key: string]: unknown
}

export interface AgencyProfileInput {
  agency_id: string
  agency_name: string
  company_type: string
  location?: AgencyLocation
  team_size?: number
  contact?: AgencyContact
  tax_id?: string
  tour_types?: string[]
  description?: string
  images?: unknown[]
  account_status?: string
  [key: string]: unknown
}

export interface ProviderProfileInput {
  provider_id: string
  /** PQ-08: UBND comment of the version under review while it needs changes (owner, UBND, HDT only). */
  revision_comments?: string
  provider_name: string
  craft_type: string
  general_description: string
  public_images?: unknown[]
  contact?: {
    phone_number?: string
    business_email?: string
    [key: string]: unknown
  }
  pricing?: number
  capacity?: number
  availability?: unknown
  booking_conditions?: unknown
  verification_status?: string
  village_id?: string
  quality_metrics?: {
    total_bookings?: number
    average_booking_value?: number
    cancellation_rate?: number
    profile_completeness_score?: number
    [key: string]: unknown
  }
  [key: string]: unknown
}

/**
 * Filter agency fields based on actor role and ownership per BR-004.
 */
export async function filterAgencyFields(
  actorInput: SessionLike,
  profile: AgencyProfileInput,
): Promise<Partial<AgencyProfileInput>> {
  const actor = (await toSessionContext(actorInput))
  const isHDT = actor.role === 'ADMIN' && actor.adminType === 'HDT'
  const isOwner = actor.role === 'Tour_Agency' && actor.agencyId === profile.agency_id

  // H26: a fake business e-mail (src/lib/contact/fake-contact.ts) reaches only the company itself, which is asked to update it.
  const contact = (): AgencyContact | undefined => {
    if (!profile.contact || isOwner || !isFakeContact('business_email', profile.contact.business_email)) return profile.contact
    const { business_email: _fake, ...rest } = profile.contact
    return rest
  }

  if (isHDT || isOwner) {
    return { ...profile, contact: contact(), viewer_is_owner: isOwner }
  }

  // Public fields (FR-001, function list #24): Guest and another Agency see only these four. H29: description and images are
  // full-detail fields (own Agency / HDT), so they are no longer public.
  const base: Partial<AgencyProfileInput> = {
    viewer_is_owner: false,
    agency_name: profile.agency_name,
    company_type: profile.company_type,
    location: profile.location,
    team_size: profile.team_size,
  }

  // FR-001: Local Provider and UBND may additionally view contact for collaboration. H29: another Tour Agency may not.
  const isCollaborator =
    actor.role === 'Local_Provider' ||
    (actor.role === 'ADMIN' && actor.adminType === 'UBND')

  if (isCollaborator) {
    base.contact = contact()
  }

  return base
}

/**
 * Filter provider fields based on actor role and ownership per BR-004.
 */
export async function filterProviderFields(
  actorInput: SessionLike,
  profile: ProviderProfileInput,
): Promise<Partial<ProviderProfileInput>> {
  const actor = (await toSessionContext(actorInput))
  const isHDT = actor.role === 'ADMIN' && actor.adminType === 'HDT'
  const isOwner = actor.role === 'Local_Provider' && actor.providerId === profile.provider_id
  const isUBND = actor.role === 'ADMIN' && actor.adminType === 'UBND' && actor.assignedVillageId === profile.village_id
  const isAgency = actor.role === 'Tour_Agency'

  // HDT gets full monitoring access including quality_metrics
  if (isHDT) {
    return { ...profile }
  }

  // Base public fields for Guest & all actors (F-PROFILE-03 / PRF127)
  const base: Partial<ProviderProfileInput> = {
    provider_id: profile.provider_id,
    provider_name: profile.provider_name,
    craft_type: profile.craft_type,
    general_description: profile.general_description,
    public_images: profile.public_images,
    village_id: profile.village_id,
    village_name: profile.village_name,
    village_district: profile.village_district,
    village_city: profile.village_city,
    location_address: profile.location_address,
    artisan_names: profile.artisan_names,
  }

  // Tour Agency collaboration detail
  if (isAgency) {
    base.pricing = profile.pricing
    base.capacity = profile.capacity
    base.contact = profile.contact
    base.availability = profile.availability
    base.booking_conditions = profile.booking_conditions
    base.verification_status = profile.verification_status
    base.experiences = profile.experiences // FR-003 Full: experiences
    return base
  }

  // Own Provider full detail (except quality_metrics)
  if (isOwner) {
    const { quality_metrics, ...ownerFields } = profile
    return { ...ownerFields }
  }

  // UBND full verification info (except quality_metrics)
  if (isUBND) {
    const { quality_metrics, ...ubndFields } = profile
    return { ...ubndFields }
  }

  return base
}
