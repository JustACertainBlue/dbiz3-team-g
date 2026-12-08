import React from 'react'
import { Check } from 'lucide-react'
import './experience-form.css'

// Toggle chip of screen 32 (design 07/12): "Loại hoạt động" and "Rất hợp cho". One component, so the activity type can become
// a multiple choice (H4) by changing only the handler. check = show a ✓ in front when it is on (the activity type does, the audience does not).
export default function ExperienceChip({ on, onToggle, children, check = false, disabled }: { on: boolean; onToggle: () => void; children: string; check?: boolean; disabled?: boolean }) {
  return <button type="button" className="v3x-chip" aria-pressed={on} disabled={disabled} onClick={onToggle}>
    {check && on ? <Check aria-hidden="true" size={16} strokeWidth={2} /> : null}{children}
  </button>
}
