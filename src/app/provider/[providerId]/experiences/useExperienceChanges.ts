'use client'
import { useRef, useState } from 'react'
import { countExperienceChanges, type ExperienceSnapshot } from '@/lib/prf/experience-changes'

// Baseline of the Experience form (H8 #2): the first snapshot taken when `ready` is true (right after the data loaded, or at once on
// the add page). `changes` is how many things differ from it; `markSaved()` makes the current form the new baseline.
export default function useExperienceChanges(current: ExperienceSnapshot, ready: boolean): { changes: number; markSaved: () => void } {
  const [baseline, setBaseline] = useState<ExperienceSnapshot | null>(null)
  const latest = useRef(current)
  latest.current = current
  if (ready && baseline === null) setBaseline(current)
  return { changes: baseline ? countExperienceChanges(baseline, current) : 0, markSaved: () => setBaseline(latest.current) }
}
