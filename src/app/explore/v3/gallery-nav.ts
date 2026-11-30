// Navigation of the gallery lightbox (pure, so it can be tested without a browser).

/** Index after one step; the list is not circular, so it stays at both ends. */
export function stepIndex(index: number, direction: -1 | 1, count: number): number {
  return Math.min(Math.max(index + direction, 0), count - 1)
}

export type LightboxAction = { type: 'close' } | { type: 'go'; index: number } | null

/** What a key does in the open lightbox: Escape closes, the arrows step (nothing at the ends), the rest is ignored. */
export function lightboxKey(key: string, index: number, count: number): LightboxAction {
  if (key === 'Escape') return { type: 'close' }
  const direction = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0
  if (!direction) return null
  const next = stepIndex(index, direction, count)
  return next === index ? null : { type: 'go', index: next }
}
