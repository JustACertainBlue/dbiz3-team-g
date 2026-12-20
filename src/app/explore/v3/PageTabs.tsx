'use client'
// Section tab bar of screens 03, 04/23, 24, 30 and 33 (human review 30/11 #10, pattern mau-booking.com/1.png):
// tabs share the content width and the chosen section is underlined. Agency experience details keep this bar below the nav.
import React, { useEffect, useState } from 'react'
import { activeFromHash } from './page-tabs-logic'

export default function PageTabs({ items, stickyAgency = false }: { items: Array<{ href: string; label: React.ReactNode }>; stickyAgency?: boolean }) {
  const [active, setActive] = useState(items[0]?.href ?? '')
  useEffect(() => {
    const syncHash = () => setActive(activeFromHash(window.location.hash, items))
    const syncScroll = () => {
      const tabs = document.querySelector<HTMLElement>('.v3d-tabs--agency')
      if (!tabs) return
      const nav = document.querySelector<HTMLElement>('.hab-nav')
      const navHeight = nav && !nav.classList.contains('hab-nav--hidden') ? nav.getBoundingClientRect().height : 0
      const boundary = navHeight + tabs.getBoundingClientRect().height + 24
      let current = items[0]?.href ?? ''
      for (const item of items) {
        const section = document.getElementById(item.href.slice(1))
        if (section && section.getBoundingClientRect().top <= boundary) current = item.href
      }
      setActive(current)
    }
    syncHash()
    if (stickyAgency) syncScroll()
    window.addEventListener('hashchange', syncHash)
    if (stickyAgency) {
      window.addEventListener('scroll', syncScroll, { passive: true })
      window.addEventListener('resize', syncScroll)
    }
    return () => {
      window.removeEventListener('hashchange', syncHash)
      if (stickyAgency) {
        window.removeEventListener('scroll', syncScroll)
        window.removeEventListener('resize', syncScroll)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <nav className={`v3d-tabs${stickyAgency ? ' v3d-tabs--agency' : ''}`} aria-label="Mục trên trang"><div className="hab-band v3d-tabs__in">
    {items.map(item => item.href === active
      ? <a key={item.href} href={item.href} className="is-active" aria-current="location" onClick={() => setActive(item.href)}>{item.label}</a>
      : <a key={item.href} href={item.href} onClick={() => setActive(item.href)}>{item.label}</a>)}
  </div></nav>
}
