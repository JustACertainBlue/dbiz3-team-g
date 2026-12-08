import type { ApiResult } from './matching-view'

export async function postJsonWithTimeout(
  url: string,
  body: unknown,
  timeoutMs = 25_000,
): Promise<ApiResult> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) }
  } catch {
    return { networkError: true }
  } finally {
    clearTimeout(timeoutId)
  }
}
