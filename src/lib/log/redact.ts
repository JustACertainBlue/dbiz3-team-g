// Shared redaction for logs (OWASP Logging: no secrets, no personal data). Used on every string and every data field the
// logger writes. Free text cannot be proven clean, so callers also keep messages fixed and put variable parts in fields.

const MAX_STRING = 500

/** Removes URLs, credentials, cookies, e-mail addresses and Vietnamese phone numbers from one string. */
export function redactString(input: string): string {
  return input
    .replace(/\b(set-cookie|cookie)\s*[:=]\s*[^\r\n]*/gi, '$1=<redacted>')
    .replace(/\b(hab_session|hab_demo_account|session[_-]?id|sid)=[^;\s]+/gi, '$1=<redacted>')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"<>]+/gi, '<url>')
    .replace(/\b(Bearer|Basic)(?:\s+(?:Bearer|Basic))*\s+\S+/gi, '$1 <redacted>')
    .replace(/\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/g, '<jwt>')
    .replace(/\b(api[_-]?key|key|token|secret|password|passwd|pwd|authorization|credential)\s*[=:]\s*\S+/gi, '$1=<redacted>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, '<email>')
    .replace(/(?<!\w)(?:\+84|84|0)(?:[\s.-]?\d){8,10}(?!\w)/g, '<phone>')
}

// A key is sensitive when its words (split on _ - and camelCase) contain one of these; the value is never written.
const SENSITIVE_KEY = /(?:^|_)(?:password|passwd|pwd|secret|tokens?|cookies?|authorization|credentials?|session|content|body|prompt|files?|filename|attachments?|email|phone|mobile|apikey|api_key|message_text|full_name|fullname|first_name|last_name)(?:_|$)/
export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY.test(key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').toLowerCase())
}

const MAX_DEPTH = 4
const MAX_ITEMS = 20
const MAX_KEYS = 50

/** Deep copy of a log field: sensitive keys dropped, strings redacted and capped, cycles, depth and size bounded. */
export function redactData(value: unknown, depth = 0, path: object[] = []): unknown {
  if (value === null || value === undefined) return value
  switch (typeof value) {
    case 'string': return redactString(value).slice(0, MAX_STRING)
    case 'number': case 'boolean': return value
    case 'bigint': return String(value)
    case 'function': case 'symbol': return undefined
  }
  const object = value as object
  if (object instanceof Date) return Number.isNaN(object.getTime()) ? null : object.toISOString()
  if (object instanceof Uint8Array || object instanceof ArrayBuffer) return '<binary>'
  if (object instanceof Error) return { type: object.name, message: redactString(object.message).slice(0, 300) }
  if (path.includes(object)) return '<circular>'
  if (depth >= MAX_DEPTH) return '<depth>'
  const next = [...path, object]
  if (Array.isArray(object)) {
    const items = object.slice(0, MAX_ITEMS).map(item => redactData(item, depth + 1, next))
    if (object.length > MAX_ITEMS) items.push(`<+${object.length - MAX_ITEMS} more>`)
    return items
  }
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(object).slice(0, MAX_KEYS)) {
    if (isSensitiveKey(key)) continue
    const redacted = redactData((object as Record<string, unknown>)[key], depth + 1, next)
    if (redacted !== undefined) out[key] = redacted
  }
  return out
}
