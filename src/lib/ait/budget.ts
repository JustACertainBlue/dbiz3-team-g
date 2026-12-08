const EXPLICIT_MONEY_AMOUNT =
  /(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?|\d+)\s*(k\b(?!m)|nghìn|ngàn|triệu|đồng|đ|vnd)(?![\p{L}])/iu

export function parseExplicitBudgetAmount(text: string): number | undefined {
  const match = EXPLICIT_MONEY_AMOUNT.exec(text)
  if (!match) return undefined

  const rawAmount = match[1]
  const isThousandsGrouped = /^\d{1,3}(?:[.,]\d{3})+$/.test(rawAmount)
  const amount = isThousandsGrouped
    ? Number(rawAmount.replace(/[.,]/g, ''))
    : Number(rawAmount.replace(',', '.'))
  if (!Number.isFinite(amount) || amount <= 0) return undefined

  const unit = match[2].toLowerCase()
  const multiplier = unit === 'k' || unit === 'nghìn' || unit === 'ngàn'
    ? 1000
    : unit === 'triệu'
      ? 1_000_000
      : 1
  const result = amount * multiplier
  return Number.isFinite(result) ? result : undefined
}

// ── Budget ranges and deterministic budget detection ─────────────────────────────────────────────
// Agencies write "100-200k", "100 đến 200k", "từ 100k tới 200k", "1-2 triệu". A range means "up to the upper
// bound" per guest: the upper bound is the budget the matching pipeline filters on. The lower bound is not a
// requirement (cheaper experiences stay eligible), so it is only returned for information.
const MONEY_NUMBER = String.raw`(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)`
const MONEY_UNIT = String.raw`(k\b(?!m)|nghìn|ngàn|triệu|tr\b|đồng|đ|vnd)(?![\p{L}])`
const RANGE_SEPARATOR = String.raw`\s*(?:-|–|—|~|đến|tới|den|toi)\s*`
const BUDGET_RANGE = new RegExp(
  `${MONEY_NUMBER}\\s*(?:${MONEY_UNIT})?${RANGE_SEPARATOR}${MONEY_NUMBER}\\s*${MONEY_UNIT}`,
  'iu',
)

function moneyMultiplier(unit: string): number {
  const lower = unit.toLowerCase()
  if (lower === 'k' || lower === 'nghìn' || lower === 'ngàn') return 1000
  if (lower === 'triệu' || lower === 'tr') return 1_000_000
  return 1
}

function moneyValue(raw: string): number {
  const grouped = /^\d{1,3}(?:[.,]\d{3})+$/.test(raw)
  return grouped ? Number(raw.replace(/[.,]/g, '')) : Number(raw.replace(',', '.'))
}

export interface BudgetRange { min: number; max: number; span: string }

/** "100-200k" → { min: 100000, max: 200000 }. The unit of the second number applies to the first when it has none. */
export function parseBudgetRange(text: string): BudgetRange | undefined {
  const match = BUDGET_RANGE.exec(text)
  if (!match) return undefined
  const secondUnit = match[4]
  const firstUnit = match[2] ?? secondUnit
  const first = moneyValue(match[1]) * moneyMultiplier(firstUnit)
  const second = moneyValue(match[3]) * moneyMultiplier(secondUnit)
  if (![first, second].every(value => Number.isFinite(value) && value > 0)) return undefined
  return { min: Math.min(first, second), max: Math.max(first, second), span: match[0] }
}

const GROUP_TOTAL_CUE = /(?:cả\s*đoàn|toàn\s*đoàn|tổng\s*đoàn|tổng\s*cộng|tổng\s*ngân\s*sách|total|in\s+total)/iu
const BUDGET_CUE = /(?:ngân\s*sách|kinh\s*phí|giá|tầm|khoảng|dưới|tối\s*đa|không\s*quá|budget)/iu

export interface BudgetOperation { action: 'set'; value: number; raw_span: string }

/**
 * The per-guest budget the Agency wrote, found without the model. A range always wins (models often
 * pick the lower bound or the middle); a single amount is used only with a budget cue word. A text that
 * says the amount is for the whole group is left to the model and the group-size rules.
 */
export function deterministicBudgetOperation(text: string): (BudgetOperation & { fromRange: boolean }) | undefined {
  if (!text || GROUP_TOTAL_CUE.test(text)) return undefined
  const range = parseBudgetRange(text)
  if (range) return { action: 'set', value: range.max, raw_span: range.span, fromRange: true }
  if (!BUDGET_CUE.test(text)) return undefined
  const single = EXPLICIT_MONEY_AMOUNT.exec(text)
  const amount = parseExplicitBudgetAmount(text)
  if (!single || amount === undefined) return undefined
  return { action: 'set', value: amount, raw_span: single[0], fromRange: false }
}
