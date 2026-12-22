import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { READING_TEXT, SEARCHING_TEXT, STEP_MS, replaySteps, thinkingView } from '@/app/ai-matching/thinking'

// The changing "thinking" line of Ghép tour AI (jade 22/12): one line while searching, one closed line afterwards,
// the steps only on click. Every step and number comes from the search that ran.
const TRACE = {
  understood: 'Gốm, cho 20 khách',
  considered: 40,
  skipped_shown: 0,
  date: { wanted: '2026-12-26', blocked: 3 },
  criteria: ['craft', 'guests', 'budget'],
  fitting: 4,
  top: 3,
  more: 5,
}
const steps = (trace: unknown) => thinkingView({ search_trace: trace })?.steps.map(step => step.done)

describe('thinkingView', () => {
  it('gives the closed line and one line per step that ran, with the numbers of the search', () => {
    const view = thinkingView({ search_trace: TRACE })!
    expect(view.line).toBe('Đã xét 40 trải nghiệm, chọn 3')
    expect(view.steps.map(step => step.done)).toEqual([
      'Hiểu yêu cầu: Gốm, cho 20 khách',
      'Xem 40 trải nghiệm đã xác minh',
      'Kiểm tra lịch ngày 26/12: bỏ 3 trải nghiệm đã kín hoặc hết giờ nhận',
      'Lọc theo nghề, số khách, ngân sách: còn 4',
      'Xếp theo độ hợp với đoàn: chọn 3, gợi ý thêm 5',
    ])
  })

  it('does not go back to "Đang đọc yêu cầu" in the replay: that text was already shown while the message was read', () => {
    const view = thinkingView({ search_trace: TRACE })!
    expect(view.steps[0].live).toBeUndefined()
    expect(view.steps.map(step => step.live)).not.toContain(READING_TEXT)
  })

  it('leaves out the steps that did not run', () => {
    expect(steps({ ...TRACE, understood: '', date: undefined, criteria: [], more: 0 })).toEqual([
      'Xem 40 trải nghiệm đã xác minh',
      'Xếp theo độ hợp với đoàn: chọn 3',
    ])
  })

  it('says when no day was blocked, when cards just shown were skipped and when the budget was widened', () => {
    const lines = steps({ ...TRACE, skipped_shown: 5, date: { wanted: '2026-12-26', blocked: 0 }, budget_widened_pct: 10 })!
    expect(lines).toContain('Xem 40 trải nghiệm đã xác minh, bỏ 5 trải nghiệm vừa gợi ý')
    expect(lines).toContain('Kiểm tra lịch ngày 26/12: không trải nghiệm nào phải bỏ')
    expect(lines).toContain('Lọc theo nghề, số khách, ngân sách (nới tối đa 10%): còn 4')
  })

  it('does not claim a choice when nothing fits', () => {
    const view = thinkingView({ search_trace: { ...TRACE, fitting: 0, top: 0, more: 0 } })!
    expect(view.line).toBe('Đã xét 40 trải nghiệm, chưa có trải nghiệm phù hợp')
    expect(view.steps.at(-1)!.done).toBe('Lọc theo nghề, số khách, ngân sách: còn 0')
  })

  it('gives nothing without a usable trace, so the cards show as before', () => {
    for (const body of [undefined, null, {}, { search_trace: null }, { search_trace: { considered: '40' } }, { search_trace: { considered: 0, fitting: 0, top: 0 } }]) {
      expect(thinkingView(body)).toBeUndefined()
    }
  })

  it('the whole replay takes under 2 seconds', () => {
    expect(thinkingView({ search_trace: TRACE })!.steps.length * STEP_MS).toBeLessThan(2000)
  })
})

describe('replaySteps: the steps add less than 1 second to an answer that is ready (jade 22/12)', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const steps = thinkingView({ search_trace: TRACE })!.steps
  const live = steps.flatMap(step => step.live ?? [])

  /** Runs the replay with the answer ready after `readyAt` ms; returns what was shown and when the replay ended. */
  async function run(readyAt: number, alive = () => true) {
    const shown: string[] = []
    const started = Date.now()
    let ended = -1
    const ready = new Promise<void>(resolve => { setTimeout(resolve, readyAt) })
    void replaySteps(steps, text => shown.push(text), ready, alive).then(() => { ended = Date.now() - started })
    await vi.advanceTimersByTimeAsync(10_000)
    return { shown, ended }
  }

  it.each([0, 100, 300, 500, 900, 1300])('answer ready after %i ms: every step is shown and the answer waits under 1 second', async readyAt => {
    const { shown, ended } = await run(readyAt)
    expect(shown).toEqual(live)
    expect(ended - readyAt).toBeLessThan(1000)
  })

  it('answer still being written: each step keeps its full time', async () => {
    expect((await run(5000)).ended).toBe(live.length * STEP_MS)
  })

  it('stops when another conversation is opened', async () => {
    let calls = 0
    expect((await run(5000, () => ++calls <= 2)).shown).toEqual(live.slice(0, 2))
  })
})

describe('screen wiring', () => {
  const page = readFileSync('src/app/ai-matching/page.tsx', 'utf8')
  const css = readFileSync('src/app/ai-matching/ai-matching.css', 'utf8')
  it('shows one changing line, and the steps only inside a closed <details>', () => {
    expect(READING_TEXT).toBe('Đang đọc yêu cầu')
    expect(SEARCHING_TEXT).toBe('Đang tìm trải nghiệm phù hợp')
    expect(page).not.toContain('AI đang phân tích yêu cầu và đối chiếu')
    expect(page).toContain('{reloading ? \'Đang tải lại gợi ý…\' : thinkingText}')
    expect(page).toMatch(/<details className="aim__think">\s*<summary>/)
  })
  it('the dots stand still when the device asks for less motion', () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\)[^}]*\.aim__dots i \{ animation: none/)
  })
})
