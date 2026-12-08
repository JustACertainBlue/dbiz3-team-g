/**
 * H7 (design 07/12, screens 03 "Tổng quan" and 04 "Tin nhắn"): /messages text and layout equal the drawing; the
 * overview link and page background. Pure helpers, the attachment fallback card and CSS/page source.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { avatarIds } from '@/app/messages/message-view'
import { listLine } from '@/app/messages/chat-view'
import { composerState } from '@/app/messages/composer-state'
import AttachmentCard from '@/app/messages/AttachmentCard'

;(globalThis as { React?: typeof React }).React = React

const page = readFileSync('src/app/messages/page.tsx', 'utf8')
const css = readFileSync('src/app/messages/chat-v9.css', 'utf8')
const card = readFileSync('src/app/messages/AttachmentCard.tsx', 'utf8')
const now = new Date('2026-09-24T09:00:00+07:00')

describe('conversation list line: "<trải nghiệm> · <thời gian>" plus " · Đã đóng"', () => {
  it('active chat', () => {
    expect(listLine({ experience_name: 'Đan mây tre', last_message_preview: 'x', last_message_at: '2026-09-23T10:00:00+07:00', chat_status: 'Active' }, now)).toBe('Đan mây tre · Hôm qua')
  })
  it('closed chat', () => {
    expect(listLine({ experience_name: 'Đan mây tre', last_message_at: '2026-09-23T10:00:00+07:00', chat_status: 'Closed' }, new Date('2026-10-30T09:00:00+07:00'))).toBe('Đan mây tre · 23/09 · Đã đóng')
  })
  it('without an experience name the preview, then "Hội thoại mới", takes its place', () => {
    expect(listLine({ experience_name: '', last_message_preview: 'Xin chào', last_message_at: '2026-09-24T08:00:00+07:00', chat_status: 'Active' }, now)).toBe('Xin chào · 08:00')
    expect(listLine({ experience_name: '', chat_status: 'Active' }, now)).toBe('Hội thoại mới')
  })
})

describe('composer: no counter, only a warning over 4000', () => {
  it('counter is empty until the text is over the limit', () => {
    expect(composerState({ text: '  Xin chào ', pending: false, chatStatus: 'Active' })).toEqual({ canSend: true, counter: '', readOnly: false })
    expect(composerState({ text: 'ố'.repeat(4001), pending: false, chatStatus: 'Active' })).toMatchObject({ canSend: false, counter: '4001/4000' })
  })
})

describe('avatarIds: initials of the other side on the last message of each run', () => {
  const other = 'Lý Gia Hân'
  const message = (id: string, sender: string, kind = 'User Text') => ({ message_id: id, sender_name: sender, message_kind: kind })
  it('last of a run only; own messages and pills never get one', () => {
    const items = [message('1', other), message('2', other, 'Attachment'), message('3', 'Tôi'), message('4', other), message('5', 'Hệ thống', 'Booking Update'), message('6', other)]
    expect([...avatarIds(items, other)]).toEqual(['2', '4', '6'])
  })
})

describe('messages page source matches the drawing', () => {
  it('search placeholder', () => {
    expect(page).toContain('placeholder="Tìm công ty hoặc trải nghiệm"')
    expect(page).not.toContain('Tìm theo tên hoặc trải nghiệm')
  })
  it('thread header: experience name only, no "Trải nghiệm:" and no "Đang hoạt động"', () => {
    expect(page).not.toContain('Trải nghiệm: ')
    expect(page).not.toContain('chatStatusLine')
    expect(page).toContain('selected.experience_name || selected.participant_name')
  })
  it('the list item has one sub line from listLine and no avatar ring', () => {
    expect(page).toContain('listLine(chat, now)')
    expect(page).not.toContain('ch9-item__time')
    expect(css).not.toContain('#4FA06E')
  })
  it('"Tạo đặt chỗ" has the Plus icon', () => {
    expect(page).toMatch(/<Plus size=\{16\}[^>]*\/>\{action\.label\}/)
  })
  it('no counter element; a text with files is a small caption under the files with the time', () => {
    expect(page).toContain('composer.counter && <small className="is-over">')
    expect(page).toContain('ch9-caption')
    expect(page).toContain('avatarIds(')
    expect(css).toMatch(/\.ch9-caption \{/)
  })
})

describe('AttachmentCard fallback', () => {
  it('a broken image becomes the same card as a PDF and logs the attachment id', () => {
    expect(card).toContain('console.warn(')
    expect(card).toContain('file.attachment_id')
    expect(card).toContain('setBroken(true)')
  })
  it('a PDF renders the card with label, name, size and download', () => {
    const html = renderToStaticMarkup(React.createElement(AttachmentCard, { chatId: 'c', file: { attachment_id: 'a', file_name: 'Lịch trình đoàn.pdf', file_type: 'application/pdf', file_size: 245_760 }, onOpenImage: () => {} }))
    expect(html).toContain('>PDF<'); expect(html).toContain('240 KB')
  })
})

describe('overview (screen 03)', () => {
  const provider = readFileSync('src/app/provider/v3/provider-v3.css', 'utf8')
  it('"Lịch sử đặt chỗ ›" is pushed to the right of the heading row', () => {
    expect(provider).toMatch(/\.pv3-h5 \.pv3-h5-more \{[^}]*margin-left: auto/)
  })
  it('page background #FAF9F6 on .pv3-page', () => {
    expect(provider).toMatch(/\.pv3-page \{[^}]*background: #FAF9F6/)
  })
})
