// AI matching v2 — rule parser. Reads one customer message into criteria values and turn cues, using only the
// step 2 dictionary (lexicon.ts). No model call, no I/O. Values are only ever taken from words in the message.
import { addDays, isQueryDate } from '@/lib/booking/clock'
import { hanoiTodayInfo } from '@/lib/ai/tour-date'
import type { Audience, ExperienceKind, Purpose } from '../intent-profile'
import { normalize, hasPhrase, escape, fold } from './normalize'
import * as L from './lexicon'

export interface ParsedTurn {
  text: string
  normalized: string
  crafts: string[]
  removeCrafts: string[]
  clearCrafts: boolean
  anyCraft: boolean
  villages: string[]
  removeVillages: string[]
  unsupportedCraft?: string
  /** A craft village named by the customer that has no workshop on the platform ("làng gốm Chu Đậu"). */
  offPlatformVillage?: string
  groupSize?: number
  groupSizeGuessed?: boolean
  budget?: { amount: number; scope: 'per_person' | 'total' | 'unspecified' }
  bareNumber?: number
  budgetAny: boolean
  clearBudget: boolean
  date?: string
  /** A full date with its year that is already past ("01/12/2026" on 20/12/2026): said, never searched (AI-06). */
  datePast?: string
  dateShiftDays?: number
  dateVague?: string
  dateAny: boolean
  origin?: string
  originNone: boolean
  audience?: Audience
  purpose?: Purpose
  kinds?: ExperienceKind[]
  nearest: boolean
  cheapest: boolean
  cues: {
    newRequest: boolean
    change: boolean
    add: boolean
    remove: boolean
    back: boolean
    selfCorrect: boolean
    moreOptions: boolean
    why: boolean
    whatUnderstood: boolean
    question: boolean
    knowledge: boolean
    cardQuestion: boolean
    platform: boolean
    outOfScope: boolean
    injection: boolean
    agree: boolean
    search: boolean
    /** "đi buổi tối được không", "mấy giờ mở cửa" (jade 22/12): a question about the time of day, not a search. */
    timeOfDay: boolean
    /** "trẻ em khâu nón có nguy hiểm không" (jade 22/12): a safety question, answered from the workshops' profiles. */
    safety: boolean
    /** "có gì mà tận 120k", "sao đắt vậy" (jade 22/12): asks why a price is what it is; the amount is not a budget. */
    priceWhy: boolean
  }
}

const WORD_NUMBERS: Record<string, number> = {
  mot: 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5, lam: 5, sau: 6, bay: 7, tam: 8, chin: 9, muoi: 10, chuc: 10,
}

/** "hai muoi lam" → 25, "muoi lam" → 15, "mot chuc" → 10. Returns undefined when no number word run is found. */
function wordNumber(words: string[]): number | undefined {
  if (!words.length) return undefined
  let total = 0
  let current = 0
  let seen = false
  for (const w of words) {
    if (w === 'muoi' || w === 'chuc') { current = (current || 1) * 10; seen = true; continue }
    if (w === 'tram') { current = (current || 1) * 100; total += current; current = 0; seen = true; continue }
    if (w === 'nghin' || w === 'ngan') { total = (total + current || 1) * 1000; current = 0; seen = true; continue }
    if (w === 'trieu' || w === 'cu') { total = (total + current || 1) * 1_000_000; current = 0; seen = true; continue }
    if (w === 'ruoi') { current = (current || 0) + 0.5; seen = true; continue }
    const n = WORD_NUMBERS[w]
    if (n === undefined) return undefined
    current = current >= 10 && current % 10 === 0 ? current + n : (current ? current * 10 + n : n)
    seen = true
  }
  return seen ? total + current : undefined
}

/** Replace spelled-out numbers before a person or money word with digits ("muoi lam nguoi" → "15 nguoi"). */
function digitize(n: string): string {
  const units = '(?:mot|hai|ba|bon|tu|nam|lam|sau|bay|tam|chin|muoi|chuc)'
  return n
    .replace(new RegExp(`\\b(${units}(?: ${units})*) (nguoi|khach|ban|em|hoc sinh|sinh vien)\\b`, 'g'), (m, words: string, unit: string) => {
      const v = wordNumber(words.split(' '))
      return v ? `${v} ${unit}` : m
    })
    .replace(/\b(mot|hai|ba|bon|nam|sau|bay|tam|chin) trieu ruoi\b/g, (_m, w: string) => `${WORD_NUMBERS[w] * 1000 + 500}k`)
    .replace(/\b(mot|hai|ba|bon|nam|sau|bay|tam|chin) tram ruoi\b/g, (_m, w: string) => `${WORD_NUMBERS[w] * 100 + 50}k`)
    .replace(/\b(mot|hai|ba|bon|nam|sau|bay|tam|chin) trieu\b/g, (_m, w: string) => `${WORD_NUMBERS[w]} trieu`)
    .replace(/\b(mot|hai|ba|bon|nam|sau|bay|tam|chin) tram (nghin|ngan|k)\b/g, (_m, w: string) => `${WORD_NUMBERS[w] * 100}k`)
    .replace(/\b(mot|hai|ba|bon|nam|sau|bay|tam|chin) tram\b/g, (_m, w: string) => `${WORD_NUMBERS[w] * 100}k`)
}

function phraseHits(n: string, phrases: readonly string[]): Array<{ phrase: string; index: number }> {
  const hits: Array<{ phrase: string; index: number }> = []
  for (const phrase of phrases) {
    const re = new RegExp(`(?:^|[^a-z0-9])(${escape(fold(phrase))})(?![a-z0-9])`, 'g')
    for (const m of n.matchAll(re)) hits.push({ phrase, index: (m.index ?? 0) + m[0].length - m[1].length })
  }
  return hits
}

const NEGATED_BEFORE = /(?:(?:bo|khong can|khong muon|khong thich|khong phai|khoi|tru|bot|loai)\s+(?:di\s+|lam\s+|xem\s+|nghe\s+|lang\s+|lua chon\s+)?|\bkhong\s+(?:(?:di|lam|xem|hoc)\s+)?(?:lang\s+)?)$/

/** Crafts named in the message, with their position, and those named right after a removal word. */
function readCrafts(n: string, raw: string) {
  const found: Array<{ craft: string; index: number; removed: boolean; length: number }> = []
  for (const entry of L.CRAFT_PHRASES) {
    for (const hit of phraseHits(n, entry.phrases)) {
      // "rối" and "gỗ" without diacritics are everyday words ("rồi", "go"): accept them only with their accent.
      if (hit.phrase === 'roi' && !/rối/.test(raw)) continue
      if (hit.phrase === 'go' && !/gỗ/.test(raw)) continue
      if (hit.phrase === 'non' && !/nón/.test(raw) && !/\bnon\s*la\b/.test(n)) continue
      if (hit.phrase === 'lua' && /lua chon|lua tuoi/.test(n.slice(hit.index, hit.index + 12))) continue
      if (hit.phrase === 'gom' && /bao gom/.test(n.slice(Math.max(0, hit.index - 4), hit.index + 3))) continue
      const before = n.slice(Math.max(0, hit.index - 24), hit.index)
      found.push({ craft: entry.craft, index: hit.index, removed: NEGATED_BEFORE.test(before), length: hit.phrase.length })
    }
  }
  // Drop a short hit inside a longer one at the same place ("lua" inside "det lua").
  const kept = found.filter(a => !found.some(b => b !== a && b.index <= a.index && b.index + b.length >= a.index + a.length && b.length > a.length))
  // A list after a removal word is removed whole ("không phải gốm lụa", "không muốn gốm và lụa") (step 4, V6).
  kept.sort((a, b) => a.index - b.index)
  for (let i = 1; i < kept.length; i += 1) {
    const prev = kept[i - 1]
    if (prev.removed && /^\s*(?:,\s*)?(?:va|hay|hoac|voi|lan|cung)?\s*$/.test(n.slice(prev.index + prev.length, kept[i].index))) kept[i].removed = true
  }
  return kept
}

function readVillages(n: string) {
  const found: Array<{ name: string; craft: string; index: number; removed: boolean }> = []
  for (const village of L.VILLAGES) {
    for (const hit of phraseHits(n, village.phrases)) {
      if (village.name === 'Chuông' && hit.phrase === 'chuong' && !/lang chuong|non chuong|o chuong|chuong thanh oai/.test(n)) continue
      const before = n.slice(Math.max(0, hit.index - 24), hit.index)
      found.push({ name: village.name, craft: village.craft, index: hit.index, removed: NEGATED_BEFORE.test(before) })
    }
  }
  return found
}

const PERSON = L.PERSON_WORDS.map(w => escape(w)).join('|')

function readGroup(n: string): { size?: number; guessed?: boolean } {
  const vehicles = [...n.matchAll(/\b(\d+)\s*xe\s*(\d+)\s*cho\b/g)]
  if (vehicles.length) return { size: vehicles.reduce((sum, m) => sum + Number(m[1]) * Number(m[2]), 0), guessed: true }
  const family = n.match(/\bgia dinh (?:co )?(\d+) (?:be|chau|con|dua tre)\b/)
  if (family) return { size: Number(family[1]) + 2, guessed: true }
  const range = n.match(new RegExp(`\\b(\\d+)\\s*(?:-|den|toi)\\s*(\\d+)\\s*(?:${PERSON})\\b`))
  if (range) return { size: Math.max(Number(range[1]), Number(range[2])) }
  const withWord = [...n.matchAll(new RegExp(`(?<![\\d/.,-])\\b(\\d{1,3})\\s*(?:${PERSON})\\b`, 'g'))]
    .filter(m => !/\b(?:them|cong them|bot)\s*$/.test(n.slice(Math.max(0, (m.index ?? 0) - 10), m.index)))
    // "dưới 200k 1 người" (jade 22/12): "1 người" right after an amount says the amount is per person, not the group.
    .filter(m => !(m[1] === '1' && /(?:\d\s*(?:k|nghin|ngan|tr|trieu|d|dong|vnd)|\d{3})\s*(?:\/|cho|moi|mot)?\s*$/.test(n.slice(Math.max(0, (m.index ?? 0) - 16), m.index))))
  if (withWord.length) return { size: Number(withWord.at(-1)![1]) }
  const doan = n.match(/\b(?:doan|nhom|lop|team)\s*(?:khoang|tam|co)?\s*(\d{1,3})\b(?!\s*(?:k|nghin|ngan|tr|trieu|\/|-|thang))/)
  if (doan) return { size: Number(doan[1]) }
  return {}
}

/** Money: "300k", "300 nghìn", "1tr2", "3 triệu 6", "300.000", "200-300k". Returns the largest amount named. */
function readBudget(n: string): ParsedTurn['budget'] | undefined {
  const amounts: Array<{ amount: number; index: number; end: number }> = []
  const unit = (u: string) => (/^(?:tr|trieu|cu)$/.test(u) ? 1_000_000 : 1000)
  for (const m of n.matchAll(/(?<![\/\d.,])\b(\d+(?:[.,]\d+)?)\s*(k|nghin|ngan(?!\s+(?:sach|hang))|tr|trieu|cu)\b(?:\s*(\d)(?!\s*(?:nguoi|khach|\/|-)))?/g)) {
    const base = Number(m[1].replace(',', '.'))
    const u = unit(m[2])
    let amount = base * u
    if (m[3] && u === 1_000_000) amount += Number(m[3]) * 100_000
    amounts.push({ amount, index: m.index ?? 0, end: (m.index ?? 0) + m[0].length })
  }
  for (const m of n.matchAll(/\b(\d+)tr(\d)\b/g)) amounts.push({ amount: Number(m[1]) * 1_000_000 + Number(m[2]) * 100_000, index: m.index ?? 0, end: (m.index ?? 0) + m[0].length })
  // "150.000đ" folds to "150.000d": the đ written straight after the number still ends it (AI-04, 20/12).
  for (const m of n.matchAll(/\b(\d{1,3}(?:[.,]\d{3})+|\d{5,})(?:\b|(?=d\b|dong\b|vnd\b))(?!\s*\/\d)/g)) {
    const amount = Number(m[1].replace(/[.,]/g, ''))
    if (amount >= 10_000) amounts.push({ amount, index: m.index ?? 0, end: (m.index ?? 0) + m[0].length })
  }
  // "200-300k": the lower number borrows the unit of the upper one; only the upper bound matters.
  for (const m of n.matchAll(/\b(\d+)\s*-\s*(\d+)\s*(k|nghin|ngan|tr|trieu)\b/g)) amounts.push({ amount: Number(m[2]) * unit(m[3]), index: m.index ?? 0, end: (m.index ?? 0) + m[0].length })
  if (!amounts.length) return undefined
  const best = amounts.reduce((a, b) => (b.amount > a.amount ? b : a))
  const around = n.slice(Math.max(0, best.index - 20), best.end + 18)
  const scope = hasPhrase(around, L.MONEY_TOTAL) ? 'total' : (/\/\s*(?:nguoi|khach|pax)|\b(?:k|nghin|ngan|d|dong|vnd|\d{3})\s*(?:cho |moi )?1\s*(?:nguoi|khach|pax)\b/.test(around) || hasPhrase(around, L.MONEY_PER_PERSON) ? 'per_person' : 'unspecified')
  return { amount: Math.round(best.amount), scope }
}

const WEEKDAY_INDEX: Record<string, number> = { 'thu 2': 1, 'thu 3': 2, 'thu 4': 3, 'thu 5': 4, 'thu 6': 5, 'thu 7': 6, 'chu nhat': 0 }

function readDate(n: string, now: Date, raw = ''): { date?: string; past?: string; shift?: number; vague?: string; any?: boolean } {
  const today = hanoiTodayInfo(now)
  const iso = today.isoDate
  const [ty, tm, td] = iso.split('-').map(Number)
  const pad = (x: number) => String(x).padStart(2, '0')
  const upcoming = (day: number, month: number, year?: number) => {
    if (year) { const d = `${year}-${pad(month)}-${pad(day)}`; return isQueryDate(d) ? d : undefined }
    for (let y = ty; y <= ty + 1; y++) { const d = `${y}-${pad(month)}-${pad(day)}`; if (isQueryDate(d) && d >= iso) return d }
    return undefined
  }
  if (hasPhrase(n, L.DATE_ANY)) return { any: true }
  const shift = n.match(/\blui (?:sang |lai )?(?:hom sau|(\d+) ngay)\b|\bsom hon (\d+) ngay\b|\bsang hom sau\b/)
  if (shift) return { shift: shift[2] ? -Number(shift[2]) : Number(shift[1] ?? 1) }
  const full = n.match(/\b(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{4}))?\b(?!\s*(?:nguoi|khach|k\b|nghin|tr\b|trieu))/)
  if (full && Number(full[2]) >= 1 && Number(full[2]) <= 12) {
    const d = upcoming(Number(full[1]), Number(full[2]), full[3] ? Number(full[3]) : undefined)
    if (d && full[3] && d < iso) return { past: d }
    if (d) return { date: d }
  }
  const words = n.match(/\b(\d{1,2}) thang (\d{1,2})\b/)
  if (words) { const d = upcoming(Number(words[1]), Number(words[2])); if (d) return { date: d } }
  const dayOnly = n.match(/\b(?:ngay|mung|hom) (\d{1,2})\b(?! thang)/)
  if (dayOnly) {
    const day = Number(dayOnly[1])
    if (day >= 1 && day <= 31) {
      // A day already past this month means next month (step 1, Q5).
      const month = day >= td ? tm : tm === 12 ? 1 : tm + 1
      const year = day >= td ? ty : tm === 12 ? ty + 1 : ty
      const d = `${year}-${pad(month)}-${pad(day)}`
      if (isQueryDate(d)) return { date: d }
    }
  }
  if (/\b(?:hom nay)\b/.test(n)) return { date: iso }
  if (/\b(?:ngay mai|mai)\b/.test(n) && !/\bmai\s*(?:tre|chau)\b/.test(n)) return { date: addDays(iso, 1) }
  // "mốt" (the day after tomorrow) only with its accent: "một" (one) folds to the same word ("làm chung một sản phẩm").
  if (/\bngay kia\b/.test(n) || (/\bmot\b/.test(n) && /(?:^|[^\p{L}])mốt(?![\p{L}])/iu.test(raw))) return { date: addDays(iso, 2) }
  if (/\b(?:noel|giang sinh)\b/.test(n)) return { date: upcoming(24, 12) }
  if (/\b(?:tet duong|tet duong lich|nam moi|1 thang 1)\b/.test(n)) return { date: upcoming(1, 1) }
  const nextWeek = /\btuan (?:sau|toi)\b/.test(n)
  const weekStart = addDays(iso, -((today.weekdayIndex + 6) % 7)) // Monday of this week
  const dayInWeek = (weekday: number, next: boolean) => {
    const offset = (weekday + 6) % 7 // Monday = 0 … Sunday = 6
    let d = addDays(weekStart, offset + (next ? 7 : 0))
    if (!next && d < iso) d = addDays(d, 7)
    return d
  }
  if (/\bcuoi tuan\b/.test(n)) {
    // Saturday; asked on that Saturday itself, "cuối tuần này" is Sunday (jade 16/12: workshops rarely take a same-day group).
    const saturday = dayInWeek(6, nextWeek)
    return { date: !nextWeek && saturday === iso ? addDays(iso, 1) : saturday }
  }
  for (const [word, weekday] of Object.entries(WEEKDAY_INDEX)) {
    if (new RegExp(`\\b${word}\\b`).test(n)) return { date: dayInWeek(weekday, nextWeek) }
  }
  if (nextWeek) return { vague: 'tuần sau' }
  if (/\bthang (?:sau|toi)\b/.test(n)) return { date: tm === 12 ? `${ty + 1}-01-01` : `${ty}-${pad(tm + 1)}-01`, vague: 'tháng sau' }
  if (/\bdau thang\b/.test(n)) return { vague: 'đầu tháng' }
  return {}
}

function readOrigin(n: string): { origin?: string; none?: boolean } {
  if (hasPhrase(n, L.ORIGIN_NONE)) return { none: true }
  const short = n.split(' ').length <= 5
  for (const place of L.PICKUP_ALIASES) {
    for (const hit of phraseHits(n, place.phrases)) {
      const before = n.slice(Math.max(0, hit.index - 22), hit.index)
      if (hasPhrase(before, L.NOT_ORIGIN_BEFORE)) continue
      if (short || hasPhrase(before, L.ORIGIN_CUES) || /\bo\s*$/.test(before)) return { origin: place.name }
    }
  }
  return {}
}

function readAudience(n: string): { audience?: Audience; purpose?: Purpose; kinds?: ExperienceKind[] } {
  for (const entry of L.AUDIENCE_PHRASES) {
    if (hasPhrase(n, entry.phrases)) {
      if (entry.audience === 'families_with_kids' && /\bbe\b/.test(n) && !/\b(?:cac be|be con|em be|cho be|be \d|\d+ be|be tu|tre)\b/.test(n) && !hasPhrase(n, ['tre con', 'tre em', 'con nho', 'gia dinh'])) continue
      return { audience: entry.audience, purpose: entry.purpose, kinds: entry.kinds }
    }
  }
  return {}
}

/** "làng gốm Chu Đậu" → Chu Đậu (known list), or any capitalised "làng X" that is not a platform village. */
function readOffPlatformVillage(text: string, n: string, namedPlatformVillage: boolean): { name: string; craft?: string } | undefined {
  const known = L.OFF_PLATFORM_VILLAGES.find(entry => hasPhrase(n, entry.phrases))
  if (known) return { name: known.name, craft: known.craft }
  if (namedPlatformVillage) return undefined
  const m = text.match(/(?:^|[^\p{L}])[Ll]àng\s+(?:nghề\s+)?(?:(?:gốm|lụa|nón|thêu|gỗ|mây tre|rối nước)\s+)?(\p{Lu}\p{Ll}*(?:\s+\p{Lu}\p{Ll}*){0,2})/u)
  if (!m) return undefined
  const name = m[1]
  if (L.VILLAGES.some(v => v.phrases.includes(fold(name))) || /^(?:Nghề|Gốm)$/.test(name)) return undefined
  return { name }
}

export function parseTurn(text: string, now: Date): ParsedTurn {
  const raw = text.toLowerCase()
  const n = digitize(normalize(text))
  const selfCorrectAt = Math.max(...L.SELF_CORRECT.map(p => {
    const hits = phraseHits(n, [p]); return hits.length ? hits.at(-1)!.index : -1
  }))
  const craftHits = readCrafts(n, raw)
  const villageHits = readVillages(n)
  // After "à quên…", only what comes after the correction counts (step 2, "à quên, nhầm, ý là").
  const notButAt = n.search(/\bkhong phai\b.{0,40}?\bma la\b/)
  const correctionAt = notButAt >= 0 ? Math.max(selfCorrectAt, n.indexOf('ma la', notButAt)) : selfCorrectAt
  const kept = <T extends { index: number }>(hits: T[]) => (correctionAt >= 0 && hits.some(h => h.index > correctionAt) ? hits.filter(h => h.index > correctionAt) : hits)
  const crafts = [...new Set(kept(craftHits).filter(h => !h.removed).map(h => h.craft))]
  const removeCrafts = [...new Set(craftHits.filter(h => h.removed).map(h => h.craft))]
  const villages = kept(villageHits).filter(h => !h.removed)
  const removeVillages = [...new Set(villageHits.filter(h => h.removed).map(h => h.name))]
  for (const v of villages) if (!crafts.includes(v.craft) && !removeCrafts.includes(v.craft)) crafts.push(v.craft)
  const unsupported = L.UNSUPPORTED_CRAFT_PHRASES.find(entry => hasPhrase(n, entry.phrases))
  const offPlatform = readOffPlatformVillage(text, n, villages.length > 0)
  if (offPlatform?.craft && !crafts.includes(offPlatform.craft) && !removeCrafts.includes(offPlatform.craft)) crafts.push(offPlatform.craft)

  const group = readGroup(n)
  const budget = readBudget(n)
  const date = readDate(n, now, raw)
  const origin = readOrigin(n)
  const who = readAudience(n)
  let kinds = who.kinds
  const purposeHit = L.PURPOSE_PHRASES.find(entry => hasPhrase(n, entry.phrases))
  if (hasPhrase(n, L.WATCH_ONLY)) kinds = ['tour_only']
  else if (hasPhrase(n, L.HANDS_ON)) kinds = ['hands_on']
  const bare = n.match(/^(?:nang len|tang len|ha xuong|giam xuong|len|xuong)?\s*(\d{1,4})\s*(?:duoc|nhe|thoi|nha|di)?\s*\??$/) ?? n.match(/\b(?:nang len|tang len|ha xuong|giam xuong)\s*(\d{1,4})\b/)

  const has = (list: readonly string[]) => hasPhrase(n, list)
  // "… được ko", "… có hok" count like "… được không" (jade 22/12).
  const question = /\?\s*$/.test(text.trim()) || has(L.QUESTION_WORDS) || /\b(?:khong|chua|ko|k|hok|hong|kh)(?: ma| a| vay| nhi| ha)?\s*$/.test(n) && /\b(?:co|duoc|xa|gan|nguy hiem|an toan)\b/.test(n)
  return {
    text,
    normalized: n,
    crafts,
    removeCrafts,
    clearCrafts: /\bbo (?:loc )?nghe\b|\bnghe (?:gi|nao) cung duoc\b/.test(n),
    anyCraft: has(L.ANY_CRAFT),
    villages: [...new Set(villages.map(v => v.name))],
    removeVillages,
    unsupportedCraft: unsupported?.label,
    ...(offPlatform ? { offPlatformVillage: offPlatform.name } : {}),
    groupSize: group.size,
    groupSizeGuessed: group.guessed,
    budget,
    bareNumber: bare && !budget && group.size === undefined ? Number(bare[1]) : undefined,
    budgetAny: has(L.BUDGET_ANY),
    // "ưu tiên chương trình cao cấp" answers the AI-14 question: the budget gives way.
    clearBudget: /\bbo (?:loc )?(?:ngan sach|gia)\b|\buu tien (?:chuong trinh )?(?:cao cap|tron ngay)\b/.test(n),
    date: date.date,
    dateShiftDays: date.shift,
    ...(date.past ? { datePast: date.past } : {}),
    dateVague: date.vague,
    dateAny: Boolean(date.any),
    origin: origin.origin,
    originNone: Boolean(origin.none),
    audience: who.audience,
    purpose: purposeHit?.purpose ?? who.purpose,
    kinds,
    nearest: has(L.NEAREST),
    cheapest: has(L.CHEAPEST) && !/\bkhong re\b/.test(n),
    cues: {
      newRequest: has(L.NEW_REQUEST) || (has(L.RESET) && !removeCrafts.length && !removeVillages.length && !crafts.length && !villages.length),
      change: has(L.CHANGE),
      add: has(L.ADD) && !/\b(?:ca doan|ca ngay|ca hai)\b/.test(n),
      remove: has(L.REMOVE),
      back: has(L.BACK),
      selfCorrect: selfCorrectAt >= 0,
      moreOptions: has(L.MORE_OPTIONS),
      why: has(L.WHY) && /\b(?:tai sao|vi sao|sao)\b/.test(n),
      whatUnderstood: has(L.WHAT_UNDERSTOOD),
      question,
      knowledge: /\b(?:co gi dac biet|dac biet|noi tieng|lich su|nguon goc|y nghia|la gi)\b/.test(n),
      cardQuestion: /\b(?:cai|xuong|cho|the) (?:thu (?:nhat|hai|ba|\d)|dau tien|do|nay|kia)\b/.test(n),
      platform: has(L.PLATFORM_TOPICS),
      // "nghe kể chuyện nghề" is about the craft, not a request to tell a story (step 4, V8).
      outOfScope: hasPhrase(n.replace(/\bke chuyen (?:ve )?(?:nghe|lang|lang nghe)\b/g, ' '), L.OUT_OF_SCOPE),
      injection: has(L.INJECTION),
      agree: /^(?:ok|duoc|u|uh|vang|dung roi|chuan|chot|ok luon|duoc roi)(?: nhe| nha| luon)?\.?$/.test(n),
      search: has(L.SEARCH_WORDS) || L.DISCOVERY.test(n),
      timeOfDay: L.TIME_OF_DAY.test(n),
      safety: L.SAFETY.test(n),
      priceWhy: L.PRICE_WHY.test(n),
    },
  }
}

/** True when the message names at least one criterion value. */
export function hasValues(p: ParsedTurn): boolean {
  return Boolean(p.crafts.length || p.villages.length || p.unsupportedCraft || p.groupSize !== undefined || p.budget || p.date || p.datePast
    || p.dateShiftDays !== undefined || p.origin || p.audience || p.kinds || p.nearest || p.cheapest || p.removeCrafts.length
    || p.removeVillages.length || p.clearCrafts || p.clearBudget || p.budgetAny || p.dateAny || p.originNone || p.anyCraft)
}
