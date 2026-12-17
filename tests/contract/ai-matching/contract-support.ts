// Shared runner of the AI matching contract suite (tests/contract/ai-matching/cases.json).
// One case = one conversation, played through the real routes the page uses: messages, then matching when the page
// would search. Checks state, intent, reply text, cards and timing. Pure of any model: the caller installs one.
import { recentShownIds, withShownTurn } from '@/lib/ait/recent-shown'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { vi } from 'vitest'
import { resetAiRateLimiter } from '@/lib/ai/ai-rate-limit'
import { demoRepository } from '@/lib/demo/json-repository'
import { loadConversationState } from '@/lib/ai/conversation-store'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import * as matchingRoute from '@/app/api/ait/matching/route'
import * as reasonsRoute from '@/app/api/ait/matching/reasons/route'
import { matchingNotices, noMatchText, understoodDateLine } from '@/app/ai-matching/matching-view'
import { loadExperiences } from '@/lib/db/seed-loader'
import { classifyCandidateCraft } from '@/lib/matching/craft-taxonomy'
import suite from './cases.json'

// Dữ liệu chạy: snapshot catalog thật của nhóm (npm run ait:snapshot) nếu có, nếu không thì seed mock.
// AIT_CONTRACT_DATA=seed ép dùng seed mock.
const SNAPSHOT_DIR = path.resolve(process.cwd(), 'tests', 'fixtures', 'catalog-snapshot')
if (process.env.AIT_CONTRACT_DATA !== 'seed' && !process.env.HAB_SEED_OVERLAY_DIR && existsSync(SNAPSHOT_DIR)) process.env.HAB_SEED_OVERLAY_DIR = SNAPSHOT_DIR
export const DATA_SOURCE: 'snapshot' | 'seed' = process.env.HAB_SEED_OVERLAY_DIR ? 'snapshot' : 'seed'

export interface ContractTurn { user: string; expect: Record<string, any>; model?: Record<string, any> | 'fail' }
export interface ContractCase { id: string; source: string; group: string; now: string; note?: string; tags?: string[]; turns: ContractTurn[] }
export const CASES = (suite as { cases: ContractCase[] }).cases

type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MESSAGES = (messagesRoute as unknown as { POST: Handler }).POST
const POST_MATCHING = (matchingRoute as unknown as { POST: Handler }).POST
const POST_REASONS = (reasonsRoute as unknown as { POST: Handler }).POST

async function post(handler: Handler, routePath: string, body: unknown, params?: Record<string, string>) {
  const request = new Request(`http://localhost:3000${routePath}`, {
    method: 'POST',
    headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const response = await handler(request as never, (params ? { params } : undefined) as never)
  return { status: response.status, json: await response.json() as Record<string, any> }
}

const norm = (value: unknown) => String(value ?? '').trim().toLowerCase().normalize('NFC')
const isEmpty = (value: unknown) => value === undefined || value === null || value === '' || value === false || (Array.isArray(value) && value.length === 0)
const sameSet = (actual: unknown, wanted: string[]) => {
  const left = new Set((Array.isArray(actual) ? actual : []).map(norm))
  return left.size === new Set(wanted.map(norm)).size && wanted.every(item => left.has(norm(item)))
}

function slotValue(state: Record<string, any>, slot: string): unknown {
  switch (slot) {
    case 'crafts': case 'crafts_set': return state.crafts ?? (state.craft ? [state.craft] : [])
    case 'nearest': case 'ranking_nearest': return state.ranking_preferences?.nearest === true
    case 'cheapest': return state.ranking_preferences?.cheapest === true
    case 'excluded_crafts': return state.exclusions?.crafts ?? []
    case 'excluded_villages': return state.exclusions?.villages ?? []
    default: return state[slot]
  }
}

const NON_STATE = new Set(['intent', 'status', 'cards', 'reply_match', 'text_not_match', 'no_new_search', 'no_llm', 'max_ms',
  'relaxed_fields_include', 'follow_up_not_contain', 'follow_up_match', 'absent', 'crafts_unsupported', 'text_match'])

export interface TurnObservation {
  status: number
  body: Record<string, any>
  state: Record<string, any>
  matching?: Record<string, any>
  text: string
  llmCalls: number
  ms: number
  /** Experience rows by id, for the step 4 card checks (category, duration). */
  catalog?: Map<string, Record<string, any>>
}

/** Failure messages for one turn; empty when it passes. */
export function checkTurn(expect: Record<string, any>, seen: TurnObservation): string[] {
  const failures: string[] = []
  const extraction = seen.body.extraction ?? {}
  const wantedStatus = expect.status ?? 201
  if (seen.status !== wantedStatus) return [`status=${seen.status} (expected ${wantedStatus}) ${seen.body.error_code ?? ''}`.trim()]
  if (expect.intent !== undefined && norm(extraction.intent) !== norm(expect.intent)) failures.push(`intent=${extraction.intent} (expected ${expect.intent})`)
  for (const [slot, wanted] of Object.entries(expect)) {
    if (NON_STATE.has(slot)) continue
    const actual = slotValue(seen.state, slot)
    let ok: boolean
    if (wanted === null) ok = isEmpty(actual)
    else if (Array.isArray(wanted)) ok = slot === 'crafts' ? JSON.stringify((actual as string[] ?? []).map(norm)) === JSON.stringify(wanted.map(norm)) || sameSet(actual, wanted) : sameSet(actual, wanted)
    else if (typeof wanted === 'number') ok = Number(actual) === wanted
    else if (typeof wanted === 'boolean') ok = Boolean(actual) === wanted
    else ok = norm(actual) === norm(wanted)
    if (!ok) failures.push(`${slot}=${JSON.stringify(actual ?? null)} (expected ${JSON.stringify(wanted)})`)
  }
  for (const field of expect.relaxed_fields_include ?? []) {
    if (!(seen.state.relaxed_fields ?? []).includes(field)) failures.push(`relaxed_fields missing ${field}`)
  }
  for (const slot of expect.absent ?? []) {
    if (!isEmpty(slotValue(seen.state, slot))) failures.push(`${slot} should be empty, is ${JSON.stringify(slotValue(seen.state, slot))}`)
  }
  if (expect.crafts_unsupported !== undefined && Boolean(seen.state.craft_no_data) !== expect.crafts_unsupported) failures.push(`craft_no_data=${seen.state.craft_no_data}`)
  if (expect.follow_up_not_contain && new RegExp(expect.follow_up_not_contain, 'iu').test(String(extraction.follow_up_text ?? ''))) {
    failures.push(`follow-up asks again: "${extraction.follow_up_text}"`)
  }
  if (expect.reply_match && !new RegExp(expect.reply_match, 'iu').test(String(extraction.conversational_reply ?? ''))) {
    failures.push(`reply "${extraction.conversational_reply}" !~ /${expect.reply_match}/`)
  }
  if (expect.follow_up_match && !new RegExp(expect.follow_up_match, 'iu').test(`${extraction.conversational_reply ?? ''} ${extraction.follow_up_text ?? ''}`)) {
    failures.push(`reply/follow-up "${extraction.conversational_reply ?? ''} ${extraction.follow_up_text ?? ''}" !~ /${expect.follow_up_match}/`)
  }
  if (expect.text_match && !new RegExp(expect.text_match, 'iu').test(seen.text)) {
    failures.push(`shown text lacks /${expect.text_match}/: "${seen.text.slice(0, 200)}"`)
  }
  if (expect.text_not_match && new RegExp(expect.text_not_match, 'iu').test(seen.text)) {
    failures.push(`shown text has forbidden /${expect.text_not_match}/: "${seen.text.slice(0, 200)}"`)
  }
  if (expect.no_new_search && seen.matching) failures.push('ran a new search')
  if (expect.no_llm && seen.llmCalls > 0) failures.push(`called the model ${seen.llmCalls}×`)
  if (expect.max_ms && seen.ms > expect.max_ms) failures.push(`took ${Math.round(seen.ms)}ms > ${expect.max_ms}ms`)
  if (expect.cards) {
    const items: any[] = seen.matching?.top_matches ?? []
    if (!seen.matching) failures.push('no search ran, cards expected')
    else {
      if (expect.cards.min !== undefined && items.length < expect.cards.min) failures.push(`${items.length} cards (expected ≥ ${expect.cards.min})`)
      if (expect.cards.max !== undefined && items.length > expect.cards.max) failures.push(`${items.length} cards (expected ≤ ${expect.cards.max})`)
      if (expect.cards.crafts_only) {
        const other = items.filter(item => !expect.cards.crafts_only.includes(item.craft_preference))
        if (other.length) failures.push(`cards of other crafts: ${other.map(item => item.craft_preference).join(', ')}`)
      }
      if (expect.cards.distinct_crafts_min !== undefined) {
        const crafts = new Set(items.map(item => item.craft_preference))
        if (crafts.size < expect.cards.distinct_crafts_min) failures.push(`${crafts.size} crafts on cards (expected ≥ ${expect.cards.distinct_crafts_min})`)
      }
      if (expect.cards.top_place_match && items.length && !new RegExp(expect.cards.top_place_match, 'iu').test(`${items[0].village_name ?? ''} ${items[0].provider_name ?? ''} ${items[0].experience_location_address ?? ''}`)) {
        failures.push(`first card is not in /${expect.cards.top_place_match}/: ${items[0].village_name ?? items[0].provider_name}`)
      }
      if (expect.cards.all_place_match) {
        const off = items.filter(item => !new RegExp(expect.cards.all_place_match, 'iu').test(`${item.village_name ?? ''} ${item.provider_name ?? ''} ${item.experience_location_address ?? ''}`))
        if (off.length) failures.push(`cards outside /${expect.cards.all_place_match}/: ${off.map(item => item.village_name || item.provider_name).join(', ')}`)
      }
      // Step 4 (soft ideas): checks on the first `top` cards (default 3).
      const top = items.slice(0, expect.cards.top ?? 3).map(item => ({ item, row: seen.catalog?.get(item.experience_id) ?? {} }))
      const craftOf = ({ item, row }: { item: any; row: any }) => item.craft_preference || classifyCandidateCraft({ ...row, provider_name: item.provider_name }) || row.category
      if (expect.cards.top_categories) {
        const off = top.filter(({ row }) => !expect.cards.top_categories.includes(row.category))
        if (off.length) failures.push(`top cards of other kinds: ${off.map(({ row }) => `${row.name} (${row.category})`).join(', ')}`)
      }
      if (expect.cards.top_not_categories) {
        const off = top.filter(({ row }) => expect.cards.top_not_categories.includes(row.category))
        if (off.length) failures.push(`top cards of unwanted kinds: ${off.map(({ row }) => `${row.name} (${row.category})`).join(', ')}`)
      }
      if (expect.cards.top_max_price !== undefined) {
        const off = top.filter(({ item }) => Number(item.price_per_person) > expect.cards.top_max_price)
        if (off.length) failures.push(`top cards over ${expect.cards.top_max_price}: ${off.map(({ item }) => item.price_per_person).join(', ')}`)
      }
      if (expect.cards.top_max_minutes !== undefined) {
        const off = top.filter(({ row }) => Number(row.duration_minutes) > expect.cards.top_max_minutes)
        if (off.length) failures.push(`top cards longer than ${expect.cards.top_max_minutes} min: ${off.map(({ row }) => row.duration_minutes).join(', ')}`)
      }
      if (expect.cards.top_distinct_crafts && new Set(top.map(craftOf)).size < top.length) {
        failures.push(`top cards repeat a craft: ${top.map(craftOf).join(', ')}`)
      }
      if (expect.cards.no_crafts) {
        const off = items.filter(item => expect.cards.no_crafts.includes(craftOf({ item, row: seen.catalog?.get(item.experience_id) ?? {} })))
        if (off.length) failures.push(`cards of excluded crafts: ${off.map(item => item.experience_name ?? item.experience_id).join(', ')}`)
      }
      if (expect.cards.top_price_ascending && top.some(({ item }, index) => index > 0 && Number(item.price_per_person) < Number(top[index - 1].item.price_per_person))) {
        failures.push(`top cards not cheapest first: ${top.map(({ item }) => item.price_per_person).join(', ')}`)
      }
      if (expect.cards.max_price !== undefined) {
        const over = items.filter(item => Number(item.price_per_person) > expect.cards.max_price)
        if (over.length) failures.push(`cards over ${expect.cards.max_price}: ${over.map(item => item.price_per_person).join(', ')}`)
      }
    }
  }
  return failures
}

/** Real tier with AIT_CONTRACT_WRITER=1: what the writer (intro, line after the cards, reasons) did for one turn. Not a pass/fail check. */
export interface WriterObservation { ms: number; status: number; intro: boolean; note: boolean; reasons: number; cards: number }
export interface CaseResult { id: string; group: string; source: string; pass: boolean; turns: Array<{ user: string; pass: boolean; failures: string[]; ms: number; llm_calls: number; writer?: WriterObservation }> }

/**
 * Plays one case. beforeTurn installs the model answer for that turn (code tier) and returns a call counter.
 * The page's behaviour is copied: search after a "match" answer, send shown cards back unless a criterion changed.
 */
export async function runCase(testCase: ContractCase, beforeTurn: (turn: ContractTurn) => () => number): Promise<CaseResult> {
  demoRepository().reset()
  resetAiRateLimiter()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(testCase.now))
  try {
    const session = await post(POST_SESSIONS, '/api/ait/sessions', {})
    const sessionId = session.json.session_id as string
    // Like the page: the cards of the last two answers (jade 18/12).
    let shownTurns: string[][] = []
    const turns: CaseResult['turns'] = []
    const catalog = new Map((await loadExperiences()).map(row => [row.experience_id, row as unknown as Record<string, any>]))
    for (const turn of testCase.turns) {
      const calls = beforeTurn(turn)
      const started = performance.now()
      const res = await post(POST_MESSAGES, `/api/ait/sessions/${sessionId}/messages`, { sender: 'Agency', text: turn.user }, { id: sessionId })
      const ms = performance.now() - started
      const extraction = res.json.extraction ?? {}
      let matching: Record<string, any> | undefined
      const answersOnly = ['platform_guidance', 'out_of_scope', 'sensitive_or_unavailable'].includes(extraction.intent) && extraction.conversational_reply
      if (res.status < 300 && !answersOnly && res.json.tour_preference_profile) {
        if (extraction.new_request) shownTurns = []
        const changed = extraction.changed_slots
        const excludeShown = !Array.isArray(changed) || changed.length === 0
        const m = await post(POST_MATCHING, '/api/ait/matching', {
          session_id: sessionId,
          tour_preference_profile: res.json.tour_preference_profile,
          exclude_experience_ids: excludeShown ? recentShownIds(shownTurns) : [],
          ...(excludeShown ? {} : { include_shown: true }),
          defer_reasons: true,
        })
        matching = m.json
        shownTurns = withShownTurn(shownTurns, [...(m.json.top_matches ?? []), ...(m.json.additional_suggestions ?? [])].map((item: any) => item.experience_id))
      }
      const text = [
        extraction.conversational_reply, extraction.follow_up_text,
        understoodDateLine(res.json),
        ...(matching ? [...((matching.top_matches ?? []).length ? [] : [noMatchText(matching)]), ...matchingNotices(matching, matching.top_matches ?? [])] : []),
        ...((matching?.top_matches ?? []) as any[]).map(item => item.explanation),
      ].filter(Boolean).join(' ')
      const state = await loadConversationState(sessionId) as unknown as Record<string, any>
      const seen: TurnObservation = { status: res.status, body: res.json, state, matching, text, llmCalls: calls(), ms, catalog }
      if (process.env.AIT_CONTRACT_DEBUG === '1') {
        // Local debugging only: prints what the Agency would see for this turn (never in CI or reports).
        const cards = ((matching?.top_matches ?? []) as any[]).map(item => `${item.experience_name ?? item.experience_id} · ${item.craft_type ?? ''} · ${item.price_per_person ?? ''}`)
        const extra = ((matching?.additional_suggestions ?? []) as any[]).map(item => item.experience_name ?? item.experience_id)
        console.log(JSON.stringify({ user: turn.user, text, cards, extra, relax: matching?.relaxation_suggestions, state: { crafts: state.crafts, villages: state.villages, excl: state.exclusions, g: state.group_size, d: state.date, b: state.budget_per_person, o: state.origin, soft: state.soft_prefs } }, null, 1))
      }
      const failures = checkTurn(turn.expect, seen)
      // Like the page: after the cards, ask for the reasons and the natural intro (only when asked: it costs model calls).
      let writer: WriterObservation | undefined
      if (process.env.AIT_CONTRACT_WRITER === '1' && typeof matching?.reason_job_id === 'string') {
        const startedWriter = performance.now()
        const r = await post(POST_REASONS, '/api/ait/matching/reasons', {
          session_id: sessionId,
          job_id: matching.reason_job_id,
          ...(extraction.conversational_reply ? { intro: extraction.conversational_reply, ...(extraction.follow_up_text ? { follow_up: extraction.follow_up_text } : {}) } : {}),
        })
        writer = {
          ms: Math.round(performance.now() - startedWriter), status: r.status,
          intro: typeof r.json.intro === 'string', note: typeof r.json.follow_note === 'string',
          reasons: Object.keys(r.json.reasons ?? {}).length, cards: (matching.top_matches ?? []).length,
        }
      }
      turns.push({ user: turn.user, pass: failures.length === 0, failures, ms: Math.round(ms), llm_calls: seen.llmCalls, ...(writer ? { writer } : {}) })
    }
    return { id: testCase.id, group: testCase.group, source: testCase.source, pass: turns.every(turn => turn.pass), turns }
  } finally {
    vi.useRealTimers()
  }
}

export function summarize(results: CaseResult[]) {
  const groups: Record<string, { pass: number; total: number }> = {}
  for (const result of results) {
    groups[result.group] ??= { pass: 0, total: 0 }
    groups[result.group].total += 1
    if (result.pass) groups[result.group].pass += 1
  }
  return { pass: results.filter(result => result.pass).length, total: results.length, groups }
}

/** Writes the JSON report and a short Markdown table under .demo-data/ai-contract/ (ignored by git). */
export function writeReport(tier: string, results: CaseResult[], extra: Record<string, unknown> = {}): string {
  const dir = path.resolve(process.cwd(), '.demo-data', 'ai-contract')
  mkdirSync(dir, { recursive: true })
  const summary = summarize(results)
  writeFileSync(path.join(dir, `latest-${tier}.json`), JSON.stringify({ tier, data: DATA_SOURCE, at: new Date().toISOString(), summary, ...extra, results }, null, 1))
  const lines = [
    `# AI matching contract — ${tier} (data: ${DATA_SOURCE})`, '', `Pass ${summary.pass}/${summary.total}`, '',
    '| Nhóm | Pass |', '|---|---|',
    ...Object.entries(summary.groups).map(([group, value]) => `| ${group} | ${value.pass}/${value.total} |`), '',
    '## Case lỗi', '',
    ...results.filter(result => !result.pass).flatMap(result => [
      `- **${result.id}** (${result.group})`,
      ...result.turns.filter(turn => !turn.pass).map(turn => `  - "${turn.user}": ${turn.failures.join('; ')}`),
    ]),
  ]
  const file = path.join(dir, `latest-${tier}.md`)
  writeFileSync(file, lines.join('\n'))
  return file
}
