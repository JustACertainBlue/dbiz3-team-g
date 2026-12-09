import React from 'react'
import { X } from 'lucide-react'
import './xuong-controls.css'

// ✕ without a frame (design 07/12). The label is required: it becomes aria-label and tooltip ("Xoá ca", "Xoá ảnh").
// tooltip: when the button cannot be used, the reason shown on hover instead of the label (the accessible name stays the label).
// onSurface: grey on a normal background. onImage: white with a shadow, for the corner of a photo.
export default function RemoveButton({ label, tooltip, variant = 'onSurface', className, type = 'button', ...rest }: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title' | 'children'> & { label: string; tooltip?: string; variant?: 'onSurface' | 'onImage' }) {
  if (!label.trim()) throw new Error('RemoveButton needs a label (aria-label and tooltip).')
  return <button type={type} className={`v3x-remove${variant === 'onImage' ? ' v3x-remove--image' : ''}${className ? ` ${className}` : ''}`} aria-label={label} title={tooltip ?? label} {...rest}>
    <X aria-hidden="true" size={18} strokeWidth={2} />
  </button>
}
