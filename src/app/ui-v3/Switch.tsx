import React from 'react'
import './xuong-controls.css'

// On/off switch (design 07/12: "Hiện" on an experience, open / closed day). The label is required: aria-label and tooltip.
export default function Switch({ checked, label, onChange, disabled, className }: { checked: boolean; label: string; onChange: (checked: boolean) => void; disabled?: boolean; className?: string }) {
  if (!label.trim()) throw new Error('Switch needs a label (aria-label and tooltip).')
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} title={label} disabled={disabled}
    className={`v3x-switch${checked ? ' v3x-switch--on' : ''}${className ? ` ${className}` : ''}`} onClick={() => onChange(!checked)}>
    <span className="v3x-switch__knob" />
  </button>
}
