import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ADDITIONAL_SUGGESTION_INSTRUCTION, additionalSuggestionPrompt } from '@/app/ai-matching/suggestion-prompt'

const matchingPage = readFileSync('src/app/ai-matching/page.tsx', 'utf8')

describe('additional suggestion prompts', () => {
  it('keeps additional suggestions separate and sends a short visible message with hidden context', () => {
    expect(matchingPage).toContain('className="aim__suggestions"')
    expect(matchingPage).toContain('className="aim__suggestion"')
    expect(matchingPage).toContain('handleSendMessage(additionalSuggestionPrompt(rec))')
    expect(matchingPage).toContain('selected_experience_id')
  })

  it('returns a concise display message and a private, grounded instruction', () => {
    const prompt = additionalSuggestionPrompt({
      experience_id: 'experience-1',
      experience_name: 'Nghề làm nón lá',
      provider_name: 'Xưởng thủ công',
    })

    expect(prompt.displayText).toBe('Tìm hiểu thêm về Nghề làm nón lá - Xưởng thủ công')
    expect(prompt.hiddenInstruction).toBe(ADDITIONAL_SUGGESTION_INSTRUCTION)
    expect(prompt.hiddenInstruction).toMatch(/Do not list duration, capacity, or cost unless the customer asked/i)
    expect(prompt.selectedExperienceId).toBe('experience-1')
  })

  it('keeps catalog location details out of the visible message', () => {
    const prompt = additionalSuggestionPrompt({
      experience_id: 'experience-2',
      experience_name: 'Tham quan Lò Bầu Cổ & làm gốm',
      provider_name: '',
    })

    expect(prompt.displayText).toBe('Tìm hiểu thêm về Tham quan Lò Bầu Cổ & làm gốm')
    expect(prompt.displayText).not.toContain('Bát Tràng')
  })

  it('still builds a useful prompt when optional location and provider details are absent', () => {
    const prompt = additionalSuggestionPrompt({ experience_id: 'experience-3', experience_name: '', provider_name: '' })
    expect(prompt.displayText).toBe('Tìm hiểu thêm về trải nghiệm được gợi ý này')
    expect(prompt.hiddenInstruction).toContain('Preserve the current conversation context')
  })
})
