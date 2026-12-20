// EXP070 §3 #14 (#208): Experience location address, F-PROFILE-06. Same checks as the create form
// (required text; at most 500 characters, as ExperienceCreateSchema). No field lock since H17 (deviation row 52 on BR-014 / SR-003):
// each Booking keeps its own address in conditions_snapshot.
import React from 'react'
import './experience-form.css'

export default function ExperienceLocationField({ value, onChange }: {
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="v3h3-field"><span className="v3h3-lb">Địa điểm tổ chức <span className="v3x-req">*</span></span>
      <input id="experience-field-location"
        className="v3h3-in"
        type="text"
        required
        maxLength={500}
        value={value}
        onChange={e => onChange(e.target.value)}
      />
    </label>
  )
}
