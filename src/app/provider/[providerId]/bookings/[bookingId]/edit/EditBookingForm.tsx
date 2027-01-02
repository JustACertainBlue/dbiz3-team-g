'use client'

import { useRouter } from 'next/navigation'
import React, { useState } from 'react'
import type { BookingDetail } from '@/lib/booking/booking-detail'
import { hanoiClock, hanoiDate, hanoiInputValue } from '@/lib/time/hanoi-time'
import '../../new/create-v3.css'
import './edit-h12.css'
import { guestsError } from '@/app/explore/v3/GuestsInput'
import Select from '@/app/ui-v3/Select'
import ExperienceUnitInput from '@/app/ui-v3/ExperienceUnitInput'
import useLeaveGuard from '@/app/ui-v3/useLeaveGuard'
import { useToast } from '@/app/ui-v3/Toast'
import { parseDiscount, previewTotal, wholePerGuest } from '../../new/PriceFields'
import { agreedTotal } from '@/lib/booking/agreed-price'
import type { DiscountRule } from '@/lib/booking/group-price'
import { changedFields, holdUntilText, slotChoices, slotMinutes, type EditSlot, type EditValues } from '@/lib/booking/edit-form-logic'
import { policyLine, vnd } from '@/lib/booking/provider-detail-view'
import { useHydrated } from '@/app/auth-v3/useHydrated'
import LocalizedDateInput from '@/app/components/ui/LocalizedDateInput'
import { HOLD_CUTOFF_HOURS } from '@/lib/provider/hold-hours'

type ApiError = { error?: { code: string; message: string } }
export type { EditSlot }

/** The stored total as the two values the form edits: the list price and a whole % when the total is exactly that, else total ÷ guests at 0 %. */
function derivePrice(total: number, guests: number, listPrice: number | undefined): { perGuest: number; pct: number } {
  if (listPrice && guests > 0) {
    const pct = Math.round((1 - total / (listPrice * guests)) * 100)
    if (pct >= 0 && pct <= 100 && agreedTotal(listPrice, guests, pct) === total) return { perGuest: listPrice, pct }
  }
  return { perGuest: guests > 0 ? total / guests : total, pct: 0 }
}

// BKG144 (design 07-sua-dat-cho, Xưởng H12): only a booking still waiting for payment is edited here. The server re-checks everything.
export default function EditBookingForm({ detail, backHref, slots = [], maxGuests = null, pricing, agreedConditions = '' }: {
  detail: BookingDetail; backHref: string; slots?: EditSlot[]; maxGuests?: number | null; pricing?: { listPrice: number; rules: DiscountRule[] }; agreedConditions?: string
}) {
  const hydrated = useHydrated()
  const router = useRouter()
  const toast = useToast()
  const start = hanoiInputValue(detail.start_at)
  const own = derivePrice(detail.agreed_price, detail.group_size, pricing?.listPrice)
  const initial: EditValues = { date: start.slice(0, 10), slotStart: start.slice(11, 16), guests: detail.group_size, perGuest: wholePerGuest(own.perGuest), discount: String(own.pct), conditions: agreedConditions.trim() }
  const initialMinutes = Math.round((Date.parse(detail.end_at) - Date.parse(detail.start_at)) / 60_000)
  const [values, setValues] = useState<EditValues>(initial)
  const [saving, setSaving] = useState(false)
  const set = <K extends keyof EditValues>(key: K, value: EditValues[K]) => setValues(prev => ({ ...prev, [key]: value }))
  const changes = changedFields(initial, values)
  const dirty = changes.length > 0
  const { leaveDialog, leaveAfterSave } = useLeaveGuard(dirty)
  const total = previewTotal(values.perGuest, values.guests, values.discount)
  const choices = slotChoices(slots, initial.slotStart)
  const gross = (Number(values.perGuest) || 0) * values.guests
  const pct = parseDiscount(values.discount) ?? 0
  const policy = policyLine(JSON.stringify({ cancellation_policy: detail.cancellation_policy }))
  const hold = detail.payment_reported ? '' : holdUntilText(detail.hold_expires_at ? hanoiClock(detail.hold_expires_at) : '', detail.hold_expires_at ? hanoiDate(detail.hold_expires_at) : '')

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault()
    if (!dirty || saving) return
    const fail = (reason: string) => toast.error('Chưa lưu được thay đổi', { detail: reason, onRetry: () => { void submit() } })
    if (guestsError(String(values.guests), maxGuests)) return fail(guestsError(String(values.guests), maxGuests))
    if (parseDiscount(values.discount) === null || total === null) return fail('Kiểm tra giá mỗi khách và giảm giá (0–100%).')
    // F-SCHED-04 takes only the changed fields (#48); the total is recomputed by the server from per guest, guests and %.
    const body: Record<string, unknown> = {}
    if (values.date !== initial.date || values.slotStart !== initial.slotStart) body.start_at = `${values.date}T${values.slotStart}:00+07:00`
    const length = slotMinutes(slots, values.slotStart)
    if (values.slotStart !== initial.slotStart && length !== null && length !== initialMinutes) body.duration = length
    if (values.guests !== initial.guests) body.group_size = values.guests
    if (values.perGuest !== initial.perGuest || values.discount !== initial.discount || values.guests !== initial.guests) { body.price_per_guest = Number(values.perGuest); body.discount_percent = parseDiscount(values.discount) }
    if (changes.includes('conditions')) body.agreed_conditions = values.conditions.trim()
    setSaving(true)
    try {
      const response = await fetch(`/api/bkg/bookings/${detail.booking_id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (!response.ok) {
        const json = await response.json().catch(() => ({})) as ApiError
        fail(json.error?.message ?? 'Không lưu được.')
        return
      }
      toast.success('Đã lưu thay đổi', 'Đặt chỗ đã cập nhật.')
      leaveAfterSave(backHref)
      router.refresh()
    } catch {
      fail('Không kết nối được máy chủ.')
    } finally {
      setSaving(false)
    }
  }

  return <form className="h12-form" method="post" onSubmit={submit} aria-label="Sửa đặt chỗ">
    <div className="h12-cols">
      <div className="h12-main">
        <section className="h12-card" aria-labelledby="h12-s1">
          <h2 id="h12-s1" className="h12-h2">Đoàn và lịch</h2>
          <div className="h12-grid">
            <div className="v3b-f"><label htmlFor="dt">Ngày <span className="v3b-req">*</span></label><LocalizedDateInput id="dt" value={values.date} onChange={nextDate => set('date', nextDate)} required /></div>
            <div className="v3b-f"><label htmlFor="tm">Ca <span className="v3b-req">*</span></label>
              {choices.length
                ? <Select id="tm" className="h12-wide" value={values.slotStart} onChange={event => set('slotStart', event.target.value)} required>{choices.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</Select>
                : <input id="tm" type="time" value={values.slotStart} onChange={event => set('slotStart', event.target.value)} required />}</div>
            <div className="v3b-f"><label htmlFor="gs">Số khách <span className="v3b-req">*</span></label>
              <ExperienceUnitInput id="gs" unit="khách" value={values.guests} onValue={value => set('guests', value)} />
              {guestsError(String(values.guests), maxGuests) && <p className="v3b-note v3b-note--err" role="alert">{guestsError(String(values.guests), maxGuests)}</p>}</div>
          </div>
          <p className="v3b-help">{maxGuests ? `Tối đa ${maxGuests} khách mỗi ca. ` : ''}Đổi ngày giờ không gia hạn thời gian giữ chỗ; nếu ca mới sớm hơn, hạn rút về {HOLD_CUTOFF_HOURS} giờ trước ca mới.</p>
        </section>
        <section className="h12-card" aria-labelledby="h12-s2">
          <h2 id="h12-s2" className="h12-h2">Giá đã thống nhất</h2>
          <div className="h12-grid h12-grid--2">
            <div className="v3b-f"><label htmlFor="pp">Giá mỗi khách <span className="v3b-req">*</span></label>
              <ExperienceUnitInput id="pp" unit="₫" value={Math.trunc(Number(values.perGuest)) || 0} onValue={value => set('perGuest', value > 0 ? String(value) : '')} /></div>
            <div className="v3b-f"><label htmlFor="dc">Giảm giá</label>
              <ExperienceUnitInput id="dc" unit="%" placeholder="0" value={Number(values.discount) || 0} onValue={value => set('discount', String(value))} />
              {parseDiscount(values.discount) === null && <p className="v3b-note v3b-note--err" role="alert">Nhập số nguyên từ 0 đến 100</p>}</div>
          </div>
        </section>
        <section className="h12-card" aria-labelledby="h12-s3">
          <h2 id="h12-s3" className="h12-h2">Điều kiện đã thống nhất</h2>
          <div className="v3b-f"><textarea id="cd" rows={4} maxLength={1000} aria-labelledby="h12-s3" placeholder="Không bắt buộc. Công ty lữ hành thấy nội dung này ở chi tiết đặt chỗ." value={values.conditions} onChange={event => set('conditions', event.target.value)} /></div>
        </section>
      </div>
      <aside className="h12-side" aria-label="Tổng kết">
        <section className="h12-card">
          <h2 className="h12-h2">Tổng tiền</h2>
          <div className="h12-kv"><span>{vnd(Number(values.perGuest) || 0)} × {values.guests} khách</span><span>{vnd(gross)}</span></div>
          <div className="h12-kv"><span>Giảm giá {pct}%</span><span>− {vnd(total === null ? 0 : gross - total)}</span></div>
          <div className="h12-kv h12-kv--total"><span>Tổng</span><span className="h12-total">{total === null ? '—' : vnd(total)}</span></div>
          {policy && <div className="h12-kv"><span>Chính sách huỷ</span><span>{policy}</span></div>}
        </section>
        {detail.status === 'On hold' && hold && <section className="h12-card">
          <h2 className="h12-h2">Giữ chỗ</h2>
          <div className="h12-kv"><span>Giữ chỗ đến</span><span>{hold}</span></div>
        </section>}
      </aside>
    </div>
    <div className="h12-bar">
      <div className="h12-bar__in">
        <span className="h12-bar__count" role="status">{dirty ? `Có ${changes.length} thay đổi chưa lưu` : ''}</span>
        <button type="button" className="v3b-btn v3b-btn--s" onClick={() => setValues(initial)}>Huỷ</button>
        <button type="submit" className="v3b-btn v3b-btn--p" disabled={!hydrated || saving || !dirty}>{saving ? 'Đang lưu…' : 'Lưu thay đổi'}</button>
      </div>
    </div>
    {leaveDialog}
  </form>
}

