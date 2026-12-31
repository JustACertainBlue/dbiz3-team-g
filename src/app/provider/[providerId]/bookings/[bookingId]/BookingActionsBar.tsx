'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import React from 'react'
import { Check } from 'lucide-react'
import { arrivalLockReason, type BookingActions } from '@/lib/booking/booking-actions'
import { lockTooltip } from '@/lib/booking/provider-detail-view'
import IconButton from '@/app/ui-v3/IconButton'
import { useToast } from '@/app/ui-v3/Toast'
import { CancelDialog, type CancelDialogSummary } from './CancelDialog'
import { NotReceivedDialog } from './NotReceivedDialog'
import { postStatusChange } from './status-change'
import './provider-booking-h9.css'

export interface ProviderRefundState {
  status: string
  amount: number
  percent: number
  /** What the Agency reported as paid, and whether the workshop never confirmed it. */
  paid?: number
  unconfirmed?: boolean
}

export default function BookingActionsBar({ providerId, bookingId, actions, status, cancelSummary, refund, opensAt }: {
  providerId: string
  bookingId: string
  actions: BookingActions
  status?: string
  cancelSummary?: CancelDialogSummary
  refund?: ProviderRefundState
  /** Start of the booking in words, shown on phones while "Đoàn đã đến" is locked (a phone has no tooltip). */
  opensAt?: string
}) {
  const router = useRouter()
  const toast = useToast()
  const base = `/provider/${providerId}/bookings/${bookingId}`
  const [pending, setPending] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [askNotReceived, setAskNotReceived] = useState(false)

  const change = async (body: Record<string, string>) => {
    setPending(true)
    try {
      await postStatusChange({ bookingId, body, toast, onDone: () => { setCancelling(false); setReason(''); router.refresh() } })
    } finally { setPending(false) }
  }

  const confirmRefundSent = async () => {
    setPending(true)
    try {
      const response = await fetch(`/api/bkg/bookings/${bookingId}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mark_sent' }),
      })
      const json = await response.json() as { error?: { message: string } }
      if (!response.ok) {
        toast.error('Chưa xác nhận được hoàn tiền', { detail: json.error?.message ?? 'Không thể cập nhật trạng thái hoàn tiền.' })
        return
      }
      toast.success('Đã xác nhận hoàn tiền', 'Công ty du lịch sẽ xác nhận khi đã nhận được tiền hoàn lại.')
      router.refresh()
    } catch {
      toast.error('Chưa xác nhận được hoàn tiền', { detail: 'Không kết nối được máy chủ. Thử lại.' })
    } finally {
      setPending(false)
    }
  }

  const confirmNotReceived = async () => {
    const failed = 'Chưa báo được là chưa nhận tiền'
    setPending(true)
    try {
      const response = await fetch(`/api/bkg/bookings/${bookingId}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mark_not_received' }),
      })
      const json = await response.json() as { error?: { message: string } }
      if (!response.ok) {
        toast.error(failed, { detail: json.error?.message ?? 'Không thể cập nhật trạng thái hoàn tiền.' })
        return
      }
      setAskNotReceived(false)
      toast.success('Đã báo chưa nhận được tiền', 'Công ty du lịch đã được báo.')
      router.refresh()
    } catch {
      toast.error(failed, { detail: 'Không kết nối được máy chủ. Thử lại.' })
    } finally {
      setPending(false)
    }
  }

  const showArrival = status === 'Booked'
  const canConfirmRefund = status === 'Cancelled' && refund?.status === 'pending' && refund.amount > 0
  if (!actions.update && !actions.cancel && !actions.confirm && !showArrival && !canConfirmRefund) return null
  const lock = showArrival && !actions.mark_arrival ? lockTooltip(arrivalLockReason(status!, actions)) : ''
  const tick = <Check aria-hidden="true" size={18} strokeWidth={2} />
  return <>
    <div className="h9-actions">
      {lock && <p className="h9-lock m-only">{lock}.{opensAt && ` Nút mở lúc ${opensAt}.`}</p>}
      {actions.update && <IconButton icon="edit" label="Sửa đặt chỗ" href={`${base}/edit`} />}
      {actions.cancel && <button type="button" className="h9-btn h9-btn--danger" disabled={pending} onClick={() => setCancelling(true)}>Huỷ đặt chỗ</button>}
      {actions.confirm && <button type="button" id="da-nhan-tien" className="h9-btn h9-btn--pri" disabled={pending} onClick={() => change({ target_status: 'Booked' })}>{tick}Đã nhận tiền</button>}
      {canConfirmRefund && refund.unconfirmed && <button type="button" className="h9-btn h9-btn--out" disabled={pending} onClick={() => setAskNotReceived(true)}>Chưa nhận được tiền</button>}
      {canConfirmRefund && <button type="button" id="xac-nhan-hoan-tien" className="h9-btn h9-btn--pri" disabled={pending} onClick={confirmRefundSent}>{tick}Xác nhận đã hoàn tiền</button>}
      {showArrival && (lock
        ? <button type="button" className="h9-btn h9-btn--pri is-locked" aria-disabled="true" title={lock}>{tick}Đoàn đã đến</button>
        : <button type="button" className="h9-btn h9-btn--pri" disabled={pending} onClick={() => router.push(`${base}/arrival`)}>{tick}Đoàn đã đến</button>)}
    </div>
    {askNotReceived && canConfirmRefund && <NotReceivedDialog paid={refund.paid ?? 0} amount={refund.amount} pending={pending} onKeep={() => setAskNotReceived(false)} onConfirm={confirmNotReceived} />}
    <CancelDialog open={cancelling && actions.cancel} reason={reason} pending={pending} summary={cancelSummary} onReason={setReason}
      onKeep={() => { setCancelling(false); setReason('') }} onConfirm={() => change({ target_status: 'Cancelled', cancellation_reason: reason })} />
  </>
}
