import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { loadConversationState } from '@/lib/ai/conversation-store'
import type { AitConversationState } from '@/lib/ait/conversation-state'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import conversations from './ait-conversations.json'

function loadEnvLocal() {
  const envLocalPath = path.resolve(process.cwd(), '.env.local')
  if (!fs.existsSync(envLocalPath)) return
  for (const line of fs.readFileSync(envLocalPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    let val = trimmed.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (!process.env[key]) process.env[key] = val
  }
}

type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MESSAGES = (messagesRoute as unknown as { POST: Handler }).POST

async function post(handler: Handler, routePath: string, body: unknown, params?: Record<string, string>) {
  const request = new Request(`http://localhost:3000${routePath}`, {
    method: 'POST',
    headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const response = await handler(request as never, (params ? { params } : undefined) as never)
  return { status: response.status, json: await response.json() as Record<string, any> }
}

interface ExpectedState {
  intent?: string
  crafts?: string[]
  crafts_set?: string[]
  craft_no_data?: boolean
  group_size?: number | null
  date?: string | null
  budget_per_person?: number | null
  budget_scope?: string | null
  origin?: string | null
  relaxed_fields_include?: string[]
  ranking_nearest?: boolean
  follow_up_not_contain?: string
}

interface ReplayCase {
  id: string
  description: string
  now: string
  turns: Array<{ user: string; expected: ExpectedState }>
}

function checkExpected(
  actual: AitConversationState,
  intent: string | undefined,
  followUpText: string,
  expected: ExpectedState,
): string[] {
  const failures: string[] = []
  if (expected.intent !== undefined && intent !== expected.intent) {
    failures.push(`intent=${intent} (expected ${expected.intent})`)
  }
  if (expected.crafts !== undefined) {
    const got = actual.crafts ?? []
    if (JSON.stringify(got) !== JSON.stringify(expected.crafts)) {
      failures.push(`crafts=${JSON.stringify(got)} (expected ${JSON.stringify(expected.crafts)})`)
    }
  }
  if (expected.crafts_set !== undefined) {
    const got = [...(actual.crafts ?? [])].sort()
    const want = [...expected.crafts_set].sort()
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      failures.push(`crafts_set=${JSON.stringify(got)} (expected ${JSON.stringify(want)})`)
    }
  }
  if (expected.craft_no_data !== undefined && Boolean(actual.craft_no_data) !== expected.craft_no_data) {
    failures.push(`craft_no_data=${actual.craft_no_data} (expected ${expected.craft_no_data})`)
  }
  if (expected.group_size !== undefined) {
    const got = actual.group_size ?? null
    if (got !== expected.group_size) failures.push(`group_size=${got} (expected ${expected.group_size})`)
  }
  if (expected.date !== undefined) {
    const got = actual.date ?? null
    if (got !== expected.date) failures.push(`date=${got} (expected ${expected.date})`)
  }
  if (expected.budget_per_person !== undefined) {
    const got = actual.budget_per_person ?? null
    if (got !== expected.budget_per_person) failures.push(`budget=${got} (expected ${expected.budget_per_person})`)
  }
  if (expected.budget_scope !== undefined) {
    const got = actual.budget_scope ?? null
    if (got !== expected.budget_scope) failures.push(`budget_scope=${got} (expected ${expected.budget_scope})`)
  }
  if (expected.origin !== undefined) {
    const got = actual.origin ?? null
    if (got !== expected.origin) failures.push(`origin=${got} (expected ${expected.origin})`)
  }
  if (expected.relaxed_fields_include) {
    for (const field of expected.relaxed_fields_include) {
      if (!actual.relaxed_fields.includes(field)) {
        failures.push(`relaxed_fields=${JSON.stringify(actual.relaxed_fields)} missing ${field}`)
      }
    }
  }
  if (expected.ranking_nearest !== undefined) {
    const got = Boolean(actual.ranking_preferences?.nearest)
    if (got !== expected.ranking_nearest) failures.push(`nearest=${got} (expected ${expected.ranking_nearest})`)
  }
  if (expected.follow_up_not_contain && new RegExp(expected.follow_up_not_contain, 'iu').test(followUpText)) {
    failures.push(`follow_up="${followUpText}" matched forbidden /${expected.follow_up_not_contain}/`)
  }
  return failures
}

const RUNS_PER_CASE = Number(process.env.AIT_REPLAY_RUNS || '5')
const runReplay = process.env.AIT_REAL_LLM_REPLAY === '1'
const MODEL_ALIASES: Record<string, string> = {
  'llama-3.1-8b': '@cf/meta/llama-3.1-8b-instruct',
  'llama-3.3-70b-fp8-fast': '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  'glm-4.7-flash': '@cf/zai-org/glm-4.7-flash',
}

describe.skipIf(!runReplay)('AIT real-LLM replay harness', () => {
  beforeEach(() => {
    loadEnvLocal()
    const replayModel = process.env.AIT_REPLAY_MODEL
    if (replayModel) {
      process.env.CLOUDFLARE_AI_MODEL = MODEL_ALIASES[replayModel] ?? replayModel
      process.env.CLOUDFLARE_AI_FALLBACK_MODELS = process.env.CLOUDFLARE_AI_MODEL
    }
    if (process.env.AIT_REPLAY_DISABLE_OPENROUTER === '1') process.env.OPENROUTER_API_KEY = ''
    demoRepository().reset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it(`runs ${(conversations as ReplayCase[]).length} conversations x ${RUNS_PER_CASE} runs and reports pass rates`, async () => {
    const cases = conversations as ReplayCase[]
    const summary: Array<{ id: string; passed: number; total: number; rate: string }> = []
    const stateUpdateLatencies: number[] = []
    const stateUpdateStatuses: Record<number, number> = {}
    let providerUnavailable = false
    console.log(`[REPLAY] selected_model=${process.env.CLOUDFLARE_AI_MODEL ?? 'configured primary'}`)
    const originalFetch = globalThis.fetch
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const requestUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const isStateUpdateCall = requestUrl.includes('api.cloudflare.com/client/v4/accounts/')
        && requestUrl.includes('/ai/run/')
      const startedAt = performance.now()
      try {
        const response = await originalFetch(input, init)
        if (isStateUpdateCall) stateUpdateStatuses[response.status] = (stateUpdateStatuses[response.status] ?? 0) + 1
        return response
      } finally {
        if (isStateUpdateCall) stateUpdateLatencies.push(performance.now() - startedAt)
      }
    })

    let clockOffsetMs = 0
    try {
    for (const testCase of cases) {
      let casePassed = 0
      let completedRuns = 0
      if (providerUnavailable) {
        summary.push({ id: testCase.id, passed: 0, total: 0, rate: 'N/A (provider unavailable)' })
        continue
      }
      vi.useFakeTimers({ toFake: ['Date'] })

      for (let runIdx = 1; runIdx <= RUNS_PER_CASE; runIdx++) {
        clockOffsetMs += 120_000
        vi.setSystemTime(new Date(new Date(testCase.now).getTime() + clockOffsetMs))
        const session = await post(POST_SESSIONS, '/api/ait/sessions', {})
        const sessionId = session.json.session_id as string
        let runOk = true
        console.log(`\n[REPLAY ${testCase.id} #${runIdx}/${RUNS_PER_CASE}]`)

        for (let t = 0; t < testCase.turns.length; t++) {
          const turn = testCase.turns[t]
          const res = await post(
            POST_MESSAGES,
            `/api/ait/sessions/${sessionId}/messages`,
            { sender: 'Agency', text: turn.user },
            { id: sessionId },
          )
          if (res.status !== 201) {
            console.log(`  T${t + 1} ROUTE_FAILURE status=${res.status} code=${res.json.error_code ?? 'unknown'}`)
            runOk = false
            providerUnavailable = res.status === 503 && res.json.error_code === 'AI_SERVICE_UNAVAILABLE'
            break
          }
          const state = await loadConversationState(sessionId)
          const intent = res.json.extraction?.intent
          const followUp = String(res.json.extraction?.follow_up_text ?? '')
          const diffs = checkExpected(state, intent, followUp, turn.expected)
          if (diffs.length > 0) runOk = false
          console.log(
            `  T${t + 1} ${JSON.stringify(turn.user)} -> ${diffs.length === 0 ? 'OK' : `FAIL(${diffs.join('; ')})`} | state=${JSON.stringify({
              crafts: state.crafts,
              craft_no_data: state.craft_no_data,
              group_size: state.group_size,
              date: state.date,
              budget_per_person: state.budget_per_person,
              origin: state.origin,
              relaxed_fields: state.relaxed_fields,
              nearest: state.ranking_preferences?.nearest,
            })}`,
          )
        }
        if (providerUnavailable) break
        completedRuns += 1
        if (runOk) casePassed += 1
      }

      const rate = providerUnavailable
        ? 'N/A (provider unavailable)'
        : `${Math.round((casePassed / completedRuns) * 100)}%`
      summary.push({ id: testCase.id, passed: casePassed, total: completedRuns, rate })
    }

    console.log('\n=== REPLAY SUMMARY ===')
    for (const row of summary) {
      console.log(`${row.id.padEnd(10)} ${row.passed}/${row.total} (${row.rate})`)
    }
    const totalPassed = summary.reduce((s, r) => s + r.passed, 0)
    const totalRuns = summary.reduce((s, r) => s + r.total, 0)
    console.log(`TOTAL      ${totalPassed}/${totalRuns} (${Math.round((totalPassed / totalRuns) * 100)}%)`)
    const sortedLatencies = [...stateUpdateLatencies].sort((a, b) => a - b)
    const percentile = (fraction: number) => sortedLatencies.length === 0
      ? 'n/a'
      : `${Math.round(sortedLatencies[Math.ceil(sortedLatencies.length * fraction) - 1])}ms`
    console.log(`STATE_UPDATE_CALLS ${sortedLatencies.length} | p50=${percentile(0.5)} | p95=${percentile(0.95)}`)
    console.log(`STATE_UPDATE_HTTP_STATUS ${JSON.stringify(stateUpdateStatuses)}`)
    expect(totalRuns).toBeGreaterThan(0)
    expect(sortedLatencies.length).toBeGreaterThan(0)
    expect(totalPassed).toBeGreaterThan(0)
    } finally {
      fetchSpy.mockRestore()
    }
  }, 600_000)
})
