// AI matching v2 — milestone 7, widened in step 4 (jade 16/12, "Flash hiểu ý, Hydrogen viết"): after the cards are on
// screen, the writing model (GEMINI_WRITE_MODEL, default gemini-3.5-flash-lite since 17/12, raced with Groq) rewrites the short template intro as one or two natural
// sentences and adds one line after the cards. The facts are the cards, the catalog rows behind them and the customer's
// soft ideas (with the words they came from). Step 4 Q2: while the machine still asks for the group size or the date,
// the line after the cards is a suggestion, never a question; when every criterion is known it may be one open question.
// Every text is checked before it is shown (no booking claim or leak, no amount, number or place outside the facts, no
// superlative the data cannot back). Anything that fails keeps the template.
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { postCheckReply, hasUnknownAmount } from '@/lib/ai/postcheck'
import type { ReasonJob } from '@/lib/matching/recommendation-service'
import { fold } from './normalize'
import { loadExperiences } from '@/lib/db/seed-loader'
import type { SoftPrefs } from './soft'

export const INTRO_PROMPT_VERSION = 'v2-write-2026-12-16'

const SYSTEM = `Bạn là trợ lý tư vấn tour làng nghề Hà Nội cho công ty lữ hành. Xưng "mình", gọi khách là "bạn", tiếng Việt tự nhiên, thân thiện.
Bạn nhận JSON gồm yêu cầu của khách, các mong muốn mềm (kèm câu chữ khách đã nói) và các xưởng vừa hiện trên thẻ (kèm mô tả).
Viết:
- "intro": 1-2 câu mở đầu nói mình đã hiểu khách muốn gì (nhắc các mong muốn mềm nếu có) và vì sao các xưởng này hợp. Không hỏi lại khách.
- "note": 1 câu sau thẻ. Nếu "may_ask" = false thì là một gợi ý hữu ích, KHÔNG phải câu hỏi (vd gợi ý ghép thêm hoạt động có trong danh sách xưởng, chia nhóm khi đoàn đông hơn sức chứa, hỏi xưởng về chỗ ngồi hay độ tuổi phù hợp). Nếu "may_ask" = true thì là đúng một câu hỏi gợi mở dựa trên các xưởng này. Không có gì hữu ích thì để "".
"pickup_point" là điểm đón khách, KHÔNG phải nơi có làng nghề hay xưởng; đừng viết xưởng ở đó.
Chỉ dùng thông tin trong JSON. Không bịa tên, giá, con số, địa điểm, cảnh vật. Không dùng so sánh nhất (đẹp nhất, độc đáo nhất, duy nhất…) nếu dữ liệu không có.
Nếu khách muốn chụp ảnh: không khẳng định "cảnh đẹp"; có thể nói không gian làng nghề khác cảnh thiên nhiên nhưng có nét riêng hợp để chụp ảnh, chỉ dựa trên mô tả xưởng (khu phơi, khung cửi, bàn xoay…).
Không nói đã đặt chỗ hay đã xác nhận.
Trả về JSON: {"intro":"...","note":"..."}`

/** Access and facilities nobody has entered in the data (folded). */
const UNVERIFIED_CLAIMS = ['do xe', 'bai xe', 'di bo', 'thang may', 'xe lan', 'nha ve sinh', 'dieu hoa', 'wifi', 'bac thang', 'loi di', 'gan cua', 'mai che', 'phong cho']

const SUPERLATIVE = /(?:đẹp|hay|độc đáo|độc lạ|lạ|nổi tiếng|tuyệt|đặc sắc|chuẩn|xịn) nhất|duy nhất|cảnh đẹp|view đẹp|tuyệt đẹp/iu

/** Every number written anywhere in the facts and requirements (prices, group size, counts, dates). */
function knownNumbers(value: unknown, out: number[] = []): number[] {
  if (typeof value === 'number' && Number.isFinite(value)) out.push(value)
  else if (typeof value === 'string') for (const m of value.matchAll(/\d+(?:[.,]\d{3})*/g)) out.push(Number(m[0].replace(/[.,]/g, '')))
  else if (Array.isArray(value)) value.forEach(item => knownNumbers(item, out))
  else if (value && typeof value === 'object') Object.values(value).forEach(item => knownNumbers(item, out))
  return out
}

/** jade 1/1/2027: "tham quan làng nghề tại Cầu Giấy" when Cầu Giấy is only the pickup and the workshops are in Chuông. */
function pickupAsPlace(text: string, job: Pick<ReasonJob, 'requirements' | 'experiences'>): boolean {
  const pickup = typeof job.requirements?.pickup_point === 'string' ? fold(job.requirements.pickup_point) : ''
  if (!pickup || fold(JSON.stringify(job.experiences)).includes(pickup)) return false
  const said = fold(text)
  if (/\bo (?:day|khu vuc nay)\b/.test(said)) return true
  return said.split(pickup).slice(0, -1).some(before => !/\b(?:don|tu|xuat phat|khoi hanh|cach|roi)\b[^.,;]{0,24}$/.test(before))
}

/** Every workshop shown takes the whole group, so advice to split it is wrong. */
function fitsEveryCard(job: Pick<ReasonJob, 'requirements' | 'experiences'>): boolean {
  const group = Number(job.requirements?.group_size)
  const places = job.experiences.map(item => Number(item.facts.capacity)).filter(value => value > 0)
  return group > 0 && places.length > 0 && group <= Math.min(...places)
}

/** Why an intro is refused, or undefined when it may be shown. */
export function introProblem(intro: string, job: Pick<ReasonJob, 'requirements' | 'experiences'>, extraFacts: unknown = {}, limit = 320): string | undefined {
  const text = intro.trim()
  if (text.length < 10) return 'empty'
  if (text.length > limit) return 'too_long'
  if (/[?？]/.test(text)) return 'question'
  if (pickupAsPlace(text, job)) return 'pickup_as_place'
  return factProblem(text, job, extraFacts)
}

/** Why the line after the cards is refused (step 4 Q2: a question only when the machine asks nothing). */
export function noteProblem(note: string, mayAsk: boolean, job: Pick<ReasonJob, 'requirements' | 'experiences'>, extraFacts: unknown = {}): string | undefined {
  const text = note.trim()
  if (text.length < 10) return 'empty'
  if (text.length > 240) return 'too_long'
  const marks = (text.match(/[?？]/g) ?? []).length
  if (!mayAsk && marks > 0) return 'question'
  if (mayAsk && (marks > 1 || (marks === 1 && !/[?？]\s*$/.test(text)))) return 'two_questions'
  if (pickupAsPlace(text, job)) return 'pickup_as_place'
  if (/\bchia (?:doan|nhom|lam|thanh|nho|ca)\b/.test(fold(text)) && fitsEveryCard(job)) return 'needless_split'
  return factProblem(text, job, extraFacts)
}

export function factProblem(text: string, job: Pick<ReasonJob, 'requirements' | 'experiences'>, extraFacts: unknown): string | undefined {
  if (!postCheckReply(text).ok) return 'unsafe'
  if (SUPERLATIVE.test(text)) return 'superlative'
  // jade 22/12: "các xưởng đều có khoảng thời gian đi bộ ngắn từ chỗ đỗ xe… chọn xe 16 chỗ" was not in any data.
  // Access and facility claims are kept only when the facts say so.
  const factText = fold(JSON.stringify([job.requirements, job.experiences, extraFacts]))
  const folded = fold(text)
  for (const word of UNVERIFIED_CLAIMS) {
    const said = new RegExp(`\\b${word}\\b`)
    if (said.test(folded) && !said.test(factText)) return 'unverified_claim'
  }
  if (/\bxe \d+ cho\b/.test(folded)) return 'unverified_claim'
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

export interface WriteContext {
  /** The machine's follow-up question on screen ("Đoàn mình có bao nhiêu người?"); none = the writer may ask one. */
  followUp?: string
  soft?: SoftPrefs
  groupSize?: number
}

const SOFT_LABEL: Record<string, string> = {
  price_level: 'mức chi phí', kinds: 'kiểu trải nghiệm', avoid_kinds: 'kiểu không muốn', storytelling: 'muốn nghe kể chuyện nghề',
  take_home: 'muốn có sản phẩm mang về', max_minutes: 'thời lượng tối đa (phút)', photo: 'muốn chụp ảnh', culture: 'muốn tìm hiểu văn hoá',
}

/** What the writer is given (cards with their catalog rows, wishes, template) and the facts its text is checked against. */
export async function introInput(job: ReasonJob, templateIntro: string, context: WriteContext = {}) {
  const rows = new Map((await loadExperiences()).map(row => [row.experience_id, row]))
  const cards = job.experiences.slice(0, 5).map(item => {
    const row = rows.get(item.experience_id) as Record<string, any> | undefined
    return { ...item.facts, ...(row ? { category: row.category, duration_minutes: row.duration_minutes, description: String(row.description ?? '').slice(0, 280) } : {}) }
  })
  const handsOnMax = Math.max(0, ...[...rows.values()].filter(row => row.category === 'Workshop/Hands-on').map(row => Number(row.max_participants) || 0))
  const soft = context.soft
    ? Object.fromEntries(Object.entries(context.soft).filter(([key]) => key !== 'quotes').map(([key, value]) => [SOFT_LABEL[key] ?? key, value]))
    : undefined
  const mayAsk = !context.followUp
  const input = {
    yeu_cau: job.requirements,
    ...(context.groupSize ? { so_khach: context.groupSize } : {}),
    ...(soft ? { mong_muon_mem: soft, cau_chu_cua_khach: context.soft?.quotes ?? [] } : {}),
    loi_dan_mau: templateIntro,
    ...(context.followUp ? { cau_hoi_cua_may: context.followUp } : {}),
    may_ask: mayAsk,
    // Only for a group larger than any hands-on session: otherwise the writer told a group of 10 to split.
    suc_chua_toi_da_xuong_tu_tay_lam: context.groupSize && handsOnMax && context.groupSize > handsOnMax ? handsOnMax : undefined,
    xuong: cards,
  }
  const extra = { templateIntro, cards, handsOnMax, groupSize: context.groupSize, groups: context.groupSize && handsOnMax ? Math.ceil(context.groupSize / handsOnMax) : undefined }
  return { input, extra, mayAsk }
}

/** The same writer, for streaming (jade 18/12): plain text so each sentence can be checked and shown as it arrives. */
export const STREAM_SYSTEM = SYSTEM.replace(/Trả về JSON:[^\n]*$/, `Trả về văn bản thuần, KHÔNG JSON, không markdown:
- Trước hết là phần intro: 2-3 câu, mỗi câu kết thúc bằng dấu chấm. Nói mình hiểu đoàn muốn gì và vì sao các xưởng này hợp (kiểu hoạt động, thời lượng, sản phẩm mang về… lấy từ JSON).
- Nếu có note: xuống dòng, viết "GỢI Ý:" rồi đến câu note trên cùng một dòng.`)

/** The natural intro and the line after the cards; each is undefined when the model is off, slow, or its text fails a check. */
export async function writeIntro(job: ReasonJob, templateIntro: string, context: WriteContext = {}): Promise<{ intro?: string; note?: string; problem?: string; noteProblem?: string; model?: string }> {
  if (!ConversationalAiService.isConfigured() || job.experiences.length === 0) return { problem: 'no_model' }
  const attempt = Number(process.env.AIT_V2_INTRO_MS) > 0 ? Number(process.env.AIT_V2_INTRO_MS) : 6000
  const { input, extra, mayAsk } = await introInput(job, templateIntro, context)
  const result = await ConversationalAiService.runJsonCall(SYSTEM, JSON.stringify(input), { timeout_ms: attempt, deadline_at: Date.now() + attempt, max_tokens: 400 }, 'write')
  if (!result) return { problem: 'no_answer' }
  let parsed: { intro?: unknown; note?: unknown }
  try {
    const start = result.text.indexOf('{')
    parsed = JSON.parse(result.text.slice(start, result.text.lastIndexOf('}') + 1))
  } catch {
    return { problem: 'bad_json', model: result.modelUsed }
  }
  const out: { intro?: string; note?: string; problem?: string; noteProblem?: string; model?: string } = { model: result.modelUsed }
  if (typeof parsed.intro === 'string') {
    const problem = introProblem(parsed.intro, job, extra)
    if (problem) out.problem = problem
    else out.intro = parsed.intro.trim()
  } else out.problem = 'bad_json'
  if (typeof parsed.note === 'string' && parsed.note.trim()) {
    const problem = noteProblem(parsed.note, mayAsk, job, extra)
    if (problem) out.noteProblem = problem
    else out.note = parsed.note.trim()
  }
  return out
}
