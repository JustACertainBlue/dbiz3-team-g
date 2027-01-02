'use client'

import React from 'react'
import { useHydrated } from '@/app/auth-v3/useHydrated'

export interface CancelDialogSummary {
  experienceName: string
  agencyName: string
  dateLabel: string
  paidAmount: number
  /** The company reported this amount; the workshop has not confirmed it. */
  unconfirmed?: boolean
}

const vnd = (value: number) => `${Math.round(value).toLocaleString('vi-VN')} ₫`

export function CancelDialog({ open, reason, pending, summary, onReason, onKeep, onConfirm }: {
  open: boolean
  reason: string
  pending: boolean
  summary?: CancelDialogSummary
  onReason: (value: string) => void
  onKeep: () => void
  onConfirm: () => void
}) {
  const hydrated = useHydrated()
  if (!open) return null
  const hasPaid = !!summary && summary.paidAmount > 0
  return <form method="post" className="h9-card h9-cancel" aria-labelledby="h9-cancel-title" onSubmit={event => { event.preventDefault(); onConfirm() }}>
    <h2 id="h9-cancel-title" className="h9-cancel__title">Bạn chắc chắn muốn hủy đặt chỗ này?</h2>
    {hasPaid && <p className="h9-muted" style={{ margin: '0 0 10px' }}>{summary.unconfirmed
      ? 'Công ty đã báo chuyển tiền nhưng bạn chưa xác nhận. Khi hủy, yêu cầu hoàn 100% sẽ được tạo. Nếu kiểm tra tài khoản không thấy tiền, bạn báo “Chưa nhận được tiền”.'
      : 'Khi hủy, bạn cần hoàn lại toàn bộ số tiền đã nhận từ công ty du lịch.'}</p>}
    {summary && <div style={{ display: 'grid', gap: 4, marginBottom: 12, fontSize: 14 }}>
      <div className="h9-kv"><span>Trải nghiệm</span><b>{summary.experienceName}</b></div>
      <div className="h9-kv"><span>Công ty du lịch</span><b>{summary.agencyName}</b></div>
      <div className="h9-kv"><span>Ngày giờ</span><span>{summary.dateLabel}</span></div>
      <div className="h9-kv"><span>{summary.unconfirmed ? 'Số tiền công ty đã báo chuyển' : 'Số tiền đã thanh toán'}</span><b>{vnd(summary.paidAmount)}</b></div>
      <div className="h9-kv"><span>Tỷ lệ hoàn tiền</span><b>{hasPaid ? '100%' : '0%'}</b></div>
      <div className="h9-kv"><span>Số tiền được hoàn lại</span><b>{vnd(summary.paidAmount)}</b></div>
    </div>}
    <label className="h9-cancel__label">Lý do huỷ <span className="h9-muted">Công ty lữ hành thấy lý do này ở chi tiết đặt chỗ của họ.</span>
      <input className="h9-input" value={reason} onChange={event => onReason(event.target.value)} placeholder="VD: Xưởng nghỉ đột xuất ngày này" required />
    </label>
    <div className="h9-cancel__actions">
      <button type="button" className="h9-btn h9-btn--out" onClick={onKeep}>Quay lại</button>
      <button type="submit" className="h9-btn h9-btn--solid-danger" disabled={!hydrated || pending || !reason.trim()}>Xác nhận hủy đặt chỗ</button>
    </div>
  </form>
}
