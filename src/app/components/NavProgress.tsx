'use client'

// H24 (13/12): no full-page skeleton any more. On a client navigation the current page stays on screen and this thin
// bar runs under the nav until the new URL is rendered. A first load (typed URL, F5) shows the browser's own progress.
// Plain React + CSS (shell.css .hab-progress), no library.
import { usePathname, useSearchParams } from 'next/navigation'
import React, { useEffect, useRef, useState } from 'react'

export interface ProgressClick {
  href: string
  current: string
  origin: string
  button: number
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  target: string
  download: boolean
}

/** True when a click on this link is an in-app navigation to another page (another path or query). */
export function progressTarget(click: ProgressClick): boolean {
  if (click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return false
  if (click.download || (click.target && click.target !== '_self')) return false
  let next: URL, now: URL
  try { next = new URL(click.href, click.current); now = new URL(click.current) } catch { return false }
  if (next.origin !== click.origin || !/^https?:$/.test(next.protocol)) return false
  return next.pathname !== now.pathname || next.search !== now.search
}

// Safety net: a click that did not navigate after all (a handler that cancelled it) must not leave the bar running.
const GIVE_UP_MS = 12_000

export default function NavProgress() {
  const pathname = usePathname()
  const search = useSearchParams()
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle')
  const loading = useRef(false)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const clear = () => { for (const timer of timers.current) clearTimeout(timer); timers.current = [] }

  useEffect(() => {
    const start = () => {
      clear()
      loading.current = true
      setState('loading')
      timers.current.push(setTimeout(() => { loading.current = false; setState('idle') }, GIVE_UP_MS))
    }
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!link) return
      if (progressTarget({ href: link.getAttribute('href') ?? '', current: window.location.href, origin: window.location.origin,
        button: event.button, metaKey: event.metaKey, ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey,
        target: link.target, download: link.hasAttribute('download') })) start()
    }
    // A GET search form (e.g. "Tìm đặt chỗ") also navigates to another URL.
    const onSubmit = (event: SubmitEvent) => {
      const form = event.target as HTMLFormElement | null
      if (!form || (form.method || 'get').toLowerCase() !== 'get' || (form.target && form.target !== '_self')) return
      if (new URL(form.action || window.location.href, window.location.href).origin === window.location.origin) start()
    }
    document.addEventListener('click', onClick, true)
    document.addEventListener('submit', onSubmit, true)
    return () => { document.removeEventListener('click', onClick, true); document.removeEventListener('submit', onSubmit, true); clear() }
  }, [])

  // The new URL is rendered: fill the bar, then hide it.
  useEffect(() => {
    if (!loading.current) return
    loading.current = false
    clear()
    setState('done')
    timers.current.push(setTimeout(() => setState('idle'), 300))
  }, [pathname, search])

  return <div className={`hab-progress${state === 'idle' ? '' : ` hab-progress--${state}`}`} aria-hidden="true"><span className="hab-progress__bar" /></div>
}
