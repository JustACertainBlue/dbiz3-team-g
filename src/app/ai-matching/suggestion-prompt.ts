import type { RecommendationView } from './matching-view'

type SuggestionDetails = Pick<RecommendationView, 'experience_id' | 'experience_name' | 'provider_name'>

export const ADDITIONAL_SUGGESTION_INSTRUCTION =
  'Use the verified catalog facts for this selected experience and the current conversation criteria. Give one short, grounded reason for the card. Do not list duration, capacity, or cost unless the customer asked about that detail. Preserve the current conversation context.'

export function additionalSuggestionPrompt(suggestion: SuggestionDetails) {
  const experienceName = suggestion.experience_name?.trim() || 'trải nghiệm được gợi ý này'
  const providerName = suggestion.provider_name?.trim()

  return {
    displayText: `Tìm hiểu thêm về ${experienceName}${providerName ? ` - ${providerName}` : ''}`,
    hiddenInstruction: ADDITIONAL_SUGGESTION_INSTRUCTION,
    selectedExperienceId: suggestion.experience_id,
  }
}
