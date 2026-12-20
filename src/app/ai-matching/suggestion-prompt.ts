import type { RecommendationView } from './matching-view'

type SuggestionDetails = Pick<RecommendationView, 'experience_id' | 'experience_name' | 'provider_name'>

export const ADDITIONAL_SUGGESTION_INSTRUCTION =
  'The customer wants to know more about this selected experience. Use only the verified catalog facts below and the current conversation criteria. In conversational_reply, write one warm, natural sentence that says what the group will see or do there and why it fits them. Describe what the experience offers; if a common feature is missing (for example no hands-on part), mention it gently as part of what it offers instead of opening with a negative. Never mention internal rules, card counts, quotas, or filtering. Do not list duration, capacity, or cost unless the customer asked about that detail. Preserve the current conversation context.'

export function additionalSuggestionPrompt(suggestion: SuggestionDetails) {
  const experienceName = suggestion.experience_name?.trim() || 'trải nghiệm được gợi ý này'
  const providerName = suggestion.provider_name?.trim()

  return {
    displayText: `Tìm hiểu thêm về ${experienceName}${providerName ? ` - ${providerName}` : ''}`,
    hiddenInstruction: ADDITIONAL_SUGGESTION_INSTRUCTION,
    selectedExperienceId: suggestion.experience_id,
  }
}
