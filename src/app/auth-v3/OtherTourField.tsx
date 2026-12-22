import React from 'react'
import { OTHER_TEXT_MAX, hasTourType, otherText, setOtherText } from '@/lib/auth/tour-types'

/** The box under the tour types, open only while "Khác" is chosen. */
export default function OtherTourField({ id, types, onChange, error, required }: {
  id: string; types: string[]; onChange: (types: string[]) => void; error?: string; required?: boolean
}) {
  if (!hasTourType(types, 'Other')) return null
  return <div className="av3-field">
    <label htmlFor={id}>Loại tour khác{required && <span className="av3-req" aria-hidden="true"> *</span>}</label>
    <input id={id} type="text" maxLength={OTHER_TEXT_MAX} placeholder="Ví dụ: du lịch tâm linh" value={otherText(types)} onChange={event => onChange(setOtherText(types, event.target.value))}
      className={error ? 'av3-invalid' : ''} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-note` : undefined} />
    {error && <span id={`${id}-note`} className="av3-field__err" role="alert">{error}</span>}
  </div>
}
