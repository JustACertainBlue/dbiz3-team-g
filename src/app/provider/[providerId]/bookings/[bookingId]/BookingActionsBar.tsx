'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import React from 'react'
import { Check } from 'lucide-react'
import { arrivalLockReason, type BookingActions } from '@/lib/booking/booking-actions'
import { lockTooltip } from '@/lib/booking/provider-detail-view'
import IconButton from '@/app/ui-v3/IconButton'
import { useToast } from '@/app/ui-v3/Toast'
import { CancelDialog } from './CancelDialog'
import { postStatusChange } from './status-change'
import './provider-booking-h9.css'

// Workshop booking detail buttons (design 07/12): only what the status allows. The server re-checks every action (SR-001).
// On hold → edit, "Huỷ đặt chỗ", "Đã nhận tiền"; Booked → edit, "Huỷ đặt chỗ", "Đoàn đã đến" (dimmed until the start, BR-017); Completed / Cancelled → none.
export default function BookingActionsBar({ providerId, bookingId, actions, status }: {
  providerId: string
  bookingId: string
  actions: BookingActions
  status?: string
}) {
  const router = useRouter()
  const toast = useToast()
  const base = `/provider/${providerId}/bookings/${bookingId}`
  const [pending, setPending] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')

  const change = async (body: Record<string, string>) => {
    setPending(true)
    try {
      await postStatusChange({ bookingId, body, toast, onDone: () => { setCancelling(false); setReason(''); router.refresh() } })
    } finally { setPending(false) }
  }

  const showArrival = status === 'Booked'
  if (!actions.update && !actions.cancel && !actions.confirm && !showArrival) return null
  const lock = showArrival && !actions.mark_arrival ? lockTooltip(arrivalLockReason(status!, actions)) : ''
  const tick = <Check aria-hidden="true" size={18} strokeWidth={2} />
  return <>
    <div className="h9-actions">
      {actions.update && <IconButton icon="edit" label="Sửa đặt chỗ" href={`${base}/edit`} />}
      {actions.cancel && <button type="button" className="h9-btn h9-btn--danger" disabled={pending} onClick={() => setCancelling(true)}>Huỷ đặt chỗ</button>}
      {actions.confirm && <button type="button" id="da-nhan-tien" className="h9-btn h9-btn--pri" disabled={pending} onClick={() => change({ target_status: 'Booked' })}>{tick}Đã nhận tiền</button>}
      {showArrival && (lock
        ? <button type="button" className="h9-btn h9-btn--pri is-locked" aria-disabled="true" title={lock}>{tick}Đoàn đã đến</button>
        : <button type="button" className="h9-btn h9-btn--pri" disabled={pending} onClick={() => router.push(`${base}/arrival`)}>{tick}Đoàn đã đến</button>)}
    </div>
    <CancelDialog open={cancelling && actions.cancel} reason={reason} pending={pending} onReason={setReason}
      onKeep={() => { setCancelling(false); setReason('') }} onConfirm={() => change({ target_status: 'Cancelled', cancellation_reason: reason })} />
  </>
}
