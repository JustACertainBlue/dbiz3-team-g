'use client'
// Screen 38: "Từ ngày / Đến ngày". Changing a date reloads the page with ?from=&to= (the server recalculates; no Apply button in the mockup).
import { usePathname, useRouter } from 'next/navigation'
import { useState } from 'react'
import LocalizedDateInput from '@/app/components/ui/LocalizedDateInput'

export default function DateRange({ from, to }: { from: string; to: string }) {
  const router = useRouter(), path = usePathname()
  const [a, setA] = useState(from), [b, setB] = useState(to)
  function go(nextFrom: string, nextTo: string) { if (nextFrom && nextTo) router.replace(`${path}?from=${nextFrom}&to=${nextTo}`) }
  return <div className="av3-range">
    <label>Từ ngày<LocalizedDateInput value={a} max={b} onChange={next => { setA(next); go(next, b) }} /></label>
    <span aria-hidden="true" className="av3-cap" style={{ paddingBottom: 12 }}>–</span>
    <label>Đến ngày<LocalizedDateInput value={b} min={a} onChange={next => { setB(next); go(a, next) }} /></label>
  </div>
}
