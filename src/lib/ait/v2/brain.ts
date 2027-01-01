// AI matching v2 — one turn. Rules read the message (parse.ts), the step 3 rules merge it into the saved state
// (merge.ts), then the profiles for the search and a short reply are built. Returns the same shape as runLlmTurn, so the
// route, the page and the matching API are unchanged. No model call yet (milestones 5 and 7 add the fallback parse and
// the natural reply). Chat text is never logged; AIT_TRACE=1 adds the parsed values locally (never in production).
import type { ConversationMessage } from '@/lib/matching/session-service'
import type { TourContext } from '@/lib/matching/types'
import { systemClock } from '@/lib/booking/clock'
import { type AitConversationState, applyConversationState, emptyConversationState } from '@/lib/ait/conversation-state'
import { buildTourPreferenceProfile } from '@/lib/ai/extractor'
import { loadConversationState, saveConversationState } from '@/lib/ai/conversation-store'
import { craftLabelFor, craftLabelVi, craftSuggestionTargets } from '@/lib/ai/turn-guards'
import { preCheckTurn } from '@/lib/ai/turn-validators'
import { postCheckReply, CANONICAL_HOW_IT_WORKS_VI, CANONICAL_OUT_OF_SCOPE_VI } from '@/lib/ai/postcheck'
import { queryKnowledgeBase, knowledgeAnswerVi } from '@/lib/ai/knowledge-base'
import { classifyCandidateCraft } from '@/lib/matching/craft-taxonomy'
import { demoRepository } from '@/lib/demo/json-repository'
import { loadExperiences, loadVillages } from '@/lib/db/seed-loader'
import { isProductionRuntime } from '@/lib/ai/runtime-mode'
import { logger } from '@/lib/log'
import type { CraftProfile, LlmTurn } from '@/lib/ai/llm-turn'
import { parseTurn } from './parse'
import { INTENT_NEEDS } from '@/lib/ait/intent-profile'
import { writeOpenAnswer } from './answer'
import { answerWeather, weatherAsk } from '../weather'
import { asksTheWay, directions } from '../directions'
import { hanoiTodayInfo } from '@/lib/ai/tour-date'
import { PRICE_WHY } from './lexicon'
import { mergeTurn, nextAsk, villageIds, type AskField, type MergeResult } from './merge'
import { fold } from './normalize'
import { LLM_PARSE_PROMPT_VERSION, modelParse } from './llm-parse'
import { combineSoft, hasSoft, isBrowse, priceCaps, softFromRules, softRanking, wantsModel, type SoftPrefs } from './soft'
import { getMatchingSession } from '@/lib/matching/session-service'
import { getAgencyPreferenceProfile } from '@/lib/preferences/preference-service'

export const BRAIN_VERSION = 'v2.1-soft'
/** jade 16/12: when few workshops fit the budget, show ones at most 20% over it, with a note. */
export const BUDGET_TOLERANCE_PCT = 20

export { brainV2Enabled } from '../brain-flag'

const money = (amount: number) => `${amount.toLocaleString('vi-VN')} ₫`
const dmy = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}` }
const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const weekday = (iso: string) => WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]

/** Audiences whose label is already a noun for the guests ("12 khách lớn tuổi", "20 học sinh tiểu học"). */
const GUEST_NOUN = new Set<string>(['seniors', 'foreign_tourists', 'primary_students', 'secondary_students', 'university_students'])

/** "làm gốm ở làng Bát Tràng cho 10 khách, ngày Chủ nhật 20/12/2026, dưới 300.000 ₫/người, đón ở Phố cổ". */
export function summary(state: AitConversationState): string {
  const parts: string[] = []
  if (state.craft_no_data && state.craft) parts.push(state.craft)
  else if (state.crafts?.length) parts.push(state.crafts.map(craftLabelVi).join(' và '))
  if (state.villages?.length) parts.push(`ở làng ${state.villages.join(', ')}`)
  const who = state.audience && state.audience !== 'general' ? INTENT_NEEDS[state.audience].label_vi : ''
  // jade 22/12: the reply says who the group is ("cho 12 khách lớn tuổi"), not only how many.
  if (state.group_size) parts.push(who && GUEST_NOUN.has(state.audience!) ? `cho ${state.group_size} ${who}` : `cho ${state.group_size} khách${who ? ` (${who})` : ''}`)
  else if (who) parts.push(`cho đoàn ${who}`)
  if (state.date) parts.push(`ngày ${weekday(state.date)} ${dmy(state.date)}`)
  if (state.budget_per_person) {
    parts.push(state.budget_scope === 'total' && state.budget_amount_raw
      ? `ngân sách ${money(state.budget_amount_raw)} cả đoàn (khoảng ${money(state.budget_per_person)}/người)`
      : `ngân sách dưới ${money(state.budget_per_person)}/người`)
  } else if (state.budget_scope === 'total' && state.budget_amount_raw) parts.push(`ngân sách ${money(state.budget_amount_raw)} cả đoàn`)
  if (state.origin) parts.push(`đón ở ${state.origin}`)
  if (state.ranking_preferences?.nearest) parts.push('ưu tiên xưởng gần')
  if (state.ranking_preferences?.cheapest) parts.push('ưu tiên giá thấp')
  return parts.join(', ')
}

/** The reply when nothing else was said (jade 18/12, "vui vui"): what is being looked for, never a bare stock line. */
export function searchFallback(state: AitConversationState): string {
  const said = summary(state)
  if (said) return `Mình tìm các trải nghiệm ${said} nhé.`
  return 'Mình gợi ý vài trải nghiệm làng nghề dễ tham gia để bạn xem thử nhé.'
}

const KIND_VI: Record<string, string> = { hands_on: 'tự tay làm', sightseeing: 'tham quan xưởng', combo: 'vừa tham quan vừa làm', show: 'xem nghệ nhân biểu diễn' }

/** "chi phí vừa phải (dưới 250.000 ₫/người), thiên về văn hoá làng nghề, có phần nghe kể chuyện nghề". */
export function softSummary(soft: SoftPrefs | undefined, caps: { cheap: number; moderate: number }): string {
  if (!soft) return ''
  const parts: string[] = []
  if (soft.price_level) parts.push(`chi phí ${soft.price_level === 'cheap' ? 'tiết kiệm' : 'vừa phải'} (dưới ${money(caps[soft.price_level])}/người)`)
  if (soft.culture) parts.push('thiên về văn hoá làng nghề')
  if (soft.kinds?.length) parts.push(`ưu tiên ${soft.kinds.map(kind => KIND_VI[kind]).join(', ')}`)
  if (soft.storytelling) parts.push('có phần nghe kể chuyện nghề')
  if (soft.take_home) parts.push('có sản phẩm mang về')
  if (soft.max_minutes) parts.push(`thời lượng ngắn (khoảng ${soft.max_minutes} phút trở xuống)`)
  if (soft.photo) parts.push('có không gian xưởng để chụp ảnh')
  return parts.join(', ')
}

/** The agency's usual per-person budget from its saved preference profile, if any (step 4 Q1), and the budget it accepted
 * before when it asked for "rẻ" (written by the learning loop, TC-UI-44). */
async function savedBudgets(sessionId: string, state: AitConversationState): Promise<{ usual?: number; cheap?: number }> {
  try {
    const session = await getMatchingSession(sessionId)
    const profile = session?.agency_id ? await getAgencyPreferenceProfile(session.agency_id) : null
    const hard = (profile?.tour_preference_profile as any)?.hard_constraints
    const saved = Number(hard?.max_budget_per_person)
    const cheap = Number(hard?.cheap_budget_per_person)
    return {
      usual: Number.isFinite(saved) && saved > 0 ? saved : state.previous_values?.budget_per_person,
      ...(Number.isFinite(cheap) && cheap > 0 ? { cheap } : {}),
    }
  } catch {
    // no saved profile: the defaults apply
  }
  return { usual: state.previous_values?.budget_per_person }
}

const CHANGE_LABEL: Record<string, (s: AitConversationState) => string | undefined> = {
  craft: s => (s.crafts?.length ? `nghề ${s.crafts.map(craftLabelVi).join(' và ')}` : 'không giới hạn nghề'),
  village: s => (s.villages?.length ? `làng ${s.villages.join(', ')}` : undefined),
  group_size: s => (s.group_size ? `${s.group_size} khách` : undefined),
  budget: s => (s.budget_per_person ? `ngân sách dưới ${money(s.budget_per_person)}/người` : 'không giới hạn ngân sách'),
  date: s => (s.date ? `ngày ${weekday(s.date)} ${dmy(s.date)}` : 'chưa chốt ngày'),
  origin: s => (s.origin ? `đón ở ${s.origin}` : 'không cần đón'),
  ranking: s => (s.ranking_preferences?.nearest ? 'xưởng gần lên trước' : s.ranking_preferences?.cheapest ? 'giá thấp lên trước' : undefined),
  exclusions: s => {
    const left = [...s.exclusions.villages.map(name => `làng ${name}`), ...s.exclusions.crafts.map(craft => `nghề ${craftLabelVi(craft)}`)]
    return left.length ? `không đi ${left.join(', ')}` : undefined
  },
}

function askText(field: AskField | 'confirm_group_size', state: AitConversationState): string {
  switch (field) {
    case 'confirm_group_size': return `Mình đang tính đoàn ${state.group_size} người, nếu chưa đúng bạn nhắn lại số khách giúp mình nhé.`
    case 'craft': return 'Đoàn muốn trải nghiệm nghề nào (gốm, lụa, thêu, mây tre, nón lá…)?'
    case 'group_size': return 'Đoàn mình có bao nhiêu người?'
    case 'date': return 'Đoàn dự kiến đi ngày nào?'
    case 'budget': return 'Ngân sách khoảng bao nhiêu mỗi người?'
    case 'origin': return 'Đoàn cần đón ở khu vực nào, hay không cần đón?'
  }
}

function blank(state: AitConversationState, reply: string, intent: string): LlmTurn {
  return {
    extraction: {
      is_complete: false,
      processing_status: 'Success',
      retry_available: false,
      follow_up_questions: [],
      follow_up_text: '',
      tour_context: applyConversationState({}, state),
      conversational_reply: postCheckReply(reply).message,
      intent,
      missing_primary: [],
      changed_slots: [],
    },
    tour_preference_profile: null,
    tour_preference_profiles: [],
  }
}

type CardTopic = { label: string; words: RegExp; facts: RegExp; structured?: (exp: any) => string | undefined }
/** What a question about one card asks (AI-13, 20/12), and where its answer lives in the workshop's own profile. */
const CARD_TOPICS: CardTopic[] = [
  { label: 'chỗ đỗ xe', words: /\b(?:do xe|bai xe|bai do|cho do|dau xe|xe (?:\d+ )?cho|xe khach|xe buyt)\b/, facts: /^(?:đỗ xe|bãi xe|gửi xe)|đỗ xe|bãi xe/i },
  { label: 'ăn uống', words: /\b(?:an trua|an uong|bua trua|an com|bua an|an toi)\b/, facts: /ăn trưa|ăn uống|bữa ăn|bữa trưa|ẩm thực/i },
  { label: 'nhà vệ sinh', words: /\b(?:nha ve sinh|ve sinh|wc|toilet)\b/, facts: /vệ sinh|toilet|wc/i },
  { label: 'trẻ em', words: /\b(?:tre em|tre con|tre nho|be|em be|hoc sinh nho)\b/, facts: /^trẻ em|trẻ em|độ tuổi|tuổi/i },
  { label: 'sức chứa', words: /\b(?:bao nhieu (?:nguoi|khach)|toi da|suc chua|nhan duoc may)\b/, facts: /sức chứa|tối đa/i, structured: exp => (Number(exp.max_participants) > 0 ? `nhận tối đa ${exp.max_participants} khách mỗi ca` : undefined) },
  { label: 'thời lượng', words: /\b(?:bao lau|may tieng|keo dai|thoi luong|mat bao lau)\b/, facts: /thời lượng|thời gian/i, structured: exp => (Number(exp.duration_minutes) > 0 ? `kéo dài khoảng ${exp.duration_minutes} phút` : undefined) },
]

function cardTopic(n: string): CardTopic | undefined {
  return CARD_TOPICS.find(topic => topic.words.test(n))
}

/** The workshop's own lines (Thông tin thêm, FAQ) on the topic, quoted as they are; "chưa có" when there are none. */
function topicAnswer(topic: CardTopic, exp: any): string {
  const where = `${exp.name}${exp.provider_name ? ` (${exp.provider_name})` : ''}`
  const lines = [...(exp.workshop_extra_info ?? []), ...(exp.experience_extra_info ?? []), ...(exp.experience_faq ?? []), ...(exp.workshop_faq ?? [])]
    .filter((line: unknown): line is string => typeof line === 'string' && topic.facts.test(line))
    .map(line => line.replace(/^[^:|]{1,30}:\s*/, '').replace(/^Hỏi:.*?\|\s*Đáp:\s*/, '').trim())
    .filter(Boolean)
  const structured = topic.structured?.(exp)
  if (lines.length) return `Về ${topic.label} ở ${where}, hồ sơ xưởng ghi: ${[...new Set(lines)].slice(0, 2).map(line => line.replace(/[.!]?$/, '.')).join(' ')}`
  if (structured) return `${where} ${structured}.`
  return `Hồ sơ của ${where} chưa có thông tin về ${topic.label}. Bạn có thể hỏi trực tiếp xưởng qua Chat với xưởng nhé.`
}

const PREMIUM = /\b(?:cao cap|sang trong|hang sang|vip|5 sao|luxury|premium)\b/
const FULL_DAY = /\b(?:tron ngay|ca ngay|full day|ca 1 ngay|tron 1 ngay)\b/
/** A full day is taken as at least 4 hours; "cao cấp" as at least the catalog's middle price (assumptions, AI-14). */
const FULL_DAY_MINUTES = 240

async function budgetConflict(text: string, state: AitConversationState): Promise<string | undefined> {
  const budget = state.budget_per_person
  if (!budget) return undefined
  const n = fold(text)
  const premium = PREMIUM.test(n)
  const fullDay = FULL_DAY.test(n)
  if (!premium && !fullDay) return undefined
  const rows = (await loadExperiences()).filter(row => Number(row.price_per_person) > 0)
  if (!rows.length) return undefined
  const prices = rows.map(row => Number(row.price_per_person)).sort((a, b) => a - b)
  const median = prices[Math.floor((prices.length - 1) / 2)]
  const longest = Math.max(...rows.map(row => Number(row.duration_minutes) || 0))
  const reasons: string[] = []
  if (premium && budget < median) reasons.push(`các trải nghiệm trên nền tảng có giá từ ${money(prices[0])} đến ${money(prices.at(-1)!)}/người`)
  if (fullDay && !rows.some(row => Number(row.duration_minutes) >= FULL_DAY_MINUTES && Number(row.price_per_person) <= budget)) {
    reasons.push(longest >= FULL_DAY_MINUTES ? `chương trình trọn ngày đều trên ${money(budget)}/người` : `trải nghiệm dài nhất hiện có khoảng ${longest} phút, chưa có chương trình trọn ngày`)
  }
  if (!reasons.length) return undefined
  const wish = [premium ? 'cao cấp' : '', fullDay ? 'trọn ngày' : ''].filter(Boolean).join(' ')
  return `Ngân sách ${money(budget)}/người khó đi cùng chương trình ${wish}: ${reasons.join('; ')}. Đoàn muốn ưu tiên giữ ngân sách, hay ưu tiên chương trình ${wish} rồi mình tìm theo mức giá phù hợp?`
}

/** The workshops a question is about: the card named or shown first, else those of the craft asked about or saved. */
async function questionWorkshops(state: AitConversationState, crafts: string[], amount?: number): Promise<any[]> {
  const rows = await loadExperiences()
  const wanted = crafts.length ? crafts : state.crafts ?? []
  if (!crafts.length && state.last_shown_experience_ids?.length) {
    const ids = state.referenced_experience_id ? [state.referenced_experience_id] : state.last_shown_experience_ids.slice(0, 3)
    const shown = ids.map(id => rows.find(row => row.experience_id === id)).filter(Boolean)
    if (shown.length) return shown
  }
  if (!wanted.length) return []
  const ofCraft = rows.filter(row => wanted.includes(classifyCandidateCraft({ provider_name: row.provider_name, name: row.name, craft_type: (row as any).craft_type }) ?? ''))
  // "có gì mà tận 120k": the workshop at that price first.
  const priced = amount ? ofCraft.filter(row => Number(row.price_per_person) === amount) : []
  return [...priced, ...ofCraft.filter(row => !priced.includes(row))].slice(0, 3)
}

const SAFETY_FACTS = /trẻ|tuổi|an toàn|người lớn|đi kèm|dụng cụ|kim|dao|lửa|lò|bảo hộ|găng|giám sát|hướng dẫn/i

/** jade 22/12: a safety question is answered from what the workshops' own profiles say; nothing is promised. */
async function safetyAnswer(state: AitConversationState, crafts: string[]): Promise<string> {
  const workshops = await questionWorkshops(state, crafts)
  const found = workshops.map(exp => {
    const lines = [...(exp.experience_extra_info ?? []), ...(exp.experience_faq ?? []), ...(exp.workshop_extra_info ?? []), ...(exp.workshop_faq ?? [])]
      .filter((line: unknown): line is string => typeof line === 'string' && SAFETY_FACTS.test(line))
      .map(line => line.replace(/^[^:|]{1,30}:\s*/, '').replace(/^Hỏi:.*?\|\s*Đáp:\s*/, '').trim().replace(/[.!]?$/, '.'))
    return { exp, lines: [...new Set(lines)].slice(0, 2) }
  }).filter(item => item.lines.length)
  const close = 'Mức độ an toàn còn tuỳ độ tuổi của bé và cách xưởng hướng dẫn, bạn nên hỏi trực tiếp xưởng qua Chat với xưởng trước khi chốt nhé.'
  if (found.length) {
    return `Hồ sơ xưởng ghi: ${found.map(item => `${item.exp.name}${item.exp.provider_name ? ` (${item.exp.provider_name})` : ''}: ${item.lines.join(' ')}`).join(' ')} ${close}`
  }
  if (workshops.length) return `Hồ sơ trải nghiệm ${workshops.map(exp => exp.name).join(', ')} chưa ghi thông tin về an toàn cho trẻ em. ${close}`
  return `Mình chưa có thông tin an toàn của xưởng nào cho câu này. ${close}`
}

const hm = (value: unknown) => String(value ?? '').slice(0, 5)
/** jade 22/12: a time-of-day question ("đi buổi tối được không") is answered from the workshops' sessions or hours. */
async function hoursAnswer(state: AitConversationState, text: string): Promise<string> {
  const evening = /\b(?:toi|dem)\b/.test(fold(text))
  const workshops = await questionWorkshops(state, [])
  const repository = demoRepository() as any
  const windows: Array<{ name: string; spans: string[] }> = []
  for (const exp of workshops) {
    let spans: string[] = []
    try {
      const slots = await repository.where('experience_slots', { experience_id: exp.experience_id })
      spans = slots.map((slot: any) => `${hm(slot.start_time)}–${hm(slot.end_time)}`).filter((span: string) => span.length > 2)
    } catch { /* no sessions table here */ }
    if (!spans.length && exp.provider_id) {
      try {
        const hours = await repository.where('provider_operating_hours', { provider_id: exp.provider_id })
        spans = hours.map((row: any) => `${hm(row.local_start)}–${hm(row.local_end)}`)
      } catch { /* no hours table here */ }
    }
    windows.push({ name: exp.name, spans: [...new Set(spans)].sort().slice(0, 3) })
  }
  const known = windows.filter(item => item.spans.length)
  const check = 'Bạn bấm "Xem lịch trống" trên thẻ để xem giờ từng ngày, hoặc hỏi xưởng qua Chat với xưởng nhé.'
  if (!known.length) {
    return workshops.length
      ? `Hồ sơ trải nghiệm ${workshops.map(exp => exp.name).join(', ')} chưa ghi khung giờ${evening ? ' buổi tối' : ''}. ${check}`
      : `Giờ đón khách tuỳ từng xưởng. Bạn cho mình biết nghề hoặc xưởng muốn đi, mình xem giúp khung giờ nhé.`
  }
  const late = known.filter(item => item.spans.some(span => span.slice(6) >= '18:00'))
  const listed = known.map(item => `${item.name}: ${item.spans.join(', ')}`).join('; ')
  if (!evening) return `Khung giờ theo hồ sơ xưởng: ${listed}. ${check}`
  return late.length
    ? `Có xưởng nhận khách buổi tối: ${late.map(item => `${item.name} (${item.spans.join(', ')})`).join('; ')}. ${check}`
    : `Theo hồ sơ, các xưởng này chỉ nhận khách ban ngày (${listed}), chưa có ca buổi tối. ${check}`
}

/** Questions the writing model answers from the workshops' facts (the rule answer is its fallback and a hint). */
const OPEN_QUESTIONS = new Set<string>(['other', 'knowledge', 'safety', 'hours', 'card'])

/** Answers a question from the saved state, the shown cards, or the platform knowledge base. No search. */
async function answerQuestion(kind: MergeResult['question'], state: AitConversationState, text: string, crafts: string[] = [], amount?: number): Promise<string> {
  const what = summary(state)
  if (kind === 'safety') return safetyAnswer(state, crafts)
  if (kind === 'knowledge' && PRICE_WHY.test(fold(text))) {
    // jade 22/12, "có gì mà tận 120k": what the price buys, from the workshop's own data.
    const rows = await questionWorkshops(state, crafts, amount)
    if (rows.length) {
      return rows.slice(0, amount && Number(rows[0].price_per_person) === amount ? 1 : 2).map(exp => {
        const parts = [Number(exp.duration_minutes) > 0 ? `kéo dài khoảng ${exp.duration_minutes} phút` : '', exp.category === 'Workshop/Hands-on' ? 'khách tự tay làm' : 'khách xem nghệ nhân làm tại xưởng']
          .filter(Boolean).join(', ')
        const about = String(exp.description ?? '').split(/(?<=[.!])\s/)[0]?.trim()
        return `${exp.name}${exp.provider_name ? ` (${exp.provider_name})` : ''} giá ${money(Number(exp.price_per_person))}/người, ${parts}.${about ? ` ${about.replace(/[.!]?$/, '.')}` : ''}`
      }).join(' ') + ' Muốn biết chi tiết giá gồm những gì, bạn hỏi xưởng qua Chat với xưởng nhé.'
    }
  }
  if (kind === 'hours') return hoursAnswer(state, text)
  if (kind === 'what_understood') {
    const base = what ? `Mình đang hiểu yêu cầu của đoàn là: ${what}.` : 'Mình chưa có tiêu chí nào của đoàn.'
    const why = state.last_no_match_reasons?.length ? ` Chưa có xưởng khớp vì ${state.last_no_match_reasons.join('; ')}.` : ''
    return base + why
  }
  if (kind === 'why') {
    if (state.last_no_match_reasons?.length) return `Chưa có xưởng đáp ứng vì ${state.last_no_match_reasons.join('; ')}. Bạn có thể nới một tiêu chí để mình tìm lại.`
    if (state.last_shown_experience_ids?.length) {
      return `Các xưởng mình gợi ý đều khớp yêu cầu ${what || 'của đoàn'}. Xưởng đầu tiên khớp nhất khi xét cùng lúc nghề, số khách, giá và quãng đường; lý do chi tiết nằm ở mục "Vì sao hợp" trên từng thẻ.`
    }
    return what ? `Mình tìm theo yêu cầu: ${what}.` : CANONICAL_HOW_IT_WORKS_VI
  }
  if (kind === 'card' && state.last_shown_experience_ids?.length) {
    const n = fold(text)
    const order = /thu (?:hai|2)/.test(n) ? 1 : /thu (?:ba|3)/.test(n) ? 2 : /thu (?:tu|4)/.test(n) ? 3 : 0
    const id = state.referenced_experience_id ?? state.last_shown_experience_ids[order]
    const exp = id ? (await loadExperiences()).find(row => row.experience_id === id) : undefined
    if (exp) {
      const topic = cardTopic(n)
      if (topic) return topicAnswer(topic, exp)
      return `Xưởng đó là ${exp.name}${exp.provider_name ? ` của ${exp.provider_name}` : ''}, địa chỉ ${exp.experience_location_address}. Bạn bấm vào thẻ để xem quãng đường và chi tiết, hoặc hỏi thêm xưởng qua Chat với xưởng nhé.`
    }
  }
  if (kind === 'platform') {
    const hit = queryKnowledgeBase(text)[0]
    if (hit) return knowledgeAnswerVi(hit)
  }
  if (kind === 'knowledge') {
    return 'Mình chưa có thêm dữ liệu ngoài thông tin trên thẻ xưởng. Bạn có thể hỏi trực tiếp xưởng qua Chat với xưởng nhé.'
  }
  // jade 22/12: only an item whose topic the question names answers it (a word shared by chance is not enough).
  const hit = queryKnowledgeBase(text, { topicOnly: true })[0]
  if (hit) return knowledgeAnswerVi(hit)
  return 'Mình chưa có dữ liệu để trả lời câu này. Bạn có thể hỏi trực tiếp xưởng qua Chat với xưởng nhé.'
}

export async function runBrainV2(
  sessionId: string,
  messages: ConversationMessage[],
  options: { isRetry?: boolean; selected?: SelectedExperience } = {},
): Promise<LlmTurn> {
  const startedAt = performance.now()
  const now = systemClock()
  const userTurns = messages.filter(message => message.sender?.toLowerCase() !== 'assistant')
  const latest = userTurns.at(-1)?.text ?? ''
  const current = await loadConversationState(sessionId)

  // A tapped "Gợi ý thêm" line (AI-12, 20/12) keeps the saved request as it is, like a retry: its text is not a new ask.
  const keepState = options.isRetry || Boolean(options.selected)
  const pre = keepState ? null : preCheckTurn(latest, true)
  if (pre) {
    const kept = pre.kind === 'reset' ? emptyConversationState() : current
    if (pre.kind === 'reset') await saveConversationState(sessionId, kept)
    return blank(kept, pre.reply, 'platform_guidance')
  }

  const parseStartedAt = performance.now()
  let parsed = parseTurn(latest, now)
  // jade 1/1/2027: a weather question is answered with the forecast and always searches. The day asked about is not
  // the tour date: only a message that also gives the group or the budget is a request with its own date.
  const asksWeather = keepState || parsed.cues.injection || parsed.datePast ? null : weatherAsk(latest)
  const weather = asksWeather
    ? await answerWeather(asksWeather, latest, { today: hanoiTodayInfo(now).isoDate, asked: parsed.date, saved: current.date, ownKinds: Boolean(current.soft_prefs?.kinds?.length || softFromRules(latest).kinds?.length) })
    : undefined
  if (weather) {
    const ownDate = parsed.groupSize !== undefined || parsed.budget ? parsed.date : undefined
    parsed = { ...parsed, date: ownDate, dateVague: undefined, dateShiftDays: undefined, dateAny: false, cues: { ...parsed.cues, outOfScope: false, question: false, knowledge: false, cardQuestion: false, platform: false, timeOfDay: false, safety: false, why: false, search: true } }
  }
  const villageRows = await loadVillages()
  const catalog = villageRows.map(row => ({ village_id: row.village_id, name: row.name }))
  // jade 1/1/2027, "đón ở cầu giấy, chỉ đường đi": the way is shown to what was suggested. No new search, no model call.
  const wantsWay = !options.selected && !weather && !parsed.cues.injection && asksTheWay(parsed, current)
  if (wantsWay) {
    const wayState = parsed.origin ? mergeTurn(current, parseTurn(`đón ở ${parsed.origin}`, now), now, catalog).state : { ...current }
    const way = await directions(parsed, wayState)
    if (way) {
      wayState.turn_count = current.turn_count + (options.isRetry ? 0 : 1)
      await saveConversationState(sessionId, wayState)
      const turn = blank(wayState, way.reply, 'platform_guidance')
      return way.tour ? { ...turn, extraction: { ...turn.extraction, tour: way.tour } } : turn
    }
  }
  let merged: MergeResult = keepState
    ? { state: current, kind: 'more', search: true, changed: [] }
    : mergeTurn(current, parsed, now, catalog)
  if (weather && !merged.search) merged = { ...merged, kind: hasPrevious(current) ? 'modify' : 'new_request', search: true }
  const parseMs = Math.round(performance.now() - parseStartedAt)
  // Milestone 5: only a message the rules did not understand goes to the model, and only its quoted values count.
  // Step 4 (jade 16/12): a long message the rules read little of, or one that says what the customer wishes for, goes
  // to the fast model too (cap 3 s); its soft ideas only re-order the cards.
  let model: { used: string; accepted: number; dropped: number; ms: number } | undefined
  const unclear = merged.kind === 'unclear' && latest.trim().split(/\s+/).length >= 2
  const vagueRead = !keepState && !weather && !unclear && !['blocked', 'question'].includes(merged.kind) && wantsModel(latest, parsed)
  let modelSoft: SoftPrefs | undefined
  if (unclear || vagueRead) {
    const modelStartedAt = performance.now()
    const read = await modelParse(latest, current, now, unclear ? 4000 : 3000)
    model = { used: read?.model ?? 'none', accepted: read?.accepted ?? 0, dropped: read?.dropped ?? 0, ms: Math.round(performance.now() - modelStartedAt) }
    modelSoft = read?.soft
    if (read && (read.accepted > 0 || read.parsed.cues.question || read.parsed.cues.outOfScope)) {
      const again = mergeTurn(current, read.parsed, now, catalog)
      // A message the rules understood keeps its kind; the model only adds values.
      if (unclear || again.kind !== 'unclear') merged = again
    }
  }
  // AI-06 (20/12): a date already past is said and asked again; nothing is searched for it.
  const pastDate = !keepState && !['blocked', 'question'].includes(merged.kind) ? parsed.datePast : undefined
  if (pastDate) merged = { ...merged, search: false }
  const state = merged.state
  // Soft ideas: this message's (rules + model) join the saved ones; a new request starts over.
  const turnSoft = ['blocked', 'question'].includes(merged.kind) ? undefined : combineSoft(softFromRules(latest), modelSoft)
  const softChanged = hasSoft(turnSoft)
  if (softChanged) state.soft_prefs = merged.kind === 'new_request' || !current.soft_prefs ? turnSoft : combineSoft(current.soft_prefs, turnSoft)
  else if (merged.kind === 'new_request') delete state.soft_prefs
  // A vague message ("cho t xem mấy cái hay hay", "đoàn muốn đắm chìm văn hoá") searches at once, with no craft.
  const browse = !['blocked', 'question'].includes(merged.kind) && isBrowse(latest)
  if ((softChanged || browse) && !merged.search && !state.craft_no_data) {
    merged = { ...merged, state, kind: merged.kind === 'unclear' ? (hasPrevious(current) ? 'modify' : 'new_request') : merged.kind, search: true, changed: softChanged ? [...merged.changed, 'soft'] : merged.changed }
  } else if (softChanged && merged.search && !merged.changed.includes('soft')) {
    merged = { ...merged, changed: [...merged.changed, 'soft'] }
  }
  state.turn_count = current.turn_count + (keepState ? 0 : 1)
  const budgets = hasSoft(state.soft_prefs) && state.soft_prefs.price_level ? await savedBudgets(sessionId, state) : {}
  const caps = priceCaps(budgets.usual, budgets.cheap)

  logger.info('[AIT] v2 turn', {
    brain: BRAIN_VERSION,
    kind: merged.kind,
    question: merged.question,
    changed: merged.changed,
    search: merged.search,
    parse_ms: parseMs,
    ...(model ? { llm_parse: { prompt: LLM_PARSE_PROMPT_VERSION, model: model.used, accepted: model.accepted, dropped: model.dropped, ms: model.ms } } : {}),
  })
  if (process.env.AIT_TRACE === '1' && !isProductionRuntime()) {
    logger.info('[AIT] v2 trace', { parsed: { ...parsed, text: undefined, normalized: undefined }, state: { crafts: state.crafts, villages: state.villages, group_size: state.group_size, date: state.date, budget: state.budget_per_person } })
  }

  // AI-14 (20/12): a budget that cannot buy what is asked ("50.000đ" and "cao cấp trọn ngày") is said, with no cards.
  const conflict = !keepState && !['blocked', 'question'].includes(merged.kind) ? await budgetConflict(latest, state) : undefined
  if (conflict) {
    await saveConversationState(sessionId, state)
    return blank(state, conflict, 'tour_matching')
  }

  // jade 22/12: what the rules call out of scope, or cannot place, may still be about the tour (a pregnant guest, a
  // question about price or safety). The writing model reads it with the workshops' facts and answers, asks to search,
  // or confirms it is not about craft-village tours. Injection is never sent.
  if (merged.kind === 'blocked' && merged.blocked !== 'injection') {
    const open = await writeOpenAnswer(latest, state, summary(state), await questionWorkshops(state, parsed.crafts))
    if (open.answer) {
      await saveConversationState(sessionId, state)
      return blank(state, open.answer, 'tour_matching')
    }
    if (open.search) merged = { state, kind: hasPrevious(current) ? 'modify' : 'new_request', search: true, changed: [] }
  }
  if (merged.kind === 'blocked') {
    await saveConversationState(sessionId, state)
    return blank(state, CANONICAL_OUT_OF_SCOPE_VI, 'out_of_scope')
  }
  if (merged.kind === 'question') {
    const amount = parsed.budget?.amount
    const rule = await answerQuestion(merged.question, state, latest, parsed.crafts, amount)
    const open = OPEN_QUESTIONS.has(merged.question ?? 'other')
      ? await writeOpenAnswer(latest, state, summary(state), await questionWorkshops(state, parsed.crafts, amount), rule)
      : {}
    await saveConversationState(sessionId, state)
    return blank(state, open.answer ?? rule, 'platform_guidance')
  }
  // A message neither the rules nor the reading model could place, and that searches nothing: answered, not "chưa rõ".
  if (merged.kind === 'unclear' && !merged.search && !keepState && !pastDate) {
    const open = await writeOpenAnswer(latest, state, summary(state), await questionWorkshops(state, parsed.crafts))
    if (open.answer) {
      await saveConversationState(sessionId, state)
      return blank(state, open.answer, 'tour_matching')
    }
    if (open.search && !state.craft_no_data) merged = { ...merged, state, kind: hasPrevious(current) ? 'modify' : 'new_request', search: true }
  }

  // The reply: what was understood (or what changed), then one question.
  const lines: string[] = []
  // AI-10 (20/12): a real village with no workshop here is said first, never swapped silently for another village.
  if (!keepState && parsed.offPlatformVillage) {
    lines.push(`Hiện chưa có xưởng ở làng ${parsed.offPlatformVillage} trên nền tảng, nên mình gợi ý xưởng ở làng khác.`)
  }
  if (state.craft_no_data && state.craft && merged.changed.includes('craft')) {
    lines.push(`Hiện chưa có xưởng ${state.craft} đã xác minh trên nền tảng.`)
  } else if (merged.kind === 'new_request' || !hasPrevious(current)) {
    const what = summary(state)
    const soft = softSummary(state.soft_prefs, caps)
    if (what && soft) lines.push(`Mình tìm xưởng ${what}, ${soft}.`)
    else if (what) lines.push(`Mình tìm xưởng ${what}.`)
    else if (soft) lines.push(`Mình gợi ý vài xưởng ${soft}.`)
    else if (browse) lines.push('Mình gợi ý vài xưởng ở các làng nghề khác nhau để bạn tham khảo.')
    else if (merged.kind === 'new_request' && hasPrevious(current)) lines.push('Mình đã bỏ hết các yêu cầu trước, mình bắt đầu lại nhé.')
  } else if (options.selected) {
    lines.push(selectedReply(options.selected))
  } else if (merged.kind === 'more') {
    lines.push('Mình tìm thêm các xưởng khác cùng yêu cầu.')
  } else if (merged.changed.length) {
    const said = merged.changed.map(slot => CHANGE_LABEL[slot]?.(state)).filter(Boolean)
    if (said.length) lines.push(`Mình đã cập nhật ${said.join(', ')}.`)
  }
  if (wantsWay && merged.search) lines.push('Bạn chưa chọn làng nào nên mình gợi ý trước. Ưng làng nào, bạn nhắn "chỉ đường" kèm tên làng, mình chỉ đường tới đó.')
  if (pastDate) lines.push(`Ngày ${dmy(pastDate)} đã qua nên mình chưa tìm theo ngày này.`)
  if (merged.dateMovedToNextMonth && state.date) lines.push(`Ngày ${Number(state.date.slice(8))} tháng này đã qua nên mình hiểu là ${dmy(state.date)}.`)
  if (merged.kind !== 'new_request' && hasPrevious(current) && softChanged) {
    const soft = softSummary(turnSoft, caps)
    if (soft) lines.push(`Mình ưu tiên các xưởng ${soft}.`)
  }
  // A group larger than any hands-on session (V5): say so, the cards are the workshops that take the whole group.
  // Said when the group or the wanted kind changes, not again on every turn (jade 22/12: it was repeated as the answer).
  const groupLineDue = merged.kind === 'new_request' || merged.changed.some(slot => slot === 'group_size' || slot === 'audience' || slot === 'soft')
  if (groupLineDue && state.group_size && (state.soft_prefs?.kinds?.includes('hands_on') || state.experience_types?.includes('hands_on'))) {
    const experiences = await loadExperiences()
    const handsOnMax = Math.max(0, ...experiences.filter(row => row.category === 'Workshop/Hands-on').map(row => Number(row.max_participants) || 0))
    // Only when some workshop takes the whole group; otherwise the no-match reply says the group is too large (TC-UI-20).
    const anyTakesGroup = experiences.some(row => (Number(row.max_participants) || 0) >= (state.group_size ?? 0))
    if (handsOnMax > 0 && state.group_size > handsOnMax && anyTakesGroup) {
      lines.push(`Xưởng tự tay làm nhận tối đa ${handsOnMax} khách mỗi ca, nên mình đưa các xưởng nhận đủ đoàn ${state.group_size} người; nếu muốn cả đoàn tự tay làm, bạn có thể chia đoàn thành ${Math.ceil(state.group_size / handsOnMax)} nhóm.`)
    }
  }
  if (state.audience === 'families_with_kids' && merged.changed.includes('audience')) {
    lines.push('Hoạt động cho bé tuỳ từng xưởng, bạn liên hệ xưởng để hỏi thêm chi tiết nhé.')
  }

  let follow = ''
  let pending: AitConversationState['pending_field']
  if (options.selected) {
    // The Agency asked about one card: no question about the request comes after it.
  } else if (pastDate) {
    follow = askText('date', state)
    pending = 'date'
  } else if (merged.unplacedNumber !== undefined) {
    follow = `Số ${merged.unplacedNumber} bạn gửi là số khách hay ngân sách mỗi người?`
  } else if (state.craft_no_data) {
    follow = askText('craft', state)
    pending = 'craft'
  } else {
    // A guessed group size is asked about once only.
    const confirmAsked = current.pending_field === 'confirm_group_size'
    // Step 4 Q3: a vague message that names no craft is not asked for one; the group size comes first.
    const vague = !state.crafts?.length && !state.villages?.length && (hasSoft(state.soft_prefs) || browse)
    const asked = { ...state, ...(confirmAsked ? { group_size_guessed: false } : {}), ...(vague ? { dismissed_questions: [...state.dismissed_questions, 'craft' as const] } : {}) }
    const ask = nextAsk(asked, merged.skipped)
    if (ask) {
      follow = askText(ask, state)
      pending = ask
    }
  }
  if (pending) state.pending_field = pending
  else delete state.pending_field
  if (follow) state.previous_follow_up_texts = [...(state.previous_follow_up_texts ?? []), follow].slice(-30)
  if (merged.search) delete state.last_no_match_reasons
  await saveConversationState(sessionId, state)

  const tourContext = applyConversationState({}, state)
  const profiles: CraftProfile[] = []
  if (merged.search && !state.craft_no_data) {
    const includeIds = villageIds(state.villages ?? [], catalog)
    const exclusions = { villages: villageIds(state.exclusions.villages, catalog), crafts: state.exclusions.crafts }
    const ranking = { cheapest: state.ranking_preferences?.cheapest === true, nearest: state.ranking_preferences?.nearest === true, same_craft_only: true }
    for (const craft of craftSuggestionTargets(state)) {
      const context: TourContext = { ...tourContext, craft_preference: craft }
      delete context.craft_preferences
      profiles.push({ craft, label: craftLabelFor(craft, true), profile: await buildTourPreferenceProfile(context, exclusions, ranking, includeIds, BUDGET_TOLERANCE_PCT) })
    }
    if (!profiles.length) profiles.push({ craft: '', label: '', profile: await buildTourPreferenceProfile(tourContext, exclusions, ranking, includeIds, BUDGET_TOLERANCE_PCT) })
    // Step 4: soft ideas order the cards; with no craft named the first three come from three crafts.
    // With soft ideas but no wanted kind, the audience's usual kinds rank first (V7: family with kids → hands-on).
    const audienceKinds = state.soft_prefs && !state.soft_prefs.kinds?.length && state.experience_types?.length
      ? { ...state.soft_prefs, kinds: [...new Set(state.experience_types.flatMap(kind => kind === 'hands_on' ? ['hands_on', 'combo'] as const : kind === 'tour_only' ? ['sightseeing', 'show', 'combo'] as const : []))] }
      : state.soft_prefs
    // The weather orders this answer only; it is not saved as a wish of the group.
    const ranked: SoftPrefs | undefined = weather?.kinds ? combineSoft(audienceKinds, { kinds: weather.kinds, avoid_kinds: weather.avoid, quotes: [] }) : audienceKinds
    const softRank = softRanking(ranked, caps, !state.crafts?.length && !state.villages?.length)
    if (softRank) {
      for (const item of profiles) {
        const profile = item.profile as any
        profile.ranking_preferences = { ...(profile.ranking_preferences ?? {}), soft: softRank }
        // Kinds the words asked for replace the audience's usual kinds (seniors "không đứng lâu": hands-on, not a walk).
        if (softRank.categories && state.experience_types_defaulted) {
          profile.matching_attributes = (profile.matching_attributes ?? []).filter((attr: any) => attr.type !== 'experience_type')
        }
      }
    }
  }

  logger.info('[AIT] stage completed', { stage: 'v2_turn', duration_ms: Math.round(performance.now() - startedAt), profile_count: profiles.length })
  return {
    extraction: {
      is_complete: !follow,
      processing_status: 'Success',
      retry_available: false,
      follow_up_questions: [],
      follow_up_text: follow,
      tour_context: tourContext,
      conversational_reply: postCheckReply(lines.join(' ') || (merged.search ? searchFallback(state) : 'Mình chưa rõ yêu cầu, bạn nói thêm giúp mình nhé.')).message,
      intent: 'tour_matching',
      ...(weather?.line ? { weather: weather.line } : {}),
      missing_primary: [],
      ...(merged.kind === 'new_request' ? { new_request: true } : {}),
      // The weather changes what suits the group, so cards shown before may come back.
      changed_slots: weather ? [...merged.changed, 'weather'] : merged.changed,
    },
    tour_preference_profile: profiles[0]?.profile ?? null,
    tour_preference_profiles: profiles,
  }
}

/** The catalog facts of a tapped "Gợi ý thêm" line (read by the route, never by the model). */
export interface SelectedExperience {
  name: string
  provider_name?: string
  village_name?: string
  description?: string
  price_per_person?: number
}

/** "Nặn cốc gốm bằng tay của Xưởng gốm Đông Khuê ở Bát Tràng: … Giá khoảng 133.000 ₫/người." From catalog facts only. */
export function selectedReply(selected: SelectedExperience): string {
  const where = [selected.provider_name ? ` của ${selected.provider_name}` : '', selected.village_name ? ` ở ${selected.village_name}` : ''].join('')
  const first = selected.description?.split(/(?<=[.!?])\s+/)[0]?.trim()
  const price = selected.price_per_person && Number.isFinite(selected.price_per_person) ? ` Giá khoảng ${money(Math.round(selected.price_per_person))}/người.` : ''
  return `Đây là ${selected.name}${where}.${first ? ` ${first.replace(/[.!?]?$/, '.')}` : ''}${price} Mình đưa thẻ này lên đầu để bạn xem chi tiết.`
}

function hasPrevious(state: AitConversationState): boolean {
  return Boolean(state.crafts?.length || state.villages?.length || state.group_size || state.budget_per_person || state.budget_amount_raw
    || state.date || state.origin || state.audience)
}
