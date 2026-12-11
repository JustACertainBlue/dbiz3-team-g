'use client'

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'

export const DATE_INPUT_FORMAT_ERROR = 'Nhập ngày theo định dạng dd/mm/yyyy.'
export const DATE_INPUT_INCOMPLETE_ERROR = 'Vui lòng nhập ngày, tháng và năm hợp lệ.'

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

type SegmentedProps = Omit<Props, 'onChange'> & {
  onChange?: (isoDate: string, displayValue: string) => void
}

function dateParts(value: string): [string, string, string] {
  const iso = parseLocalizedDate(value)
  return iso ? [iso.slice(8, 10), iso.slice(5, 7), iso.slice(0, 4)] : ['', '', '']
}

export const SegmentedDateInput = forwardRef<HTMLSpanElement, SegmentedProps>(function SegmentedDateInput({
  id, name, value, defaultValue = '', onChange, min, max, className, disabled, required, ...props
}, forwardedRef) {
  const initialValue = value ?? defaultValue
  const [parts, setParts] = useState<[string, string, string]>(() => dateParts(initialValue))
  const segmentRefs = useRef<Array<HTMLInputElement | null>>([])
  const pickerRef = useRef<HTMLInputElement>(null)
  const lastEmittedValue = useRef(initialValue)
  const completeValue = parts.every(Boolean) ? parseLocalizedDate(`${parts[0]}/${parts[1]}/${parts[2]}`) : ''
  const serializedValue = value === undefined ? completeValue : value
  const minDate = typeof min === 'string' ? min : ''
  const maxDate = typeof max === 'string' ? max : ''
  const validationError = parts.some(Boolean) && !completeValue
    ? DATE_INPUT_INCOMPLETE_ERROR
    : completeValue && minDate && completeValue < minDate
      ? `Ngày phải từ ${formatLocalizedDate(minDate)} trở đi.`
      : completeValue && maxDate && completeValue > maxDate
        ? `Ngày phải đến ${formatLocalizedDate(maxDate)} trở về trước.`
        : ''

  useEffect(() => {
    if (value === undefined || value === lastEmittedValue.current) return
    setParts(dateParts(value))
    lastEmittedValue.current = value
  }, [value])

  useEffect(() => {
    segmentRefs.current[0]?.setCustomValidity(validationError)
  }, [validationError])

  function emit(nextParts: [string, string, string]) {
    setParts(nextParts)
    const iso = nextParts.every(Boolean) ? parseLocalizedDate(`${nextParts[0]}/${nextParts[1]}/${nextParts[2]}`) : ''
    lastEmittedValue.current = iso
    onChange?.(iso, nextParts.join('/'))
  }

  function openPicker() {
    const picker = pickerRef.current
    if (!picker || disabled) return
    if (typeof picker.showPicker === 'function') picker.showPicker()
    else { picker.focus(); picker.click() }
  }

  const labels = ['Ngày', 'Tháng', 'Năm']
  const placeholders = ['dd', 'mm', 'yyyy']
  const lengths = [2, 2, 4]

  return <span
    ref={forwardedRef}
    className="hab-date-input"
    tabIndex={-1}
    data-date-display=""
    data-date-error={validationError}
    data-date-empty={parts.every(part => !part)}
    aria-invalid={validationError ? true : props['aria-invalid']}
    aria-describedby={props['aria-describedby']}
  >
    <span className={`hab-date-input__display${className ? ` ${className}` : ''}`}>
      {parts.map((part, index) => <React.Fragment key={labels[index]}>
        {index > 0 && <span className="hab-date-input__separator" aria-hidden="true">/</span>}
        <input
          {...(index === 0 ? { id } : {})}
          ref={element => { segmentRefs.current[index] = element }}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={lengths[index]}
          placeholder={placeholders[index]}
          aria-label={labels[index]}
          className="hab-date-input__segment"
          value={part}
          disabled={disabled}
          required={required}
          data-date-part={labels[index].toLowerCase()}
          onChange={event => {
            const digits = event.target.value.replace(/\D/g, '').slice(0, lengths[index])
            const nextParts = [...parts] as [string, string, string]
            nextParts[index] = digits
            emit(nextParts)
            if (digits.length === lengths[index] && index < 2) segmentRefs.current[index + 1]?.focus()
          }}
          onBlur={() => {
            if (index < 2 && part.length === 1) {
              const nextParts = [...parts] as [string, string, string]
              nextParts[index] = part.padStart(2, '0')
              emit(nextParts)
            }
          }}
          onKeyDown={event => {
            if (event.key === 'ArrowLeft' && event.currentTarget.selectionStart === 0 && index > 0) segmentRefs.current[index - 1]?.focus()
            if (event.key === 'ArrowRight' && event.currentTarget.selectionEnd === part.length && index < 2) segmentRefs.current[index + 1]?.focus()
            if (event.key === 'Backspace' && !part && index > 0) segmentRefs.current[index - 1]?.focus()
          }}
        />
      </React.Fragment>)}
    </span>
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
      onChange={event => {
        const nextDate = event.target.value
        emit(dateParts(nextDate))
      }}
    />
    <button className="hab-date-input__button" type="button" aria-label="Mở lịch" onClick={openPicker} disabled={disabled}>
      <CalendarDays aria-hidden="true" size={18} />
    </button>
    {name && <input type="hidden" name={name} value={serializedValue} data-date-value="" />}
  </span>
})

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
