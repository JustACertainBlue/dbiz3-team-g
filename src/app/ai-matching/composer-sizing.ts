export interface ChatComposerSize {
  height: number
  maxHeight: number
  overflowY: 'hidden' | 'auto'
}

export function calculateChatComposerSize(
  scrollHeight: number,
  lineHeight: number,
  paddingTop: number,
  paddingBottom: number,
  hasValue = true,
): ChatComposerSize {
  const verticalPadding = paddingTop + paddingBottom
  const maxHeight = lineHeight * 5 + verticalPadding

  return {
    height: hasValue
      ? Math.max(lineHeight + verticalPadding, Math.min(scrollHeight, maxHeight))
      : lineHeight + verticalPadding,
    maxHeight,
    overflowY: hasValue && scrollHeight > maxHeight ? 'auto' : 'hidden',
  }
}

export function resizeChatComposer(textarea: HTMLTextAreaElement | null, scrollRegion?: HTMLElement | null) {
  if (!textarea) return

  const scrollTop = scrollRegion?.scrollTop
  textarea.style.height = 'auto'

  const styles = window.getComputedStyle(textarea)
  const lineHeight = Number.parseFloat(styles.lineHeight)
  const size = calculateChatComposerSize(
    textarea.scrollHeight,
    lineHeight,
    Number.parseFloat(styles.paddingTop),
    Number.parseFloat(styles.paddingBottom),
    Boolean(textarea.value),
  )

  textarea.style.maxHeight = `${size.maxHeight}px`
  textarea.style.height = `${size.height}px`
  textarea.style.overflowY = size.overflowY

  if (scrollRegion && scrollTop !== undefined) scrollRegion.scrollTop = scrollTop
}
