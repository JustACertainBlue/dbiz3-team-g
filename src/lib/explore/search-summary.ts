/** One line of what was searched, for the closed search bar of phones. */
export function searchSummary({ q, date, guests }: { q: string; date: string; guests: number | null }): string {
  if (q && !date && !guests) return q
  return [q || 'Mọi nghề', date && `${date.slice(8, 10)}/${date.slice(5, 7)}`, guests && `${guests} khách`].filter(Boolean).join(', ')
}
