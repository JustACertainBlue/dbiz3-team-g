
import { formatVillageName } from '@/lib/village-name'
// UI v3 Đợt 1, screens 04 (Tour Agency) and 23 (Guest) on /explore/experiences/[id]: view model of the detail page
// (human decisions 2026-11-18 #3, #4, #5, #9; deviations in docs/build/ui-v3-spec-deviations.md). Rows of a list
// hide when their field is empty; blocks follow the mockup.
import type { CsvRow, ExploreSeed, Viewer } from './catalog'
import { eligibleRows } from './catalog'
import { calculateAvailability } from './availability'
import { durationLabel, experienceImages, placeLine } from './v3-home'
import { availabilityOn, priceFor, type PriceView } from './v3-search'
import { craftLabel, parseDistance, parseHighlights, parseInclusions, parseSlots, parseStringList, type Highlight, rowCraft } from './vocabulary'
import { initials } from '../../app/components/nav/nav-model'
import { experienceExtraInfo, extraInfoValue, providerExtraInfo } from '../prf/extra-info'
import { effectiveFaq } from '../prf/faq'
import { experienceAutoFaq } from '../prf/faq-auto'
import { uniqueImages, type ImageRef } from '../prf/media-urls'
import { openingHoursText } from './v3-provider'

import { HOLD_CUTOFF_HOURS, HOLD_HOURS, slotTiming } from '../provider/hold-hours'
export { HOLD_HOURS }
const WEEKDAY = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật']
const WEEKDAY_LONG = ['', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật']
const isoWeekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7 + 1
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const lines = (value: string) => value.split(/\n+/).map(item => item.trim()).filter(Boolean)

/** Description paragraphs (split on blank lines); a short "Title:" start is shown in bold, as in the mockup. */
export function aboutParagraphs(description: string): Array<{ lead: string; text: string }> {
  return description.split(/\n\s*\n/).map(item => item.trim()).filter(Boolean).map(paragraph => {
    const colon = paragraph.indexOf(':')
    return colon > 0 && colon <= 40 ? { lead: paragraph.slice(0, colon + 1), text: paragraph.slice(colon + 1) } : { lead: '', text: paragraph }
  })
}

export interface CancelRow { when: string; what: string; short: string }
/** experiences.cancellation_policy rules {threshold_hours, fee_percentage} as refund rows. */
export function cancellationRows(policy: string): CancelRow[] {
  let data: unknown
  try { data = policy ? JSON.parse(policy) : null } catch { return [] }
  const rules = data && typeof data === 'object' && Array.isArray((data as { rules?: unknown }).rules) ? (data as { rules: Array<{ threshold_hours: number; fee_percentage: number }> }).rules : []
  return [...rules].sort((a, b) => b.threshold_hours - a.threshold_hours).map(rule => {
    const refund = Math.max(0, 100 - Number(rule.fee_percentage))
    return { when: `Báo huỷ trước ${rule.threshold_hours} giờ`, what: `Hoàn ${refund}% số tiền đã trả.`, short: `Huỷ trước ${rule.threshold_hours} giờ: hoàn ${refund}% số tiền` }
  })
}

/** soon (H28, only when slotRows is given `nowMs`): the slot starts within 24 h, so no request can be sent for it. */
export interface SlotRow { id: string; label: string; time: string; minutes: number; fit: string; free: boolean; soon?: boolean }
/**
 * Fixed slots of that weekday that are free on the date (experience_slots × availability.ts), earliest first.
 * With `nowMs` (H28): slots that have started are left out and slots starting within 24 h get soon = true.
 */
export function slotRows(seed: ExploreSeed, slotData: CsvRow[], experienceId: string, date: string, guests: number | null, nowMs?: number): SlotRow[] {
  const experience = seed.experiences.find(row => row.experience_id === experienceId)
  if (!experience || !date) return []
  const weekday = isoWeekday(date)
  const free = calculateAvailability(experience.provider_id, seed.provider_operating_hours ?? [], seed.bookings ?? [], { from: date, to: date }).available_slots
  const max = Number(experience.max_participants)
  const rows = parseSlots(slotData.filter(row => row.experience_id === experienceId)).filter(slot => slot.weekdays.includes(weekday))
    .map((slot, index) => ({ id: `${slot.label}-${index}`, label: slot.label, time: `${slot.start} – ${slot.end}`, minutes: Number(experience.duration_minutes),
      fit: !guests ? '' : guests <= max ? `Vừa cho đoàn ${guests} khách trong một ca` : `Đoàn ${guests} khách cần chia thành nhiều ca`,
      free: free.some(range => range.start_at.slice(11, 16) <= slot.start && range.end_at.slice(11, 16) >= slot.end) }))
    .filter(slot => slot.free)
  if (nowMs === undefined) return rows
  return rows.flatMap(row => {
    const timing = slotTiming(nowMs, Date.parse(`${date}T${row.time.slice(0, 5)}:00+07:00`))
    return timing === 'started' ? [] : [{ ...row, soon: timing === 'soon' }]
  })
}

/** "Thứ Tư đã có đoàn giữ chỗ, Thứ Năm đã kín lịch. Xưởng nghỉ Thứ Bảy và Chủ nhật." for the week of the date. */
export function weekNote(seed: ExploreSeed, providerId: string, date: string): string {
  const monday = addDays(date, 1 - isoWeekday(date))
  const busy: string[] = [], closed: string[] = []
  for (let i = 0; i < 7; i++) {
    const day = addDays(monday, i)
    const state = availabilityOn(seed, providerId, day)
    if (state.ok) continue
    const name = WEEKDAY_LONG[isoWeekday(day)]
    if (state.text.includes('xưởng nghỉ')) closed.push(name)
    else busy.push(`${name} ${state.text.includes('giữ chỗ') ? 'đã có đoàn giữ chỗ' : 'đã kín lịch'}`)
  }
  const parts = [busy.join(', '), closed.length ? `Xưởng nghỉ ${closed.length > 1 ? `${closed.slice(0, -1).join(', ')} và ${closed[closed.length - 1]}` : closed[0]}` : '']
  return parts.filter(Boolean).map(part => `${part.charAt(0).toUpperCase()}${part.slice(1)}.`).join(' ')
}

function openingLine(seed: ExploreSeed, providerId: string): string {
  const hours = (seed.provider_operating_hours ?? []).filter(row => row.provider_id === providerId).map(row => ({ day: Number(row.weekday), start: row.local_start.slice(0, 5), end: row.local_end.slice(0, 5) }))
  if (!hours.length) return ''
  const days = [...new Set(hours.map(row => row.day))].sort((a, b) => a - b)
  const contiguous = days.every((day, index) => index === 0 || day === days[index - 1] + 1)
  const range = contiguous && days.length > 1 ? `${WEEKDAY[days[0]]} đến ${WEEKDAY[days[days.length - 1]]}` : days.map(day => WEEKDAY[day]).join(', ')
  return `Nhận đoàn ${range}, từ ${hours[0].start} đến ${hours[0].end}`
}

export interface InfoGroup { title: string; items: string[]; note?: string }
/**
 * H20 "Thông tin & liên hệ" row. "Xưởng tổ chức" carries the workshop name in `value` (drawn as a link) and the artisans in
 * `note`. Phone and e-mail: `locked` for a viewer who is not a Tour Agency, whose `value` is then always '' (never sent).
 */
export interface InfoRow { label: string; value: string; note?: string; locked?: boolean }

function artisanNames(raw: string | undefined): string[] {
  const value = (raw ?? '').trim()
  if (!value) return []
  try { const parsed = JSON.parse(value); if (Array.isArray(parsed)) return parsed.map(item => String(item).trim()).filter(Boolean) } catch { /* plain text */ }
  return [value]
}
export interface DetailView {
  id: string; providerId: string; villageId: string; villageName: string; name: string; eyebrow: string; providerLine: string; priceFrom: number
  images: ImageRef[]; owner: { initials: string; name: string; title: string; phone: string | null }
  highlights: Highlight[]; maxGuests: number; durationText: string
  group: { guests: number | null; dateText: string; perGuest: string[]; guide: boolean; cancel: string; price: PriceView }
  about: Array<{ lead: string; text: string }>; suitableFor: string[]; halfDay: { lines: string[]; extras: string[] } | null
  /** The "Hoàn hảo cho…" box: title = experiences.group_note (trimmed); null when the note is blank. */
  perfect: { title: string; lines: string[]; extras: string[] } | null
  includes: InfoGroup[]; policies: Array<{ title: string; rows: Array<{ when?: string; what: string }> }>
  faq: Array<{ q: string; a: string }>; payments: boolean
  /** H20 block "Thông tin & liên hệ" (design 12/12, screen 12): empty rows are left out. */
  info: InfoRow[]
}

export function detailView(seed: ExploreSeed, id: string, viewer: Viewer, query: { date: string; guests: number | null }, slotData: CsvRow[], payments: boolean): DetailView | null {
  const row = eligibleRows(seed).find(item => item.experience.experience_id === id)
  if (!row) return null
  const { experience, version, village, provider } = row
  const isAgency = viewer.kind === 'agency'
  const inclusions = parseInclusions(experience.inclusions)
  const owner = seed.user_accounts.find(account => account.user_id === provider.user_id)?.full_name ?? ''
  let contact: Record<string, string> = {}
  try { contact = version.contact_information ? JSON.parse(version.contact_information) : {} } catch { contact = {} }
  const minutes = Number(experience.duration_minutes), max = Number(experience.max_participants), notice = Number(experience.notice_period_hours)
  const cancel = cancellationRows(experience.cancellation_policy ?? '')
  const suitableFor = parseStringList(experience.suitable_for)
  const opening = openingLine(seed, provider.provider_id)
  const groupNote = (experience.group_note ?? '').trim()
  const perfectBody = {
    lines: [`${durationLabel(minutes)} tại xưởng, đoàn vẫn kịp ghép thêm một điểm tham quan`, ...(opening ? [opening] : [])],
    extras: [...(inclusions?.take_home ? ['Sản phẩm mang về cho từng khách'] : []), ...(inclusions?.included ?? [])].slice(0, 2),
  }
  const km = parseDistance(village.distance_km)
  const craft = rowCraft(version.craft_type, village, version.craft_name)
  const dateText = query.date ? `${WEEKDAY_LONG[isoWeekday(query.date)]} ${query.date.slice(8, 10)}/${query.date.slice(5, 7)}` : ''

  const includes: InfoGroup[] = [
    { title: 'Đã gồm trong giá', items: inclusions?.included ?? [] },
    { title: 'Sản phẩm mang về', items: inclusions?.take_home ? ['Mỗi khách một sản phẩm tự làm'] : [] },
    { title: 'Lưu ý cho đoàn', items: lines(inclusions?.notes.luu_y ?? '') },
    { title: 'Ngôn ngữ hướng dẫn', items: parseStringList(experience.guide_languages) },
    { title: 'Thời lượng & số khách', items: [`${durationLabel(minutes)} mỗi ca`, `Tối đa ${max} khách mỗi ca`, ...(experience.notice_period_hours !== '' && Number.isFinite(notice) ? [`Đặt trước ít nhất ${notice} giờ`] : [])] },
    { title: 'Trong buổi trải nghiệm', items: lines(inclusions?.notes.trong_buoi ?? '') },
    { title: 'Chụp ảnh, quay phim', items: [], note: inclusions?.notes.chup_anh ?? '' },
    { title: 'An toàn', items: lines(inclusions?.notes.an_toan ?? '') },
  ].filter(group => group.items.length || group.note)

  const policies: DetailView['policies'] = [
    ...(experience.notice_period_hours !== '' && Number.isFinite(notice) ? [{ title: 'Đặt trước', rows: [{ what: `Gửi yêu cầu ít nhất ${notice} giờ trước giờ đoàn đến.` }] }] : []),
    { title: 'Giữ chỗ', rows: [{ what: `Sau khi thống nhất, xưởng giữ chỗ cho đoàn tối đa ${HOLD_HOURS} giờ, chậm nhất đến ${HOLD_CUTOFF_HOURS} giờ trước giờ trải nghiệm. Thanh toán trong thời gian này để chắc chắn có lịch.` }] },
    ...(cancel.length ? [{ title: 'Huỷ đặt chỗ', rows: [...cancel.map(row => ({ when: row.when, what: row.what })),
      ...(payments ? [{ when: 'Báo huỷ muộn hơn', what: 'Không được hoàn tiền.' }, { when: 'Xưởng huỷ', what: 'Hoàn đủ 100%, xưởng hoàn tiền lại cho bạn.' }] : [])] }] : []),
    { title: 'Số khách', rows: [{ what: `Tối đa ${max} khách mỗi ca. Đoàn đông hơn có thể chia thành nhiều ca liên tiếp.` }] },
    // H11 "Thông tin thêm": one block per item, named after it (only while extra_info is NULL the old child_policy is the "Trẻ em" block).
    ...experienceExtraInfo(experience).map(item => ({ title: item.label, rows: [{ what: item.value }] })),
    ...(payments ? [{ title: 'Hình thức thanh toán', rows: [{ what: 'Tiền vào thẳng tài khoản của xưởng, xưởng xác nhận đặt chỗ sau khi nhận tiền.' }] }] : []),
  ]

  // H15: NULL = the generated questions (faq-auto.ts, also what the form opens with); a list = only the owner's; [] = none (section and tab hidden).
  const faq = effectiveFaq(experience.faq, experienceAutoFaq({ max, km, parking: extraInfoValue(providerExtraInfo(provider), 'Đỗ xe'), payments }))

  // H20: same sources as the workshop page (contact_information of the published version, opening hours), plus the
  // experience's own address, duration, capacity and languages. A guest never receives the phone number or the e-mail.
  const artisans = artisanNames(version.artisan_names)
  const contactRow = (label: string, raw: string | undefined): InfoRow[] => !raw ? [] : [isAgency ? { label, value: raw, locked: false } : { label, value: '', locked: true }]
  const info: InfoRow[] = [
    { label: 'Địa điểm tổ chức', value: [experience.experience_location_address || version.location_address, km !== null ? `cách trung tâm khoảng ${km.toLocaleString('vi-VN')} km` : ''].filter(Boolean).join(' · ') },
    { label: 'Xưởng tổ chức', value: version.business_name, note: artisans.length ? `nghệ nhân ${artisans.join(', ')}` : '' },
    { label: 'Giờ nhận đoàn', value: openingHoursText((seed.provider_operating_hours ?? []).filter(item => item.provider_id === provider.provider_id)) },
    { label: 'Thời lượng mỗi ca', value: minutes > 0 ? durationLabel(minutes) : '' },
    { label: 'Sức chứa', value: max > 0 ? `Tối đa ${max} khách mỗi ca` : '' },
    { label: 'Ngôn ngữ hướng dẫn', value: parseStringList(experience.guide_languages).join(', ') },
    { label: 'Thanh toán', value: payments ? 'Mã QR, tiền vào thẳng tài khoản của xưởng' : '' },
  ].filter(row => row.value)
  info.push(...contactRow('Điện thoại', contact.phone_number), ...contactRow('Email', contact.business_email))

  return {
    id, providerId: provider.provider_id, villageId: village.village_id, villageName: village.name, name: experience.name,
    eyebrow: [craft, formatVillageName(village.name)].filter(Boolean).join(' · ').toUpperCase(),
    providerLine: `${version.business_name} · ${placeLine(village)}`, priceFrom: Number(experience.price_per_person),
    images: uniqueImages(experienceImages(seed, id)), // H18: only this experience's images, exactly what its edit form shows
    owner: { initials: initials(owner || version.business_name), name: owner, title: `Chủ ${version.business_name}`, phone: isAgency ? contact.phone_number || null : null },
    highlights: parseHighlights(experience.highlights).slice(0, 4), maxGuests: max, durationText: durationLabel(minutes),
    group: { guests: query.guests, dateText, perGuest: inclusions?.per_guest ?? [], guide: Boolean(inclusions?.included.length), cancel: cancel[0]?.short ?? '',
      price: priceFor(seed, experience, query.guests, isAgency) },
    about: aboutParagraphs(experience.description ?? ''), suitableFor,
    halfDay: suitableFor.includes('Tour nửa ngày') ? perfectBody : null,
    perfect: groupNote ? { title: groupNote, ...perfectBody } : null,
    includes, policies, faq, payments, info,
  }
}
