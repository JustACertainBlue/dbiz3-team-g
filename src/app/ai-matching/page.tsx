'use client'

import React, { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { AI_FAILURE_TEXT, HANDOFF_FAILURE_TEXT, combineCraftProfiles, groupRecommendationsByCraft, handoffOutcome, matchResultsView, matchingNotices, messageOutcome, nextOptionsView, noMatchText, noMatchView, pendingReasonJob, type NextOptionView, understoodDateLine, withArrivedReasons, writerStreamEvent, type WriterStreamEvent } from './matching-view'
import { RESTRICTED_TEXT } from './ai-matching-access'
import { historyDate, historyTitle } from './history-view'
import { READING_TEXT, SEARCHING_TEXT, WRITING_TEXT, replaySteps, thinkingView, type ThinkingView } from './thinking'
import { loadTurns, saveTurns, type StorageLike } from './turn-store'
import { bookingContextFromProfile, hasRecommendationDetails, recommendationCardView, recommendationPriceSummary } from './card-view'
import { additionalSuggestionPrompt } from './suggestion-prompt'
import { resizeChatComposer } from './composer-sizing'
import { postJsonWithTimeout } from './request'
import { RECENT_SHOWN_TURNS } from '@/lib/ait/recent-shown'
import { useAgencySession } from './agency-name'
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, MessageSquare, Plus, Sparkles, SquarePen, X } from 'lucide-react'
import CoverImage from '../explore/v3/CoverImage'
import TourRoute from './TourRoute'
import { settledTour, tourChoice, tourReply, type Tour } from '@/lib/ait/tour-choice'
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
  additionalSuggestions?: any[] // FR-008 (#188): up to 5 after the Top 5
  tourOrigin?: string // pickup of this answer, the start of a tour through its villages
  tour?: Tour // only after the Agency settled on villages ("chốt 3 làng này")
  relaxationLines?: string[]
  nextOptions?: NextOptionView[] // TC-UI-32: another craft or a left-out village, tapped instead of typed
  thinking?: ThinkingView // what the search did: one closed line, the steps on click
  recomputed?: boolean // answer rebuilt by re-running the analysis (no memory of the original on this browser)
  retry?: 'reanalyze' | 'resend'
  retryText?: string
  retryBody?: Record<string, unknown>
}

/** How long the page waits for the written reply before showing the short one (writer p50 3.6 s with reasons, 17/12;
 * the reply alone is shorter). */
// A streamed reply whose first sentence is later than this is not shown; the short reply is shown instead.
const FIRST_SENTENCE_WAIT_MS = 4500
const STREAM_TIMEOUT_MS = 30_000
/** A reply appears a few words at a time: 3 words every 45 ms (about 65 words a second). */
const TYPE_WORDS_PER_STEP = 3
const TYPE_STEP_MS = 45
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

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
  const [thinkingText, setThinkingText] = useState(READING_TEXT)
  const [history, setHistory] = useState<{ session_id: string; title: string; last_activity_at: string }[]>([])
  // Phone only (below 900px): "Gần đây" is a drawer, closed until the menu button is tapped. On desktop it is always the left column.
  const [historyOpen, setHistoryOpen] = useState(false)
  const [phone, setPhone] = useState(false)
  const drawerRef = useRef<HTMLElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const closeHistory = () => { setHistoryOpen(false); menuButtonRef.current?.focus() }
  useEffect(() => {
    const query = window.matchMedia('(max-width: 899px)')
    const update = () => { setPhone(query.matches); if (!query.matches) setHistoryOpen(false) }
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  useEffect(() => { if (historyOpen) drawerRef.current?.querySelector<HTMLElement>('button, a')?.focus() }, [historyOpen])
  /** The open drawer keeps the keyboard focus; Escape closes it. */
  const drawerKeys = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!historyOpen) return
    if (event.key === 'Escape') { closeHistory(); return }
    if (event.key !== 'Tab') return
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button, a')]
    const edge = event.shiftKey ? items[0] : items[items.length - 1]
    if (document.activeElement !== edge) return
    event.preventDefault()
    ;(event.shiftKey ? items[items.length - 1] : items[0]).focus()
  }
  const [chatStatus, setChatStatus] = useState<Record<string, string>>({})
  const chatStreamRef = useRef<HTMLElement>(null)
  const pendingUserRef = useRef<HTMLDivElement>(null)
  const pendingLoadingRef = useRef<HTMLDivElement>(null)
  // Cards of the last two answers only (jade 18/12): "còn chỗ khác không" skips what was just shown, but a craft asked about
  // again later shows its workshops again instead of running out after 5–6 questions.
  const shownTurnsRef = useRef<string[][]>([])
  const [typingId, setTypingId] = useState<string | null>(null)
  const rememberShown = (items: Array<{ experience_id?: unknown }>) => {
    const ids = items.map(item => item.experience_id).filter((id): id is string => typeof id === 'string')
    shownTurnsRef.current = [...shownTurnsRef.current, ids].slice(-RECENT_SHOWN_TURNS)
  }
  const recentShown = () => [...new Set(shownTurnsRef.current.flat())]
  const [pendingScrollMessageId, setPendingScrollMessageId] = useState<string | null>(null)
  const epochRef = useRef(0) // bumps when another conversation is opened: late answers of the old one are dropped
  const shownRef = useRef<string | null | undefined>(undefined) // session id of the URL the screen shows (null = new)
  const chatInputRef = useRef<HTMLTextAreaElement>(null)
  // The "go to the latest message" arrow shows only when the conversation is scrolled away from its end.
  const [awayFromEnd, setAwayFromEnd] = useState(false)
  const updateAwayFromEnd = () => {
    const stream = chatStreamRef.current
    setAwayFromEnd(Boolean(stream && stream.scrollHeight - stream.scrollTop - stream.clientHeight > 120))
  }
  useEffect(() => { updateAwayFromEnd() }, [messages, loading])
  // Request Quote and Chat open Messages: load that page ahead so the switch is quick (TC-UI-33; production builds only).
  useEffect(() => { router.prefetch?.('/messages') }, [router])
  const scrollToEnd = () => {
    const stream = chatStreamRef.current
    if (stream) stream.scrollTo({ top: stream.scrollHeight, behavior: 'smooth' })
  }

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
    shownTurnsRef.current = []
    setMessages([]); setSessionId(null); setChatStatus({}); setInputText('')
    setLoading(false); setReloading(false)
    if (historyOpen) closeHistory()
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
      for (const message of (remembered.messages as unknown as Message[]).filter(item => item.sender === 'Assistant')) {
        rememberShown([...(message.recommendations ?? []), ...(message.additionalSuggestions ?? [])])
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

  // Keep every answered turn (answer and cards) in this browser, newest 20 sessions per agency.
  useEffect(() => {
    const last = messages[messages.length - 1]
    if (!sessionId || !agencyId || loading || !last || last.sender !== 'Assistant' || last.retry) return
    saveTurns(browserStorage(), agencyId, sessionId, { messages: messages as never })
  }, [messages, loading, sessionId, agencyId])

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

  /** Fills an assistant message already on screen (the intro shown before matching), or adds a new one. */
  const settleAssistant = (id: string | undefined, message: Omit<Message, 'id' | 'sender' | 'sent_at'>) => {
    if (!id) return addAssistant(message)
    setMessages(prev => prev.map(item => item.id === id ? { ...item, ...message } : item))
    return id
  }

  /** Shows a reply a few words at a time, like a written answer arriving (jade 18/12). Resolves when it is all shown;
   * a new conversation (epoch) stops it. With `from`, the text already on screen stays and only the rest is typed; with
   * `hold`, the caller keeps the loading line hidden between pieces (a streamed reply). */
  const typeOut = async (id: string, text: string, epoch: number, options: { from?: string; hold?: boolean } = {}) => {
    const words = text.split(/(\s+)/)
    const start = options.from ? Math.min(words.length, options.from.split(/(\s+)/).length) : 0
    setTypingId(id)
    try {
      for (let shown = start; shown < words.length;) {
        if (epoch !== epochRef.current) return
        shown = Math.min(words.length, shown + TYPE_WORDS_PER_STEP * 2)
        const part = words.slice(0, shown).join('')
        setMessages(prev => prev.map(message => message.id === id ? { ...message, text: part } : message))
        if (shown < words.length) await wait(TYPE_STEP_MS)
      }
    } finally {
      if (!options.hold) setTypingId(current => current === id ? null : current)
    }
  }

  /** Shows the steps of the finished search one after another on the loading line; the reply is being written meanwhile. */
  const replayThinking = async (thinking: ThinkingView | undefined, epoch: number, ready: Promise<void>) => {
    await replaySteps(thinking?.steps ?? [], setThinkingText, ready, () => epoch === epochRef.current)
    if (epoch === epochRef.current) setThinkingText(WRITING_TEXT)
  }

  // Analyze a new Agency message, or on Retry the stored conversation without adding a message (#33).
  const analyze = async (body: Record<string, unknown>, idArg: string | null = null) => {
    const epoch = epochRef.current
    setThinkingText(READING_TEXT)
    setLoading(true)
    try {
      const id = idArg ?? sessionId ?? await initializeSession()
      if (epoch !== epochRef.current) return
      if (!id) {
        addAssistant({
          text: AI_FAILURE_TEXT,
          retry: 'resend',
          retryText: typeof body.text === 'string' ? body.text : undefined,
          retryBody: body,
        })
        return
      }
      const result = await postJsonWithTimeout(`/api/ait/sessions/${id}/messages`, body)
      if (epoch !== epochRef.current) return
      const outcome = messageOutcome(result)
      // A different group: cards shown for the previous one may suit this one too.
      if ('body' in result && result.body?.extraction?.new_request === true) shownTurnsRef.current = []
      // #156: show the date understood so the Agency can correct it.
      const dateLine = 'body' in result ? understoodDateLine(result.body) ?? undefined : undefined
      if (outcome.kind === 'clarify') {
        // Suggestions are asked for at once; the reply appears first, then the date line and the question.
        const assistantId = addAssistant({ text: '' })
        const typing = typeOut(assistantId, [outcome.weather, outcome.reply ?? 'Mình sẽ tìm trải nghiệm phù hợp với yêu cầu hiện tại của đoàn.'].filter(Boolean).join(' '), epoch)
        const suggestions = fetchSuggestionsOnly(id, assistantId, typing)
        await typing
        setMessages(prev => prev.map(message => message.id === assistantId ? { ...message, followUpText: outcome.followUpText, dateLine } : message))
        await suggestions
      } else if (outcome.kind === 'match') {
        const intro = [outcome.reply, dateLine].filter(Boolean).join(' ')
        // Cards already shown are left out only when the Agency asks for more without changing anything; after a
        // change (budget, date, group) they may fit again and are shown again.
        const changed = 'body' in result ? result.body?.extraction?.changed_slots : undefined
        const excludeShown = !Array.isArray(changed) || changed.length === 0
        // jade 18/12: nothing is shown before the answer is ready, so the reply on top never changes while the Agency
        // already reads the cards below it (order: reply → cards with "Vì sao hợp" → Gợi ý thêm → next question).
        const introId: string | undefined = undefined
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
          await fetchMatchingResults(combinedProfile, id, undefined, intro, outcome.followUpText ?? '', selectedExperienceId, introId, excludeShown, outcome.weather)
        } else {
          await fetchMatchingResults(outcome.profile, id, undefined, intro, outcome.followUpText ?? '', selectedExperienceId, introId, excludeShown, outcome.weather)
        }
      } else if (outcome.kind === 'answer' && outcome.tour) {
        // "Chỉ đường đi": the way under the reply, and no new suggestions.
        const settled = settledTour(outcome.tour, messages)
        const text = settled ? `Đây là đường đi của tuyến bạn đã chốt, đón ở ${settled.origin}.` : outcome.text
        const assistantId = addAssistant({ text: '' })
        await typeOut(assistantId, text, epoch)
        if (epoch === epochRef.current) settleAssistant(assistantId, { text, tour: settled ?? outcome.tour })
      } else if (outcome.kind === 'answer') {
        const assistantId = addAssistant({ text: '' })
        const typing = typeOut(assistantId, outcome.text, epoch)
        const suggestions = fetchSuggestionsOnly(id, assistantId, typing)
        await typing
        await suggestions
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

  /** The Agency settled on suggested villages: answered here, from the cards and the stored roads, without the model. */
  const showTour = async (tour: Tour) => {
    const epoch = epochRef.current
    setThinkingText('Đang ghép tuyến…')
    setLoading(true)
    try {
      await wait(500) // the sent message is on screen and scrolled to before the answer comes
      if (epoch !== epochRef.current) return
      const id = addAssistant({ text: '' })
      await typeOut(id, tourReply(tour), epoch)
      if (epoch === epochRef.current) settleAssistant(id, { text: tourReply(tour), tour })
    } finally {
      if (epoch === epochRef.current) setLoading(false)
    }
  }

  const handleSendMessage = async (customPrompt?: Pick<ReturnType<typeof additionalSuggestionPrompt>, 'displayText'> & Partial<ReturnType<typeof additionalSuggestionPrompt>>) => {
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
    // Tap options answer the latest reply only; once the Agency writes again they are gone.
    setMessages(prev => [...prev.map(message => message.nextOptions ? { ...message, nextOptions: undefined } : message), { id: messageId, sender: 'Agency', text: textToSend, sent_at: new Date().toLocaleTimeString() }])
    if (!customPrompt) setInputText('')
    const tour = customPrompt ? null : tourChoice(textToSend, messages)
    if (tour) { await showTour(tour); return }
    await analyze({
      sender: 'Agency',
      text: textToSend,
      ...(customPrompt?.selectedExperienceId ? {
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
    introId?: string,
    excludeShown = true,
    weather?: string, // the forecast: shown first as it is, never rewritten by the writing model
  ) => {
    const epoch = epochRef.current
    setThinkingText(SEARCHING_TEXT)
    const result = await postJsonWithTimeout('/api/ait/matching', {
      session_id: id,
      tour_preference_profile: profile,
      exclude_experience_ids: excludeShown ? recentShown() : [],
      ...(excludeShown ? {} : { include_shown: true }),
      ...(selectedExperienceId ? { selected_experience_id: selectedExperienceId } : {}),
      defer_reasons: true,
    })
    if (epoch !== epochRef.current) return
    if ('networkError' in result || !result.ok) {
      addAssistant({ text: AI_FAILURE_TEXT, retry: 'reanalyze' })
      return
    }
    const thinking = thinkingView(result.body)
    let answerReady!: () => void
    const thought = replayThinking(thinking, epoch, new Promise<void>(resolve => { answerReady = resolve }))
    const { top: rawTopMatches, additional } = matchResultsView(result.body)
    const topMatches = groupRecommendationsByCraft(rawTopMatches)
    rememberShown([...topMatches, ...additional])
    const notices = matchingNotices(result.body, topMatches, { selectedExperience: Boolean(selectedExperienceId) })
    if (topMatches.length > 0) {
      const jobId = pendingReasonJob(result.body)
      // Only the reply part of the intro is rewritten; the "AI hiểu ngày đi là …" line after it stays as it is.
      const replyLead = intro ? intro.split(' AI hiểu ngày đi là ')[0] : undefined
      const baseIntro = intro || (craftLabel
        ? `Gợi ý riêng cho ${craftLabel}, đối chiếu với các xưởng đã xác minh:`
        : 'Mình đã đối chiếu yêu cầu của đoàn với các xưởng đã xác minh. Đây là các trải nghiệm gợi ý:')
      const lead = replyLead && baseIntro.startsWith(replyLead) ? replyLead : baseIntro
      const afterLead = lead === baseIntro ? '' : baseIntro.slice(lead.length)
      // jade 18/12, "stream thật, kiểm từng câu": the written reply arrives sentence by sentence as the model writes it,
      // each sentence checked on the server, and is typed out as it comes; then the cards; each card's "Vì sao hợp" is
      // filled as soon as its line is written; then "Gợi ý thêm" and the question. When the first sentence is late, or
      // nothing passes the checks, the short reply is shown instead and later sentences are not added.
      let assistantId: string | undefined
      let typed = ''
      let chain: Promise<void> = thought
      let introState: 'waiting' | 'streaming' | 'done' = 'waiting'
      let cardsShown = false
      let note = ''
      const arrived: Record<string, string> = {}
      const say = (piece: string) => {
        answerReady()
        const text = piece.trim()
        if (!text) return
        chain = chain.then(async () => {
          if (epoch !== epochRef.current) return
          if (!assistantId) assistantId = settleAssistant(introId, { text: '', thinking })
          const before = typed
          typed = before ? `${before} ${text}` : text
          await typeOut(assistantId, typed, epoch, { from: before, hold: true })
        })
      }
      let cardsReady!: () => void
      const cardsDone = new Promise<void>(resolve => { cardsReady = resolve })
      const finishIntro = (written: boolean) => {
        if (introState === 'done') return
        if (!written && introState === 'waiting') say(lead)
        introState = 'done'
        say([afterLead, ...notices].filter(Boolean).join(' '))
        chain = chain.then(() => {
          if (epoch !== epochRef.current) return
          if (!assistantId) assistantId = settleAssistant(introId, { text: '', thinking })
          const shownId = assistantId
          setMessages(prev => prev.map(message => message.id === shownId
            ? {
                ...message,
                recommendations: withArrivedReasons(topMatches, arrived),
                additionalSuggestions: withArrivedReasons(additional, arrived),
                tourOrigin: typeof result.body?.tour_origin === 'string' ? result.body.tour_origin : undefined,
                followUpText: [followUpText, note].filter(Boolean).join(' '),
              }
            : message))
          cardsShown = true
        }).finally(() => {
          if (assistantId) setTypingId(current => current === assistantId ? null : current)
          cardsReady()
        })
      }
      const onEvent = (event: WriterStreamEvent) => {
        if (epoch !== epochRef.current) return
        if (event.type === 'intro' && introState !== 'done') {
          introState = 'streaming'
          say(event.text)
        } else if (event.type === 'intro_done') {
          finishIntro(event.written)
        } else if (event.type === 'note') {
          note = event.text
          if (cardsShown && assistantId) {
            const shownId = assistantId
            setMessages(prev => prev.map(message => message.id === shownId
              ? { ...message, followUpText: [message.followUpText, event.text].filter(Boolean).join(' ') }
              : message))
          }
        } else if (event.type === 'reason') {
          arrived[event.experience_id] = event.text
          if (cardsShown && assistantId) {
            const shownId = assistantId
            const one = { [event.experience_id]: event.text }
            setMessages(prev => prev.map(message => message.id === shownId
              ? { ...message, recommendations: withArrivedReasons(message.recommendations, one), additionalSuggestions: withArrivedReasons(message.additionalSuggestions, one) }
              : message))
          }
        }
      }
      if (weather) say(weather)
      if (id && jobId) {
        if (!replyLead) finishIntro(false)
        const late = setTimeout(() => { if (introState === 'waiting' && epoch === epochRef.current) finishIntro(false) }, FIRST_SENTENCE_WAIT_MS)
        void streamWriter(id, jobId, replyLead, followUpText, onEvent).then(async streamed => {
          clearTimeout(late)
          if (epoch !== epochRef.current) return
          finishIntro(false)
          if (streamed) return
          // The stream could not be opened: the reasons are asked for in one answer, as before.
          const whole = await requestReasons(id, jobId, undefined, undefined, 'reasons')
          for (const [experienceId, text] of Object.entries(whole?.reasons ?? {})) {
            if (typeof text === 'string' && text) onEvent({ type: 'reason', experience_id: experienceId, text })
          }
        })
      } else {
        finishIntro(false)
      }
      await cardsDone
    } else {
      // No candidate reaches the constraints or 60/100 → relaxation suggestions (BR-011, FR-012); never show follow-up questions here.
      const view = noMatchView(result.body)
      // The reply first (a few words at a time), then the no-match explanation's options.
      answerReady()
      await thought
      if (epoch !== epochRef.current) return
      const assistantId = settleAssistant(introId, { text: '', thinking })
      await typeOut(assistantId, [weather, intro, noMatchText(result.body), ...notices].filter(Boolean).join(' '), epoch)
      if (epoch !== epochRef.current) return
      setMessages(prev => prev.map(message => message.id === assistantId
        ? { ...message, relaxationLines: view.lines, nextOptions: nextOptionsView(result.body), additionalSuggestions: [] }
        : message))
    }
  }

  /** The written reply, the reasons and the line after the cards (null on failure: the instant ones stay). */
  const requestReasons = async (id: string, jobId: string, intro?: string, followUp?: string, part?: 'intro' | 'reasons'): Promise<{ reasons?: Record<string, unknown>; naturalIntro?: string; followNote?: string } | null> => {
    const result = await postJsonWithTimeout('/api/ait/matching/reasons', { session_id: id, job_id: jobId, ...(part ? { part } : {}), ...(intro ? { intro, ...(followUp ? { follow_up: followUp } : {}) } : {}) })
    if ('networkError' in result || !result.ok) return null
    const reasons = result.body?.reasons
    return {
      ...(reasons && typeof reasons === 'object' ? { reasons: reasons as Record<string, unknown> } : {}),
      // AI matching v2: a natural reply written with the reasons replaces the short one.
      ...(typeof result.body?.intro === 'string' ? { naturalIntro: result.body.intro } : {}),
      // Step 4: one line after the cards (a suggestion while the machine still asks, else an open question).
      ...(typeof result.body?.follow_note === 'string' ? { followNote: result.body.follow_note } : {}),
    }
  }

  /** Reads the streamed reply and reasons (NDJSON, one event per line). False when the stream could not be opened. */
  const streamWriter = async (id: string, jobId: string, intro: string | undefined, followUp: string, onEvent: (event: WriterStreamEvent) => void): Promise<boolean> => {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), STREAM_TIMEOUT_MS)
    try {
      const response = await fetch('/api/ait/matching/reasons/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: id, job_id: jobId, ...(intro ? { intro, ...(followUp ? { follow_up: followUp } : {}) } : {}) }),
        signal: controller.signal,
      })
      if (!response.ok || !response.body) return false
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      const handle = (line: string) => {
        const event = writerStreamEvent(line)
        if (event) onEvent(event)
      }
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let newline: number
        while ((newline = buffer.indexOf('\n')) >= 0) {
          handle(buffer.slice(0, newline))
          buffer = buffer.slice(newline + 1)
        }
      }
      handle(buffer)
      return true
    } catch {
      return false
    } finally {
      clearTimeout(timeoutId)
    }
  }

  const fetchSuggestionsOnly = async (id: string, assistantId: string, afterReply?: Promise<unknown>) => {
    const epoch = epochRef.current
    const result = await postJsonWithTimeout('/api/ait/matching', {
      session_id: id,
      suggestions_only: true,
      exclude_experience_ids: recentShown(),
    })
    if (epoch !== epochRef.current) return
    if ('networkError' in result || !result.ok) return
    const { additional } = matchResultsView(result.body)
    rememberShown(additional)
    // Shown under the reply once the reply is all there.
    if (afterReply) await afterReply
    if (epoch !== epochRef.current) return
    setMessages(prev => prev.map(message => message.id === assistantId
      ? {
          ...message,
          additionalSuggestions: additional,
          nextOptions: nextOptionsView(result.body),
        }
      : message))
  }

  const runHandoff = async (kind: 'quote' | 'chat', experienceId: string, statusKey: string) => {
    if (!sessionId) return
    setChatStatus(prev => ({ ...prev, [statusKey]: kind === 'quote' ? 'Đang gửi yêu cầu báo giá…' : 'Đang mở cuộc trò chuyện…' }))
    const outcome = handoffOutcome(await postJsonWithTimeout(`/api/ait/sessions/${sessionId}/${kind}`, { experience_id: experienceId }))
    if (outcome.kind === 'success') router.push(outcome.navigateTo)
    else setChatStatus(prev => ({ ...prev, [statusKey]: outcome.text }))
  }

  const handleRequestQuote = (experienceId: string) => runHandoff('quote', experienceId, experienceId)
  const handleChat = (experienceId: string, providerId: string) => runHandoff('chat', experienceId, providerId)

  const cardOf = recommendationCardView
  const isNew = messages.length === 0 && !loading
  const spark = <span className="aim__av" aria-hidden="true"><Sparkles /></span>

  return (
    <div className="aim">
      {/* Phone only: the row under the site header. */}
      <div className="aim__bar">
        <button type="button" ref={menuButtonRef} className="aim__round" aria-label="Mở danh sách gần đây" aria-haspopup="dialog" aria-expanded={historyOpen} aria-controls="aim-side" onClick={() => setHistoryOpen(true)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 9h16M4 15h10" /></svg>
        </button>
        <button type="button" className="aim__round" aria-label="Bắt đầu cuộc mới" onClick={() => startNew()}><SquarePen aria-hidden="true" /></button>
      </div>
      {historyOpen && <div className="aim__scrim" aria-hidden="true" onClick={closeHistory} />}
      <aside id="aim-side" ref={drawerRef} className={historyOpen ? 'aim__side aim__side--open' : 'aim__side'} role={historyOpen ? 'dialog' : undefined} aria-modal={historyOpen || undefined} aria-label="Các cuộc ghép tour" onKeyDown={drawerKeys}>
        <div className="aim__drawer-head">
          <span>Ghép tour AI</span>
          <button type="button" className="aim__round" aria-label="Đóng danh sách" onClick={closeHistory}><X aria-hidden="true" /></button>
        </div>
        <a className="aim__new" href="/ai-matching" onClick={e => { e.preventDefault(); startNew() }}><Plus aria-hidden="true" />Cuộc ghép tour mới</a>
        {history.length > 0 && <>
          <p className="aim__shead">Gần đây <ChevronDown aria-hidden="true" /></p>
          <ul className="aim__hist">
            {history.map(item => (
              <li key={item.session_id}>
                <a href={`/ai-matching?session=${item.session_id}`} onClick={e => { e.preventDefault(); openSession(item.session_id) }} className={item.session_id === sessionId ? 'aim__cur' : undefined} aria-current={item.session_id === sessionId ? 'page' : undefined}>
                  <b className="aim__hist-t">{historyTitle(item.title)}</b><span>{historyDate(item.last_activity_at)}</span>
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
              </div>
            </div>

            <section ref={chatStreamRef} className="aim__col aim__stream" aria-label="Cuộc trò chuyện với AI" onScroll={updateAwayFromEnd}>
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
                    {msg.thinking && (
                      <details className="aim__think">
                        <summary>{msg.thinking.line}<ChevronDown aria-hidden="true" /></summary>
                        <ol>{msg.thinking.steps.map(step => <li key={step.done}>{step.done}</li>)}</ol>
                      </details>
                    )}
                    <p>{msg.text}</p>
                    {msg.tour && <TourRoute tour={msg.tour} />}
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
                        className="aim__cards"
                      >
                        {msg.recommendations.map(rec => {
                          const view = cardOf(rec)
                          const price = view.price
                          const priceSummary = recommendationPriceSummary(price, view.pricePerPerson, rec.group_size)
                          const metadata = [view.duration, view.capacity, view.booking, ...view.extraTags, view.distance].filter(Boolean)
                          const quoteStatus = chatStatus[rec.experience_id]
                          const chatStatusForProvider = chatStatus[rec.provider_id]

                          return (
                            <React.Fragment key={rec.experience_id}>
                            <article key={rec.experience_id} className="aim__card">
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
                                  {/* H29: the wanted day only has slots within 24 h */}
                                  {rec.date_note && <p className="aim__card-note" role="note">{rec.date_note}</p>}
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
                                  <summary>{view.why.trim() ? 'Vì sao hợp và điểm nổi bật' : 'Điểm nổi bật'}</summary>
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

                    {(msg.additionalSuggestions?.length ?? 0) > 0 && (
                      <section className="aim__suggestions" aria-label="Gợi ý thêm">
                        <h4>Gợi ý thêm</h4>
                        <ul>
                          {msg.additionalSuggestions?.map(rec => (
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
                      </section>
                    )}
                    {(msg.nextOptions?.length ?? 0) > 0 && (
                      <section className="aim__suggestions" aria-label="Bạn có thể chọn">
                        <h4>Bạn có thể chọn</h4>
                        <ul>
                          {msg.nextOptions?.map(option => (
                            <li key={option.label}>
                              <button
                                type="button"
                                className="aim__suggestion"
                                onClick={() => handleSendMessage({ displayText: option.message })}
                                disabled={loading}
                              >
                                <span>{option.label}</span>
                                <ChevronRight aria-hidden="true" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                    {msg.followUpText && <p className="aim__followup-text">{msg.followUpText}</p>}
                  </div>
                </div>
              ))}

              {loading && !typingId && <div ref={pendingLoadingRef} className="aim__loading"><span className="aim__dots" aria-hidden="true"><i /><i /><i /></span>{reloading ? 'Đang tải lại gợi ý…' : thinkingText}</div>}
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
            {awayFromEnd && (
              <button type="button" className="aim__to-end" aria-label="Xuống tin nhắn mới nhất" onClick={scrollToEnd}>
                <ArrowDown aria-hidden="true" />
              </button>
            )}
            <textarea
              id="matching-prompt-input"
              value={inputText}
              maxLength={2000}
              rows={1}
              ref={chatInputRef}
              aria-label="Tin nhắn cho Ghép tour AI"
              onChange={e => setInputText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSendMessage() } }}
              placeholder={isNew ? (phone ? 'Kể về đoàn của bạn…' : 'Kể về đoàn của bạn, hoặc hỏi trực tiếp về làng nghề…') : 'Hỏi thêm hoặc sửa yêu cầu…'}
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
