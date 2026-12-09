import Link from 'next/link'
import React from 'react'
import { Check, Download, Eye, Paperclip, Pencil, Send, Upload } from 'lucide-react'
import './xuong-controls.css'

// 40×40 framed icon button (design 07/12, 05-nut-icon): edit, upload, download, view page, attach, send, done (tick of an editor).
// The label is required: it becomes aria-label and tooltip. With href it renders a link. Primary tone is the filled "Gửi".
const ICONS = { edit: Pencil, upload: Upload, download: Download, view: Eye, attach: Paperclip, send: Send, done: Check }
export type IconName = keyof typeof ICONS
type Common = { label: string; icon: IconName; tone?: 'default' | 'primary'; className?: string }
type AsLink = Common & { href: string } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'className' | 'aria-label' | 'title' | 'children'>
type AsButton = Common & { href?: undefined } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'aria-label' | 'title' | 'children'>

export default function IconButton(props: AsLink | AsButton) {
  const { label, icon, tone = 'default', className } = props
  if (!label.trim()) throw new Error('IconButton needs a label (aria-label and tooltip).')
  const Glyph = ICONS[icon]
  const cls = `v3x-icon${tone === 'primary' ? ' v3x-icon--primary' : ''}${className ? ` ${className}` : ''}`
  const glyph = <Glyph aria-hidden="true" size={18} strokeWidth={1.8} />
  if (props.href !== undefined) {
    const { label: _l, icon: _i, tone: _t, className: _c, href, ...rest } = props as AsLink
    return <Link href={href} className={cls} aria-label={label} title={label} {...rest}>{glyph}</Link>
  }
  const { label: _l, icon: _i, tone: _t, className: _c, type = 'button', ...rest } = props as AsButton
  return <button type={type} className={cls} aria-label={label} title={label} {...rest}>{glyph}</button>
}
