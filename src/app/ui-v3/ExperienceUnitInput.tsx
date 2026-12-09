'use client'
import React from 'react'
import { formatThousands, parseWholeNumber } from '@/lib/prf/number-format'
import './unit-input.css'

// Shared since Xưởng H8 (was in the experience form, H3): used by the experience form and by the booking price. A number box with its unit inside ("200.000 ₫", "90 phút", "14 khách"): a text box with a numeric keypad; only the digits count.
export default function ExperienceUnitInput({ id, value, unit, disabled, placeholder, onValue }: { id: string; value: number; unit: string; disabled?: boolean; placeholder?: string; onValue: (value: number) => void }) {
  return <span className="v3h3-unit">
    <input id={id} className="v3h3-in" type="text" inputMode="numeric" autoComplete="off" required disabled={disabled} placeholder={placeholder} value={formatThousands(value)}
      onChange={event => onValue(parseWholeNumber(event.target.value))} />
    <span className="v3h3-unit__sfx" aria-hidden="true">{unit}</span>
  </span>
}
