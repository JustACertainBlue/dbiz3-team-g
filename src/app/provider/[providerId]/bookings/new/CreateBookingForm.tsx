'use client'
// Screen 35 form (mockup TaoDatCho, "Tạo mới"): sections "Đoàn & trải nghiệm" and "Giá đã thống nhất".
// Booking conditions stay a snapshot of the Experience (hidden). "Điều kiện đã thống nhất" goes into the system message
// "Xưởng đã giữ chỗ"; the price per guest defaults to the list price and "Giảm giá (%)" to the group rule of the guests, both editable;
// the server computes bookings.agreed_price_total from them (Xưởng B #3). Contact columns are written by the Agency on 06.
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import React, { useMemo, useState } from 'react'
import { ruleDiscountPct } from '@/lib/booking/agreed-price'
import { dayAvailability, nextOpenDate, type DayState } from '@/lib/booking/day-availability'
import type { DiscountRule } from '@/lib/booking/group-price'
import type { DemoRow } from '@/lib/demo/types'
import type { OperatingHoursRow } from '@/lib/booking/operating-hours'
import { HOLD_HOURS } from '@/lib/provider/hold-hours'
import GuestsInput, { guestsError } from '@/app/explore/v3/GuestsInput'
import Combobox from '@/app/ui-v3/Combobox'
import Select from '@/app/ui-v3/Select'
import { useHydrated } from '@/app/auth-v3/useHydrated'
import PriceFields, { parseDiscount, previewTotal } from './PriceFields'

export interface ExperienceOption {
  experience_id: string; name: string; duration_minutes: number; max_participants: number; price_per_person: number
  conditions: { notice_period: number; cancellation_policy: Record<string, unknown> }
  rules?: DiscountRule[]
}
export interface AgencyOption { agency_id: string; company_name: string }
export interface SlotOption { experience_id: string; start: string; end: string; label: string; weekdays?: number[] }
/** Operating hours and the On hold / Booked bookings of the Provider: the day note and the free start times follow the server rules. */
export interface Availability { hours: OperatingHoursRow[]; bookings: DemoRow[]; nowIso: string }

const addMinutes = (clock: string, minutes: number) => {
  const total = Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5)) + minutes
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}
const DAY_NOTE: Partial<Record<DayState, string>> = {
  closed: 'Xưởng nghỉ ngày này, hãy chọn ngày khác',
  past: 'Ngày này đã qua, hãy chọn ngày khác',
  full: 'Ngày này đã hết ca trống, hãy chọn ngày khác',
}

export default function CreateBookingForm({ providerId, experiences, agencies, slots = [], availability, initialAgencyId, requestMessageId, initial }: {
  providerId: string; experiences: ExperienceOption[]; agencies: AgencyOption[]; slots?: SlotOption[]; availability?: Availability; initialAgencyId?: string; requestMessageId?: string
  initial?: { experienceId?: string; date?: string; time?: string; guests?: string; perGuest?: string; discount?: string }
}) {
  const hydrated = useHydrated()
  const router = useRouter()
  const firstExperience = experiences.find(e => e.experience_id === initial?.experienceId) ?? experiences[0]
  const [experienceId, setExperienceId] = useState(firstExperience?.experience_id ?? '')
  const [agencyId, setAgencyId] = useState(agencies.find(a => a.agency_id === initialAgencyId)?.agency_id ?? '')
  const now = availability ? Date.parse(availability.nowIso) : 0
  const daySlots = (id: string) => slots.filter(slot => slot.experience_id === id).map(slot => ({ label: slot.label, start: slot.start, end: slot.end, weekdays: slot.weekdays ?? [1, 2, 3, 4, 5, 6, 7] }))
  const dayInput = (experience: ExperienceOption | undefined, guests: number) => ({
    experience: { experience_id: experience?.experience_id ?? '', max_participants: experience?.max_participants ?? 0 }, slots: daySlots(experience?.experience_id ?? ''),
    hours: availability?.hours ?? [], bookings: availability?.bookings ?? [], now, duration: experience?.duration_minutes ?? 60, guests: guests > 0 ? guests : 1,
  })
  // Default day: the nearest one with a free slot within 30 days (unless the chat request card brought a date).
  const [defaultDate] = useState(() => initial?.date ?? (availability ? nextOpenDate(dayInput(firstExperience, Number(initial?.guests))) : ''))
  const [date, setDate] = useState(defaultDate)
  const [time, setTime] = useState(initial?.time ?? '')
  const [groupSize, setGroupSize] = useState(initial?.guests ?? '')
  const experience = useMemo(() => experiences.find(row => row.experience_id === experienceId), [experiences, experienceId])
  const [perGuest, setPerGuest] = useState(initial?.perGuest ?? String(firstExperience?.price_per_person ?? ''))
  const [typedDiscount, setTypedDiscount] = useState<string | undefined>(initial?.discount)
  const [conditions, setConditions] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const experienceSlots = slots.filter(slot => slot.experience_id === experienceId)
  const duration = experience?.duration_minutes ?? 60
  const guests = Number(groupSize)
  // "Giảm giá (%)" follows the group rule of the guests until the Provider types a value.
  const discount = typedDiscount ?? String(ruleDiscountPct(guests, experience?.rules ?? []))
  const day = availability ? dayAvailability({ ...dayInput(experience, guests), date }) : { state: 'none' as DayState, starts: [] as string[] }
  const noOpenDay = !!availability && !defaultDate && !date
  const dayBlocked = day.state === 'past' || day.state === 'closed' || day.state === 'full' || noOpenDay
  const timeOptions = availability && experienceSlots.length ? day.starts : experienceSlots.map(slot => slot.start)
  const startTime = timeOptions.includes(time) || !experienceSlots.length ? time : ''
  const selectExperience = (id: string) => {
    setExperienceId(id)
    const next = experiences.find(row => row.experience_id === id)
    if (next) setPerGuest(String(next.price_per_person))
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!experience || guestsError(groupSize, experience.max_participants) || dayBlocked) return
    if (!agencyId) { setError('Chọn công ty lữ hành trong danh sách.'); return }
    if (parseDiscount(discount) === null || previewTotal(perGuest, guests, discount) === null) { setError('Kiểm tra giá mỗi khách và giảm giá (0–100%).'); return }
    setError(null); setSaving(true)
    try {
      const response = await fetch('/api/bkg/bookings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          experience_id: experienceId, agency_id: agencyId, start_at: `${date}T${startTime}:00+07:00`, duration, group_size: guests,
          price_per_guest: Number(perGuest), discount_percent: parseDiscount(discount),
          booking_conditions: experience.conditions, agreed_conditions: conditions, request_message_id: requestMessageId || undefined,
        }),
      })
      const json = await response.json() as { data?: { booking_id: string }; error?: { code: string; message: string } }
      if (!response.ok || !json.data) { setError(json.error?.message ?? 'Không tạo được đặt chỗ.'); return }
      router.push(`/provider/${providerId}/bookings/${json.data.booking_id}`)
    } catch { setError('Không kết nối được máy chủ. Thử lại.') } finally { setSaving(false) }
  }

  if (!experiences.length) return <p className="v3b-card">Xưởng chưa có trải nghiệm nào đang hoạt động, nên chưa tạo được đặt chỗ.</p>

  const guestsMessage = guestsError(groupSize, experience?.max_participants ?? null)
  return <form className="v3b-form" method="post" onSubmit={submit} onChange={() => setError(null)} aria-label="Thông tin đặt chỗ">
    <section className="v3b-card">
      <h2 className="v3b-h2">Đoàn &amp; trải nghiệm</h2>
      <div className="v3b-row">
        <div className="v3b-f"><label htmlFor="ag">Công ty lữ hành <span className="v3b-req">*</span></label>
          <Combobox id="ag" options={agencies.map(a => ({ value: a.agency_id, label: a.company_name }))} value={agencyId} onChange={setAgencyId} required
            placeholder="Tìm công ty lữ hành đã trò chuyện với xưởng" noResultsText="Không có công ty phù hợp" emptyText="Xưởng chưa trò chuyện với công ty lữ hành nào" /></div>
        <div className="v3b-f"><label htmlFor="ex">Trải nghiệm <span className="v3b-req">*</span></label>
          <Select id="ex" value={experienceId} onChange={event => selectExperience(event.target.value)} required>{experiences.map(e => <option key={e.experience_id} value={e.experience_id}>{e.name}</option>)}</Select></div>
      </div>
      <div className="v3b-row">
        <div className="v3b-f"><label htmlFor="dt">Ngày <span className="v3b-req">*</span></label>
          <input id="dt" type="date" value={date} min={availability ? availability.nowIso.slice(0, 10) : undefined} onChange={event => setDate(event.target.value)} required />
          {DAY_NOTE[day.state] && <p className="v3b-note v3b-note--err" role="alert">{DAY_NOTE[day.state]}</p>}
          {noOpenDay && <p className="v3b-note v3b-note--err" role="alert">Không còn ngày trống trong 30 ngày tới, hãy chọn ngày khác</p>}
          {day.state === 'open' && <p className="v3b-note v3b-note--ok">✓ Ngày này xưởng còn trống</p>}</div>
        <div className="v3b-f"><label htmlFor="tm">Giờ bắt đầu <span className="v3b-req">*</span></label>
          {experienceSlots.length
            ? <Select id="tm" value={startTime} onChange={event => setTime(event.target.value)} required disabled={!!availability && day.state !== 'open'}><option value="">Chọn giờ</option>{timeOptions.map(start => <option key={start} value={start}>{start}</option>)}</Select>
            : <input id="tm" type="time" value={time} onChange={event => setTime(event.target.value)} required />}
          {startTime && <p className="v3b-help">Kết thúc {addMinutes(startTime, duration)} ({duration} phút).</p>}</div>
        <div className="v3b-f"><label htmlFor="gs">Số khách <span className="v3b-req">*</span></label>
          <GuestsInput id="gs" value={groupSize} max={experience?.max_participants ?? null} onChange={setGroupSize} />
          {!guestsMessage && <p className="v3b-help">Tối đa {experience?.max_participants} khách/ca.</p>}</div>
      </div>
    </section>
    <section className="v3b-card">
      <h2 className="v3b-h2">Giá đã thống nhất</h2>
      <PriceFields perGuest={perGuest} onPerGuest={setPerGuest} discount={discount} onDiscount={setTypedDiscount} guests={guests} listPrice={experience?.price_per_person ?? 0} rules={experience?.rules ?? []}
        perGuestHelp="Mặc định theo giá niêm yết, sửa nếu đã thoả thuận khác trong tin nhắn." />
      <div className="v3b-f"><label htmlFor="cd">Điều kiện đã thống nhất <span className="v3b-opt">(không bắt buộc)</span></label>
        <textarea id="cd" rows={3} maxLength={1000} value={conditions} onChange={event => setConditions(event.target.value)} />
        <p className="v3b-help">Gửi cho công ty lữ hành trong tin nhắn "Xưởng đã giữ chỗ".</p></div>
      {error && <p className="v3b-err" role="alert">{error}</p>}
      <div className="v3b-actions">
        <Link className="v3b-btn v3b-btn--s" href={`/provider/${providerId}/bookings`}>Huỷ</Link>
        <button type="submit" className="v3b-btn v3b-btn--p" disabled={!hydrated || saving || dayBlocked || !agencies.length}>{saving ? 'Đang tạo…' : `Tạo và giữ chỗ ${HOLD_HOURS} giờ`}</button>
      </div>
    </section>
  </form>
}
