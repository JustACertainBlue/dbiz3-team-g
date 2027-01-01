// Pure helpers for screen AIT121: turn API responses into what the conversation shows.
// No fabricated results on failure (FR-003, BR-017, #27); Quote/Chat open COM048 on success (#31).
import type { ResultView } from '@/lib/explore/v3-search'
import { TourPreferenceProfileSchema, type TourPreferenceProfile } from '@/lib/matching/types'
import type { Tour } from '@/lib/ait/tour-choice'
import { SOON_DAY_NOTE } from '@/lib/matching/soon-day'

export { allocateCraftQuotas } from '@/lib/matching/craft-quota'

export const AI_FAILURE_TEXT = 'AI đang gặp sự cố tạm thời nên chưa xử lý được yêu cầu. Cuộc trò chuyện của bạn đã được lưu.'
export const HANDOFF_FAILURE_TEXT = 'Chưa hoàn tất được yêu cầu. Chưa có gì được tạo.'

export type ApiResult = { networkError: true } | { ok: boolean; status: number; body: any }

export interface CraftProfileView { craft: string; label: string; profile: unknown }

export function combineCraftProfiles(profiles: CraftProfileView[]): TourPreferenceProfile | undefined {
  const first = profiles[0]?.profile
  if (!first || typeof first !== 'object' || Array.isArray(first)) return undefined
  const parsed = TourPreferenceProfileSchema.safeParse(first)
  if (!parsed.success) return undefined
  const base = parsed.data
  const attributes = base.matching_attributes
  const sharedAttributes = attributes.filter(attribute =>
    !attribute || typeof attribute !== 'object' || attribute.type !== 'craft_preference',
  )
  const crafts = [...new Set(profiles.map(item => item.craft).filter(Boolean))]
  return {
    ...base,
    matching_attributes: [
      ...sharedAttributes,
      ...crafts.map(value => ({ type: 'craft_preference', value })),
    ],
  }
}

export type MessageOutcome =
  | { kind: 'clarify'; followUpText?: string; reply?: string; weather?: string }
  | { kind: 'match'; profile: unknown; profiles?: CraftProfileView[]; followUpText?: string; reply?: string; weather?: string }
  | { kind: 'failure'; text: string; retry: 'reanalyze' | 'resend' }
  | { kind: 'answer'; text: string; tour?: Tour }

export type HandoffOutcome =
  | { kind: 'success'; navigateTo: string }
  | { kind: 'failure'; text: string; retry: true }

const AI_FAILURE: MessageOutcome = { kind: 'failure', text: AI_FAILURE_TEXT, retry: 'reanalyze' }

export function messageOutcome(result: ApiResult): MessageOutcome {
  // #36: a network error means the message never reached the server, so Retry resends it;
  // any server response means it was stored, so Retry re-analyzes (#33).
  if ('networkError' in result) return { kind: 'failure', text: AI_FAILURE_TEXT, retry: 'resend' }
  if (!result.ok) {
    // The language-model route says in its own words that the service is unavailable.
    const userMessage = typeof result.body?.user_message === 'string' ? result.body.user_message : null
    if (userMessage && result.status === 503) return { kind: 'failure', text: userMessage, retry: 'reanalyze' }
    // 400 / 429: the message was refused before it was stored, so Retry sends it again.
    if (userMessage && (result.status === 429 || result.status === 400)) return { kind: 'failure', text: userMessage, retry: 'resend' }
    return AI_FAILURE
  }
  const extraction = result.body?.extraction
  if (!extraction || extraction.processing_status === 'Temporary AI Failure') return AI_FAILURE
  // Any non-matching turn (platform guidance, out of scope, sensitive/unavailable) is answered in
  // the conversation without running matching, showing cards, or asking follow-ups.
  if (
    (extraction.intent === 'platform_guidance'
      || extraction.intent === 'out_of_scope'
      || extraction.intent === 'sensitive_or_unavailable')
    && typeof extraction.conversational_reply === 'string'
    && extraction.conversational_reply
  ) {
    const tour = Array.isArray(extraction.tour?.stops) && extraction.tour.stops.length ? { tour: extraction.tour as Tour } : {}
    return { kind: 'answer', text: extraction.conversational_reply, ...tour }
  }
  const followUpText = typeof extraction.follow_up_text === 'string' ? extraction.follow_up_text : ''
  const weather = typeof extraction.weather === 'string' && extraction.weather ? { weather: extraction.weather } : {}
  const profile = result.body.tour_preference_profile
  if (!profile && !extraction.is_complete) {
    if (!followUpText && !(typeof extraction.conversational_reply === 'string' && extraction.conversational_reply)) return AI_FAILURE
    return {
      kind: 'clarify',
      ...weather,
      ...(followUpText ? { followUpText } : {}),
      ...(typeof extraction.conversational_reply === 'string' && extraction.conversational_reply
        ? { reply: extraction.conversational_reply }
        : {}),
    }
  }
  if (!profile) return AI_FAILURE
  const profiles: CraftProfileView[] = Array.isArray(result.body.tour_preference_profiles) ? result.body.tour_preference_profiles : []
  return {
    kind: 'match',
    profile,
    ...weather,
    ...(profiles.length > 1 ? { profiles } : {}),
    ...(followUpText ? { followUpText } : {}),
    ...(typeof extraction.conversational_reply === 'string' && extraction.conversational_reply ? { reply: extraction.conversational_reply } : {}),
  }
}

export function handoffOutcome(result: ApiResult): HandoffOutcome {
  const chatId = 'networkError' in result || !result.ok ? undefined : result.body?.chat_session_id
  if (!chatId) return { kind: 'failure', text: HANDOFF_FAILURE_TEXT, retry: true }
  return { kind: 'success', navigateTo: `/messages?chat_session_id=${encodeURIComponent(chatId)}` }
}

export interface RecommendationView {
  bookingContext?: { date?: string; guests?: number }
  experience_id: string; provider_id: string; experience_name: string; provider_name: string; village_name: string
  rank: number; match_score: number; price_per_person: number; max_participants: number; explanation: string
  craft_label?: string; craft_preference?: string; group_size?: number
  /** Why it fits, from the customer's criteria; shown until the model reason arrives. */
  fit_reason?: string
  /** H29: the wanted day only has slots within 24 h (SOON_DAY_NOTE) */
  date_note?: string
  card?: ResultView | null // screen 22: card data of screen 02 added by /api/ait/matching
}

const recommendationView = (m: any): RecommendationView => ({
  experience_id: m.experience_id, provider_id: m.provider_id, experience_name: m.experience_name || m.name,
  provider_name: m.provider_name, village_name: m.village_name, rank: m.rank, match_score: m.match_score,
  price_per_person: m.price_per_person, max_participants: m.max_participants, explanation: m.explanation,
  ...(typeof m.craft_label === 'string' ? { craft_label: m.craft_label } : {}),
  ...(typeof m.craft_preference === 'string' ? { craft_preference: m.craft_preference } : {}),
  ...(typeof m.group_size === 'number' ? { group_size: m.group_size } : {}),
  ...(typeof m.fit_reason === 'string' && m.fit_reason ? { fit_reason: m.fit_reason } : {}),
  ...(typeof m.date_note === 'string' && m.date_note ? { date_note: m.date_note } : {}),
  ...(m.card ? { card: m.card as ResultView } : {}),
})

export function groupRecommendationsByCraft(items: RecommendationView[]): RecommendationView[] {
  const groups = new Map<string, RecommendationView[]>()
  for (const item of items) {
    const craft = item.craft_label?.trim() || 'Trải nghiệm'
    groups.set(craft, [...(groups.get(craft) ?? []), { ...item, craft_label: craft }])
  }
  return [...groups.values()].flat()
}

/** FR-008 (#188): the Top 5 and up to 5 additional suggestions, both shown with the same card. */
export function matchResultsView(body: any): { top: RecommendationView[]; additional: RecommendationView[] } {
  return {
    top: (body?.top_matches ?? []).map(recommendationView),
    additional: (body?.additional_suggestions ?? []).slice(0, 5).map(recommendationView),
  }
}

const CRITERION_LABELS: Record<string, string> = { Budget: 'Ngân sách', Dates: 'Ngày', Date: 'Ngày', Distance: 'Khoảng cách', 'Group size': 'Số khách' }
// Relaxation values come from the server in English; shown in Vietnamese here (view layer).
const VALUE_TEXT: Record<string, string> = {
  'Expand radius by 15km to include outer craft villages': 'Mở rộng bán kính thêm 15 km để gồm các làng nghề vùng ven',
  'Consider flexible dates (+/- 2 days)': 'Có thể linh hoạt ngày đi (± 2 ngày)',
}

const labelList = (labels: unknown): string[] =>
  Array.isArray(labels) ? labels.filter((label): label is string => typeof label === 'string' && label.trim() !== '').map(label => label.trim()) : []

const joinVi = (items: string[]): string =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} và ${items[items.length - 1]}`

/**
 * Short, natural sentences about the matching result that the assistant adds after its intro.
 * They describe the result for the Agency in plain words; internal terms (quota, thẻ, lấp) never appear.
 * When the Agency asked about one selected experience, count-related notes are left out: they did not ask for a list.
 */
export function matchingNotices(
  body: any,
  topMatches: Array<Pick<RecommendationView, 'craft_label'>> = [],
  options: { selectedExperience?: boolean } = {},
): string[] {
  const notices: string[] = []
  const missing = labelList(body?.missing_crafts)
  if (missing.length > 0) {
    notices.push(`Hiện chưa có xưởng nào cho nghề ${joinVi(missing)} phù hợp với yêu cầu của đoàn.`)
  }
  if (!options.selectedExperience) {
    const shortfalls = labelList(body?.craft_shortfalls).filter(label => !missing.includes(label))
    if (shortfalls.length === 1) {
      const count = topMatches.filter(item => item.craft_label?.trim() === shortfalls[0]).length
      notices.push(count > 0
        ? `Với nghề ${shortfalls[0]}, hiện có ${count} lựa chọn phù hợp và mình đã đưa hết lên đây.`
        : `Với nghề ${shortfalls[0]}, hiện chưa có nhiều lựa chọn phù hợp.`)
    } else if (shortfalls.length > 1) {
      notices.push(`Các nghề ${joinVi(shortfalls)} hiện có ít lựa chọn phù hợp, mình đã đưa hết những gì có lên đây.`)
    }
  }
  if (body?.expanded_by_nearest) {
    notices.push('Vì bạn ưu tiên gần nhất, mình gợi ý thêm vài xưởng nghề khác ở gần; khoảng cách có ghi trong từng gợi ý.')
  }
  if (body?.same_day_combination === 'conflict') {
    notices.push('Lịch của ngày bạn chọn không cho phép ghép các nghề này trong cùng một ngày.')
  } else if (body?.same_day_combination === 'soon') {
    notices.push(SOON_DAY_NOTE)
  } else if (body?.same_day_combination === 'unconfirmed') {
    notices.push('Mình chưa xác nhận được lịch để ghép các nghề này trong cùng một ngày, bạn nên hỏi lại xưởng trước khi chốt.')
  }
  notices.push(...dateNotices(body))
  const over = Array.isArray(body?.over_budget) ? body.over_budget : []
  for (const item of over) {
    const name = [item?.experience_name, item?.provider_name].filter(Boolean).join(' – ')
    const amount = Number(item?.over_by)
    if (name && Number.isFinite(amount) && amount > 0) {
      notices.push(`${name} vượt ngân sách khoảng ${amount.toLocaleString('vi-VN')} ₫/người, mình vẫn đưa vào để bạn cân nhắc.`)
    }
  }
  return notices
}

const viDay = (iso: unknown): string => {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return ''
  const [, month, day] = iso.split('-')
  return `${Number(day)}/${Number(month)}`
}

const placeNames = (items: unknown): string[] => (Array.isArray(items) ? items : [])
  .map((item: any) => String(item?.village_name || item?.experience_name || '').trim())
  .filter((name, index, all) => name && all.indexOf(name) === index)

/** Sentences about the wanted date: workshops hidden because the day is full (with the nearest free day), shown ones
 * another group is holding, and shown ones with no opening hours that weekday. */
export function dateNotices(body: any): string[] {
  const date = viDay(body?.wanted_date)
  if (!date) return []
  const notices: string[] = []
  const full = Array.isArray(body?.date_unavailable) ? body.date_unavailable : []
  if (full.length > 0) {
    const names = placeNames(full)
    const next = full.map((item: any) => viDay(item?.next_open)).filter(Boolean).sort((a: string, b: string) => {
      const [da, ma] = a.split('/').map(Number), [db, mb] = b.split('/').map(Number)
      return ma - mb || da - db
    })[0]
    const count = Number(body?.date_unavailable_count) || full.length
    const who = names.length ? ` (${joinVi(names)}${count > names.length ? '…' : ''})` : ''
    notices.push(`${count} xưởng phù hợp${who} đã kín lịch ngày ${date} nên mình chưa đưa vào${next ? `; ngày trống gần nhất là ${next}` : ''}.`)
  }
  const held = placeNames(body?.date_held)
  if (held.length > 0) {
    notices.push(`Ngày ${date} ở ${joinVi(held)} đang có đoàn khác giữ chỗ; nếu họ không xác nhận thì chỗ sẽ trống lại, bạn nên hỏi xưởng trước khi chốt.`)
  }
  const closed = placeNames(body?.date_closed)
  if (closed.length > 0) {
    notices.push(`${joinVi(closed)} chưa đăng giờ mở cửa cho ngày ${date}, bạn nên hỏi xưởng trước khi chốt.`)
  }
  return notices
}

/** Options the Agency can tap under a no-match reply (another craft, or a village it left out); at most four, each sent
 * as if typed (TC-UI-32). Anything malformed is dropped. */
export type NextOptionView = { label: string; message: string }
export function nextOptionsView(body: any): NextOptionView[] {
  const items = Array.isArray(body?.next_options) ? body.next_options : []
  return items
    .filter((item: any) => typeof item?.label === 'string' && item.label.trim() && typeof item?.message === 'string' && item.message.trim())
    .slice(0, 4)
    .map((item: any) => ({ label: item.label.trim(), message: item.message.trim() }))
}

export function noMatchView(body: any): { prompt: string; lines: string[] } {
  const relaxation = body?.relaxation_suggestions ?? {}
  const lines = (relaxation.relaxation_suggestions ?? []).map((s: { criterion: string; suggested_value: string | number }) =>
    s.criterion === 'Budget' && typeof s.suggested_value === 'number'
      ? `Ngân sách: ${s.suggested_value.toLocaleString('vi-VN')} ₫/khách`
      : `${CRITERION_LABELS[s.criterion] ?? s.criterion}: ${typeof s.suggested_value === 'string' ? VALUE_TEXT[s.suggested_value] ?? s.suggested_value : s.suggested_value}`)
  return { prompt: relaxation.conversation_prompt ?? '', lines }
}

export function noMatchText(body: any, fallbackPrompt = ''): string {
  const base = noMatchView(body).prompt || fallbackPrompt
  const availableCraftsText = typeof body?.available_crafts_text === 'string' ? body.available_crafts_text.trim() : ''
  return [base, availableCraftsText].filter(Boolean).join(' ')
}

// #156: show the date the assistant understood, so the Agency can correct it with a new message
// (a later message replaces it, FR-009 / BR-008).
const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']

function isoParts(date: unknown): { weekday: string; d: string; m: string; y: number } | null {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const [y, m, d] = date.split('-').map(Number)
  return { weekday: WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()], d: String(d).padStart(2, '0'), m: String(m).padStart(2, '0'), y }
}

export function understoodDateLine(body: any): string | null {
  // Only when this turn set or changed the date; repeating it every turn reads like boilerplate.
  const changed = body?.extraction?.changed_slots
  if (Array.isArray(changed) && !changed.includes('date')) return null
  const parts = isoParts(body?.extraction?.tour_context?.target_date_or_range?.start_date)
  if (!parts) return null
  return `AI hiểu ngày đi là ${parts.weekday} ${parts.d}/${parts.m}/${parts.y}. Nếu chưa đúng, bạn có thể gửi lại ngày mong muốn.`
}

/** The reason_job_id of a matching response whose reasons come in a second request, if any. */
export function pendingReasonJob(body: any): string | undefined {
  return body?.reasons_pending === true && typeof body.reason_job_id === 'string' ? body.reason_job_id : undefined
}

/**
 * Puts the reasons that arrived after the cards onto those cards. A card already carrying the "closest" distance note
 * keeps it after the reason, unless the reason already gives a distance. Cards without a reason stay as they are.
 */
export function withArrivedReasons<T extends { experience_id: string; explanation?: string }>(items: readonly T[] | undefined, reasons: Record<string, unknown>): T[] | undefined {
  if (!items) return items
  return items.map(item => {
    const reason = reasons[item.experience_id]
    if (typeof reason !== 'string' || !reason.trim()) return item
    // The model reason replaces the instant requirement reason; only the distance note (asked "gần nhất") is kept.
    const distanceNote = item.explanation?.match(/Được ưu tiên theo khoảng cách gần[^.]*\./)?.[0] ?? ''
    const explanation = !distanceNote || /\bkm\b/i.test(reason) ? reason.trim() : `${reason.trim()} ${distanceNote}`
    return { ...item, explanation }
  })
}

/** One event of the streamed reply and reasons (/api/ait/matching/reasons/stream). */
export type WriterStreamEvent =
  | { type: 'intro'; text: string }
  | { type: 'intro_done'; written: boolean }
  | { type: 'note'; text: string }
  | { type: 'reason'; experience_id: string; text: string }
  | { type: 'reasons_done' }

/** Reads one NDJSON line of the stream; anything malformed or unknown is ignored (null). */
export function writerStreamEvent(line: string): WriterStreamEvent | null {
  const trimmed = line.trim()
  if (!trimmed) return null
  let value: any
  try { value = JSON.parse(trimmed) } catch { return null }
  if (!value || typeof value !== 'object') return null
  const text = typeof value.text === 'string' ? value.text.trim() : ''
  switch (value.type) {
    case 'intro':
    case 'note':
      return text ? { type: value.type, text } : null
    case 'intro_done':
      return { type: 'intro_done', written: value.written === true }
    case 'reason':
      return text && typeof value.experience_id === 'string' && value.experience_id ? { type: 'reason', experience_id: value.experience_id, text } : null
    case 'reasons_done':
      return { type: 'reasons_done' }
    default:
      return null
  }
}
