import { afterEach, describe, expect, it, vi } from 'vitest'
import { attemptTimeoutMs, budgetExhausted, parseBudget, reasonsBudget } from '@/lib/ai/call-budget'
import { GroqClient } from '@/lib/ai/groq-client'
import { OpenRouterClient } from '@/lib/ai/openrouter-client'
import { CloudflareAiClient } from '@/lib/ai/cloudflare-client'
import { withArrivedReasons, pendingReasonJob } from '@/app/ai-matching/matching-view'

describe('AIT call budget', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('caps one attempt by its own limit and by what is left of the chain', () => {
    expect(attemptTimeoutMs(30000, undefined, 0)).toBe(30000)
    expect(attemptTimeoutMs(30000, { timeout_ms: 9000 }, 0)).toBe(9000)
    expect(attemptTimeoutMs(30000, { timeout_ms: 9000, deadline_at: 5000 }, 1000)).toBe(4000)
    expect(budgetExhausted(30000, { deadline_at: 1200 }, 1000)).toBe(true)
    const parse = parseBudget(0)
    expect(parse).toEqual({ timeout_ms: 9000, deadline_at: 20000, max_tokens: 900 })
    expect(reasonsBudget(0).deadline_at).toBe(15000)
  })

  it('every provider skips the request once the chain deadline has passed', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const past = { deadline_at: Date.now() - 1 }
    const groq = await new GroqClient({ apiKey: 'k' } as never).runChat([{ role: 'user', content: 'x' }], past)
    const openrouter = await new OpenRouterClient({ apiKey: 'k' } as never).runChat([{ role: 'user', content: 'x' }], past)
    const cloudflare = await new CloudflareAiClient({ accountId: 'a', apiToken: 't' } as never).runChat([{ role: 'user', content: 'x' }], past)
    for (const result of [groq, openrouter, cloudflare]) expect(result).toMatchObject({ success: false, error: 'AIT call budget used up' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('reasons that arrive after the cards', () => {
  it('fills empty reasons, keeps the closest-distance note after the reason, and leaves cards without a reason alone', () => {
    const cards = [
      { experience_id: 'a', explanation: '' },
      { experience_id: 'b', explanation: 'Được ưu tiên theo khoảng cách gần; khoảng 12 km.' },
      { experience_id: 'c', explanation: 'Được ưu tiên theo khoảng cách gần; khoảng 9 km.' },
      { experience_id: 'd', explanation: '' },
    ]
    expect(withArrivedReasons(cards, { a: 'Lý do A.', b: 'Lý do B.', c: 'Cách điểm đón 9 km, có thực hành.' })).toEqual([
      { experience_id: 'a', explanation: 'Lý do A.' },
      { experience_id: 'b', explanation: 'Lý do B. Được ưu tiên theo khoảng cách gần; khoảng 12 km.' },
      { experience_id: 'c', explanation: 'Cách điểm đón 9 km, có thực hành.' },
      { experience_id: 'd', explanation: '' },
    ])
    expect(withArrivedReasons(undefined, { a: 'x' })).toBeUndefined()
    expect(pendingReasonJob({ reasons_pending: true, reason_job_id: 'j1' })).toBe('j1')
    expect(pendingReasonJob({ reasons_pending: false, reason_job_id: 'j1' })).toBeUndefined()
  })
})
