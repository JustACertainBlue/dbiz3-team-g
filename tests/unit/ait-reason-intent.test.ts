import { afterEach, describe, expect, it } from 'vitest'
import { prepareReasonJob, runReasonJob } from '@/lib/matching/recommendation-service'
import { buildRecommendationReasonsPrompt } from '@/lib/ai/prompt-templates'
import { installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'

const profile = { hard_constraints: { group_size: 40 }, matching_attributes: [{ type: 'craft_preference', value: 'pottery' }] }
const item = { experience_id: 'e1', experience_name: 'Nặn gốm Bát Tràng', craft_type: 'Ceramics', max_participants: 50, duration_minutes: 90, experience_types: ['Workshop/Hands-on'] }

describe('reasons follow the original intent', () => {
  afterEach(() => restoreRealClients())

  it('passes audience, purpose and wanted activity to the reason writer, with an audience criterion', () => {
    const job = prepareReasonJob([item], profile, { audience: 'primary_students', purpose: 'education', experience_kinds: ['hands_on'] })
    expect(job.requirements).toMatchObject({
      audience: 'học sinh tiểu học', purpose: 'học tập, trải nghiệm thực tế', wanted_activity: ['khách tự tay làm'],
      worth_mentioning_for_audience: ['hands_on', 'duration', 'max_participants'],
    })
    expect(job.criteria).toContainEqual({ id: 'audience', label: 'phù hợp học sinh tiểu học' })
    expect(prepareReasonJob([item], profile).requirements.audience).toBeUndefined()
    expect(prepareReasonJob([item], profile, { audience: 'general' }).criteria.some(c => c.id === 'audience')).toBe(false)
    expect(buildRecommendationReasonsPrompt()).toContain('Never claim suitability, safety or age fit that no fact supports')
  })

  it('keeps an audience claim grounded in a fact, and says honestly when no fact confirms it', async () => {
    installFakeModel({
      reasons: {
        e1: {
          claims: [{ text: 'Các em được tự tay nặn gốm trong 90 phút.', fact_id: 'e1#activity_types' }],
          criteria: [{ criterion_id: 'audience', fact_id: null }],
        },
      },
    })
    const reasons = await runReasonJob(prepareReasonJob([item], profile, { audience: 'primary_students' }))
    // jade 22/12: no fact confirms the audience, so the card says what the activity's kind and duration suggest, as a
    // guess, and what to ask the workshop, instead of "Chưa xác nhận được: phù hợp học sinh tiểu học".
    expect(reasons.get('e1')).toMatch(/^Các em được tự tay nặn gốm trong 90 phút\. Có thể hợp với học sinh tiểu học vì .+; nên hỏi xưởng về .+\.$/)
    expect(reasons.get('e1')).not.toContain('Chưa xác nhận được')
  })
})
