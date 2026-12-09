'use client'

import React from 'react'
import { useHydrated } from '@/app/auth-v3/useHydrated'

// "Huỷ đặt chỗ này?" confirmation of the design 07/12 (06-chi-tiet-dat-cho): a reason is required.
export function CancelDialog({ open, reason, pending, onReason, onKeep, onConfirm }: {
  open: boolean
  reason: string
  pending: boolean
  onReason: (value: string) => void
  onKeep: () => void
  onConfirm: () => void
}) {
  const hydrated = useHydrated()
  if (!open) return null
  return <form method="post" className="h9-card h9-cancel" aria-labelledby="h9-cancel-title" onSubmit={event => { event.preventDefault(); onConfirm() }}>
    <h2 id="h9-cancel-title" className="h9-cancel__title">Huỷ đặt chỗ này?</h2>
    <label className="h9-cancel__label">Lý do huỷ <span className="h9-muted">Công ty lữ hành thấy lý do này ở chi tiết đặt chỗ của họ.</span>
      <input className="h9-input" value={reason} onChange={event => onReason(event.target.value)} placeholder="VD: Xưởng nghỉ đột xuất ngày này" required />
    </label>
    <div className="h9-cancel__actions">
      <button type="button" className="h9-btn h9-btn--out" onClick={onKeep}>Giữ đặt chỗ</button>
      <button type="submit" className="h9-btn h9-btn--solid-danger" disabled={!hydrated || pending || !reason.trim()}>Xác nhận huỷ</button>
    </div>
  </form>
}
