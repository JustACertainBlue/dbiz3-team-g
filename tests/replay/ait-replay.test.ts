import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetAiRateLimiter } from '@/lib/ai/ai-rate-limit'
import { demoRepository } from '@/lib/demo/json-repository'
import { loadConversationState } from '@/lib/ai/conversation-store'
import type { AitConversationState } from '@/lib/ait/conversation-state'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import {
  extractPickupStatus,
  extractTokenUsage,
  isDailyNeuronQuotaError,
  neuronsForUsage,
  retryDelayMs,
  type TokenUsage,
} from './ait-replay-support'
import conversations from './ait-conversations.json'

function loadEnvLocal() {
  const envLocalPath = path.resolve(process.cwd(), '.env.local')
  if (!existsSync(envLocalPath)) return
  for (const line of readFileSync(envLocalPath, 'utf8').split(/\r?\n/)) {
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
  pickup_status?: string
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

const RUNS_PER_CASE = Number(process.env.AIT_REPLAY_RUNS || '3')
const runReplay = process.env.AIT_REAL_LLM_REPLAY === '1'
const DEFAULT_REPLAY_CASE_IDS = [
  'EXT-01', 'EXT-02', 'SOFT-06', 'CHG-02', 'CHG-04', 'CHG-05', 'INP-06', 'ROB-06', 'ROB-07',
  'MANUAL-01', 'MANUAL-02', 'MANUAL-03', 'MANUAL-04', 'MANUAL-05', 'MANUAL-06', 'MANUAL-07', 'MANUAL-08', 'MANUAL-09',
]
const MODEL_ALIASES: Record<string, string> = {
  'llama-3.1-8b': '@cf/meta/llama-3.1-8b-instruct',
  'llama-3.3-70b-fp8-fast': '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  'glm-4.7-flash': '@cf/zai-org/glm-4.7-flash',
}

interface ReplayApiCall {
  model: string
  status?: number
  latencyMs?: number
  usage?: TokenUsage
  neurons?: number
  pickupStatus?: string
  dailyQuota?: boolean
  networkError?: string
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function modelIdFromUrl(url: string): string {
  const marker = '/ai/run/'
  const index = url.indexOf(marker)
  return index < 0 ? '' : decodeURIComponent(url.slice(index + marker.length))
}

function readResponseBody(response: Response): Promise<{ text: string; value: unknown }> {
  return response.clone().text().then(text => {
    try {
      return { text, value: JSON.parse(text) as unknown }
    } catch {
      return { text, value: undefined }
    }
  })
}

function percentile(values: number[], fraction: number): string {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length === 0
    ? 'n/a'
    : `${Math.round(sorted[Math.ceil(sorted.length * fraction) - 1])}ms`
}

describe.skipIf(!runReplay)('AIT real-LLM replay harness', () => {
  beforeEach(() => {
    loadEnvLocal()
    const replayModel = process.env.AIT_REPLAY_MODEL || 'llama-3.3-70b-fp8-fast'
    process.env.AIT_REPLAY_MODEL = replayModel
    process.env.CLOUDFLARE_AI_MODEL = MODEL_ALIASES[replayModel] ?? replayModel
    process.env.CLOUDFLARE_AI_FALLBACK_MODELS = process.env.CLOUDFLARE_AI_MODEL
    process.env.OPENROUTER_API_KEY = ''
    demoRepository().reset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it(`replays selected conversations x ${RUNS_PER_CASE} runs and reports measured accuracy/usage`, async () => {
    const allCases = conversations as ReplayCase[]
    const configuredIds = process.env.AIT_REPLAY_CASES?.split(',').map(id => id.trim()).filter(Boolean)
    const selectedIds = configuredIds?.length ? configuredIds : DEFAULT_REPLAY_CASE_IDS
    const cases = selectedIds.map(id => {
      const found = allCases.find(testCase => testCase.id === id)
      if (!found) throw new Error(`Unknown AIT replay case: ${id}`)
      return found
    })
    if (!Number.isInteger(RUNS_PER_CASE) || RUNS_PER_CASE < 1) {
      throw new Error('AIT_REPLAY_RUNS must be a positive integer')
    }

    const retryLimit = Number(process.env.AIT_REPLAY_MAX_RETRIES || '5')
    if (!Number.isInteger(retryLimit) || retryLimit < 0 || retryLimit > 5) {
      throw new Error('AIT_REPLAY_MAX_RETRIES must be an integer from 0 to 5')
    }
    const neuronLimit = Number(process.env.AIT_REPLAY_NEURON_LIMIT || '5000')
    if (!Number.isFinite(neuronLimit) || neuronLimit <= 0) {
      throw new Error('AIT_REPLAY_NEURON_LIMIT must be a positive number')
    }

    const modelAlias = process.env.AIT_REPLAY_MODEL || 'llama-3.3-70b-fp8-fast'
    const selectedModel = MODEL_ALIASES[modelAlias] ?? modelAlias
    const resultDir = path.resolve(process.env.AIT_REPLAY_RESULTS_DIR || '.demo-data/ait-replay')
    mkdirSync(resultDir, { recursive: true })
    const runStamp = new Date().toISOString().replace(/[:.]/g, '-')
    const resultPath = path.join(resultDir, `${modelAlias.replace(/[^a-zA-Z0-9_-]/g, '_')}-${runStamp}-${process.pid}.jsonl`)
    const persist = (record: Record<string, unknown>) => {
      const descriptor = openSync(resultPath, 'a')
      try {
        writeSync(descriptor, `${JSON.stringify(record)}\n`, undefined, 'utf8')
        fsyncSync(descriptor)
      } finally {
        closeSync(descriptor)
      }
    }

    const apiCalls: ReplayApiCall[] = []
    const successfulLatencies: number[] = []
    const statusCounts: Record<number, number> = { 429: 0, 503: 0 }
    const caseStats = new Map<string, { passed: number; completed: number; infrastructureSkipped: number; limitSkipped: number }>()
    let totalNeurons = 0
    let lastRequestCompletedAt: number | undefined
    let stopReason: string | undefined

    console.log(`[REPLAY] model=${selectedModel} cases=${cases.length} turns=${cases.reduce((sum, item) => sum + item.turns.length, 0)} runs=${RUNS_PER_CASE}`)
    console.log(`[REPLAY] neuron_limit=${neuronLimit} max_retries=${retryLimit} result_file=${resultPath}`)
    const originalFetch = globalThis.fetch
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const requestUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const isStateUpdateCall = requestUrl.includes('api.cloudflare.com/client/v4/accounts/')
        && requestUrl.includes('/ai/run/')
      if (!isStateUpdateCall) return originalFetch(input, init)
      if (stopReason) throw new Error(`AIT replay stopped before another inference: ${stopReason}`)

      const model = modelIdFromUrl(requestUrl)
      let retries = 0
      while (true) {
        if (lastRequestCompletedAt !== undefined) {
          const elapsedMs = performance.now() - lastRequestCompletedAt
          if (elapsedMs < 1000) await sleep(1000 - elapsedMs)
        }

        const startedAt = performance.now()
        let response: Response
        try {
          response = await originalFetch(input, init)
        } catch (error) {
          apiCalls.push({ model, networkError: error instanceof Error ? error.message : String(error) })
          lastRequestCompletedAt = performance.now()
          throw error
        }

        const latencyMs = performance.now() - startedAt
        const body = await readResponseBody(response)
        const usage = extractTokenUsage(body.value)
        const neurons = usage ? neuronsForUsage(model, usage) : undefined
        const pickupStatus = extractPickupStatus(body.value)
        const dailyQuota = isDailyNeuronQuotaError(response.status, body.text)
        const call: ReplayApiCall = {
          model,
          status: response.status,
          ...(response.ok ? { latencyMs } : {}),
          ...(usage ? { usage } : {}),
          ...(neurons !== undefined ? { neurons } : {}),
          ...(pickupStatus ? { pickupStatus } : {}),
          ...(dailyQuota ? { dailyQuota: true } : {}),
        }
        apiCalls.push(call)
        if (response.status === 429 || response.status === 503) {
          statusCounts[response.status] = (statusCounts[response.status] ?? 0) + 1
        }
        if (usage && neurons === undefined) {
          stopReason = 'model_rate_missing'
          console.log(`[REPLAY] STOP: no neuron rate configured for ${model}`)
        } else if (usage && neurons !== undefined) {
          totalNeurons += neurons
          console.log(`[REPLAY API] ${response.status} ${model} usage=${usage.inputTokens}/${usage.outputTokens} tokens neurons=${neurons.toFixed(2)} total=${totalNeurons.toFixed(2)}/${neuronLimit}`)
          if (totalNeurons >= neuronLimit) {
            stopReason = 'neuron_limit'
            console.log(`[REPLAY] STOP: measured neurons reached configured limit ${neuronLimit}`)
          }
        }
        if (response.ok) {
          successfulLatencies.push(latencyMs)
          if (!usage) {
            stopReason = 'usage_missing'
            console.log(`[REPLAY] STOP: successful response from ${model} did not include input/output token usage`)
          }
        }
        lastRequestCompletedAt = performance.now()

        if (dailyQuota) {
          stopReason = 'daily_neuron_quota'
          console.log('[REPLAY] STOP: provider body identifies the daily free neuron allocation as exhausted')
          return response
        }

        if (!stopReason && (response.status === 429 || response.status === 503) && retries < retryLimit) {
          retries += 1
          const delayMs = retryDelayMs(
            retries,
            response.headers.get('Retry-After'),
            performance.timeOrigin + performance.now(),
          )
          console.log(`[REPLAY RETRY] status=${response.status} retry=${retries}/${retryLimit} wait=${delayMs}ms`)
          await sleep(delayMs)
          continue
        }
        if (response.status === 429 || response.status === 503) {
          console.log(`[REPLAY INFRA_FAILURE] status=${response.status} retries_exhausted=${retries}`)
        }
        return response
      }
    })

    let clockOffsetMs = 0
    try {
      for (const testCase of cases) {
        const stats = { passed: 0, completed: 0, infrastructureSkipped: 0, limitSkipped: 0 }
        caseStats.set(testCase.id, stats)
        vi.useFakeTimers({ toFake: ['Date'] })

        for (let runIdx = 1; runIdx <= RUNS_PER_CASE; runIdx++) {
          if (stopReason) {
            const skippedTurns = testCase.turns.map((turn, index) => ({
              turn: index + 1,
              user: turn.user,
              status: 'skipped',
              reason: stopReason,
            }))
            console.log(`[REPLAY SKIPPED] ${testCase.id} #${runIdx}/${RUNS_PER_CASE}: ${stopReason}`)
            for (const turn of skippedTurns) {
              console.log(`  T${turn.turn} SKIPPED ${stopReason}`)
            }
            persist({ model: selectedModel, caseId: testCase.id, run: runIdx, status: 'skipped', reason: stopReason, turns: skippedTurns, totalNeurons })
            if (stopReason === 'daily_neuron_quota') stats.infrastructureSkipped += 1
            else stats.limitSkipped += 1
            continue
          }

          clockOffsetMs += 120_000
          vi.setSystemTime(new Date(new Date(testCase.now).getTime() + clockOffsetMs))
          resetAiRateLimiter()
          const session = await post(POST_SESSIONS, '/api/ait/sessions', {})
          const sessionId = session.json.session_id as string
          let runOk = true
          let runComplete = true
          const turnResults: Array<Record<string, unknown>> = []
          console.log(`\n[REPLAY ${testCase.id} #${runIdx}/${RUNS_PER_CASE}]`)

          for (let t = 0; t < testCase.turns.length; t++) {
            const turn = testCase.turns[t]
            const callStart = apiCalls.length
            const res = await post(
              POST_MESSAGES,
              `/api/ait/sessions/${sessionId}/messages`,
              { sender: 'Agency', text: turn.user },
              { id: sessionId },
            )
            const turnCalls = apiCalls.slice(callStart)
            if (res.status !== 201) {
              runOk = false
              runComplete = false
              const reason = stopReason || `route_http_${res.status}`
              console.log(`  T${t + 1} INFRA_SKIPPED status=${res.status} code=${res.json.error_code ?? 'unknown'} reason=${reason}`)
              turnResults.push({
                turn: t + 1,
                user: turn.user,
                status: 'infrastructure_skipped',
                routeStatus: res.status,
                errorCode: res.json.error_code ?? 'unknown',
                reason,
              })
              for (let later = t + 1; later < testCase.turns.length; later++) {
                turnResults.push({
                  turn: later + 1,
                  user: testCase.turns[later].user,
                  status: 'skipped',
                  reason: `prior_turn_infrastructure_failure:${reason}`,
                })
                console.log(`  T${later + 1} SKIPPED prior_turn_infrastructure_failure:${reason}`)
              }
              break
            }

            const state = await loadConversationState(sessionId)
            const intent = res.json.extraction?.intent
            const followUp = String(res.json.extraction?.follow_up_text ?? '')
            const diffs = checkExpected(state, intent, followUp, turn.expected)
            const pickupStatus = [...turnCalls].reverse().find(call => call.status && call.status >= 200 && call.status < 300)?.pickupStatus
            if (turn.expected.pickup_status !== undefined && pickupStatus !== turn.expected.pickup_status) {
              diffs.push(`pickup.status=${pickupStatus ?? 'missing'} (expected ${turn.expected.pickup_status})`)
            }
            if (diffs.length > 0) runOk = false
            const turnResult = {
              turn: t + 1,
              user: turn.user,
              status: diffs.length === 0 ? 'passed' : 'mismatch',
              ...(pickupStatus ? { pickupStatus } : {}),
              diffs,
              state: {
                crafts: state.crafts,
                craft_no_data: state.craft_no_data,
                group_size: state.group_size,
                date: state.date,
                budget_per_person: state.budget_per_person,
                budget_scope: state.budget_scope,
                origin: state.origin,
                relaxed_fields: state.relaxed_fields,
                nearest: state.ranking_preferences?.nearest,
              },
              calls: turnCalls,
            }
            turnResults.push(turnResult)
            console.log(`  T${t + 1} ${JSON.stringify(turn.user)} -> ${diffs.length === 0 ? 'OK' : `FAIL(${diffs.join('; ')})`} | pickup.status=${pickupStatus ?? 'not observed'} | state=${JSON.stringify(turnResult.state)}`)

            if (stopReason) {
              if (t + 1 < testCase.turns.length) {
                runComplete = false
                for (let later = t + 1; later < testCase.turns.length; later++) {
                  turnResults.push({
                    turn: later + 1,
                    user: testCase.turns[later].user,
                    status: 'skipped',
                    reason: stopReason,
                  })
                  console.log(`  T${later + 1} SKIPPED ${stopReason}`)
                }
              }
              break
            }
          }

          const runStatus = runComplete ? (runOk ? 'passed' : 'mismatch') : 'infrastructure_skipped'
          if (runComplete) {
            stats.completed += 1
            if (runOk) stats.passed += 1
          } else {
            if (
              stopReason === 'daily_neuron_quota'
              || (!stopReason && turnResults.some(turn => typeof turn.routeStatus === 'number' && (turn.routeStatus === 429 || turn.routeStatus >= 500)))
            ) {
              stats.infrastructureSkipped += 1
            } else {
              stats.limitSkipped += 1
            }
          }
          persist({
            model: selectedModel,
            caseId: testCase.id,
            description: testCase.description,
            run: runIdx,
            status: runStatus,
            turns: turnResults,
            neuronsCumulative: totalNeurons,
            infra429: statusCounts[429],
            infra503: statusCounts[503],
          })
          console.log(`[REPLAY CHECKPOINT] ${testCase.id} #${runIdx} saved; neurons=${totalNeurons.toFixed(2)}/${neuronLimit}; HTTP_429=${statusCounts[429]} HTTP_503=${statusCounts[503]}`)
        }
      }

      console.log('\n=== REPLAY SUMMARY ===')
      for (const [id, stats] of caseStats) {
        const rate = stats.completed > 0 ? `${Math.round(stats.passed / stats.completed * 100)}%` : 'N/A'
        console.log(`${id.padEnd(10)} ${stats.passed}/${stats.completed} (${rate}) infra_skipped=${stats.infrastructureSkipped} limit_skipped=${stats.limitSkipped}`)
      }
      const completedRuns = [...caseStats.values()].reduce((sum, stats) => sum + stats.completed, 0)
      const passedRuns = [...caseStats.values()].reduce((sum, stats) => sum + stats.passed, 0)
      console.log(`TOTAL      ${passedRuns}/${completedRuns} (${completedRuns ? `${Math.round(passedRuns / completedRuns * 100)}%` : 'N/A'})`)
      const infraTurns = apiCalls.filter(call => call.status === 429 || call.status === 503)
      console.log(`HTTP_429=${statusCounts[429]} HTTP_503=${statusCounts[503]} infrastructure_skipped_runs=${[...caseStats.values()].reduce((sum, stats) => sum + stats.infrastructureSkipped, 0)}`)
      console.log(`STATE_UPDATE_SUCCESSFUL_CALLS ${successfulLatencies.length} | p50=${percentile(successfulLatencies, 0.5)} | p95=${percentile(successfulLatencies, 0.95)}`)
      console.log(`MEASURED_NEURONS ${totalNeurons.toFixed(2)} / ${neuronLimit} | stop_reason=${stopReason ?? 'completed'}`)
      console.log(`RESULT_FILE ${resultPath}`)
      expect(completedRuns).toBeGreaterThan(0)
      expect(successfulLatencies.length).toBeGreaterThan(0)
      expect(passedRuns).toBeGreaterThan(0)
      expect(infraTurns.length).toBe(statusCounts[429] + statusCounts[503])
    } finally {
      fetchSpy.mockRestore()
    }
  }, 1_800_000)
})
