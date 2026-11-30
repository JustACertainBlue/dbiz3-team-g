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
