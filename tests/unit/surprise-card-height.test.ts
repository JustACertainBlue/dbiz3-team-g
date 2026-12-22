/**
 * "Gợi ý bất ngờ" on /explore (jade 22/12): the card has one fixed height and the image is cropped to fit. A square photo used
 * to set the row height with its own size and made the card very tall.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync('src/app/explore/v3/explore-v3.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const rule = (text: string, selector: string) => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, name]) => name.trim() === selector).map(([, , body]) => body).join(' ')
const phone = css.slice(css.indexOf('.v3-surprise {')).match(/@media \(max-width: 767px\) \{((?:[^{}]*\{[^{}]*\})*)/)![1]
const wide = css.slice(css.indexOf('.v3-surprise {'), css.indexOf('@media (max-width: 767px)', css.indexOf('.v3-surprise {')))

describe('surprise card height', () => {
  it('desktop: a fixed card height with one row of exactly that height', () => {
    expect(rule(wide, '.v3-surprise')).toMatch(/(^|[ ;])height: \d+px/)
    expect(rule(wide, '.v3-surprise')).toMatch(/grid-template-rows: 100%/)
  })
  it('the image is cropped (object-fit cover) and has no minimum height of its own', () => {
    expect(rule(css, '.v3-cover')).toContain('object-fit: cover')
    expect(rule(wide, '.v3-surprise__img')).not.toMatch(/min-height: [1-9]/)
  })
  it('a long title stops after two lines', () => {
    expect(rule(wide, '.v3-surprise__name')).toMatch(/-webkit-line-clamp: 2/)
  })
  it('phone: the image has its own fixed height and the text keeps its natural height', () => {
    expect(rule(phone, '.v3-surprise')).toMatch(/height: auto/)
    expect(rule(phone, '.v3-surprise__img')).toMatch(/(^|[ ;])height: 200px/)
  })
})
