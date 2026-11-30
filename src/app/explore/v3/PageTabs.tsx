'use client'
// Section tab bar of screens 03, 04/23, 24, 30 and 33 (human review 30/11 #10, pattern mau-booking.com/1.png): not sticky,
// tabs share the content width, the chosen one (last clicked, else the URL hash, else the first) is underlined.
import React, { useEffect, useState } from 'react'
import { activeFromHash } from './page-tabs-logic'

export default function PageTabs({ items }: { items: Array<{ href: string; label: React.ReactNode }> }) {
  const [active, setActive] = useState(items[0]?.href ?? '')
  useEffect(() => {
    const sync = () => setActive(activeFromHash(window.location.hash, items))
    sync()
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <nav className="v3d-tabs" aria-label="Mục trên trang"><div className="hab-band v3d-tabs__in">
    {items.map(item => item.href === active
      ? <a key={item.href} href={item.href} className="is-active" aria-current="location" onClick={() => setActive(item.href)}>{item.label}</a>
      : <a key={item.href} href={item.href} onClick={() => setActive(item.href)}>{item.label}</a>)}
  </div></nav>
}
