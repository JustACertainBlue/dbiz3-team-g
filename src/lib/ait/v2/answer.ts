// AI matching v2 — open answers (jade 22/12: "nếu user hỏi ngoài phạm vi AI biết nhưng vẫn thuộc việc gợi ý hoạt động và
// làng nghề trong hội thoại bình thường thì AI phải hiểu và trả lời"). A message the rules cannot answer well (a question
// about price, safety, hours, who a workshop suits, or a wish the rules call out of scope such as a pregnant guest) goes
// to the writing model with the facts of the workshops it is about. The model answers in a few sentences, says when it
// should search instead, or says the message is not about craft-village tours at all. Its answer is checked like the
// intro (no amount, number or place outside the facts, no superlative, no booking claim); a refused answer keeps the
// rule answer. Message text is never logged.
import { ConversationalAiService } from '@/lib/ai/llm-service'
import type { AitConversationState } from '@/lib/ait/conversation-state'
import { logger } from '@/lib/log'
import { factProblem } from './intro'

export const ANSWER_PROMPT_VERSION = 'v2-answer-2026-12-22'

const SYSTEM = `Bạn là trợ lý tư vấn tour trải nghiệm làng nghề Hà Nội cho công ty lữ hành. Xưng "mình", gọi người dùng là "bạn", tiếng Việt tự nhiên.
Bạn nhận JSON: "cau_hoi" (tin nhắn mới nhất), "yeu_cau_da_biet" (những gì đoàn đã nói trước đó), "xuong" (dữ liệu các xưởng liên quan: tên, làng, giá/người, thời lượng, loại hình, sức chứa, mô tả, thông tin thêm, hỏi đáp), "goi_y_tu_luat" (câu trả lời có sẵn từ dữ liệu, có thể rỗng).
Nhiệm vụ: hiểu ý người dùng và trả lời thẳng vào câu hỏi/nhu cầu, 2-4 câu.
- Mọi điều nói về xưởng (giá, thời lượng, hoạt động, độ tuổi, giờ…) chỉ lấy từ "xuong" hoặc "goi_y_tu_luat". Không bịa tên, giá, con số, địa điểm, giờ mở cửa.
- Được dùng hiểu biết thông thường để tư vấn (vd khách mang thai/người cao tuổi nên chọn hoạt động ngồi, thời lượng ngắn, tránh lò nung/hoá chất, hỏi xưởng trước), nhưng không khẳng định chắc chắn về an toàn hay sức khoẻ, không đưa lời khuyên y tế.
- Hỏi vì sao giá như vậy: giải thích bằng những gì giá bao gồm theo dữ liệu (thời lượng, nghệ nhân, vật liệu, sản phẩm mang về…).
- Không có dữ liệu để trả lời: nói thật là hồ sơ xưởng chưa ghi, gợi ý hỏi xưởng qua Chat với xưởng.
- Không nói đã đặt chỗ/đã xác nhận. Không dùng so sánh nhất (đẹp nhất, duy nhất…). Không hỏi lại quá một câu.
- Nếu tin nhắn thực chất là nhờ tìm/gợi ý hoạt động (vd "có hoạt động nào…", "gợi ý giúp…") thì đặt "search": true và để "answer" rỗng.
- Nếu tin nhắn hoàn toàn không liên quan đến du lịch, làng nghề, đoàn khách hay tour (vd thời tiết chứng khoán, làm thơ) thì đặt "out_of_scope": true và để "answer" rỗng.
Trả về JSON: {"answer":"...","search":false,"out_of_scope":false}`

export interface OpenAnswer {
  answer?: string
  search?: boolean
  outOfScope?: boolean
  problem?: string
  model?: string
}

const MAX_WORKSHOPS = 4

/** The facts the writer is given about each workshop (the same rows the cards come from). */
function workshopFacts(row: any) {
  return {
    ten: row.name,
    xuong: row.provider_name,
    lang: row.village_name,
    loai_hinh: row.category,
    gia_moi_nguoi: Number(row.price_per_person) || undefined,
    thoi_luong_phut: Number(row.duration_minutes) || undefined,
    toi_da_khach: Number(row.max_participants) || undefined,
    mo_ta: String(row.description ?? '').slice(0, 400),
    thong_tin_them: [...(row.experience_extra_info ?? []), ...(row.workshop_extra_info ?? [])].slice(0, 6),
    hoi_dap: [...(row.experience_faq ?? []), ...(row.workshop_faq ?? [])].slice(0, 6),
  }
}

/** Asks the writing model to answer one message from the given workshops. Undefined fields when off, slow or refused. */
export async function writeOpenAnswer(
  text: string,
  state: AitConversationState,
  summary: string,
  workshops: any[],
  ruleAnswer = '',
): Promise<OpenAnswer> {
  if (!ConversationalAiService.isConfigured()) return { problem: 'no_model' }
  const startedAt = performance.now()
  const attempt = Number(process.env.AIT_V2_ANSWER_MS) > 0 ? Number(process.env.AIT_V2_ANSWER_MS) : 6000
  const rows = workshops.slice(0, MAX_WORKSHOPS).map(workshopFacts)
  const input = {
    cau_hoi: text.slice(0, 500),
    yeu_cau_da_biet: summary || 'chưa có',
    ...(state.group_size ? { so_khach: state.group_size } : {}),
    xuong: rows,
    goi_y_tu_luat: ruleAnswer,
  }
  let out: OpenAnswer = {}
  try {
    const result = await ConversationalAiService.runJsonCall(SYSTEM, JSON.stringify(input), { timeout_ms: attempt, deadline_at: Date.now() + attempt, max_tokens: 500 }, 'write')
    if (!result) out = { problem: 'no_answer' }
    else {
      const start = result.text.indexOf('{')
      const parsed = JSON.parse(result.text.slice(start, result.text.lastIndexOf('}') + 1))
      out = { model: result.modelUsed }
      if (parsed?.out_of_scope === true) out.outOfScope = true
      else if (parsed?.search === true) out.search = true
      else if (typeof parsed?.answer === 'string' && parsed.answer.trim()) {
        const answer = parsed.answer.trim()
        const problem = answerProblem(answer, input)
        if (problem) out.problem = problem
        else out.answer = answer
      } else out.problem = 'empty'
    }
  } catch {
    out = { problem: 'bad_json' }
  }
  logger.info('[AIT] v2 open answer', {
    prompt: ANSWER_PROMPT_VERSION,
    model: out.model ?? 'none',
    outcome: out.answer ? 'shown' : out.search ? 'search' : out.outOfScope ? 'out_of_scope' : out.problem,
    workshops: rows.length,
    duration_ms: Math.round(performance.now() - startedAt),
  })
  return out
}

/** Why an answer is refused: the intro's checks, with a longer limit and at most one question. */
export function answerProblem(answer: string, facts: unknown): string | undefined {
  if (answer.length < 10) return 'empty'
  if (answer.length > 700) return 'too_long'
  if ((answer.match(/[?？]/g) ?? []).length > 1) return 'two_questions'
  return factProblem(answer, { requirements: {}, experiences: [] }, facts)
}
