'use client'
// Shared client date input and form submit guard for SearchBar and ExperienceDetailBody (Guest + Agency).
import React, { useEffect, useRef, useState } from 'react'
import { localTodayYmd, PAST_DATE_ERROR, validateFutureDate } from '@/lib/explore/date'
import { DATE_INPUT_INCOMPLETE_ERROR, SegmentedDateInput } from '@/app/components/ui/LocalizedDateInput'
import './guests-v3.css'

const INVALID_EVENT = 'hab:date-invalid'

/** Form wrapper that blocks search submission when the date field holds a past date (or invalid guests count). */
export function DateSearchForm({ onSubmit, ...props }: React.FormHTMLAttributes<HTMLFormElement>) {
  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    const form = event.currentTarget
    const dateField = form.querySelector<HTMLElement>('[data-date-display]')
    const dateInput = dateField?.querySelector<HTMLInputElement>('[data-date-part="day"]')
    const dateValue = form.querySelector<HTMLInputElement>('input[data-date-value]')?.value || ''
    if (dateField && dateField.dataset.dateEmpty !== 'true') {
      const error = dateValue
        ? validateFutureDate(dateValue, localTodayYmd()).error
        : dateField.dataset.dateError || DATE_INPUT_INCOMPLETE_ERROR
      if (error) {
        event.preventDefault()
        dateField.dispatchEvent(new CustomEvent(INVALID_EVENT, { bubbles: false, detail: { error } }))
        dateInput?.focus()
        return
      }
    }
    const numberInput = form.querySelector<HTMLInputElement>('input[type="number"]')
    if (numberInput && !numberInput.validity.valid) {
      event.preventDefault()
      numberInput.focus()
      return
    }
    onSubmit?.(event)
  }
  return <form method="get" action="/explore/search" {...props} noValidate onSubmit={handleSubmit} />
}

/** Date segment sharing local min=today, red border, inline error, and URL cleanup for Guest & Agency. */
export function DateField({
  id,
  name = 'date',
  label,
  icon,
  defaultValue = '',
  initialError = '',
  today: initialToday,
}: {
  id: string
  name?: string
  label: string
  icon?: React.ReactNode
  defaultValue?: string
  initialError?: string
  today?: string
}) {
  const initialRef = validateFutureDate(defaultValue, initialToday || localTodayYmd())
  const [today, setToday] = useState(() => initialToday || localTodayYmd())
  const [validDate, setValidDate] = useState(() => initialRef.validDate)
  const [error, setError] = useState(() => initialError || initialRef.error)
  const inputRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const localToday = localTodayYmd()
    setToday(localToday)
    const dateField = inputRef.current
    if (!dateField) return

    const defaultCheck = validateFutureDate(defaultValue, localToday)
    let nextValid = defaultCheck.validDate
    let nextError = initialError || defaultCheck.error

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search)
      const urlDate = params.get(name)
      if (urlDate) {
        const urlCheck = validateFutureDate(urlDate, localToday)
        if (urlCheck.error) {
          nextValid = ''
          nextError = urlCheck.error
          params.delete(name)
          const query = params.toString()
          const cleaned = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
          window.history.replaceState(null, '', cleaned)
        }
      }
    }

    setValidDate(nextValid)
    setError(nextError)

    const onInvalid = (event: Event) => {
      const detail = (event as CustomEvent<{ error?: string }>).detail
      setError(detail?.error || PAST_DATE_ERROR)
    }
    dateField.addEventListener(INVALID_EVENT, onInvalid)
    return () => dateField.removeEventListener(INVALID_EVENT, onInvalid)
  }, [name, defaultValue, initialError])

  function handleChange(isoDate: string) {
    const currentToday = localTodayYmd()
    setToday(currentToday)
    setValidDate(isoDate)
    setError('')
  }

  function handleBlur(isoDate: string) {
    if (!isoDate) return
    setError(validateFutureDate(isoDate, localTodayYmd()).error)
  }

  return <label className={`v3-seg${error ? ' v3-seg--err' : ''}`}>
    {icon}
    <span className="v3-sv">
      <span className="v3-sl">{label}</span>
      <SegmentedDateInput
        ref={inputRef}
        id={id}
        name={name}
        value={validDate}
        min={today}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        onChange={handleChange}
        onDateBlur={handleBlur}
      />
      {error && <span id={`${id}-err`} role="alert" className="v3-gerr">{error}</span>}
    </span>
  </label>
}
