/**
 * H6a (design 07/12, screen 04 "Tin nhắn"): attachments in the thread, sender name once per run, icon Send button.
 * Pure helpers (message-view.ts), the attachment card (rendered) and the page source.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { attachmentKind, attachmentSize, senderLabelIds } from '@/app/messages/message-view'
import AttachmentCard from '@/app/messages/AttachmentCard'

;(globalThis as { React?: typeof React }).React = React

describe('attachmentSize: "1,3 MB" (comma decimal), KB without decimals', () => {
  it.each([
    [0, '0 B'], [999, '999 B'], [1024, '1 KB'], [245_760, '240 KB'], [88_064, '86 KB'],
    [1_363_149, '1,3 MB'], [3_145_728, '3,0 MB'], [10_485_760, '10,0 MB'],
  ])('%i bytes → %s', (bytes, label) => { expect(attachmentSize(bytes)).toBe(label) })
})

describe('attachmentKind', () => {
  it('jpg, jpeg and png are images; every other allowed type is a file card with its label', () => {
    expect(attachmentKind('Danh sách đoàn.JPG')).toEqual({ image: true, label: 'JPG' })
    expect(attachmentKind('so-do.png')).toEqual({ image: true, label: 'PNG' })
    expect(attachmentKind('a.jpeg')).toEqual({ image: true, label: 'JPEG' })
    expect(attachmentKind('Lịch trình đoàn.pdf')).toEqual({ image: false, label: 'PDF' })
    expect(attachmentKind('b.docx')).toEqual({ image: false, label: 'DOCX' })
    expect(attachmentKind('c.xlsx')).toEqual({ image: false, label: 'XLSX' })
  })
})

describe('senderLabelIds: the name shows on the first message of each run of the same sender, never on own or system messages', () => {
  // H16: runs are by sender_user_id; fixture ids: ME = viewer, OTHER = counterpart, '' = system (same expectations as before)
  const other = 'OTHER'
  const sid = (sender: string) => (sender === 'Tôi' ? 'ME' : sender === 'Hệ thống' ? '' : sender)
  const message = (id: string, sender: string, kind = 'User Text') => ({ message_id: id, sender_user_id: sid(sender), message_kind: kind, text: kind === 'Quote Request' ? '{"type":"booking_request","v":1,"experience_id":"e","experience_name":"n","date":"2026-10-11","group_size":2}' : 'x' })
  it('first of a run only; a different sender or an own message starts/ends the run', () => {
    const items = [message('1', other), message('2', other, 'Attachment'), message('3', 'Tôi'), message('4', other), message('5', 'Hệ thống', 'Booking Update'), message('6', other)]
    expect([...senderLabelIds(items, 'ME')]).toEqual(['1', '4', '6'])
  })
  it('a Quote Request card or a pill between two messages of the same sender breaks the run', () => {
    const items = [message('1', other), message('2', other, 'Quote Request'), message('3', other)]
    expect([...senderLabelIds(items, 'ME')]).toEqual(['1', '3'])
  })
})

describe('AttachmentCard (mockup 04)', () => {
  const render = (file: { attachment_id: string; file_name: string; file_type: string; file_size: number }) =>
    renderToStaticMarkup(React.createElement(AttachmentCard, { chatId: 'c 1', file, onOpenImage: () => {} }))
  it('an image shows a fixed-size lazy thumbnail of the same download URL, then name, size and an icon download button', () => {
    const html = render({ attachment_id: 'a1', file_name: 'Danh sách đoàn.jpg', file_type: 'JPG', file_size: 1_363_149 })
    expect(html).toContain('src="/api/iac/chats/c%201/attachments/a1"')
    expect(html).toMatch(/<img [^>]*loading="lazy"/)
    expect(html).toMatch(/<img [^>]*width="300"/)
    expect(html).toMatch(/<img [^>]*height="170"/)
    expect(html).toContain('Danh sách đoàn.jpg')
    expect(html).toContain('1,3 MB')
    expect(html).toMatch(/<a [^>]*aria-label="Tải tệp về"[^>]*href="\/api\/iac\/chats\/c%201\/attachments\/a1"|<a [^>]*href="\/api\/iac\/chats\/c%201\/attachments\/a1"[^>]*aria-label="Tải tệp về"/)
    expect(html).toContain('download=')
    expect(html).not.toContain('Attachment')
    expect(html).not.toContain('Đính kèm:')
  })
  it('another file is a card with its type label, name, size and the download button', () => {
    const html = render({ attachment_id: 'a2', file_name: 'Lịch trình đoàn.pdf', file_type: 'PDF', file_size: 245_760 })
    expect(html).not.toContain('<img')
    expect(html).toContain('>PDF<')
    expect(html).toContain('Lịch trình đoàn.pdf')
    expect(html).toContain('240 KB')
    expect(html).toContain('aria-label="Tải tệp về"')
  })
})

describe('messages page source (screen 04)', () => {
  const page = readFileSync('src/app/messages/page.tsx', 'utf8')
  const css = readFileSync('src/app/messages/chat-v9.css', 'utf8')
  it('no "Experience" / "Xem đặt chỗ" context links under a message, no message kind in the sender line, no "Đính kèm:" line', () => {
    expect(page).not.toContain('>Experience<')
    expect(page).not.toContain('Xem đặt chỗ')
    expect(page).not.toContain('ch9-context')
    expect(page).not.toContain('message.message_kind}` : \'\'')
    expect(page).not.toContain('attachmentLine')
  })
  it('Send and attach are the shared IconButton (aria-label "Gửi" / "Đính kèm tệp"), not a text button', () => {
    expect(page).toContain("import IconButton from '@/app/ui-v3/IconButton'")
    expect(page).toMatch(/<IconButton icon="send" tone="primary" label="Gửi" type="submit"/)
    expect(page).toMatch(/<IconButton icon="attach" label="Đính kèm tệp"/)
    expect(page).not.toMatch(/>\{pending \? 'Đang gửi…' : 'Gửi'\}</)
  })
  it('the thread has an in-page lightbox for images and keeps stable keys so a 15 s poll does not remount thumbnails', () => {
    expect(page).toContain('role="dialog"')
    expect(page).toContain('aria-label="Xem ảnh"')
    expect(page).toContain('key={group.date}')
    expect(page).toContain('senderLabelIds(')
  })
  it('CSS: thumbnail 300×170 cover and a 36px download button', () => {
    expect(css).toMatch(/\.ch9-thumb img \{[^}]*object-fit: cover/)
    expect(css).toMatch(/\.ch9-ib \{[^}]*width: 36px[^}]*height: 36px/)
  })
})
