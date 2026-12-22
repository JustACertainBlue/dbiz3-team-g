// Explore personal feed (jade 22/12): reads what one agency did (this Explore session, its requests and bookings, and the
// craft weights learned from AI matching), finds its pattern, then re-ranks the cards and picks the page's shelves.
// Pure and read-only: the ranking engine (runtime.ts, FR-010) still decides the base order and stores its own snapshot; nothing
// here is saved. One agency's data only (BR-008); a Guest never gets here (BR-017).
import type { CsvRow, eligibleRows } from './catalog'
import { personalScore } from './learning'
import { ACTION_POINTS } from './quality'
import { discoveryRow, rankableRow } from './v3-home'
import { CATALOG_CRAFTS } from '../matching/craft-taxonomy'
import { calculateDecayWeight } from '../decay/time-decay'

type Row = ReturnType<typeof eligibleRows>[number]
const idOf = (row: Row) => row.experience.experience_id
const craftOf = (row: Row) => rankableRow(row).craft

/** A booking says more than a request (3 points, ACTION_POINTS), which says more than a click (2) or a view (1): BR-005. */
const BOOKING_POINTS = 4
/** A craft weight of 0.2 (one AI matching session asking for it) counts as one point. */
const WEIGHT_POINTS = 5
const FOCUSED_POINTS = 6
const FOCUSED_SHARE = 0.6
const MAIN_CARDS = 4
const SHELF_CARDS = 4

export interface FeedInput {
  /** Interactions of the agency's current Explore session. */
  interactions: readonly CsvRow[]
  /** The agency's own bookings and quote requests. */
  bookings: readonly CsvRow[]
  quotes: readonly CsvRow[]
  /** preference_weights; the `craft:` keys come from AI matching and the craft filter. */
  weights: Record<string, number>
}
export type Mood = 'new' | 'exploring' | 'focused'
export type Reason = { kind: 'booked' | 'requested' | 'viewed'; name: string } | { kind: 'asked' }
export interface InterestPattern {
  mood: Mood
  /** Interest per craft preference, 0..1 (1 = the strongest). */
  crafts: Record<string, number>
  topCraft: string | null
  /** The strongest thing the agency did in topCraft. */
  reason: Reason | null
  /** Experiences opened in this session, newest first, not requested or booked yet. */
  recent: string[]
  taken: ReadonlySet<string>
  bookedProviders: ReadonlySet<string>
  /** Median price per guest and booked group size, null when unknown. */
  price: number | null
  guests: number | null
}

const REASON_RANK = { booked: 3, requested: 2, viewed: 1 } as const
const MS_PER_DAY = 86_400_000
const median = (values: number[]) => {
  const list = values.filter(value => Number.isFinite(value) && value > 0).sort((a, b) => a - b)
  return list.length ? list[Math.floor((list.length - 1) / 2)] : null
}

export function learnPattern(rows: readonly Row[], input: FeedInput, now: Date): InterestPattern {
  const byId = new Map(rows.map(row => [idOf(row), row]))
  const points = new Map<string, number>()
  const reasons = new Map<string, Exclude<Reason, { kind: 'asked' }>>()
  const prices = new Map<string, number>()
  const add = (experienceId: string, value: number, at: string, kind: keyof typeof REASON_RANK) => {
    const row = byId.get(experienceId)
    if (!row || !value) return
    prices.set(experienceId, Number(row.experience.price_per_person))
    const craft = craftOf(row)
    if (!craft) return
    const time = Date.parse(at)
    points.set(craft, (points.get(craft) ?? 0) + value * calculateDecayWeight(Number.isFinite(time) ? (now.getTime() - time) / MS_PER_DAY : 0))
    const previous = reasons.get(craft)
    if (!previous || REASON_RANK[kind] >= REASON_RANK[previous.kind]) reasons.set(craft, { kind, name: row.experience.name })
  }
  const oldestFirst = (list: readonly CsvRow[], key: string) => [...list].sort((a, b) => Date.parse(a[key]) - Date.parse(b[key]))

  const bookings = oldestFirst(input.bookings.filter(row => row.status !== 'Cancelled'), 'created_at')
  const quotes = oldestFirst(input.quotes, 'created_at')
  // request_quote is counted once, from quote_requests (it lasts longer than the session's log).
  const session = oldestFirst(input.interactions.filter(row => row.experience_id && row.action_type !== 'request_quote'), 'occurred_at')
  for (const row of bookings) add(row.experience_id, BOOKING_POINTS, row.created_at, 'booked')
  for (const row of quotes) add(row.experience_id, ACTION_POINTS.request_quote, row.created_at, 'requested')
  for (const row of session) add(row.experience_id, ACTION_POINTS[row.action_type] ?? 0, row.occurred_at, 'viewed')
  for (const { preference } of CATALOG_CRAFTS) {
    const weight = Number(input.weights[`craft:${preference}`]) || 0
    if (weight > 0) points.set(preference, (points.get(preference) ?? 0) + weight * WEIGHT_POINTS)
  }

  const ranked = [...points].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const total = ranked.reduce((sum, [, value]) => sum + value, 0)
  const [topCraft, top] = ranked[0] ?? [null, 0]
  const taken = new Set([...bookings, ...quotes].map(row => row.experience_id))
  const opened = session.filter(row => ['click_card', 'view_detail'].includes(row.action_type)).map(row => row.experience_id).reverse()
  return {
    mood: !topCraft ? 'new' : total >= FOCUSED_POINTS && top / total >= FOCUSED_SHARE ? 'focused' : 'exploring',
    crafts: Object.fromEntries(ranked.map(([craft, value]) => [craft, value / top])),
    topCraft, reason: topCraft ? reasons.get(topCraft) ?? { kind: 'asked' } : null,
    recent: [...new Set(opened)].filter(id => byId.has(id) && !taken.has(id)),
    taken, bookedProviders: new Set(bookings.map(row => byId.get(row.experience_id)?.provider.provider_id ?? '').filter(Boolean)),
    price: median([...prices.values()]), guests: median(bookings.map(row => Number(row.group_size))),
  }
}

export type Shelf = 'main' | 'because' | 'surprise'
export interface ExploreFeed { again: Row[]; main: Row[]; because: Row[]; surprises: Row[]; order: Shelf[] }

/** Greedy pick: the best score first, minus a penalty for a craft or a workshop that is already in the row. */
function pickVaried(rows: readonly Row[], score: (row: Row) => number, count: number, craftPenalty: number): Row[] {
  const left = [...rows], picked: Row[] = []
  while (left.length && picked.length < count) {
    const value = (row: Row) => score(row)
      - craftPenalty * picked.filter(item => craftOf(item) === craftOf(row)).length
      - 0.25 * picked.filter(item => item.provider.provider_id === row.provider.provider_id).length
    let best = 0
    for (let i = 1; i < left.length; i++) if (value(left[i]) > value(left[best])) best = i
    picked.push(...left.splice(best, 1))
  }
  return picked
}

/** `rows` in the ranking engine's order. `seedKey` (day + session state) decides which surprise comes first. */
export function buildFeed(rows: readonly Row[], pattern: InterestPattern, weights: Record<string, number>, agencyId: string, seedKey: string): ExploreFeed {
  const position = new Map(rows.map((row, index) => [idOf(row), 1 - index / Math.max(1, rows.length)]))
  const interest = (row: Row) => pattern.crafts[craftOf(row) ?? ''] ?? 0
  const score = (row: Row) => 0.4 * position.get(idOf(row))! + 0.6 * interest(row) - (pattern.taken.has(idOf(row)) ? 0.2 : 0)
  // Nothing done yet: the engine's order, varied by craft and workshop; a surprise only when the profile says something (discoveryRow).
  if (pattern.mood === 'new') {
    const [main, surprises] = withSurprise(count => pickVaried(rows, row => position.get(idOf(row))!, count, 1), main => pickSurprises(rows.filter(row => !main.includes(row)), main, pattern, weights, agencyId, seedKey))
    return { again: [], main, because: [], surprises, order: ['main', 'surprise'] }
  }

  const byId = new Map(rows.map(row => [idOf(row), row]))
  const again = pattern.recent.map(id => byId.get(id)).filter((row): row is Row => Boolean(row)).slice(0, SHELF_CARDS)
  const used = new Set(again.map(idOf))
  const free = () => rows.filter(row => !used.has(idOf(row)))
  const take = (list: Row[]) => { for (const row of list) used.add(idOf(row)); return list }

  const [main, surprises] = withSurprise(count => pickVaried(free(), score, count, 0.45),
    shown => pickSurprises(free().filter(row => !shown.includes(row)), shown, pattern, weights, agencyId, seedKey))
  take(main); take(surprises)
  const same = pickVaried(free().filter(row => craftOf(row) === pattern.topCraft), score, SHELF_CARDS, 0)
  const because = same.length > 1 ? take(same) : []
  // An agency that keeps to one craft gets the surprise first; one that is still looking around gets more of what it liked.
  const order: Shelf[] = pattern.mood === 'focused' ? ['main', 'surprise', 'because'] : ['main', 'because', 'surprise']
  return { again, main, because, surprises, order }
}

/** Main row and surprises; in a small catalog the row gives its last card up when that is the only way to have a surprise. */
function withSurprise(mainOf: (count: number) => Row[], surprisesOf: (main: Row[]) => Row[]): [Row[], Row[]] {
  for (const count of [MAIN_CARDS, MAIN_CARDS - 1]) {
    const main = mainOf(count), surprises = surprisesOf(main)
    if (surprises.length) return [main, surprises]
  }
  return [mainOf(MAIN_CARDS), []]
}

/** Up to 4 experiences of crafts outside the pattern that still suit its price and group size (discoveryRow picks them). */
function pickSurprises(rows: Row[], shown: Row[], pattern: InterestPattern, weights: Record<string, number>, agencyId: string, seedKey: string): Row[] {
  const suits = (row: Row) => fitsPrice(row, pattern) && (!pattern.guests || Number(row.experience.max_participants) >= pattern.guests)
  const pick = (minInterest: number): Row[] => {
    // Activity types are left out: almost every experience is a workshop, so they would hide every new craft.
    const known: Record<string, number> = Object.fromEntries(Object.entries(weights).filter(([key]) => !/^(category|craft):/.test(key)))
    for (const [craft, value] of Object.entries(pattern.crafts)) if (value >= minInterest) known[`craft:${craft}`] = value
    const fresh = rows.filter(row => !pattern.taken.has(idOf(row)) && craftOf(row) && personalScore(rankableRow(row), known) === 0)
    const pool = fresh.some(suits) ? fresh.filter(suits) : fresh
    const picked: Row[] = []
    while (picked.length < SHELF_CARDS) {
      const next = discoveryRow(pool, [...shown, ...picked], known, agencyId, seedKey)
      if (!next) break
      picked.push(next)
    }
    return picked
  }
  const unknown = pick(0)
  return unknown.length ? unknown : pick(0.5)
}

const fitsPrice = (row: Row, pattern: InterestPattern) => pattern.price === null || Number(row.experience.price_per_person) <= pattern.price * 1.25

const craftName = (craft: string | null | undefined) => CATALOG_CRAFTS.find(entry => entry.preference === craft)?.labelVi ?? ''

/** "Gợi ý vì" of a main card, from the pattern; null = keep the card's own reason. */
export function feedWhy(row: Row, pattern: InterestPattern): string | null {
  if (pattern.bookedProviders.has(row.provider.provider_id)) return 'Gợi ý vì: Xưởng công ty bạn từng đặt'
  const craft = craftOf(row)
  return craft && (pattern.crafts[craft] ?? 0) >= 0.3 ? `Gợi ý vì: Bạn quan tâm nghề ${craftName(craft)}` : null
}

export function becauseTitle(pattern: InterestPattern): string {
  const reason = pattern.reason
  if (reason?.kind === 'booked') return `Vì công ty bạn từng đặt “${reason.name}”`
  if (reason?.kind === 'requested') return `Vì bạn đã gửi yêu cầu cho “${reason.name}”`
  if (reason?.kind === 'viewed') return `Vì bạn vừa xem “${reason.name}”`
  return `Vì bạn quan tâm nghề ${craftName(pattern.topCraft)}`
}

export function surpriseWhy(row: Row, pattern: InterestPattern): string {
  const craft = craftOf(row), known = Boolean(craft && pattern.crafts[craft])
  const start = known ? `Đổi gió với nghề ${craftName(craft)}` : `Nghề ${craftName(craft)}, bạn chưa tìm tới`
  return pattern.price !== null && fitsPrice(row, pattern) ? `${start}, vẫn vừa tầm giá bạn hay xem` : start
}
