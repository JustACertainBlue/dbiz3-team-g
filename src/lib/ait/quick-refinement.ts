// A refinement that only changes the budget, the group size or the date ("dưới 300k thôi", "30 người", "thứ 7 tuần sau
// nhé") is read in code, so the turn needs no model call and answers in well under a second. Anything else in the
// message (a craft, a place, a question) sends the turn to the model as before. Pure.
import { extractTourDate } from '@/lib/ai/tour-date'

export interface QuickStateUpdate {
  budget?: { action: 'set'; amount_vnd: number; scope: 'per_person' | 'total' }
  group_size?: { action: 'set'; value: number }
}

const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()

const BUDGET = /(?:(?:ngan sach|gia|budget)\s*)?(?:duoi|toi da|khong qua|max|under|below|tam|khoang|<=?)?\s*(\d+(?:[.,]\d+)*)\s*(k|nghin|ngan|tr|trieu|d|dong|vnd)(?![a-z])(?:\s*(?:\/|mot|moi|per|a)?\s*(nguoi|khach|pax|person|guest|ca doan|doan))?/
const GROUP = /(?:doan\s*)?(\d{1,4})\s*(?:nguoi|khach|ban|pax|hoc sinh|be|chau|guests?|people)(?![a-z])/
const DATE_WORDS = /thu\s*(?:hai|ba|tu|nam|sau|bay|[2-7])|chu nhat|cuoi tuan|tuan (?:nay|sau|toi)|ngay mai|ngay kia|ngay mot|hom nay|tomorrow|today|weekend|next|this|\bmai\b|\d{1,2}\s*[/-]\s*\d{1,2}(?:\s*[/-]\s*\d{2,4})?|ngay\s+\d{1,2}|thang\s+\d{1,2}|(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)/g
const FILLER = /\b(?:thi sao|duoc khong|khong|ko|ok|oke|okay|thoi|nhe|nha|nhe|di|doi|sang|thanh|lai|con|cho|minh|toi|em|anh|chi|voi|va|thi|vay|the|ngay|vao|la|duoc|a|ah|u|uh|um|nhu|moi|mot|nguoi|khach|ca|doan|tong|chi phi|gia|ngan sach|budget|please|pls|and|for|on|to|change|make|it|the|only|just|thoi nhe|nho|giup|xem|tim|lay|nua|hon|tren|it|nhieu)\b/g

function amountOf(raw: string, unit: string): number | undefined {
  const value = Number(raw.replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.'))
  if (!Number.isFinite(value) || value <= 0) return undefined
  if (unit === 'k' || unit === 'nghin' || unit === 'ngan') return Math.round(value * 1000)
  if (unit === 'tr' || unit === 'trieu') return Math.round(value * 1_000_000)
  return Math.round(value)
}

/** The state update for a budget / group size / date-only message; null when the message says anything else. */
export function quickRefinement(text: string, now: Date): QuickStateUpdate | null {
  let rest = ` ${fold(text)} `
  if (rest.length > 80 || /\?/.test(rest)) return null
  const update: QuickStateUpdate = {}
  const budget = rest.match(BUDGET)
  if (budget) {
    const amount = amountOf(budget[1], budget[2])
    if (amount === undefined || amount < 10_000) return null
    const total = budget[3] === 'ca doan' || budget[3] === 'doan' || /\b(?:ca doan|tong)\b/.test(rest)
    update.budget = { action: 'set', amount_vnd: amount, scope: total ? 'total' : 'per_person' }
    rest = rest.replace(budget[0], ' ')
  }
  const group = rest.match(GROUP)
  if (group) {
    const value = Number(group[1])
    if (!Number.isInteger(value) || value <= 0) return null
    update.group_size = { action: 'set', value }
    rest = rest.replace(group[0], ' ')
  }
  const date = extractTourDate(text, now)
  rest = rest.replace(DATE_WORDS, ' ')
  const leftover = rest.replace(FILLER, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
  if (leftover) return null
  if (!update.budget && !update.group_size && !date) return null
  return update
}
