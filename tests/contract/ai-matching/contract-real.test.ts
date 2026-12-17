// Tầng AI thật của bộ test hợp đồng: gọi model thật (khoá trong .env.local), mỗi case chạy AIT_CONTRACT_RUNS lần
// (mặc định 2), tính tỉ lệ pass và thời gian phản hồi. Chỉ chạy khi AIT_CONTRACT_REAL=1, trên máy có khoá.
//   AIT_CONTRACT_REAL=1 npx vitest run tests/contract/ai-matching/contract-real.test.ts
// AIT_CONTRACT_CASES=J1512-01,VN-03 để chạy vài case. Báo cáo: .demo-data/ai-contract/latest-real.{json,md}
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it, vi } from 'vitest'
import { addVillageCovers } from '../../helpers/village-covers'
import { demoRepository } from '@/lib/demo/json-repository'
import { CASES, runCase, writeReport, type CaseResult } from './contract-support'

function loadEnvLocal() {
  const file = path.resolve(process.cwd(), '.env.local')
  if (!existsSync(file)) return
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^["']|["']$/g, '')
  }
}

const RUNS = Number(process.env.AIT_CONTRACT_RUNS || '2')
const ONLY = (process.env.AIT_CONTRACT_CASES ?? '').split(',').map(id => id.trim()).filter(Boolean)
const MODEL_HOSTS = /generativelanguage\.googleapis\.com|api\.cloudflare\.com|api\.groq\.com|openrouter\.ai/
// Pause between cases so the free tiers' per-minute limits are not hit (Gemini first, then Cloudflare, Groq).
const GAP_MS = Number(process.env.AIT_CONTRACT_GAP_MS || '0')
const SLOW_MS = Number(process.env.AIT_CONTRACT_SLOW_MS || '5000')

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] : 0
}

describe.skipIf(process.env.AIT_CONTRACT_REAL !== '1')('AI matching contract — tầng AI thật', () => {
  it('chạy các case với model thật, nhiều lần, có đo thời gian', async () => {
    loadEnvLocal()
    addVillageCovers(demoRepository())
    const realFetch = globalThis.fetch
    let calls = 0
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      if (MODEL_HOSTS.test(String(input instanceof Request ? input.url : input))) calls += 1
      return realFetch(input, init)
    })
    // Cases that simulate a model failure only make sense with the fake model.
    const cases = CASES.filter(c => !c.turns.some(turn => turn.model === 'fail')).filter(c => !ONLY.length || ONLY.includes(c.id))
    const runs: CaseResult[] = []
    const perCase: Record<string, { pass: number; runs: number }> = {}
    for (const testCase of cases) {
      for (let run = 0; run < RUNS; run++) {
        if (GAP_MS > 0 && runs.length > 0) await new Promise(resolve => setTimeout(resolve, GAP_MS))
        const result = await runCase(testCase, () => { calls = 0; return () => calls })
        runs.push(result)
        perCase[testCase.id] ??= { pass: 0, runs: 0 }
        perCase[testCase.id].runs += 1
        if (result.pass) perCase[testCase.id].pass += 1
      }
    }
    vi.unstubAllGlobals()
    const turnMs = runs.flatMap(result => result.turns.map(turn => turn.ms))
    const slow = runs.flatMap(result => result.turns.filter(turn => turn.ms > SLOW_MS).map(turn => ({ id: result.id, user: turn.user, ms: turn.ms })))
    const latency = { p50: percentile(turnMs, 0.5), p95: percentile(turnMs, 0.95), max: Math.max(0, ...turnMs), slow_turns: slow.length }
    // A case counts as passing on the real tier when it passes in every run.
    const stable = Object.entries(perCase).map(([id, value]) => ({ id, pass_rate: value.pass / value.runs }))
    const written = runs.flatMap(result => result.turns.flatMap(turn => turn.writer ? [turn.writer] : []))
    const writer = written.length ? {
      turns: written.length,
      intro_shown: written.filter(item => item.intro).length,
      note_shown: written.filter(item => item.note).length,
      reasons_full: written.filter(item => item.reasons >= Math.min(item.cards, 3)).length,
      p50: percentile(written.map(item => item.ms), 0.5), p95: percentile(written.map(item => item.ms), 0.95),
    } : undefined
    const report = writeReport(`${process.env.AIT_BRAIN === 'v1' ? 'real' : 'real-v2'}${process.env.AIT_CONTRACT_WRITER === '1' ? '-writer' : ''}`, runs, { runs_per_case: RUNS, latency, per_case: stable, slow, ...(writer ? { writer } : {}) })
    console.log(`[contract:real] ${stable.filter(item => item.pass_rate === 1).length}/${stable.length} case pass mọi lần; p50 ${latency.p50}ms, p95 ${latency.p95}ms, ${slow.length} lượt > ${SLOW_MS}ms — ${report}`)
    if (writer) console.log(`[contract:real] writer ${JSON.stringify(writer)}`)
  }, 3_600_000)
})
