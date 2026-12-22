'use client'

import { useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { chatLoginHref, chatOpenOutcome, currentPath } from './chat-open'

// BKG135 / BKG138 "Chat": open (or reuse) the pair's Active Chat with source Booking (spec-IAC #19, #24).
export default function ChatOpenButton({ bookingId, label = 'Chat', className = 'bkg-chat-button', children }: { bookingId: string; label?: string; className?: string; children?: ReactNode }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const opening = useRef(false)

  async function open() {
    if (opening.current) return
    opening.current = true
    setBusy(true)
    setError('')
    const result = await fetch('/api/iac/chats', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: 'Booking', booking_id: bookingId }),
    }).then(async response => ({ ok: response.ok, status: response.status, body: await response.json().catch(() => null) }))
      .catch(() => ({ networkError: true as const }))
    const outcome = chatOpenOutcome(result)
    if (outcome.kind === 'success') return router.push(outcome.navigateTo)
    if (outcome.kind === 'login') return router.push(chatLoginHref(currentPath()))
    setError(outcome.message)
    opening.current = false
    setBusy(false)
  }

  return <>
    <button type="button" className={className} aria-label={label} title={label} disabled={busy} onClick={open}>{busy ? 'Đang mở…' : children ?? label}</button>
    {error && <small role="alert">{error}</small>}
  </>
}
