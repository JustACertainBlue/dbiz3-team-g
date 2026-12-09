import { describe, expect, it } from 'vitest'
import {
  extractTokenUsage,
  extractPickupStatus,
  isDailyNeuronQuotaError,
  neuronsForUsage,
  retryDelayMs,
} from './ait-replay-support'

describe('AIT replay metering and retry support', () => {
  it('extracts input and output token usage from Workers AI response shapes', () => {
    expect(extractTokenUsage({
      result: { usage: { prompt_tokens: 1200, completion_tokens: 90 } },
    })).toEqual({ inputTokens: 1200, outputTokens: 90 })
    expect(extractTokenUsage({
      usage: { input_tokens: 800, output_tokens: 40 },
    })).toEqual({ inputTokens: 800, outputTokens: 40 })
    expect(extractTokenUsage({ result: { response: 'no usage available' } })).toBeUndefined()
  })

  it('reads the model-emitted pickup status from the structured response', () => {
    expect(extractPickupStatus({
      result: {
        response: JSON.stringify({ state_update: { pickup: { status: 'not_needed' } } }),
      },
    })).toBe('not_needed')
    expect(extractPickupStatus({ result: { response: 'not JSON' } })).toBeUndefined()
  })

  it('calculates model-specific neurons from actual token usage', () => {
    expect(neuronsForUsage('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
    })).toBe(231473)
    expect(neuronsForUsage('@cf/zai-org/glm-4.7-flash', {
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
    })).toBe(41900)
    expect(neuronsForUsage('@cf/unknown/model', { inputTokens: 1, outputTokens: 1 })).toBeUndefined()
  })

  it('stops only for 429 responses that identify the daily neuron allocation', () => {
    expect(isDailyNeuronQuotaError(429, JSON.stringify({
      errors: [{ code: 4006, message: 'Daily free allocation of 10,000 Neurons exceeded' }],
    }))).toBe(true)
    expect(isDailyNeuronQuotaError(429, 'rate limit exceeded; retry shortly')).toBe(false)
    expect(isDailyNeuronQuotaError(503, 'Daily free allocation of 10,000 Neurons exceeded')).toBe(false)
  })

  it('uses exponential retry delay and never retries before Retry-After', () => {
    expect(retryDelayMs(1, null)).toBe(1000)
    expect(retryDelayMs(3, null)).toBe(4000)
    expect(retryDelayMs(2, '8')).toBe(8000)
    expect(retryDelayMs(2, 'not-a-date')).toBe(2000)
    expect(retryDelayMs(1, 'Thu, 01 Jan 1970 00:00:02 GMT', 0)).toBe(2000)
  })
})
