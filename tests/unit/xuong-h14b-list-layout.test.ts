import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Xưởng H14b (design 08): layout rules of the workshop list that a unit test can pin down from the stylesheet.
// The pixel check is the browser comparison in build-log Entry 164.
const css = readFileSync('src/app/provider/[providerId]/bookings/list-h14.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const rule = (selector: string) => {
  const found = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(match => match[1].split(',').map(part => part.trim()).includes(selector))
  if (!found) throw new Error(`no rule for ${selector}`)
  return found[2].replace(/\s+/g, '')
}

describe('H14b | status column: label and note are one block, centred vertically in the row', () => {
  it('the row centres its cells vertically', () => {
    expect(rule('.h14-row')).toContain('align-items:center')
  })
  it('the status cell is centred, not stuck to the top edge', () => {
    const status = rule('.h14-status')
    expect(status).toContain('align-self:center')
    expect(status).not.toContain('align-self:start')
  })
  it('label and note stack as one flex column so the block (not the label alone) is what gets centred', () => {
    const status = rule('.h14-status')
    expect(status).toContain('display:flex')
    expect(status).toContain('flex-direction:column')
    expect(status).toContain('justify-content:center')
  })
})

describe('H14b | spacing: above "Đã qua" equals the space from the tab row down to "Sắp diễn ra"', () => {
  it('both use the same variable', () => {
    const gap = css.match(/--h14-gap:\s*(\d+)px/)
    expect(gap).not.toBeNull()
    expect(rule('.h14-tabs')).toContain('margin:20px0var(--h14-gap)')
    expect(rule('.h14-list-section+.h14-list-section')).toContain('margin-top:var(--h14-gap)')
  })
  it('the group title adds no margin above itself, so the gap is exactly the variable', () => {
    expect(rule('.h14-group')).toMatch(/margin:0 ?0 ?\d+px/)
  })
})
