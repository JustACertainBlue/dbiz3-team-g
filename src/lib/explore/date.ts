export const PAST_DATE_ERROR = 'Ngày đã qua, vui lòng chọn ngày trong tương lai'

const YMD = /^\d{4}-\d{2}-\d{2}$/

/** Today's local calendar date formatted as yyyy-mm-dd using local calendar getters. */
export function localTodayYmd(now = new Date()): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Shared date validation helper for Guest and Agency search/availability forms.
 * Keeps valid future/today yyyy-mm-dd dates; rejects dates earlier than local today.
 */
export function validateFutureDate(
  value: string | undefined | null,
  today = localTodayYmd(),
): { validDate: string; error: string } {
  const trimmed = (value ?? '').trim()
  if (!trimmed || !YMD.test(trimmed)) return { validDate: '', error: '' }
  if (trimmed < today) return { validDate: '', error: PAST_DATE_ERROR }
  return { validDate: trimmed, error: '' }
}
