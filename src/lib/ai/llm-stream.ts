/**
 * Streaming text from the two free writing providers (jade 18/12, "stream thật, kiểm từng câu"): Gemini (the writing
 * model) and Groq are asked at the same time with `stream: true`; the one whose first words arrive first is read to
 * the end and the other is cancelled. Both speak the OpenAI-compatible server-sent events format
 * ("data: {choices:[{delta:{content}}]}" lines, then "data: [DONE]"). Message text is never logged.
 */
import { GroqClient } from './groq-client'
import { COMPAT_PROVIDERS, OpenAiCompatClient } from './openai-compat-client'
import type { CloudflareChatMessage } from './cloudflare-client'
import { logger } from '../log'

export interface StreamSource {
  name: string
  model: string
  url: string
  key: string
  /** Extra body fields (reasoning effort, token limit name). */
  body: Record<string, unknown>
}

export interface TextStream {
  provider: string
  model: string
  /** The text pieces, in order, until the provider finishes, fails or the deadline passes. */
  chunks: AsyncGenerator<string>
}

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'

/** The writing sources that have a key: Gemini (write model) and Groq. */
export function writeStreamSources(maxTokens: number): StreamSource[] {
  const sources: StreamSource[] = []
  const gemini = new OpenAiCompatClient(COMPAT_PROVIDERS[0])
  if (gemini.isConfigured()) {
    const model = gemini.modelFor('write')
    sources.push({ name: 'gemini', model, url: COMPAT_PROVIDERS[0].url, key: gemini.apiKey!, body: { max_tokens: Math.max(maxTokens, 1024), ...(COMPAT_PROVIDERS[0].reasoning?.(model) ?? {}) } })
  }
  const groq = new GroqClient()
  if (groq.apiKey) {
    const model = groq.primaryModel
    sources.push({
      name: 'groq', model, url: GROQ_URL, key: groq.apiKey,
      body: model.startsWith('openai/gpt-oss') ? { max_completion_tokens: Math.max(maxTokens, 4096), reasoning_effort: 'low' } : { max_tokens: maxTokens },
    })
  }
  return sources
}

/** The content pieces of an OpenAI-compatible SSE body. Ends at [DONE] or when the body ends. */
export async function* sseContent(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let newline: number
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (data === '[DONE]') return
        try {
          const piece = JSON.parse(data)?.choices?.[0]?.delta?.content
          if (typeof piece === 'string' && piece) yield piece
        } catch {
          // a keep-alive or a broken line: skip it
        }
      }
    }
  } finally {
    reader.releaseLock()
  }
}

/** Opens one source; resolves with its stream once the first non-empty piece arrived, or null on any failure. */
async function open(source: StreamSource, messages: CloudflareChatMessage[], controller: AbortController, fetchImpl: typeof fetch): Promise<{ first: string; rest: AsyncGenerator<string> } | null> {
  try {
    const response = await fetchImpl(source.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${source.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: source.model, messages, temperature: 0.4, stream: true, ...source.body }),
      signal: controller.signal,
    })
    if (!response.ok || !response.body) {
      logger.info('[AIT] stream attempt', { provider: source.name, model: source.model, status: response.status, outcome: 'refused' })
      return null
    }
    const rest = sseContent(response.body)
    for (;;) {
      const next = await rest.next()
      if (next.done) return null
      if (next.value.trim()) return { first: next.value, rest }
    }
  } catch {
    return null
  }
}

/**
 * Asks every source at once and keeps the first that starts writing. `deadlineMs` bounds the whole stream (first
 * words and the rest); past it the stream simply ends. Null when no source has a key or none starts in time.
 */
export async function raceTextStream(messages: CloudflareChatMessage[], options: { maxTokens: number; deadlineMs: number; sources?: StreamSource[]; fetchImpl?: typeof fetch }): Promise<TextStream | null> {
  const sources = options.sources ?? writeStreamSources(options.maxTokens)
  if (!sources.length) return null
  const controllers = sources.map(() => new AbortController())
  const timer = setTimeout(() => controllers.forEach(controller => controller.abort()), options.deadlineMs)
  const startedAt = performance.now()
  const attempts = sources.map((source, index) => open(source, messages, controllers[index], options.fetchImpl ?? fetch).then(opened => opened ? { index, ...opened } : null))
  // The first attempt that opens wins; a failed one waits for the others.
  const winner = await new Promise<{ index: number; first: string; rest: AsyncGenerator<string> } | null>(resolve => {
    let left = attempts.length
    for (const attempt of attempts) {
      attempt.then(result => {
        if (result) resolve(result)
        else if (--left === 0) resolve(null)
      })
    }
  })
  if (!winner) {
    clearTimeout(timer)
    logger.info('[AIT] stream race', { outcome: 'none', duration_ms: Math.round(performance.now() - startedAt) })
    return null
  }
  controllers.forEach((controller, index) => { if (index !== winner.index) controller.abort() })
  const source = sources[winner.index]
  logger.info('[AIT] stream race', { outcome: 'first_words', provider: source.name, model: source.model, duration_ms: Math.round(performance.now() - startedAt) })
  async function* chunks(): AsyncGenerator<string> {
    try {
      yield winner!.first
      for await (const piece of winner!.rest) yield piece
    } catch {
      // aborted at the deadline or the connection dropped: what came so far stands
    } finally {
      clearTimeout(timer)
    }
  }
  return { provider: source.name, model: source.model, chunks: chunks() }
}
