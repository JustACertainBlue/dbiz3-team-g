// "Chốt 3 làng này", "ghép Bát Tràng với Chuông": the Agency settles on villages already suggested, and only then the chat shows
// one tour through them. Plain rules, no model call; anything unclear returns null and goes to the AI as before.
import { MAX_STOPS, tourStops, type CardLike, type TourStop } from './tour-route'

/** Stops with `suggested: false` are the chosen ones; the others can be added in the tour. */
export interface Tour { stops: TourStop[]; origin?: string; asked?: number; /** The way to the first village shown: the Agency named none. */ byDefault?: true }
interface Turn { recommendations?: CardLike[]; additionalSuggestions?: CardLike[]; tourOrigin?: string; tour?: Tour }

/** "Chỉ đường đi" after "chốt 3 làng này": the villages settled on since the last cards, from the pickup just given. */
export function settledTour(way: Tour, turns: Turn[]): Tour | null {
  if (!way.byDefault) return null
  const last = [...turns].reverse().find(turn => turn.tour || turn.recommendations?.length)
  return last?.tour && !last.tour.byDefault ? { stops: last.tour.stops, origin: way.origin } : null
}

const NUMBERS: Record<string, number> = { hai: 2, ba: 3, bốn: 4, năm: 5 }
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd')

export function tourChoice(text: string, turns: Turn[]): Tour | null {
  const lower = text.normalize('NFC').toLocaleLowerCase('vi').replace(/\s+/g, ' ').trim()
  // Typed without accents: compare without accents. Otherwise accents count ("chương trình" is not Chuông).
  const spell = plain(lower) === lower ? plain : (value: string) => value
  const has = (pattern: string) => new RegExp(`(?<![\\p{L}\\d])(?:${spell(pattern)})(?![\\p{L}\\d])`, 'u').exec(lower)

  if (!has('chốt|ghép|gộp|nối|kết hợp|chọn|lấy')) return null
  // A refusal, a question about which one, or a change: the AI answers it.
  if (has('chưa|không chốt|không ghép|đừng|khoan|nào|có nên|khác|bỏ|thay|đổi|trừ')) return null

  const count = has('(\\d+|hai|ba|bốn|năm|mấy|các|những|tất cả|cả) (?:cái )?(?:làng|chỗ|nơi|điểm|địa điểm|xưởng)(?= (?:này|đó|kia|trên|vừa|đầu|lại|luôn|đi|nhé|nha)|[.!, ]*$)')
    ?? has('cả (\\d+|hai|ba|bốn|năm)')
  const counted = count?.[1] ?? ''
  const asked = Number(counted) || Object.entries(NUMBERS).find(([word]) => spell(word) === counted)?.[1]
  // Another number is a new criterion (guests, budget, date): the AI must read it.
  const numbers = lower.match(/\d+/g) ?? []
  if (numbers.length > 1 || (numbers.length === 1 && Number(numbers[0]) !== asked && !/^\d làng/.test(lower.slice(lower.search(/\d/))))) return null

  const answered = turns.filter(turn => turn.recommendations?.length)
  const last = answered.at(-1)
  if (!last) return null
  // A pickup given later, with "chỉ đường đi", wins over the one the cards were found with.
  const pickup = turns.slice(turns.indexOf(last) + 1).reverse().find(turn => turn.tour?.origin)?.tour?.origin ?? last.tourOrigin
  const pool = tourStops(last.recommendations, last.additionalSuggestions)
  const known = [...pool]
  for (const turn of [...answered].reverse()) {
    for (const stop of tourStops(turn.recommendations, turn.additionalSuggestions)) if (!known.some(item => item.key === stop.key)) known.push(stop)
  }

  const named = known.flatMap(stop => { const at = has(stop.key); return at ? [{ stop, at: at.index }] : [] }).sort((a, b) => a.at - b.at).map(item => item.stop)
  const matched = pool.filter(stop => !stop.suggested)
  const chosen = named.length ? named : count ? (asked ? pool.slice(0, asked) : matched.length > 1 ? matched : pool) : []
  if (chosen.length < 2) return null
  const stops = chosen.slice(0, MAX_STOPS).map(stop => ({ ...stop, suggested: false }))
  return {
    stops: [...stops, ...pool.filter(stop => !stops.some(item => item.key === stop.key)).map(stop => ({ ...stop, suggested: true }))],
    ...(pickup ? { origin: pickup } : {}),
    ...(asked && !named.length ? { asked } : {}),
  }
}

export function tourReply(tour: Tour): string {
  const names = tour.stops.filter(stop => !stop.suggested).map(stop => stop.village)
  const list = `${names.slice(0, -1).join(', ')} và ${names.at(-1)}`
  const fewer = tour.asked && tour.asked > names.length ? `Gợi ý vừa rồi mới có ${names.length} làng ghép được. ` : ''
  return `${fewer}Mình ghép ${list} thành một tuyến như bên dưới. Bạn đổi điểm đón hoặc thêm bớt làng ngay trong khung nhé. Tuyến này chưa giữ chỗ ở xưởng nào, bạn xem lịch trống hoặc xin báo giá ở từng gợi ý phía trên.`
}
