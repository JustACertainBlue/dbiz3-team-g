'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import ChatOpenButton from '@/app/messages/ChatOpenButton'
import './agency-booking-v3.css'

const vnd = (value: number) => `${Math.round(value).toLocaleString('vi-VN')} ₫`

/** After the Agency cancelled a reported, unconfirmed payment: the request is already in the chat, this popup only says so. */
export default function RefundRequested({ bookingId, providerName, amount, percent, paid, closeHref }: {
  bookingId: string; providerName: string; amount: number; percent: number; paid: number; closeHref: string
}) {
  const router = useRouter()
  return <div className="v3a-modal">
    <div className="v3a-modal__box" role="dialog" aria-modal="true" aria-labelledby="v3a-refund-title">
      <h2 id="v3a-refund-title" className="v3a-h2">Đặt chỗ đã huỷ. Yêu cầu hoàn tiền đã được gửi</h2>
      <div className="v3a-banner">
        <p className="v3a-sm">Số tiền yêu cầu hoàn</p>
        <b className="v3a-amount">{vnd(amount)}</b>
        <p className="v3a-sm">{`${percent}% của ${vnd(paid)}, theo chính sách huỷ đã thống nhất`}</p>
      </div>
      <p className="v3a-sm">{providerName} đã nhận yêu cầu. Xưởng sẽ kiểm tra, chuyển khoản lại rồi xác nhận. Khi nhận được tiền, bạn bấm “Xác nhận đã nhận tiền hoàn lại”.</p>
      <div className="v3a-actions">
        <ChatOpenButton className="v3a-btn v3a-btn--p" bookingId={bookingId} label="Xem tin nhắn" />
        <button type="button" className="v3a-btn v3a-btn--s" onClick={() => router.replace(closeHref, { scroll: false })}>Đóng</button>
      </div>
    </div>
  </div>
}
