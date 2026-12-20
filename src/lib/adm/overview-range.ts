// Admin overview period (?from=&to=, Hanoi days, both included). Pure: the server page and the date fields share the limit.
export const MAX_RANGE_DAYS = 31
/** spec-ADM FR-004: "Default: Last 30 days". */
const DEFAULT_DAYS = 30
export const RANGE_LIMIT_MESSAGE = `Chỉ chọn được trong vòng ${MAX_RANGE_DAYS} ngày`

const DAY_MS = 86_400_000
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS
const addDays = (iso: string, days: number) => new Date((dayNumber(iso) + days) * DAY_MS).toISOString().slice(0, 10)
const validDate = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(dayNumber(v)) ? v : undefined)

/** Number of days from one date to the other, both counted. */
export const rangeDays = (from: string, to: string) => Math.abs(dayNumber(to) - dayNumber(from)) + 1

/** A longer range (typed in the URL) is cut to the last MAX_RANGE_DAYS days of it. */
export function resolveRange(today: string, from?: string, to?: string) {
  let t = validDate(to) ?? today
  let f = validDate(from) ?? addDays(t, 1 - DEFAULT_DAYS)
  if (f > t) [f, t] = [t, f]
  if (rangeDays(f, t) > MAX_RANGE_DAYS) f = addDays(t, 1 - MAX_RANGE_DAYS)
  return { from: f, to: t }
}
