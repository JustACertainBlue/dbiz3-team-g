// UI v3 Đợt 1, /explore for Guest (mockup 01) and Tour Agency (mockup 21): view models for the cards, the quick
// filters, the village grid and the hold banner (human decisions 2026-11-18 #1, #4, #5, #7, #9).
import type { CsvRow, ExploreSeed } from './catalog'
import { eligibleRows } from './catalog'
import { imageRef, type ImageRef } from '../prf/media-urls'
import { readCategories } from '../prf/experience-categories'
import { CATALOG_CRAFTS, classifyCandidateCraft } from '../matching/craft-taxonomy'
import { personalScore, type RankableExperience } from './learning'
import { PREFERENCE_TO_SUITABLE_FOR, craftLabel, parseHighlights, parseStringList, rowCraft } from './vocabulary'

type Row = ReturnType<typeof eligibleRows>[number]

/** Quick filter chips of 01/21 (they replace the activity-type chips). Unknown keys mean "Tất cả". */
export const QUICK_FILTERS = [
  { key: undefined, label: 'Tất cả' },
  { key: 'duoi-90', label: 'Dưới 90 phút' },
  { key: 'tu-90', label: 'Từ 90 phút trở lên' },
  { key: 'tu-15-khach', label: 'Ca từ 15 khách' },
] as const

export function applyQuickFilter<T extends { experience: CsvRow }>(rows: T[], key: string | undefined): T[] {
  if (key === 'duoi-90') return rows.filter(row => Number(row.experience.duration_minutes) < 90)
  if (key === 'tu-90') return rows.filter(row => Number(row.experience.duration_minutes) >= 90)
  if (key === 'tu-15-khach') return rows.filter(row => Number(row.experience.max_participants) >= 15)
  return rows
}

/** Mockup wording: up to 90 minutes in minutes ("60 phút", "90 phút"), longer in hours ("1 giờ 45 phút", "2 giờ"). */
export function durationLabel(minutes: number): string {
  if (minutes <= 90) return `${minutes} phút`
  const h = Math.floor(minutes / 60), m = minutes % 60
  return h && m ? `${h} giờ ${m} phút` : h ? `${h} giờ` : `${m} phút`
}

/** Image the browser can load: Storage files go through /api/prf/media (URL with ?v=, stored size); seed placeholder keys are not images. */
export function fileImage(file: CsvRow): ImageRef | null {
  return imageRef({ storage_key: file.storage_key, file_id: file.file_id, file_size_bytes: file.file_size_bytes, width_px: file.width_px, height_px: file.height_px })
}

/** First image of an Experience (profile_media order), or null. */
export function experienceImage(seed: ExploreSeed, experienceId: string): ImageRef | null {
  return experienceImages(seed, experienceId)[0] ?? null
}

/** Servable images of an Experience, in profile_media order. */
export function experienceImages(seed: ExploreSeed, experienceId: string): ImageRef[] {
  const files = new Map(seed.stored_files.map(file => [file.file_id, file]))
  return seed.profile_media
    .filter(item => item.experience_id === experienceId && files.get(item.file_id)?.media_type?.startsWith('image/'))
    .sort((a, b) => Number(a.display_order) - Number(b.display_order))
    .map(item => fileImage(files.get(item.file_id)!)).filter((image): image is ImageRef => Boolean(image))
}

/** Images of a published workshop version, in display order. */
export function providerImages(seed: ExploreSeed, providerId: string, versionNo: string): ImageRef[] {
  const files = new Map(seed.stored_files.map(file => [file.file_id, file]))
  return (seed.provider_version_media ?? [])
    .filter(item => item.provider_id === providerId && item.version_no === versionNo && files.get(item.file_id)?.media_type?.startsWith('image/'))
    .sort((a, b) => Number(a.display_order) - Number(b.display_order))
    .map(item => fileImage(files.get(item.file_id)!)).filter((image): image is ImageRef => Boolean(image))
}

/**
 * Image of an experience card (UI v3 integration 21/11): its own first image, else the cover of its village (villageImage).
 * An experience with neither is not shown in lists or AI results (listableRows); its detail page still works.
 */
export function cardImage(seed: ExploreSeed, row: Row): ImageRef | null {
  return experienceImage(seed, row.experience.experience_id) ?? villageImage(seed, row.village.village_id)
}

/**
 * Village cover to try when the card's own image fails to load in the browser (D2-D4/D27); null when the card already shows
 * the cover (no own image) or the village has none.
 */
export function cardFallbackImage(seed: ExploreSeed, row: Row): ImageRef | null {
  if (!experienceImage(seed, row.experience.experience_id)) return null
  return villageImage(seed, row.village.village_id)
}

/** eligibleRows that can show a card image. Lists, search and AI results use this; detail and booking pages use eligibleRows. */
export function listableRows(seed: ExploreSeed): Row[] {
  const villageHas = new Map<string, boolean>()
  return eligibleRows(seed).filter(row => {
    if (experienceImage(seed, row.experience.experience_id)) return true
    const id = row.village.village_id
    if (!villageHas.has(id)) villageHas.set(id, Boolean(villageImage(seed, id)))
    return villageHas.get(id)!
  })
}

export const placeLine = (village: CsvRow) => [village.name, village.district, village.city_province].filter(Boolean).join(', ')

export interface CardView {
  id: string; providerId: string; name: string; craft: string; location: string; meta: string
  highlights: string[]; priceFrom: number; image: ImageRef | null; fallbackImage?: ImageRef | null; why: string | null
}

/** Card of 01/21/24: "Giá từ … /khách" is shown to everyone (human decision; group price stays hidden for Guests). */
export function cardView(seed: ExploreSeed, row: Row, preferenceKeys: string[]): CardView {
  const { experience, version, village } = row
  return {
    id: experience.experience_id, providerId: row.provider.provider_id, name: experience.name,
    craft: rowCraft(version.craft_type, village, version.craft_name), location: placeLine(village),
    meta: `${durationLabel(Number(experience.duration_minutes))} · Tối đa ${Number(experience.max_participants)} khách/ca`,
    highlights: parseHighlights(experience.highlights).slice(0, 3).map(item => item.title),
    priceFrom: Number(experience.price_per_person), image: cardImage(seed, row), fallbackImage: cardFallbackImage(seed, row),
    why: preferenceKeys.length ? whyLine(experience.suitable_for, preferenceKeys) : null,
  }
}

/** "Gợi ý vì: Hợp …": suitable_for terms matching the Agency's preference keys, either literally or through
 *  PREFERENCE_TO_SUITABLE_FOR; null when nothing matches. */
export function whyLine(suitableFor: unknown, preferenceKeys: string[]): string | null {
  const keys = new Set(preferenceKeys.flatMap(key => PREFERENCE_TO_SUITABLE_FOR[key] ? [key, PREFERENCE_TO_SUITABLE_FOR[key]] : [key]))
  const common = parseStringList(suitableFor).filter(term => keys.has(term))
  if (!common.length) return null
  return `Gợi ý vì: Hợp ${common.map(term => term.charAt(0).toLowerCase() + term.slice(1)).join(', ')}`
}

export function preferenceKeys(seed: ExploreSeed, agencyId: string | null): string[] {
  if (!agencyId) return []
  const row = seed.agency_preference_profiles.find(item => item.agency_id === agencyId)
  if (!row?.preference_weights) return []
  try { const data = JSON.parse(row.preference_weights); return data && typeof data === 'object' ? Object.keys(data) : [] } catch { return [] }
}

/** The agency's explore weights (preference_weights), {} for a Guest or an unknown agency. */
export function agencyWeights(seed: ExploreSeed, agencyId: string | null): Record<string, number> {
  if (!agencyId) return {}
  const row = seed.agency_preference_profiles.find(item => item.agency_id === agencyId)
  try { const data = JSON.parse(row?.preference_weights || '{}'); return data && typeof data === 'object' && !Array.isArray(data) ? data : {} } catch { return {} }
}

/** What ranking reads about one listed row (runtime.ts builds its catalog with it too). */
export function rankableRow({ experience, provider, version }: Row): RankableExperience {
  return {
    id: experience.experience_id, provider_id: provider.provider_id, type: readCategories(experience)[0] ?? experience.category, types: readCategories(experience),
    price: Number(experience.price_per_person), name: experience.name,
    craft: classifyCandidateCraft({ business_name: version.business_name, name: experience.name, craft_type: version.craft_type }),
  }
}

/**
 * Learning loop, "khám phá mới" (jade 17/12): one card the agency's preferences would never bring up, so Explore is not
 * only what it already searched. Candidates: rows outside `shown` that no preference favours, a craft not already shown
 * first; the pick changes every day (agency + Hanoi date), so coming back shows something else. null when the agency
 * has no preference yet (its list is not personal, nothing to balance) or nothing qualifies.
 */
export function discoveryRow(rows: Row[], shown: Row[], weights: Record<string, number>, agencyId: string, today: string): Row | null {
  if (!Object.values(weights).some(value => value > 0)) return null
  const shownIds = new Set(shown.map(row => row.experience.experience_id))
  const shownCrafts = new Set(shown.map(row => rankableRow(row).craft).filter(Boolean))
  const fresh = rows.filter(row => !shownIds.has(row.experience.experience_id) && personalScore(rankableRow(row), weights) === 0)
  const newCraft = fresh.filter(row => { const craft = rankableRow(row).craft; return craft && !shownCrafts.has(craft) })
  const pool = newCraft.length ? newCraft : fresh
  if (!pool.length) return null
  let hash = 0
  for (const char of `${agencyId}|${today}`) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return pool[hash % pool.length]
}

/** The "why" line of the discovery card. */
export function discoveryWhy(row: Row): string {
  const craft = rankableRow(row).craft
  const label = CATALOG_CRAFTS.find(entry => entry.preference === craft)?.labelVi
  return label ? `Khám phá mới: nghề ${label}, bạn chưa tìm tới` : 'Khám phá mới: trải nghiệm bạn chưa tìm tới'
}

/** Most common craft_type among the village's live workshops (ties: first seen). */
export function mainCraft(rows: Row[]): string {
  const crafts = [...new Map(rows.map(row => [row.provider.provider_id, row.version.craft_type])).values()].filter(Boolean)
  return [...crafts].sort((a, b) => crafts.filter(c => c === b).length - crafts.filter(c => c === a).length)[0] ?? ''
}

export interface VillageTile { village_id: string; name: string; craft: string; area: string; providers: number; image: ImageRef }

/**
 * Image of a village (human decision 2026-11-19, mockup pack 19/11): villages.cover_image_id, else the first image of
 * the village's live experiences (eligible order, then profile_media order); null when there is none.
 */
export function villageImage(seed: ExploreSeed, villageId: string): ImageRef | null {
  const village = seed.villages.find(row => row.village_id === villageId)
  const cover = village?.cover_image_id ? seed.stored_files.find(file => file.file_id === village.cover_image_id) : undefined
  const coverImage = cover?.media_type?.startsWith('image/') ? fileImage(cover) : null
  if (coverImage) return coverImage
  for (const row of eligibleRows(seed)) {
    if (row.village.village_id !== villageId) continue
    const image = experienceImage(seed, row.experience.experience_id)
    if (image) return image
  }
  return null
}

/** Village grid of 01/21: villages with an image (villageImage), most workshops first. For an agency (learning loop),
 *  the villages its preferences favour come first: a village scores its best experience's personalScore. */
export function villageTiles(seed: ExploreSeed, weights: Record<string, number> = {}): VillageTile[] {
  const score = new Map<string, number>()
  const byVillage = new Map<string, Row[]>()
  for (const row of eligibleRows(seed)) byVillage.set(row.village.village_id, [...(byVillage.get(row.village.village_id) ?? []), row])
  const tiles: VillageTile[] = []
  for (const [villageId, rows] of byVillage) {
    const village = rows[0].village
    const providers = new Map(rows.map(row => [row.provider.provider_id, row]))
    const image = villageImage(seed, villageId)
    if (!image) continue
    score.set(villageId, Math.max(0, ...rows.map(row => personalScore(rankableRow(row), weights))))
    tiles.push({ village_id: villageId, name: village.name, craft: village.editorial_craft || craftLabel(mainCraft(rows)),
      area: [village.district, village.city_province].filter(Boolean).join(', '), providers: providers.size, image })
  }
  return tiles.sort((a, b) => (score.get(b.village_id) ?? 0) - (score.get(a.village_id) ?? 0) || b.providers - a.providers || a.name.localeCompare(b.name, 'vi'))
}

const HANOI = 'Asia/Ho_Chi_Minh'
function parts(date: Date) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: HANOI, day: '2-digit', month: '2-digit' })
    .formatToParts(date).map(part => [part.type, part.value]))
  return values as Record<string, string>
}
const dayMonth = (date: Date) => { const p = parts(date); return `${p.day}/${p.month}` }
const hourMinute = (date: Date) => new Intl.DateTimeFormat('vi-VN', { timeZone: HANOI, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)

export interface HoldBanner { bookingId: string; href: string; title: string; note: string; image: ImageRef | null }

/** Banner of 21: the Agency's On hold booking still to be paid whose hold has not expired (the one expiring first). */
export function holdBanner(seed: ExploreSeed, agencyId: string, now: Date): HoldBanner | null {
  const held = (seed.bookings ?? [])
    .filter(row => row.agency_id === agencyId && row.status === 'On hold' && !row.paid_reported_at && row.hold_expires_at && new Date(row.hold_expires_at) > now)
    .sort((a, b) => a.hold_expires_at.localeCompare(b.hold_expires_at))[0]
  if (!held) return null
  const experience = seed.experiences.find(row => row.experience_id === held.experience_id)
  const until = new Date(held.hold_expires_at)
  return {
    bookingId: held.booking_id, href: `/agency/${agencyId}/bookings/${held.booking_id}`,
    title: `${experience?.name ?? 'Đặt chỗ'} · ${dayMonth(new Date(held.start_at))} · ${Number(held.group_size)} khách`,
    note: `Xưởng đang giữ chỗ đến ${hourMinute(until)}, ${dayMonth(until)}. Thanh toán để chốt lịch cho đoàn.`,
    image: experienceImage(seed, held.experience_id),
  }
}
