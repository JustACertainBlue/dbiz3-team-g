'use client'

import Link from 'next/link'
import { Fragment, FormEvent, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import type { SessionContext } from '@/lib/auth/session'
import { lastReadSession, readSessionContext } from '@/lib/auth/client-session'
import { canUseChat } from '@/lib/auth/session-view'
import { renderChatMarkdown } from '@/lib/iac/markdown-utils'
import { composerState } from './composer-state'
import { closedNotice } from './close-chat'
import { ACCEPT_ATTRIBUTE, ATTACH_ERROR_TEXT, addFiles, attachState, removeFileAt } from './attach-state'
import AttachmentCard from './AttachmentCard'
import { avatarIds, isTextBubble, senderLabelIds } from './message-view'
import { CalendarDays, Check, ChevronLeft, Clock, CreditCard, MessageSquare, Pencil, Plus, Search, Star, Timer, X } from 'lucide-react'
import IconButton from '@/app/ui-v3/IconButton'
import { hanoiClock } from '@/lib/time/hanoi-time'
import { chatActions, filterChats, groupByDay, incomingNewChat, initials, listPreview, listTime, mergeChatChanges, mergeLatestPage, mergeUpdates, pollKind } from './chat-view'
import { parseBookingRequest } from '@/lib/booking/request-card'
import { eventCardActions, eventCardView, parseBookingEvent, requestCardActions, requestCardView, type BookingState, type CardAction, type CardTone } from '@/lib/booking/booking-event-card'
import { usePolling } from '@/lib/client/use-polling'
import { useHydrated } from '@/app/auth-v3/useHydrated'
import './chat-v9.css'

// Screens COM048 (Tour Agency) and COM065 (Local Provider): F-CHAT-01..05 on /api/iac/chats (spec-IAC FR-001..005);
// the attach dialog is COM125 (Agency) / COM126 (Provider), spec-IAC #49.
// Design wave 4 screen 4: Figma "Màn 4" layout; content per the screen specs (see chat-view.ts).
type ChatEntry = {
  chat_session_id: string; chat_status: 'Active' | 'Closed'; participant_name: string; organization: string; experience_name: string; experience_id?: string
  last_message_preview?: string; last_message_at?: string; last_message_mine?: boolean; last_message_kind?: string; unread_count: number
}
type Attachment = { attachment_id: string; file_name: string; file_type: string; file_size: number }
type Message = {
  message_id: string; message_kind: string; text: string; sender_name: string; sender_user_id: string; sent_at: string;
  experience_id: string; booking_id: string; attachments: Attachment[]
  /** H19: current state of the booking of an automatic card; booking made from a request card ('' when none). */
  booking_state?: BookingState; request_booking_id?: string
}

// H19 B (design 11): icon of each card tone; the colours are in chat-v9.css (.ch9-card--<tone>).
const TONE_ICON: Record<CardTone, typeof Check> = { hold: CalendarDays, edit: Pencil, pay: CreditCard, done: Check, star: Star, cancel: X, system: Timer }

function CardFooter({ actions }: { actions: CardAction[] }) {
  if (!actions.length) return null
  return <div className="ch9-card__ft">{actions.map(action => <Link key={action.label} href={action.href} className={action.kind === 'primary' ? 'ch9-cbtn ch9-cbtn--pri' : 'ch9-cbtn'}>
    {action.label === 'Tạo đặt chỗ từ yêu cầu này' && <Plus size={14} strokeWidth={2.2} aria-hidden="true" />}{action.label}</Link>)}</div>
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
  // Egress round 5: cursors the server returned (never the browser clock) and the poll counter of the safety net.
  const listCursor = useRef('')
  const threadCursor = useRef<{ chatId: string; cursor: string } | null>(null)
  const pollState = useRef<{ count: number; at: number } | null>(null)
  const chatsNow = useRef(chats); chatsNow.current = chats
  const historyNow = useRef(history); historyNow.current = history
  const messageTextNow = useRef(messageText); messageTextNow.current = messageText
  const attachOpenNow = useRef(attachOpen); attachOpenNow.current = attachOpen
  const lastMessageId = history?.message_history[history.message_history.length - 1]?.message_id
  // Open a thread at its newest message; loading older messages does not move the view.
  useEffect(() => { const log = logRef.current; if (log) log.scrollTop = log.scrollHeight }, [history?.chat_session_id, lastMessageId])

  const loadList = useCallback(async () => {
    // The page already knows a session without Chat (Guest, Admin): read it again first and ask for the list only if that changed (Grafana 21/12: 403s).
    const known = lastReadSession()
    if (known && !canUseChat(known)) {
      const current = await readSessionContext()
      if (!canUseChat(current)) { setSession(current); return }
    }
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
    listCursor.current = body.data.poll_cursor ?? ''
    setSelectedId(current => current || requestedId || body.data.chat_list[0]?.chat_session_id || '')
    return body.data.chat_list as ChatEntry[]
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
    threadCursor.current = body.data.poll_cursor ? { chatId, cursor: body.data.poll_cursor } : null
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
  // Egress round 5: a poll asks only for what changed since the server's cursors; the first poll, every 20th one and the
  // one after the tab comes back reload in full as before (pollKind), and so does any answer the client cannot merge.
  const fullLatestPage = useCallback(async (chatId: string) => {
    const response = await fetch(`/api/iac/chats/${encodeURIComponent(chatId)}/messages`, { cache: 'no-store' })
    if (!response.ok) return
    const latest: History & { poll_cursor?: string } = (await response.json()).data
    threadCursor.current = latest.poll_cursor ? { chatId, cursor: latest.poll_cursor } : null
    setHistory(current => current?.chat_session_id === latest.chat_session_id ? mergeLatestPage(current, latest) : current)
    setChats(list => list.map(chat => chat.chat_session_id === latest.chat_session_id ? { ...chat, unread_count: 0 } : chat))
  }, [])
  // BK-01: a new Chat with unread messages (a first booking request) is opened as a reload would, unless the user is writing.
  const openIncoming = (known: ReadonlySet<string>, list: readonly ChatEntry[] | undefined) => {
    const incoming = list ? incomingNewChat(known, list) : ''
    if (!incoming || messageTextNow.current.trim() || attachOpenNow.current) return false
    setSelectedId(incoming)
    return true
  }
  usePolling(async () => {
    const plan = pollKind(pollState.current, Date.now())
    pollState.current = plan.next
    const knownChats = new Set(chatsNow.current.map(chat => chat.chat_session_id))
    if (plan.kind === 'full' || !listCursor.current) {
      if (openIncoming(knownChats, await loadList())) return
      if (selectedId) await fullLatestPage(selectedId)
      return
    }
    // BK-01 (test chéo 20/12): a failed session read no longer drops the whole poll (the new request card then waited for the
    // 5-minute full reload); and when the list says the open Chat changed, its latest page is read in full.
    const [sessionResult, listResponse] = await Promise.all([
      readSessionContext().then(value => ({ ok: true as const, value }), () => ({ ok: false as const })),
      fetch(`/api/iac/chats?since=${encodeURIComponent(listCursor.current)}`, { cache: 'no-store' }),
    ])
    if (sessionResult.ok) setSession(sessionResult.value)
    let openChanged = false
    if (listResponse.ok) {
      const changes = (await listResponse.json()).data
      openChanged = Boolean(selectedId && changes?.changed_chats?.some((chat: { chat_session_id: string }) => chat.chat_session_id === selectedId))
      if (mergeChatChanges(chatsNow.current, changes)) {
        setChats(list => mergeChatChanges(list, changes) ?? list)
        listCursor.current = changes.poll_cursor
      } else if (openIncoming(knownChats, await loadList())) return
    } else if (openIncoming(knownChats, await loadList())) return
    if (!selectedId) return
    const known = threadCursor.current
    if (!known || known.chatId !== selectedId || openChanged) return fullLatestPage(selectedId)
    const response = await fetch(`/api/iac/chats/${encodeURIComponent(selectedId)}/messages?after_cursor=${encodeURIComponent(known.cursor)}`, { cache: 'no-store' })
    if (!response.ok) return
    const updates = (await response.json()).data
    if (!mergeUpdates(historyNow.current, updates)) return fullLatestPage(selectedId)
    setHistory(current => mergeUpdates(current, updates) ?? current)
    threadCursor.current = { chatId: selectedId, cursor: updates.poll_cursor }
    setChats(list => list.map(chat => chat.chat_session_id === selectedId ? { ...chat, unread_count: 0 } : chat))
  }, session === null || canUseChat(session))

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
  const actions = history && selected ? chatActions(session, history.chat_status, { chatSessionId: selected.chat_session_id, experienceId: selected.experience_id ?? '' }) : []
  const viewer = isAgency ? 'agency' as const : 'provider' as const
  const ids = { providerId: session.providerId ?? '', agencyId: session.agencyId ?? '' }
  const openChat = (chatId: string) => {
    setSelectedId(chatId); setThreadOpen(true); resetAttach()
  }

  // H19 A (design 10): full screen under the full-width nav; below 900 px the list or the thread, one at a time (is-thread).
  return <main className={threadOpen ? 'ch9 ch9--full is-thread' : 'ch9 ch9--full'}>
    <aside className="ch9-list" aria-label="Danh sách hội thoại">
      <div className="ch9-list__top"><h1 className="ch9-list__title">Tin nhắn</h1>
      <label className="ch9-search"><span className="ch9-sr">Tìm cuộc trò chuyện</span><Search size={18} aria-hidden="true" />
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Tìm công ty hoặc trải nghiệm" /></label></div>
      {chats.length === 0 && <p className="ch9-empty">Chưa có hội thoại. {isAgency ? 'Agency có thể bắt đầu từ Explore hoặc AI Tour Matching.' : 'Mở Chat từ một Booking.'}</p>}
      {chats.length > 0 && visibleChats.length === 0 && <p className="ch9-empty">Không có hội thoại khớp.</p>}
      <ul>{visibleChats.map(chat => <li key={chat.chat_session_id}>
        <button type="button" className={chat.chat_session_id === selectedId ? 'ch9-item is-selected' : 'ch9-item'} aria-current={chat.chat_session_id === selectedId ? 'true' : undefined} onClick={() => openChat(chat.chat_session_id)}>
          <span className="ch9-avatar" aria-hidden="true">{initials(chat.organization)}</span>
          <span className="ch9-item__body">
            <span className="ch9-item__top"><strong>{chat.organization}</strong><span className="ch9-item__date">{listTime(chat.last_message_at, now)}</span></span>
            <span className="ch9-item__exp">{chat.experience_name || chat.participant_name}{chat.chat_status !== 'Active' ? ' · Đã đóng' : ''}</span>
            <span className="ch9-item__last">
              <span className={chat.unread_count > 0 ? 'ch9-item__preview is-unread' : 'ch9-item__preview'}>{listPreview(chat)}</span>
              {chat.unread_count > 0 && <em className="ch9-unread" aria-label={`${chat.unread_count} tin chưa đọc`}>{chat.unread_count}</em>}
            </span>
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
          <div className="ch9-actions">{actions.map(action => action.key === 'create_booking'
            ? <Link key={action.key} href={action.href} className="ch9-hbtn ch9-hbtn--pri"><Plus size={16} strokeWidth={2} aria-hidden="true" />{action.label}</Link>
            : <Link key={action.key} href={action.href} className="ch9-hbtn">{action.label}</Link>)}</div>
        </header>
        <div className="ch9-log" ref={logRef}>
          {history.has_more_messages && <button type="button" className="ch9-older" onClick={loadOlder}>Tải tin nhắn cũ hơn</button>}
          {history.message_history.length === 0 && <p className="ch9-empty">Chưa có tin nhắn.</p>}
          {groupByDay(history.message_history, now).map(group => {
            const labelled = senderLabelIds(group.items, session.userId)
            const avatars = avatarIds(group.items, session.userId)
            // key = the Hanoi day, so loading older messages or midnight never remounts a day (and re-downloads its thumbnails).
            return <div key={group.date} className="ch9-day">
            <p className="ch9-day__label">{group.label}</p>
            {group.items.map(message => {
              const time = hanoiClock(message.sent_at)
              // H19 B: automatic booking card, wording of this reader's role; buttons (and, H27, the hold line while On hold) follow the booking's CURRENT state.
              const event = message.message_kind === 'Booking Update' ? parseBookingEvent(message.text) : null
              if (event) {
                const view = eventCardView(event, viewer, message.booking_state)
                const Icon = TONE_ICON[view.tone]
                return <div key={message.message_id} className={`ch9-cardrow ch9-cardrow--${view.side}`}>
                  <span className="ch9-card__tag"><Clock size={12} aria-hidden="true" />{view.label}</span>
                  <article className={`ch9-card ch9-card--${view.tone}`} aria-label={view.title}>
                    <div className="ch9-card__hd"><span className="ch9-card__ic" aria-hidden="true"><Icon size={16} strokeWidth={2} /></span><strong>{view.title}</strong></div>
                    <div className="ch9-card__bd">
                      {view.lead && <p>{view.lead}</p>}
                      {view.changes.length > 0 && <div className="ch9-card__chg">{view.changes.map(change => <span key={change.label}>{change.label}:{' '}
                        {'text' in change ? change.text : <><s>{change.before}</s> → <b>{change.after}</b></>}</span>)}</div>}
                      {view.footnote && <small className="ch9-card__foot">{view.footnote}</small>}
                      {view.rows.length > 0 && <dl className="ch9-card__kv">{view.rows.map(row => <Fragment key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></Fragment>)}</dl>}
                      {view.hold && <p className="ch9-card__hold">{view.hold}</p>}
                    </div>
                    <CardFooter actions={eventCardActions(event, viewer, message.booking_state, ids, now)} />
                  </article>
                  {view.side !== 'center' && <time className="ch9-outtime">{time}</time>}
                </div>
              }
              const card = message.message_kind === 'Quote Request' && !isTextBubble(message) ? parseBookingRequest(message.text) : null
              if (card) {
                const own = message.sender_user_id === session.userId
                const view = requestCardView(card, message.sender_name, own)
                return <div key={message.message_id} className={own ? 'ch9-cardrow ch9-cardrow--mine' : 'ch9-cardrow ch9-cardrow--theirs'}>
                  <span className="ch9-card__tag">{view.heading}</span>
                  <article className="ch9-card ch9-card--request" aria-label={view.title}>
                    <div className="ch9-card__hd"><span className="ch9-card__ic" aria-hidden="true"><MessageSquare size={16} strokeWidth={2} /></span><strong>{view.title}</strong></div>
                    <div className="ch9-card__bd"><dl className="ch9-card__kv">{view.rows.map(row => <Fragment key={row.label}><dt>{row.label}</dt><dd>{row.label === 'Trải nghiệm'
                      ? <Link href={`/explore/experiences/${card.experience_id}`}>{row.value}</Link> : row.value}</dd></Fragment>)}</dl></div>
                    <CardFooter actions={requestCardActions(message.message_id, viewer, { createdBookingId: message.request_booking_id ?? '', chatActive: history.chat_status === 'Active' }, ids)} />
                  </article>
                  <time className="ch9-outtime">{time}</time>
                </div>
              }
              // A message is the reader's own when the viewer sent it (sender_user_id; the name is only for display).
              const mine = !message.sender_user_id || message.sender_user_id === session.userId // system messages (no sender) keep the own side, as before
              const hasFiles = message.attachments.length > 0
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
          <label className="ch9-pick">{attachFiles.length ? 'Thêm tệp' : 'Chọn tệp'}
            <input type="file" multiple accept={ACCEPT_ATTRIBUTE} disabled={attaching} onChange={event => {
              // Copy before the reset: clearing the input empties its FileList, and lets the same file be picked again.
              const picked = Array.from(event.target.files ?? [])
              event.target.value = ''
              setAttachFiles(current => addFiles(current, picked))
            }} /></label>
          {attach.rows.length > 0 && <ul>{attach.rows.map((row, index) => <li key={`${row.name}-${index}`} className={row.error ? 'is-invalid' : ''}>
            <strong>{row.name}</strong><span>{row.typeLabel} · {row.sizeLabel}</span>
            <button type="button" className="ch9-file-x" aria-label={`Xóa ${row.name}`} title="Xóa" disabled={attaching} onClick={() => setAttachFiles(current => removeFileAt(current, index))}><X size={16} aria-hidden="true" /></button>{row.error && <em>{row.error}</em>}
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
