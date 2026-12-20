'use client'

import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import './agency-booking-v3.css'

export default function AgencyRefundConfirm({ bookingId }: { bookingId: string }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function confirmReceived() {
    setPending(true)
    setError('')
    try {
      const response = await fetch(`/api/bkg/bookings/${bookingId}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'confirm_received' }),
      })
      const json = await response.json() as { error?: { message: string } }
      if (!response.ok) {
        setError(json.error?.message ?? 'Không thể xác nhận đã nhận tiền hoàn lại.')
        return
      }
      router.refresh()
    } catch {
      setError('Không kết nối được máy chủ. Thử lại.')
    } finally {
      setPending(false)
    }
  }

  return <>
    <button type="button" className="v3a-btn v3a-btn--p" disabled={pending} onClick={confirmReceived}>
      {pending ? 'Đang xác nhận…' : 'Xác nhận đã nhận tiền hoàn lại'}
    </button>
    {error && <p className="v3a-err" role="alert">{error}</p>}
  </>
}
