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
import { queryKnowledgeBase } from '@/lib/ai/knowledge-base'
import { loadExperiences, loadVillages } from '@/lib/db/seed-loader'
import { isProductionRuntime } from '@/lib/ai/runtime-mode'
import { logger } from '@/lib/log'
import type { CraftProfile, LlmTurn } from '@/lib/ai/llm-turn'
import { parseTurn } from './parse'
import { mergeTurn, nextAsk, villageIds, type AskField, type MergeResult } from './merge'
import { fold } from './normalize'
import { LLM_PARSE_PROMPT_VERSION, modelParse } from './llm-parse'

export const BRAIN_VERSION = 'v2.0-rules'
/** jade 16/12: when few workshops fit the budget, show ones at most 20% over it, with a note. */
export const BUDGET_TOLERANCE_PCT = 20

export function brainV2Enabled(): boolean {
  return process.env.AIT_BRAIN === 'v2'
}

const money = (amount: number) => `${amount.toLocaleString('vi-VN')} ₫`
const dmy = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}` }
const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const weekday = (iso: string) => WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]

/** "làm gốm ở làng Bát Tràng cho 10 khách, ngày Chủ nhật 20/12/2026, dưới 300.000 ₫/người, đón ở Phố cổ". */
export function summary(state: AitConversationState): string {
  const parts: string[] = []
  if (state.craft_no_data && state.craft) parts.push(state.craft)
  else if (state.crafts?.length) parts.push(state.crafts.map(craftLabelVi).join(' và '))
  if (state.villages?.length) parts.push(`ở làng ${state.villages.join(', ')}`)
  if (state.group_size) parts.push(`cho ${state.group_size} khách`)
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

const CHANGE_LABEL: Record<string, (s: AitConversationState) => string | undefined> = {
  craft: s => (s.crafts?.length ? `nghề ${s.crafts.map(craftLabelVi).join(' và ')}` : 'không giới hạn nghề'),
  village: s => (s.villages?.length ? `làng ${s.villages.join(', ')}` : undefined),
  group_size: s => (s.group_size ? `${s.group_size} khách` : undefined),
  budget: s => (s.budget_per_person ? `ngân sách dưới ${money(s.budget_per_person)}/người` : 'không giới hạn ngân sách'),
  date: s => (s.date ? `ngày ${weekday(s.date)} ${dmy(s.date)}` : 'chưa chốt ngày'),
  origin: s => (s.origin ? `đón ở ${s.origin}` : 'không cần đón'),
  ranking: s => (s.ranking_preferences?.nearest ? 'xưởng gần lên trước' : s.ranking_preferences?.cheapest ? 'giá thấp lên trước' : undefined),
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

/** Answers a question from the saved state, the shown cards, or the platform knowledge base. No search. */
async function answerQuestion(kind: MergeResult['question'], state: AitConversationState, text: string): Promise<string> {
  const what = summary(state)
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
      return `Xưởng đó là ${exp.name}${exp.provider_name ? ` của ${exp.provider_name}` : ''}, địa chỉ ${exp.experience_location_address}. Bạn bấm vào thẻ để xem quãng đường và chi tiết, hoặc hỏi thêm xưởng qua Chat với xưởng nhé.`
    }
  }
  if (kind === 'platform') {
    const hit = queryKnowledgeBase(text)[0]
    if (hit) return hit.contentVi
  }
  if (kind === 'knowledge') {
    return 'Mình chưa có thêm dữ liệu ngoài thông tin trên thẻ xưởng. Bạn có thể hỏi trực tiếp xưởng qua Chat với xưởng nhé.'
  }
  const hit = queryKnowledgeBase(text)[0]
  if (hit) return hit.contentVi
  return 'Mình chưa có dữ liệu để trả lời câu này. Bạn có thể hỏi trực tiếp xưởng qua Chat với xưởng nhé.'
}

export async function runBrainV2(
  sessionId: string,
  messages: ConversationMessage[],
  options: { isRetry?: boolean } = {},
): Promise<LlmTurn> {
  const startedAt = performance.now()
  const now = systemClock()
  const userTurns = messages.filter(message => message.sender?.toLowerCase() !== 'assistant')
  const latest = userTurns.at(-1)?.text ?? ''
  const current = await loadConversationState(sessionId)

  const pre = options.isRetry ? null : preCheckTurn(latest, true)
  if (pre) {
    const kept = pre.kind === 'reset' ? emptyConversationState() : current
    if (pre.kind === 'reset') await saveConversationState(sessionId, kept)
    return blank(kept, pre.reply, 'platform_guidance')
  }

  const parseStartedAt = performance.now()
  const parsed = parseTurn(latest, now)
  const villageRows = await loadVillages()
  const catalog = villageRows.map(row => ({ village_id: row.village_id, name: row.name }))
  let merged: MergeResult = options.isRetry
    ? { state: current, kind: 'more', search: true, changed: [] }
    : mergeTurn(current, parsed, now, catalog)
  const parseMs = Math.round(performance.now() - parseStartedAt)
  // Milestone 5: only a message the rules did not understand goes to the model, and only its quoted values count.
  let model: { used: string; accepted: number; dropped: number; ms: number } | undefined
  if (merged.kind === 'unclear' && latest.trim().split(/\s+/).length >= 2) {
    const modelStartedAt = performance.now()
    const read = await modelParse(latest, current, now)
    model = { used: read?.model ?? 'none', accepted: read?.accepted ?? 0, dropped: read?.dropped ?? 0, ms: Math.round(performance.now() - modelStartedAt) }
    if (read && (read.accepted > 0 || read.parsed.cues.question || read.parsed.cues.outOfScope)) merged = mergeTurn(current, read.parsed, now, catalog)
  }
  const state = merged.state
  state.turn_count = current.turn_count + (options.isRetry ? 0 : 1)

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

  if (merged.kind === 'blocked') {
    await saveConversationState(sessionId, state)
    return blank(state, CANONICAL_OUT_OF_SCOPE_VI, 'out_of_scope')
  }
  if (merged.kind === 'question') {
    await saveConversationState(sessionId, state)
    return blank(state, await answerQuestion(merged.question, state, latest), 'platform_guidance')
  }

  // The reply: what was understood (or what changed), then one question.
  const lines: string[] = []
  if (state.craft_no_data && state.craft && merged.changed.includes('craft')) {
    lines.push(`Hiện chưa có xưởng ${state.craft} đã xác minh trên nền tảng.`)
  } else if (merged.kind === 'new_request' || !hasPrevious(current)) {
    const what = summary(state)
    if (what) lines.push(`Mình tìm xưởng ${what}.`)
  } else if (merged.kind === 'more') {
    lines.push('Mình tìm thêm các xưởng khác cùng yêu cầu.')
  } else if (merged.changed.length) {
    const said = merged.changed.map(slot => CHANGE_LABEL[slot]?.(state)).filter(Boolean)
    if (said.length) lines.push(`Mình đã cập nhật ${said.join(', ')}.`)
  }
  if (merged.dateMovedToNextMonth && state.date) lines.push(`Ngày ${Number(state.date.slice(8))} tháng này đã qua nên mình hiểu là ${dmy(state.date)}.`)
  if (state.audience === 'families_with_kids' && merged.changed.includes('audience')) {
    lines.push('Hoạt động cho bé tuỳ từng xưởng, bạn liên hệ xưởng để hỏi thêm chi tiết nhé.')
  }

  let follow = ''
  let pending: AitConversationState['pending_field']
  if (merged.unplacedNumber !== undefined) {
    follow = `Số ${merged.unplacedNumber} bạn gửi là số khách hay ngân sách mỗi người?`
  } else if (state.craft_no_data) {
    follow = askText('craft', state)
    pending = 'craft'
  } else {
    // A guessed group size is asked about once only.
    const confirmAsked = current.pending_field === 'confirm_group_size'
    const ask = nextAsk(confirmAsked ? { ...state, group_size_guessed: false } : state, merged.skipped)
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
      conversational_reply: postCheckReply(lines.join(' ') || (merged.search ? 'Mình tìm theo yêu cầu của đoàn.' : 'Mình chưa rõ yêu cầu, bạn nói thêm giúp mình nhé.')).message,
      intent: 'tour_matching',
      missing_primary: [],
      ...(merged.kind === 'new_request' ? { new_request: true } : {}),
      changed_slots: merged.changed,
    },
    tour_preference_profile: profiles[0]?.profile ?? null,
    tour_preference_profiles: profiles,
  }
}

function hasPrevious(state: AitConversationState): boolean {
  return Boolean(state.crafts?.length || state.villages?.length || state.group_size || state.budget_per_person || state.budget_amount_raw
    || state.date || state.origin || state.audience)
}
