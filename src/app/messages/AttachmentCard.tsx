'use client'

// Attachment of a chat message (design 07/12 screen 04): an image is a thumbnail of the same download URL, 300×170, lazy, that opens
// the in-page lightbox; any other file is a card with its type label. Both end with name, size and an icon download button.
// The thumbnail asks for ?thumb=1 (600 px WebP); the lightbox and the download button keep the original file.
// The route stays a download (spec-IAC #40); an <img> of that URL still renders, so no inline route is added.
import { useState } from 'react'
import { Download } from 'lucide-react'
import { attachmentKind, attachmentSize, attachmentTone } from './message-view'

export type AttachmentFile = { attachment_id: string; file_name: string; file_type: string; file_size: number }

export const attachmentUrl = (chatId: string, attachmentId: string) =>
  `/api/iac/chats/${encodeURIComponent(chatId)}/attachments/${encodeURIComponent(attachmentId)}`

export default function AttachmentCard({ chatId, file, onOpenImage }: { chatId: string; file: AttachmentFile; onOpenImage: (image: { src: string; name: string }) => void }) {
  const [broken, setBroken] = useState(false)
  const url = attachmentUrl(chatId, file.attachment_id)
  const kind = attachmentKind(file.file_name)
  const download = <a href={url} download={file.file_name} className="ch9-ib" aria-label="Tải tệp về" title="Tải tệp về"><Download size={16} aria-hidden="true" /></a>
  const meta = <div className="ch9-att__meta"><span className="ch9-att__name" title={file.file_name}>{file.file_name}</span><span className="ch9-att__size">{attachmentSize(file.file_size)}</span></div>
  if (kind.image && !broken) {
    return <div className="ch9-att ch9-att--img">
      <button type="button" className="ch9-thumb" aria-label={`Xem ảnh ${file.file_name}`} onClick={() => onOpenImage({ src: url, name: file.file_name })}>
        <img src={url} srcSet={`${url}?thumb=1`} alt={file.file_name} width={300} height={170} loading="lazy" decoding="async" onError={() => { console.warn(`[chat] image attachment ${file.attachment_id} could not be loaded; showing the file card`); setBroken(true) }} />
      </button>
      <div className="ch9-att__row">{meta}{download}</div>
    </div>
  }
  return <div className="ch9-att ch9-att--file">
    <span className={`ch9-ftype ch9-ftype--${attachmentTone(kind.label)}`}>{kind.label || 'FILE'}</span>
    {meta}{download}
  </div>
}
