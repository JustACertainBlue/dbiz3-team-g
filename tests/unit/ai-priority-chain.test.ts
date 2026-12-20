import { afterEach, describe, expect, it, vi } from 'vitest'
import { COMPAT_PROVIDERS, OpenAiCompatClient, PriorityChainClient } from '@/lib/ai/openai-compat-client'
import type { CloudflareAiClient } from '@/lib/ai/cloudflare-client'

const KEYS = ['GEMINI_API_KEY'] as const
const saved = Object.fromEntries(KEYS.map(key => [key, process.env[key]]))
afterEach(() => { for (const key of KEYS) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key] } vi.unstubAllGlobals() })

const ok = (content: string, model = 'm') => new Response(JSON.stringify({ model, choices: [{ message: { content }, finish_reason: 'stop' }] }), { status: 200 })
const cloudflare = (text = '{"from":"cloudflare"}') => ({ isConfigured: () => true, fallbackModel: 'cf-fallback', runChat: vi.fn(async () => ({ success: true, text, isQuotaExhausted: false, isNetworkError: false })) })
const chain = (cf: ReturnType<typeof cloudflare>) => new PriorityChainClient(COMPAT_PROVIDERS.map(spec => new OpenAiCompatClient(spec)), cf as unknown as CloudflareAiClient)
const msgs = [{ role: 'user' as const, content: 'x' }]

describe('free provider chain: Gemini → Cloudflare', () => {
  it('asks Gemini first', async () => {
    for (const key of KEYS) process.env[key] = 'k'
    const fetchMock = vi.fn(async (url: string) => ok('{"from":"gemini"}'))
    vi.stubGlobal('fetch', fetchMock)
    const cf = cloudflare()
    const res = await chain(cf).runChat(msgs, { response_format: { type: 'json_object' } })
    expect(res.text).toBe('{"from":"gemini"}')
    expect(String(fetchMock.mock.calls[0][0])).toContain('generativelanguage.googleapis.com')
    expect(cf.runChat).not.toHaveBeenCalled()
  })
  it('moves on to Cloudflare when Gemini is out of quota, and skips Gemini without a key', async () => {
    process.env.GEMINI_API_KEY = 'k'
    const fetchMock = vi.fn(async () => new Response('{}', { status: 429 }))
    vi.stubGlobal('fetch', fetchMock)
    expect((await chain(cloudflare()).runChat(msgs)).text).toBe('{"from":"cloudflare"}')
    expect(fetchMock).toHaveBeenCalled()
    delete process.env.GEMINI_API_KEY
    fetchMock.mockClear()
    expect((await chain(cloudflare()).runChat(msgs)).text).toBe('{"from":"cloudflare"}')
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('has no Cerebras or Mistral provider (jade 16/12)', () => {
    expect(COMPAT_PROVIDERS.map(spec => spec.name)).toEqual(['gemini'])
  })
  it('falls back to Cloudflare when no free provider answers; a named model goes to Cloudflare only', async () => {
    for (const key of KEYS) delete process.env[key]
    const cf = cloudflare()
    expect((await chain(cf).runChat(msgs)).text).toBe('{"from":"cloudflare"}')
    process.env.GEMINI_API_KEY = 'k'
    const fetchMock = vi.fn(async () => ok('{}'))
    vi.stubGlobal('fetch', fetchMock)
    await chain(cf).runChat(msgs, { model: 'cf-fallback' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('retries once without JSON mode when the provider refuses it', async () => {
    process.env.GEMINI_API_KEY = 'k'
    const bodies: any[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => { bodies.push(JSON.parse(init.body)); return bodies.length === 1 ? new Response('{}', { status: 400 }) : ok('{"a":1}') }))
    const res = await new OpenAiCompatClient(COMPAT_PROVIDERS[0]).runChat(msgs, { response_format: { type: 'json_object' } })
    expect(res.success).toBe(true)
    expect(bodies[0].response_format).toEqual({ type: 'json_object' })
    expect(bodies[1].response_format).toBeUndefined()
  })
})

describe('one model per job (step 4): a model for reading, one for writing', () => {
  const ROLE_KEYS = ['GEMINI_MODEL', 'GEMINI_PARSE_MODEL', 'GEMINI_WRITE_MODEL'] as const
  const kept = Object.fromEntries(ROLE_KEYS.map(key => [key, process.env[key]]))
  afterEach(() => { for (const key of ROLE_KEYS) { if (kept[key] === undefined) delete process.env[key]; else process.env[key] = kept[key] } })

  it('picks the model by role', async () => {
    process.env.GEMINI_API_KEY = 'k'
    process.env.GEMINI_MODEL = 'gemini-4-hydrogen'
    delete process.env.GEMINI_PARSE_MODEL
    delete process.env.GEMINI_WRITE_MODEL
    const client = new OpenAiCompatClient(COMPAT_PROVIDERS[0])
    expect(client.modelFor('parse')).toBe('gemini-3.5-flash-lite')
    // jade 17/12: writing no longer follows GEMINI_MODEL (Hydrogen answered 0/22); its own default is Flash-lite.
    expect(client.modelFor('write')).toBe('gemini-3.5-flash-lite')
    process.env.GEMINI_PARSE_MODEL = 'flash-x'
    process.env.GEMINI_WRITE_MODEL = 'hydro-y'
    expect(client.modelFor('parse')).toBe('flash-x')
    expect(client.modelFor('write')).toBe('hydro-y')
    const bodies: any[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => { bodies.push(JSON.parse(init.body)); return ok('{}') }))
    const cf = cloudflare()
    await chain(cf).runChat(msgs, { role: 'write' } as any)
    expect(bodies[0].model).toBe('hydro-y')
  })
})

describe('reading a message skips Cloudflare (real run 17/12)', () => {
  it('Gemini fails → no Cloudflare call when skipCloudflare is set', async () => {
    process.env.GEMINI_API_KEY = 'k'
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })))
    const cf = cloudflare()
    const res = await chain(cf).runChat(msgs, { role: 'parse', skipCloudflare: true } as any)
    expect(res.success).toBe(false)
    expect(cf.runChat).not.toHaveBeenCalled()
  })
})
