/** Screen 22 (AIT121): verifies complete expandable cards, plain follow-up text and the always-visible composer. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const code = (file: string) => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const page = readFileSync('src/app/ai-matching/page.tsx', 'utf8')
const view = code('src/app/ai-matching/matching-view.ts')
const pageCode = code('src/app/ai-matching/page.tsx')
const screenCss = readFileSync('src/app/ai-matching/ai-matching.css', 'utf8')
// H22: the texts of the team mockup live in the repo (tests/fixtures/mockup-v3/ghep-tour-ai-22.json), not in a file on one laptop.
const mockup = JSON.parse(readFileSync('tests/fixtures/mockup-v3/ghep-tour-ai-22.json', 'utf8')) as { texts: string[]; v2_deviations: Record<string, string> }

const SIDEBAR = ['Các cuộc ghép tour', 'Cuộc ghép tour mới', 'Gần đây']
const EMPTY_STATE = [
  'đoàn tiếp theo cần gì?',
  '25 học sinh, muốn tự làm sản phẩm', 'Khách Hàn Quốc 15 người', 'Team building 30 người', 'Tour nửa ngày, dưới 200.000 ₫/khách',
]
const CHAT_STATE = [
  'Cuộc trò chuyện với AI',
  'aim__card-meta',
  'aim__price-label',
  'aim__price-current',
  'aim__included',
  'Xem lịch trống',
  'Xin báo giá',
  'aim__card-details',
  'aim__followup-text',
  'Tin nhắn cho Ghép tour AI',
  'Hỏi thêm hoặc sửa yêu cầu…',
  'Gửi',
  'AI có thể gợi ý chưa đúng. Kiểm tra lịch và giá ở trang trải nghiệm trước khi gửi yêu cầu.',
]

function inOrder(source: string, texts: string[], from = 0) {
  let at = from
  for (const text of texts) {
    const found = source.indexOf(text, at)
    expect(found, `"${text}" missing or out of order`).toBeGreaterThanOrEqual(at)
    at = found
  }
  return at
}

describe('screen 22 follows mockup GhepTourAI.dc.html', () => {
  it('left rail, then the new-conversation state, then the chat state', () => {
    const side = inOrder(page, SIDEBAR)
    const empty = inOrder(page, EMPTY_STATE, side)
    inOrder(page, CHAT_STATE, empty)
  })

  it('the new-conversation state shows the greeting with the Agency contact name and the h1 role', () => {
    expect(page).toMatch(/<h1 className="aim__hello">[\s\S]*Chào \{[^}]+\}, đoàn tiếp theo cần gì\?/)
  })

  it('chat state: heading, conversation, then composer without interpreted criteria chips', () => {
    expect(page).toMatch(/<h1 className="aim__h1">Ghép tour AI<\/h1>/)
    expect(page).not.toContain('AI đã hiểu:')
    expect(page).not.toContain('understoodChips')
    inOrder(page, ['aim__top', 'aim__stream', 'aim__dock', 'aim__comp'])
  })

  it('renders each recommendation as its own card with all summary fields and three existing actions', () => {
    const card = page.slice(page.indexOf('<article key={rec.experience_id} className="aim__card">'), page.indexOf('</article>', page.indexOf('<article key={rec.experience_id} className="aim__card">')))
    expect(card).toContain('key={rec.experience_id}')
    for (const field of ['view.href', 'view.image', 'view.name', 'view.where', 'view.providerName',
      'view.highlights', 'view.included']) {
      expect(card, field).toContain(field)
    }
    expect(card).not.toContain('view.craft')
    expect(card).not.toContain('aim__card-craft')
    expect(page).toContain('const price = view.price')
    expect(page).toContain('const metadata = [view.duration, view.capacity, view.booking, ...view.extraTags, view.distance]')
    expect(card.match(/className="aim__btn aim__btn--[sp] aim__card-action(?: aim__card-action--primary)?"/g)).toHaveLength(3)
    expect(card).toContain('Xem lịch trống')
    expect(card).toContain('Xin báo giá')
    expect(card).toContain('handleChat(rec.experience_id, rec.provider_id)')
    expect(card).toContain('handleRequestQuote(rec.experience_id)')
    expect(page).not.toContain('aim__village-cards')
    expect(page).not.toContain('recommendationGroups')
    expect(page).not.toContain('aim__craft-group')
  })

  it('orders the price label, main price, distinct secondary price, and included-cost note inside the price column', () => {
    const cardStart = page.indexOf('<article key={rec.experience_id} className="aim__card">')
    const cardEnd = page.indexOf('</article>', cardStart)
    const card = page.slice(cardStart, cardEnd)
    const priceStart = card.indexOf('className="aim__card-price"')
    const priceEnd = card.indexOf('</div>', priceStart)
    const price = card.slice(priceStart, priceEnd)
    inOrder(price, ['aim__price-label', 'aim__price-current', 'aim__price-perguest', 'aim__included'])
    expect(page).toContain('const priceSummary = recommendationPriceSummary')
    expect(card).not.toContain('aim__price-discount')
    const actionsStart = card.indexOf('className="aim__card-actions"')
    const actionsEnd = card.indexOf('</div>', actionsStart)
    expect(card.slice(actionsStart, actionsEnd)).not.toContain('aim__included')
  })

  it('the image and experience title open the matched experience; schedule opens its availability section', () => {
    expect(page).toContain('href={view.href} className="aim__card-image"')
    expect(page).toContain('href={view.href} className="aim__card-title"')
    expect(page).toContain('href={view.scheduleHref}')
    expect(pageCode).not.toMatch(/\/api\/bkg|\/api\/booking|booking-request/)
  })

  it('"Yêu cầu báo giá" is still not a label on the card (the action is "Xin báo giá")', () => {
    expect(page).not.toContain('Yêu cầu báo giá')
  })

  it('lets long titles and match explanations wrap naturally', () => {
    expect(screenCss).toMatch(/\.aim__card-title\s*\{[^}]*overflow-wrap:\s*anywhere/)
    expect(screenCss).toMatch(/\.aim__details-why\s*\{[^}]*font:/)
  })

  it('keeps the complete match reason and highlights inside a native collapsed details element', () => {
    const cardStart = page.indexOf('<article key={rec.experience_id} className="aim__card">')
    const cardEnd = page.indexOf('</article>', cardStart)
    const card = page.slice(cardStart, cardEnd)
    const detailsStart = card.indexOf('<details className="aim__card-details">')
    const detailsEnd = card.indexOf('</details>', detailsStart)
    const details = card.slice(detailsStart, detailsEnd)
    expect(detailsStart).toBeGreaterThanOrEqual(0)
    expect(details).toContain("<summary>{view.why.trim() ? 'Vì sao hợp và điểm nổi bật' : 'Điểm nổi bật'}</summary>")
    expect(details).toContain('{view.why.trim()}')
    expect(details).toMatch(/\{view\.why\.trim\(\)\s*&&\s*<p className="aim__details-why">/)
    expect(details).toContain('view.highlights.map')
    expect(card).toContain('{hasRecommendationDetails(view) && (')
    expect(details).not.toMatch(/<details[^>]*\bopen(?:=|\s|>)/)
  })

  it('renders the desktop actions in chat, schedule, quote order, with schedule as the primary action', () => {
    const cardStart = page.indexOf('<article key={rec.experience_id} className="aim__card">')
    const cardEnd = page.indexOf('</article>', cardStart)
    const card = page.slice(cardStart, cardEnd)
    const actionsStart = card.indexOf('className="aim__card-actions"')
    const actionsEnd = card.indexOf('</div>', actionsStart)
    inOrder(card.slice(actionsStart, actionsEnd), ['Chat', 'Xem lịch trống', 'Xin báo giá'])
    expect(card).toMatch(/className="aim__btn aim__btn--p aim__card-action aim__card-action--primary"/)
  })

  it('no English left in the visible texts of the page and the view', () => {
    for (const text of ['Retry', 'Rank #', 'Match Score', 'Quick Prompts', 'AI Tour Matching', 'Required Clarifications', 'Press Enter']) {
      expect(pageCode + view, text).not.toContain(text)
    }
  })

  it('every expected text exists in the mockup, or is a recorded v2 deviation', () => {
    for (const text of [...SIDEBAR.slice(1), ...EMPTY_STATE, ...CHAT_STATE.filter(t => !t.startsWith('aim__'))]) {
      if (text === 'Các cuộc ghép tour') continue
      if (mockup.v2_deviations[text]) continue // e.g. "Xin báo giá": ui-v3-spec-deviations.md V2-6
      expect(mockup.texts, text).toContain(text)
    }
  })
})
