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

  it('tries fallback models in order after a provider error', async () => {
    vi.stubEnv('CLOUDFLARE_AI_MODEL', '@cf/meta/llama-3.3-70b-instruct-fp8-fast')
    vi.stubEnv('CLOUDFLARE_AI_FALLBACK_MODELS', '@cf/zai-org/glm-4.7-flash,@cf/meta/llama-3.1-8b-instruct')
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      urls.push(url)
      if (url.endsWith('@cf/meta/llama-3.3-70b-instruct-fp8-fast')) {
        return new Response('provider error', { status: 503 })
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
})
