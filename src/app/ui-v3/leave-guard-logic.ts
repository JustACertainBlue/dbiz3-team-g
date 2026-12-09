// Pure logic of the "leave without saving" guard (H8): which clicks count as leaving the page, and the small gate that
// holds the pending move while the confirmation box is open. The React part is useLeaveGuard.tsx.

export interface ClickLike { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean }
export interface AnchorLike { href: string; target: string | null; hasDownload: boolean }

/** Path + query + hash to open when the click leaves the current page inside the app; null when the click does not leave it. */
export function internalNavigation(click: ClickLike, anchor: AnchorLike, here: string): string | null {
  if (click.defaultPrevented || click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return null
  if (anchor.hasDownload || (anchor.target && anchor.target !== '_self')) return null
  let target: URL, current: URL
  try { current = new URL(here); target = new URL(anchor.href, here) } catch { return null }
  if (target.origin !== current.origin) return null
  if (target.pathname === current.pathname && target.search === current.search) return null // same page (hash only)
  return `${target.pathname}${target.search}${target.hash}`
}

export interface LeaveGate {
  /** Runs `go` at once when nothing is unsaved (returns true); otherwise holds it and opens the box (returns false). */
  request(go: () => void): boolean
  /** "Ở lại": drop the held move. */
  stay(): void
  /** "Rời trang": run the held move. */
  leave(): void
  readonly open: boolean
}

export function createLeaveGate(isDirty: () => boolean, onOpenChange: (open: boolean) => void = () => {}): LeaveGate {
  let pending: (() => void) | null = null
  const close = () => { pending = null; onOpenChange(false) }
  return {
    get open() { return pending !== null },
    request(go) {
      if (!isDirty()) { go(); return true }
      pending = go; onOpenChange(true); return false
    },
    stay() { close() },
    leave() { const go = pending; close(); go?.() },
  }
}
