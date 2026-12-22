
import { formatVillageName } from '@/lib/village-name'
// UI v3 Đợt 1, screen 24 (/explore/providers/[id]; DSC122 Tour Agency, DSC123 Guest): view model of the workshop page
// (human decisions 2026-11-18 #4, #5, #9, #10). Rows of a list hide when their field is empty.
import type { CsvRow, ExploreSeed, Viewer } from './catalog'
import { eligibleRows } from './catalog'
import { calculateAvailability } from './availability'
import { cardView, listableRows, providerImages, type CardView } from './v3-home'
import { resultView, type ResultView } from './v3-search'
import { aboutParagraphs } from './v3-detail'
import { craftLabel, parseDistance, parseHighlights, parseStringList, SUITABLE_FOR, rowCraft } from './vocabulary'
import { initials } from '../../app/components/nav/nav-model'
import { uniqueImages, type ImageRef } from '../prf/media-urls'
import { WEEKDAY, computeWorkshopHighlights, workshopHours } from '@/lib/prf/workshop-highlights'
import { experienceExtraInfo, extraInfoValue, providerExtraInfo } from '@/lib/prf/extra-info'
import { effectiveFaq } from '@/lib/prf/faq'
import { workshopAutoFaq } from '@/lib/prf/faq-auto'

const STATUS: Record<string, string> = { 'On hold': 'đang chờ thanh toán', Booked: 'đã đặt', Completed: 'hoàn tất', Cancelled: 'đã huỷ' }
const HANOI_OFFSET = 7 * 3_600_000
const hanoiDate = (date: Date) => new Date(date.getTime() + HANOI_OFFSET).toISOString().slice(0, 10)
const dayMonth = (iso: string) => { const local = hanoiDate(new Date(iso)); return `${local.slice(8, 10)}/${local.slice(5, 7)}` }

function hoursOf(seed: ExploreSeed, providerId: string) {
  return workshopHours((seed.provider_operating_hours ?? []).filter(row => row.provider_id === providerId))
}

/**
 * "Giờ nhận đoàn" (human review 2026-11-19): open days only, consecutive days with the same hours grouped:
 * "Thứ 2 – Thứ 6, 08:00–17:00"; "Thứ 2, Thứ 4 – Thứ 5, 08:00–17:00"; groups with other hours follow after "; ".
 */
export function openingHoursText(rows: CsvRow[]): string {
  const windows = new Map<number, string[]>()
  for (const row of rows) windows.set(Number(row.weekday), [...(windows.get(Number(row.weekday)) ?? []), `${row.local_start.slice(0, 5)}–${row.local_end.slice(0, 5)}`])
  const byTime = new Map<string, number[]>()
  for (const day of [...windows.keys()].sort((a, b) => a - b)) {
    const time = [...windows.get(day)!].sort().join(' và ')
    byTime.set(time, [...(byTime.get(time) ?? []), day])
  }
  return [...byTime].map(([time, days]) => {
    const runs: number[][] = []
    for (const day of days) { const last = runs[runs.length - 1]; if (last && day === last[last.length - 1] + 1) last.push(day); else runs.push([day]) }
    return `${runs.map(run => run.length > 1 ? `${WEEKDAY[run[0]]} – ${WEEKDAY[run[run.length - 1]]}` : WEEKDAY[run[0]]).join(', ')}, ${time}`
  }).join('; ')
}

/** "Xưởng hợp với" shows at most this many tags, however many the workshop's experiences carry. */
export const SUITABLE_FOR_LIMIT = 6

/**
 * Tags of "Xưởng hợp với": first the ones on most of this workshop's experiences, then the ones agencies look at most
 * (Explore interaction points, explore_quality, summed over every listed experience with the tag; tag searches themselves are not
 * recorded), then vocabulary order. Without explore_quality in the snapshot the second step is skipped.
 */
export function topSuitableFor(own: CsvRow[], all: CsvRow[], quality: CsvRow[] = [], limit = SUITABLE_FOR_LIMIT): string[] {
  const points = new Map(quality.map(row => [row.experience_id, Number(row.points) || 0]))
  const sumByTag = (rows: CsvRow[], value: (row: CsvRow) => number) => {
    const totals = new Map<string, number>()
    for (const row of rows) for (const tag of new Set(parseStringList(row.suitable_for))) totals.set(tag, (totals.get(tag) ?? 0) + value(row))
    return totals
  }
  const repeats = sumByTag(own, () => 1)
  const interest = sumByTag(all, row => points.get(row.experience_id) ?? 0)
  const position = (tag: string) => { const index = SUITABLE_FOR.indexOf(tag as never); return index < 0 ? SUITABLE_FOR.length : index }
  return [...repeats.keys()]
    .sort((a, b) => repeats.get(b)! - repeats.get(a)! || (interest.get(b) ?? 0) - (interest.get(a) ?? 0) || position(a) - position(b))
    .slice(0, limit)
}

export interface ProviderView {
  id: string; initials: string; eyebrow: string; name: string; address: string; villageId: string; villageTitle: string
  images: ImageRef[]; owner: { initials: string; name: string; title: string; phone: string | null; email: string | null }
  together: { count: number; latest: string; status: string; href: string } | null
  highlights: Array<{ title: string; sub: string }>; about: Array<{ lead: string; text: string }>; suitableFor: string[]
  experiences: ResultView[]; firstExperienceId: string | null; similar: CardView[]
  info: Array<{ label: string; value: string }>; faq: Array<{ q: string; a: string }>; payments: boolean
}

export function providerView(seed: ExploreSeed, providerId: string, viewer: Viewer, now: Date, payments: boolean, query: { date: string; guests: number | null } = { date: '', guests: null }): ProviderView | null {
  const all = eligibleRows(seed)
  const own = all.filter(row => row.provider.provider_id === providerId)
  // Cards without any image (own or village) are not listed (UI v3 integration 21/11).
  const listedIds = new Set(listableRows(seed).map(row => row.experience.experience_id))
  // show_on_profile (Xưởng D2): the owner can hide an experience on this page only; Explore, village page and AI use `own`/`all`.
  const listed = own.filter(row => listedIds.has(row.experience.experience_id) && row.experience.show_on_profile !== 'false')
  const provider = seed.provider_profiles.find(row => row.provider_id === providerId)
  const version = provider && seed.provider_profile_versions.find(row => row.provider_id === providerId && row.version_no === provider.published_version_no)
  const village = provider && seed.villages.find(row => row.village_id === provider.village_id)
  if (!provider || provider.verification_status !== 'Verified' || !version || version.version_status !== 'Verified' || !village || village.is_active !== 'true') return null
  const isAgency = viewer.kind === 'agency'
  let contact: Record<string, string> = {}
  try { contact = version.contact_information ? JSON.parse(version.contact_information) : {} } catch { contact = {} }
  const owner = seed.user_accounts.find(row => row.user_id === provider.user_id)?.full_name ?? ''
  const max = own.reduce((value, row) => Math.max(value, Number(row.experience.max_participants)), 0)
  const languages = [...new Set(own.flatMap(row => parseStringList(row.experience.guide_languages)))]
  const suitableFor = topSuitableFor(own.map(row => row.experience), all.map(row => row.experience), seed.explore_quality)
  const hours = hoursOf(seed, providerId)
  const founded = Number(provider.founded_year)
  const km = parseDistance(village.distance_km)
  // H11: "Thông tin thêm" (provider_profiles.extra_info; only while it is NULL the old parking_note) and the first "Trẻ em" item of the experiences.
  const extra = providerExtraInfo(provider)
  const parking = extraInfoValue(extra, 'Đỗ xe')
  const child = own.map(row => extraInfoValue(experienceExtraInfo(row.experience), 'Trẻ em')).find(Boolean) ?? ''

  let together: ProviderView['together'] = null
  if (viewer.kind === 'agency') {
    const mine = (seed.bookings ?? []).filter(row => row.agency_id === viewer.agencyId && row.provider_id === providerId)
      .sort((a, b) => (b.created_at || b.start_at).localeCompare(a.created_at || a.start_at))
    if (mine.length) {
      const latest = mine[0], name = seed.experiences.find(row => row.experience_id === latest.experience_id)?.name ?? 'Đặt chỗ'
      together = { count: mine.length, latest: `${name} · ${dayMonth(latest.start_at)}`, status: STATUS[latest.status] ?? latest.status.toLowerCase(), href: `/agency/${viewer.agencyId}/bookings` }
    }
  }

  // provider_profiles.highlights (Xưởng D2): the owner's own 1–4 items; empty keeps the computed ones below.
  const computedHighlights = computeWorkshopHighlights({ founded, maxParticipants: max, languages, hours, year: new Date(now).getUTCFullYear() })

  const own4 = parseHighlights(provider.highlights).slice(0, 4)
  const highlights = own4.length ? own4 : computedHighlights

  const info = [
    { label: 'Địa chỉ', value: [version.location_address, km !== null ? `cách trung tâm khoảng ${km.toLocaleString('vi-VN')} km` : ''].filter(Boolean).join(' · ') },
    { label: 'Giờ nhận đoàn', value: openingHoursText((seed.provider_operating_hours ?? []).filter(row => row.provider_id === providerId)) },
    { label: 'Sức chứa', value: max > 0 ? `Tối đa ${max} khách mỗi ca, nhiều ca liên tiếp trong ngày` : '' },
    { label: 'Ngôn ngữ hướng dẫn', value: languages.join(', ') },
    ...extra,
    { label: 'Thanh toán', value: payments ? 'Mã QR, tiền vào thẳng tài khoản của xưởng' : '' },
    { label: 'Điện thoại', value: isAgency ? contact.phone_number ?? '' : '' },
    { label: 'Email', value: isAgency ? contact.business_email ?? '' : '' },
  ].filter(row => row.value)

  // H15: NULL = the generated questions (faq-auto.ts, also what the form opens with); a list = only the owner's; [] = none (section and tab hidden).
  const faq = effectiveFaq(provider.faq, workshopAutoFaq({ max, parking, child, hours, payments }))

  // Gallery (H18, 10/12, replaces the request of 21/11): only the images of the published workshop version, in the order of the
  // edit form; the experiences' images stay on their own cards and pages. No image at all hides the block.
  const images = uniqueImages(providerImages(seed, providerId, version.version_no))

  const craft = rowCraft(version.craft_type, village, version.craft_name)
  const otherVillages = all.filter(row => row.village.village_id !== village.village_id && row.version.craft_type === version.craft_type)
  return {
    id: providerId, initials: initials(version.business_name), eyebrow: [craft, formatVillageName(village.name)].filter(Boolean).join(' · ').toUpperCase(),
    name: version.business_name, address: [village.name, village.district, village.city_province].filter(Boolean).join(', '), villageId: village.village_id, villageTitle: `Làng ${village.name}`,
    images,
    owner: { initials: initials(owner || version.business_name), name: owner, title: 'Chủ xưởng', phone: isAgency ? contact.phone_number || null : null, email: isAgency ? contact.business_email || null : null },
    together, highlights, about: aboutParagraphs(version.description ?? ''), suitableFor,
    experiences: listed.map(row => resultView(seed, row, query, isAgency)), firstExperienceId: own[0]?.experience.experience_id ?? null,
    similar: otherVillages.slice(0, 3).map(row => cardView(seed, row, [])), info, faq, payments,
  }
}

/** Selected-day panel of "Lịch trống": one label and one sentence per state (human review 2026-11-19). */
export const DAY_STATUS = {
  free: { label: 'Còn trống', note: 'Xưởng còn nhận một đoàn trong ngày này.' },
  hold: { label: 'Có đoàn giữ chỗ', note: 'Một đoàn đang giữ chỗ ngày này. Bạn có thể chọn ngày khác.' },
  busy: { label: 'Đã có đoàn', note: 'Xưởng đã nhận đoàn ngày này. Bạn có thể chọn ngày khác.' },
  off: { label: 'Xưởng nghỉ', note: 'Xưởng nghỉ ngày này. Bạn có thể chọn ngày khác.' },
  past: { label: 'Ngày đã qua', note: 'Ngày này đã qua. Bạn có thể chọn ngày khác.' },
} as const

export interface CalendarDay { day: number; date: string; state: 'past' | 'free' | 'hold' | 'busy' | 'off'; hours: string }
export interface MonthCalendar { month: string; title: string; leading: number; days: CalendarDay[]; prev: string; next: string }

/** Month grid (Monday first) of the workshop calendar: past, free, held, booked or closed day. */
export function monthCalendar(seed: Pick<ExploreSeed, 'provider_operating_hours' | 'bookings'>, providerId: string, month: string, now: Date): MonthCalendar {
  const [year, mon] = month.split('-').map(Number)
  const first = `${month}-01`
  const count = new Date(Date.UTC(year, mon, 0)).getUTCDate()
  const last = `${month}-${String(count).padStart(2, '0')}`
  const result = calculateAvailability(providerId, seed.provider_operating_hours ?? [], seed.bookings ?? [], { from: first, to: last })
  const today = hanoiDate(now)
  const leading = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7
  const shift = (offset: number) => { const d = new Date(Date.UTC(year, mon - 1 + offset, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}` }
  const days: CalendarDay[] = []
  for (let day = 1; day <= count; day++) {
    const date = `${month}-${String(day).padStart(2, '0')}`
    const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7 + 1
    const open = result.operating_hours.find(row => row.weekday === weekday)
    const free = result.available_slots.find(slot => slot.start_at.startsWith(date))
    const blocks = result.blocked_slots.filter(block => block.start_at.startsWith(date))
    const state: CalendarDay['state'] = date < today ? 'past' : free ? 'free' : !open ? 'off' : blocks.some(block => block.status === 'On hold') ? 'hold' : 'busy'
    days.push({ day, date, state, hours: open ? `${open.local_start.slice(0, 5)} – ${open.local_end.slice(0, 5)}` : '' })
  }
  return { month, title: `Tháng ${mon}/${year}`, leading, days, prev: shift(-1), next: shift(1) }
}

const addMonths = (month: string, offset: number) => { const [y, m] = month.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + offset, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}` }

/** Preselected day of "Lịch trống": the search date when it is free, else the nearest free day from today (within
 *  6 months); '' when there is none. */
export function defaultCalendarDay(seed: Pick<ExploreSeed, 'provider_operating_hours' | 'bookings'>, providerId: string, searchDate: string, now: Date): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(searchDate)) {
    const day = monthCalendar(seed, providerId, searchDate.slice(0, 7), now).days.find(item => item.date === searchDate)
    if (day?.state === 'free') return searchDate
  }
  const today = hanoiDate(now)
  for (let offset = 0; offset < 6; offset++) {
    const free = monthCalendar(seed, providerId, addMonths(today.slice(0, 7), offset), now).days.find(item => item.state === 'free' && item.date >= today)
    if (free) return free.date
  }
  return ''
}

export type { CsvRow }

/** H18 B2: a later version of the workshop profile is waiting for UBND (the public page keeps showing the published one). */
export function pendingRevision(seed: ExploreSeed, providerId: string): boolean {
  const provider = seed.provider_profiles.find(row => row.provider_id === providerId)
  if (!provider) return false
  return seed.provider_profile_versions.some(row => row.provider_id === providerId && row.version_no !== provider.published_version_no && row.version_status === 'Pending Verification')
}
