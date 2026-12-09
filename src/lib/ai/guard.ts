// Checks made before a message is sent to a paid language model. Nothing here logs message content.

export const MAX_MESSAGE_CHARS = 2000 // same limit as MessageTextSchema (1-2000 characters)

// A "<" starts markup only when a letter, "/", "!" or "?" follows it. "<150k" and "< 200.000" are budget
// symbols, not tags, so they are never touched.
const BLOCK_ELEMENTS = /<(script|style|iframe|object|embed|noscript|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi
const HTML_COMMENTS = /<!--[\s\S]*?(?:-->|$)/g
const COMPLETE_TAGS = /<\/?[a-zA-Z!?][^<>]*>/g
const UNTERMINATED_TAG = /<[a-zA-Z/!?][\s\S]*$/

/**
 * ROB-03: removes HTML, script and style content in code, so the model and the stored message only
 * ever see the real request. What cannot be parsed as a complete tag is dropped up to the end, and
 * any tag opener that is still left is escaped.
 */
export function stripMarkup(text: string): string {
  if (!text.includes('<')) return text
  return text
    .replace(HTML_COMMENTS, ' ')
    .replace(BLOCK_ELEMENTS, ' ')
    .replace(COMPLETE_TAGS, ' ')
    .replace(UNTERMINATED_TAG, ' ')
    .replace(/<(?=[a-zA-Z/!?])/g, '&lt;')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

export function sanitizeInput(
  text: unknown,
  max = MAX_MESSAGE_CHARS
): { ok: boolean; text: string; reason?: 'empty' | 'too_long' | 'no_valid_content' } {
  if (typeof text !== 'string') return { ok: false, text: '', reason: 'empty' }
  const cleaned = text
    .replace(/[​-‏⁠﻿]/g, '') // zero-width characters
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '') // control characters except \n and \t
    .normalize('NFC')
    .trim()
  if (cleaned.length === 0) return { ok: false, text: '', reason: 'empty' }
  const withoutMarkup = stripMarkup(cleaned)
  // Only markup was sent: there is no request left to answer.
  if (withoutMarkup.length === 0) return { ok: false, text: '', reason: 'no_valid_content' }
  if (Array.from(withoutMarkup).length > max) return { ok: false, text: withoutMarkup, reason: 'too_long' }
  return { ok: true, text: withoutMarkup }
}

/** Sliding-window limiter kept in memory, per key. */
export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }) {
  const store = new Map<string, number[]>()
  return {
    check(key: string, nowMs: number): { allowed: boolean; retryAfterMs?: number } {
      const history = (store.get(key) ?? []).filter(at => nowMs - at < windowMs)
      if (history.length < limit) {
        history.push(nowMs)
        store.set(key, history)
        return { allowed: true }
      }
      store.set(key, history)
      return { allowed: false, retryAfterMs: history[0] + windowMs - nowMs }
    },
    reset() { store.clear() },
  }
}
