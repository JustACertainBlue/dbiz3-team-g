'use client'
import React, { useEffect, useRef } from 'react'
import './leave-dialog.css'

// In-page confirmation box (H8): shown when the user leaves a form with unsaved changes. "Ở lại" has the focus.
export default function LeaveDialog({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  const stay = useRef<HTMLButtonElement>(null)
  const leave = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    stay.current?.focus()
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onStay() }
      if (event.key === 'Tab') { // two buttons: keep the focus inside the box
        event.preventDefault()
        ;(document.activeElement === stay.current ? leave.current : stay.current)?.focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [onStay])
  return <div className="v3x-leave" onMouseDown={event => { if (event.target === event.currentTarget) onStay() }}>
    <div className="v3x-leave__box" role="alertdialog" aria-modal="true" aria-labelledby="v3x-leave-title" aria-describedby="v3x-leave-text">
      <h2 id="v3x-leave-title" className="v3x-leave__title">Rời trang khi chưa lưu?</h2>
      <p id="v3x-leave-text" className="v3x-leave__text">Các thay đổi chưa lưu sẽ mất.</p>
      <div className="v3x-leave__actions">
        <button ref={stay} type="button" className="v3x-leave__btn v3x-leave__btn--main" onClick={onStay}>Ở lại</button>
        <button ref={leave} type="button" className="v3x-leave__btn" onClick={onLeave}>Rời trang</button>
      </div>
    </div>
  </div>
}
