// EX-14 (test 20/12): "Đăng nhập để đặt chỗ" brings the guest back to the same experience, day and group size.

/** /login?next=/explore/experiences/<id>?date=…&guests=… (the login page only follows a same-site path). */
export function experienceLoginHref(experienceId: string, query: { date?: string; guests?: number | null } = {}): string {
  const params = new URLSearchParams()
  if (query.date) params.set('date', query.date)
  if (query.guests) params.set('guests', String(query.guests))
  const back = `/explore/experiences/${encodeURIComponent(experienceId)}${params.size ? `?${params}` : ''}`
  return `/login?next=${encodeURIComponent(back)}`
}
