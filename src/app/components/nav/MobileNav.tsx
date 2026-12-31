'use client'

// Phone frame of the approved mobile mockup (01/01): a green top bar (title, back, actions) that stays, and bottom tabs that
// slide away while scrolling down and come back when scrolling up, at the top, or when a tab gets focus.
// Hidden from 768 px by mobile-app.css, where the shared header is used as before.
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, CalendarDays, ClipboardList, FileCheck2, Hammer, House, List, LogIn, MapPin, MessageSquare, Plus, Route, Search, User, type LucideIcon } from 'lucide-react'
import ChatOpenButton from '@/app/messages/ChatOpenButton'
import type { SessionContext } from '@/lib/auth/session'
import { nextNavScroll, type HeaderAccount } from '../header/AppHeader'
import { headerVariant, initials } from './nav-model'
import { activeTab, mobilePage, mobileTabs, type MobilePage, type TabIcon } from './mobile-nav'

const ICONS: Record<TabIcon, LucideIcon> = {
  explore: Search, bookings: ClipboardList, ai: Route, messages: MessageSquare, account: User, home: House,
  experiences: Hammer, villages: MapPin, login: LogIn, review: FileCheck2,
}

export function MobileTopBar({ page, pathname, account, admin, query = '', searchOpen: startOpen = false }: {
  page: MobilePage; pathname: string; account: HeaderAccount; admin: boolean; query?: string; /** test seam */ searchOpen?: boolean
}) {
  const [searchOpen, setSearchOpen] = useState(startOpen || Boolean(query))
  useEffect(() => { setSearchOpen(Boolean(query)) }, [pathname, query])
  const has = (action: string) => Boolean(page.actions?.includes(action as never))
  const bookings = page.searchPath ?? ''
  const schedule = bookings.replace(/\/bookings$/, '/schedule')
  return <div className={`m-top${admin ? ' m-top--admin' : ''}`} data-mobile-top>
    <div className="m-top__row">
      {page.back && <Link href={page.back} className="m-top__btn m-top__back" aria-label="Quay lại"><ArrowLeft aria-hidden="true" size={22} /></Link>}
      <p className={`m-top__title${page.back ? ' m-top__title--sub' : ''}`}>{page.top === 'brand' ? 'Hanoi Artisan Bridge' : page.greet && account.full_name ? `Chào ${account.full_name}` : page.title}</p>
      {has('search') && <button type="button" className="m-top__btn" aria-label="Tìm đặt chỗ" aria-expanded={searchOpen} onClick={() => setSearchOpen(open => !open)}><Search aria-hidden="true" size={22} /></button>}
      {has('list') && <Link href={bookings} className="m-top__btn" aria-label="Danh sách đặt chỗ" aria-current={pathname === bookings ? 'page' : undefined}><List aria-hidden="true" size={22} /></Link>}
      {has('calendar') && <Link href={schedule} className="m-top__btn" aria-label="Lịch" aria-current={pathname === schedule ? 'page' : undefined}><CalendarDays aria-hidden="true" size={22} /></Link>}
      {has('create') && page.createHref && <Link href={page.createHref} className="m-top__btn" aria-label={page.createLabel}><Plus aria-hidden="true" size={24} /></Link>}
      {has('chat') && page.bookingId && <ChatOpenButton bookingId={page.bookingId} label={page.chatLabel ?? 'Nhắn tin'} className="m-top__chat"><MessageSquare aria-hidden="true" size={17} />{page.chatLabel ?? 'Nhắn tin'}</ChatOpenButton>}
      {has('login') && <Link href="/login" className="m-top__login">Đăng nhập</Link>}
      {has('avatar') && <Link href="/account" className="m-top__avatar" aria-label="Tài khoản của tôi"><span aria-hidden="true">{account.full_name || account.organization ? initials(account.full_name || account.organization || '') : <User size={18} />}</span></Link>}
    </div>
    {has('search') && searchOpen && <form className="m-top__search" role="search" method="get" action={page.searchPath}>
      <label><Search aria-hidden="true" size={18} /><span className="m-sr">{page.searchLabel}</span>
        <input name="q" type="search" enterKeyHint="search" defaultValue={query} placeholder={page.searchLabel} autoFocus={!query} /></label>
    </form>}
  </div>
}

export function MobileTabs({ session, pathname, unread, hidden = false, onFocus }: {
  session: SessionContext | null; pathname: string; unread: number; hidden?: boolean; onFocus?: () => void
}) {
  const tabs = mobileTabs(session)
  const current = activeTab(tabs, pathname)
  return <nav className={`m-tabs${hidden ? ' m-tabs--hidden' : ''}`} aria-label="Menu chính" onFocus={onFocus}>
    {tabs.map(tab => {
      const Icon = ICONS[tab.icon], count = tab.icon === 'messages' ? unread : 0
      return <Link key={tab.href} href={tab.href} className="m-tab" aria-current={tab.href === current ? 'page' : undefined}
        aria-label={count > 0 ? `${tab.label}, ${count} tin chưa đọc` : undefined}>
        <span className="m-tab__icon"><Icon aria-hidden="true" size={22} strokeWidth={tab.href === current ? 2 : 1.75} />
          {count > 0 && <span className="m-tab__badge" aria-hidden="true">{count > 99 ? '99+' : count}</span>}</span>
        <span className="m-tab__label">{tab.label}</span>
      </Link>
    })}
  </nav>
}

export default function MobileNav({ session, pathname, account, unread }: { session: SessionContext | null; pathname: string; account: HeaderAccount; unread: number }) {
  const params = useSearchParams()
  const page = mobilePage(pathname, session, params.get('tab'))
  const query = params.get('q') ?? ''
  const [hidden, setHidden] = useState(false)
  const last = useRef({ hidden: false, lastY: 0 })
  const show = () => { last.current = { ...last.current, hidden: false }; setHidden(false) }

  useEffect(() => {
    last.current = { hidden: false, lastY: Math.max(0, window.scrollY) }
    setHidden(false)
    if (!page.tabs) return
    const onScroll = () => {
      // iOS bounces past the end of the page; without the clamp the bounce back would read as a scroll up.
      const end = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
      const next = nextNavScroll(Math.min(window.scrollY, end), last.current.lastY, last.current.hidden, false)
      const changed = next.hidden !== last.current.hidden
      last.current = next
      if (changed) setHidden(next.hidden)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [pathname, page.tabs])

  if (page.top === 'header') return null
  return <>
    {page.top === 'own' ? <span hidden data-mobile-top /> : <MobileTopBar page={page} pathname={pathname} account={account} admin={headerVariant(session) === 'admin'} query={page.searchPath ? query : ''} />}
    {page.tabs && <MobileTabs session={session} pathname={pathname} unread={unread} hidden={hidden} onFocus={show} />}
  </>
}
