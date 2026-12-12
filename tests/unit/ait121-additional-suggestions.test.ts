/**
 * Issue #188 — AIT121 AI Tour Matching.
 * - spec-AIT FR-008 (`docs/spec/specs/spec-AIT.md:239`, Must): "Generate and display the highest-ranked Experience
 *   recommendations and additional suitable suggestions"; §5.1 (:260) `additional_suggestions (Array<Object>; Optional —
 *   up to 5 additional eligible Experiences after the Top 5)`. The API already returns them; the screen must show them.
 * - screen-spec-AIT121 §3 #1 heading "AI Tour Matching": the page renders inside the shared app shell, so its own
 *   "Hanoi Artisan Bridge" top bar (a second header over the shell) and the fixed 100vh frame are removed.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { combineCraftProfiles, groupRecommendationsByCraft, matchResultsView } from '@/app/ai-matching/matching-view'
import { allocateCraftQuotas } from '@/lib/matching/craft-quota'

const item = (n: number) => ({ experience_id: `e${n}`, provider_id: `p${n}`, name: `Exp ${n}`, experience_name: `Exp ${n}`, provider_name: `Prov ${n}`, village_name: 'Bát Tràng',
  rank: n, match_score: 90 - n, price_per_person: 100000, max_participants: 20, explanation: `why ${n}` })

describe('#188 | AIT121 shows additional suggestions (FR-008)', () => {
  it('splits the five-card limit evenly across the requested crafts', () => {
    expect(allocateCraftQuotas(1)).toEqual([5])
    expect(allocateCraftQuotas(2)).toEqual([3, 2])
    expect(allocateCraftQuotas(3)).toEqual([2, 2, 1])
    expect(allocateCraftQuotas(0)).toEqual([])
  })

  it('maps top_matches and up to five additional_suggestions with the same card fields', () => {
    const view = matchResultsView({ top_matches: [item(1), item(2)], additional_suggestions: [6, 7, 8, 9, 10, 11].map(item) })
    expect(view.top.map(r => r.experience_id)).toEqual(['e1', 'e2'])
    expect(view.additional.map(r => r.experience_id)).toEqual(['e6', 'e7', 'e8', 'e9', 'e10'])
    expect(view.additional[0]).toEqual({ experience_id: 'e6', provider_id: 'p6', experience_name: 'Exp 6', provider_name: 'Prov 6', village_name: 'Bát Tràng',
      rank: 6, match_score: 84, price_per_person: 100000, max_participants: 20, explanation: 'why 6' })
  })

  it('no additional_suggestions → an empty list', () => {
    expect(matchResultsView({ top_matches: [item(1)] }).additional).toEqual([])
  })

  it('the page renders full cards only for top matches and the additional ones as text actions under "Gợi ý thêm"', () => {
    const page = readFileSync('src/app/ai-matching/page.tsx', 'utf8')
    expect(page).toContain('const { top: rawTopMatches, additional } = matchResultsView(result.body)')
    expect(page).toContain('additionalSuggestions: additional,')
    expect(page).toContain('msg.recommendations.map(rec => {')
    expect(page).toContain('msg.additionalSuggestions?.map(rec => (')
    expect(page).toMatch(/msg\.additionalSuggestions\?\.map\(rec => \([\s\S]*?<button[\s\S]*?className="aim__suggestion"/)
    expect(page).not.toContain('[...msg.recommendations, ...(msg.additionalSuggestions ?? [])]')
    expect(page).toContain('Gợi ý thêm')
    expect(page).toMatch(/\(msg\.additionalSuggestions\?\.length \?\? 0\) > 0 && \(/)
    expect(page).not.toContain('Đã hết gợi ý phù hợp với tiêu chí hiện tại.')
  })

  it('choosing one sends a short visible message and selected experience through the composer path', () => {
    const page = readFileSync('src/app/ai-matching/page.tsx', 'utf8')
    expect(page).toContain("import { additionalSuggestionPrompt } from './suggestion-prompt'")
    expect(page).toMatch(/onClick=\{\(\) => handleSendMessage\(additionalSuggestionPrompt\(rec\)\)\}/)
    expect(page).toMatch(/className="aim__suggestion"[\s\S]{0,200}disabled=\{loading\}/)
    // The composer's own send path: it adds the Agency bubble, then analyzes through the same API call as typed text.
    expect(page).toContain('selected_experience_id: customPrompt.selectedExperienceId')
    expect(page).toContain('additional_context: customPrompt.hiddenInstruction')
    expect(page).toContain('sender: \'Agency\',\n      text: textToSend')
    expect(page).toContain('if (!customPrompt) setInputText(\'\')')
    expect(page).toContain('(msg.additionalSuggestions?.length ?? 0) > 0')
  })

  it('renders multi-craft results in one assistant message, grouped by craft', () => {
    const page = readFileSync('src/app/ai-matching/page.tsx', 'utf8')
    expect(page).not.toContain('recommendationGroups')
    expect(page).not.toContain('aim__craft-group')
    expect(page).not.toContain('rec.craft_label}</h3>')
    expect(page).toContain('combineCraftProfiles(outcome.profiles)')
    expect(page).toMatch(/if \(outcome\.profiles\)[\s\S]*?await fetchMatchingResults\(combinedProfile/)
    const grouped = groupRecommendationsByCraft([
      { ...item(1), craft_label: 'Làm gốm' },
      { ...item(2), craft_label: 'Dệt lụa' },
      { ...item(3), craft_label: 'Làm gốm' },
    ])
    expect(grouped.map(card => card.experience_id)).toEqual(['e1', 'e3', 'e2'])
  })

  it('combines multiple craft profiles while preserving shared constraints', () => {
    const combined = combineCraftProfiles([
      { craft: 'pottery', label: 'Làm gốm', profile: {
        hard_constraints: { group_size: 15 },
        matching_attributes: [{ type: 'craft_preference', value: 'pottery' }],
        preference_weights: { experience_fit: 0.4, route_convenience: 0.25, agency_preferences: 0.2, provider_quality: 0.15 },
      } },
      { craft: 'silk', label: 'Dệt lụa', profile: {
        hard_constraints: { group_size: 15 },
        matching_attributes: [{ type: 'craft_preference', value: 'silk' }],
        preference_weights: { experience_fit: 0.4, route_convenience: 0.25, agency_preferences: 0.2, provider_quality: 0.15 },
      } },
    ])
    if (!combined) throw new Error('Expected the valid craft profiles to combine')
    expect(combined.hard_constraints.group_size).toBe(15)
    expect(combined.matching_attributes).toEqual([
      { type: 'craft_preference', value: 'pottery' },
      { type: 'craft_preference', value: 'silk' },
    ])
  })
})

describe('#188 | AIT121 sits inside the app shell (one header)', () => {
  it('has no own top bar and no fixed 100vh frame; the heading reads "Ghép tour AI"', () => {
    const page = readFileSync('src/app/ai-matching/page.tsx', 'utf8')
    expect(page).not.toContain('Screen AIT121 — Conversational AI Tour Matching')
    expect(page).not.toMatch(/height: '100vh'/)
    expect(page).toMatch(/<h1[^>]*>\s*Ghép tour AI\s*<\/h1>/)
  })
})
