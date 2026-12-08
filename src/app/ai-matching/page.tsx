'use client'

import React, { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { AI_FAILURE_TEXT, HANDOFF_FAILURE_TEXT, combineCraftProfiles, groupRecommendationsByCraft, handoffOutcome, matchResultsView, messageOutcome, noMatchText, noMatchView, understoodChips, understoodDateLine, type ApiResult } from './matching-view'
import { RESTRICTED_TEXT } from './ai-matching-access'
import { historyDate, historyTitle } from './history-view'
import { loadTurns, saveTurns, type StorageLike } from './turn-store'
import { hasRecommendationDetails, recommendationCardView, recommendationPriceSummary } from './card-view'
import { additionalSuggestionPrompt } from './suggestion-prompt'
import { resizeChatComposer } from './composer-sizing'
import { useAgencySession } from './agency-name'
import { ArrowUp, Check, ChevronDown, ChevronRight, MessageSquare, Plus, Sparkles } from 'lucide-react'
import CoverImage from '../explore/v3/CoverImage'
import { RESULT_SIZES } from '../explore/v3/image-sizes'
import { vnd } from '../explore/v3/ExperienceCard'
import '../explore/v3/explore-v3.css'
import './ai-matching.css'
import { useHydrated } from '../auth-v3/useHydrated'

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

interface Message {
  id: string
  sender: 'Agency' | 'Assistant'
  text: string
  sent_at: string
  dateLine?: string
  followUpText?: string
  recommendations?: any[]
  recommendationGroups?: string[]
  additionalSuggestions?: any[] // FR-008 (#188): up to 5 after the Top 5
  suggestionsLoaded?: boolean
  suggestionsExhausted?: boolean
  suggestionsUnavailable?: boolean
  relaxationLines?: string[]
  recomputed?: boolean // answer rebuilt by re-running the analysis (no memory of the original on this browser)
  retry?: 'reanalyze' | 'resend'
  retryText?: string
  retryBody?: Record<string, unknown>
}

const browserStorage = (): StorageLike | null => { try { return window.localStorage } catch { return null } }

export default function AiMatchingScreen() {
  const hydrated = useHydrated()
  // Name, role and Agency id come from the server layout: nothing to wait for, no flash of the restricted screen.
  const { name: agencyName, role, agencyId } = useAgencySession()
  const router = useRouter()
  const wanted = useSearchParams().get('session')
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [inputText, setInputText] = useState('')
  // UI v3 (human decision 2026-11-18 #2): Explore / detail pages open this page with ?prompt=…; the text is filled in
  // the input and never sent automatically.
  useEffect(() => {
    const prompt = new URLSearchParams(window.location.search).get('prompt')
    if (prompt) setInputText(prompt.slice(0, 2000))
  }, [])
  const [messages, setMessages] = useState<Message[]>([])
  const [loading, setLoading] = useState(false)
  const [reloading, setReloading] = useState(false)
  const [chips, setChips] = useState<string[]>([])
  const [history, setHistory] = useState<{ session_id: string; title: string; last_activity_at: string }[]>([])
  const [chatStatus, setChatStatus] = useState<Record<string, string>>({})
  const chatStreamRef = useRef<HTMLElement>(null)
  const pendingUserRef = useRef<HTMLDivElement>(null)
  const pendingLoadingRef = useRef<HTMLDivElement>(null)
  const resultsAnchorRef = useRef<HTMLDivElement>(null)
  const shownExperienceIdsRef = useRef<Set<string>>(new Set())
  const [pendingScrollMessageId, setPendingScrollMessageId] = useState<string | null>(null)
  const [resultsOutsideViewport, setResultsOutsideViewport] = useState(false)
  const epochRef = useRef(0) // bumps when another conversation is opened: late answers of the old one are dropped
  const shownRef = useRef<string | null | undefined>(undefined) // session id of the URL the screen shows (null = new)
  const chatInputRef = useRef<HTMLTextAreaElement>(null)

  // First visit and browser back/forward: the URL (?session=<id>) decides which conversation shows. A click on the rail
  // changes the state itself and the URL with router.push, so this effect finds nothing to do.
  useEffect(() => {
    if (role !== 'Agency' || wanted === shownRef.current) return
    if (shownRef.current === undefined) { shownRef.current = wanted; loadHistory(); if (wanted) resumeSession(wanted) }
    else if (wanted) openSession(wanted, false)
    else startNew(false)
  }, [role, wanted])

  useEffect(() => {
    resizeChatComposer(chatInputRef.current, chatStreamRef.current)
  }, [inputText])

  useEffect(() => {
    const resize = () => resizeChatComposer(chatInputRef.current, chatStreamRef.current)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  useIsomorphicLayoutEffect(() => {
    if (!pendingScrollMessageId || !loading) return
    const stream = chatStreamRef.current
    const userMessage = pendingUserRef.current
    const loadingMessage = pendingLoadingRef.current
    if (!stream || !userMessage || !loadingMessage) return

    const streamRect = stream.getBoundingClientRect()
    const bottom = Math.max(
      userMessage.getBoundingClientRect().bottom,
      loadingMessage.getBoundingClientRect().bottom,
    )
    const targetTop = stream.scrollTop + bottom - streamRect.top - stream.clientHeight + 20
    stream.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' })
    setPendingScrollMessageId(null)
  }, [pendingScrollMessageId, loading])

  useEffect(() => {
    const stream = chatStreamRef.current
    if (!stream) return
    const updateResultsVisibility = () => {
      const results = resultsAnchorRef.current
      if (!results) {
        setResultsOutsideViewport(false)
        return
      }
      const viewport = stream.getBoundingClientRect()
      const bounds = results.getBoundingClientRect()
      setResultsOutsideViewport(bounds.bottom > viewport.bottom || bounds.top < viewport.top)
    }

    updateResultsVisibility()
    stream.addEventListener('scroll', updateResultsVisibility, { passive: true })
    window.addEventListener('resize', updateResultsVisibility)
    const observer = typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(updateResultsVisibility)
    observer?.observe(stream)
    if (resultsAnchorRef.current) observer?.observe(resultsAnchorRef.current)
    return () => {
      stream.removeEventListener('scroll', updateResultsVisibility)
      window.removeEventListener('resize', updateResultsVisibility)
      observer?.disconnect()
    }
  }, [messages])

  // A matching session is created when the first message is sent (not when the page or a new conversation opens).
  const initializeSession = async (): Promise<string | null> => {
    try {
      const res = await fetch('/api/ait/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      if (!res.ok) return null
      const data = await res.json()
      const id = (data.matching_session_id || data.session_id) as string
      setSessionId(id)
      shownRef.current = id
      router.replace(`/ai-matching?session=${id}`, { scroll: false })
      return id
    } catch {
      return null
    }
  }

  const resetConversation = () => {
    epochRef.current += 1
    shownExperienceIdsRef.current.clear()
    setMessages([]); setChips([]); setSessionId(null); setChatStatus({}); setInputText('')
    setLoading(false); setReloading(false)
  }
  const openSession = (id: string, push = true) => {
    resetConversation()
    shownRef.current = id
    if (push) router.push(`/ai-matching?session=${id}`, { scroll: false })
    resumeSession(id)
  }
  const startNew = (push = true) => {
    resetConversation()
    shownRef.current = null
    if (push) router.push('/ai-matching', { scroll: false })
  }

  const loadHistory = async () => {
    try {
      const res = await fetch('/api/ait/sessions')
      if (res.ok) setHistory(((await res.json()) as { sessions?: typeof history }).sessions ?? [])
    } catch {
      // The rail stays empty; the screen keeps working.
    }
  }

  // Reopen an earlier conversation. With the memory of this browser every turn shows at once and nothing is analyzed
  // again. Without it (another machine) the stored Agency messages are re-analyzed with retry (adds no message).
  const resumeSession = async (id: string) => {
    const remembered = loadTurns(browserStorage(), agencyId, id)
    if (remembered) {
      setSessionId(id)
      setMessages(remembered.messages as unknown as Message[])
      setChips(remembered.chips)
      for (const message of remembered.messages as unknown as Message[]) {
        for (const item of [...(message.recommendations ?? []), ...(message.additionalSuggestions ?? [])]) {
          if (typeof item.experience_id === 'string') shownExperienceIdsRef.current.add(item.experience_id)
        }
      }
    }
    try {
      const res = await fetch(`/api/ait/sessions/${id}`)
      if (!res.ok) { startNew(); return }
      if (remembered) return
      const data = await res.json() as { session_id: string; messages: { message_id: string; sender: string; text: string; sent_at: string }[] }
      setSessionId(data.session_id)
      const stored = data.messages.filter(m => m.sender === 'Agency')
      setMessages(stored.map(m => ({ id: m.message_id, sender: 'Agency' as const, text: m.text, sent_at: new Date(m.sent_at).toLocaleTimeString() })))
      if (stored.length === 0) return
      setReloading(true)
      try {
        await analyze({ retry: true }, data.session_id)
        setMessages(prev => {
          const last = prev[prev.length - 1]
          return last && last.sender === 'Assistant' && !last.retry ? [...prev.slice(0, -1), { ...last, recomputed: true }] : prev
        })
      } finally { setReloading(false) }
    } catch {
      if (!remembered) startNew()
    }
  }

  // Keep every answered turn (answer, chips, cards) in this browser, newest 20 sessions per agency.
  useEffect(() => {
    const last = messages[messages.length - 1]
    if (!sessionId || !agencyId || loading || !last || last.sender !== 'Assistant' || last.retry) return
    saveTurns(browserStorage(), agencyId, sessionId, { messages: messages as never, chips })
  }, [messages, chips, loading, sessionId, agencyId])

  // Guest Access Guard (BR-001, BR-002)
  if (role === 'Guest') {
    return (
      <div id="guest-access-denied" className="aim aim__guest">
        <div>
          <h2>Chỉ dành cho công ty lữ hành</h2>
          <p>{RESTRICTED_TEXT}</p>
          <a id="switch-to-agency-btn" href="/login?next=/ai-matching" className="aim__btn aim__btn--p">Đăng nhập công ty lữ hành</a>
        </div>
      </div>
    )
  }

  const addAssistant = (message: Omit<Message, 'id' | 'sender' | 'sent_at'>) => {
    const id = `assistant-${Date.now()}`
    setMessages(prev => [
      ...prev,
      { id, sender: 'Assistant', sent_at: new Date().toLocaleTimeString(), ...message },
    ])
    return id
  }

  const postJson = async (url: string, body: unknown): Promise<ApiResult> => {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      return { ok: res.ok, status: res.status, body: await res.json().catch(() => null) }
    } catch {
      return { networkError: true }
    }
  }

  // Analyze a new Agency message, or on Retry the stored conversation without adding a message (#33).
  const analyze = async (body: Record<string, unknown>, idArg: string | null = null) => {
    const epoch = epochRef.current
    setLoading(true)
    try {
      const id = idArg ?? sessionId ?? await initializeSession()
      if (epoch !== epochRef.current) return
      if (!id) { addAssistant({ text: AI_FAILURE_TEXT, retry: 'resend', retryText: typeof body.text === 'string' ? body.text : undefined }); return }
      const result = await postJson(`/api/ait/sessions/${id}/messages`, body)
      if (epoch !== epochRef.current) return
      const outcome = messageOutcome(result)
      // #156: show the date understood so the Agency can correct it.
      if ('body' in result) { const found = understoodChips(result.body); if (found.length > 0) setChips(found) }
      const dateLine = 'body' in result ? understoodDateLine(result.body) ?? undefined : undefined
      if (outcome.kind === 'clarify') {
        const assistantId = addAssistant({
          text: outcome.reply ?? 'Mình sẽ tìm trải nghiệm phù hợp với yêu cầu hiện tại của đoàn.',
          followUpText: outcome.followUpText,
          dateLine,
        })
        await fetchSuggestionsOnly(id, assistantId)
      } else if (outcome.kind === 'match') {
        const intro = [outcome.reply, dateLine].filter(Boolean).join(' ')
        const selectedExperienceId = typeof body.selected_experience_id === 'string'
          ? body.selected_experience_id
          : undefined
        if (outcome.profiles) {
          const combinedProfile = selectedExperienceId
            ? combineCraftProfiles(outcome.profiles.slice(0, 1))
            : combineCraftProfiles(outcome.profiles)
          if (!combinedProfile) {
            addAssistant({ text: AI_FAILURE_TEXT, retry: 'reanalyze' })
            return
          }
          await fetchMatchingResults(combinedProfile, id, undefined, intro, outcome.followUpText ?? '', selectedExperienceId)
        } else {
          await fetchMatchingResults(outcome.profile, id, undefined, intro, outcome.followUpText ?? '', selectedExperienceId)
        }
      } else if (outcome.kind === 'answer') {
        const assistantId = addAssistant({ text: outcome.text })
        await fetchSuggestionsOnly(id, assistantId)
      } else {
        addAssistant({
          text: outcome.text,
          retry: outcome.retry,
          retryText: typeof body.text === 'string' ? body.text : undefined,
          retryBody: body,
        })
      }
    } finally {
      if (epoch === epochRef.current) setLoading(false)
    }
  }

  const handleSendMessage = async (customPrompt?: ReturnType<typeof additionalSuggestionPrompt>) => {
    const textToSend = customPrompt?.displayText || inputText
    if (!textToSend.trim() || loading) return

    const messageId = `msg-${Date.now()}`
    setPendingScrollMessageId(messageId)
    if (customPrompt?.selectedExperienceId) {
      setMessages(prev => prev.map(message => ({
        ...message,
        additionalSuggestions: message.additionalSuggestions?.filter(
          suggestion => suggestion.experience_id !== customPrompt.selectedExperienceId,
        ),
      })))
    }
    setMessages(prev => [...prev, { id: messageId, sender: 'Agency', text: textToSend, sent_at: new Date().toLocaleTimeString() }])
    if (!customPrompt) setInputText('')
    await analyze({
      sender: 'Agency',
      text: textToSend,
      ...(customPrompt ? {
        selected_experience_id: customPrompt.selectedExperienceId,
        additional_context: customPrompt.hiddenInstruction,
      } : {}),
    })
    loadHistory()
  }

  /**
   * Calls the real matching pipeline via the server API. A failure shows the #27 message with Retry;
   * no offline or fabricated result is ever shown (FR-003, BR-017).
   */
  const fetchMatchingResults = async (
    profile: unknown,
    id: string | null = sessionId,
    craftLabel?: string,
    intro?: string,
    followUpText = '',
    selectedExperienceId?: string,
  ) => {
    const epoch = epochRef.current
    const result = await postJson('/api/ait/matching', {
      session_id: id,
      tour_preference_profile: profile,
      exclude_experience_ids: [...shownExperienceIdsRef.current],
      ...(selectedExperienceId ? { selected_experience_id: selectedExperienceId } : {}),
    })
    if (epoch !== epochRef.current) return
    if ('networkError' in result || !result.ok) {
      addAssistant({ text: AI_FAILURE_TEXT, retry: 'reanalyze' })
      return
    }
    const { top: rawTopMatches, additional } = matchResultsView(result.body)
    const topMatches = groupRecommendationsByCraft(rawTopMatches)
    for (const item of [...topMatches, ...additional]) {
      if (typeof item.experience_id === 'string') shownExperienceIdsRef.current.add(item.experience_id)
    }
    const notices = [
      ...(Array.isArray(result.body.missing_crafts) && result.body.missing_crafts.length > 0
        ? [`Chưa có hoạt động phù hợp cho nghề ${result.body.missing_crafts.join(', ')}; không thay bằng hoạt động khác.`]
        : []),
      ...(Array.isArray(result.body.craft_shortfalls) && result.body.craft_shortfalls.length > 0
        ? [`Chưa đủ thẻ cho nghề ${result.body.craft_shortfalls.join(', ')}; không thêm hoạt động nghề khác để lấp quota.`]
        : []),
      ...(result.body.expanded_by_nearest
        ? ['Đang ưu tiên khoảng cách gần nhất nên có thêm lựa chọn ở nghề khác; khoảng cách được nêu trong lý do từng thẻ.']
        : []),
      ...(result.body.same_day_combination === 'conflict'
        ? ['Lịch đã xác nhận cho ngày yêu cầu không cho phép kết hợp các nghề trong cùng ngày.']
        : result.body.same_day_combination === 'unconfirmed'
          ? ['Chưa đủ dữ liệu để xác nhận các nghề có thể kết hợp trong cùng ngày.']
          : []),
    ]
    if (topMatches.length > 0) {
      addAssistant({
        text: [
          intro || (craftLabel
          ? `Gợi ý riêng cho ${craftLabel}, đối chiếu với các xưởng đã xác minh:`
          : 'Mình đã đối chiếu yêu cầu của đoàn với các xưởng đã xác minh. Đây là các trải nghiệm gợi ý:'),
          ...notices,
        ].filter(Boolean).join(' '),
        recommendations: topMatches,
        recommendationGroups: [...new Set(topMatches
          .map(item => item.craft_label)
          .filter((label): label is string => typeof label === 'string' && label.length > 0))],
        additionalSuggestions: additional,
        suggestionsLoaded: true,
        suggestionsExhausted: additional.length === 0,
        followUpText,
      })
    } else {
      // No candidate reaches the constraints or 60/100 → relaxation suggestions (BR-011, FR-012); never show follow-up questions here.
      const view = noMatchView(result.body)
      addAssistant({
        text: [noMatchText(result.body, intro), ...notices].filter(Boolean).join(' '),
        relaxationLines: view.lines,
        additionalSuggestions: [],
        suggestionsLoaded: true,
        suggestionsExhausted: true,
      })
    }
  }

  const fetchSuggestionsOnly = async (id: string, assistantId: string) => {
    const epoch = epochRef.current
    const result = await postJson('/api/ait/matching', {
      session_id: id,
      suggestions_only: true,
      exclude_experience_ids: [...shownExperienceIdsRef.current],
    })
    if (epoch !== epochRef.current) return
    if ('networkError' in result || !result.ok) {
      setMessages(prev => prev.map(message => message.id === assistantId
        ? { ...message, suggestionsLoaded: true, suggestionsUnavailable: true }
        : message))
      return
    }
    const { additional } = matchResultsView(result.body)
    for (const item of additional) {
      if (typeof item.experience_id === 'string') shownExperienceIdsRef.current.add(item.experience_id)
    }
    setMessages(prev => prev.map(message => message.id === assistantId
      ? {
          ...message,
          additionalSuggestions: additional,
          suggestionsLoaded: true,
          suggestionsExhausted: additional.length === 0,
        }
      : message))
  }

  const runHandoff = async (kind: 'quote' | 'chat', experienceId: string, statusKey: string) => {
    if (!sessionId) return
    setChatStatus(prev => ({ ...prev, [statusKey]: kind === 'quote' ? 'Đang gửi yêu cầu báo giá…' : 'Đang mở cuộc trò chuyện…' }))
    const outcome = handoffOutcome(await postJson(`/api/ait/sessions/${sessionId}/${kind}`, { experience_id: experienceId }))
    if (outcome.kind === 'success') router.push(outcome.navigateTo)
    else setChatStatus(prev => ({ ...prev, [statusKey]: outcome.text }))
  }

  const handleRequestQuote = (experienceId: string) => runHandoff('quote', experienceId, experienceId)
  const handleChat = (experienceId: string, providerId: string) => runHandoff('chat', experienceId, providerId)

  const cardOf = recommendationCardView
  const isNew = messages.length === 0 && !loading
  const latestRecommendationId = [...messages].reverse().find(message => message.recommendations?.length)?.id
  const jumpToResults = () => {
    const stream = chatStreamRef.current
    const results = resultsAnchorRef.current
    if (!stream || !results) return
    const streamRect = stream.getBoundingClientRect()
    const resultsRect = results.getBoundingClientRect()
    stream.scrollTo({
      top: Math.max(0, stream.scrollTop + resultsRect.top - streamRect.top - 16),
      behavior: 'smooth',
    })
  }
  const spark = <span className="aim__av" aria-hidden="true"><Sparkles /></span>

  return (
    <div className="aim">
      <aside className="aim__side" aria-label="Các cuộc ghép tour">
        <a className="aim__new" href="/ai-matching" onClick={e => { e.preventDefault(); startNew() }}><Plus aria-hidden="true" />Cuộc ghép tour mới</a>
        {history.length > 0 && <>
          <p className="aim__shead">Gần đây <ChevronDown aria-hidden="true" /></p>
          <ul className="aim__hist">
            {history.map(item => (
              <li key={item.session_id}>
                <a href={`/ai-matching?session=${item.session_id}`} onClick={e => { e.preventDefault(); openSession(item.session_id) }} className={item.session_id === sessionId ? 'aim__cur' : undefined} aria-current={item.session_id === sessionId ? 'page' : undefined}>
                  {historyTitle(item.title)}<span>{historyDate(item.last_activity_at)}</span>
                </a>
              </li>
            ))}
          </ul>
        </>}
      </aside>

      <div className="aim__pane">
        {isNew ? (
          <section className="aim__col aim__stream aim__empty" aria-label="Bắt đầu ghép tour">
            <h1 className="aim__hello"><Sparkles aria-hidden="true" />Chào {agencyName || 'bạn'}, đoàn tiếp theo cần gì?</h1>
            <div className="aim__sugg">
            {/* Mockup 22 examples: they fill the input and are never sent automatically. */}
            {['25 học sinh, muốn tự làm sản phẩm', 'Khách Hàn Quốc 15 người', 'Team building 30 người', 'Tour nửa ngày, dưới 200.000 ₫/khách'].map(text => <button key={text} type="button" className="aim__sg" onClick={() => setInputText(text)}><Sparkles aria-hidden="true" />{text}</button>)}
            </div>
          </section>
        ) : (
          <>
            <div className="aim__top">
              <div className="aim__col aim__topin">
                <h1 className="aim__h1">Ghép tour AI</h1>
                {chips.length > 0 && <><span className="aim__sub">AI đã hiểu:</span>{chips.map(chip => <span key={chip} className="aim__chip">{chip}</span>)}</>}
                {resultsOutsideViewport && (
                  <button type="button" className="aim__btn aim__btn--p aim__result-jump" onClick={jumpToResults}>
                    Xem kết quả
                  </button>
                )}
              </div>
            </div>

            <section ref={chatStreamRef} className="aim__col aim__stream" aria-label="Cuộc trò chuyện với AI">
              {messages.map(msg => msg.sender === 'Agency' ? (
                <div
                  key={msg.id}
                  ref={msg.id === pendingScrollMessageId ? pendingUserRef : undefined}
                  className="aim__me"
                >
                  {msg.text}
                </div>
              ) : (
                <div
                  key={msg.id}
                  className="aim__ai"
                  style={msg.recommendations?.length ? { width: '100%' } : undefined}
                >
                  {spark}
                  <div className="aim__b">
                    <p>{msg.text}</p>
                    {msg.recomputed && <p className="aim__cap">Gợi ý được tính lại theo giá và lịch hiện tại.</p>}
                    {msg.dateLine && <p id="understood-date" className="aim__date">{msg.dateLine}</p>}

                    {msg.retry && (
                      <button
                        id="retry-analysis-btn"
                        className="aim__btn aim__btn--p aim__retry"
                        onClick={() => analyze(
                          msg.retry === 'resend'
                            ? (msg.retryBody ?? { sender: 'Agency', text: msg.retryText ?? '' })
                            : { ...(msg.retryBody ?? {}), retry: true },
                        )}
                        disabled={loading}
                      >
                        Thử lại
                      </button>
                    )}

                    {msg.relaxationLines && msg.relaxationLines.length > 0 && (
                      <ul id="relaxation-suggestions" className="aim__list">
                        {msg.relaxationLines.map(line => <li key={line}>{line}</li>)}
                      </ul>
                    )}

                    {msg.recommendations && msg.recommendations.length > 0 && (
                      <div
                        id="recommendations-container"
                        ref={msg.id === latestRecommendationId ? resultsAnchorRef : undefined}
                        className="aim__cards"
                      >
                        {msg.recommendations.map((rec, index) => {
                          const view = cardOf(rec)
                          const price = view.price
                          const priceSummary = recommendationPriceSummary(price, view.pricePerPerson, rec.group_size)
                          const metadata = [view.duration, view.capacity, view.booking, ...view.extraTags, view.distance].filter(Boolean)
                          const quoteStatus = chatStatus[rec.experience_id]
                          const chatStatusForProvider = chatStatus[rec.provider_id]
                          const previous = msg.recommendations?.[index - 1]
                          const startsCraftGroup = Boolean(rec.craft_label)
                            && (index === 0 || previous?.craft_label !== rec.craft_label)

                          return (
                            <React.Fragment key={rec.experience_id}>
                            {startsCraftGroup && msg.recommendationGroups?.includes(rec.craft_label) && (
                              <h3 className="aim__craft-group">{rec.craft_label}</h3>
                            )}
                            <article className="aim__card">
                              <div className="aim__card-row">
                                <Link href={view.href} className="aim__card-image" aria-label={`Xem ${view.name}`}>
                                  <CoverImage
                                    image={view.image}
                                    fallback={view.fallbackImage}
                                    alt={view.name}
                                    sizes={RESULT_SIZES}
                                    priority="lazy"
                                  />
                                </Link>

                                <div className="aim__card-main">
                                  <div className="aim__card-heading">
                                    <Link href={view.href} className="aim__card-title">{view.name}</Link>
                                  </div>
                                  <p className="aim__card-location">
                                    {view.villageId
                                      ? <Link href={`/village/${view.villageId}`}>{view.where}</Link>
                                      : view.where}
                                    {view.providerName && <> · {view.providerName}</>}
                                  </p>
                                  {metadata.length > 0 && <p className="aim__card-meta">{metadata.join(' · ')}</p>}
                                </div>

                                <div className="aim__card-price" aria-label="Giá trải nghiệm">
                                  {priceSummary && (
                                    <>
                                      <span className="aim__price-label">{priceSummary.label}</span>
                                      <strong className="aim__price-current">{vnd(priceSummary.primary)}/người</strong>
                                      {priceSummary.estimate !== null && priceSummary.guests !== null && (
                                        <span className="aim__price-perguest">
                                          Ước tính ~{vnd(priceSummary.estimate)} cho {priceSummary.guests} người
                                        </span>
                                      )}
                                    </>
                                  )}
                                  {view.included && <p className="aim__included">Đã gồm vật liệu và người hướng dẫn</p>}
                                </div>
                              </div>

                              <div className="aim__card-bottom">
                                <div className="aim__card-actions">
                                  <button
                                    id={`chat-btn-${rec.provider_id}`}
                                    className="aim__btn aim__btn--s aim__card-action"
                                    onClick={() => handleChat(rec.experience_id, rec.provider_id)}
                                  >
                                    <MessageSquare aria-hidden="true" /><span>Chat</span>
                                  </button>
                                  <Link className="aim__btn aim__btn--p aim__card-action aim__card-action--primary" href={view.scheduleHref}>
                                    Xem lịch trống <ChevronRight aria-hidden="true" />
                                  </Link>
                                  <button
                                    className="aim__btn aim__btn--s aim__card-action"
                                    onClick={() => handleRequestQuote(rec.experience_id)}
                                  >
                                    Xin báo giá
                                  </button>
                                </div>
                              </div>

                              {hasRecommendationDetails(view) && (
                                <details className="aim__card-details">
                                  <summary>Vì sao hợp và điểm nổi bật</summary>
                                  <div className="aim__details-content">
                                    {view.why.trim() && <p className="aim__details-why"><strong>Vì sao hợp:</strong> {view.why.trim()}</p>}
                                    {view.highlights.length > 0 && (
                                      <ul className="aim__card-highlights" aria-label="Điểm nổi bật">
                                        {view.highlights.map(text => <li key={text}><Check aria-hidden="true" /><span>{text}</span></li>)}
                                      </ul>
                                    )}
                                  </div>
                                </details>
                              )}

                              {chatStatusForProvider && (
                                <div className="aim__status">
                                  {chatStatusForProvider === HANDOFF_FAILURE_TEXT ? (
                                    <>{HANDOFF_FAILURE_TEXT}{' '}<button className="handoff-retry-btn" onClick={() => handleChat(rec.experience_id, rec.provider_id)}>Thử lại</button></>
                                  ) : chatStatusForProvider}
                                </div>
                              )}
                              {quoteStatus && (
                                <div className="aim__status">
                                  {quoteStatus === HANDOFF_FAILURE_TEXT ? (
                                    <>{HANDOFF_FAILURE_TEXT}{' '}<button className="handoff-retry-btn" onClick={() => handleRequestQuote(rec.experience_id)}>Thử lại</button></>
                                  ) : quoteStatus}
                                </div>
                              )}
                            </article>
                            </React.Fragment>
                          )
                        })}
                      </div>
                    )}

                    {msg.suggestionsLoaded && (
                      <section className="aim__suggestions" aria-label="Gợi ý thêm">
                        <h4>Gợi ý thêm</h4>
                        {msg.additionalSuggestions && msg.additionalSuggestions.length > 0 ? (
                          <ul>
                            {msg.additionalSuggestions.map(rec => (
                              <li key={rec.experience_id}>
                                <button
                                  type="button"
                                  className="aim__suggestion"
                                  onClick={() => handleSendMessage(additionalSuggestionPrompt(rec))}
                                  disabled={loading}
                                >
                                  <span>{rec.experience_name || 'Trải nghiệm được gợi ý'} · {rec.provider_name || 'Xưởng đã xác minh'}</span>
                                  <ChevronRight aria-hidden="true" />
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p>{msg.suggestionsUnavailable
                            ? 'Chưa tải được gợi ý thêm.'
                            : msg.suggestionsExhausted
                              ? 'Đã hết gợi ý phù hợp với tiêu chí hiện tại.'
                              : 'Chưa có gợi ý thêm.'}</p>
                        )}
                      </section>
                    )}
                    {msg.followUpText && <p className="aim__followup-text">{msg.followUpText}</p>}
                  </div>
                </div>
              ))}

              {loading && <div ref={pendingLoadingRef} className="aim__loading"><span className="aim__dot" />{reloading ? 'Đang tải lại gợi ý…' : 'AI đang phân tích yêu cầu và đối chiếu các trải nghiệm đã xác minh…'}</div>}
              <div className="aim__scroll-spacer" aria-hidden="true" />
            </section>
          </>
        )}

        <div className="aim__col aim__dock">
          <form
            className="aim__comp"
            method="post"
            onSubmit={e => {
              e.preventDefault()
              handleSendMessage()
            }}
          >
            <textarea
              id="matching-prompt-input"
              value={inputText}
              maxLength={2000}
              rows={1}
              ref={chatInputRef}
              aria-label="Tin nhắn cho Ghép tour AI"
              onChange={e => setInputText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSendMessage() } }}
              placeholder={isNew ? 'Kể về đoàn của bạn, hoặc hỏi trực tiếp về làng nghề…' : 'Hỏi thêm hoặc sửa yêu cầu…'}
            />
            <button id="send-message-btn" type="submit" className="aim__send" aria-label="Gửi" disabled={!hydrated || !inputText.trim() || loading}><ArrowUp aria-hidden="true" /></button>
          </form>
          <p className="aim__note">{isNew
            ? 'AI gợi ý trải nghiệm phù hợp; bạn có thể bổ sung thông tin sau.'
            : 'AI có thể gợi ý chưa đúng. Kiểm tra lịch và giá ở trang trải nghiệm trước khi gửi yêu cầu.'}</p>
        </div>
      </div>
    </div>
  )
}
