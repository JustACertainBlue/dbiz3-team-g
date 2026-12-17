import { HANOI_PICKUP_NAMES } from '@/lib/ai/pickup-locations'
import type { StructuredDateExpr } from '@/lib/ai/tour-date'
import type { BudgetScope } from './budget'
import { AUDIENCES, EXPERIENCE_KINDS, PURPOSES, type IntentProfileUpdate } from './intent-profile'

export type SlotAction = 'keep' | 'set' | 'remove' | 'flexible'
export type RankingPreferenceValue = 'nearest' | 'cheapest' | 'none'

export interface UnsupportedCraft {
  phrase: string
  closest?: string
}

export interface StructuredCraftUpdate {
  action: SlotAction
  crafts: string[]
  unsupported_craft: string | null
}

export interface StructuredGroupSizeUpdate {
  action: SlotAction
  value: number | null
}

export interface StructuredDateUpdate {
  action: SlotAction
  expr: StructuredDateExpr | null
}

export interface StructuredBudgetUpdate {
  action: SlotAction
  amount_vnd: number | null
  scope: BudgetScope
}

export interface StructuredPickupUpdate {
  status: 'keep' | 'specified' | 'not_needed' | 'unknown' | 'removed'
  area: string | null
  other_text: string | null
}

export interface StructuredRankingUpdate {
  action: 'keep' | 'set'
  value: RankingPreferenceValue
}

export interface StructuredRadiusUpdate {
  action: 'keep' | 'set' | 'remove'
  value: number | null
}

export interface StructuredStateUpdate {
  craft: StructuredCraftUpdate
  group_size: StructuredGroupSizeUpdate
  date: StructuredDateUpdate
  budget: StructuredBudgetUpdate
  pickup: StructuredPickupUpdate
  ranking_preference: StructuredRankingUpdate
  radius_km: StructuredRadiusUpdate
  excluded_crafts: string[]
  /** Optional: who the trip is for, why, and which activity kinds (explicit or inferred with evidence). */
  intent_profile?: IntentProfileUpdate
}

export interface StructuredTurnOutput {
  intent: 'tour_matching' | 'platform_guidance' | 'out_of_scope' | 'sensitive_or_unavailable'
  conversational_reply: string
  state_update: StructuredStateUpdate
}

export function buildTourTurnJsonSchema(allowedCraftEnums: readonly string[]): Record<string, unknown> {
  const craftEnum = allowedCraftEnums.length > 0 ? [...allowedCraftEnums] : ['pottery']
  return {
    type: 'object',
    additionalProperties: false,
    required: ['intent', 'conversational_reply', 'state_update'],
    properties: {
      intent: {
        type: 'string',
        enum: ['tour_matching', 'platform_guidance', 'out_of_scope', 'sensitive_or_unavailable'],
      },
      conversational_reply: { type: 'string' },
      unknown_place: { type: 'string' },
      requirement_conflict: { type: 'array', items: { type: 'string' }, maxItems: 4 },
      place_detail_topic: { type: 'string' },
      referenced_card: { type: ['integer', 'null'] },
      new_request: { type: 'boolean' },
      unsupported_craft: {
        type: 'object',
        additionalProperties: false,
        required: ['phrase'],
        properties: {
          phrase: { type: 'string' },
          closest: { type: ['string', 'null'] },
        },
      },
      state_update: {
        type: 'object',
        additionalProperties: false,
        required: [
          'craft',
          'group_size',
          'date',
          'budget',
          'pickup',
          'ranking_preference',
          'radius_km',
          'excluded_crafts',
        ],
        properties: {
          craft: {
            type: 'object',
            additionalProperties: false,
            required: ['action', 'crafts', 'unsupported_craft'],
            properties: {
              action: { type: 'string', enum: ['keep', 'set', 'remove', 'flexible'] },
              crafts: { type: 'array', items: { type: 'string', enum: craftEnum } },
              unsupported_craft: { type: ['string', 'null'] },
            },
          },
          group_size: {
            type: 'object',
            additionalProperties: false,
            required: ['action', 'value'],
            properties: {
              action: { type: 'string', enum: ['keep', 'set', 'remove', 'flexible'] },
              value: { type: ['integer', 'null'] },
            },
          },
          date: {
            type: 'object',
            additionalProperties: false,
            required: ['action', 'expr'],
            properties: {
              action: { type: 'string', enum: ['keep', 'set', 'remove', 'flexible'] },
              expr: {
                type: ['object', 'null'],
                additionalProperties: false,
                required: ['kind'],
                properties: {
                  kind: {
                    type: 'string',
                    enum: ['absolute', 'weekday', 'relative_week', 'relative_month'],
                  },
                  day: { type: ['integer', 'null'] },
                  month: { type: ['integer', 'null'] },
                  year: { type: ['integer', 'null'] },
                  weekday: { type: ['string', 'null'], enum: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun', null] },
                  which: { type: ['string', 'null'], enum: ['this', 'next', null] },
                },
              },
            },
          },
          budget: {
            type: 'object',
            additionalProperties: false,
            required: ['action', 'amount_vnd', 'scope'],
            properties: {
              action: { type: 'string', enum: ['keep', 'set', 'remove', 'flexible'] },
              amount_vnd: { type: ['number', 'null'] },
              scope: { type: 'string', enum: ['per_person', 'total', 'unspecified'] },
            },
          },
          pickup: {
            type: 'object',
            additionalProperties: false,
            required: ['status', 'area', 'other_text'],
            properties: {
              status: { type: 'string', enum: ['keep', 'specified', 'not_needed', 'unknown', 'removed'] },
              area: { type: ['string', 'null'], enum: [...HANOI_PICKUP_NAMES, null] },
              other_text: { type: ['string', 'null'] },
            },
          },
          ranking_preference: {
            type: 'object',
            additionalProperties: false,
            required: ['action', 'value'],
            properties: {
              action: { type: 'string', enum: ['keep', 'set'] },
              value: { type: 'string', enum: ['nearest', 'cheapest', 'none'] },
            },
          },
          radius_km: {
            type: 'object',
            additionalProperties: false,
            required: ['action', 'value'],
            properties: {
              action: { type: 'string', enum: ['keep', 'set', 'remove'] },
              value: { type: ['number', 'null'] },
            },
          },
          excluded_crafts: {
            type: 'array',
            items: { type: 'string', enum: craftEnum },
          },
          intent_profile: {
            type: 'object',
            additionalProperties: false,
            required: ['action', 'audience', 'purpose', 'experience_kinds', 'source', 'evidence'],
            properties: {
              action: { type: 'string', enum: ['keep', 'set', 'clear'] },
              audience: { type: ['string', 'null'], enum: [...AUDIENCES, null] },
              purpose: { type: ['string', 'null'], enum: [...PURPOSES, null] },
              experience_kinds: { type: 'array', items: { type: 'string', enum: [...EXPERIENCE_KINDS] } },
              source: { type: ['string', 'null'], enum: ['explicit', 'inferred', null] },
              evidence: { type: ['string', 'null'] },
            },
          },
        },
      },
    },
  }
}
