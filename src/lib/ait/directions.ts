// "Đón ở Cầu Giấy, chỉ đường đi": the way from the pickup to the villages suggested. Rules and measured roads only, no model call.
import { loadExperiences, loadVillages } from '@/lib/db/seed-loader'
import routes from '@/lib/explore/village-routes.json'
import { villageKey } from '@/lib/explore/village-positions'
import type { AitConversationState } from './conversation-state'
import { DEFAULT_START, MAX_STOPS, minutesText, planTour, tourStops, type CardLike, type RouteLegs } from './tour-route'
import type { Tour } from './tour-choice'
import type { ParsedTurn } from './v2/parse'

const ASKS = /\b(?:chi (?:minh |giup |cho )*duong|chi dan duong|duong di|cach di|lo trinh|tuyen duong|di (?:the nao|kieu gi|nhu nao|nhu the nao|ntn|duong nao|ra sao)|ban do)\b/
/** A refusal, or a question about the road that a route does not answer (money, access, parking). */
const NOT_THE_WAY = /\b(?:khong can|khoi|dung|chi phi|gia|tien|phi|xe lan|do xe|bai xe|dau xe)\b/
const ALL = /\b(?:\d+|ca|cac|may|nhung|tat ca) (?:cai )?(?:lang|cho|noi|diem|xuong)\b|\bca \d\b/
const ORDER = /\b(?:thu|so) (\d)\b/
const NAMES_A_PICKUP = /\b(?:don (?:khach |doan )?(?:o|tai)|diem don|xuat phat|khoi hanh|di tu|^tu)\b/

/** True when the message asks for the way and brings no new request (group, craft, budget, day). */
export function asksTheWay(parsed: ParsedTurn, state: AitConversationState): boolean {
  const n = parsed.normalized
  if (!ASKS.test(n) || NOT_THE_WAY.test(n)) return false
  const newCraft = !parsed.villages.length && parsed.crafts.some(craft => !state.crafts?.includes(craft))
  return !newCraft && (parsed.groupSize === undefined || ALL.test(n)) && !parsed.budget && !parsed.date && !parsed.audience
}

export interface Directions { reply: string; tour?: Tour }

/** The way, or null when no village is known yet (nothing suggested and none named). */
export async function directions(parsed: ParsedTurn, state: AitConversationState): Promise<Directions | null> {
  const [rows, villages] = await Promise.all([loadExperiences(), loadVillages()])
  const villageOf = new Map(villages.map(village => [village.village_id, village.name]))
  const cards: CardLike[] = (state.last_shown_experience_ids ?? []).flatMap(id => {
    const row = rows.find(item => item.experience_id === id)
    return row ? [{
      experience_id: id, experience_name: row.name, village_name: villageOf.get(row.village_id ?? '') ?? '',
      card: { villageId: row.village_id ?? '', tags: [`${row.duration_minutes} phút`] },
    }] : []
  })
  const shown = tourStops(cards)
  const named = parsed.villages.flatMap(name => {
    const key = villageKey(name)
    const village = villages.find(item => villageKey(item.name) === key)
    if (!key || !village) return []
    return [shown.find(stop => stop.key === key) ?? { key, village: village.name, villageId: village.village_id, experienceId: '', experience: '', minutes: null, suggested: false }]
  })
  const unknown = parsed.offPlatformVillage ?? (named.length ? undefined : parsed.villages[0])
  if (unknown) return { reply: `Mình chưa có dữ liệu đường đi tới làng ${unknown}. Bạn chọn một làng trong các gợi ý, mình chỉ đường tới đó nhé.` }
  if (!named.length && !shown.length) return null

  const n = parsed.normalized
  const order = Number(ORDER.exec(n)?.[1])
  const at = order ? villageKey(cards[order - 1]?.village_name ?? '') : null
  const nth = shown.find(stop => stop.key === at)
  const chosen = (named.length ? named : nth ? [nth] : ALL.test(n) ? shown : shown.slice(0, 1)).slice(0, MAX_STOPS)
  const origin = state.origin
  const legs = routes as unknown as RouteLegs
  const known = origin ? planTour(origin, chosen.map(stop => stop.key), legs) : null
  const start = known ? origin! : DEFAULT_START
  const plan = known ?? planTour(start, chosen.map(stop => stop.key), legs)
  const others = shown.filter(stop => !chosen.some(item => item.key === stop.key)).map(stop => ({ ...stop, suggested: true }))
  const tour: Tour = { stops: [...chosen.map(stop => ({ ...stop, suggested: false })), ...others], origin: start, ...(named.length || nth || chosen.length > 1 || !others.length ? {} : { byDefault: true }) }
  if (!plan) return { reply: 'Mình chưa có dữ liệu đường đi tới các làng này. Bạn mở trang làng để xem địa chỉ nhé.' }

  const name = (key: string) => chosen.find(stop => stop.key === key)!.village
  const lines: string[] = []
  if (!parsed.origin && NAMES_A_PICKUP.test(n) || (origin && !known)) lines.push(`Mình chưa nhận ra hoặc chưa có đường đi từ điểm đón này, nên tính tạm từ ${start}.`)
  else if (!origin) lines.push(`Bạn chưa cho mình điểm đón, nên mình tính tạm từ ${start}.`)
  if (chosen.length === 1) {
    lines.push(`Từ ${start} đến ${name(chosen[0].key)} khoảng ${plan.legs[0].km.toLocaleString('vi-VN')} km, đi xe mất khoảng ${minutesText(plan.legs[0].minutes)} khi không tắc đường.`)
  } else {
    lines.push(`Từ ${start} đi lần lượt ${plan.order.map(name).join(', ')} rồi về, khoảng ${plan.km.toLocaleString('vi-VN')} km và ${minutesText(plan.minutes)} trên xe khi không tắc đường.`)
  }
  lines.push('Đường đi trên bản đồ bên dưới; bấm "Mở tuyến trong Google Maps" để xem chỉ đường từng ngã rẽ.')
  if (!named.length && !nth && others.length) lines.push(`Đây là làng của gợi ý đầu tiên, bạn bấm tên làng khác trong khung để thêm vào hoặc bỏ bớt.`)
  return { reply: lines.join(' '), tour }
}
