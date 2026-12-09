import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync('src/app/ai-matching/ai-matching.css', 'utf8')
const rule = (selector: string) => css.split('}').map(r => r.trim()).filter(r => r.startsWith(`${selector} {`)).join(';')

describe('AI matching card text and spacing (feedback 08/12)', () => {
  it('shows "Đã gồm vật liệu và người hướng dẫn" in italics, smaller than the price notes above it', () => {
    const included = rule('.aim__included')
    expect(included).toMatch(/font:\s*italic\s+400\s+11px\//)
    // The per-guest and discount lines above it are 12px.
    expect(rule('.aim__price-perguest, .aim__price-discount')).toMatch(/font:\s*400\s+12px\//)
  })

  it('gives the follow-up text clear space below the "Gợi ý thêm" list', () => {
    const gap = rule('.aim__suggestions + .aim__followup-text')
    expect(Number(gap.match(/margin-top:\s*(\d+)px/)?.[1])).toBeGreaterThanOrEqual(24)
  })
})
