// Tầng code của bộ test hợp đồng AI matching: AI giả lập, kết quả lần nào cũng giống nhau.
// Quy tắc nhận bản sửa: không case nào trong baseline-code.json được chuyển từ Pass sang Fail.
// AIT_CONTRACT_UPDATE=1 ghi lại baseline (chỉ làm khi số Pass không giảm).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import type { CloudflareAiClient } from '@/lib/ai/cloudflare-client'
import type { OpenRouterClient } from '@/lib/ai/openrouter-client'
import { restoreRealClients } from '../../helpers/ait-fake-clients'
import { addVillageCovers } from '../../helpers/village-covers'
import { demoRepository } from '@/lib/demo/json-repository'
import { CASES, DATA_SOURCE, runCase, summarize, writeReport, type CaseResult, type ContractTurn } from './contract-support'

const KEEP = {
  craft: { action: 'keep', crafts: [], unsupported_craft: null },
  group_size: { action: 'keep', value: null },
  date: { action: 'keep', expr: null },
  budget: { action: 'keep', amount_vnd: null, scope: 'unspecified' },
  pickup: { status: 'keep', area: null, other_text: null },
  ranking_preference: { action: 'keep', value: 'none' },
  radius_km: { action: 'keep', value: null },
  excluded_crafts: [],
}

// AIT_CONTRACT_MODEL=off: every model call fails, to measure what the rules alone get right (report only, no baseline).
const MODEL_OFF = process.env.AIT_CONTRACT_MODEL === 'off'
let current: ContractTurn['model']
let calls = 0
let replyNo = 0
// One fake provider for every case; each turn sets what it answers. No turn model = a model that understood nothing.
const runChat = vi.fn(async () => {
  calls += 1
  if (current === 'fail' || MODEL_OFF) return { success: false, error: 'contract: model down' }
  replyNo += 1
  const answer = current ?? {}
  return {
    success: true,
    text: JSON.stringify({ intent: 'tour_matching', conversational_reply: `Mình đã ghi nhận yêu cầu (${replyNo}).`, state_update: KEEP, ...answer }),
    modelUsed: 'contract-fake',
  }
})

// Mỗi nguồn dữ liệu có baseline riêng: baseline-code.json (seed mock), baseline-code.snapshot.json (catalog thật).
// Não v2 (mặc định) có baseline riêng: baseline-code[.snapshot].v2.json; AIT_BRAIN=v1 dùng baseline v1.
const BRAIN = process.env.AIT_BRAIN === 'v1' ? 'v1' : 'v2'
const BASELINE = path.resolve(__dirname, `baseline-code${DATA_SOURCE === 'snapshot' ? '.snapshot' : ''}${BRAIN === 'v2' ? '.v2' : ''}.json`)
const results: CaseResult[] = []

describe('AI matching contract — tầng code (AI giả lập)', () => {
  afterAll(() => restoreRealClients())

  it(`chạy ${CASES.length} case và không làm hỏng case đã pass`, async () => {
    ConversationalAiService.setClients(
      { isConfigured: () => true, runChat, fallbackModel: 'contract-fake' } as unknown as CloudflareAiClient,
      { isConfigured: () => false } as unknown as OpenRouterClient,
    )
    addVillageCovers(demoRepository())
    for (const testCase of CASES) {
      results.push(await runCase(testCase, turn => {
        current = turn.model
        calls = 0
        return () => calls
      }))
    }
    const summary = summarize(results)
    const report = writeReport(`${BRAIN === 'v2' ? 'code-v2' : 'code'}${MODEL_OFF ? '-model-off' : ''}`, results)
    const passing = results.filter(result => result.pass).map(result => result.id).sort()
    if (MODEL_OFF) {
      console.log(`[contract:code] model off: brain=${BRAIN} data=${DATA_SOURCE} Pass ${summary.pass}/${summary.total} — report ${report}`)
      return
    }
    console.log(`[contract:code] brain=${BRAIN} data=${DATA_SOURCE} Pass ${summary.pass}/${summary.total} — ${JSON.stringify(summary.groups)} — report ${report}`)

    if (process.env.AIT_CONTRACT_UPDATE === '1' || !existsSync(BASELINE)) {
      writeFileSync(BASELINE, JSON.stringify({ pass: passing.length, total: summary.total, passing }, null, 1) + '\n')
      return
    }
    const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as { passing: string[] }
    const broken = baseline.passing.filter(id => !passing.includes(id))
    const fixed = passing.filter(id => !baseline.passing.includes(id))
    if (fixed.length) console.log(`[contract:code] Mới pass: ${fixed.join(', ')}`)
    expect(broken, `Case đang pass bị hỏng: ${broken.join(', ')} (xem ${report})`).toEqual([])
  }, 300_000)
})
