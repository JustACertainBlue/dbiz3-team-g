/**
 * The "thinking" line of Ghép tour AI: one line that changes while the search runs, then one closed line above the
 * answer that opens the steps. Every step and number comes from `search_trace`, counted by the search that ran
 * (/api/ait/matching). A step that did not run is left out; without a trace nothing is shown.
 */
import type { SearchCriterion, SearchTrace } from '@/lib/ait/search-trace'

/** Shown while the message is being read, and while the search request runs. */
export const READING_TEXT = 'Đang đọc yêu cầu'
export const SEARCHING_TEXT = 'Đang tìm trải nghiệm phù hợp'
/** Shown when the steps are over and the written reply has not arrived yet. */
export const WRITING_TEXT = 'Đang viết câu trả lời'
/** How long each step stays on the changing line while the reply is still being written. */
export const STEP_MS = 380
/** Once the answer is ready each step left stays at most this long: four steps, so the answer waits under 1 second. */
export const READY_STEP_MS = 220

/** `live` is the text of the changing line; the first step has none, its text was shown while the message was read. */
export interface ThinkingStep { live?: string; done: string }
export interface ThinkingView { line: string; steps: ThinkingStep[] }

const CRITERION_TEXT: Record<SearchCriterion, string> = {
  craft: 'nghề', village: 'làng', guests: 'số khách', budget: 'ngân sách', excluded: 'phần đoàn muốn bỏ',
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0

const shortDate = (iso: string) => {
  const [, month, day] = iso.split('-')
  return `${Number(day)}/${Number(month)}`
}

export function thinkingView(body: any): ThinkingView | undefined {
  const trace = body?.search_trace as SearchTrace | null | undefined
  if (!trace || ![trace.considered, trace.skipped_shown, trace.fitting, trace.top, trace.more].every(isCount) || trace.considered === 0) return undefined

  const steps: ThinkingStep[] = []
  if (trace.understood) steps.push({ done: `Hiểu yêu cầu: ${trace.understood}` })
  // jade 22/12: the size of the whole catalog is not shown (it says little to the Agency and reads as a small platform).
  steps.push({
    live: 'Đang xem các trải nghiệm đã xác minh',
    done: `Xem các trải nghiệm đã xác minh${trace.skipped_shown > 0 ? `, bỏ ${trace.skipped_shown} trải nghiệm vừa gợi ý` : ''}`,
  })
  if (trace.date) {
    const day = shortDate(trace.date.wanted)
    steps.push({
      live: `Đang kiểm tra lịch ngày ${day}`,
      done: `Kiểm tra lịch ngày ${day}: ${trace.date.blocked > 0 ? `bỏ ${trace.date.blocked} trải nghiệm đã kín hoặc hết giờ nhận` : 'không trải nghiệm nào phải bỏ'}`,
    })
  }
  const criteria = (trace.criteria ?? []).map(item => item === 'budget' && trace.budget_widened_pct
    ? `${CRITERION_TEXT.budget} (nới tối đa ${trace.budget_widened_pct}%)`
    : CRITERION_TEXT[item]).filter(Boolean)
  if (criteria.length > 0) {
    steps.push({ live: `Đang lọc theo ${criteria.join(', ')}`, done: `Lọc theo ${criteria.join(', ')}: còn ${trace.fitting}` })
  }
  if (trace.top > 0) {
    steps.push({
      live: 'Đang chọn trải nghiệm hợp nhất',
      done: `Xếp theo độ hợp với đoàn: chọn ${trace.top}${trace.more > 0 ? `, gợi ý thêm ${trace.more}` : ''}`,
    })
  } else if (trace.fitting > 0) {
    steps.push({ live: 'Đang xếp theo độ hợp với đoàn', done: 'Xếp theo độ hợp với đoàn: chưa trải nghiệm nào đủ hợp' })
  }
  return {
    line: trace.top > 0 ? `Đã chọn ${trace.top} trải nghiệm hợp với đoàn` : 'Chưa có trải nghiệm phù hợp',
    steps,
  }
}

const wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) })

/** Shows the steps one after another. `ready` resolves when the answer could be shown; the steps left then go faster. */
export async function replaySteps(steps: readonly ThinkingStep[], show: (text: string) => void, ready: Promise<void>, alive: () => boolean): Promise<void> {
  for (const step of steps) {
    if (!step.live) continue
    if (!alive()) return
    show(step.live)
    await Promise.race([wait(STEP_MS), ready.then(() => wait(READY_STEP_MS))])
  }
}
