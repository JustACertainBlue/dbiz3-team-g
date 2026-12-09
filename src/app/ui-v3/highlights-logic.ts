// Highlights block (design 07/12, "Điểm nổi bật"): always exactly four items; limits 80 / 160 characters (spec: provider_profiles.highlights).
export const HIGHLIGHT_COUNT = 4
export interface HighlightItem { title: string; sub: string }

export const padHighlights = (items: ReadonlyArray<Partial<HighlightItem>>, count = HIGHLIGHT_COUNT): HighlightItem[] =>
  Array.from({ length: count }, (_, index) => ({ title: items[index]?.title ?? '', sub: items[index]?.sub ?? '' }))

const isBlank = (items: readonly HighlightItem[]) => items.every(item => !item.title.trim() && !item.sub.trim())

/** Items to edit: when none is filled yet, the computed values are filled in (first edit); otherwise what is there. */
export const startEditing = (items: readonly HighlightItem[], prefill: ReadonlyArray<Partial<HighlightItem>> = []): HighlightItem[] =>
  isBlank(items) && prefill.length ? padHighlights(prefill, items.length || HIGHLIGHT_COUNT) : [...items]

/** What view mode shows: the typed items, or the computed ones while nothing is typed (as the public page does). */
export const viewHighlights = (items: readonly HighlightItem[], prefill: ReadonlyArray<Partial<HighlightItem>> = []): HighlightItem[] =>
  (isBlank(items) ? padHighlights(prefill) : [...items]).filter(item => item.title.trim())
