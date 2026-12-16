// AI matching v2 — milestone 7: after the cards are on screen, the model rewrites the short template intro as one or two
// natural sentences, from the same facts the reasons use (cards first, AI after). The text is checked before it is
// shown: no booking claim or leak, no money amount, number or place that is not in the facts, no question (the follow-up
// question stays the machine's), at most 280 characters. Anything that fails keeps the template intro.
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { postCheckReply, hasUnknownAmount } from '@/lib/ai/postcheck'
import type { ReasonJob } from '@/lib/matching/recommendation-service'
import { fold } from './normalize'

export const INTRO_PROMPT_VERSION = 'v2-intro-2026-12-16'

const SYSTEM = `Bạn là trợ lý tư vấn tour làng nghề Hà Nội cho công ty lữ hành. Viết 1-2 câu tiếng Việt tự nhiên, thân thiện, xưng "mình", gọi khách là "bạn", để giới thiệu các xưởng vừa được gợi ý.
Chỉ dùng thông tin trong JSON. Không bịa tên, giá, con số, địa điểm. Không hỏi lại khách. Không nói đã đặt chỗ hay đã xác nhận.
Trả về JSON: {"intro":"..."}`

/** Every number written anywhere in the facts and requirements (prices, group size, counts, dates). */
function knownNumbers(value: unknown, out: number[] = []): number[] {
  if (typeof value === 'number' && Number.isFinite(value)) out.push(value)
  else if (typeof value === 'string') for (const m of value.matchAll(/\d+(?:[.,]\d{3})*/g)) out.push(Number(m[0].replace(/[.,]/g, '')))
  else if (Array.isArray(value)) value.forEach(item => knownNumbers(item, out))
  else if (value && typeof value === 'object') Object.values(value).forEach(item => knownNumbers(item, out))
  return out
}

/** Why an intro is refused, or undefined when it may be shown. */
export function introProblem(intro: string, job: Pick<ReasonJob, 'requirements' | 'experiences'>, extraFacts: unknown = {}): string | undefined {
  const text = intro.trim()
  if (text.length < 10) return 'empty'
  if (text.length > 280) return 'too_long'
  if (/[?？]/.test(text)) return 'question'
  if (!postCheckReply(text).ok) return 'unsafe'
  const known = knownNumbers([job.requirements, job.experiences, extraFacts, job.experiences.length])
  if (hasUnknownAmount(text, known)) return 'unknown_amount'
  const knownFolded = new Set(known.map(n => String(Math.round(n))))
  for (const m of text.matchAll(/\d+(?:[.,]\d{3})*/g)) {
    const n = m[0].replace(/[.,]/g, '')
    if (!knownFolded.has(n) && !knownFolded.has(String(Number(n) * 1000))) return 'unknown_number'
  }
  // A capitalised place-like name must appear in the facts ("làng Bát Tràng", a workshop name).
  const facts = fold(JSON.stringify([job.requirements, job.experiences, extraFacts]))
  for (const m of text.matchAll(/(?:làng|xưởng|ở|tại)\s+((?:\p{Lu}[\p{L}]*\s?){1,4})/gu)) {
    if (!facts.includes(fold(m[1].trim()))) return 'unknown_place'
  }
  return undefined
}

/** The natural intro, or undefined when the model is off, slow, or its text fails a check. */
export async function writeIntro(job: ReasonJob, templateIntro: string): Promise<{ intro?: string; problem?: string; model?: string }> {
  if (!ConversationalAiService.isConfigured() || job.experiences.length === 0) return { problem: 'no_model' }
  const attempt = Number(process.env.AIT_V2_INTRO_MS) > 0 ? Number(process.env.AIT_V2_INTRO_MS) : 5000
  const input = {
    yeu_cau: job.requirements,
    loi_dan_mau: templateIntro,
    xuong: job.experiences.slice(0, 5).map(item => item.facts),
  }
  const result = await ConversationalAiService.runJsonCall(SYSTEM, JSON.stringify(input), { timeout_ms: attempt, deadline_at: Date.now() + attempt, max_tokens: 220 })
  if (!result) return { problem: 'no_answer' }
  let intro: unknown
  try {
    const start = result.text.indexOf('{')
    intro = JSON.parse(result.text.slice(start, result.text.lastIndexOf('}') + 1)).intro
  } catch {
    return { problem: 'bad_json', model: result.modelUsed }
  }
  if (typeof intro !== 'string') return { problem: 'bad_json', model: result.modelUsed }
  const problem = introProblem(intro, job, { templateIntro })
  return problem ? { problem, model: result.modelUsed } : { intro: intro.trim(), model: result.modelUsed }
}
