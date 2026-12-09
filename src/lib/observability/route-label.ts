import { ROUTE_TEMPLATES } from './route-templates'

// The `route` label of every HTTP metric and access-log line. Only labels from a fixed list can come out, so no id, slug,
// query string or attacker-chosen path ever becomes a time series.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STATIC_FILE = /\.(?:ico|png|jpe?g|webp|avif|gif|svg|css|js|map|woff2?|ttf|otf|txt|xml|webmanifest)$/i
const MAX_PATH = 300
/** Redirects declared in next.config.mjs whose source page no longer exists. */
const REDIRECT_TEMPLATES = ['/provider/[providerId]/schedule']

const pathOf = (url: string) => url.split(/[?#]/, 1)[0]

/** Path without query or hash, UUID → :id, whole numbers → :n, no trailing slash. */
export function normalizePath(url: string): string {
  const segments = pathOf(url).split('/').filter((segment, index) => index === 0 || segment !== '')
    .map(segment => (UUID.test(segment) ? ':id' : /^\d+$/.test(segment) ? ':n' : segment))
  return segments.join('/') || '/'
}

interface Compiled { segments: string[]; label: string; dynamic: number }
const compiled: Compiled[] = [...ROUTE_TEMPLATES, ...REDIRECT_TEMPLATES].map(template => {
  const segments = template.split('/').slice(1).filter(Boolean)
  const dynamic = segments.filter(segment => segment.startsWith('[')).length
  return { segments, dynamic, label: '/' + segments.map(segment => (segment.startsWith('[') ? ':id' : segment)).join('/') }
}).sort((a, b) => a.dynamic - b.dynamic)

/** "static" for build assets, the template of a known page or API route, otherwise "other". */
export function routeLabel(url: string | undefined): string {
  if (typeof url !== 'string' || url.length === 0 || url.length > MAX_PATH || !url.startsWith('/')) return 'other'
  const path = pathOf(url)
  if (path.startsWith('/_next/') || STATIC_FILE.test(path)) return 'static'
  const parts = path.split('/').slice(1)
  if (parts.length && parts[parts.length - 1] === '') parts.pop()
  if (parts.some(part => part === '' || part === '.' || part === '..')) return 'other'
  for (const route of compiled) {
    if (route.segments.length !== parts.length) continue
    if (route.segments.every((segment, index) => (segment.startsWith('[') ? true : segment === parts[index]))) return route.label
  }
  return 'other'
}
