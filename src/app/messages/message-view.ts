import { parseBookingRequest } from '@/lib/booking/request-card'

// Pure helpers of the message thread (H6a, design 07/12 screen 04 "Tin nhắn"): attachment size and kind, and who gets a name label.

/** "86 KB", "240 KB", "1,3 MB": KB without decimals, MB with one decimal and a decimal comma (Vietnamese). */
export function attachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1_048_576) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1_048_576).toFixed(1).replace('.', ',')} MB`
}

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png'])

/** Images get a thumbnail; every other allowed type (PDF, DOC, DOCX, XLS, XLSX) is a card with its upper-case type label. */
export function attachmentKind(fileName: string): { image: boolean; label: string } {
  const extension = fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase() : ''
  return { image: IMAGE_EXTENSIONS.has(extension), label: extension.toUpperCase() }
}

/** Colour family of a file card's type label (design: PDF red; Word blue and Excel green are the same shape). */
export function attachmentTone(label: string): 'pdf' | 'doc' | 'xls' | 'other' {
  if (label === 'PDF') return 'pdf'
  if (label === 'DOC' || label === 'DOCX') return 'doc'
  if (label === 'XLS' || label === 'XLSX') return 'xls'
  return 'other'
}

type RunItem = { message_id: string; sender_user_id: string; message_kind: string; text: string | null }

/**
 * A message the thread draws as a chat bubble: a User Text, an Attachment, or a Quote Request whose text is not a booking-request
 * card (the page draws that one as a normal bubble too, so name, avatar and runs must treat it like any other bubble).
 * A real request card and a Booking Update pill are not bubbles.
 */
export function isTextBubble(item: { message_kind: string; text: string | null }): boolean {
  if (item.message_kind === 'User Text' || item.message_kind === 'Attachment') return true
  return item.message_kind === 'Quote Request' && parseBookingRequest(item.text) === null
}

/** A bubble of the counterpart: not the viewer's own and not a system message (no sender_user_id). */
const fromCounterpart = (item: RunItem, viewerUserId: string | null): boolean =>
  isTextBubble(item) && Boolean(item.sender_user_id) && item.sender_user_id !== viewerUserId

/**
 * Ids of the messages that show the other side's initials on their left: the last bubble of each run of the same
 * counterpart sender (a run never crosses a day: the caller passes one day). Own and system messages never show it.
 */
export function avatarIds(items: readonly RunItem[], viewerUserId: string | null): Set<string> {
  const shown = new Set<string>()
  items.forEach((item, index) => {
    if (!fromCounterpart(item, viewerUserId)) return
    const next = items[index + 1]
    if (!(next && fromCounterpart(next, viewerUserId) && next.sender_user_id === item.sender_user_id)) shown.add(item.message_id)
  })
  return shown
}

/**
 * Ids of the messages that show the sender's name above the bubble: the first bubble of each run of the same
 * counterpart sender (one day). Own and system messages never show it, and a real request card ends the run.
 */
export function senderLabelIds(items: readonly RunItem[], viewerUserId: string | null): Set<string> {
  const shown = new Set<string>()
  let previous: RunItem | undefined
  for (const item of items) {
    const counterpart = fromCounterpart(item, viewerUserId)
    if (counterpart && !(previous && previous.sender_user_id === item.sender_user_id)) shown.add(item.message_id)
    previous = counterpart ? item : undefined
  }
  return shown
}
