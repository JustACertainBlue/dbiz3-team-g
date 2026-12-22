// Mockup v3 tabs as links (the selected tab has aria-current="page"); each tab is at least 44 px high.
import Link from 'next/link'
import React from 'react'

// scroll={false} keeps the page where it is, for tabs in the middle of a page.
export default function Tabs({ label, items, scroll }: { label: string; scroll?: boolean; items: Array<{ href: string; label: React.ReactNode; active?: boolean }> }) {
  return <nav className="hab-tabs" aria-label={label}>
    {items.map(item => <Link key={item.href} href={item.href} scroll={scroll} aria-current={item.active ? 'page' : undefined} className={item.active ? 'is-active' : undefined}>{item.label}</Link>)}
  </nav>
}
