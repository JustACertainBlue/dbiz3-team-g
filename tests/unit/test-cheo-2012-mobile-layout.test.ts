// Cross-team test 20/12: EX-21 (chat on phones) and BK-16 (booking history overflows sideways on phones).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = (p: string) => readFileSync(p, 'utf8').replace(/\s+/g, ' ')
const mobile = (src: string) => {
  const i = src.lastIndexOf('@media (max-width:767px)') >= 0 ? src.lastIndexOf('@media (max-width:767px)') : src.lastIndexOf('@media (max-width: 767px)')
  expect(i, 'a phone media query exists').toBeGreaterThanOrEqual(0)
  return src.slice(i)
}

describe('EX-21 chat fills the phone screen', () => {
  // The main phone block is the one that also hides the list while a thread is open.
  const all = css('src/app/messages/chat-v9.css')
  const start = all.indexOf('@media (max-width: 767px) {')
  const s = all.slice(start, all.indexOf('@media (prefers-reduced-motion', start))
  it('no fixed 56px gap and no 420px min-height on phones', () => {
    expect(s).not.toContain('56px')
    expect(s).not.toContain('min-height: 420px')
  })
  it('the chat fills the space under the nav bar and the composer clears the home bar', () => {
    expect(s).toContain('body:has(.ch9) { display: flex; height: 100dvh;')
    expect(s).toMatch(/\.ch9 \{[^}]*flex: 1;[^}]*min-height: 0;/)
    expect(s).toMatch(/\.ch9-composer \{[^}]*env\(safe-area-inset-bottom\)/)
  })
})

describe('BK-16 booking history fits a 360px phone', () => {
  it('provider list stacks its row and frees the search box', () => {
    const s = mobile(css('src/app/provider/[providerId]/bookings/list-h14.css'))
    expect(s).toMatch(/\.h14-search\{[^}]*min-width:0/)
    expect(s).toMatch(/\.h14-row\{grid-template-columns:56px minmax\(0,1fr\) 16px/)
  })
  it('agency list stacks the card and drops the 400px minimum', () => {
    const s = mobile(css('src/app/agency/[agencyId]/bookings/card-v3.css'))
    expect(s).toMatch(/\.v3g-search\{[^}]*min-width:0/)
    expect(s).toMatch(/\.v3g-card\{flex-direction:column\}/)
  })
  it('agency and provider detail pages drop their 300/320px minimums', () => {
    expect(mobile(css('src/app/agency/[agencyId]/bookings/[bookingId]/agency-booking-v3.css'))).toMatch(/\.v3a-left,\.v3a-right\{flex:1 1 100%;min-width:0\}/)
    expect(mobile(css('src/app/provider/[providerId]/bookings/[bookingId]/provider-booking-h9.css'))).toMatch(/\.h9-head__title \{ min-width: 0;/)
  })
})
