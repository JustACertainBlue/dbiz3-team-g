// Weather for a tour (jade 1/1/2027): "cuối tuần thời tiết như nào" is answered with a real forecast, then workshops that
// suit it. Source: Open-Meteo (free for non-commercial use, no key, CC BY 4.0: the reply names it). Only the position of Hà Nội is sent.
// The model never writes the forecast, and a failed or missing forecast is said, never guessed.
import { addDays } from '@/lib/booking/clock'
import { logger } from '@/lib/log'
import { normalize } from './v2/normalize'
import type { SoftKind } from './v2/soft'

export interface DayForecast { date: string; code: number; max: number; min: number; rainChance: number; rain: number }
export type Sky = 'wet' | 'hot' | 'cold' | 'fine'
/** 'forecast': asks what the weather will be. A sky: the message says it ("trời mưa thì nên đi đâu"). */
export type WeatherAsk = 'forecast' | Sky

const TOPIC = /\b(?:thoi tiet|du bao|nhiet do|bao nhieu do|troi|mua|nang|ret|lanh)\b/
/** "trời mưa có diễn ra không", "mưa có hoàn tiền không": about the workshop or the booking, not the forecast. */
const ABOUT_WORKSHOP = /\b(?:dien ra|huy|hoan|doi lich|van (?:di|lam|nhan|mo)|mo cua|chung khoan|bai tho|viet tho|lam tho)\b/

export function weatherAsk(text: string): WeatherAsk | null {
  const n = normalize(text)
  if (!TOPIC.test(n) || ABOUT_WORKSHOP.test(n)) return null
  if (/\b(?:thoi tiet|du bao|nhiet do|bao nhieu do)\b/.test(n)) return 'forecast'
  // "Troi" alone folds from other words, so the sky must be named with it.
  if (/\b(?:troi )?(?:co |se )?(?:mua|nang|ret|lanh)(?: to| nhieu)? (?:khong|ko)\b/.test(n) && /\b(?:troi|co|se)\b/.test(n)) return 'forecast'
  if (/\btroi (?:the nao|nhu nao|ra sao|sao)\b/.test(n)) return 'forecast'
  if (!/\b(?:di dau|lam gi|choi gi|goi y|nen|cho nao|o dau|hoat dong|co gi)\b/.test(n)) return null
  if (/\b(?:troi|ngay|hom|neu|khi) (?:co |bi )?mua\b/.test(n)) return 'wet'
  if (/\b(?:nang nong|troi nong|nang gat)\b/.test(n)) return 'hot'
  if (/\btroi (?:ret|lanh)\b/.test(n)) return 'cold'
  if (/\btroi (?:nang|dep)\b/.test(n)) return 'fine'
  return null
}

const URL_HANOI = 'https://api.open-meteo.com/v1/forecast?latitude=21.0285&longitude=105.8542&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum&timezone=Asia%2FHo_Chi_Minh&forecast_days=16'
const KEEP_MS = 30 * 60_000

async function openMeteo(): Promise<DayForecast[] | null> {
  // Ordinary tests never use the network.
  if (process.env.NODE_ENV === 'test') return null
  const response = await fetch(URL_HANOI, { signal: AbortSignal.timeout(3000), cache: 'no-store' })
  if (!response.ok) return null
  const daily = (await response.json())?.daily
  if (!Array.isArray(daily?.time)) return null
  return daily.time.flatMap((date: string, i: number) => {
    const values = [daily.weather_code?.[i], daily.temperature_2m_max?.[i], daily.temperature_2m_min?.[i]]
    if (!values.every(value => typeof value === 'number')) return []
    return [{ date, code: values[0], max: Math.round(values[1]), min: Math.round(values[2]), rainChance: Number(daily.precipitation_probability_max?.[i] ?? 0), rain: Number(daily.precipitation_sum?.[i] ?? 0) }]
  })
}

let testSource: (() => Promise<DayForecast[] | null>) | null = null
export function setForecastSourceForTest(source: typeof testSource) { testSource = source }
let kept: { at: number; days: DayForecast[] } | null = null

async function forecast(): Promise<DayForecast[] | null> {
  if (testSource) return testSource()
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.days
  try {
    const days = await openMeteo()
    if (days?.length) kept = { at: Date.now(), days }
    else logger.warn('[AIT] weather forecast unavailable')
    return days?.length ? days : null
  } catch {
    logger.warn('[AIT] weather forecast unavailable')
    return null
  }
}

export function skyOf(day: DayForecast): Sky {
  if (day.rainChance >= 50 || day.rain >= 2 || day.code >= 61) return 'wet'
  return day.max >= 35 ? 'hot' : day.max <= 15 ? 'cold' : 'fine'
}

const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const weekday = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]
const named = (date: string) => `${weekday(date)} ${date.slice(8)}/${date.slice(5, 7)}`
function skyWords(code: number): string {
  if (code <= 1) return 'trời nắng'
  if (code === 2) return 'có mây'
  if (code === 3) return 'nhiều mây'
  if (code <= 48) return 'có sương mù'
  if (code <= 57) return 'có mưa phùn'
  if (code <= 67) return 'có mưa'
  if (code <= 82) return 'có mưa rào'
  return 'có dông'
}
// A low chance beside a clear amount of rain reads as a contradiction: the amount is given instead.
const rainText = (day: DayForecast) => (day.rain >= 2 && day.rainChance < 50 ? `lượng mưa khoảng ${Math.round(day.rain)} mm` : `khả năng mưa ${day.rainChance}%`)
const dayText = (day: DayForecast) => `${named(day.date)} ${skyWords(day.code)}, ${day.min}–${day.max}°C, ${rainText(day)}`

const SUITS: Record<Sky, { kinds: SoftKind[]; avoid: SoftKind[]; why: string }> = {
  wet: { kinds: ['hands_on'], avoid: ['sightseeing'], why: 'Trời dễ mưa nên mình ưu tiên hoạt động tự tay làm tại xưởng, ít phải đi lại.' },
  hot: { kinds: ['hands_on'], avoid: ['sightseeing'], why: 'Trời nóng nên mình ưu tiên hoạt động tự tay làm tại xưởng, ít phải đi lại.' },
  cold: { kinds: ['hands_on'], avoid: ['sightseeing'], why: 'Trời lạnh nên mình ưu tiên hoạt động tự tay làm tại xưởng, ít phải đi lại.' },
  fine: { kinds: ['combo', 'sightseeing'], avoid: [], why: 'Thời tiết thuận lợi để đi lại nên mình ưu tiên hoạt động tham quan xưởng, có thể kết hợp tự tay làm.' },
}

export interface WeatherAnswer {
  line: string
  /** The day to search for; absent when no tour day was named (today is never taken as the tour day). */
  date?: string
  kinds?: SoftKind[]
  avoid?: SoftKind[]
}

/** `asked`: the day read from the message; `saved`: the tour date already known; `ownKinds`: the group already said what it wants to do. */
export async function answerWeather(ask: WeatherAsk, text: string, when: { today: string; asked?: string; saved?: string; ownKinds: boolean }): Promise<WeatherAnswer> {
  const suits = (sky: Sky) => (when.ownKinds ? { why: '' } : { why: SUITS[sky].why, kinds: SUITS[sky].kinds, avoid: SUITS[sky].avoid })
  const tourDay = when.asked && when.asked !== when.today ? { date: when.asked } : {}
  if (ask !== 'forecast') {
    const { why, ...kinds } = suits(ask)
    return { line: why, ...tourDay, ...kinds }
  }
  const first = when.asked ?? when.saved ?? when.today
  const wanted = /\bcuoi tuan\b/.test(normalize(text)) && weekday(first) === 'Thứ Bảy' ? [first, addDays(first, 1)] : [first]
  const all = await forecast()
  if (!all) return { line: 'Mình chưa lấy được dự báo thời tiết lúc này, bạn hỏi lại sau ít phút nhé.', ...tourDay }
  const days = wanted.flatMap(date => all.find(day => day.date === date) ?? [])
  if (!days.length) return { line: `Hiện chưa có dự báo cho ${named(first)}, dự báo chỉ có trước khoảng hai tuần.`, ...tourDay }
  // A wet Saturday and a better Sunday: the better day is searched, and the reply says so.
  const better = days.length === 2 && skyOf(days[0]) === 'wet' && skyOf(days[1]) !== 'wet' ? days[1] : undefined
  const { why, ...kinds } = suits(skyOf(better ?? days[0]))
  return {
    line: [
      `Dự báo ở Hà Nội theo Open-Meteo: ${days.map(dayText).join('; ')}.`,
      better ? `${weekday(better.date)} ít mưa hơn nên mình tìm theo ngày này.` : '',
      why,
    ].filter(Boolean).join(' '),
    ...(better ? { date: better.date } : tourDay),
    ...kinds,
  }
}
