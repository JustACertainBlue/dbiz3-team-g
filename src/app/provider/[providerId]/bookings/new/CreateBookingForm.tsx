'use client'
// Screen 35 form (mockup TaoDatCho, "Tạo mới"): sections "Đoàn & trải nghiệm" and "Giá đã thống nhất".
// Booking conditions stay a snapshot of the Experience (hidden). "Điều kiện đã thống nhất" is stored on the booking (H6b) and shown on its detail;
// the price per guest defaults to the list price and "Giảm giá (%)" to the group rule of the guests, both editable;
// the server computes bookings.agreed_price_total from them (Xưởng B #3). Contact columns are written by the Agency on 06.
// Xưởng H8 (08/12): the company is searched on the server (any Approved agency); the experience is not chosen for the Provider and stays
// locked until a company is chosen; date, time, guests and the button wait for an experience (a request card brings company + experience).
import Link from 'next/link'
import { Lock, Minus, Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import React, { useMemo, useState } from 'react'
import { ruleDiscountPct } from '@/lib/booking/agreed-price'
import { dayAvailability, nextOpenDate, type DayState } from '@/lib/booking/day-availability'
import type { DiscountRule } from '@/lib/booking/group-price'
import type { DemoRow } from '@/lib/demo/types'
import type { OperatingHoursRow } from '@/lib/booking/operating-hours'
import { HOLD_CUTOFF_HOURS, holdEndsAt } from '@/lib/provider/hold-hours'
import { holdUntilText } from '@/lib/booking/edit-form-logic'
import { hanoiClock, hanoiDate } from '@/lib/time/hanoi-time'
import GuestsInput, { guestsError } from '@/app/explore/v3/GuestsInput'
import Combobox from '@/app/ui-v3/Combobox'
import Select from '@/app/ui-v3/Select'
import { useHydrated } from '@/app/auth-v3/useHydrated'
import PriceFields, { parseDiscount, previewTotal, wholePerGuest } from './PriceFields'
import LocalizedDateInput from '@/app/components/ui/LocalizedDateInput'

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
/** The company box asks the server (20 at most, by name); a failed answer is shown in the list, the form stays usable. */
async function searchAgencies(text: string) {
  const response = await fetch(`/api/bkg/agencies?q=${encodeURIComponent(text.trim())}`, { headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error('agency search failed')
  return ((await response.json()) as { data: AgencyOption[] }).data.map(row => ({ value: row.agency_id, label: row.company_name }))
}
const DAY_NOTE: Partial<Record<DayState, string>> = {
  closed: 'Xưởng nghỉ ngày này, hãy chọn ngày khác',
  past: 'Ngày này đã qua, hãy chọn ngày khác',
  full: 'Ngày này đã hết ca trống, hãy chọn ngày khác',
  soon: `Các ca còn lại của ngày này bắt đầu trong vòng ${HOLD_CUTOFF_HOURS} giờ nên không thể giữ chỗ chờ thanh toán. Hãy nhắn công ty lữ hành để thống nhất.`,
}
/** H27: "Tạo và giữ chỗ đến 14:00, Chủ nhật 20/12" with the hold the server will set; "Tạo và giữ chỗ" before a time is chosen. */
function submitLabel(nowMs: number, date: string, time: string): string {
  const start = date && /^\d{2}:\d{2}$/.test(time) ? Date.parse(`${date}T${time}:00+07:00`) : NaN
  const end = Number.isFinite(start) && nowMs ? holdEndsAt(nowMs, start) : null
  return end === null ? 'Tạo và giữ chỗ' : `Tạo và giữ chỗ đến ${holdUntilText(hanoiClock(new Date(end)), hanoiDate(new Date(end)))}`
}

// H19 C: opened from a request card or from the chat header, the company (and the experience of the request or of the chat)
// is shown read-only and cannot be changed; date, time and guests stay editable. The request note is shown for reference.
// Opened from "Lịch sử đặt chỗ" nothing is locked (unchanged). The server checks the request again (create-booking.ts).
export interface LockedFields { agency: boolean; experience: boolean }

export default function CreateBookingForm({ providerId, experiences, slots = [], availability, initialAgency, requestMessageId, sourceChatId, initial, locked, requestNote }: {
  providerId: string; experiences: ExperienceOption[]; slots?: SlotOption[]; availability?: Availability; initialAgency?: AgencyOption; requestMessageId?: string; sourceChatId?: string
  initial?: { experienceId?: string; date?: string; time?: string; guests?: string; perGuest?: string; discount?: string }
  locked?: LockedFields; requestNote?: string
}) {
  const hydrated = useHydrated()
  const router = useRouter()
  const firstExperience = experiences.find(e => e.experience_id === initial?.experienceId) // none unless a request card brought one
  const [experienceId, setExperienceId] = useState(firstExperience?.experience_id ?? '')
  const [agencyId, setAgencyId] = useState(initialAgency?.agency_id ?? '')
  const now = availability ? Date.parse(availability.nowIso) : 0
  const daySlots = (id: string) => slots.filter(slot => slot.experience_id === id).map(slot => ({ label: slot.label, start: slot.start, end: slot.end, weekdays: slot.weekdays ?? [1, 2, 3, 4, 5, 6, 7] }))
  const dayInput = (experience: ExperienceOption | undefined, guests: number) => ({
    experience: { experience_id: experience?.experience_id ?? '', max_participants: experience?.max_participants ?? 0 }, slots: daySlots(experience?.experience_id ?? ''),
    hours: availability?.hours ?? [], bookings: availability?.bookings ?? [], now, duration: experience?.duration_minutes ?? 60, guests: guests > 0 ? guests : 1,
    holdCutoffHours: HOLD_CUTOFF_HOURS, // H27: slots within 24 h cannot be held
  })
  // Default day: the nearest one with a free slot within 30 days of the chosen experience (unless the chat request card brought a date).
  const [defaultDate, setDefaultDate] = useState(() => initial?.date ?? (availability && firstExperience ? nextOpenDate(dayInput(firstExperience, Number(initial?.guests))) : ''))
  const [date, setDate] = useState(defaultDate)
  const [dateTyped, setDateTyped] = useState(!!initial?.date)
  const [time, setTime] = useState(initial?.time ?? '')
  const [groupSize, setGroupSize] = useState(initial?.guests ?? '')
  const experience = useMemo(() => experiences.find(row => row.experience_id === experienceId), [experiences, experienceId])
  const [perGuest, setPerGuest] = useState(initial?.perGuest ?? (firstExperience ? wholePerGuest(firstExperience.price_per_person) : ''))
  const [typedDiscount, setTypedDiscount] = useState<string | undefined>(initial?.discount)
  const [conditions, setConditions] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const experienceSlots = slots.filter(slot => slot.experience_id === experienceId)
  const duration = experience?.duration_minutes ?? 60
  const guests = Number(groupSize)
  // "Giảm giá (%)" follows the group rule of the guests until the Provider types a value.
  const discount = typedDiscount ?? String(ruleDiscountPct(guests, experience?.rules ?? []))
  const dayResult = availability ? dayAvailability({ ...dayInput(experience, guests), date }) : { state: 'none' as DayState, starts: [] as string[] }
  const day = { ...dayResult, soon: dayResult.soon ?? [] }
  const noOpenDay = !!availability && !!experience && !defaultDate && !date
  const dayBlocked = day.state === 'past' || day.state === 'closed' || day.state === 'full' || day.state === 'soon' || noOpenDay
  const timeOptions = availability && experienceSlots.length ? day.starts : experienceSlots.map(slot => slot.start)
  const startTime = timeOptions.includes(time) || !experienceSlots.length ? time : ''
  const selectExperience = (id: string) => {
    setExperienceId(id)
    const next = experiences.find(row => row.experience_id === id)
    if (!next) return
    setPerGuest(wholePerGuest(next.price_per_person))
    if (!dateTyped && availability) { const open = nextOpenDate(dayInput(next, guests)); setDefaultDate(open); setDate(open) }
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
          source_chat_session_id: sourceChatId || undefined, // FR-003: the chat this form was opened from
        }),
      })
      const json = await response.json() as { data?: { booking_id: string }; error?: { code: string; message: string } }
      if (!response.ok || !json.data) { setError(json.error?.message ?? 'Không tạo được đặt chỗ.'); return }
      router.push(`/provider/${providerId}/bookings/${json.data.booking_id}`)
    } catch { setError('Không kết nối được máy chủ. Thử lại.') } finally { setSaving(false) }
  }

  const chosen = !!experience
  const agencyLocked = !!locked?.agency && !!initialAgency
  const experienceLocked = !!locked?.experience && !!firstExperience
  if (!experiences.length) return <p className="v3b-card">Xưởng chưa có trải nghiệm nào đang hoạt động, nên chưa tạo được đặt chỗ.</p>

  const total = previewTotal(perGuest, guests, discount)
  const guestsMessage = guestsError(groupSize, experience?.max_participants ?? null)
  return <form className="v3b-form" method="post" onSubmit={submit} onChange={() => setError(null)} aria-label="Thông tin đặt chỗ">
    <section className="v3b-card">
      <h2 className="v3b-h2">Đoàn &amp; trải nghiệm</h2>
      <div className="v3b-row">
        {agencyLocked
          ? <div className="v3b-f"><span className="v3b-lab" id="ag-label">Công ty lữ hành</span>
            <p className="v3b-locked" data-locked="agency" aria-labelledby="ag-label" aria-readonly="true">{initialAgency!.company_name}<Lock className="m-only" aria-hidden="true" size={16} /></p></div>
          : <div className="v3b-f"><label htmlFor="ag">Công ty lữ hành <span className="v3b-req">*</span></label>
            <Combobox id="ag" options={initialAgency ? [{ value: initialAgency.agency_id, label: initialAgency.company_name }] : []} value={agencyId} onChange={setAgencyId} required loadOptions={searchAgencies}
              placeholder="Tìm công ty lữ hành" noResultsText="Không có công ty phù hợp" emptyText="Chưa có công ty lữ hành nào" errorText="Chưa tải được danh sách công ty lữ hành, thử lại" /></div>}
        {experienceLocked
          ? <div className="v3b-f"><span className="v3b-lab" id="ex-label">Trải nghiệm</span>
            <p className="v3b-locked" data-locked="experience" aria-labelledby="ex-label" aria-readonly="true">{firstExperience!.name}<Lock className="m-only" aria-hidden="true" size={16} /></p></div>
          : <div className="v3b-f"><label htmlFor="ex">Trải nghiệm <span className="v3b-req">*</span></label>
            <Select id="ex" value={experienceId} onChange={event => selectExperience(event.target.value)} required disabled={!agencyId}>
              <option value="">{agencyId ? 'Chọn trải nghiệm' : 'Chọn công ty lữ hành trước'}</option>{experiences.map(e => <option key={e.experience_id} value={e.experience_id}>{e.name}</option>)}</Select></div>}
      </div>
      <div className="v3b-row">
        <div className="v3b-f v3b-f--half"><label htmlFor="dt">Ngày <span className="v3b-req">*</span></label>
          <LocalizedDateInput id="dt" value={date} min={availability ? availability.nowIso.slice(0, 10) : undefined} onChange={nextDate => { setDate(nextDate); setDateTyped(true) }} required disabled={!chosen} />
          {DAY_NOTE[day.state] && <p className="v3b-note v3b-note--err" role="alert">{DAY_NOTE[day.state]}</p>}
          {noOpenDay && <p className="v3b-note v3b-note--err" role="alert">Không còn ngày trống trong 30 ngày tới, hãy chọn ngày khác</p>}
          {day.state === 'open' && <p className="v3b-note v3b-note--ok">✓ Ngày này xưởng còn trống</p>}</div>
        <div className="v3b-f v3b-f--half"><label htmlFor="tm">Giờ bắt đầu <span className="v3b-req">*</span></label>
          {experienceSlots.length
            ? <Select id="tm" value={startTime} onChange={event => setTime(event.target.value)} required disabled={!chosen || (!!availability && day.state !== 'open')}><option value="">Chọn giờ</option>{[...timeOptions, ...day.soon].sort().map(start => day.soon.includes(start)
              ? <option key={start} value={start} disabled>{start} (còn dưới {HOLD_CUTOFF_HOURS} giờ)</option>
              : <option key={start} value={start}>{start}</option>)}</Select>
            : <input id="tm" type="time" value={time} onChange={event => setTime(event.target.value)} required disabled={!chosen} />}
          {day.state === 'open' && day.soon.length > 0 && <p className="v3b-help">Ca ghi “còn dưới {HOLD_CUTOFF_HOURS} giờ” không thể giữ chỗ chờ thanh toán.</p>}
          {startTime && <p className="v3b-help">Kết thúc {addMinutes(startTime, duration)} ({duration} phút).</p>}</div>
        <div className="v3b-f v3b-f--gs"><label htmlFor="gs">Số khách <span className="v3b-req">*</span></label>
          <button type="button" className="v3b-step v3b-step--less m-only" aria-label="Bớt một khách" disabled={!chosen || guests <= 1} onClick={() => setGroupSize(String(guests - 1))}><Minus aria-hidden="true" size={18} /></button>
          <GuestsInput id="gs" value={groupSize} max={experience?.max_participants ?? null} onChange={setGroupSize} disabled={!chosen} />
          <button type="button" className="v3b-step v3b-step--more m-only" aria-label="Thêm một khách" disabled={!chosen || guests >= (experience?.max_participants ?? 0)} onClick={() => setGroupSize(String(guests + 1))}><Plus aria-hidden="true" size={18} /></button>
          {chosen && !guestsMessage && <p className="v3b-help">Tối đa {experience?.max_participants} khách/ca.</p>}</div>
      </div>
      {requestNote && <div className="v3b-f"><span className="v3b-lab">Ghi chú của yêu cầu</span>
        <p className="v3b-request-note" data-testid="request-note">{requestNote}</p>
        <p className="v3b-help">Để tham khảo; ghi chú này được chép vào đặt chỗ.</p></div>}
    </section>
    <section className="v3b-card">
      <h2 className="v3b-h2">Giá đã thống nhất</h2>
      <PriceFields perGuest={perGuest} onPerGuest={setPerGuest} discount={discount} onDiscount={setTypedDiscount} guests={guests} listPrice={experience?.price_per_person ?? 0} rules={experience?.rules ?? []}
        perGuestHelp="Mặc định theo giá niêm yết, có thể sửa." />
      <div className="v3b-f"><label htmlFor="cd">Điều kiện đã thống nhất <span className="v3b-opt">(không bắt buộc)</span></label>
        <textarea id="cd" rows={3} maxLength={1000} value={conditions} onChange={event => setConditions(event.target.value)} />
        <p className="v3b-help">Công ty lữ hành thấy nội dung này ở chi tiết đặt chỗ.</p></div>
      {error && <p className="v3b-err" role="alert">{error}</p>}
      <div className="v3b-actions">
        <p className="v3b-sum m-only">Tổng<b>{total === null ? '—' : `${total.toLocaleString('vi-VN')} ₫`}</b></p>
        <Link className="v3b-btn v3b-btn--s" href={`/provider/${providerId}/bookings`}>Huỷ</Link>
        <button type="submit" className="v3b-btn v3b-btn--p" disabled={!hydrated || saving || dayBlocked || !chosen}>{saving ? 'Đang tạo…' : submitLabel(hydrated ? Date.now() : now, date, experienceSlots.length ? startTime : time)}</button>
      </div>
    </section>
  </form>
}
