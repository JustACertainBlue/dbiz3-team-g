// BK-25: Next.js routes are case-sensitive, so "/Ai-matching" (a phone keyboard capitalises the first letter)
// answered "This page could not be found". The first segment of a known page is lower-cased; the rest of the
// path (ids, names) is kept as typed. Returns null when nothing has to change.
const TOP_LEVEL = new Set([
  'account', 'admin', 'agency', 'ai-matching', 'explore', 'forgot-password', 'image-credits', 'login',
  'messages', 'provider', 'register', 'reset-password', 'schedule-calendar', 'village', 'villages',
])

export function canonicalPath(pathname: string): string | null {
  const match = /^\/([^/]+)(\/.*)?$/.exec(pathname)
  if (!match) return null
  const first = match[1]
  const lower = first.toLowerCase()
  if (first === lower || !TOP_LEVEL.has(lower)) return null
  return `/${lower}${match[2] ?? ''}`
}
