import React from 'react'
import './form-controls.css'

// v3 select: a native <select> (keyboard, mobile pickers and form posting stay the browser's) in a wrapper that gives it
// the height of the text inputs, the border, the chevron icon and the focus ring of the v3 form controls.
export default function Select({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <span className={`v3c-select${className ? ` ${className}` : ''}`}>
    <select className="v3c-select__el" {...props}>{children}</select>
    <svg className="v3c-select__icon" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </span>
}
