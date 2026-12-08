import { addDays, hanoiDate, isQueryDate } from '@/lib/booking/clock'

// Issue #156 (spec-AIT FR-003: "Do not invent extracted requirements"): read the first date the
// Agency wrote. A date with a year is kept as written; a date without a year is its next upcoming
// occurrence counted from today in Asia/Ho_Chi_Minh (today itself included). A date that does not
// exist (31/02, 12/20 read as day 12 of month 20) is not extracted, so the follow-up question asks.

const WEEKDAYS_VI = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'] as const
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

export function hanoiTodayInfo(now: Date): {
  isoDate: string
  weekdayIndex: number
  weekdayVi: string
  weekdayEn: string
} {
  const isoDate = hanoiDate(now.getTime())
  const [year, month, day] = isoDate.split('-').map(Number)
  const weekdayIndex = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return {
    isoDate,
    weekdayIndex,
    weekdayVi: WEEKDAYS_VI[weekdayIndex],
    weekdayEn: WEEKDAYS_EN[weekdayIndex],
  }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = String.raw`(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?`
const ORDINAL = '(?:st|nd|rd|th)?'
const YEAR = String.raw`(?:,?\s*(\d{4})\b)?`

const DATE_PATTERN = new RegExp(
  [
    String.raw`\b(\d{4})-(\d{2})-(\d{2})\b`,
    String.raw`\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b`,
    String.raw`\b${MONTH}\s*(\d{1,2})${ORDINAL}\b${YEAR}`,
    String.raw`\b(\d{1,2})${ORDINAL}\s*(?:of\s+)?${MONTH}(?![a-z])${YEAR}`,
  ].join('|'),
  'i',
)

const pad = (n: number) => String(n).padStart(2, '0')
const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1

function resolve(day: number, month: number, year: number | undefined, today: string): string | undefined {
  if (year !== undefined) {
    const date = `${year}-${pad(month)}-${pad(day)}`
    return isQueryDate(date) ? date : undefined
  }
  const thisYear = Number(today.slice(0, 4))
  // Up to four years ahead so 29 Feb finds the next leap year.
  for (let y = thisYear; y <= thisYear + 4; y++) {
    const date = `${y}-${pad(month)}-${pad(day)}`
    if (isQueryDate(date) && date >= today) return date
  }
  return undefined
}

const VI_WEEKDAY_MAP: Record<string, number> = {
  'chu nhat': 0,
  hai: 1, '2': 1,
  ba: 2, '3': 2,
  tu: 3, '4': 3,
  nam: 4, '5': 4,
  sau: 5, '6': 5,
  bay: 6, '7': 6,
}

const EN_WEEKDAY_MAP: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
}

function foldAscii(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
}

export function extractTourDate(text: string, now: Date): string | undefined {
  const todayInfo = hanoiTodayInfo(now)
  const today = todayInfo.isoDate
  const lower = text.toLowerCase()
  const relative = foldAscii(text)

  if (/(?<![a-z0-9])(?:hom nay|today)(?![a-z0-9])/.test(relative)) {
    return today
  }
  if (/(?<![\p{L}\d])(?:ngày\s+mai|mai|tomorrow)(?![\p{L}\d])/iu.test(lower)) {
    return addDays(today, 1)
  }
  if (/(?<![\p{L}\d])(?:ngày\s+(?:kia|mốt))(?![\p{L}\d])/iu.test(lower)) {
    return addDays(today, 2)
  }

  const todayMonIdx = (todayInfo.weekdayIndex + 6) % 7

  const viWeekday = relative.match(
    /(?<![a-z0-9])(?:thu\s+(hai|ba|tu|nam|sau|bay|[2-7])|chu\s+nhat)(?![a-z0-9])(?:\s+(tuan\s+nay|tuan\s+sau|nay|toi|sau)(?![a-z0-9]))?/,
  )
  if (viWeekday) {
    const targetWeekday = viWeekday[1] ? VI_WEEKDAY_MAP[viWeekday[1]] : 0
    const modifier = viWeekday[2]?.replace(/\s+/g, ' ')
    const delta = (targetWeekday - todayInfo.weekdayIndex + 7) % 7
    let offset = delta
    if (modifier === 'tuan sau') {
      const targetMonIdx = (targetWeekday + 6) % 7
      offset = (7 - todayMonIdx) + targetMonIdx
    } else if (modifier === 'toi') {
      offset = delta === 0 ? 7 : delta
    } else if (modifier === 'sau') {
      offset = delta + 7
    }
    return addDays(today, offset)
  }

  const enWeekday = relative.match(
    /(?<![a-z0-9])(?:(this|next)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?![a-z0-9])/,
  )
  if (enWeekday) {
    const modifier = enWeekday[1]
    const targetWeekday = EN_WEEKDAY_MAP[enWeekday[2]]
    const delta = (targetWeekday - todayInfo.weekdayIndex + 7) % 7
    let offset = delta
    if (modifier === 'next') {
      const targetMonIdx = (targetWeekday + 6) % 7
      offset = delta === 0 ? 7 : (7 - todayMonIdx) + targetMonIdx
    }
    return addDays(today, offset)
  }

  if (/(?<![a-z0-9])(?:cuoi tuan sau|next weekend)(?![a-z0-9])/.test(relative)) {
    return addDays(today, (7 - todayMonIdx) + 5)
  }
  if (/(?<![a-z0-9])(?:cuoi tuan(?:\s+nay)?|(?:this\s+)?weekend)(?![a-z0-9])/.test(relative)) {
    const saturdayOffset = (6 - todayInfo.weekdayIndex + 7) % 7
    return addDays(today, saturdayOffset)
  }

  const m = text.match(DATE_PATTERN)
  if (!m) return undefined
  const num = (i: number) => (m[i] === undefined ? undefined : Number(m[i]))
  if (m[1]) return resolve(num(3)!, num(2)!, num(1), today)
  if (m[4]) return resolve(num(4)!, num(5)!, num(6), today)
  if (m[7]) return resolve(num(8)!, monthNumber(m[7]), num(9), today)
  return resolve(num(10)!, monthNumber(m[11]), num(12), today)
}

export function isValidRelativeDateForSpan(isoDate: string, rawSpan: string, now: Date): boolean {
  if (!isQueryDate(isoDate)) return false
  const todayInfo = hanoiTodayInfo(now)
  const today = todayInfo.isoDate
  if (isoDate < today) return false

  const parsed = extractTourDate(rawSpan, now)
  const relative = foldAscii(rawSpan)
  if (parsed) {
    if (/(?<![a-z0-9])(?:cuoi tuan(?:\s+nay|\s+sau)?|(?:this\s+|next\s+)?weekend)(?![a-z0-9])/.test(relative)) {
      return isoDate === parsed || isoDate === addDays(parsed, 1)
    }
    return isoDate === parsed
  }

  const todayMonIdx = (todayInfo.weekdayIndex + 6) % 7
  if (/(?<![a-z0-9])(?:tuan sau|next week)(?![a-z0-9])/.test(relative)) {
    const nextMonday = addDays(today, 7 - todayMonIdx)
    const nextSunday = addDays(today, 13 - todayMonIdx)
    return isoDate >= nextMonday && isoDate <= nextSunday
  }
  if (/(?<![a-z0-9])(?:tuan nay|this week)(?![a-z0-9])/.test(relative)) {
    const thisSunday = addDays(today, 6 - todayMonIdx)
    return isoDate >= today && isoDate <= thisSunday
  }
  return false
}

export type WeekdayCode = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'

export interface StructuredDateExpr {
  kind: 'absolute' | 'weekday' | 'weekend' | 'relative_day' | 'relative_week' | 'relative_month'
  day?: number | null
  month?: number | null
  year?: number | null
  weekday?: WeekdayCode | null
  which?: 'today' | 'tomorrow' | 'day_after' | 'this' | 'next' | null
}

const WEEKDAY_CODE_TO_INDEX: Record<WeekdayCode, number> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
}

export type ResolvedStructuredDate =
  | { iso: string; error?: undefined }
  | { iso?: undefined; error: 'invalid_date' | 'past_date'; display: string }

/**
 * Pure date resolution from an LLM-supplied structured date expression.
 * - Missing year uses the current year in Asia/Ho_Chi_Minh; if already passed, uses next year.
 * - Explicit past year or non-existent calendar date (e.g. 31/02) returns a validation error.
 */
export function resolveStructuredDate(expr: StructuredDateExpr, now: Date): ResolvedStructuredDate {
  const todayInfo = hanoiTodayInfo(now)
  const today = todayInfo.isoDate
  const todayMonIdx = (todayInfo.weekdayIndex + 6) % 7

  switch (expr.kind) {
    case 'absolute': {
      const day = expr.day ?? 0
      const month = expr.month ?? 0
      const explicitYear = typeof expr.year === 'number' && Number.isInteger(expr.year) ? expr.year : undefined
      const display = explicitYear !== undefined
        ? `${pad(day)}/${pad(month)}/${explicitYear}`
        : `${pad(day)}/${pad(month)}`
      if (!Number.isInteger(day) || !Number.isInteger(month) || month < 1 || month > 12 || day < 1 || day > 31) {
        return { error: 'invalid_date', display }
      }
      if (explicitYear !== undefined) {
        const iso = `${explicitYear}-${pad(month)}-${pad(day)}`
        if (!isQueryDate(iso)) return { error: 'invalid_date', display }
        if (iso < today) return { error: 'past_date', display }
        return { iso }
      }
      const thisYear = Number(today.slice(0, 4))
      if (month === 2 && day === 29) {
        for (let y = thisYear; y <= thisYear + 8; y++) {
          const iso = `${y}-02-29`
          if (isQueryDate(iso) && iso >= today) return { iso }
        }
        return { error: 'invalid_date', display }
      }
      const thisYearIso = `${thisYear}-${pad(month)}-${pad(day)}`
      if (!isQueryDate(thisYearIso)) return { error: 'invalid_date', display }
      if (thisYearIso >= today) return { iso: thisYearIso }
      return { iso: `${thisYear + 1}-${pad(month)}-${pad(day)}` }
    }
    case 'relative_day': {
      if (expr.which === 'tomorrow') return { iso: addDays(today, 1) }
      if (expr.which === 'day_after') return { iso: addDays(today, 2) }
      return { iso: today }
    }
    case 'weekday': {
      const code = expr.weekday
      if (!code || !(code in WEEKDAY_CODE_TO_INDEX)) {
        return { error: 'invalid_date', display: String(code ?? '') }
      }
      const targetWeekday = WEEKDAY_CODE_TO_INDEX[code]
      const delta = (targetWeekday - todayInfo.weekdayIndex + 7) % 7
      if (expr.which === 'next') {
        const targetMonIdx = (targetWeekday + 6) % 7
        const offset = (7 - todayMonIdx) + targetMonIdx
        return { iso: addDays(today, offset) }
      }
      return { iso: addDays(today, delta) }
    }
    case 'weekend': {
      if (expr.which === 'next') {
        return { iso: addDays(today, (7 - todayMonIdx) + 5) }
      }
      const saturdayOffset = (6 - todayInfo.weekdayIndex + 7) % 7
      return { iso: addDays(today, saturdayOffset) }
    }
    case 'relative_week': {
      if (expr.which === 'next') {
        return { iso: addDays(today, 7 - todayMonIdx) }
      }
      return { iso: today }
    }
    case 'relative_month': {
      const [yStr, mStr] = today.split('-')
      let year = Number(yStr)
      let month = Number(mStr)
      if (expr.which === 'next') {
        month += 1
        if (month > 12) {
          month = 1
          year += 1
        }
      }
      const day = typeof expr.day === 'number' && Number.isInteger(expr.day) && expr.day >= 1 && expr.day <= 31
        ? expr.day
        : 1
      const iso = `${year}-${pad(month)}-${pad(day)}`
      if (!isQueryDate(iso)) return { error: 'invalid_date', display: `${pad(day)}/${pad(month)}/${year}` }
      if (iso < today) return { error: 'past_date', display: `${pad(day)}/${pad(month)}/${year}` }
      return { iso }
    }
  }
}
