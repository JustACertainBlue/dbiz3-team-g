import React from 'react'
import { Plus } from 'lucide-react'
import './xuong-controls.css'

// Small "+ Thêm …" button (design 07/12), placed on the right of the block heading it adds to (see SectionHeading).
export default function AddButton({ children, className, type = 'button', ...rest }: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { children: string }) {
  return <button type={type} className={`v3x-add${className ? ` ${className}` : ''}`} {...rest}>
    <Plus aria-hidden="true" size={14} strokeWidth={2} />{children}
  </button>
}
