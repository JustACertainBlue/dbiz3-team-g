import { fold } from '@/lib/text/fold'

// Pure logic of the v3 combobox (kept apart so it is tested without a DOM).
export interface ComboOption { value: string; label: string }

/** Options whose label contains the text, ignoring case and accents; an empty text lists them all. Works on the list already loaded. */
export function filterOptions<T extends ComboOption>(options: readonly T[], text: string): T[] {
  const needle = fold(text)
  return needle ? options.filter(option => fold(option.label).includes(needle)) : [...options]
}

/** Next highlighted row after ArrowDown / ArrowUp; it wraps, and stays -1 on an empty list. */
export function moveActive(current: number, count: number, direction: 'up' | 'down'): number {
  if (count <= 0) return -1
  if (direction === 'down') return current < 0 || current >= count - 1 ? 0 : current + 1
  return current <= 0 ? count - 1 : current - 1
}

/** What the list of a combobox that loads its options from the server shows (Xưởng H8: "Công ty lữ hành" searches the server). */
export type RemoteListState = 'pending' | 'options' | 'empty' | 'none' | 'error'
export function remoteListState(input: { loaded: boolean; failed: boolean; text: string; count: number }): RemoteListState {
  if (input.failed) return 'error'
  if (input.count > 0) return 'options'
  if (!input.loaded) return 'pending'
  return input.text.trim() ? 'none' : 'empty'
}
