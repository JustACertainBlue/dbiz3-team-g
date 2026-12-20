/**
 * Screen 22 keeps the shared sticky navigation above the chat frame.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const page = readFileSync('src/app/ai-matching/page.tsx', 'utf8')
const css = readFileSync('src/app/ai-matching/ai-matching.css', 'utf8')
const composerSizing = readFileSync('src/app/ai-matching/composer-sizing.ts', 'utf8')
const shell = readFileSync('src/app/shell.css', 'utf8')
const rule = (selector: string) => css.split('}').map(r => r.trim()).filter(r => r.startsWith(selector + ' {') || r.startsWith(selector + '{')).join(';')

describe('suggestions only in the new-conversation state', () => {
  it('the old quick-prompt row is gone; the only suggestion chips sit before the chat state', () => {
    expect(page).not.toContain('quickPrompts')
    expect(page.match(/className="aim__sugg"/g)).toHaveLength(1)
    expect(page.indexOf('aim__sugg')).toBeLessThan(page.indexOf('aim__top'))
  })
})

describe('Screen 22 scroll behavior', () => {
  it('keeps the shared bar sticky and fills the remaining viewport without a fixed subtraction', () => {
    expect(css).toMatch(/body:has\(\.aim\)\s+\.hab-nav\s*\{[^}]*position:\s*sticky;\s*top:\s*0/)
    expect(shell).toMatch(/\.hab-nav\s*\{[^}]*position:\s*relative/)
    expect(css).toMatch(/body:has\(\.aim\)\s+#page-content\s*\{[^}]*display:\s*flex;[^}]*flex:\s*1/)
    expect(css).toMatch(/\.aim\s*\{[^}]*flex:\s*1/)
    expect(css).not.toMatch(/height:\s*calc\(100dvh\s*-\s*var\(--nav-h\)\)/)
    expect(css).toMatch(/\.aim\s*\{[^}]*overflow:\s*hidden/)
    expect(rule('.aim__hist')).toMatch(/overflow-y:\s*auto/)
    expect(rule('.aim__stream')).toMatch(/overflow-y:\s*auto/)
    expect(rule('.aim__stream')).toMatch(/overscroll-behavior:\s*contain/)
    expect(page).not.toMatch(/overflowY|height: '100vh'/)
  })
  it('keeps the composer as a non-scrolling flex footer of the chat pane, with its note', () => {
    const dock = rule('.aim__dock')
    expect(dock).toMatch(/flex:\s*none/)
    expect(dock).toMatch(/position:\s*sticky/)
    expect(dock).toMatch(/bottom:\s*0/)
    expect(rule('.aim__pane')).toMatch(/min-height:\s*0/)
  })
  it('the history rail is a static column of the frame (no page-level sticky or 100vh rail)', () => {
    const last = css.slice(css.lastIndexOf('@media (min-width: 900px)'))
    expect(last).toMatch(/\.aim__side\s*\{[^}]*position:\s*static/)
    expect(last).toMatch(/\.aim__side\s*\{[^}]*height:\s*auto/)
  })
})

describe('phone (< 768 px)', () => {
  it('keeps the history and chat in the remaining viewport without adding a fixed frame height', () => {
    const phone = css.slice(css.indexOf('@media (max-width'))
    expect(phone).not.toMatch(/\.aim\s*\{[^}]*height:\s*calc\(/)
    expect(rule('.aim__side')).toMatch(/overflow:\s*hidden/)
    expect(rule('.aim__pane')).toMatch(/min-height:\s*0/)
    expect(rule('.aim__stream')).toMatch(/overflow-y:\s*auto/)
  })
  it('keeps one composer outside the scrolling stream in both initial and chat states', () => {
    expect(page.match(/className="aim__col aim__dock"/g)).toHaveLength(1)
    expect(page).toMatch(/rows=\{1\}/)
    expect(page).toMatch(/resizeChatComposer/)
    expect(composerSizing).toMatch(/scrollTop = scrollRegion\?\.scrollTop/)
    expect(composerSizing).toMatch(/scrollRegion\.scrollTop = scrollTop/)
    const streamStart = page.indexOf('className="aim__col aim__stream"')
    const streamEnd = page.indexOf('</section>', streamStart)
    const dock = page.indexOf('className="aim__col aim__dock"')
    expect(dock).toBeGreaterThan(streamEnd)
    expect(rule('.aim__comp textarea')).toMatch(/min-height:\s*0/)
    expect(rule('.aim__comp textarea')).toMatch(/padding:\s*8\.5px\s+52px\s+8\.5px\s+0/)
    expect(rule('.aim__send')).toMatch(/position:\s*absolute/)
    expect(css).toMatch(/@media \(max-width: 767px\)[\s\S]*\.aim__dock \.aim__comp textarea\s*\{[^}]*padding:\s*10px\s+52px\s+10px\s+0/)
  })
})

describe('independent history and chat scroll frames', () => {
  it('keeps both scroll regions bounded by the Screen 22 layout', () => {
    expect(rule('.aim__hist')).toMatch(/min-height:\s*0/)
    expect(rule('.aim__stream')).toMatch(/min-height:\s*0/)
  })
})

describe('assistant turn layout', () => {
  it('renders the intro, recommendations, and a plain follow-up text paragraph', () => {
    const intro = page.indexOf('<p>{msg.text}</p>')
    const cards = page.indexOf('className="aim__cards"')
    const followUpText = page.indexOf('className="aim__followup-text"')
    expect(intro).toBeGreaterThanOrEqual(0)
    expect(cards).toBeGreaterThan(intro)
    expect(followUpText).toBeGreaterThan(cards)
    expect(page).not.toContain('aim__followups')
    expect(page).not.toMatch(/handleSendMessage\(question\)/)
  })

  it('scrolls only the newly sent user message and pending indicator into view', () => {
    expect(page).toMatch(/useIsomorphicLayoutEffect\(\(\) => \{[\s\S]*pendingScrollMessageId[\s\S]*pendingLoadingRef[\s\S]*behavior:\s*'smooth'/)
    expect(page).not.toMatch(/useEffect\(\(\) => \{[\s\S]*messages\[messages\.length - 1\]\?\.sender === 'Assistant'/)
    expect(page).toContain('setPendingScrollMessageId(messageId)')
    expect(page).toContain('setPendingScrollMessageId(null)')
  })

  it('keeps assistant updates in the conversation without a jump-to-results action', () => {
    expect(page).not.toContain('resultsOutsideViewport')
    expect(page).not.toContain('resultsAnchorRef')
    expect(page).not.toContain('Xem kết quả')
    expect(page).not.toContain('jumpToResults')
    expect(page).toMatch(/messages\.map\([\s\S]*msg\.recommendations/)
    expect(page).toContain('aim__scroll-spacer')
  })

  it('uses one full-width card per row at every viewport size', () => {
    expect(rule('.aim__cards')).toMatch(/display:\s*flex/)
    expect(rule('.aim__cards')).toMatch(/flex-direction:\s*column/)
    expect(css).not.toContain('aim__village-cards')
  })

  it('keeps desktop card actions natural-width, right-aligned, and one row', () => {
    expect(rule('.aim__card-actions')).toMatch(/display:\s*flex/)
    expect(rule('.aim__card-actions')).toMatch(/justify-content:\s*flex-end/)
    expect(rule('.aim__card-actions')).toMatch(/gap:\s*8px/)
    expect(rule('.aim__card-action')).toMatch(/min-height:\s*36px/)
    expect(rule('.aim__card-action')).toMatch(/flex:\s*none/)
  })

  it('uses the requested image sizes and a dedicated mobile primary-action row', () => {
    expect(rule('.aim__card-row')).toMatch(/grid-template-columns:\s*128px\s+minmax\(0,\s*1fr\)\s+minmax\(190px,\s*240px\)/)
    expect(rule('.aim__card-image')).toMatch(/width:\s*128px/)
    expect(rule('.aim__card-image')).toMatch(/min-height:\s*88px/)
    expect(rule('.aim__card-image .v3-cover')).toMatch(/object-fit:\s*cover/)
    const mobile = css.slice(css.lastIndexOf('@media (max-width: 639px)'))
    expect(mobile).toMatch(/\.aim__card-row\s*\{[^}]*grid-template-columns:\s*96px\s+minmax\(0,\s*1fr\)/)
    expect(mobile).toMatch(/\.aim__card-image\s*\{[^}]*width:\s*96px;[^}]*height:\s*72px/)
    expect(mobile).toMatch(/\.aim__card-price\s*\{[^}]*grid-column:\s*1\s*\/\s*-1;[^}]*flex-direction:\s*column;[^}]*align-items:\s*flex-start;[^}]*text-align:\s*left/)
    expect(mobile).toMatch(/\.aim__card-actions\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);[^}]*gap:\s*8px/)
    expect(mobile).toMatch(/\.aim__card-action--primary\s*\{[^}]*grid-column:\s*1\s*\/\s*-1;[^}]*grid-row:\s*1/)
    expect(mobile).toMatch(/\.aim__card-action:first-child\s*\{[^}]*grid-column:\s*1;[^}]*grid-row:\s*2/)
    expect(mobile).toMatch(/\.aim__card-action:last-child\s*\{[^}]*grid-column:\s*2;[^}]*grid-row:\s*2/)
    expect(mobile).toMatch(/\.aim__card-action\s*\{[^}]*min-height:\s*40px/)
    expect(mobile).toMatch(/\.aim__card-price\s*\{[^}]*flex-direction:\s*column/)
  })
})

describe('reply, cards, suggestions, question: shown together in reading order (jade 18/12)', () => {
  it('the reply is typed out as it is written, then the cards; a late written reply never replaces the one being read', () => {
    const src = readFileSync('src/app/ai-matching/page.tsx', 'utf8')
    expect(src).not.toContain('const introId = intro ? addAssistant({ text: intro }) : undefined')
    // jade 18/12 "stream thật": the reply sentences are typed as they arrive; the cards come after the reply; each
    // card's reason is filled as it arrives; a late first sentence leaves the short reply in place.
    expect(src).toContain("fetch('/api/ait/matching/reasons/stream'")
    expect(src).toContain('FIRST_SENTENCE_WAIT_MS')
    const branch = src.slice(src.indexOf('const finishIntro = (written: boolean)'), src.indexOf('// No candidate reaches the constraints'))
    expect(branch.indexOf("if (!written && introState === 'waiting') say(lead)")).toBeGreaterThan(0)
    expect(branch.indexOf('recommendations: withArrivedReasons(topMatches, arrived)')).toBeGreaterThan(branch.indexOf('say([afterLead, ...notices]'))
    expect(branch).toContain("event.type === 'intro' && introState !== 'done'")
    expect(branch).toContain("requestReasons(id, jobId, undefined, undefined, 'reasons')")
    // Order inside one answer: text, cards, "Gợi ý thêm", then the question.
    const view = src.slice(src.indexOf('<p>{msg.text}</p>'))
    const at = (needle: string) => view.indexOf(needle)
    expect(at('id="recommendations-container"')).toBeGreaterThan(0)
    expect(at('aria-label="Gợi ý thêm"')).toBeGreaterThan(at('id="recommendations-container"'))
    expect(at('aim__followup-text')).toBeGreaterThan(at('aria-label="Gợi ý thêm"'))
  })
})
