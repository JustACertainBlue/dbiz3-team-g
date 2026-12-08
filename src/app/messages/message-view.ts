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

/**
 * Ids of the messages that show the other side's initials on their left: the last message of each run of the same
 * counterpart (same run rule as senderLabelIds). Own and system messages never show it.
 */
export function avatarIds(
  items: readonly { message_id: string; sender_name: string; message_kind: string }[],
  participantName: string,
): Set<string> {
  const shown = new Set<string>()
  items.forEach((item, index) => {
    const text = (entry: { message_kind: string }) => entry.message_kind === 'User Text' || entry.message_kind === 'Attachment'
    if (!text(item) || item.sender_name !== participantName) return
    const next = items[index + 1]
    if (!(next && text(next) && next.sender_name === item.sender_name)) shown.add(item.message_id)
  })
  return shown
}

/**
 * Ids of the messages that show the sender's name above the bubble: the first message of each run of the same
 * counterpart (the name is the participant's own name). Own messages and system messages never show it, and a
 * message of another kind (Quote Request card, Booking Update pill) ends the run.
 */
export function senderLabelIds(
  items: readonly { message_id: string; sender_name: string; message_kind: string }[],
  participantName: string,
): Set<string> {
  const shown = new Set<string>()
  let previous: { sender_name: string; message_kind: string } | undefined
  for (const item of items) {
    const text = item.message_kind === 'User Text' || item.message_kind === 'Attachment'
    if (text && item.sender_name === participantName && !(previous && previous.sender_name === item.sender_name)) shown.add(item.message_id)
    previous = text ? item : undefined
  }
  return shown
}
