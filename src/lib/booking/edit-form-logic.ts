// Pure rules of the workshop "Sửa đặt chỗ" form (BKG144, design 07-sua-dat-cho, Xưởng H12).

export interface EditValues { date: string; slotStart: string; guests: number; perGuest: string; discount: string; conditions: string }
export interface EditSlot { start: string; end: string; label: string }

/** Which fields really differ from the values the form opened with (changing back to the old value is no change). */
export function changedFields(initial: EditValues, current: EditValues): (keyof EditValues)[] {
  const same = (key: keyof EditValues) => key === 'conditions' ? initial.conditions.trim() === current.conditions.trim() : initial[key] === current[key]
  return (Object.keys(initial) as (keyof EditValues)[]).filter(key => !same(key))
}

export const slotLabel = (slot: EditSlot) => `${slot.label} ${slot.start}–${slot.end}`.trim()

/** Options of the "Ca" select. A current start that belongs to no slot stays selectable, so the form never moves it silently. */
export function slotChoices(slots: readonly EditSlot[], currentStart: string): { value: string; label: string }[] {
  const options = slots.map(slot => ({ value: slot.start, label: slotLabel(slot) }))
  if (slots.length && !slots.some(slot => slot.start === currentStart)) options.push({ value: currentStart, label: `${currentStart} · không thuộc ca nào` })
  return options.sort((a, b) => a.value.localeCompare(b.value))
}

/** Only "Chờ thanh toán" (status On hold) can be edited. Anything else opened at /edit goes back to the detail page. */
export const canEditStatus = (status: string) => status === 'On hold'
export const editBlockedRedirect = (status: string, backHref: string): string | null => canEditStatus(status) ? null : `${backHref}?edit=blocked`

const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
/** "21:24, Thứ Sáu 11/12" from a stored hold deadline (Hanoi time); '' when there is none. */
export function holdUntilText(clock: string, date: string): string {
  if (!clock || !date) return ''
  return `${clock}, ${WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${date.slice(8, 10)}/${date.slice(5, 7)}`
}
const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))
/** Length in minutes of the chosen slot, or null when the start belongs to no slot (the booking keeps its own length). */
export const slotMinutes = (slots: readonly EditSlot[], start: string): number | null => { const slot = slots.find(item => item.start === start); return slot ? minutes(slot.end) - minutes(slot.start) : null }
