export interface TokenUsage {
  inputTokens: number
  outputTokens: number
}

export interface ModelNeuronRate {
  inputPerMillion: number
  outputPerMillion: number
}

export const MODEL_NEURON_RATES: Record<string, ModelNeuronRate> = {
  '@cf/meta/llama-3.1-8b-instruct': { inputPerMillion: 25608, outputPerMillion: 75147 },
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': { inputPerMillion: 26668, outputPerMillion: 204805 },
  '@cf/zai-org/glm-4.7-flash': { inputPerMillion: 5500, outputPerMillion: 36400 },
}

function tokenCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined
}

function findTokenUsage(value: unknown, seen: Set<object>): TokenUsage | undefined {
  if (!value || typeof value !== 'object' || seen.has(value)) return undefined
  seen.add(value)

  const record = value as Record<string, unknown>
  const usage = record.usage
  if (usage && typeof usage === 'object') {
    const fields = usage as Record<string, unknown>
    const inputTokens = tokenCount(fields.prompt_tokens ?? fields.input_tokens ?? fields.promptTokens ?? fields.inputTokens)
    const outputTokens = tokenCount(fields.completion_tokens ?? fields.output_tokens ?? fields.completionTokens ?? fields.outputTokens)
    if (inputTokens !== undefined && outputTokens !== undefined) return { inputTokens, outputTokens }
  }

  for (const child of Object.values(record)) {
    const found = findTokenUsage(child, seen)
    if (found) return found
  }
  return undefined
}

export function extractTokenUsage(responseBody: unknown): TokenUsage | undefined {
  return findTokenUsage(responseBody, new Set())
}

export function extractPickupStatus(responseBody: unknown): string | undefined {
  if (!responseBody || typeof responseBody !== 'object') return undefined
  const record = responseBody as Record<string, unknown>
  const result = record.result && typeof record.result === 'object'
    ? record.result as Record<string, unknown>
    : record
  const choice = Array.isArray(result.choices) ? result.choices[0] as Record<string, unknown> | undefined : undefined
  const message = choice?.message && typeof choice.message === 'object'
    ? choice.message as Record<string, unknown>
    : undefined
  const rawText = message?.content ?? result.response ?? result.text
  if (typeof rawText !== 'string') return undefined
  try {
    const parsed: unknown = JSON.parse(rawText)
    if (!parsed || typeof parsed !== 'object') return undefined
    const update = (parsed as Record<string, unknown>).state_update
    if (!update || typeof update !== 'object') return undefined
    const pickup = (update as Record<string, unknown>).pickup
    if (!pickup || typeof pickup !== 'object') return undefined
    const status = (pickup as Record<string, unknown>).status
    return typeof status === 'string' ? status : undefined
  } catch {
    return undefined
  }
}

export function neuronsForUsage(model: string, usage: TokenUsage): number | undefined {
  const rate = MODEL_NEURON_RATES[model]
  if (!rate) return undefined
  return (
    usage.inputTokens * rate.inputPerMillion
    + usage.outputTokens * rate.outputPerMillion
  ) / 1_000_000
}

export function isDailyNeuronQuotaError(status: number, body: string): boolean {
  if (status !== 429) return false
  let codes: string[] = []
  try {
    const parsed: unknown = JSON.parse(body)
    const visit = (value: unknown) => {
      if (!value || typeof value !== 'object') return
      const record = value as Record<string, unknown>
      if (record.code !== undefined) codes.push(String(record.code))
      for (const child of Object.values(record)) visit(child)
    }
    visit(parsed)
  } catch {
    // Error bodies may be plain text.
  }
  const text = body.toLowerCase()
  const mentionsDailyAllocation = /daily.{0,80}(?:neuron|free allocation|limit)|(?:neuron|free allocation).{0,80}daily|10,?000.{0,30}neuron/i.test(text)
  return mentionsDailyAllocation || (codes.includes('4006') && /daily|neurons|free allocation/i.test(text))
}

export function retryDelayMs(
  retryNumber: number,
  retryAfter: string | null,
  nowMs = Date.now(),
): number {
  const exponentialMs = Math.min(30_000, 1_000 * (2 ** Math.max(0, retryNumber - 1)))
  if (!retryAfter) return exponentialMs

  const seconds = Number(retryAfter)
  const dateMs = Date.parse(retryAfter)
  const retryAfterMs = Number.isFinite(seconds)
    ? Math.max(0, seconds * 1_000)
    : Number.isFinite(dateMs)
      ? Math.max(0, dateMs - nowMs)
      : 0
  return Math.max(exponentialMs, retryAfterMs)
}
