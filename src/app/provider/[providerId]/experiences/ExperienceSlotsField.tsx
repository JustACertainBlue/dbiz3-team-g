'use client'
import React from 'react'
import { slotEnd, slotLabelFor, slotProblem } from '@/lib/prf/slot-times'
import { PlusIcon, TrashIcon } from './ExperienceIcons'

// Screen 32 "Các ca trong ngày" (Xưởng E2): the workshop picks only the start of each slot. Name and end follow from the start and
// "Thời lượng mỗi ca"; the server derives the same and also checks the operating hours (src/lib/prf/experience-slots.ts).
export type SlotLine = { label: string; start: string; end: string; weekdays: number[]; locked_bookings?: number }

interface Props { slots: SlotLine[]; onChange: (next: SlotLine[]) => void; duration: number; mode: 'create' | 'edit'; disabled?: boolean }

export default function ExperienceSlotsField({ slots, onChange, duration, mode, disabled }: Props) {
  const filled = slots.map(slot => slot.start).filter(Boolean)
  const problem = duration > 0 ? slotProblem(filled, duration) : null
  const set = (index: number, start: string) => onChange(slots.map((slot, at) => (at === index ? { ...slot, start } : slot)))
  return <div className="prf-field-group pv3-slotsfield" role="group" aria-labelledby="slots-title">
    <span className="prf-label" id="slots-title">Các ca trong ngày *</span>
    <span className="prf-field-helper">Chọn giờ bắt đầu; giờ kết thúc tính theo “Thời lượng mỗi ca”. Công ty lữ hành chỉ đặt được vào các ca này.</span>
    {slots.length === 0
      ? <p className="pv3-slots__empty" role="status">{mode === 'create' ? 'Thêm ít nhất một ca để lưu trải nghiệm.' : 'Trải nghiệm chưa có ca nào, công ty lữ hành chưa gửi được yêu cầu đặt chỗ.'}</p>
      : <ul className="pv3-slots pv3-slots--edit">{slots.map((slot, index) => {
        const locked = (slot.locked_bookings ?? 0) > 0
        const reason = locked ? `Ca đang có ${slot.locked_bookings} đoàn, không đổi được` : ''
        const valid = /^\d{2}:\d{2}$/.test(slot.start)
        return <li key={index}>
          <input className="prf-input pv3-slots__time" type="time" step={300} value={slot.start} onChange={event => set(index, event.target.value)} disabled={locked || disabled} aria-label={`Giờ bắt đầu ca ${index + 1}`} />
          <span className="pv3-slots__name"><b>{valid ? slotLabelFor(slot.start) : 'Ca mới'}</b>
            <span>{valid && duration > 0 ? `${slot.start} – ${slotEnd(slot.start, duration)}` : 'Chọn giờ bắt đầu'}</span></span>
          {locked ? <span className="pv3-slots__note">{reason}</span> : null}
          <button type="button" className="pv3-iconbtn pv3-iconbtn--danger" aria-label={`Xoá ca ${slot.start || index + 1}`} aria-disabled={locked || disabled ? 'true' : undefined}
            title={reason || `Xoá ca ${slot.start || index + 1}`} onClick={() => { if (!locked && !disabled) onChange(slots.filter((_, at) => at !== index)) }}><TrashIcon /></button>
        </li>
      })}</ul>}
    {problem ? <p className="pv3-slots__err" role="alert">{problem}</p> : null}
    <button type="button" className="pv3-addbtn" disabled={disabled} onClick={() => onChange([...slots, { label: '', start: '', end: '', weekdays: [] }])}><PlusIcon />Thêm ca</button>
  </div>
}
