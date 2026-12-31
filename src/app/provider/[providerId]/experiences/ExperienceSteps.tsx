'use client'
// Phones: the experience form is filled in one step at a time. All sections stay in the page (one form, one save); mobile-app.css hides the
// ones of other steps, and everything here is hidden from 768 px.
import React, { useCallback, useEffect, useRef, useState } from 'react'

export const EXPERIENCE_STEPS = ['Thông tin chung', 'Ảnh', 'Điểm nổi bật', 'Giới thiệu', 'Giá và ca', 'Bao gồm', 'Chính sách và câu hỏi'] as const
const LAST = EXPERIENCE_STEPS.length

export function StepProgress({ step, canSave, disabled }: { step: number; canSave: boolean; disabled: boolean }) {
  return <div className="m-steps m-only">
    <div className="m-steps__row"><p role="status"><b>{EXPERIENCE_STEPS[step - 1]}</b><span>Bước {step} trên {LAST}</span></p>
      {canSave && step < LAST && <button type="submit" className="m-smallbtn" disabled={disabled}>Lưu</button>}</div>
    <div className="m-steps__track" aria-hidden="true"><i style={{ width: `${(step / LAST) * 100}%` }} /></div>
  </div>
}

export function StepButtons({ step, onBack, onNext }: { step: number; onBack: () => void; onNext: () => void }) {
  return <>
    {step > 1 && <button type="button" className="v3h3-btn m-only m-steps__back" onClick={onBack}>Quay lại</button>}
    {step < LAST && <button type="button" className="v3h3-btn v3h3-btn--main m-only m-steps__next" onClick={onNext}>Tiếp tục</button>}
  </>
}

/** Step 1–7 of a field: its place among the sections of .v3h3-form (the questions belong to the last step). */
function stepOf(field: Element): number {
  let section: Element | null = field
  while (section && !section.parentElement?.classList.contains('v3h3-form')) section = section.parentElement
  return section ? Math.min(LAST, Array.from(section.parentElement!.children).indexOf(section) + 1) : 1
}

export default function useExperienceSteps() {
  const form = useRef<HTMLFormElement>(null)
  const [step, setStep] = useState(1)
  const current = useRef(1)
  const show = useCallback((next: number) => {
    if (current.current === next) return
    current.current = next
    setStep(next)
    if (window.matchMedia('(max-width: 767px)').matches) window.scrollTo(0, 0)
  }, [])
  // The browser cannot point at a required field of a hidden step: open its step first, then let it show its message.
  const listening = useRef<HTMLFormElement | null>(null)
  useEffect(() => {
    const element = form.current
    if (!element || listening.current === element) return
    listening.current = element
    element.addEventListener('invalid', event => {
      const field = event.target as HTMLInputElement
      if (field.getClientRects().length > 0) return
      event.preventDefault()
      if (element.querySelector(':invalid:not(fieldset)') !== field) return
      show(stepOf(field))
      setTimeout(() => field.reportValidity(), 60)
    }, true)
  })
  const next = () => {
    const fields = Array.from(form.current?.querySelectorAll<HTMLInputElement>('.v3h3-form input, .v3h3-form textarea, .v3h3-form select') ?? [])
    const wrong = fields.find(field => stepOf(field) === current.current && !field.checkValidity())
    if (wrong) wrong.reportValidity()
    else show(Math.min(LAST, current.current + 1))
  }
  return { form, step, show, next, back: () => show(Math.max(1, current.current - 1)) }
}
