// After a logout, Back must not show the screens from before it (human request 2026-12-18). A page cannot delete browser
// history, so logout remembers the keys of those entries (Navigation API; per tab, like the history itself) and each one
// is replaced with Guest Explore when the user reaches it. Entries opened after the logout are not in the list.
export const AFTER_LOGOUT_HREF = '/explore'
const STORAGE_KEY = 'hab-logged-out-history'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
type Tab = {
  sessionStorage: Store
  location: { replace(href: string): void }
  /** Missing in older browsers: there Back behaves as before. */
  navigation?: { entries(): Array<{ key: string }>; currentEntry: { key: string; index: number } | null }
}

/** Call at logout, before the current page is replaced with Guest Explore. */
export function rememberLoggedOutHistory(tab: Tab) {
  const current = tab.navigation?.currentEntry
  if (!tab.navigation || !current) return
  const keys = tab.navigation.entries().slice(0, current.index).map(entry => entry.key)
  tab.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(keys))
}

/** Replaces the current entry with Guest Explore when it is from before the logout; returns whether it did. */
export function leaveLoggedOutHistory(tab: Tab): boolean {
  const key = tab.navigation?.currentEntry?.key
  const saved = tab.sessionStorage.getItem(STORAGE_KEY)
  if (!key || !saved) return false
  const keys = JSON.parse(saved) as string[]
  if (!keys.includes(key)) return false
  // A replaced entry keeps its key, so drop it: the entry is Guest Explore from now on.
  tab.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(keys.filter(saved => saved !== key)))
  tab.location.replace(AFTER_LOGOUT_HREF)
  return true
}

/** Call once the user is signed in again. */
export function forgetLoggedOutHistory(tab: Tab) {
  tab.sessionStorage.removeItem(STORAGE_KEY)
}
