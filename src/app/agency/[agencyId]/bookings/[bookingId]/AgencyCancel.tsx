'use client'
import React, { useState } from 'react'
import './agency-booking-v3.css'
import { useRouter } from 'next/navigation'
import { hanoiClock, hanoiDate } from '@/lib/time/hanoi-time'
import { longDate } from '@/lib/booking/booking-event-card'

export interface CancelPreview {
  paidAmount: number
  refundPercent: number
  refundAmount: number
  nonRefundableAmount: number
  beforeDeadline: boolean
  deadlineAt?: string | null
  deadlinePercent?: number
  paymentUnconfirmed?: boolean
}

const vnd = (value: number) => `${Math.round(value).toLocaleString('vi-VN')} ₫`

/** The refund part of the cancel popup: whether the Agency gets money back, and how much, before it confirms. */
export function CancelRefundSummary({ preview, experienceName, dateLabel }: { preview: CancelPreview; experienceName: string; dateLabel: string }) {
  const eligible = preview.refundAmount > 0
  const missed = !preview.beforeDeadline && preview.deadlineAt
    ? `Hạn huỷ để được hoàn ${preview.deadlinePercent}% là ${hanoiClock(preview.deadlineAt)} ${longDate(hanoiDate(preview.deadlineAt))} và đã qua.`
    : 'Chính sách huỷ đã thống nhất không hoàn tiền cho đặt chỗ này.'
  return <div className="v3a-refund">
    {eligible
      ? <p className="v3a-sm">Theo thỏa thuận giữa hai bên, bạn sẽ được hoàn lại <b>{preview.refundPercent}%</b> số tiền đã thanh toán.</p>
      : <p className="v3a-note v3a-note--stop"><b>Bạn không đủ điều kiện được hoàn tiền.</b><br />{missed} Nếu tiếp tục huỷ, bạn sẽ không nhận lại {vnd(preview.paidAmount)}.</p>}
    {experienceName && <div className="v3a-sp"><span>Trải nghiệm</span><span>{experienceName}</span></div>}
    {dateLabel && <div className="v3a-sp"><span>Thời gian</span><span>{dateLabel}</span></div>}
    <div className="v3a-sp"><span>{preview.paymentUnconfirmed ? 'Số tiền đã báo thanh toán' : 'Số tiền đã thanh toán'}</span><span className="v3a-money">{vnd(preview.paidAmount)}</span></div>
    {eligible && <div className="v3a-sp"><span>Tỷ lệ hoàn tiền</span><span>{preview.refundPercent}%</span></div>}
    <div className="v3a-sp"><span>Số tiền được hoàn lại</span><b className="v3a-money">{vnd(preview.refundAmount)}</b></div>
    {eligible && preview.nonRefundableAmount > 0 && <div className="v3a-sp"><span>Số tiền không được hoàn lại</span><span className="v3a-money">{vnd(preview.nonRefundableAmount)}</span></div>}
    {eligible && preview.paymentUnconfirmed && <p className="v3a-note">Xưởng chưa xác nhận đã nhận tiền. Khi bạn huỷ, yêu cầu hoàn tiền sẽ tự gửi đến xưởng.</p>}
  </div>
}

export default function AgencyCancel({ bookingId, status = 'On hold', reported = false, experienceName = '', dateLabel = '' }: {
  bookingId: string
  status?: string
  /** The Agency reported the payment (paid_reported_at) and the workshop has not confirmed it yet. */
  reported?: boolean
  experienceName?: string
  dateLabel?: string
}) {
  const router = useRouter()
  const paid = status === 'Booked' || reported
  const [open, setOpen] = useState(false)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [preview, setPreview] = useState<CancelPreview | null>(null)
  const [previewError, setPreviewError] = useState('')
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function openDialog() {
    setOpen(true)
    setError('')
    setPreviewError('')
    if (!paid) {
      setPreview(null)
      return
    }
    setLoadingPreview(true)
    try {
      const response = await fetch(`/api/bkg/bookings/${bookingId}/cancel-preview`, { headers: { Accept: 'application/json' } })
      const json = await response.json() as { data?: CancelPreview; error?: { message: string } }
      if (!response.ok || !json.data) {
        setPreview(null)
        setPreviewError(json.error?.message ?? 'Không thể kiểm tra chính sách hoàn tiền.')
        return
      }
      setPreview(json.data)
    } catch {
      setPreview(null)
      setPreviewError('Không kết nối được máy chủ. Thử lại.')
    } finally {
      setLoadingPreview(false)
    }
  }

  async function submit() {
    setPending(true)
    setError('')
    try {
      const response = await fetch(`/api/bkg/bookings/${bookingId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_status: 'Cancelled', cancellation_reason: reason }),
      })
      const json = await response.json() as { data?: { refund_status?: string }; error?: { message: string } }
      if (!response.ok) {
        setError(json.error?.message ?? 'Không huỷ được đặt chỗ.')
        return
      }
      setOpen(false)
      // This button leaves the page with the old status, so the page itself opens the "request sent" popup (?refund=requested).
      if (reported && json.data?.refund_status === 'pending') router.replace(`${window.location.pathname}?refund=requested`, { scroll: false })
      router.refresh()
    } catch {
      setError('Không kết nối được máy chủ. Thử lại.')
    } finally {
      setPending(false)
    }
  }

  if (!open) {
    return <button type="button" className="v3a-btn v3a-btn--d" onClick={openDialog}>Huỷ đặt chỗ</button>
  }

  const canConfirm = !loadingPreview && !previewError && (!paid || preview !== null) && reason.trim().length > 0

  const noRefund = paid && preview !== null && preview.refundAmount <= 0
  return <div className="v3a-modal">
    <div className="v3a-modal__box" role="dialog" aria-modal="true" aria-labelledby="v3a-cancel-title">
      <h3 id="v3a-cancel-title" className="v3a-h2">Bạn muốn hủy đặt chỗ này?</h3>
      {loadingPreview && <p className="v3a-sm">Đang kiểm tra điều kiện hoàn tiền…</p>}
      {previewError && <p className="v3a-err" role="alert">{previewError}</p>}
      {paid && preview && <CancelRefundSummary preview={preview} experienceName={experienceName} dateLabel={dateLabel} />}
      <div className="v3a-f">
        <label htmlFor="v3a-rs">Lý do huỷ <span className="v3a-req">*</span></label>
        {/* On screen 06 this box sits inside the payment form: Enter must not press "Hoàn tất thanh toán". */}
        <input id="v3a-rs" value={reason} onChange={event => { setReason(event.target.value); setError('') }} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} />
      </div>
      {error && <p className="v3a-err" role="alert">{error}</p>}
      <div className="v3a-actions">
        <button type="button" className="v3a-btn v3a-btn--d" disabled={pending || !canConfirm} onClick={submit}>{noRefund ? 'Vẫn hủy, không hoàn tiền' : 'Xác nhận hủy đặt chỗ'}</button>
        <button type="button" className="v3a-btn v3a-btn--s" onClick={() => setOpen(false)}>Quay lại</button>
      </div>
    </div>
  </div>
}
