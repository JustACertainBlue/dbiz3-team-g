import { afterEach, describe, expect, it, vi } from 'vitest'
import { postJsonWithTimeout } from '@/app/ai-matching/request'

describe('AIT client request timeout', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('aborts a pending request after 25 seconds and returns a network failure', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    }))
    vi.stubGlobal('fetch', fetchMock)

    const request = postJsonWithTimeout('/api/ait/matching', {})
    await vi.advanceTimersByTimeAsync(24_999)
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)

    await expect(request).resolves.toEqual({ networkError: true })
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
  })
})
