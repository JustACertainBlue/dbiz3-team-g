'use client'

import Link from 'next/link'
import { Fragment, FormEvent, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import type { SessionContext } from '@/lib/auth/session'
import { readSessionContext } from '@/lib/auth/client-session'
import { renderChatMarkdown } from '@/lib/iac/markdown-utils'
import { composerState } from './composer-state'
import { closedNotice } from './close-chat'
import { ACCEPT_ATTRIBUTE, ATTACH_ERROR_TEXT, attachState } from './attach-state'
import AttachmentCard from './AttachmentCard'
import { avatarIds, senderLabelIds } from './message-view'
import { ChevronLeft, Plus, Search, X } from 'lucide-react'
import IconButton from '@/app/ui-v3/IconButton'
import { hanoiClock } from '@/lib/time/hanoi-time'
import { chatActions, eventView, filterChats, groupByDay, initials, listLine, mergeLatestPage } from './chat-view'
import { parseBookingRequest } from '@/lib/booking/request-card'
import { usePolling } from '@/lib/client/use-polling'
import { useHydrated } from '@/app/auth-v3/useHydrated'
import './chat-v9.css'

// Screens COM048 (Tour Agency) and COM065 (Local Provider): F-CHAT-01..05 on /api/iac/chats (spec-IAC FR-001..005);
// the attach dialog is COM125 (Agency) / COM126 (Provider), spec-IAC #49.
// Design wave 4 screen 4: Figma "Màn 4" layout; content per the screen specs (see chat-view.ts).
type ChatEntry = {
  chat_session_id: string; chat_status: 'Active' | 'Closed'; participant_name: string; organization: string; experience_name: string;
  last_message_preview?: string; last_message_at?: string; unread_count: number
}
type Attachment = { attachment_id: string; file_name: string; file_type: string; file_size: number }
type Message = {
  message_id: string; message_kind: string; text: string; sender_name: string; sent_at: string;
  experience_id: string; booking_id: string; attachments: Attachment[]
}
type History = { chat_session_id: string; chat_status: 'Active' | 'Closed'; message_history: Message[]; has_more_messages: boolean; closed_at?: string; closed_by_name?: string }

export default function MessagesPage() {
  return <Suspense fallback={<main className="ch9-state"><p>Đang tải hộp thư…</p></main>}><MessagesContent /></Suspense>
}

function MessagesContent() {
  const hydrated = useHydrated()
  const searchParams = useSearchParams()
  const requestedId = searchParams.get('chat_session_id')
  const [session, setSession] = useState<SessionContext | null>(null)
  const [chats, setChats] = useState<ChatEntry[]>([])
  const [selectedId, setSelectedId] = useState(requestedId || '')
  const [history, setHistory] = useState<History | null>(null)
  const [query, setQuery] = useState('')
  const [messageText, setMessageText] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [attachOpen, setAttachOpen] = useState(false)
  const [attachFiles, setAttachFiles] = useState<File[]>([])
  const [attaching, setAttaching] = useState(false)
  // In-page lightbox of an image attachment (design 07/12 screen 04).
  const [lightbox, setLightbox] = useState<{ src: string; name: string } | null>(null)
  // Phones show the list or one thread (Figma 360); desktop shows both.
  const [threadOpen, setThreadOpen] = useState(Boolean(requestedId))
  const logRef = useRef<HTMLDivElement>(null)
  const lastMessageId = history?.message_history[history.message_history.length - 1]?.message_id
  // Open a thread at its newest message; loading older messages does not move the view.
  useEffect(() => { const log = logRef.current; if (log) log.scrollTop = log.scrollHeight }, [history?.chat_session_id, lastMessageId])

  const loadList = useCallback(async () => {
    const [sessionContext, listResponse] = await Promise.all([
      readSessionContext(),
      fetch('/api/iac/chats', { cache: 'no-store' }),
    ])
    setSession(sessionContext)
    const body = await listResponse.json()
    if (!listResponse.ok) {
      if (listResponse.status !== 403) setError(body.error?.message || 'Không thể tải hội thoại')
      return
    }
    setChats(body.data.chat_list)
    setSelectedId(current => current || requestedId || body.data.chat_list[0]?.chat_session_id || '')
  }, [requestedId])

  // First page: latest 50 and the unread reset (BR-015, BR-017, spec-IAC #23).
  const loadHistory = useCallback(async (chatId: string) => {
    if (!chatId) return setHistory(null)
    const response = await fetch(`/api/iac/chats/${encodeURIComponent(chatId)}/messages`, { cache: 'no-store' })
    const body = await response.json()
    if (!response.ok) {
      setHistory(null)
      return setError(body.error?.message || 'Không thể tải lịch sử hội thoại')
    }
    setHistory(body.data)
    setChats(list => list.map(chat => chat.chat_session_id === chatId ? { ...chat, unread_count: 0 } : chat))
  }, [])

  useEffect(() => {
    if (!lightbox) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setLightbox(null) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [lightbox])

  useEffect(() => { loadList().catch(() => setError('Không thể tải hội thoại')) }, [loadList])
  useEffect(() => { loadHistory(selectedId).catch(() => setError('Không thể tải lịch sử hội thoại')) }, [selectedId, loadHistory])

  // #158 (spec-IAC FR-002): every 15 s while the tab is visible, refresh the list (previews, unread)
  // and append new messages of the open Chat; older messages the user loaded stay.
  usePolling(async () => {
    await loadList()
    if (!selectedId) return
    const response = await fetch(`/api/iac/chats/${encodeURIComponent(selectedId)}/messages`, { cache: 'no-store' })
    if (!response.ok) return
    const latest: History = (await response.json()).data
    setHistory(current => current?.chat_session_id === latest.chat_session_id ? mergeLatestPage(current, latest) : current)
    setChats(list => list.map(chat => chat.chat_session_id === latest.chat_session_id ? { ...chat, unread_count: 0 } : chat))
  })

  async function loadOlder() {
    if (!history?.message_history.length) return
    const cursor = history.message_history[0].message_id
    const response = await fetch(`/api/iac/chats/${encodeURIComponent(history.chat_session_id)}/messages?before_cursor=${encodeURIComponent(cursor)}`, { cache: 'no-store' })
    const body = await response.json()
    if (!response.ok) return setError(body.error?.message || 'Không thể tải tin nhắn cũ hơn')
    setHistory(current => current && { ...current, message_history: [...body.data.message_history, ...current.message_history], has_more_messages: body.data.has_more_messages })
  }

  const visibleChats = filterChats(chats, query)
  const selected = chats.find(chat => chat.chat_session_id === selectedId)
  const composer = composerState({ text: messageText, pending, chatStatus: history?.chat_status ?? 'Closed' })

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!history || !composer.canSend) return
    setPending(true) // Q8: Send stays disabled until this request ends
    setError('')
    try {
      const response = await fetch(`/api/iac/chats/${encodeURIComponent(history.chat_session_id)}/messages`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message_text: messageText }),
      })
      const body = await response.json()
      if (!response.ok) return setError(body.error?.message || 'Không thể gửi tin nhắn')
      setMessageText('')
      await Promise.all([loadList(), loadHistory(history.chat_session_id)])
    } catch {
      setError('Không thể gửi tin nhắn')
    } finally {
      setPending(false)
    }
  }

  const closed = history ? closedNotice(history) : null

  const attach = attachState(attachFiles, attaching)
  const resetAttach = () => { setAttachOpen(false); setAttachFiles([]) }

  // F-CHAT-05 (spec-IAC #39, #45, #49): one multipart request; the server checks every file again.
  async function sendFiles() {
    if (!history || !attach.canSend) return
    setAttaching(true)
    setError('')
    try {
      const form = new FormData()
      for (const file of attachFiles) form.append('files', file)
      const response = await fetch(`/api/iac/chats/${encodeURIComponent(history.chat_session_id)}/attachments`, { method: 'POST', body: form })
      const body = await response.json()
      if (!response.ok) {
        const fileErrors = (body.error?.file_errors ?? []) as { file_name: string; reason: keyof typeof ATTACH_ERROR_TEXT }[]
        return setError(fileErrors.length ? fileErrors.map(item => `${item.file_name}: ${ATTACH_ERROR_TEXT[item.reason] ?? item.reason}`).join('; ') : body.error?.message || 'Không thể gửi tệp')
      }
      resetAttach()
      await Promise.all([loadList(), loadHistory(history.chat_session_id)])
    } catch {
      setError('Không thể gửi tệp')
    } finally {
      setAttaching(false)
    }
  }

  if (!session) return <main className="ch9-state"><p>Đang tải hộp thư…</p></main>
  if (!session.authenticated || (session.role !== 'Tour_Agency' && session.role !== 'Local_Provider')) {
    return <main className="ch9-state"><h1>Tin nhắn</h1><p>Đăng nhập bằng tài khoản Agency hoặc Provider để xem hội thoại.</p><Link href="/login">Đăng nhập</Link></main>
  }
  const isAgency = session.role === 'Tour_Agency'
  const now = new Date()
  const actions = history ? chatActions(session, history.chat_status) : []
  const openChat = (chatId: string) => {
    setSelectedId(chatId); setThreadOpen(true); resetAttach()
  }

  return <main className={threadOpen ? 'ch9 is-thread' : 'ch9'}>
    <aside className="ch9-list" aria-label="Danh sách hội thoại">
      <h1 className="ch9-sr">Tin nhắn</h1>
      <label className="ch9-search"><span className="ch9-sr">Tìm cuộc trò chuyện</span><Search size={18} aria-hidden="true" />
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Tìm công ty hoặc trải nghiệm" /></label>
      {chats.length === 0 && <p className="ch9-empty">Chưa có hội thoại. {isAgency ? 'Agency có thể bắt đầu từ Explore hoặc AI Tour Matching.' : 'Mở Chat từ một Booking.'}</p>}
      {chats.length > 0 && visibleChats.length === 0 && <p className="ch9-empty">Không có hội thoại khớp.</p>}
      <ul>{visibleChats.map(chat => <li key={chat.chat_session_id}>
        <button type="button" className={chat.chat_session_id === selectedId ? 'ch9-item is-selected' : 'ch9-item'} aria-current={chat.chat_session_id === selectedId ? 'true' : undefined} onClick={() => openChat(chat.chat_session_id)}>
          <span className="ch9-avatar" aria-hidden="true">{initials(chat.organization)}</span>
          <span className="ch9-item__body">
            <span className="ch9-item__top"><strong>{chat.organization}</strong>
              {chat.unread_count > 0 && <em className="ch9-unread" aria-label={`${chat.unread_count} tin chưa đọc`}>{chat.unread_count}</em>}</span>
            <span className="ch9-item__exp">{listLine(chat, now)}</span>
          </span>
        </button>
      </li>)}</ul>
    </aside>
    <section className="ch9-thread" aria-label="Hội thoại">
      {error && <p className="ch9-alert" role="alert">{error}</p>}
      {!selected || !history ? <div className="ch9-placeholder"><h2>Chọn một hội thoại</h2><p>Mỗi cặp Agency–Provider có một hội thoại đang mở; Experience, Quote và Booking là ngữ cảnh trong cùng hội thoại.</p></div> : <>
        <header className="ch9-head">
          <button type="button" className="ch9-back" onClick={() => setThreadOpen(false)} aria-label="Quay lại danh sách hội thoại"><ChevronLeft size={22} aria-hidden="true" /></button>
          <span className="ch9-avatar" aria-hidden="true">{initials(selected.organization)}</span>
          <div className="ch9-head__name"><h2>{selected.organization}</h2>
            <p>{selected.experience_name || selected.participant_name}</p></div>
          <div className="ch9-actions">{actions.map(action => <Link key={action.key} href={action.href} className="ch9-btn ch9-btn--primary"><Plus size={16} strokeWidth={2} aria-hidden="true" />{action.label}</Link>)}</div>
        </header>
        <div className="ch9-log" ref={logRef}>
          {history.has_more_messages && <button type="button" className="ch9-older" onClick={loadOlder}>Tải tin nhắn cũ hơn</button>}
          {history.message_history.length === 0 && <p className="ch9-empty">Chưa có tin nhắn.</p>}
          {groupByDay(history.message_history, now).map(group => {
            const labelled = senderLabelIds(group.items, selected.participant_name)
            const avatars = avatarIds(group.items, selected.participant_name)
            // key = the Hanoi day, so loading older messages or midnight never remounts a day (and re-downloads its thumbnails).
            return <div key={group.date} className="ch9-day">
            <p className="ch9-day__label">{group.label}</p>
            {group.items.map(message => {
              const system = message.message_kind === 'Booking Update'
              const bookingHref = message.booking_id ? (isAgency ? `/agency/${session.agencyId}/bookings/${message.booking_id}` : `/provider/${session.providerId}/bookings/${message.booking_id}`) : ''
              if (system) {
                // Mockup 25 pill: one per status change (UI v3 decision #6). Removed in H6b.
                const event = eventView(message.text)
                return <div key={message.message_id} className="ch9-evt" role="status">
                  <span className="ch9-evt__body"><b>{event.title}</b><span>{event.sub}</span></span>
                  {bookingHref && <Link href={bookingHref}>Xem ›</Link>}
                </div>
              }
              const card = message.message_kind === 'Quote Request' ? parseBookingRequest(message.text) : null
              if (card) {
                const own = message.sender_name !== selected.participant_name
                return <Fragment key={message.message_id}>
                  <div className="ch9-evt" role="status"><span className="ch9-evt__body"><b>{own ? 'Đã gửi yêu cầu đặt chỗ' : 'Nhận được yêu cầu đặt chỗ'}</b></span></div>
                  <article className={own ? 'ch9-msg ch9-msg--mine ch9-req' : 'ch9-msg ch9-req'}>
                    <dl>
                      <div><dt>Trải nghiệm</dt><dd><Link href={`/explore/experiences/${card.experience_id}`}>{card.experience_name}</Link></dd></div>
                      <div><dt>Ngày</dt><dd>{card.date.slice(8, 10)}/{card.date.slice(5, 7)}/{card.date.slice(0, 4)}</dd></div>
                      {card.slot_start && <div><dt>Khung giờ</dt><dd>{card.slot_start}–{card.slot_end}</dd></div>}
                      <div><dt>Số khách</dt><dd>{card.group_size}</dd></div>
                      {card.note && <div><dt>Ghi chú</dt><dd>{card.note}</dd></div>}
                    </dl>
                    {!isAgency && history.chat_status === 'Active' && <Link className="ch9-btn ch9-btn--primary" href={`/provider/${session.providerId}/bookings/new?request=${encodeURIComponent(message.message_id)}`}>Tạo đặt chỗ từ yêu cầu</Link>}
                    <time>{hanoiClock(message.sent_at)}</time>
                  </article>
                </Fragment>
              }
              // A message is the reader's own when it is not from the counterpart (participant_name, #22).
              const mine = message.sender_name !== selected.participant_name
              const hasFiles = message.attachments.length > 0
              const time = hanoiClock(message.sent_at)
              // Design 07/12 screen 04: the time sits under the bubble or the files, outside it. A text sent with files is a small caption under the files.
              return <div key={message.message_id} className={mine ? 'ch9-row ch9-row--mine' : 'ch9-row'}>
                {!mine && <span className="ch9-avatar ch9-avatar--sm" aria-hidden="true">{avatars.has(message.message_id) ? initials(selected.organization) : ''}</span>}
                <div className="ch9-row__col">
                  {labelled.has(message.message_id) && <small className="ch9-sender">{message.sender_name}</small>}
                  {message.text && !hasFiles && <article className={mine ? 'ch9-msg ch9-msg--mine' : 'ch9-msg'}>
                    <p dangerouslySetInnerHTML={{ __html: renderChatMarkdown(message.text) }} />
                  </article>}
                  {message.attachments.map(file => <article key={file.attachment_id} className={mine ? 'ch9-msg ch9-msg--file ch9-msg--mine' : 'ch9-msg ch9-msg--file'}>
                    <AttachmentCard chatId={history.chat_session_id} file={file} onOpenImage={setLightbox} />
                  </article>)}
                  <span className={hasFiles && message.text ? 'ch9-caption' : 'ch9-outtime'}>
                    {hasFiles && message.text && <><span dangerouslySetInnerHTML={{ __html: renderChatMarkdown(message.text) }} /> · </>}{time}
                  </span>
                </div>
              </div>
            })}
          </div>})}
        </div>
        {attachOpen && history.chat_status === 'Active' && <div className="ch9-dialog" role="dialog" aria-label="Đính kèm tài liệu">
          <p><strong>Đính kèm tài liệu</strong> 1–5 tệp PDF, DOC, DOCX, XLS, XLSX, JPG, JPEG, PNG; tối đa 10 MB mỗi tệp.</p>
          <input type="file" multiple accept={ACCEPT_ATTRIBUTE} aria-label="Chọn tệp" onChange={event => setAttachFiles(Array.from(event.target.files ?? []))} />
          {attach.rows.length > 0 && <ul>{attach.rows.map((row, index) => <li key={`${row.name}-${index}`} className={row.error ? 'is-invalid' : ''}>
            <strong>{row.name}</strong><span>{row.typeLabel} · {row.sizeLabel}</span>{row.error && <em>{row.error}</em>}
          </li>)}</ul>}
          {attach.message && <p className="ch9-attach-message">{attach.message}</p>}
          <div><button type="button" className="ch9-btn" onClick={resetAttach}>Hủy</button>
            <button type="button" className="ch9-btn ch9-btn--primary" disabled={!attach.canSend} onClick={sendFiles}>{attaching ? 'Đang gửi tệp…' : 'Gửi tệp'}</button></div>
        </div>}
        {composer.readOnly
          ? <div className="ch9-closed"><p>{closed?.title ?? 'Hội thoại đã đóng — chỉ xem.'}</p><small>{closed?.hint}</small></div>
          : <form className="ch9-composer" method="post" onSubmit={submit}>
            <IconButton icon="attach" label="Đính kèm tệp" onClick={() => setAttachOpen(true)} />
            <div className="ch9-input"><textarea value={messageText} onChange={event => setMessageText(event.target.value)} placeholder="Nhập tin nhắn…" title="Hỗ trợ **đậm** và *nghiêng*" rows={1} aria-label="Nội dung tin nhắn" />
              {composer.counter && <small className="is-over">{composer.counter}</small>}</div>
            <IconButton icon="send" tone="primary" label="Gửi" type="submit" disabled={!hydrated || !composer.canSend} />
          </form>}
      </>}
      {lightbox && <div className="ch9-lightbox" role="dialog" aria-modal="true" aria-label="Xem ảnh" onClick={() => setLightbox(null)}>
        <button type="button" className="ch9-lightbox__x" aria-label="Đóng" title="Đóng" onClick={() => setLightbox(null)}><X size={22} aria-hidden="true" /></button>
        <img src={lightbox.src} alt={lightbox.name} onClick={event => event.stopPropagation()} />
      </div>}
    </section>
  </main>
}
