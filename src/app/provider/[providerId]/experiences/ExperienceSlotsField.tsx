'use client'
import React from 'react'
import AddButton from '@/app/ui-v3/AddButton'
import RemoveButton from '@/app/ui-v3/RemoveButton'
import { slotEnd, slotLabelFor, slotProblem } from '@/lib/prf/slot-times'
import './experience-form.css'

// Screen 32 "Các ca trong ngày" (Xưởng E2, design 07/12): the workshop picks only the start of each slot. Name and end follow from the start and
// "Thời lượng mỗi ca"; the server derives the same and also checks the operating hours (src/lib/prf/experience-slots.ts).
// A slot that has bookings stays: its time input is off and its ✕ says why in the tooltip.
export type SlotLine = { label: string; start: string; end: string; weekdays: number[]; locked_bookings?: number }

interface Props { slots: SlotLine[]; onChange: (next: SlotLine[]) => void; duration: number; mode: 'create' | 'edit'; disabled?: boolean }

export default function ExperienceSlotsField({ slots, onChange, duration, mode, disabled }: Props) {
  const filled = slots.map(slot => slot.start).filter(Boolean)
  const problem = duration > 0 ? slotProblem(filled, duration) : null
  const set = (index: number, start: string) => onChange(slots.map((slot, at) => (at === index ? { ...slot, start } : slot)))
  return <div className="v3h3-sub" role="group" aria-labelledby="slots-title">
    <div className="v3h3-lb v3h3-lb--head"><span id="slots-title">Các ca trong ngày <span className="v3x-req">*</span></span>
      <span style={{ marginLeft: 'auto' }}><AddButton disabled={disabled} onClick={() => onChange([...slots, { label: '', start: '', end: '', weekdays: [] }])}>Thêm ca</AddButton></span></div>
    {slots.length === 0
      ? <p className="v3h3-slots__empty" role="status">{mode === 'create' ? 'Thêm ít nhất một ca để lưu trải nghiệm.' : 'Trải nghiệm chưa có ca nào, công ty lữ hành chưa gửi được yêu cầu đặt chỗ.'}</p>
      : slots.map((slot, index) => {
        const locked = (slot.locked_bookings ?? 0) > 0
        const reason = locked ? `Ca ${slot.start} đang có ${slot.locked_bookings} đoàn, không đổi được` : ''
        const valid = /^\d{2}:\d{2}$/.test(slot.start)
        return <div className="v3h3-slot" key={index}>
          <input className="v3h3-num" type="time" step={300} aria-label="Giờ bắt đầu" value={slot.start} onChange={event => set(index, event.target.value)} disabled={locked || disabled} />
          <span className="v3h3-slot__name"><b>{valid ? slotLabelFor(slot.start) : 'Ca mới'}</b>
            <span>{valid && duration > 0 ? `${slot.start} – ${slotEnd(slot.start, duration)}` : ''}</span></span>
          <RemoveButton label="Xoá ca" tooltip={reason || undefined} aria-disabled={locked || disabled ? 'true' : undefined}
            onClick={() => { if (!locked && !disabled) onChange(slots.filter((_, at) => at !== index)) }} />
        </div>
      })}
    {problem ? <p className="v3h3-slots__err" role="alert">{problem}</p> : null}
  </div>
}
