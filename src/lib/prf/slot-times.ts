// Pure helpers shared by the server rules (experience-slots.ts) and the form (screen 32): no Node imports, safe in the browser bundle.

/** "Ca sáng" before 11:00, "Ca trưa" 11:00–13:59, "Ca chiều" before 17:00, else "Ca tối" (start time HH:MM, Hanoi). Same rule as booking/display.ts slotPeriod. */
export function slotLabelFor(start: string): 'Ca sáng' | 'Ca trưa' | 'Ca chiều' | 'Ca tối' {
  const hour = Number(start.slice(0, 2))
  return hour < 11 ? 'Ca sáng' : hour < 14 ? 'Ca trưa' : hour < 17 ? 'Ca chiều' : 'Ca tối'
}
export const SLOT_START = /^([01]\d|2[0-3]):[0-5]\d$/
export const toMinutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))
export const toClock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
export const LAST_MINUTE = 23 * 60 + 59
/** End time of a slot that starts at `start` and lasts `duration` minutes (may be past midnight: check with slotProblem). */
export const slotEnd = (start: string, duration: number) => toClock(toMinutes(start) + duration)

/** First problem of a list of start times, or null. The server (experience-slots.ts) repeats these checks and also checks the operating hours. */
export function slotProblem(starts: readonly string[], duration: number): string | null {
  if (starts.some(start => !SLOT_START.test(start))) return 'Chọn giờ bắt đầu cho mọi ca.'
  const sorted = [...starts].sort()
  for (let index = 0; index < sorted.length; index += 1) {
    if (toMinutes(sorted[index]) + duration > LAST_MINUTE) return `Ca ${sorted[index]} sẽ kết thúc sau nửa đêm. Hãy chọn giờ bắt đầu sớm hơn.`
    if (index === 0) continue
    const previous = sorted[index - 1]
    if (previous === sorted[index]) return `Ca ${previous} bị trùng giờ bắt đầu với một ca khác.`
    if (toMinutes(sorted[index]) < toMinutes(previous) + duration) return `Ca ${sorted[index]}–${slotEnd(sorted[index], duration)} chồng lên ca ${previous}–${slotEnd(previous, duration)}.`
  }
  return null
}
