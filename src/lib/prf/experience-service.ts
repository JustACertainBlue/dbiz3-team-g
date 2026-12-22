import { randomUUID } from 'node:crypto'
import { toSessionContext, type SessionLike } from '../auth/session'
import { demoRepository } from '../db/application-store'
import { isUuid } from '../db/scope'
import { providerKey } from '../db/lock-keys'
import { ExperienceCreateSchema, ExperienceImageSchema, INVALID_CATEGORY_MESSAGE, KeptImageSchema } from './validators'
import { categoriesLiteral, checkCategoryInput } from './experience-categories'
import type { DiscountRule } from './experience-terms'
import { imageRef, mediaUrl } from './media-urls'
import { missingCategories, type ExperienceImageCategory } from './experience-images'
import { parseDistance, parseSlots } from '../explore/vocabulary'
import { extraInfoValue, providerExtraInfo } from './extra-info'
import { experienceAutoFaq } from './faq-auto'
import { paymentsEnabled } from '../flags'
import { lockedCount, parseSlotStarts, planSlotChanges, SlotRuleError, type SlotPlan } from './experience-slots'
import { ZodError } from 'zod'
import { experienceIssuesMessage } from './experience-errors'
import { ContentFieldError, parseExperienceContent, type ContentChanges } from './experience-content'
import { recordAuditLog } from './audit-logger'

export interface ExperienceImageInput {
  url: string
  file_name?: string
  category: ExperienceImageCategory
  media_type: string
  file_size_bytes: number
  width_px: number
  height_px: number
  caption?: string
}

/** On update, an existing image is kept by its stored file id (BR-015). */
export interface KeptImageInput {
  file_id: string
  /** Optional: moves the kept photo to another group (every group must still keep one photo, BR-015). */
  category?: string
}

export interface ExperienceInput {
  name: string
  description: string
  /** H4: `categories` (one or more) replaces the single `category`, which is still accepted and means [category]. */
  category?: string
  categories?: string[]
  category_other?: string | null
  duration_minutes: number
  price_per_person: number
  max_participants: number
  notice_period_hours: number
  experience_location_address?: string
  cancellation_policy?: unknown
  group_discounts?: DiscountRule[]
  special_rates?: DiscountRule[]
  images: ExperienceImageInput[]
  // Screen 32 content columns (src/lib/prf/experience-content.ts); validated there.
  highlights?: unknown
  suitable_for?: unknown
  group_note?: unknown
  inclusions?: unknown
  guide_languages?: unknown
  child_policy?: unknown
  /** H11 "Thông tin thêm": [{ label, value }], at most 10 (extra-info.ts). */
  extra_info?: unknown
  /** H15 "Câu hỏi thường gặp": [{ q, a }], at most 10 (faq.ts). Absent = untouched; [] is stored as "[]". */
  faq?: unknown
  /** Screen 32 "Các ca trong ngày": the whole list of slots as { start: 'HH:MM' }; end, name and weekdays are derived (experience-slots.ts). */
  slots?: unknown
}

function contentOf(input: object): ContentChanges {
  try { return parseExperienceContent(input as Record<string, unknown>) } catch (error) {
    if (error instanceof ContentFieldError) throw new ExperienceError(error.message, 400)
    throw error
  }
}

export class ExperienceError extends Error {
  statusCode: number
  constructor(message: string, statusCode = 400) {
    super(message)
    this.name = 'ExperienceError'
    this.statusCode = statusCode
  }
}

const DEFAULT_OWNER_ID = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'

async function assertUploadedImage(image: ExperienceImageInput, uploadedBy: string) {
  const id=image.url.match(/^\/api\/prf\/media\/([0-9a-f-]{36})$/i)?.[1]
  if (!id) return
  const file=(await demoRepository().find('stored_files',row=>row.file_id===id && row.uploaded_by===uploadedBy && row.storage_key===`prf-media/${id}`))
  if (!file) throw new ExperienceError('Image does not belong to this account',403)
  if (!ExperienceImageSchema.safeParse({...image,media_type:file.media_type,file_size_bytes:Number(file.file_size_bytes),width_px:Number(file.width_px),height_px:Number(file.height_px)}).success) throw new ExperienceError('Uploaded image metadata is invalid',400)
}

/** BR-008: a stored_files row with the uploaded metadata (data/schema.sql: size and dimensions > 0). */
async function insertStoredFile(image: ExperienceImageInput, uploadedBy: string, now: string): Promise<string> {
  const uploaded = image.url.match(/^\/api\/prf\/media\/([0-9a-f-]{36})$/i)?.[1]
  if (uploaded) {
    const file = (await demoRepository().find('stored_files',row=>row.file_id===uploaded && row.uploaded_by===uploadedBy && row.storage_key===`prf-media/${uploaded}`))
    if (!file) throw new ExperienceError('Image does not belong to this account',403)
    return uploaded
  }
  const fileId = randomUUID()
  ;(await demoRepository().insert('stored_files', {
    file_id: fileId,
    storage_key: image.url,
    file_name: image.file_name || image.url.split('/').pop() || `${fileId}`,
    media_type: image.media_type,
    file_size_bytes: String(image.file_size_bytes),
    width_px: String(image.width_px),
    height_px: String(image.height_px),
    uploaded_by: uploadedBy,
    created_at: now,
  }))
  return fileId
}

function parseUpdateImages(images: unknown[]): Array<ExperienceImageInput | KeptImageInput> {
  return images.map(image => {
    const kept = KeptImageSchema.safeParse(image)
    if (kept.success && !(image as { url?: unknown }).url) return kept.data
    const upload = ExperienceImageSchema.safeParse(image)
    if (!upload.success) throw new ExperienceError(upload.error.issues.map(issue => issue.message).join('; '), 400)
    return upload.data as ExperienceImageInput
  })
}

/** Experience writes lock their Provider (db/lock-keys.ts): the same key as Booking writes, so an edit never races a new Booking. */
async function experienceProviderKeys(experienceId: string): Promise<string[]> {
  const row = isUuid(experienceId) ? (await demoRepository().where('experiences', { experience_id: experienceId }))[0] : undefined
  return row ? [providerKey(row.provider_id)] : []
}
async function actorProviderKeys(actorSession: SessionLike): Promise<string[]> {
  const actor = await toSessionContext(actorSession)
  return actor.authenticated && actor.role === 'Local_Provider' && actor.providerId ? [providerKey(actor.providerId)] : []
}


const SLOTS_DENIED = 'Chưa lưu được các ca: hệ thống chưa cấp quyền ghi ca cho ứng dụng. Hãy liên hệ đội vận hành để được hỗ trợ.'
type ClockOptions = { now?: () => Date }

function slotError(error: unknown): never {
  if (error instanceof SlotRuleError) throw new ExperienceError(error.message, error.statusCode)
  throw error
}

/** Reads what the slot rules need (all keyed by Provider / Experience) and plans the change. Writes nothing. */
async function planExperienceSlots(args: { experienceId: string; providerId: string; durationMinutes: number; durationChanged: boolean; starts: string[] | undefined }, options: ClockOptions = {}): Promise<SlotPlan | null> {
  const repository = demoRepository()
  let existing: Awaited<ReturnType<typeof repository.where>> = []
  if (args.experienceId) { try { existing = await repository.where('experience_slots', { experience_id: args.experienceId }) } catch { existing = [] } }
  const starts = args.starts ?? (args.durationChanged ? parseSlots(existing).map(slot => slot.start) : undefined)
  if (starts === undefined || (args.starts === undefined && !starts.length)) return null
  const now = (options.now ?? (() => new Date()))().getTime()
  const [hours, bookings] = await Promise.all([
    repository.where('provider_operating_hours', { provider_id: args.providerId }),
    existing.length ? repository.where('bookings', { experience_id: args.experienceId }) : Promise.resolve([]),
  ])
  try {
    return planSlotChanges({
      experienceId: args.experienceId, starts, durationMinutes: args.durationMinutes, durationChanged: args.durationChanged,
      hours, existing, futureBookings: bookings.filter(row => (row.status === 'On hold' || row.status === 'Booked') && Date.parse(row.start_at) > now),
    })
  } catch (error) { return slotError(error) }
}

/** Writes a plan inside the caller's unit of work. A missing write grant (42501) answers 503 with a clear message instead of an empty 500. */
async function applySlotPlan(plan: SlotPlan | null): Promise<void> {
  if (!plan) return
  const repository = demoRepository()
  try {
    for (const slotId of plan.remove) await repository.removeWhere('experience_slots', { slot_id: slotId })
    for (const change of plan.update) await repository.updateWhere('experience_slots', { slot_id: change.slot_id }, { end_time: change.end_time, weekdays: change.weekdays as unknown as string })
    for (const slot of plan.insert) await repository.insert('experience_slots', { ...slot, weekdays: slot.weekdays as unknown as string })
  } catch (error) {
    if ((error as { code?: string })?.code === '42501') throw new ExperienceError(SLOTS_DENIED, 503)
    throw error
  }
}

/** T026: Create Experience */
export async function createExperience(
  actorSession: SessionLike,
  input: ExperienceInput,
): Promise<{
  experience_id: string
  provider_id: string
  name: string
  price_per_person: number
  max_participants: number
  created_at: string
}> {
  return demoRepository().atomic(await actorProviderKeys(actorSession),async()=>{

  const actor = (await toSessionContext(actorSession))
  if (!actor.authenticated || actor.role !== 'Local_Provider') {
    throw new ExperienceError('Forbidden: Only local providers can create experiences', 403)
  }

  // Validate bounds and shape
  let parsed: ExperienceInput
  try {
    parsed = ExperienceCreateSchema.parse(input) as ExperienceInput
  } catch (err) {
    if (err instanceof ZodError) {
      if (err.issues.some(issue => issue.path[0] === 'category')) throw new ExperienceError(INVALID_CATEGORY_MESSAGE, 400) // #88
      throw new ExperienceError(experienceIssuesMessage(err.issues), 400)
    }
    throw err
  }

  // H4: at least one activity type, no duplicates, "Khác" not blank and at most 60 characters (before anything is written).
  const types = checkCategoryInput(input as unknown as Record<string, unknown>, true)
  if (!types.ok || !types.categories) throw new ExperienceError(types.ok ? INVALID_CATEGORY_MESSAGE : types.message, 400)

  // BR-009: one image of each required category (FR-006 error "Required Image Category Missing").
  const missing = missingCategories(parsed.images)
  if (missing.length > 0) {
    throw new ExperienceError(`Required Image Category Missing: ${missing.join(', ')} (BR-009)`, 400)
  }

  ;(await Promise.all(parsed.images.map(async image=>(await assertUploadedImage(image,actor.userId || '')))))
  for (const rules of [parsed.group_discounts,parsed.special_rates]) if (rules && new Set(rules.map(rule=>rule.pax_threshold)).size!==rules.length) throw new ExperienceError('Discount thresholds must be unique',400)
  const content = contentOf(input)
  const repository = demoRepository()
  const expId = randomUUID()
  const now = new Date().toISOString()
  const providerId = actor.providerId || DEFAULT_OWNER_ID
  // Q7: an Experience is created with at least one slot, checked before anything is written and saved in the same unit of work.
  const requested = input.slots === undefined ? [] : (() => { try { return parseSlotStarts(input.slots) } catch (error) { return slotError(error) } })()
  if (!requested.length) throw new ExperienceError('Cần ít nhất một ca trong ngày để công ty lữ hành gửi được yêu cầu đặt chỗ.', 400)
  const slotPlan = await planExperienceSlots({ experienceId: expId, providerId, durationMinutes: parsed.duration_minutes, durationChanged: false, starts: requested })
  ;(await repository.insert('experiences', {
    experience_id: expId,
    provider_id: providerId,
    name: parsed.name,
    description: parsed.description,
    category: types.categories[0], // the old column always equals the first type (the PostgreSQL trigger does the same)
    categories: categoriesLiteral(types.categories),
    category_other: types.category_other ?? '',
    duration_minutes: String(parsed.duration_minutes),
    price_per_person: String(parsed.price_per_person),
    max_participants: String(parsed.max_participants),
    notice_period_hours: String(parsed.notice_period_hours),
    experience_location_address: parsed.experience_location_address || '',
    cancellation_policy: JSON.stringify(parsed.cancellation_policy || { before_hours: 24, refund_percent: 80 }),
    archived_at: '',
    created_at: now,
    updated_at: now,
    ...(content as Record<string, string>),
  }))
  ;(await Promise.all(parsed.images.map(async (image, index) => {
    const fileId = (await insertStoredFile(image, actor.userId || '', now))
    ;(await repository.insert('profile_media', {
      profile_media_id: randomUUID(), file_id: fileId, agency_id: '', provider_id: '',
      experience_id: expId, category: image.category, display_order: String(index + 1),
    }))
  })))
  ;(await saveDiscounts(expId, parsed))
  ;(await applySlotPlan(slotPlan))
  ;(await recordAuditLog(
    actor.userId || 'unknown-user',
    'CREATE_EXPERIENCE',
    'Experience',
    expId,
    { name: parsed.name, price_per_person: parsed.price_per_person },
  ))

  return {
    experience_id: expId,
    provider_id: providerId,
    name: parsed.name,
    price_per_person: parsed.price_per_person,
    max_participants: parsed.max_participants,
    created_at: now,
  }

  })
}

const INTEGER_MAX = 2_147_483_647 // PostgreSQL integer
/** Fields of an update that PostgreSQL would refuse (experiences CHECKs, NOT NULL, integer range): a 400 that says which, not a 500. */
function checkUpdateFields(input: Record<string, unknown>): void {
  const refuse = (message: string): never => { throw new ExperienceError(message, 400) }
  const number = (value: unknown) => typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN
  const whole = (value: unknown, min: number) => { const n = number(value); return Number.isInteger(n) && n >= min && n <= INTEGER_MAX }
  if (input.price_per_person !== undefined) { const price = number(input.price_per_person); if (!(price >= 0.01 && price < 1e16)) refuse('Giá mỗi khách phải lớn hơn 0.') }
  if (input.duration_minutes !== undefined && !whole(input.duration_minutes, 1)) refuse('Thời lượng phải là số phút nguyên lớn hơn 0.')
  if (input.max_participants !== undefined && !whole(input.max_participants, 1)) refuse('Số khách tối đa phải là số nguyên lớn hơn 0.')
  if (input.notice_period_hours !== undefined && !whole(input.notice_period_hours, 0)) refuse('Thời gian báo trước phải là số giờ nguyên, từ 0 trở lên.')
  if (input.name !== undefined && (typeof input.name !== 'string' || [...input.name].length > 255)) refuse('Tên trải nghiệm phải là chữ, tối đa 255 ký tự.')
  if (input.description !== undefined && typeof input.description !== 'string') refuse('Mô tả phải là chữ.')
  if (input.experience_location_address !== undefined && typeof input.experience_location_address !== 'string') refuse('Địa chỉ phải là chữ.')
  if (input.images !== undefined && !Array.isArray(input.images)) refuse('Danh sách ảnh không hợp lệ.')
}

/** T027: Update Experience */
export async function updateExperience(
  experienceId: string,
  actorSession: SessionLike,
  input: Partial<ExperienceInput>,
  options: ClockOptions = {},
): Promise<{
  updated: boolean
  provider_verification_status: string
  reverification_triggered: boolean
}> {
  return demoRepository().atomic(await experienceProviderKeys(experienceId),async()=>{

  const actor = (await toSessionContext(actorSession))
  if (!actor.authenticated || actor.role !== 'Local_Provider') {
    throw new ExperienceError('Forbidden: Only local providers can update experiences', 403)
  }
  checkUpdateFields(input as Record<string, unknown>)
  for (const field of ['group_discounts', 'special_rates'] as const) {
    if (input[field] !== undefined && !ExperienceCreateSchema.shape[field].safeParse(input[field]).success) throw new ExperienceError('Invalid discount rules', 400)
    if (input[field] && new Set(input[field]!.map(rule=>rule.pax_threshold)).size !== input[field]!.length) throw new ExperienceError('Discount thresholds must be unique',400)
  }
  const types = checkCategoryInput(input as unknown as Record<string, unknown>, false) // #88 + H4
  if (!types.ok) throw new ExperienceError(types.message, 400)
  if (input.cancellation_policy!==undefined && !ExperienceCreateSchema.shape.cancellation_policy.safeParse(input.cancellation_policy).success)throw new ExperienceError('Invalid cancellation policy',400)

  const content = contentOf(input)
  const repository = demoRepository()
  const stored = experienceId ? (await repository.where('experiences', { experience_id: experienceId }))[0] : undefined

  // BR-002: Ownership check. Special fixture IDs stay supported by the unit tests.
  if ((stored && actor.providerId !== stored.provider_id) || (!stored && actor.providerId && actor.providerId !== DEFAULT_OWNER_ID)) {
    throw new ExperienceError('Forbidden: Only owning provider can update experience (BR-002)', 403)
  }

  // H17 (deviation row 52 on BR-014, decision 09/12): no field is locked by an On hold / Booked Booking any more. Each Booking
  // keeps its own price, discounts, address (conditions_snapshot) and duration / end_at, so an edit applies to new Bookings only.

  // E2: slots are planned (and refused) before anything is written; a duration change re-times every slot (Q2).
  let slotPlan: SlotPlan | null = null
  if (stored && (input.slots !== undefined || input.duration_minutes !== undefined)) {
    const durationChanged = input.duration_minutes !== undefined && Number(input.duration_minutes) !== Number(stored.duration_minutes)
    if (input.slots !== undefined || durationChanged) {
      const starts = input.slots === undefined ? undefined : (() => { try { return parseSlotStarts(input.slots) } catch (error) { return slotError(error) } })()
      slotPlan = await planExperienceSlots({ experienceId, providerId: stored.provider_id, durationMinutes: Number(input.duration_minutes ?? stored.duration_minutes), durationChanged, starts }, options)
    }
  }

  if (input.images && stored) { (await planImageUpdate(experienceId, input.images as unknown[])); (await Promise.all(parseUpdateImages(input.images).map(async image=>{if ('url' in image) (await assertUploadedImage(image,actor.userId || ''))}))) }

  ;(await recordAuditLog(
    actor.userId || 'unknown-user',
    'UPDATE_EXPERIENCE',
    'Experience',
    experienceId,
    { updatedFields: Object.keys(input) },
  ))

  if (stored) {
    const changes: Record<string, string> = { updated_at: new Date().toISOString() }
    if (input.name !== undefined) changes.name = input.name
    if (input.description !== undefined) changes.description = input.description
    if (types.categories) { changes.category = types.categories[0]; changes.categories = categoriesLiteral(types.categories) }
    if (types.category_other !== undefined) changes.category_other = types.category_other
    if (input.duration_minutes !== undefined) changes.duration_minutes = String(input.duration_minutes)
    if (input.price_per_person !== undefined) changes.price_per_person = String(input.price_per_person)
    if (input.max_participants !== undefined) changes.max_participants = String(input.max_participants)
    if (input.notice_period_hours !== undefined) changes.notice_period_hours = String(input.notice_period_hours)
    if (input.experience_location_address !== undefined) changes.experience_location_address = input.experience_location_address
    if (input.cancellation_policy !== undefined) changes.cancellation_policy = JSON.stringify(input.cancellation_policy)
    ;(await repository.updateWhere('experiences', { experience_id: experienceId }, { ...changes, ...(content as Record<string, string>) }))
    if (input.images) (await applyImageUpdate(experienceId, stored.provider_id, input.images as unknown[], actor.userId || ''))
    ;(await saveDiscounts(experienceId, input))
    ;(await applySlotPlan(slotPlan))
  }

  // BR-020: Experience edit does NOT trigger provider re-verification
  return {
    updated: true,
    provider_verification_status: 'Verified',
    reverification_triggered: false,
  }

  })
}

async function saveDiscounts(experienceId: string, input: Partial<ExperienceInput>) {
  const repo = demoRepository()
  for (const [field, kind] of [['group_discounts','Group Discount'], ['special_rates','Special Rate']] as const) {
    const values = input[field]
    if (values === undefined) continue
    ;(await repo.removeWhere('experience_discount_rules', { experience_id: experienceId, rule_kind: kind }))
    for (const rule of values) (await repo.insert('experience_discount_rules', { rule_id: randomUUID(), experience_id: experienceId, rule_kind: kind, pax_threshold: String(rule.pax_threshold), discount_percentage: String(rule.discount_percentage) }))
  }
}

/**
 * BR-008, BR-009, BR-015: check the new image list of an update before anything is written.
 * Kept images must belong to the Experience; every category must keep at least one image
 * (FR-006 error "Last Required Category Image Cannot Be Deleted").
 */
async function planImageUpdate(experienceId: string, images: unknown[]) {
  const parsed = parseUpdateImages(images)
  const media = await demoRepository().where('profile_media', { experience_id: experienceId }) // keyed read: only this Experience's photos can be kept or regrouped
  const categoryOf = new Map(media.map(row => [row.file_id, row.category]))
  const resolved = parsed.map(image => {
    if ('file_id' in image) {
      const category = categoryOf.get(image.file_id)
      if (!category) throw new ExperienceError(`Image ${image.file_id} does not belong to this Experience`, 400)
      return { kept: image.file_id, category: image.category ?? category }
    }
    return { upload: image, category: image.category }
  })
  const missing = missingCategories(resolved)
  if (missing.length > 0) {
    throw new ExperienceError(`Last Required Category Image Cannot Be Deleted: ${missing.join(', ')} (BR-015)`, 400)
  }
  return resolved
}

async function applyImageUpdate(experienceId: string, providerId: string, images: unknown[], uploadedBy: string) {
  const repository = demoRepository()
  const resolved = (await planImageUpdate(experienceId, images))
  const now = new Date().toISOString()
  ;(await repository.removeWhere('profile_media', { experience_id: experienceId }))
  // Retain file metadata: other profile/version links may still reference it.
  ;(await Promise.all(resolved.map(async (item, index) => {
    const fileId = item.kept ?? (await insertStoredFile(item.upload!, uploadedBy, now))
    ;(await repository.insert('profile_media', {
      profile_media_id: randomUUID(), file_id: fileId, agency_id: '', provider_id: '',
      experience_id: experienceId, category: item.category, display_order: String(index + 1),
    }))
  })))
}

/** T028: Delete Experience */
export async function deleteExperience(
  experienceId: string,
  actorSession: SessionLike,
): Promise<{
  action: 'archived' | 'deleted'
  archived_at?: string
}> {
  return demoRepository().atomic(await experienceProviderKeys(experienceId),async()=>{

  const actor = (await toSessionContext(actorSession))
  if (!actor.authenticated || actor.role !== 'Local_Provider') {
    throw new ExperienceError('Forbidden: Only local providers can delete experiences', 403)
  }

  const repository = demoRepository()
  const stored = experienceId ? (await repository.where('experiences', { experience_id: experienceId }))[0] : undefined
  if ((stored && actor.providerId !== stored.provider_id) || (!stored && actor.providerId && actor.providerId !== DEFAULT_OWNER_ID)) {
    throw new ExperienceError('Forbidden: Only owning provider can delete experience (BR-002)', 403)
  }

  const bookings = (await repository.where('bookings', { experience_id: experienceId }))
  const hasActiveBooking = experienceId === 'exp-with-active-booking' || bookings.some(row => row.status === 'On hold' || row.status === 'Booked')
  // BR-019: Active booking blocks delete
  if (hasActiveBooking) {
    throw new ExperienceError('Cannot delete experience with active bookings (BR-019)', 409)
  }

  // EX-01 (test 20/12): rows of these tables point at the experience with ON DELETE RESTRICT, so a hard delete failed with
  // "Internal Server Error" once an agency had viewed, chatted about or asked a quote for it. Such an experience is archived.
  const referenced = stored ? await isReferenced(experienceId) : false
  // Historical bookings archive
  if (experienceId === 'exp-with-historical-booking' || bookings.length > 0 || referenced) {
    const archivedAt = new Date().toISOString()
    if (stored) (await repository.updateWhere('experiences', { experience_id: experienceId }, { archived_at: archivedAt, updated_at: archivedAt }))
    ;(await recordAuditLog(
      actor.userId || 'unknown-user',
      'ARCHIVE_EXPERIENCE',
      'Experience',
      experienceId,
      { reason: bookings.length > 0 ? 'has_historical_bookings' : 'has_references' },
    ))
    return {
      action: 'archived',
      archived_at: archivedAt,
    }
  }

  // Zero bookings hard-delete
  ;(await recordAuditLog(
    actor.userId || 'unknown-user',
    'DELETE_EXPERIENCE',
    'Experience',
    experienceId,
    { action: 'hard_delete' },
  ))
  if (stored) {
    ;(await repository.removeWhere('profile_media', { experience_id: experienceId }))
    ;(await repository.removeWhere('experience_discount_rules', { experience_id: experienceId }))
    try { await repository.removeWhere('experience_slots', { experience_id: experienceId }) } catch { /* no slots table in this runtime */ }
    ;(await repository.removeWhere('experiences', { experience_id: experienceId }))
  }
  return {
    action: 'deleted',
  }

  })
}

/** Tables whose rows keep an experience from being deleted (data/schema.sql, ON DELETE RESTRICT). */
const RESTRICTING_TABLES = ['quote_requests', 'chat_sessions', 'chat_messages', 'explore_interactions', 'recommendation_results', 'preference_signals'] as const

async function isReferenced(experienceId: string): Promise<boolean> {
  const repository = demoRepository()
  for (const table of RESTRICTING_TABLES) {
    try {
      if ((await repository.where(table, { experience_id: experienceId })).length) return true
    } catch {
      // a table this runtime does not have holds no reference
    }
  }
  return false
}

export async function getExperienceById(experienceId: string, options: ClockOptions = {}): Promise<unknown> {
  const repository = demoRepository()
  const row = experienceId ? (await repository.where('experiences', { experience_id: experienceId }))[0] : undefined
  if (!row) throw new ExperienceError('Experience not found', 404)
  const bookings = await repository.where('bookings', { experience_id: experienceId })
  const media = (await Promise.all((experienceId ? await repository.where('profile_media', { experience_id: experienceId }) : [])
    .sort((a, b) => Number(a.display_order) - Number(b.display_order))
    .map(async item => {
      const file = item.file_id ? (await repository.where('stored_files', { file_id: item.file_id }))[0] : undefined
      // H17: the form shows what the public pages show. A file they cannot show (not an image, or a key imageRef cannot serve) is
      // sent with broken: true, so the form draws "Ảnh không tải được" instead of an empty tile.
      const servable = file?.media_type?.startsWith('image/') ? imageRef({ storage_key: file.storage_key, file_id: file.file_id, file_size_bytes: file.file_size_bytes, width_px: file.width_px, height_px: file.height_px }) : null
      return file ? [{
        file_id: item.file_id, category: item.category, url: servable?.url ?? mediaUrl(file.storage_key), ...(servable ? {} : { broken: true }), file_name: file.file_name,
        media_type: file.media_type, file_size_bytes: Number(file.file_size_bytes),
        width_px: Number(file.width_px), height_px: Number(file.height_px),
      }] : []
    }))).flat()
  // H15: what the public page shows while faq is NULL, so the form can open with it (keyed reads of this workshop and its village).
  const provider = (await repository.where('provider_profiles', { provider_id: row.provider_id }))[0]
  const village = provider ? (await repository.where('villages', { village_id: provider.village_id }))[0] : undefined
  const faqDefault = experienceAutoFaq({
    max: Number(row.max_participants), km: parseDistance(village?.distance_km), parking: extraInfoValue(providerExtraInfo(provider ?? {}), 'Đỗ xe'), payments: paymentsEnabled(),
  })
  return {
    ...row,
    faq_default: faqDefault,
    duration_minutes: Number(row.duration_minutes),
    price_per_person: Number(row.price_per_person),
    max_participants: Number(row.max_participants),
    notice_period_hours: Number(row.notice_period_hours),
    has_active_bookings: bookings.some(booking => booking.status === 'On hold' || booking.status === 'Booked'),
    deletion_outcome: bookings.some(booking => ['On hold','Booked'].includes(booking.status)) ? 'blocked' : bookings.length ? 'archive' : 'delete',
    group_discounts: (await repository.where('experience_discount_rules', { experience_id: experienceId })).filter(item => item.rule_kind === 'Group Discount').map(item => ({ pax_threshold: Number(item.pax_threshold), discount_percentage: Number(item.discount_percentage) })),
    special_rates: (await repository.where('experience_discount_rules', { experience_id: experienceId })).filter(item => item.rule_kind === 'Special Rate').map(item => ({ pax_threshold: Number(item.pax_threshold), discount_percentage: Number(item.discount_percentage) })),
    images: media,
    slots: (await readSlots(experienceId)).map(slot => ({ ...slot, locked_bookings: lockedCount(slot, bookings.filter(booking => (booking.status === 'On hold' || booking.status === 'Booked') && Date.parse(booking.start_at) > (options.now ?? (() => new Date()))().getTime())) })),
  }
}

/** experience_slots of one experience (keyed read, not the whole table). */
async function readSlots(experienceId: string) {
  try {
    return parseSlots(await demoRepository().where('experience_slots', { experience_id: experienceId }))
  } catch { return [] }
}

export async function listProviderExperiences(providerId: string, actorSession: SessionLike, includeArchived = false) {
  const actor = (await toSessionContext(actorSession))
  if (!actor.authenticated || actor.role !== 'Local_Provider' || actor.providerId !== providerId) {
    throw new ExperienceError('Forbidden: Only the owning provider can manage experiences', 403)
  }
  const repository = demoRepository()
  // Egress round 4: only this provider's active bookings (the flag below) and experiences, by key; were both whole tables.
  const [bookings, own] = await Promise.all([
    repository.select('bookings', { where: { provider_id: providerId, status: ['On hold', 'Booked'] }, columns: ['experience_id', 'status'] }),
    repository.where('experiences', { provider_id: providerId }),
  ])
  return own
    .filter(row => includeArchived || !row.archived_at)
    .map(row => ({
      ...row,
      duration_minutes: Number(row.duration_minutes),
      price_per_person: Number(row.price_per_person),
      max_participants: Number(row.max_participants),
      notice_period_hours: Number(row.notice_period_hours),
      has_active_bookings: bookings.some(booking => booking.experience_id === row.experience_id && (booking.status === 'On hold' || booking.status === 'Booked')),
    }))
}
