import type { CsvRow } from './catalog'

// Explore popularity ("historical quality", EXP ranking): points per experience from the interactions of tracked sessions.
// Egress round 4: PostgreSQL sums them in one GROUP BY (AsyncPostgresStore.exploreQuality, same weights); this JS version is
// the fixture store's and the fallback when a snapshot still carries the raw tables.
export const ACTION_POINTS: Readonly<Record<string, number>> = { request_quote: 3, open_chat: 3, click_card: 2, view_detail: 1 }

/** One row per experience that has at least one interaction in a tracked session: { experience_id, points }. */
export function explorePoints(sessions: readonly CsvRow[], interactions: readonly CsvRow[]): CsvRow[] {
  const tracked = new Set(sessions
    .filter(row => row.tracking_scope === 'Personalized' || (row.tracking_scope === 'Anonymous Analytics' && row.analytics_consent === 'true'))
    .map(row => row.session_id))
  const totals = new Map<string, number>()
  for (const row of interactions) {
    if (!row.experience_id || !tracked.has(row.session_id)) continue
    totals.set(row.experience_id, (totals.get(row.experience_id) ?? 0) + (ACTION_POINTS[row.action_type] ?? 0))
  }
  return [...totals].map(([experience_id, points]) => ({ experience_id, points: String(points) }))
}

/** Points scaled to 0..1 by the best experience (the ranking's historical quality input). */
export function qualityFromPoints(rows: readonly CsvRow[]): Record<string, number> {
  const maximum = Math.max(1, ...rows.map(row => Number(row.points) || 0))
  return Object.fromEntries(rows.map(row => [row.experience_id, (Number(row.points) || 0) / maximum]))
}
