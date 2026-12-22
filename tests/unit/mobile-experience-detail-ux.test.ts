/**
 * jade, 22/12 (phone screenshots of the live site), below 768 px only:
 * - experience detail: the map pin stood alone above the address, the price and the share button were not aligned, the booking
 *   button was narrow, and the 2-column "Điểm nổi bật" left room for one letter per card;
 * - messages: smaller text in the header box of the conversation (not the nav bar, not the bubbles).
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const explore = readFileSync('src/app/explore/v3/explore-v3.css', 'utf8').replace(/\r\n/g, '\n')
const chat = readFileSync('src/app/messages/chat-v9.css', 'utf8').replace(/\r\n/g, '\n')
/** All rules inside the `@media (max-width: 767px)` blocks of a file. */
const phone = (css: string) => [...css.matchAll(/@media \(max-width: 767px\) \{\n([\s\S]*?)\n\}/g)].map(m => m[1]).join('\n')
/** Declarations of the last phone rule with exactly this selector. */
const rule = (css: string, selector: string) => phone(css).split('\n').map(line => line.trim()).filter(line => line.startsWith(`${selector} {`)).pop() ?? ''

describe('experience detail on a phone', () => {
  it('highlights: one column, text wraps instead of being cut, rows at least 44 px high', () => {
    expect(rule(explore, '.v3hl')).toMatch(/grid-template-columns: minmax\(0, 1fr\);/)
    expect(rule(explore, '.v3hl__t, .v3hl__s')).toMatch(/white-space: normal;/)
    expect(Number(rule(explore, '.v3hl__cell').match(/min-height: (\d+)px/)?.[1])).toBeGreaterThanOrEqual(44)
  })
  it('the pin stays on the first line of the address', () => {
    expect(rule(explore, '.v3d-provider')).toMatch(/flex-wrap: nowrap; align-items: flex-start;/)
    expect(rule(explore, '.v3d-provider svg')).toMatch(/flex: none;/)
  })
  it('price on the left, share on the right, booking button full width under them', () => {
    expect(rule(explore, '.v3d-titleside')).toMatch(/display: grid; grid-template-columns: minmax\(0, 1fr\) auto;/)
    expect(rule(explore, '.v3d-titleside > .v3d-from')).toMatch(/grid-area: 1 \/ 1;[^}]*text-align: left;/)
    expect(rule(explore, '.v3d-titleside > :first-child')).toMatch(/grid-area: 1 \/ 2;/)
    expect(rule(explore, '.v3d-titleside > :last-child')).toMatch(/grid-column: 1 \/ -1;/)
    expect(rule(explore, '.v3d-titleside .hab-btn')).toMatch(/width: 100%;/)
  })
})

describe('conversation header on a phone', () => {
  it('name and experience are smaller than before (20 / 14 px), the name still the larger one', () => {
    expect(rule(chat, '.ch9-head h2')).toMatch(/font-size: 16px; line-height: 22px;/)
    expect(rule(chat, '.ch9-head p')).toMatch(/font-size: 13px; line-height: 18px;/)
  })
  it('the header button keeps a 44 px tap height; the message text keeps 16 px', () => {
    expect(rule(chat, '.ch9--full .ch9-hbtn')).toMatch(/height: 44px;[^}]*font-size: 13px;/)
    expect(chat).toMatch(/^\.ch9-msg p \{ margin: 0; font-size: 16px; line-height: 24px;/m)
    expect(phone(chat)).not.toMatch(/\.ch9-msg p/)
  })
})
