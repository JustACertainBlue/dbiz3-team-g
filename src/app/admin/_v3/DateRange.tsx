'use client'
// Screen 38: "Từ ngày / Đến ngày". Changing a date reloads the page with ?from=&to= (the server recalculates; no Apply button in the mockup).
// More than MAX_RANGE_DAYS is not applied: a red line under the fields says so and the typed dates stay, so the other date can be moved next.
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import LocalizedDateInput from '@/app/components/ui/LocalizedDateInput'
import { MAX_RANGE_DAYS, RANGE_LIMIT_MESSAGE, rangeDays } from '@/lib/adm/overview-range'

const TYPING_PAUSE_MS = 500

/** `keep`: the open tab and its order ("&tab=..."), which a new period must not close. */
export default function DateRange({ from, to, keep = '' }: { from: string; to: string; keep?: string }) {
  const router = useRouter(), path = usePathname()
  const [a, setA] = useState(from), [b, setB] = useState(to)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const [tooLong, setTooLong] = useState(false)
  useEffect(() => () => clearTimeout(timer.current), [])

  function go(nextFrom: string, nextTo: string) {
    clearTimeout(timer.current)
    if (!nextFrom || !nextTo) return
    // Wait for a pause: while a day or month is being typed, the half-typed date is already a valid one.
    timer.current = setTimeout(() => {
      if (rangeDays(nextFrom, nextTo) > MAX_RANGE_DAYS) { setTooLong(true); return }
      setTooLong(false)
      router.replace(`${path}?from=${nextFrom}&to=${nextTo}${keep}`, { scroll: false })
    }, TYPING_PAUSE_MS)
  }
  return <div className="av3-range">
    <label>Từ ngày<LocalizedDateInput value={a} max={b} aria-invalid={tooLong || undefined} aria-describedby={tooLong ? 'av3-range-error' : undefined} onChange={next => { setA(next); go(next, b) }} /></label>
    <span aria-hidden="true" className="av3-cap" style={{ paddingBottom: 12 }}>–</span>
    <label>Đến ngày<LocalizedDateInput value={b} min={a} aria-invalid={tooLong || undefined} aria-describedby={tooLong ? 'av3-range-error' : undefined} onChange={next => { setB(next); go(a, next) }} /></label>
    {tooLong && <p id="av3-range-error" className="av3-range__error" role="alert">{RANGE_LIMIT_MESSAGE}. Bộ lọc chưa thay đổi.</p>}
  </div>
}
