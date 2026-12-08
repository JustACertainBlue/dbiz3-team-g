'use client'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import LeaveDialog from './LeaveDialog'
import { createLeaveGate, internalNavigation } from './leave-guard-logic'

// Leave guard for forms (H8): while `dirty`, leaving the page asks "Rời trang khi chưa lưu?" in the page.
//  - any in-app link (back link "‹ …", menu, "Huỷ") is caught on the capture phase, before the Next.js link handler;
//  - the browser Back button: one extra history entry is pushed while unsaved, so Back lands on this same page and the box opens;
//  - closing or reloading the tab: the browser's own beforeunload prompt.
// After a save, call leaveAfterSave(href) to move on without asking; a form that stays open just becomes clean again.
export default function useLeaveGuard(dirty: boolean): { leaveDialog: React.ReactNode; leaveAfterSave: (href: string) => void; navigate: (href: string) => void } {
  const router = useRouter()
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const [open, setOpen] = useState(false)
  const sentinel = useRef(false)   // the extra history entry is on top
  const quiet = useRef(false)      // the next popstate is ours
  const afterStay = useRef<() => void>(() => {})
  const gate = useMemo(() => createLeaveGate(() => dirtyRef.current, setOpen), [])

  const pushSentinel = () => { window.history.pushState(window.history.state, '', window.location.href); sentinel.current = true }
  const dropSentinel = () => { if (!sentinel.current) return; sentinel.current = false; quiet.current = true; window.history.back() }

  useEffect(() => {
    if (dirty) { if (!sentinel.current) pushSentinel() } else dropSentinel()
  }, [dirty])

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (!dirtyRef.current) return
      const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!anchor) return
      const href = internalNavigation(event, { href: anchor.href, target: anchor.getAttribute('target'), hasDownload: anchor.hasAttribute('download') }, window.location.href)
      if (!href) return
      event.preventDefault(); event.stopPropagation()
      afterStay.current = () => {}
      gate.request(() => { if (sentinel.current) { sentinel.current = false; router.replace(href) } else router.push(href) })
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => { if (dirtyRef.current) { event.preventDefault(); event.returnValue = '' } }
    const onPopState = () => {
      if (quiet.current) { quiet.current = false; return }
      if (!dirtyRef.current || !sentinel.current) return
      sentinel.current = false // Back consumed our entry; we are on the original one
      afterStay.current = pushSentinel
      gate.request(() => { quiet.current = true; window.history.back() })
    }
    document.addEventListener('click', onClick, true)
    window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('popstate', onPopState)
    return () => { document.removeEventListener('click', onClick, true); window.removeEventListener('beforeunload', onBeforeUnload); window.removeEventListener('popstate', onPopState) }
  }, [gate, router])

  const leaveAfterSave = useCallback((href: string) => {
    dirtyRef.current = false
    if (sentinel.current) { sentinel.current = false; router.replace(href) } else router.push(href)
  }, [router])

  // Programmatic moves (a button that calls router.push) ask the same question as a link.
  const navigate = useCallback((href: string) => {
    afterStay.current = () => {}
    gate.request(() => { if (sentinel.current) { sentinel.current = false; router.replace(href) } else router.push(href) })
  }, [gate, router])

  const stay = useCallback(() => { gate.stay(); afterStay.current(); afterStay.current = () => {} }, [gate])
  const leaveDialog = open ? <LeaveDialog onStay={stay} onLeave={() => gate.leave()} /> : null
  return { leaveDialog, leaveAfterSave, navigate }
}
