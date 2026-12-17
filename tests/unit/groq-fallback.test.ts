import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CloudflareAiClient } from '@/lib/ai/cloudflare-client'
import { OpenRouterClient } from '@/lib/ai/openrouter-client'
import { GroqClient } from '@/lib/ai/groq-client'
import { ConversationalAiService, AiServiceUnavailableError } from '@/lib/ai/llm-service'
import { QuotaManager } from '@/lib/ai/quota-manager'
import { restoreRealClients } from '../helpers/ait-fake-clients'

// OpenRouter is off by default since 16/12 (jade); these tests cover it as the opt-in last fallback.
process.env.AIT_OPENROUTER = '1'

const state = {
  craft: { action: 'set', crafts: ['pottery'], unsupported_craft: null },
  group_size: { action: 'set', value: 12 },
  date: { action: 'keep' }, budget: { action: 'keep' }, pickup: { status: 'unknown', area: null, other_text: null },
  ranking_preference: { action: 'keep', value: 'none' }, radius_km: { action: 'keep', value: null }, excluded_crafts: [],
}
const okText = (reply: string) => JSON.stringify({ intent: 'tour_matching', conversational_reply: reply, state_update: state })
const provider = (answer: unknown, configured = true) => ({ isConfigured: () => configured, runChat: vi.fn().mockResolvedValue(answer) })
const asCf = (p: unknown) => p as unknown as CloudflareAiClient
const asOr = (p: unknown) => p as unknown as OpenRouterClient
const asGroq = (p: unknown) => p as unknown as GroqClient
const quota429 = { success: false, status: 429, isQuotaExhausted: true, error: 'Daily 10,000 Neurons quota exceeded (error 10016)' }
const run = () => ConversationalAiService.processConversation([{ sender: 'Agency', text: 'Đoàn 12 khách đi làm gốm Bát Tràng' }])

describe('provider chain Cloudflare -> Groq -> OpenRouter', () => {
  beforeEach(async () => { await QuotaManager.resetCooldown() })
  afterEach(() => restoreRealClients())

  it('Cloudflare 429 goes straight to Groq and OpenRouter is not called', async () => {
    const cf = provider(quota429); const groq = provider({ success: true, text: okText('Groq trả lời'), modelUsed: 'llama-3.3-70b-versatile' }); const or = provider({ success: true, text: okText('OR') })
    ConversationalAiService.setClients(asCf(cf), asOr(or), asGroq(groq))
    const result = await run()
    expect(result.modelUsed).toBe('groq:llama-3.3-70b-versatile')
    expect(result.conversational_reply).toContain('Groq')
    expect(cf.runChat).toHaveBeenCalledTimes(1)
    expect(or.runChat).not.toHaveBeenCalled()
  })

  it('Cloudflare and Groq both failing falls to OpenRouter', async () => {
    const cf = provider({ success: false, status: 503, error: 'unavailable' }); const groq = provider({ success: false, status: 429, isQuotaExhausted: true })
    const or = provider({ success: true, text: okText('OpenRouter trả lời'), modelUsed: 'meta/x:free' })
    ConversationalAiService.setClients(asCf(cf), asOr(or), asGroq(groq))
    const result = await run()
    expect(result.modelUsed).toBe('openrouter:meta/x:free')
    expect(groq.runChat).toHaveBeenCalledTimes(1)
  })

  it('without a Groq key the chain goes Cloudflare -> OpenRouter', async () => {
    const cf = provider(quota429); const groq = provider({ success: true, text: okText('không dùng') }, false); const or = provider({ success: true, text: okText('OR'), modelUsed: 'm' })
    ConversationalAiService.setClients(asCf(cf), asOr(or), asGroq(groq))
    expect((await run()).modelUsed).toBe('openrouter:m')
    expect(groq.runChat).not.toHaveBeenCalled()
  })

  it('Groq invalid JSON moves on to OpenRouter after one retry on Groq', async () => {
    const cf = provider(quota429); const groq = provider({ success: true, text: 'not json', modelUsed: 'g' }); const or = provider({ success: true, text: okText('OR ok'), modelUsed: 'm' })
    ConversationalAiService.setClients(asCf(cf), asOr(or), asGroq(groq))
    const result = await run()
    expect(result.modelUsed).toBe('openrouter:m')
    expect(groq.runChat).toHaveBeenCalledTimes(2)
  })

  it('all providers failing raises the unavailable error (the route turns it into a friendly message)', async () => {
    const down = { success: false, error: 'boom' }
    ConversationalAiService.setClients(asCf(provider(down)), asOr(provider(down)), asGroq(provider(down)))
    await expect(run()).rejects.toBeInstanceOf(AiServiceUnavailableError)
  })

  it('Groq alone is enough to be configured', () => {
    ConversationalAiService.setClients(asCf(provider(null, false)), asOr(provider(null, false)), asGroq(provider(null, true)))
    expect(ConversationalAiService.isConfigured()).toBe(true)
  })

  it('a real Groq key in the environment is not used when a test installs only Cloudflare/OpenRouter fakes', async () => {
    const down = { success: false, error: 'boom' }
    ConversationalAiService.setClients(asCf(provider(down)), asOr(provider(down)))
    await expect(run()).rejects.toBeInstanceOf(AiServiceUnavailableError)
  })
})

describe('GroqClient', () => {
  const reply = (body: unknown, status = 200) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }))
  afterEach(() => vi.unstubAllGlobals())

  it('is not configured without a key and never calls the network', async () => {
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock)
    const client = new GroqClient({ apiKey: '' })
    expect(client.isConfigured()).toBe(false)
    expect((await client.runChat([{ role: 'user', content: 'hi' }])).success).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('classifies 429 as quota exhaustion and never leaks the response body', async () => {
    vi.stubGlobal('fetch', reply({ error: { message: 'Rate limit reached for model; secret-detail' } }, 429))
    const result = await new GroqClient({ apiKey: 'k' }).runChat([{ role: 'user', content: 'hi' }])
    expect(result).toMatchObject({ success: false, status: 429, isQuotaExhausted: true })
    expect(result.error).not.toContain('secret-detail')
  })

  it('gpt-oss gets low reasoning effort, a large completion budget and strict json_schema', async () => {
    const fetchMock = reply({ model: 'openai/gpt-oss-20b', choices: [{ message: { content: '{"a":1}' }, finish_reason: 'stop' }] })
    vi.stubGlobal('fetch', fetchMock)
    const schema = { type: 'json_schema' as const, json_schema: { name: 'x', schema: {} } }
    const result = await new GroqClient({ apiKey: 'k', primaryModel: 'openai/gpt-oss-20b' }).runChat([{ role: 'user', content: 'hi' }], { response_format: schema })
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.reasoning_effort).toBe('low')
    expect(body.max_completion_tokens).toBeGreaterThanOrEqual(4096)
    expect(body.response_format.type).toBe('json_schema')
    expect(result).toMatchObject({ success: true, text: '{"a":1}' })
  })

  it('a model without json_schema support is sent plain JSON mode', async () => {
    const fetchMock = reply({ choices: [{ message: { content: '{}' }, finish_reason: 'stop' }] })
    vi.stubGlobal('fetch', fetchMock)
    await new GroqClient({ apiKey: 'k', primaryModel: 'llama-3.3-70b-versatile' }).runChat([{ role: 'user', content: 'hi' }], { response_format: { type: 'json_schema', json_schema: { name: 'x', schema: {} } } })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).response_format).toEqual({ type: 'json_object' })
  })

  it('JSON mode refused (400) → once more without response_format (real run 17/12)', async () => {
    const bodies: any[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
      bodies.push(JSON.parse(init.body))
      return bodies.length === 1
        ? new Response('{"error":{"code":"json_validate_failed"}}', { status: 400 })
        : new Response(JSON.stringify({ choices: [{ message: { content: '{"a":1}' }, finish_reason: 'stop' }] }), { status: 200 })
    }))
    const result = await new GroqClient({ apiKey: 'k', primaryModel: 'openai/gpt-oss-20b' }).runChat([{ role: 'user', content: 'hi' }], { response_format: { type: 'json_object' } })
    expect(bodies).toHaveLength(2)
    expect(bodies[1].response_format).toBeUndefined()
    expect(result).toMatchObject({ success: true, text: '{"a":1}' })
  })

  it('empty or truncated content is a failure so the next provider answers', async () => {
    vi.stubGlobal('fetch', reply({ choices: [{ message: { content: '' }, finish_reason: 'length' }] }))
    expect((await new GroqClient({ apiKey: 'k' }).runChat([{ role: 'user', content: 'hi' }])).success).toBe(false)
  })

  it('tolerates quotes and spaces in GROQ_MODEL', () => {
    vi.stubEnv('GROQ_MODEL', ' "openai/gpt-oss-20b" ')
    expect(new GroqClient({ apiKey: 'k' }).primaryModel).toBe('openai/gpt-oss-20b')
    vi.unstubAllEnvs()
  })

  it('a timeout is a network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' })))
    expect(await new GroqClient({ apiKey: 'k' }).runChat([{ role: 'user', content: 'hi' }])).toMatchObject({ success: false, isNetworkError: true })
  })
})

describe('reading a message asks Groq and Gemini at once (real runs 17/12)', () => {
  afterEach(() => restoreRealClients())
  const json = { success: true, text: '{"a":1}' }
  const later = (answer: unknown, ms: number) => ({ isConfigured: () => true, runChat: vi.fn(() => new Promise(r => setTimeout(() => r(answer), ms))) })

  it('parse: both are asked, the faster usable answer wins', async () => {
    const chain = later({ ...json, modelUsed: 'gemini:flash' }, 80); const groq = later({ ...json, modelUsed: 'openai/gpt-oss-20b' }, 5)
    ConversationalAiService.setClients(asCf(chain), asOr(provider(null, false)), asGroq(groq))
    const out = await ConversationalAiService.runJsonCall('s', 'u', { timeout_ms: 500 }, 'parse')
    expect(out?.modelUsed).toBe('groq:openai/gpt-oss-20b')
    expect(chain.runChat).toHaveBeenCalledTimes(1)
  })

  it('parse: the faster one fails → the other answer is used', async () => {
    const chain = later({ ...json, modelUsed: 'gemini:flash' }, 30); const groq = later({ success: false, status: 503 }, 5)
    ConversationalAiService.setClients(asCf(chain), asOr(provider(null, false)), asGroq(groq))
    const out = await ConversationalAiService.runJsonCall('s', 'u', { timeout_ms: 500 }, 'parse')
    expect(out?.modelUsed).toBe('gemini:flash')
    expect(groq.runChat).toHaveBeenCalledTimes(1)
  })

  it('parse: both fail → null', async () => {
    ConversationalAiService.setClients(asCf(later({ success: false }, 5)), asOr(provider(null, false)), asGroq(later({ success: false }, 10)))
    expect(await ConversationalAiService.runJsonCall('s', 'u', { timeout_ms: 500 }, 'parse')).toBeNull()
  })

  it('write: asked in parallel too, with the write role and without Cloudflare (Hydrogen 0/22 in the real run 17/12)', async () => {
    const chain = later({ ...json, modelUsed: 'gemini:hydrogen' }, 60); const groq = later({ ...json, modelUsed: 'g' }, 5)
    ConversationalAiService.setClients(asCf(chain), asOr(provider(null, false)), asGroq(groq))
    const out = await ConversationalAiService.runJsonCall('s', 'u', { timeout_ms: 500 }, 'write')
    expect(out?.modelUsed).toBe('groq:g')
    expect(chain.runChat).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ role: 'write', skipCloudflare: true }))
  })

  it('a fast refusal is tried once more when time is left; a slow failure is not', async () => {
    const chain = { isConfigured: () => true, runChat: vi.fn().mockResolvedValueOnce({ success: false, status: 503 }).mockResolvedValue({ ...json, modelUsed: 'gemini:flash' }) }
    ConversationalAiService.setClients(asCf(chain), asOr(provider(null, false)), asGroq(provider(null, false)))
    expect((await ConversationalAiService.runJsonCall('s', 'u', { timeout_ms: 3000, deadline_at: Date.now() + 3000 }, 'write'))?.modelUsed).toBe('gemini:flash')
    expect(chain.runChat).toHaveBeenCalledTimes(2)

    const slow = later({ success: false, status: 503 }, 1600)
    ConversationalAiService.setClients(asCf(slow), asOr(provider(null, false)), asGroq(provider(null, false)))
    expect(await ConversationalAiService.runJsonCall('s', 'u', { timeout_ms: 5000, deadline_at: Date.now() + 5000 }, 'write')).toBeNull()
    expect(slow.runChat).toHaveBeenCalledTimes(1)
  })

  it('no retry when too little time is left', async () => {
    const chain = provider({ success: false, status: 429 })
    ConversationalAiService.setClients(asCf(chain), asOr(provider(null, false)), asGroq(provider(null, false)))
    expect(await ConversationalAiService.runJsonCall('s', 'u', { timeout_ms: 1000, deadline_at: Date.now() + 1000 }, 'parse')).toBeNull()
    expect(chain.runChat).toHaveBeenCalledTimes(1)
  })

  it('an answer that is not a JSON object does not win', async () => {
    const chain = later({ success: true, text: 'xin chào', modelUsed: 'gemini:flash' }, 5); const groq = later({ ...json, modelUsed: 'g' }, 40)
    ConversationalAiService.setClients(asCf(chain), asOr(provider(null, false)), asGroq(groq))
    expect((await ConversationalAiService.runJsonCall('s', 'u', { timeout_ms: 500 }, 'parse'))?.modelUsed).toBe('groq:g')
  })
})
