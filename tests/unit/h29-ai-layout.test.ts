/**
 * H29 Việc 5 (Khánh Linh 20/12): Ghép tour AI lays the conversation out like Tin nhắn (/messages, .ch9--full .ch9-log 20px 32px):
 * - no narrow centred column: header, conversation and composer span the whole area right of "Gần đây", 32 px each side;
 * - the Agency's message at the right edge, bubble at most 65 %; the AI reply at the left edge with its icon, the reply with its
 *   cards and "Gợi ý thêm" at most 880 px;
 * - the composer and the note under it as wide as the conversation;
 * - phone rules unchanged (16 px sides below 900 px, bubble 92 % below 768 px). Recorded as mockup 22 deviation V2-9.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync('src/app/ai-matching/ai-matching.css', 'utf8')
const desktop = css.slice(0, css.indexOf('@media'))
const rule = (source: string, selector: string) => source.split('}').map(r => r.trim()).filter(r => r.startsWith(selector + ' {') || r.startsWith(selector + '{')).join(';')

describe('H29 AI matching layout like /messages', () => {
  it('the shared column is no longer narrow or centred; 32 px each side', () => {
    const col = rule(desktop, '.aim__col')
    expect(col).not.toMatch(/max-width:\s*880px/)
    expect(col).not.toMatch(/margin:\s*0 auto/)
    expect(col).toMatch(/width:\s*100%/)
    expect(col).toMatch(/padding:\s*0 32px/)
  })

  it('the Agency message hugs the right edge, at most 65 % wide', () => {
    const me = rule(desktop, '.aim__me')
    expect(me).toMatch(/align-self:\s*flex-end/)
    expect(me).toMatch(/max-width:\s*65%/)
  })

  it('the AI reply hugs the left edge with its icon; reply, cards and "Gợi ý thêm" at most 880 px', () => {
    const ai = rule(desktop, '.aim__ai')
    expect(ai).toMatch(/align-self:\s*flex-start/)
    expect(ai).toMatch(/max-width:\s*min\(100%,\s*880px\)/)
    expect(rule(desktop, '.aim__av')).toMatch(/flex:\s*none/)
  })

  it('the composer and its note fill the conversation width', () => {
    expect(rule(desktop, '.aim__comp')).not.toMatch(/max-width/)
    expect(rule(desktop, '.aim__note')).not.toMatch(/max-width/)
    const page = readFileSync('src/app/ai-matching/page.tsx', 'utf8')
    expect(page.match(/className="aim__col aim__dock"/g)).toHaveLength(1)
  })

  it('phone rules are kept as they were', () => {
    expect(css).toMatch(/@media \(max-width: 899px\) \{[\s\S]*?\.aim__col \{ padding: 0 16px; \}/)
    expect(css).toMatch(/@media \(max-width: 767px\) \{\s*\.aim__me \{ max-width: 92%; \}/)
  })

  it('V2-9 is recorded in the deviation list', () => {
    const deviations = readFileSync('docs/build/ui-v3-spec-deviations.md', 'utf8')
    expect(deviations).toMatch(/\| V2-9 \| Bố cục hội thoại/)
  })
})
