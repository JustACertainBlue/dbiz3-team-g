import { describe, expect, it } from 'vitest'
import { calculateChatComposerSize } from '../../src/app/ai-matching/composer-sizing'

const lineHeight = 24
const paddingTop = 10
const paddingBottom = 10
const scrollHeightForLines = (lines: number) => lines * lineHeight + paddingTop + paddingBottom

describe('AI matching composer sizing', () => {
  it('starts and resets at exactly one line', () => {
    expect(calculateChatComposerSize(scrollHeightForLines(1), lineHeight, paddingTop, paddingBottom)).toEqual({
      height: 44,
      maxHeight: 140,
      overflowY: 'hidden',
    })
  })

  it('ignores a wrapped placeholder when sizing an empty textarea on mobile', () => {
    const emptyWithWrappedPlaceholder = calculateChatComposerSize(
      scrollHeightForLines(2),
      lineHeight,
      paddingTop,
      paddingBottom,
      false,
    )

    expect(emptyWithWrappedPlaceholder.height).toBe(44)
  })

  it('grows to the measured height of a second line', () => {
    const secondLine = calculateChatComposerSize(scrollHeightForLines(2), lineHeight, paddingTop, paddingBottom)

    expect(secondLine.height).toBeGreaterThan(44)
    expect(secondLine.height).toBe(68)
  })

  it('caps at five lines and enables internal scrolling beyond the cap', () => {
    const fiveLines = calculateChatComposerSize(scrollHeightForLines(5), lineHeight, paddingTop, paddingBottom)
    const eightLines = calculateChatComposerSize(scrollHeightForLines(8), lineHeight, paddingTop, paddingBottom)

    expect(fiveLines).toEqual({ height: 140, maxHeight: 140, overflowY: 'hidden' })
    expect(eightLines).toEqual({ height: 140, maxHeight: 140, overflowY: 'auto' })
  })
})
