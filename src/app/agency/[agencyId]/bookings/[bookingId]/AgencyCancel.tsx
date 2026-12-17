'use client'
import React, { useState } from 'react'
import './agency-booking-v3.css'
import { useRouter } from 'next/navigation'

interface CancelPreview {
  paidAmount: number
  refundPercent: number
  refundAmount: number
  nonRefundableAmount: number
  beforeDeadline: boolean
}

const vnd = (value: number) => `${Math.round(value).toLocaleString('vi-VN')} ₫`

export default function AgencyCancel({ bookingId, status = 'On hold', experienceName = '', dateLabel = '' }: {
  bookingId: string
  status?: string
  experienceName?: string
  dateLabel?: string
}) {
  const router = useRouter()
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
    if (status !== 'Booked') {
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
      const json = await response.json() as { error?: { message: string } }
      if (!response.ok) {
        setError(json.error?.message ?? 'Không huỷ được đặt chỗ.')
        return
      }
      setOpen(false)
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

  const canConfirm = !loadingPreview && !previewError && (status !== 'Booked' || preview !== null) && reason.trim().length > 0

  return <div className="v3a-card" role="dialog" aria-labelledby="v3a-cancel-title" style={{ marginTop: 12 }}>
    <h3 id="v3a-cancel-title" className="v3a-ct">Bạn muốn hủy đặt chỗ này?</h3>
    {loadingPreview && <p className="v3a-sm">Đang kiểm tra điều kiện hoàn tiền…</p>}
    {previewError && <p className="v3a-err" role="alert">{previewError}</p>}
    {status === 'Booked' && preview && (
      <div style={{ display: 'grid', gap: 6, marginBottom: 12 }}>
        <p className="v3a-sm">
          {preview.beforeDeadline
            ? `Theo thỏa thuận giữa hai bên, bạn sẽ được hoàn lại ${preview.refundPercent}% số tiền đã thanh toán.`
            : 'Đặt chỗ đã qua thời hạn được hoàn tiền. Nếu tiếp tục hủy, khoản thanh toán này sẽ không được hoàn lại.'}
        </p>
        {experienceName && <div className="v3a-sp"><span>Trải nghiệm</span><span>{experienceName}</span></div>}
        {dateLabel && <div className="v3a-sp"><span>Thời gian</span><span>{dateLabel}</span></div>}
        <div className="v3a-sp"><span>Số tiền đã thanh toán</span><span className="v3a-money">{vnd(preview.paidAmount)}</span></div>
        <div className="v3a-sp"><span>Tỷ lệ hoàn tiền</span><span>{preview.refundPercent}%</span></div>
        <div className="v3a-sp"><span>Số tiền được hoàn lại</span><b className="v3a-money">{vnd(preview.refundAmount)}</b></div>
        {preview.nonRefundableAmount > 0 && (
          <div className="v3a-sp"><span>Số tiền không được hoàn lại</span><span className="v3a-money">{vnd(preview.nonRefundableAmount)}</span></div>
        )}
      </div>
    )}
    <div className="v3a-f">
      <label htmlFor="v3a-rs">Lý do huỷ <span className="v3a-req">*</span></label>
      <input id="v3a-rs" value={reason} onChange={event => { setReason(event.target.value); setError('') }} />
    </div>
    <div className="v3a-actions" style={{ marginTop: 12 }}>
      <button type="button" className="v3a-btn v3a-btn--d" disabled={pending || !canConfirm} onClick={submit}>Xác nhận hủy đặt chỗ</button>
      <button type="button" className="v3a-btn v3a-btn--s" onClick={() => setOpen(false)}>Quay lại</button>
    </div>
    {error && <p className="v3a-err" role="alert">{error}</p>}
  </div>
}
