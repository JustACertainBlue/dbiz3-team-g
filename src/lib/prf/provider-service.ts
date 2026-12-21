import { objectExists } from '@/lib/storage/object-store'
import { demoSessionContextFor, toSessionContext, type SessionLike } from '@/lib/auth/session'
import {
  loadProviderProfiles,
  loadExperiences,
  loadOperatingHours,
  loadProviderProfileVersions,
  loadVillages,
  type SeedProviderProfile,
} from './seed-reader'
import { filterProviderFields, type ProviderProfileInput } from './visibility'
import { ProviderProfilePatchSchema } from './validators'
import { recordAuditLog } from './audit-logger'
import { demoRepository } from '../db/application-store'
import { parseSlots, parseStringList } from '../explore/vocabulary'
import { operatingWeekdays } from './experience-slots'
import type { DemoRow } from '../demo/types'
import { computeWorkshopHighlights, workshopHours } from './workshop-highlights'
import { providerKey } from '../db/lock-keys'
import { randomUUID } from 'node:crypto'
import { mediaUrl } from './media-urls'
import { providerCompletion } from './provider-completion'
import { imageMetadataError } from './experience-images'
import { experienceExtraInfo, extraInfoValue, parseExtraInfo, providerExtraInfo, validateExtraInfo } from './extra-info'
import { parseFaq, validateFaq } from './faq'
import { workshopAutoFaq } from './faq-auto'
import { paymentsEnabled } from '../flags'
import { craftNameFor } from './craft-name'

export class ProviderNotFoundError extends Error {
  statusCode = 404
  constructor(message = 'Provider not found') {
    super(message)
    this.name = 'ProviderNotFoundError'
  }
}

export class ForbiddenError extends Error {
  statusCode = 403
  constructor(message = 'Forbidden: only owner can update provider profile') {
    super(message)
    this.name = 'ForbiddenError'
  }
}

/** provider_profiles.highlights as stored (JSON text): [{title, sub?}], [] when empty or malformed. */
function parseStoredHighlights(value: unknown): Array<{ title: string; sub?: string }> {
  try {
    const parsed = typeof value === 'string' && value ? JSON.parse(value) : []
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap(item => item && typeof item === 'object' && typeof item.title === 'string' && item.title
      ? [{ title: item.title, ...(typeof item.sub === 'string' && item.sub ? { sub: item.sub } : {}) }] : [])
  } catch {
    return []
  }
}

function parseJsonObject(value: string | null | undefined): Record<string, unknown> {
  try {
    const parsed = value ? JSON.parse(value) : {}
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

/** spec-BKG #78 shape: the seven ISO weekdays, each with its HH:MM windows. */
async function weeklyOperatingHours(providerId: string): Promise<Record<string, Array<{ local_start: string; local_end: string }>>> {
  const hours: Record<string, Array<{ local_start: string; local_end: string }>> =
    Object.fromEntries(['1', '2', '3', '4', '5', '6', '7'].map(day => [day, []]))
  for (const row of (await demoRepository().all('provider_operating_hours')).filter(item => item.provider_id === providerId)) {
    hours[String(Number(row.weekday))]?.push({ local_start: row.local_start.slice(0, 5), local_end: row.local_end.slice(0, 5) })
  }
  return hours
}

/** #32: while a revision of a published Provider is open, its review state is the version's own status. */
function reviewStatus(
  provider: { verification_status: string; published_version_no: string | null; current_version_no?: string | number | null },
  version: { version_no: number; version_status: string } | undefined,
): string {
  const revisionOpen = Boolean(provider.published_version_no) && version !== undefined
    && version.version_no !== Number(provider.published_version_no)
  return revisionOpen ? version!.version_status : provider.verification_status
}

export async function getProviderProfile(
  providerId: string,
  actorSession?: SessionLike,
): Promise<Partial<ProviderProfileInput> | null> {
  const session = actorSession ? (await toSessionContext(actorSession)) : (await demoSessionContextFor('guest'))
  const providers = await loadProviderProfiles()
  const provider = providers.find(p => p.provider_id === providerId)

  if (!provider) {
    throw new ProviderNotFoundError(`Provider with id ${providerId} not found`)
  }

  const isOwner = session.role === 'Local_Provider' && session.providerId === providerId
  const isUBND = session.role === 'ADMIN' && session.adminType === 'UBND' && session.assignedVillageId === provider.village_id
  const isHDT = session.role === 'ADMIN' && session.adminType === 'HDT'

  if (!isOwner && !isUBND && !isHDT) {
    const repo=demoRepository()
    const published=(await repo.find('provider_profile_versions',row=>row.provider_id===providerId && row.version_no===String(provider.published_version_no) && row.version_status==='Verified'))
    const activeAccount=(await repo.findBy('user_accounts',{user_id:provider.user_id,account_status:'Active'},['user_id']))
    const activeVillage=(await repo.find('villages',row=>row.village_id===provider.village_id && row.is_active==='true'))
    if (provider.verification_status!=='Verified' || !published || !activeAccount || !activeVillage) return null
  }

  // BR-007: Draft / Unverified providers are not visible publicly to Guests or Tour Agencies
  if (!provider.published_version_no && provider.verification_status !== 'Verified' && !isOwner && !isUBND && !isHDT) {
    return null
  }

  // BR-007: Find published version (or latest version for owner/admin)
  const versions = await loadProviderProfileVersions()
  const targetVersionNo = isOwner || isUBND || isHDT
    ? Number(provider.current_version_no || provider.published_version_no || 1)
    : Number(provider.published_version_no || 1)

  const version =
    versions.find(v => v.provider_id === providerId && v.version_no === targetVersionNo) ||
    versions.find(v => v.provider_id === providerId)

  let contact: Record<string, string> = {}
  if (version?.contact_information) {
    try {
      contact = { ...contact, ...JSON.parse(version.contact_information) }
    } catch {
      // fallback
    }
  }

  // Related data from experiences & operating hours
  const allExperiences = await loadExperiences()
  const experiences = allExperiences.filter(e => e.provider_id === providerId)
  // spec-PRF #34: lowest price and largest capacity among the non-archived Experiences; empty without one.
  const activeExperiences = experiences.filter(exp => !exp.archived_at)
  const pricing = activeExperiences.length > 0 ? Math.min(...activeExperiences.map(exp => exp.price_per_person)) : undefined
  const capacity = activeExperiences.length > 0 ? Math.max(...activeExperiences.map(exp => exp.max_participants)) : undefined

  // Village metadata from villages.csv
  const villages = await loadVillages()
  const village = villages.find(v => v.village_id === provider.village_id)

  let artisanNamesList: string[] = []
  if (version?.artisan_names) {
    try {
      const parsed = JSON.parse(version.artisan_names)
      if (Array.isArray(parsed)) artisanNamesList = parsed
    } catch {
      artisanNamesList = [version.artisan_names]
    }
  }

  // Owner view of the "Trải nghiệm trên trang xưởng" rows: the first image of each experience, one keyed read for all of them.
  const firstImage = new Map<string, string>()
  if (activeExperiences.length > 0) {
    const media = await demoRepository().where('profile_media', { experience_id: activeExperiences.map(exp => exp.experience_id) })
    for (const row of [...media].sort((a, b) => Number(a.display_order) - Number(b.display_order))) {
      if (!firstImage.has(row.experience_id)) firstImage.set(row.experience_id, `/api/prf/media/${row.file_id}`)
    }
  }
  const weekly = await weeklyOperatingHours(providerId)
  const workshopOpen = workshopHours(Object.entries(weekly).flatMap(([weekday, ranges]) => ranges.map(range => ({ weekday, ...range }))))
  const fromExperiencesLanguages = [...new Set(activeExperiences.flatMap(exp => parseStringList(exp.guide_languages)))]

  // H15: the generated FAQ is computed from the same facts as the public page (keyed read of this workshop's experiences, name order like the page).
  const ownExperienceRows = (await demoRepository().where('experiences', { provider_id: providerId })).filter(row => !row.archived_at)
    .sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.experience_id.localeCompare(b.experience_id))

  // PQ-08 (test chéo 20/12): the UBND comment of the version under review, for the owner (shown on the edit page), UBND and HDT,
  // while that version needs changes. A new save opens a new review round, so the comment goes away with the status.
  const shownStatus = reviewStatus(provider, version)
  const revisionComment = (isOwner || isUBND || isHDT) && shownStatus === 'Revision Required'
    ? (await demoRepository().where('provider_verification_reviews', { provider_id: providerId }))
      .filter(row => String(row.version_no) === String(targetVersionNo) && row.decision === 'Request Revision' && row.revision_comments)
      .sort((a, b) => String(b.reviewed_at).localeCompare(String(a.reviewed_at)))[0]?.revision_comments
    : undefined

  // Grafana 21/12: the files of this version by id, one keyed read; it was the whole stored_files table once per image.
  const versionMedia = (await demoRepository().all('provider_version_media')).filter(row => row.provider_id === providerId && row.version_no === String(targetVersionNo))
  const mediaFiles = new Map((versionMedia.length ? await demoRepository().where('stored_files', { file_id: [...new Set(versionMedia.map(row => row.file_id))] }) : []).map(file => [file.file_id, file]))

  const fullProfile: ProviderProfileInput = {
    provider_id: provider.provider_id,
    provider_name: version?.business_name || 'Local Provider',
    craft_type: version?.craft_type || 'Other',
    general_description: version?.description || '',
    village_id: provider.village_id,
    village_name: village?.name || '',
    village_district: village?.district || '',
    village_city: village?.city_province || '',
    village_code: village?.source_code || '',
    location_address: version?.location_address || '',
    artisan_names: artisanNamesList,
    business_registration_number: version?.business_registration_number || '',
    // #32: the owner, UBND and HDT see the status of the revision under review; others see the
    // status of the published profile.
    verification_status: (isOwner || isUBND || isHDT) ? shownStatus : provider.verification_status,
    ...(revisionComment ? { revision_comments: String(revisionComment) } : {}),
    public_images: versionMedia.flatMap(row=>{const file=mediaFiles.get(row.file_id);return file?[mediaUrl(file.storage_key,file.file_size_bytes)]:[]}),
    profile_images: versionMedia.map(row=>({file_id:row.file_id,category:row.category})),
    business_registration_certificate: (await (async ()=>{const doc=(await demoRepository().find('provider_version_documents',row=>row.provider_id===providerId && row.version_no===String(targetVersionNo) && row.document_type==='Business Registration Certificate'));const file=doc && (await demoRepository().where('stored_files',{file_id:doc.file_id}))[0];return file?{file_id:file.file_id,file_name:file.file_name,url:mediaUrl(file.storage_key),available:file.storage_key===`prf-media/${file.file_id}` && (await objectExists(file.storage_key))}:null})()),
    pricing,
    capacity,
    contact,
    // Public, non-versioned facts of the workshop (provider_profiles); '' when not set.
    parking_note: String(provider.parking_note ?? ''),
    extra_info: parseExtraInfo(provider.extra_info),
    // H15: null while NULL (the public page shows the generated questions); faq_default is exactly that text for the public guest.
    faq: parseFaq(provider.faq),
    faq_default: workshopAutoFaq({
      max: ownExperienceRows.reduce((value, row) => Math.max(value, Number(row.max_participants)), 0), parking: extraInfoValue(providerExtraInfo(provider as unknown as { extra_info?: unknown; parking_note?: unknown }), 'Đỗ xe'),
      child: ownExperienceRows.map(row => extraInfoValue(experienceExtraInfo(row), 'Trẻ em')).find(Boolean) ?? '',
      hours: workshopOpen, payments: paymentsEnabled(),
    }),
    craft_name: String(version?.craft_name ?? ''),
    founded_year: String(provider.founded_year ?? ''),
    highlights: parseStoredHighlights(provider.highlights),
    // What the public page shows as the craft, and the facts it gathers from the experiences (read only in PRF128).
    village_editorial_craft: String(village?.editorial_craft ?? '').trim(),
    from_experiences: {
      capacity,
      guide_languages: fromExperiencesLanguages,
      suitable_for: [...new Set(activeExperiences.flatMap(exp => parseStringList(exp.suitable_for)))],
    },
    // FR-003 (#40): booking conditions of the shown version and the real weekly operating hours.
    booking_conditions: parseJsonObject(version?.booking_conditions),
    availability: { operating_hours: weekly },
    experiences: activeExperiences
      .map(exp => ({
        experience_id: exp.experience_id, name: exp.name, category: exp.category,
        duration_minutes: exp.duration_minutes, max_participants: exp.max_participants, price_per_person: exp.price_per_person,
      })),
    // Owner only (agencies get a whitelist): the switch "Hiện trên trang xưởng" of each experience (Xưởng D2).
    experience_switches: activeExperiences.map(exp => ({
      experience_id: exp.experience_id, name: exp.name, show_on_profile: String(exp.show_on_profile ?? 'true') !== 'false',
      duration_minutes: Number(exp.duration_minutes), max_participants: Number(exp.max_participants), image_url: firstImage.get(exp.experience_id) ?? null,
    })),
    // The four items the public page computes while `highlights` is empty: the edit page shows them and fills them in on the first edit.
    computed_highlights: computeWorkshopHighlights({ founded: Number(provider.founded_year ?? 0), maxParticipants: capacity ?? 0, languages: fromExperiencesLanguages, hours: workshopOpen, year: new Date().getUTCFullYear() }),
    quality_metrics: {
      // Egress round 4: counted in SQL (was the whole bookings table).
      total_bookings: experiences.length ? Object.values(await demoRepository().countBy('bookings', 'experience_id', { experience_id: experiences.map(exp => exp.experience_id) })).reduce((sum, n) => sum + n, 0) : 0,
      average_booking_value: 0,
      cancellation_rate: 0,
      profile_completeness_score: version ? 1 : 0,
    },
  }

  return (await filterProviderFields(session, fullProfile))
}

/**
 * T021 – Update provider profile (US-4)
 * Handles Draft/Pending state transitions (BR-006), major field versioning (BR-007, BR-018),
 * and operating hours updates (BR-021).
 */
/**
 * EX-07 (test 20/12): the days a fixed slot runs were computed only when the experience was saved, so a day the workshop
 * closed and opened again kept no slot ("tắt Chủ nhật rồi bật lại thì không còn ca"). After new opening hours, every slot
 * of the workshop runs again on each day whose window holds it.
 */
async function resyncSlotWeekdays(providerId: string, hours: DemoRow[]) {
  const repository = demoRepository()
  const experiences = await repository.where('experiences', { provider_id: providerId })
  for (const experience of experiences) {
    let rows: DemoRow[] = []
    try { rows = await repository.where('experience_slots', { experience_id: experience.experience_id }) } catch { continue }
    for (const row of rows) {
      const start = String(row.start_time ?? '').slice(0, 5), end = String(row.end_time ?? '').slice(0, 5)
      if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) continue
      const weekdays = operatingWeekdays(hours, start, end)
      // A slot outside every window keeps its days (the column needs at least one); the opening hours already hide it.
      if (!weekdays.length) continue
      const before = parseSlots([{ ...row, label: row.label || start }])[0]?.weekdays ?? []
      if (before.join(',') === weekdays.join(',')) continue
      await repository.updateWhere('experience_slots', { slot_id: row.slot_id }, { weekdays: weekdays as unknown as string })
    }
  }
}

export async function updateProviderProfile(
  providerId: string,
  actorSession: SessionLike,
  input: unknown,
): Promise<{
  success: boolean
  provider_id: string
  verification_status: string
  new_version_pending: boolean
  published_version_intact: boolean
  operating_hours_updated: boolean
}> {
  return demoRepository().atomic([providerKey(providerId)],async()=>{

  const actor = (await toSessionContext(actorSession))
  if (
    !actor.authenticated ||
    actor.role !== 'Local_Provider' ||
    actor.providerId !== providerId
  ) {
    throw new ForbiddenError()
  }

  const providers = await loadProviderProfiles()
  const provider = providers.find(p => p.provider_id === providerId)
  if (!provider) {
    throw new ProviderNotFoundError()
  }

  const data = ProviderProfilePatchSchema.parse(input)

  const repository = demoRepository()
  const versions = await loadProviderProfileVersions()
  const currentVersion = versions.find(version => version.provider_id === providerId && version.version_no === Number(provider.current_version_no || provider.published_version_no || 1))
    || versions.find(version => version.provider_id === providerId)
  if (!currentVersion) throw new ProviderNotFoundError('Provider profile version not found')
  const oldCertificate = (await repository.find('provider_version_documents',row=>row.provider_id===providerId && row.version_no===String(currentVersion.version_no) && row.document_type==='Business Registration Certificate'))
  const certificateChanged = Boolean(data.certificate_file_id && data.certificate_file_id !== oldCertificate?.file_id)
  for (const id of [...(data.certificate_file_id?[data.certificate_file_id]:[]),...(data.profile_images||[]).map(image=>image.file_id)]) {
    const file=(await repository.find('stored_files',row=>row.file_id===id))
    const previouslyLinked=(await repository.find('provider_version_media',row=>row.provider_id===providerId && row.file_id===id)) || (await repository.find('provider_version_documents',row=>row.provider_id===providerId && row.file_id===id))
    if(!file || (!previouslyLinked && file.uploaded_by!==actor.userId))throw new ForbiddenError('File does not belong to this Provider')
  }

  if (data.certificate_file_id) {
    const file=(await repository.find('stored_files',row=>row.file_id===data.certificate_file_id))!
    if (!['application/pdf','image/jpeg','image/png'].includes(file.media_type)) throw new ForbiddenError('Invalid certificate type')
  }
  if (data.profile_images) {
    if (new Set(data.profile_images.map(image=>image.file_id)).size !== data.profile_images.length) throw new ForbiddenError('Duplicate profile image')
    for (const image of data.profile_images) {
      const file=(await repository.find('stored_files',row=>row.file_id===image.file_id))!
      if (imageMetadataError({media_type:file.media_type,file_size_bytes:Number(file.file_size_bytes),width_px:Number(file.width_px),height_px:Number(file.height_px)})) throw new ForbiddenError('Invalid gallery image metadata')
    }
  }

  // H11: "Thông tin thêm" and "Tên nghề" are checked before anything is written (400 with the wording of the form).
  const extraInfo = data.extra_info === undefined ? undefined : validateExtraInfo(data.extra_info)
  const faq = data.faq === undefined ? undefined : validateFaq(data.faq)
  const craftName = craftNameFor(data.craft_type, data.craft_name, currentVersion.craft_type, String(currentVersion.craft_name ?? ''))

  // Experience switches: every id must be an experience of this Provider (keyed read), checked before anything is written.
  if (data.experience_visibility?.length) {
    const own = new Set((await repository.where('experiences', { provider_id: providerId })).map(row => row.experience_id))
    if (data.experience_visibility.some(item => !own.has(item.experience_id))) throw new ForbiddenError('Experience does not belong to this Provider')
  }

  // BR-007 (decision Q2, 2026-11-04): once a version is published, the review state of a later
  // revision lives on provider_profile_versions.version_status; provider_profiles.verification_status
  // stays Verified so Explore, AI Matching and Booking keep using the published version.
  const publishedVersionNo = provider.published_version_no ? Number(provider.published_version_no) : null
  const revisionOpen = publishedVersionNo !== null && currentVersion.version_no !== publishedVersionNo
  // FR-004 / BR-018: a major change is a real change of a major field, not its presence in the request.
  const hasMajorChange =
    (data.business_name !== undefined && data.business_name !== currentVersion.business_name) ||
    (data.craft_type !== undefined && data.craft_type !== currentVersion.craft_type) ||
    (craftName !== undefined && craftName !== String(currentVersion.craft_name ?? '')) ||
    (data.business_registration !== undefined && data.business_registration !== currentVersion.business_registration_number) || certificateChanged

  let verification_status = provider.verification_status
  let new_version_pending = false
  let published_version_intact = false

  if (revisionOpen) {
    // A revision is already pending or requires revision: edit that revision, never add another one.
    verification_status = currentVersion.version_status
    new_version_pending = true
    published_version_intact = true
  } else if (verification_status === 'Draft') {
    const isComplete = providerCompletion({ ...currentVersion, business_name:data.business_name??currentVersion.business_name, craft_type:data.craft_type??currentVersion.craft_type, business_registration_number:data.business_registration??currentVersion.business_registration_number, location_address:data.location_address??currentVersion.location_address, contact_information:JSON.stringify({...parseJsonObject(currentVersion.contact_information),...(data.phone_number!==undefined?{phone_number:data.phone_number}:{}),...(data.business_email!==undefined?{business_email:data.business_email}:{})}) },Boolean(oldCertificate || data.certificate_file_id)).complete
    if (isComplete) {
      verification_status = 'Pending Verification'
    }
  } else if (verification_status === 'Verified' && hasMajorChange) {
    new_version_pending = true
    published_version_intact = true
  }
  if (verification_status==='Revision Required') verification_status='Pending Verification'
  const createRevision = new_version_pending && !revisionOpen

  ;(await recordAuditLog(
    actor.userId || 'unknown-user',
    'UPDATE_PROVIDER_PROFILE',
    'ProviderProfile',
    providerId,
    { verification_status, new_version_pending, published_version_intact },
  ))

  const now = new Date().toISOString()
  const parseObject = (value: string) => { try { return value ? JSON.parse(value) as Record<string, unknown> : {} } catch { return {} } }
  const buildChanges = () => {
    const changes: Record<string, string> = {}
    if (data.business_name !== undefined) changes.business_name = data.business_name
    if (data.craft_type !== undefined) changes.craft_type = data.craft_type
    if (craftName !== undefined) changes.craft_name = craftName
    if (data.business_registration !== undefined) changes.business_registration_number = data.business_registration
    if (data.artisan_names !== undefined) changes.artisan_names = JSON.stringify(data.artisan_names)
    if (data.location_address !== undefined) changes.location_address = data.location_address
    if (data.general_description !== undefined) changes.description = data.general_description
    const contact = parseObject(currentVersion.contact_information)
    if (data.phone_number !== undefined) contact.phone_number = data.phone_number
    if (data.business_email !== undefined) contact.business_email = data.business_email
    if (data.phone_number !== undefined || data.business_email !== undefined) changes.contact_information = JSON.stringify(contact)
    if (data.booking_conditions !== undefined) changes.booking_conditions = JSON.stringify(data.booking_conditions)
    return changes
  }
  const versionChanges = buildChanges()
  if (verification_status==='Pending Verification') { versionChanges.version_status='Pending Verification'; versionChanges.submitted_at=now }
  let targetVersion = String(currentVersion.version_no)
  if (createRevision) {
    const nextVersion = Math.max(...versions.filter(version => version.provider_id === providerId).map(version => version.version_no), 0) + 1
    targetVersion = String(nextVersion)
    ;(await repository.insert('provider_profile_versions', {
      provider_id: providerId, version_no: String(nextVersion), version_status: 'Pending Verification',
      business_registration_number: versionChanges.business_registration_number ?? currentVersion.business_registration_number,
      business_name: versionChanges.business_name ?? currentVersion.business_name,
      craft_type: versionChanges.craft_type ?? currentVersion.craft_type,
      craft_name: versionChanges.craft_name ?? currentVersion.craft_name ?? '',
      artisan_names: versionChanges.artisan_names ?? currentVersion.artisan_names,
      location_address: versionChanges.location_address ?? currentVersion.location_address,
      description: versionChanges.description ?? currentVersion.description,
      contact_information: versionChanges.contact_information ?? currentVersion.contact_information,
      booking_conditions: versionChanges.booking_conditions ?? currentVersion.booking_conditions,
      submitted_at: now, published_at: '',
    }))
    ;(await repository.updateWhere('provider_profiles', { provider_id: providerId }, {
      current_version_no: String(nextVersion), updated_at: now,
    }))
    verification_status = 'Pending Verification'
  } else {
    ;(await repository.updateWhere('provider_profile_versions', { provider_id: providerId, version_no: String(currentVersion.version_no) }, versionChanges))
    if (revisionOpen) {
      ;(await repository.updateWhere('provider_profiles', { provider_id: providerId }, { updated_at: now }))
    } else {
      ;(await repository.updateWhere('provider_profiles', { provider_id: providerId }, { verification_status, updated_at: now }))
    }
  }
  if (createRevision) {
    for (const table of ['provider_version_media','provider_version_documents']) for (const row of (await repository.all(table)).filter(row=>row.provider_id===providerId && row.version_no===String(currentVersion.version_no))) (await repository.insert(table,{...row,version_no:targetVersion}))
  }
  if (data.certificate_file_id) {
    ;(await repository.removeWhere('provider_version_documents',{ provider_id: providerId, version_no: targetVersion, document_type: 'Business Registration Certificate' }))
    ;(await repository.insert('provider_version_documents',{provider_id:providerId,version_no:targetVersion,file_id:data.certificate_file_id,document_type:'Business Registration Certificate'}))
  }
  if (data.profile_images) {
    ;(await repository.removeWhere('provider_version_media',{ provider_id: providerId, version_no: targetVersion }))
    ;(await Promise.all(data.profile_images.map(async (image,index)=>(await repository.insert('provider_version_media',{provider_id:providerId,version_no:targetVersion,file_id:image.file_id,category:image.category,display_order:String(index)})))))
  }
  // Public workshop facts: one keyed write on provider_profiles, inside the provider:<id> lock held by this function.
  const publicFacts: Record<string, string> = {}
  if (data.parking_note !== undefined) publicFacts.parking_note = data.parking_note.trim()
  // H11: an emptied list is saved as '[]' (not NULL), so the old parking_note does not come back.
  if (extraInfo !== undefined) publicFacts.extra_info = JSON.stringify(extraInfo)
  // H15: same rule for the FAQ: an emptied list is '[]' (the section is hidden); a save that does not send faq never touches it.
  if (faq !== undefined) publicFacts.faq = JSON.stringify(faq)
  if (data.founded_year !== undefined) publicFacts.founded_year = data.founded_year === null ? '' : String(data.founded_year)
  if (data.highlights !== undefined) publicFacts.highlights = data.highlights?.length ? JSON.stringify(data.highlights.map(item => item.sub ? { title: item.title, sub: item.sub } : { title: item.title })) : ''
  if (Object.keys(publicFacts).length) (await repository.updateWhere('provider_profiles', { provider_id: providerId }, publicFacts))
  for (const item of data.experience_visibility ?? []) {
    ;(await repository.updateWhere('experiences', { experience_id: item.experience_id, provider_id: providerId }, { show_on_profile: String(item.show_on_profile) }))
  }
  if (data.operating_hours) {
    ;(await repository.removeWhere('provider_operating_hours', { provider_id: providerId }))
    const openPeriods = data.operating_hours.filter(period => !period.is_closed)
    ;(await Promise.all(openPeriods.map(async period => (await repository.insert('provider_operating_hours', {
      operating_hour_id: randomUUID(), provider_id: providerId, weekday: String(period.weekday),
      local_start: period.local_start, local_end: period.local_end,
    })))))
    await resyncSlotWeekdays(providerId, openPeriods.map(period => ({ weekday: String(period.weekday), local_start: period.local_start, local_end: period.local_end })))
  }

  return {
    success: true,
    provider_id: providerId,
    verification_status,
    new_version_pending,
    published_version_intact,
    operating_hours_updated: Boolean(data.operating_hours && data.operating_hours.length > 0),
  }

  })
}

/**
 * T037 – Review provider profile (US-6)
 * Enforces village scope check (BR-005), updates status and published_version_no on Approve (BR-007).
 */
export async function reviewProvider(
  providerId: string,
  actorSession: SessionLike,
  decision: string,
  revisionComments?: string,
): Promise<{
  success: boolean
  provider_id: string
  verification_status: string
  published_version_no?: number
  revision_comments?: string
}> {
  return demoRepository().atomic([providerKey(providerId)],async()=>{

  const actor = (await toSessionContext(actorSession))
  if (
    !actor.authenticated ||
    actor.role !== 'ADMIN' ||
    actor.adminType !== 'UBND'
  ) {
    throw new ForbiddenError('Forbidden: only UBND admin can review provider profiles')
  }

  const providers = await loadProviderProfiles()
  const provider = providers.find(p => p.provider_id === providerId)
  if (!provider) {
    throw new ProviderNotFoundError()
  }

  // BR-005: Village scope assignment check
  if (
    actor.assignedVillageId &&
    provider.village_id &&
    actor.assignedVillageId !== provider.village_id
  ) {
    throw new ForbiddenError(
      'Forbidden: UBND admin is not assigned to this provider village (BR-005)',
    )
  }

  if (decision === 'Request Revision') {
    if (!revisionComments || revisionComments.trim().length === 0) {
      const err = new Error(
        'revision_comments are required when requesting revision (US-6 AC3)',
      )
      ;(err as unknown as { statusCode: number }).statusCode = 400
      throw err
    }
    // spec-PRF #33: Request Revision applies only to a version in Pending Verification.
    const versions = await loadProviderProfileVersions()
    const reviewed = versions.find(v => v.provider_id === providerId && v.version_no === Number(provider.current_version_no || provider.published_version_no || 1))
    if (reviewStatus(provider, reviewed) !== 'Pending Verification') {
      const err = new Error('Request Revision applies only to a profile version in Pending Verification (spec-PRF #33)')
      ;(err as unknown as { statusCode: number }).statusCode = 409
      throw err
    }
    ;(await recordAuditLog(
      actor.userId || 'unknown-user',
      'REVIEW_PROVIDER_PROFILE_REVISION',
      'ProviderProfile',
      providerId,
      { decision, revisionComments },
    ))
    const now = new Date().toISOString()
    const reviewedVersionNo = String(provider.current_version_no || provider.published_version_no || 1)
    ;(await demoRepository().insert('provider_verification_reviews', {
      review_id: randomUUID(), provider_id: providerId,
      version_no: reviewedVersionNo,
      reviewer_user_id: actor.userId || '', decision, revision_comments: revisionComments, reviewed_at: now,
    }))
    if (provider.published_version_no && reviewedVersionNo !== String(provider.published_version_no)) {
      // BR-007: only the revision needs changes; the published version stays public.
      ;(await demoRepository().updateWhere('provider_profile_versions', { provider_id: providerId, version_no: reviewedVersionNo }, { version_status: 'Revision Required' }))
      ;(await demoRepository().updateWhere('provider_profiles', { provider_id: providerId }, { updated_at: now }))
    } else {
      ;(await demoRepository().updateWhere('provider_profiles', { provider_id: providerId }, { verification_status: 'Revision Required', updated_at: now }))
    }
    return {
      success: true,
      provider_id: providerId,
      verification_status: 'Revision Required',
      revision_comments: revisionComments,
    }
  }

  if (decision === 'Approve') {
    const nextPublishedVersion = Number(
      provider.current_version_no || provider.published_version_no || 1,
    )
    ;(await recordAuditLog(
      actor.userId || 'unknown-user',
      'REVIEW_PROVIDER_PROFILE_APPROVE',
      'ProviderProfile',
      providerId,
      { decision, published_version_no: nextPublishedVersion },
    ))
    const now = new Date().toISOString()
    ;(await demoRepository().insert('provider_verification_reviews', {
      review_id: randomUUID(), provider_id: providerId, version_no: String(nextPublishedVersion),
      reviewer_user_id: actor.userId || '', decision, revision_comments: '', reviewed_at: now,
    }))
    const previousPublished = provider.published_version_no ? String(provider.published_version_no) : ''
    if (previousPublished && previousPublished !== String(nextPublishedVersion)) {
      // US-6 AC2 / BR-007: the approved revision replaces the previously published version.
      ;(await demoRepository().updateWhere('provider_profile_versions', { provider_id: providerId, version_no: previousPublished }, { version_status: 'Superseded' }))
    }
    ;(await demoRepository().updateWhere('provider_profiles', { provider_id: providerId }, {
      verification_status: 'Verified', published_version_no: String(nextPublishedVersion), updated_at: now,
    }))
    ;(await demoRepository().updateWhere('provider_profile_versions', { provider_id: providerId, version_no: String(nextPublishedVersion) }, {
      version_status: 'Verified', published_at: now,
    }))
    return {
      success: true,
      provider_id: providerId,
      verification_status: 'Verified',
      published_version_no: nextPublishedVersion,
    }
  }

  const err = new Error(`Invalid decision: ${decision}`)
  ;(err as unknown as { statusCode: number }).statusCode = 400
  throw err

  })
}
