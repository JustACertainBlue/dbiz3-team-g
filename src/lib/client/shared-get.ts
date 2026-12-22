'use client'

// The shared header and the page under it ask for the same thing at the same moment (session, account). Callers that ask within
// SHARE_WINDOW_MS while the request is still running get that request's answer; nothing is kept after it ends, so this is not a cache.
// The window keeps a caller from joining a slow request that started before a login, logout or save.
export const SHARE_WINDOW_MS = 1_000
export interface SharedAnswer { ok: boolean; status: number; body: any }
const running = new Map<string, { at: number; answer: Promise<SharedAnswer> }>()

/** GET a JSON API (never from the browser cache), joining an identical request that is already running. */
export function sharedGet(url: string): Promise<SharedAnswer> {
  const current = running.get(url)
  if (current && Date.now() - current.at <= SHARE_WINDOW_MS) return current.answer
  const answer = fetch(url, { cache: 'no-store' }).then(async response => ({ ok: response.ok, status: response.status, body: await response.json() }))
  const entry = { at: Date.now(), answer }
  running.set(url, entry)
  const forget = () => { if (running.get(url) === entry) running.delete(url) }
  answer.then(forget, forget)
  return answer
}
