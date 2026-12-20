'use client'
// "Nhắn tin cho xưởng" (mockup 04/24): the existing Chat handoff (FR-007, source_context "Detail Page").
// H29: errors in Vietnamese from the status (chatOpenOutcome); 401 / 403 go to login and come back to this page.
import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import { handoffBody } from '../ExperienceActions'
import { chatLoginHref, chatOpenOutcome, currentPath } from '@/app/messages/chat-open'

export default function ChatButton({ experienceId, className = 'hab-btn hab-btn--secondary hab-btn--sm', label = 'Nhắn tin cho xưởng', children }: { experienceId: string; className?: string; label?: string; children?: React.ReactNode }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function open() {
    setBusy(true); setError('')
    const result = await fetch('/api/demo/handoff', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(handoffBody('chat', experienceId, 'Detail Page')) })
      .then(async response => ({ ok: response.ok, status: response.status, body: await response.json().catch(() => null) }))
      .catch(() => ({ networkError: true as const }))
    const outcome = chatOpenOutcome(result)
    if (outcome.kind === 'success') return router.push(outcome.navigateTo)
    if (outcome.kind === 'login') return router.push(chatLoginHref(currentPath()))
    setError(outcome.message); setBusy(false)
  }
  return <>
    <button type="button" className={className} disabled={busy} onClick={open} aria-label={children ? label : undefined}>{children ?? (busy ? 'Đang mở…' : label)}</button>
    {error && <p role="alert" className="v3-error">{error}</p>}
  </>
}
