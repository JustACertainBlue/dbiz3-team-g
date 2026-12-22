'use client'

import React from 'react'
import './provider-booking-h9.css'

const vnd = (value: number) => `${Math.round(value).toLocaleString('vi-VN')} ₫`

/** The workshop answers a refund request with "no money arrived"; it closes the refund, so it is asked once more. */
export function NotReceivedDialog({ paid, amount, pending, onKeep, onConfirm }: { paid: number; amount: number; pending: boolean; onKeep: () => void; onConfirm: () => void }) {
  return <div className="h9-modal">
    <div className="h9-modal__box" role="dialog" aria-modal="true" aria-labelledby="h9-nr-title">
      <h2 id="h9-nr-title" className="h9-modal__title">Bạn chưa nhận được tiền từ công ty?</h2>
      <p className="h9-modal__text">Hãy kiểm tra tài khoản trước. Nếu xác nhận, đặt chỗ này không còn khoản nào phải hoàn và công ty sẽ được báo. Bạn không đổi lại được trên web.</p>
      <div className="h9-kv"><span>Công ty báo đã chuyển</span><span>{vnd(paid)}</span></div>
      <div className="h9-kv"><span>Khoản hoàn đang chờ</span><span>{vnd(amount)}</span></div>
      <div className="h9-cancel__actions">
        <button type="button" className="h9-btn h9-btn--out" disabled={pending} onClick={onKeep}>Quay lại</button>
        <button type="button" className="h9-btn h9-btn--danger" disabled={pending} onClick={onConfirm}>Xác nhận chưa nhận được tiền</button>
      </div>
    </div>
  </div>
}
