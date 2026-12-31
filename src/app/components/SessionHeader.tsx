'use client'

// Loads the session, the account summary and the unread chat count, then renders the shared v3 header
// (components/header/AppHeader.tsx). AUT009 Login and REG115 OTP keep their own full-screen layout (png/15).
import { usePathname } from 'next/navigation'
import React, { Suspense, useCallback, useEffect, useState } from 'react'
import { usePolling } from '@/lib/client/use-polling'
import { sharedGet } from '@/lib/client/shared-get'
import type { SessionContext } from '@/lib/auth/session'
import { readSessionContext } from '@/lib/auth/client-session'
import { canUseChat, keepSession } from '@/lib/auth/session-view'
import AppHeader, { type HeaderAccount } from './header/AppHeader'
import { forgetLoggedOutHistory, leaveLoggedOutHistory } from './header/logout-history'
import MobileNav from './nav/MobileNav'
import SimpleAuthBar, { usesSimpleAuthBar } from './header/SimpleAuthBar'
import { unreadTotal } from './header/unread'

export default function SessionHeader() {
  const [session, setSession] = useState<SessionContext | null>(null)
  const [account, setAccount] = useState<HeaderAccount>({})
  const [unread, setUnread] = useState(0)
  const [chatRefused, setChatRefused] = useState(false)
  const pathname = usePathname()

  // Back after a logout: a page load, a page restored from memory (pageshow) or a client-side step (popstate).
  useEffect(() => {
    const check = () => { leaveLoggedOutHistory(window) }
    check()
    window.addEventListener('pageshow', check)
    window.addEventListener('popstate', check)
    return () => { window.removeEventListener('pageshow', check); window.removeEventListener('popstate', check) }
  }, [])
  useEffect(() => { if (session?.authenticated) forgetLoggedOutHistory(window) }, [session])

  useEffect(() => {
    let alive = true
    // keepSession: an unchanged session keeps its object, so the effect below runs once per page change, not twice (Grafana 21/12).
    readSessionContext().then(next => { if (alive) setSession(current => keepSession(current, next)) }).catch(() => { if (alive) setSession(null) })
    return () => { alive = false }
  }, [pathname])

  const chatRole = canUseChat(session)
  // Egress round 5: the summary (status, unread per Chat) instead of the whole list with previews and names.
  const readUnread = useCallback(async () => {
    const response = await fetch('/api/iac/chats?view=summary', { cache: 'no-store' })
    if (response.status === 403) setChatRefused(true) // signed out or locked elsewhere: no more polls until the page or session changes
    const body = response.ok ? await response.json() : null
    if (body?.data?.chat_summary) setUnread(unreadTotal(body.data.chat_summary))
  }, [])

  useEffect(() => {
    if (!session?.authenticated) { setAccount({}); setUnread(0); return }
    let alive = true
    setChatRefused(false)
    sharedGet('/api/auth/account').then(({ ok, body }) => { if (alive && ok && body?.data) setAccount(body.data) }).catch(() => {})
    if (chatRole) readUnread().catch(() => {})
    return () => { alive = false }
  }, [session, pathname, chatRole, readUnread])
  // PQ-12 / PQ-04 (test chéo 20/12): the badge was read only when the page changed, so a new message or the card of a new booking
  // showed only after a click. It is read again with the shared poller: every 15 s while the tab is visible, none while hidden.
  usePolling(readUnread, chatRole && !chatRefused)

  if (usesSimpleAuthBar(pathname) && !session?.authenticated) return <SimpleAuthBar />
  if (!session) return null
  if (pathname === '/login' || pathname === '/register/otp') return null
  return <>
    <AppHeader session={session} pathname={pathname} account={account} unread={unread} />
    {/* Phones: green top bar and bottom tabs (mobile-app.css); useSearchParams needs the boundary. */}
    <Suspense fallback={null}><MobileNav session={session} pathname={pathname} account={account} unread={unread} /></Suspense>
  </>
}
