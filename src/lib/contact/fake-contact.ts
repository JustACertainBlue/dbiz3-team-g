// The ONE TypeScript definition of a fake contact (H26). It mirrors supabase/manual/h21_contacts_rules.sql
// (pg_temp.h21_norm_phone / h21_norm_email / h21_is_fake); tests/unit/h26-fake-contact.test.ts keeps the two in step.
//   fake phone : +84900000000 after normalisation (so also 0900000000, 84900000000, +84 900 000 000)
//   fake e-mail: ends with @example.invalid, or starts with demo84- (after trim + lower case)
export const FAKE_PHONE = '+84900000000'
export const FAKE_EMAIL_DOMAIN = '@example.invalid'
export const FAKE_EMAIL_PREFIX = 'demo84-'

/** Spaces (also no-break), dots, dashes and brackets dropped; a 9-digit 3/5/7/8/9… number, 0… or 84… becomes +84…. */
export function normPhone(raw: string | null | undefined): string | null {
  const s = (raw ?? '').replace(/ /g, ' ').replace(/[\s.()-]/g, '')
  if (s === '') return null
  if (/^[35789][0-9]{8}$/.test(s)) return `+84${s}`
  if (/^0[0-9]+$/.test(s)) return `+84${s.slice(1)}`
  if (/^84[0-9]+$/.test(s)) return `+${s}`
  return s
}

/** Trimmed (also no-break spaces) and lower case; null when empty. */
export function normEmail(raw: string | null | undefined): string | null {
  const s = (raw ?? '').replace(/ /g, ' ').trim().toLowerCase()
  return s === '' ? null : s
}

export function isFakeContact(field: 'phone_number' | 'business_email', value: string | null | undefined): boolean {
  if (field === 'phone_number') return normPhone(value) === FAKE_PHONE
  const email = normEmail(value)
  return email !== null && (email.endsWith(FAKE_EMAIL_DOMAIN) || email.startsWith(FAKE_EMAIL_PREFIX))
}
