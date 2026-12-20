'use client'
// "Gửi yêu cầu đặt chỗ" (mockup 04, 24): a small form, then the chat (25) opens with the request card.
// The Tour Agency never creates a Booking; the Provider does (screen 35). UI v3 decisions #1, #12.
import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { HOLD_CUTOFF_HOURS, HOLD_HOURS } from '@/lib/provider/hold-hours'
import GuestsInput, { guestsError } from './GuestsInput'
import './request-v3.css'
import { useHydrated } from '@/app/auth-v3/useHydrated'
import { hanoiDate } from '@/lib/time/hanoi-time'
import LocalizedDateInput from '@/app/components/ui/LocalizedDateInput'
import SoonNotice, { SOON_LABEL } from './SoonNotice'
import { REQUEST_SLOT_GONE } from '@/lib/booking/request-messages'

export { REQUEST_SLOT_GONE }

/** H29: a refused request. 409 SLOT_UNAVAILABLE reloads the day's slots (one that just became "soon" shows locked) and keeps the
 * server sentence only when it is Vietnamese (the 24 h refusal); other failures keep the existing message. */
export function requestFailure(status: number, body: { error?: { code?: string; message?: string } } | null | undefined): { reloadSlots: boolean; message: string } {
  const message = body?.error?.message ?? ''
  if (status === 409 && body?.error?.code === 'SLOT_UNAVAILABLE') {
    return { reloadSlots: true, message: message && !/^Slot Unavailable/.test(message) ? message : REQUEST_SLOT_GONE }
  }
  return { reloadSlots: false, message: message || 'Yêu cầu chưa gửi được' }
}

/** soon (H28): starts within 24 h; shown locked, cannot be chosen. */
export interface FreeSlotOption { start: string; end: string; label: string; soon?: boolean }
export interface RequestExperience { id: string; name: string; /** guests per slot */ max?: number }

/** Longest note the Agency can type; shown as the counter under the field. */
const NOTE_MAX = 500
const Required = () => <span className="v3rq__req" aria-hidden="true">*</span>

const clock = (text: string) => text.match(/\d{2}:\d{2}/g) ?? []

export default function RequestButton({ experiences, date = '', guests = null, slotTime = '', className = 'hab-btn hab-btn--primary', label = 'Gửi yêu cầu đặt chỗ', initialOpen = false, initialSlots, disabled = false }: {
  experiences: RequestExperience[]; date?: string; guests?: number | null; slotTime?: string; className?: string; label?: string; initialOpen?: boolean
  /** H28: the chosen day only has slots within 24 h, so the button is locked */ disabled?: boolean
  /** test seam: skip the fetch and start with these free slots */ initialSlots?: FreeSlotOption[]
}) {
  const hydrated = useHydrated()
  const router = useRouter()
  const [open, setOpen] = useState(initialOpen)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [experienceId, setExperienceId] = useState(experiences[0]?.id ?? '')
  const [day, setDay] = useState(date)
  const [size, setSize] = useState(guests ? String(guests) : '')
  // A free slot of the chosen day is required (21/11). null = still loading / no date yet.
  const [slots, setSlots] = useState<FreeSlotOption[] | null>(initialSlots ?? null)
  const [slotStart, setSlotStart] = useState(clock(slotTime)[0] ?? '')
  const [note, setNote] = useState('')
  // H29: bumped after a 409 SLOT_UNAVAILABLE so the day's slots are fetched again, once per refusal.
  const [reload, setReload] = useState(0)
  const max = experiences.find(item => item.id === experienceId)?.max ?? null
  const today = hanoiDate(new Date())
  const pastDay = Boolean(day && day < today)
  useEffect(() => {
    // SYS-02: a past day (e.g. carried from Ghép tour AI) fetches nothing. H29: after a 409 the day is fetched again, also past the test seam.
    if (!open || !day || pastDay || (initialSlots && reload === 0)) return
    let cancelled = false
    setSlots(null)
    fetch(`/api/bkg/requests/slots?experience_id=${encodeURIComponent(experienceId)}&date=${encodeURIComponent(day)}`)
      .then(response => response.json())
      .then(body => { if (!cancelled) setSlots(body.data?.slots ?? []) })
      .catch(() => { if (!cancelled) setSlots([]) })
    return () => { cancelled = true }
  }, [open, day, pastDay, experienceId, initialSlots, reload])
  const chosen = slots?.find(slot => slot.start === slotStart && !slot.soon) ?? null
  const hasSoon = !pastDay && (slots ?? []).some(slot => slot.soon)
  const noSlots = Boolean(day) && slots !== null && slots.length === 0

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (pastDay || guestsError(size, max) || !chosen) return
    setBusy(true); setError('')
    try {
      const response = await fetch('/api/bkg/requests', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ experience_id: experienceId, date: day, slot_start: chosen.start, slot_end: chosen.end, group_size: Number(size), note }) })
      const body = await response.json()
      if (!response.ok) {
        const failure = requestFailure(response.status, body)
        if (failure.reloadSlots) setReload(n => n + 1)
        throw new Error(failure.message)
      }
      router.push(`/messages?chat_session_id=${encodeURIComponent(body.data.chat_session_id)}`)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Yêu cầu chưa gửi được'); setBusy(false) }
  }
  return <>
    <button type="button" className={className} onClick={() => setOpen(true)} disabled={disabled || undefined}>{label}</button>
    {open && !disabled && <div className="v3rq" role="dialog" aria-modal="true" aria-labelledby="v3rq-t">
      <form className="v3rq__box" method="post" onSubmit={submit}>
        <h2 id="v3rq-t" className="v3rq__t">Gửi yêu cầu đặt chỗ</h2>
        <p className="v3rq__cap">Gửi yêu cầu chưa mất phí. Xưởng nhận lời thì giữ chỗ tối đa {HOLD_HOURS} giờ, cần thanh toán trước giờ trải nghiệm {HOLD_CUTOFF_HOURS} giờ.</p>
        {experiences.length > 1 && <label className="v3rq__f"><span>Trải nghiệm<Required /></span>
          <select value={experienceId} onChange={event => setExperienceId(event.target.value)}>{experiences.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        <label className="v3rq__f"><span>Ngày<Required /></span><LocalizedDateInput required value={day} onChange={value => { setDay(value); setSlotStart(''); setSlots(null) }} /></label>
        {pastDay ? <p className="v3rq__err" role="alert">Ngày đã chọn đã qua. Vui lòng chọn ngày khác để xem ca trống; số khách của đoàn được giữ lại.</p> : noSlots
          ? <p className="v3rq__err" role="alert">Ngày này xưởng không có ca trống</p>
          : <label className="v3rq__f" htmlFor="v3rq-slot"><span>Ca<Required /></span>
            <select id="v3rq-slot" required value={chosen ? chosen.start : ''} onChange={event => setSlotStart(event.target.value)} disabled={slots === null}>
              <option value="">{!day ? 'Chọn ngày trước' : slots === null ? 'Đang tải ca…' : 'Chọn ca'}</option>
              {(slots ?? []).map(slot => slot.soon
                ? <option key={slot.start} value={slot.start} disabled>{`${slot.label} ${slot.start}–${slot.end} ${SOON_LABEL}`}</option>
                : <option key={slot.start} value={slot.start}>{slot.label} {slot.start}–{slot.end}</option>)}
            </select></label>}
        {hasSoon && <SoonNotice experienceId={experienceId} />}
        <label className="v3rq__f" htmlFor="v3rq-g"><span>Số khách<Required /></span><GuestsInput id="v3rq-g" value={size} max={max} onChange={setSize} /></label>
        <div className="v3rq__f"><label htmlFor="v3rq-note">Ghi chú (không bắt buộc)</label>
          <textarea id="v3rq-note" aria-describedby="v3rq-note-count" rows={3} maxLength={NOTE_MAX} value={note} onChange={event => setNote(event.target.value)} />
          <span id="v3rq-note-count" className="v3rq__count" aria-live="polite">{note.length}/{NOTE_MAX}</span></div>
        {error && <p role="alert" className="v3rq__err">{error}</p>}
        <div className="v3rq__row">
          <button type="button" className="hab-btn hab-btn--secondary" onClick={() => setOpen(false)} disabled={busy}>Đóng</button>
          <button type="submit" className="hab-btn hab-btn--primary" disabled={!hydrated || busy || pastDay || !chosen}>{busy ? 'Đang gửi…' : 'Gửi yêu cầu'}</button>
        </div>
      </form>
    </div>}
  </>
}
