// The other side's phone number with "Gọi" beside it (jade, 31/12: the number is shown first; no number, no button).
// Phones only, hidden from 768 px by mobile-app.css.
import React from 'react'
import { Phone } from 'lucide-react'

export default function PhoneRow({ title, name = '', phone }: { title: string; name?: string; phone: string | null | undefined }) {
  const number = phone?.trim()
  if (!number) return null
  return <section className="m-card m-phone m-only" aria-label={`Liên hệ ${title.toLowerCase()}`}>
    <h2 className="m-card__t">{title}</h2>
    {name && <p className="m-phone__name">{name}</p>}
    <div className="m-phone__row"><span className="m-phone__label">Điện thoại</span><b>{number}</b>
      <a href={`tel:${number.replace(/[^\d+]/g, '')}`} className="m-smallbtn"><Phone aria-hidden="true" size={17} />Gọi</a></div>
  </section>
}
