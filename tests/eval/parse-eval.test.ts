// Live parse eval against the real providers. Skipped unless AIT_EVAL=1 and at least one provider key is set,
// so the normal test run never calls a model. Run:  AIT_EVAL=1 npx vitest run tests/eval
// Optional: AIT_EVAL_ONLY=multi-0 (id prefix), AIT_EVAL_MIN=0.8 (fail below this pass rate).
// The report goes to tests/eval/out/parse-report.json (ids and slot outcomes only, no chat text).
import { describe, it, expect } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { applyStructuredStateUpdate } from '@/lib/ait/conversation-delta'
import { emptyConversationState, type AitConversationState } from '@/lib/ait/conversation-state'
import { ALL_CATALOG_CRAFT_ENUMS } from '@/lib/matching/craft-taxonomy'
import { newRequestState } from '@/lib/ai/llm-turn'
import { scoreTurn, tally, type SlotOutcome, type TurnExpectation } from './parse-eval-score'

interface GoldenTurn { user: string; assistant_before?: string; expect: TurnExpectation }
interface GoldenCase { id: string; tags: string[]; turns: GoldenTurn[] }

const golden = JSON.parse(readFileSync(join(__dirname, 'parse-golden.json'), 'utf8')) as { now: string; cases: GoldenCase[] }
const hasKey = Boolean(process.env.CLOUDFLARE_API_TOKEN || process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY)
const enabled = process.env.AIT_EVAL === '1' && hasKey

describe.skipIf(!enabled)('AIT parse eval (live models)', () => {
  it('scores every golden case', async () => {
    const now = new Date(golden.now)
    const only = process.env.AIT_EVAL_ONLY
    const cases = golden.cases.filter(item => !only || item.id.startsWith(only))
    const outcomes: Array<Record<string, SlotOutcome>> = []
    const report: Array<{ id: string; turn: number; outcome: Record<string, SlotOutcome>; intent?: string; model?: string; ms: number; error?: string }> = []

    for (const item of cases) {
      let state: AitConversationState = emptyConversationState()
      const messages: Array<{ sender: string; text: string }> = []
      for (const [index, turn] of item.turns.entries()) {
        if (turn.assistant_before) {
          if (messages.at(-1)?.sender === 'Assistant') messages.pop()
          messages.push({ sender: 'Assistant', text: turn.assistant_before })
        }
        messages.push({ sender: 'Agency', text: turn.user })
        const startedAt = performance.now()
        try {
          const result = await ConversationalAiService.processConversation(messages, { now: () => now, state })
          if (result.new_request) state = newRequestState(state)
          if (result.state_update) {
            const userText = messages.filter(message => message.sender !== 'Assistant').slice(-3).map(message => message.text).join('\n')
            state = applyStructuredStateUpdate(state, result.state_update, now, result.allowed_craft_enums ?? ALL_CATALOG_CRAFT_ENUMS, { userText, latestUserText: turn.user }).state
          }
          const outcome = scoreTurn({ intent: result.intent, unsupported_craft: result.unsupported_craft, state: state as any }, turn.expect)
          outcomes.push(outcome)
          report.push({ id: item.id, turn: index + 1, outcome, intent: result.intent, model: result.modelUsed, ms: Math.round(performance.now() - startedAt) })
          if (result.conversational_reply) messages.push({ sender: 'Assistant', text: result.conversational_reply })
        } catch (error) {
          const outcome = Object.fromEntries(Object.keys(turn.expect).map(slot => [slot, 'fail' as SlotOutcome]))
          outcomes.push(outcome)
          report.push({ id: item.id, turn: index + 1, outcome, ms: Math.round(performance.now() - startedAt), error: error instanceof Error ? error.name : 'Error' })
        }
      }
    }

    const totals = tally(outcomes)
    const scored = Object.values(totals).reduce((sum, t) => ({ pass: sum.pass + t.pass, fail: sum.fail + t.fail }), { pass: 0, fail: 0 })
    const rate = scored.pass / Math.max(1, scored.pass + scored.fail)
    const outDir = join(__dirname, 'out')
    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(outDir, 'parse-report.json'), JSON.stringify({ now: golden.now, rate, totals, turns: report }, null, 2))
    console.table(Object.fromEntries(Object.entries(totals).map(([slot, t]) => [slot, { ...t, rate: t.pass + t.fail ? (t.pass / (t.pass + t.fail)).toFixed(2) : '-' }])))
    console.log(`AIT parse eval: ${scored.pass}/${scored.pass + scored.fail} slot checks passed (${(rate * 100).toFixed(1)}%)`)

    const min = Number(process.env.AIT_EVAL_MIN)
    if (Number.isFinite(min) && min > 0) expect(rate).toBeGreaterThanOrEqual(min)
  }, 30 * 60_000)
})
