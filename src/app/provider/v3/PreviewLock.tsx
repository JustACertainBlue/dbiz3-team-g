// Preview mode of screens 30 and 33 (human review 30/11): an action of the Tour Agency's screen (24, 04/23) is drawn exactly as
// the agency sees it, but nothing inside can be clicked, focused or read out as an action: the content is `inert` (an inert node
// takes no pointer events, so the outer box, not the content, gets the pointer and shows the not-allowed cursor).
import React from 'react'

export default function PreviewLock({ children, block = false }: { children: React.ReactNode; block?: boolean }) {
  const tag = block ? 'div' : 'span'
  return React.createElement(tag, { className: block ? 'pv3-lock pv3-lock--block' : 'pv3-lock', 'aria-disabled': true }, React.createElement(tag, { className: 'pv3-lock__in', inert: '' }, children))
}
