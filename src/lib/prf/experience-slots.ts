// Xưởng E2 (screen 32): the rules for the fixed time slots of an Experience (experience_slots). Pure functions: the service reads the
// rows inside the Provider lock (db/lock-keys.ts providerKey), asks planSlotChanges what to write, and writes in the same unit of work.
//
// The workshop sends only the start of each slot. The server derives:
//   label     "Ca sáng" / "Ca trưa" / "Ca chiều" / "Ca tối" from the start (same rule as booking/display.ts slotPeriod)
//   end       start + duration_minutes of the Experience (never past 23:59)
//   weekdays  the operating days of the Provider (provider_operating_hours) whose window contains the whole slot, computed at save
//             time (Q1 option c: not every consumer of a slot also checks the operating hours, so a slot must never be offered on a
//             day the workshop is closed). Editing the operating hours later does not move existing slots.
import { randomUUID } from 'node:crypto'
import type { DemoRow } from '../demo/types'
import { hanoiClock } from '../time/hanoi-time'
import { isoWeekdayInHanoi } from '../booking/operating-hours'
import { parseSlots } from '../explore/vocabulary'
import { LAST_MINUTE, SLOT_START, slotLabelFor, toClock, toMinutes } from './slot-times'

export class SlotRuleError extends Error {
  constructor(message: string, public statusCode: 400 | 409 = 400) { super(message) }
}

export { slotLabelFor }

/** The `slots` field of a request: a list of { start: 'HH:MM' }. Returns the start times, in the order sent. */
export function parseSlotStarts(value: unknown): string[] {
  if (!Array.isArray(value)) throw new SlotRuleError('Danh sách ca không hợp lệ.')
  return value.map(item => {
    const start = item && typeof item === 'object' ? (item as { start?: unknown }).start : undefined
    if (typeof start !== 'string' || !SLOT_START.test(start)) throw new SlotRuleError('Giờ bắt đầu của ca phải có dạng HH:MM, ví dụ 09:00.')
    return start
  })
}

/** provider_operating_hours rows: weekday (ISO), local_start, local_end. */
export type OperatingWindow = DemoRow

/** ISO weekdays (1 = Monday … 7 = Sunday) on which the whole slot lies inside one operating window. */
export function operatingWeekdays(hours: readonly OperatingWindow[], start: string, end: string): number[] {
  const from = toMinutes(start), to = toMinutes(end)
  return [...new Set(hours.filter(row => toMinutes(row.local_start) <= from && to <= toMinutes(row.local_end)).map(row => Number(row.weekday)))].sort((a, b) => a - b)
}

export interface PlannedSlot { slot_id: string; experience_id: string; label: string; start_time: string; end_time: string; weekdays: number[] }
export interface SlotPlan {
  insert: PlannedSlot[]
  update: Array<{ slot_id: string; end_time: string; weekdays: number[] }>
  remove: string[]
}

export interface PlanInput {
  experienceId: string
  /** Start times the workshop wants (the whole list). */
  starts: string[]
  durationMinutes: number
  /** True when duration_minutes changes in this save: every kept slot gets a new end (Q2). */
  durationChanged: boolean
  hours: readonly OperatingWindow[]
  /** Stored experience_slots rows of this Experience (empty on create). */
  existing: readonly DemoRow[]
  /** Bookings of this Experience that are On hold or Booked and start after now. */
  futureBookings: readonly DemoRow[]
}

/** How many future bookings sit on one stored slot: same start time of day (Hanoi) on a weekday the slot runs. */
export function lockedCount(slot: { start: string; weekdays: readonly number[] }, futureBookings: readonly DemoRow[]): number {
  return futureBookings.filter(row => hanoiClock(row.start_at) === slot.start && slot.weekdays.includes(isoWeekdayInHanoi(row.start_at))).length
}

const range = (start: string, end: string) => `${start}–${end}`

export function planSlotChanges(input: PlanInput): SlotPlan {
  const { starts, durationMinutes, hours } = input
  const seen = new Set<string>()
  for (const start of starts) {
    if (seen.has(start)) throw new SlotRuleError(`Ca ${start} bị trùng giờ bắt đầu với một ca khác.`)
    seen.add(start)
  }
  // Stored slots by start. The row is kept so an untouched slot keeps its slot_id and is not rewritten.
  const stored = new Map<string, { row: DemoRow; start: string; end: string; weekdays: number[] }>()
  for (const row of input.existing) {
    const [parsed] = parseSlots([row])
    if (parsed) stored.set(parsed.start, { row, start: parsed.start, end: parsed.end, weekdays: parsed.weekdays })
  }
  const plan: SlotPlan = { insert: [], update: [], remove: [] }

  // Removing or moving a slot that future bookings sit on is refused. A new duration re-times it (H17, decision 09/12): those
  // Bookings keep their own duration_minutes / end_at, and overlap / capacity checks read each Booking's stored end_at.
  for (const slot of stored.values()) {
    const count = lockedCount(slot, input.futureBookings)
    if (!count) continue
    if (!seen.has(slot.start)) throw new SlotRuleError(`Ca ${slot.start} đang có ${count} đoàn, không đổi được`, 409)
  }

  // The final list, used for the overlap check.
  const finalSlots: Array<{ start: string; end: string }> = []
  for (const start of [...starts].sort()) {
    const kept = stored.get(start)
    const keepsEnd = kept && !input.durationChanged
    const endMinutes = toMinutes(start) + durationMinutes
    if (!keepsEnd && endMinutes > LAST_MINUTE) throw new SlotRuleError(`Ca ${start} sẽ kết thúc sau nửa đêm. Hãy chọn giờ bắt đầu sớm hơn.`)
    const end = keepsEnd ? kept.end : toClock(endMinutes)
    finalSlots.push({ start, end })
    if (keepsEnd) continue
    const weekdays = operatingWeekdays(hours, start, end)
    if (!weekdays.length) throw new SlotRuleError(`Ca ${range(start, end)} nằm ngoài giờ hoạt động của xưởng. Hãy chọn giờ trong giờ hoạt động, hoặc cập nhật giờ hoạt động trước.`)
    if (kept) plan.update.push({ slot_id: kept.row.slot_id, end_time: `${end}:00`, weekdays })
    else plan.insert.push({ slot_id: randomUUID(), experience_id: input.experienceId, label: slotLabelFor(start), start_time: `${start}:00`, end_time: `${end}:00`, weekdays })
  }
  for (let index = 1; index < finalSlots.length; index += 1) {
    const previous = finalSlots[index - 1], current = finalSlots[index]
    if (toMinutes(current.start) < toMinutes(previous.end)) throw new SlotRuleError(`Ca ${range(current.start, current.end)} chồng lên ca ${range(previous.start, previous.end)}.`)
  }
  for (const slot of stored.values()) if (!seen.has(slot.start)) plan.remove.push(slot.row.slot_id)
  return plan
}
