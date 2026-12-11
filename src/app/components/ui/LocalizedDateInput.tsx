'use client'

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'

export const DATE_INPUT_FORMAT_ERROR = 'Nhập ngày theo định dạng dd/mm/yyyy.'

export function parseLocalizedDate(value: string): string {
  const trimmed = value.trim()
  const match = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? trimmed
    : match ? `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}` : ''
  if (!iso) return ''
  const [year, month, day] = iso.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? iso : ''
}

export function formatLocalizedDate(value: string): string {
  const iso = parseLocalizedDate(value)
  return iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : ''
}

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange'> & {
  value?: string
  defaultValue?: string
  onChange?: (isoDate: string, displayValue: string) => void
}

const LocalizedDateInput = forwardRef<HTMLInputElement, Props>(function LocalizedDateInput({
  id, name, value, defaultValue = '', onChange, min, max, className, disabled, required, ...props
}, forwardedRef) {
  const initialValue = value ?? defaultValue
  const [displayValue, setDisplayValue] = useState(() => formatLocalizedDate(initialValue))
  const displayRef = useRef<HTMLInputElement>(null)
  const pickerRef = useRef<HTMLInputElement>(null)
  const lastEmittedValue = useRef(initialValue)
  const parsedValue = parseLocalizedDate(displayValue)
  const serializedValue = value === undefined ? parsedValue : value
  const minDate = typeof min === 'string' ? min : ''
  const maxDate = typeof max === 'string' ? max : ''
  const validationError = displayValue && !parsedValue
    ? DATE_INPUT_FORMAT_ERROR
    : parsedValue && minDate && parsedValue < minDate
      ? `Ngày phải từ ${formatLocalizedDate(minDate)} trở đi.`
      : parsedValue && maxDate && parsedValue > maxDate
        ? `Ngày phải đến ${formatLocalizedDate(maxDate)} trở về trước.`
        : ''

  useImperativeHandle(forwardedRef, () => displayRef.current as HTMLInputElement)

  useEffect(() => {
    if (value === undefined || value === lastEmittedValue.current) return
    setDisplayValue(formatLocalizedDate(value))
    lastEmittedValue.current = value
  }, [value])

  useEffect(() => {
    displayRef.current?.setCustomValidity(validationError)
  }, [validationError])

  function updateDisplay(nextDisplay: string, nextIso: string) {
    setDisplayValue(nextDisplay)
    lastEmittedValue.current = nextIso
    onChange?.(nextIso, nextDisplay)
  }

  function openPicker() {
    const picker = pickerRef.current
    if (!picker || disabled) return
    if (typeof picker.showPicker === 'function') picker.showPicker()
    else { picker.focus(); picker.click() }
  }

  return <span className="hab-date-input">
    <input
      {...props}
      ref={displayRef}
      id={id}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder="dd/mm/yyyy"
      className={`hab-date-input__display${className ? ` ${className}` : ''}`}
      value={displayValue}
      disabled={disabled}
      required={required}
      aria-invalid={validationError ? true : props['aria-invalid']}
      data-date-display=""
      data-date-error={validationError}
      onChange={event => {
        const raw = event.target.value
        const parsed = parseLocalizedDate(raw)
        updateDisplay(parsed ? formatLocalizedDate(parsed) : raw, parsed)
      }}
    />
    <input
      ref={pickerRef}
      className="hab-date-input__native"
      type="date"
      value={serializedValue}
      min={min}
      max={max}
      disabled={disabled}
      tabIndex={-1}
      aria-hidden="true"
      onChange={event => updateDisplay(formatLocalizedDate(event.target.value), event.target.value)}
    />
    <button className="hab-date-input__button" type="button" aria-label="Mở lịch" onClick={openPicker} disabled={disabled}>
      <CalendarDays aria-hidden="true" size={18} />
    </button>
    {name && <input type="hidden" name={name} value={serializedValue} data-date-value="" />}
  </span>
})

export default LocalizedDateInput
