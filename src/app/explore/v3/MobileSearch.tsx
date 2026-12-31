'use client'

// Results page on phones (approved mobile mockup, 01/01): a green bar with back and one line that says what was searched;
// a tap opens the search form under it. From 768 px the bar is hidden and the form shows as before (mobile-app.css).
import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Search } from 'lucide-react'

export default function MobileSearch({ summary, back, children }: { summary: string; back: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  useEffect(() => { setOpen(false) }, [summary]) // a new search closes the form
  return <div className={`m-search${open ? ' is-open' : ''}`}>
    <div className="m-search__bar m-only">
      <Link href={back} className="m-top__btn m-top__back" aria-label="Quay lại"><ArrowLeft aria-hidden="true" size={22} /></Link>
      <button type="button" className="m-search__line" aria-expanded={open} aria-label={`Sửa tìm kiếm: ${summary}`} onClick={() => setOpen(value => !value)}><Search aria-hidden="true" size={18} /><span>{summary}</span></button>
    </div>
    <div className="m-search__form">{children}</div>
  </div>
}
