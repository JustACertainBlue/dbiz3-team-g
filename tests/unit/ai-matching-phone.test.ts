/** jade 22/12: Ghép tour AI on a phone, laid out like a chat app. "Gần đây" is a drawer; desktop keeps the left column. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const page = readFileSync('src/app/ai-matching/page.tsx', 'utf8')
const css = readFileSync('src/app/ai-matching/ai-matching.css', 'utf8')
const phone = css.slice(css.lastIndexOf('@media (max-width: 899px) {'))

describe('"Gần đây" drawer on a phone', () => {
  it('starts closed; the menu button says whether it is open', () => {
    expect(page).toContain('const [historyOpen, setHistoryOpen] = useState(false)')
    expect(page).toMatch(/aria-haspopup="dialog" aria-expanded=\{historyOpen\} aria-controls="aim-side" onClick=\{\(\) => setHistoryOpen\(true\)\}/)
    expect(phone).toMatch(/\.aim__side \{ position: fixed;[^}]*visibility: hidden/)
    expect(phone).toMatch(/\.aim__side--open \{ visibility: visible/)
  })
  it('is a labelled dialog only while open and closes by backdrop, Escape, button and choosing a conversation', () => {
    expect(page).toContain("role={historyOpen ? 'dialog' : undefined}")
    expect(page).toContain('className="aim__scrim" aria-hidden="true" onClick={closeHistory}')
    expect(page).toContain("if (event.key === 'Escape') { closeHistory(); return }")
    expect(page).toContain('aria-label="Đóng danh sách" onClick={closeHistory}')
    expect(page.slice(page.indexOf('const resetConversation'), page.indexOf('const openSession'))).toContain('closeHistory()')
  })
  it('desktop never shows the round buttons, the drawer head or the backdrop', () => {
    expect(css.slice(0, css.indexOf('@media (min-width: 900px)'))).toContain('.aim__bar, .aim__drawer-head, .aim__scrim { display: none; }')
  })
})

describe('touch sizes on a phone', () => {
  it('round buttons and card actions are 44px high', () => {
    expect(phone).toMatch(/\.aim__round \{[^}]*width: 44px; height: 44px/)
    expect(phone).toMatch(/\.aim__card-action \{ min-height: 44px; height: 44px;/)
  })
})
