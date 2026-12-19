'use client'

// Loads the session, the account summary and the unread chat count, then renders the shared v3 header
// (components/header/AppHeader.tsx). AUT009 Login and REG115 OTP keep their own full-screen layout (png/15).
import { usePathname } from 'next/navigation'
import React, { useEffect, useState } from 'react'
import type { SessionContext } from '@/lib/auth/session'
import AppHeader, { type HeaderAccount } from './header/AppHeader'
import { forgetLoggedOutHistory, leaveLoggedOutHistory } from './header/logout-history'
import SimpleAuthBar, { usesSimpleAuthBar } from './header/SimpleAuthBar'

export default function SessionHeader() {
  const [session, setSession] = useState<SessionContext | null>(null)
  const [account, setAccount] = useState<HeaderAccount>({})
  const [unread, setUnread] = useState(0)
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
    fetch('/api/auth/session', { cache: 'no-store' }).then(r => r.json()).then(p => { if (alive) setSession(p.data.session) }).catch(() => { if (alive) setSession(null) })
    return () => { alive = false }
  }, [pathname])

  useEffect(() => {
    if (!session?.authenticated) { setAccount({}); setUnread(0); return }
    let alive = true
    fetch('/api/auth/account', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(p => { if (alive && p?.data) setAccount(p.data) }).catch(() => {})
    if (session.role === 'Tour_Agency' || session.role === 'Local_Provider') {
      // Egress round 5: the summary (status, unread per Chat) instead of the whole list with previews and names.
      fetch('/api/iac/chats?view=summary', { cache: 'no-store' }).then(r => r.ok ? r.json() : null)
        .then(p => { if (alive && p?.data?.chat_summary) setUnread((p.data.chat_summary as Array<{ unread_count?: number }>).reduce((sum, chat) => sum + Number(chat.unread_count || 0), 0)) })
        .catch(() => {})
    }
    return () => { alive = false }
  }, [session, pathname])

  if (usesSimpleAuthBar(pathname) && !session?.authenticated) return <SimpleAuthBar />
  if (!session) return null
  if (pathname === '/login' || pathname === '/register/otp') return null
  return <AppHeader session={session} pathname={pathname} account={account} unread={unread} />
}
