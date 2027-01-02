// One tour through villages Ghép tour AI suggested: stops from the cards, the order with the least driving, and the times.
// Roads come from src/lib/explore/village-routes.json (scripts/explore/build-village-routes.mjs), never from the model.
import { villageKey } from '../explore/village-positions'

/** "from|to" → [km, minutes, encoded line]. */
export type RouteLegs = Record<string, [number, number, string]>
export interface TourStop { key: string; village: string; villageId: string; experienceId: string; experience: string; minutes: number | null; suggested: boolean }
export interface TourLeg { from: string; to: string; km: number; minutes: number; line: string }
export interface TourPlan { order: string[]; legs: TourLeg[]; km: number; minutes: number }

export const DEFAULT_START = 'Hoàn Kiếm'
/** Every order is tried, so the number of stops is limited; five villages is already more than a day. */
export const MAX_STOPS = 5

/** The duration tag of a card: "90 phút", "2 giờ", "2 giờ 30 phút". */
export function durationMinutes(text: unknown): number | null {
  const match = typeof text === 'string' ? text.trim().match(/^(?:(\d+)\s*giờ)?\s*(?:(\d+)\s*phút)?$/) : null
  return match && (match[1] || match[2]) ? Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0) : null
}

export interface CardLike { experience_id: string; experience_name?: string; village_name?: string; card?: { villageId?: string; tags?: string[] } | null }

export function tourStops(recommendations: CardLike[] = [], additional: CardLike[] = []): TourStop[] {
  const stops = new Map<string, TourStop>()
  const add = (rec: CardLike, suggested: boolean) => {
    const key = villageKey(rec.village_name ?? '')
    if (!key || stops.has(key)) return
    stops.set(key, {
      key, village: rec.village_name!, villageId: rec.card?.villageId ?? '', experienceId: rec.experience_id,
      experience: rec.experience_name ?? '', minutes: durationMinutes(rec.card?.tags?.[0]), suggested,
    })
  }
  for (const rec of recommendations) add(rec, false)
  for (const rec of additional) add(rec, true)
  return [...stops.values()]
}

function orders(keys: string[]): string[][] {
  if (keys.length < 2) return [keys]
  return keys.flatMap((key, i) => orders([...keys.slice(0, i), ...keys.slice(i + 1)]).map(rest => [key, ...rest]))
}

/** Start → every village → start, with the least driving time. null when a road is unknown: never a partial tour. */
export function planTour(start: string, villages: string[], roads: RouteLegs): TourPlan | null {
  if (!villages.length || villages.length > MAX_STOPS) return null
  let best: TourPlan | null = null
  for (const order of orders(villages)) {
    const path = [start, ...order, start]
    const legs: TourLeg[] = []
    for (let i = 1; i < path.length; i += 1) {
      const road = roads[`${path[i - 1]}|${path[i]}`]
      if (!road) return null
      legs.push({ from: path[i - 1], to: path[i], km: road[0], minutes: road[1], line: road[2] })
    }
    const minutes = legs.reduce((sum, leg) => sum + leg.minutes, 0)
    if (!best || minutes < best.minutes) best = { order, legs, minutes, km: Math.round(legs.reduce((sum, leg) => sum + leg.km, 0) * 10) / 10 }
  }
  return best
}

export function minutesText(minutes: number): string {
  const hours = Math.floor(minutes / 60), rest = Math.round(minutes % 60)
  return [hours ? `${hours} giờ` : '', rest || !hours ? `${rest} phút` : ''].filter(Boolean).join(' ')
}

export function googleMapsTour(start: string, villages: string[]): string {
  const place = `${start}, Hà Nội`
  const at = (name: string) => `Làng ${name.replace(/^Làng\s+/i, '')}, Hà Nội`
  // One village: the way there. Several: the whole round.
  if (villages.length === 1) return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', origin: place, destination: at(villages[0]), travelmode: 'driving' })}`
  return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', origin: place, destination: place, waypoints: villages.map(at).join('|'), travelmode: 'driving' })}`
}

/** Encoded polyline (precision 5) → [lat, lng] points. */
export function decodeLine(text: string): Array<[number, number]> {
  const points: Array<[number, number]> = []
  const last = [0, 0]
  let axis = 0, value = 0, shift = 0
  for (const char of text) {
    const bits = char.charCodeAt(0) - 63
    value |= (bits & 0x1f) << shift
    shift += 5
    if (bits >= 0x20) continue
    last[axis] += value & 1 ? ~(value >> 1) : value >> 1
    if (axis === 1) points.push([last[0] / 1e5, last[1] / 1e5])
    axis = 1 - axis; value = 0; shift = 0
  }
  return points
}
