import React from 'react'

// Small inline icons for the Experience form (screen 32). Decorative: the button that holds one carries the accessible name.
const svg = (children: React.ReactNode) => <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>

export const TrashIcon = () => svg(<><path d="M3.5 5.5h13" /><path d="M8 5.5V3.8c0-.4.3-.8.8-.8h2.4c.5 0 .8.4.8.8v1.7" /><path d="M5 5.5l.7 10.2c0 .7.6 1.3 1.3 1.3h6c.7 0 1.3-.6 1.3-1.3L15 5.5" /><path d="M8.5 9v5M11.5 9v5" /></>)
export const PlusIcon = () => svg(<path d="M10 4v12M4 10h12" />)
export const UploadIcon = () => svg(<><path d="M10 13V3.5M6.2 7.2L10 3.5l3.8 3.7" /><path d="M3.5 13v2.2c0 .7.6 1.3 1.3 1.3h10.4c.7 0 1.3-.6 1.3-1.3V13" /></>)
