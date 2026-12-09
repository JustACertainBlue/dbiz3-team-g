// Preview mode of screens 30 and 33 (human review 30/11): an action of the Tour Agency's screen (24, 04/23) is drawn exactly as
// the agency sees it, but nothing inside can be clicked, focused or read out as an action: the content is `inert` (an inert node
// takes no pointer events, so the outer box, not the content, gets the pointer and shows the not-allowed cursor). Design 07/12: the
// content is faded and the box says "Chỉ xem trước" in its tooltip, so a locked action never looks clickable.
import React from 'react'

// fade = false keeps the content at full strength: the month grid of screen 30 is information (availability colours), not an action.
export default function PreviewLock({ children, block = false, fade = true }: { children: React.ReactNode; block?: boolean; fade?: boolean }) {
  const tag = block ? 'div' : 'span'
  return React.createElement(tag, { className: ['pv3-lock', block && 'pv3-lock--block', !fade && 'pv3-lock--plain'].filter(Boolean).join(' '), 'aria-disabled': true, title: 'Chỉ xem trước' }, React.createElement(tag, { className: 'pv3-lock__in', inert: '' }, children))
}
