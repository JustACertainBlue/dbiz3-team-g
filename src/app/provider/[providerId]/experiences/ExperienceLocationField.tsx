// EXP070 §3 #14 (#208): Experience location address, F-PROFILE-06. Same checks as the create form
// (required text; at most 500 characters, as ExperienceCreateSchema). BR-014 / SR-003: locked while the
// Experience has an On hold or Booked booking, like price, capacity and duration (the page banner says so; design 07/12 has no badge).
import React from 'react'
import './experience-form.css'

export default function ExperienceLocationField({ value, locked, onChange }: {
  value: string
  locked: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className="v3h3-field"><span className="v3h3-lb">Địa điểm tổ chức <span className="v3x-req">*</span></span>
      <input id="experience-field-location"
        className="v3h3-in"
        type="text"
        required
        maxLength={500}
        disabled={locked}
        value={value}
        onChange={e => onChange(e.target.value)}
      />
    </label>
  )
}
