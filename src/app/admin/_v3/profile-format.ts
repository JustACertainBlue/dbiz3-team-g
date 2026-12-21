// Screen 41a: text formatting of submitted profile fields (stored as strings, JSON strings or arrays).
import { TOUR_LABELS } from '../../auth-v3/labels'

export function readable(value: unknown, sep = ', '): string {
  if (value === null || value === undefined || value === '') return ''
  if (typeof value === 'string') {
    try { const parsed = JSON.parse(value); if (parsed && typeof parsed === 'object') return readable(parsed, sep) } catch { /* plain text */ }
    return value
  }
  if (Array.isArray(value)) return value.map(v => readable(v, sep)).filter(Boolean).join(sep)
  if (typeof value === 'object') return Object.values(value as Record<string, unknown>).map(v => readable(v, sep)).filter(Boolean).join(sep)
  return String(value)
}

export const tourTypes = (value: unknown) => readable(value, '\n').split('\n').map(type => TOUR_LABELS[type] ?? type).join('; ')

/** Street, ward, district, city: PostgreSQL jsonb returns the keys in its own order. */
export function agencyAddress(value: unknown): string {
  let place = value
  if (typeof value === 'string') try { place = JSON.parse(value) } catch { /* plain text */ }
  if (!place || typeof place !== 'object') return readable(value)
  const { street, ward, district, city_province, ...rest } = place as Record<string, unknown>
  return readable([street, ward, district, city_province, ...Object.values(rest)])
}

export const COMPANY_TYPE: Record<string, string> = { 'Travel Agency': 'Công ty lữ hành', 'Tour Operator': 'Nhà điều hành tour', TMC: 'Công ty quản lý du lịch (TMC)' }

export function fileSize(bytes: unknown): string {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n <= 0) return ''
  return n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
}

const REVIEW_STATUS: Record<string, string> = { Verified: 'Đã duyệt', 'Pending Verification': 'Chờ duyệt', 'Revision Required': 'Cần bổ sung', Draft: 'Nháp' }
export const viReviewStatus = (status: string) => REVIEW_STATUS[status] ?? status

/** "Approve · v1" (reviewHistoryRows) → "Đã duyệt · phiên bản 1". */
export function viReviewHeading(heading: string): string {
  const [decision, version] = heading.split(' · ')
  const word = ({ Approve: 'Đã duyệt', 'Request Revision': 'Yêu cầu bổ sung' } as Record<string, string>)[decision] ?? decision
  return version ? `${word} · phiên bản ${version.replace(/^v/, '')}` : word
}

/**
 * PQ-08 (test chéo 20/12): the rows of the version under review whose value differs from the published version, with the
 * published value (label → old value), so UBND sees what the revision changes, as the Department does for a company.
 */
export function profileChanges(published: ReadonlyArray<[string, string]> | undefined, current: ReadonlyArray<[string, string]>): Map<string, string> {
  if (!published) return new Map()
  const before = new Map(published)
  return new Map(current.filter(([label, value]) => before.has(label) && before.get(label) !== value).map(([label]) => [label, before.get(label)!]))
}
