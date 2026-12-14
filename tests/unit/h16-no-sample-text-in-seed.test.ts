import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// H16 (Entry 165): the seed and its generator must never bring the sample chat text back when the data is reloaded.
const SAMPLE = /\[DEMO\]|yêu cầu mẫu|giao dịch thật|dữ liệu giả lập|Nhờ tư vấn|Xưởng \d+,? đoàn/i
const files = ['data/seed/chat_messages.csv', 'data/seed/booking_status_history.csv', 'data/seed/quote_requests.csv', 'data/scripts/generate_seed.py']

describe('seed and generator contain no sample chat text', () => {
  for (const file of files) it(file, () => expect(readFileSync(file, 'utf8')).not.toMatch(SAMPLE))
})
