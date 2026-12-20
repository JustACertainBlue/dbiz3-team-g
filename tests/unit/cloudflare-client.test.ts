import { afterEach, describe, expect, it, vi } from 'vitest'
import { CloudflareAiClient } from '@/lib/ai/cloudflare-client'

describe('Cloudflare AI model selection', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('reads the primary model and ordered fallback list from environment variables', () => {
    vi.stubEnv('CLOUDFLARE_AI_MODEL', '@cf/meta/llama-3.3-70b-instruct-fp8-fast')
    vi.stubEnv('CLOUDFLARE_AI_FALLBACK_MODELS', '@cf/zai-org/glm-4.7-flash,@cf/meta/llama-3.1-8b-instruct')
    const client = new CloudflareAiClient({ accountId: 'account', apiToken: 'token' })

    expect(client.primaryModel).toBe('@cf/meta/llama-3.3-70b-instruct-fp8-fast')
    expect(client.fallbackModels).toEqual([
      '@cf/zai-org/glm-4.7-flash',
      '@cf/meta/llama-3.1-8b-instruct',
    ])
  })

  it('defaults to the highest-accuracy measured model', () => {
    vi.stubEnv('CLOUDFLARE_AI_MODEL', '')
    vi.stubEnv('CLOUDFLARE_AI_FALLBACK_MODELS', '')
    vi.stubEnv('CLOUDFLARE_AI_FALLBACK_MODEL', '')
    const client = new CloudflareAiClient({ accountId: 'account', apiToken: 'token' })

    expect(client.primaryModel).toBe('@cf/meta/llama-3.3-70b-instruct-fp8-fast')
    expect(client.fallbackModels).toEqual([
      '@cf/zai-org/glm-4.7-flash',
      '@cf/meta/llama-3.1-8b-instruct',
    ])
  })

  it('only treats a confirmed daily-neuron quota response as quota exhaustion', () => {
    expect(CloudflareAiClient.isQuotaExhaustionError(429, 'Daily neuron allocation exceeded (error 10016)')).toBe(true)
    expect(CloudflareAiClient.isQuotaExhaustionError(429, 'Rate limit exceeded; retry after 10 seconds')).toBe(false)
    expect(CloudflareAiClient.isQuotaExhaustionError(503, 'Daily quota exceeded')).toBe(false)
  })

  it('tries fallback models in order after a provider error', async () => {
    vi.stubEnv('CLOUDFLARE_AI_MODEL', '@cf/meta/llama-3.3-70b-instruct-fp8-fast')
    vi.stubEnv('CLOUDFLARE_AI_FALLBACK_MODELS', '@cf/zai-org/glm-4.7-flash,@cf/meta/llama-3.1-8b-instruct')
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      urls.push(url)
      if (url.endsWith('@cf/meta/llama-3.3-70b-instruct-fp8-fast')) {
        return new Response('provider error', { status: 500 })
      }
      if (url.endsWith('@cf/zai-org/glm-4.7-flash')) {
        return new Response(JSON.stringify({ result: { response: 'ok' } }), { status: 200 })
      }
      return new Response('should not be called', { status: 500 })
    }))
    const client = new CloudflareAiClient({ accountId: 'account', apiToken: 'token' })

    const result = await client.runChat([{ role: 'user', content: 'hello' }])

    expect(result.success).toBe(true)
    expect(result.text).toBe('ok')
    expect(urls).toEqual([
      'https://api.cloudflare.com/client/v4/accounts/account/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      'https://api.cloudflare.com/client/v4/accounts/account/ai/run/@cf/zai-org/glm-4.7-flash',
    ])
  })

  it('exposes neuron usage from the successful Workers AI response for measured runs', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      result: { response: 'ok' },
      usage: { neurons: 37 },
    }), { status: 200 })))
    const client = new CloudflareAiClient({
      accountId: 'account',
      apiToken: 'token',
      primaryModel: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      fallbackModels: [],
    })

    await expect(client.runChat([{ role: 'user', content: 'hello' }])).resolves.toMatchObject({
      success: true,
      usage: { neurons: 37 },
    })
  })

  it('stops trying Workers AI models after a 503 so the service can use OpenRouter', async () => {
    vi.stubEnv('CLOUDFLARE_AI_MODEL', '@cf/meta/llama-3.3-70b-instruct-fp8-fast')
    vi.stubEnv('CLOUDFLARE_AI_FALLBACK_MODELS', '@cf/zai-org/glm-4.7-flash')
    const fetchMock = vi.fn(async () => new Response('temporarily unavailable', { status: 503 }))
    vi.stubGlobal('fetch', fetchMock)
    const client = new CloudflareAiClient({ accountId: 'account', apiToken: 'token' })

    const result = await client.runChat([{ role: 'user', content: 'hello' }])

    expect(result).toMatchObject({ success: false, status: 503, isQuotaExhausted: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('stops trying Workers AI models after the body confirms daily quota exhaustion', async () => {
    vi.stubEnv('CLOUDFLARE_AI_MODEL', '@cf/meta/llama-3.3-70b-instruct-fp8-fast')
    vi.stubEnv('CLOUDFLARE_AI_FALLBACK_MODELS', '@cf/zai-org/glm-4.7-flash')
    const fetchMock = vi.fn(async () => new Response('Daily neuron quota exceeded (error 10016)', { status: 429 }))
    vi.stubGlobal('fetch', fetchMock)
    const client = new CloudflareAiClient({ accountId: 'account', apiToken: 'token' })

    const result = await client.runChat([{ role: 'user', content: 'hello' }])

    expect(result).toMatchObject({ success: false, status: 429, isQuotaExhausted: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
