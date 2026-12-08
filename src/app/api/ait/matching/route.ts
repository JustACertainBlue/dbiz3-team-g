/**
 * POST /api/ait/matching
 *
 * Runs the real AI Tour Matching pipeline:
 *   getVerifiedCandidates → applyHardConstraints → rankCandidates → buildRecommendations
 *
 * If no candidates survive the hard-constraint filter (capacity, budget) the response
 * contains relaxation_suggestions instead of top_matches (BR-011, BR-020).
 *
 * Body: { session_id?: string, tour_preference_profile: TourPreferenceProfile }
 */
import { NextResponse } from 'next/server'
import { errorResponse } from '@/lib/ai/safe-error'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { getMatchingSession } from '@/lib/matching/session-service'
import { getVerifiedCandidates } from '@/lib/matching/candidate-repo'
import { applyHardConstraints } from '@/lib/matching/constraint-engine'
import { rankCandidates } from '@/lib/matching/scoring-engine'
import {
  applyScoreThreshold,
  buildRecommendations,
  buildRelaxationSuggestions,
} from '@/lib/matching/recommendation-service'
import { loadExperiences } from '@/lib/db/seed-loader'
import { loadExploreRuntime } from '@/lib/explore/seed-repository'
import { listableRows } from '@/lib/explore/v3-home'
import { craftDisplay, matchingCardView, profileGuests } from '@/lib/matching/card-data'
import { matchesCraftPreferences } from '@/lib/matching/constraint-engine'
import { craftLabelVi } from '@/lib/ai/turn-guards'
import { classifyCandidateCraft, normalizeCraftPreference } from '@/lib/matching/craft-taxonomy'
import { loadConversationState } from '@/lib/ai/conversation-store'
import {
  coordinatesForVillage,
  estimateDistanceKm,
  findPickupLocationByName,
} from '@/lib/ai/pickup-locations'

export async function POST(request: Request) {
  try {
    // Authorize before reading the body (contract: authorize → validate → read/write).
    const actor = (await sessionContextFromRequest(request))
    if (!actor.authenticated) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (actor.role !== 'Tour_Agency' || !actor.agencyId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const body = await request.json().catch(() => null)
    if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    if (body.session_id) {
      const matchingSession = await getMatchingSession(body.session_id)
      if (!matchingSession || matchingSession.agency_id !== actor.agencyId) {
        return NextResponse.json({ error: 'Matching session access denied' }, { status: 403 })
      }
    }
    const profile = body.tour_preference_profile

    if (!profile) {
      return NextResponse.json(
        { error: 'tour_preference_profile is required' },
        { status: 400 }
      )
    }

    // 1. Retrieve verified candidates from seed catalog (BR-003)
    const exploreSeed = await loadExploreRuntime()
    // Experiences with no card image (own or village cover) are not recommended (UI v3 integration 21/11).
    const listedIds = new Set(listableRows(exploreSeed).map(row => row.experience.experience_id))
    const rawCandidates = (await getVerifiedCandidates(profile)).filter(candidate => listedIds.has(candidate.experience_id))

    // Enrich candidates with village_name for display (look up from experience location)
    const allExperiences = await loadExperiences()
    const expMap = new Map(allExperiences.map(e => [e.experience_id, e]))

    const rawOrigin = profile.hard_constraints?.origin
    const originName = typeof rawOrigin?.origin_address === 'string'
      ? rawOrigin.origin_address
      : typeof rawOrigin?.address === 'string'
        ? rawOrigin.address
        : undefined
    const resolvedPickup = originName ? findPickupLocationByName(originName) : undefined
    const pickupCoords = typeof rawOrigin?.lat === 'number' && typeof rawOrigin?.lng === 'number'
      ? { lat: rawOrigin.lat, lng: rawOrigin.lng }
      : resolvedPickup
        ? { lat: resolvedPickup.lat, lng: resolvedPickup.lng }
        : undefined
    const pickupLabel = resolvedPickup?.address ?? originName

    const enrichedCandidates = rawCandidates.map(c => {
      const exp = expMap.get(c.experience_id)
      // Derive village name from experience_location_address (last 2 segments before city)
      const village_name = exp?.experience_location_address?.split(',')[1]?.trim() ?? ''
      const card = matchingCardView(exploreSeed, c.experience_id, profileGuests(profile))
      const defaultDistanceText = card?.distance.match(/([\d.,]+)\s*km/i)?.[1]
      const defaultDistanceKm = defaultDistanceText
        ? Number(defaultDistanceText.replace(/\./g, '').replace(',', '.'))
        : undefined
      const villageCoords = pickupCoords
        ? coordinatesForVillage(village_name, exp?.experience_location_address ?? c.experience_location_address)
        : undefined
      const pickupDistanceKm = pickupCoords && villageCoords
        ? estimateDistanceKm(pickupCoords, villageCoords)
        : undefined
      const distance_km = pickupDistanceKm ?? defaultDistanceKm
      return {
        ...c,
        village_name,
        provider_name: c.provider_name || '',
        distance_km,
        ...(pickupDistanceKm !== undefined ? { pickup_distance_km: pickupDistanceKm } : {}),
        recommendation_facts: {
          experience_name: card?.name || c.name,
          craft: card?.craft || c.craft_type,
          capacity: c.max_participants,
          price_per_person: c.price_per_person,
          group_price: card?.price,
          distance_km,
          ...(pickupLabel && pickupDistanceKm !== undefined ? { pickup_origin: pickupLabel } : {}),
          duration_minutes: c.duration_minutes,
          schedule: card?.availability?.text,
          highlights: card?.highlights?.map(text => text.trim()).filter(Boolean) ?? [],
        },
      }
    })

    // 2. Apply hard constraints: capacity + budget (BR-005)
    const matchingAttributes: unknown[] = Array.isArray(profile.matching_attributes) ? profile.matching_attributes : []
    const requestedCrafts = [...new Set(matchingAttributes.flatMap(attribute => {
      if (!attribute || typeof attribute !== 'object') return []
      const record = attribute as Record<string, unknown>
      return record.type === 'craft_preference' && typeof record.value === 'string'
        ? [record.value.toLowerCase()]
        : []
    }))]
    const constraints = { ...(profile.hard_constraints || {}), craft_preferences: requestedCrafts }
    const craftCandidates = enrichedCandidates.filter(candidate => matchesCraftPreferences(candidate, requestedCrafts))
    const filtered = await applyHardConstraints(enrichedCandidates, constraints)
    const eligible = filtered.eligible_candidates

    // 3. Score + rank surviving candidates (FR-007) and drop those below 60/100 (BR-020, #30)
    const ranked = applyScoreThreshold(await rankCandidates(eligible, profile))

    // 4. No candidate left → relaxation suggestions (BR-011, FR-012, #23, #24)
    if (ranked.length === 0) {
      const availableCraftKeys = [...new Set(
        enrichedCandidates
          .map(candidate => classifyCandidateCraft(candidate))
          .filter((craft): craft is string => Boolean(craft))
      )]
      const availableCrafts = availableCraftKeys.map(craftLabelVi)
      const availableCraftsText = availableCrafts.length > 0
        ? `Hiện hệ thống đang có các nghề: ${availableCrafts.join(', ')}.`
        : ''

      if (requestedCrafts.length > 0 && craftCandidates.length === 0) {
        const label = requestedCrafts.map(craftLabelVi).join(' / ')
        return NextResponse.json({
          top_matches: [],
          additional_suggestions: [],
          available_crafts: availableCrafts,
          available_crafts_text: availableCraftsText,
          relaxation_suggestions: {
            relaxation_suggestions: [],
            conversation_prompt: `Hiện chưa có trải nghiệm nghề ${label} trong danh sách xưởng đã xác minh.`,
          },
        })
      }
      const { max_budget_per_person: _budget, budget_per_person: _legacyBudget, ...withoutBudget } = constraints
      const budgetFree = await applyHardConstraints(enrichedCandidates, withoutBudget)
      const budgetFreeRanked = await rankCandidates(budgetFree.eligible_candidates, profile)
      const relevantCandidates = requestedCrafts.length > 0 ? craftCandidates : enrichedCandidates
      const largestGroup = relevantCandidates.reduce((max, c) => Math.max(max, Number(c.max_participants) || 0), 0)
      const relaxation = await buildRelaxationSuggestions(budgetFreeRanked, constraints, {
        largest_group_size: enrichedCandidates.length > 0 ? largestGroup : undefined,
      })
      return NextResponse.json({
        top_matches: [],
        available_crafts: availableCrafts,
        available_crafts_text: availableCraftsText,
        relaxation_suggestions: {
          relaxation_suggestions: relaxation.relaxation_suggestions,
          conversation_prompt: relaxation.conversation_prompt,
        },
      })
    }

    // 5. Build recommendation output (FR-008, BR-007, #25)
    // Screen 22: card data of screen 02 added to every recommendation (additive; no existing field changes).
    // "Gợi ý thêm": with a craft filter, experiences of other crafts that still meet every other constraint, led
    // by the crafts the Agency mentioned earlier in this conversation.
    let otherCraftPool: any[] = []
    const recentCrafts: string[] = []
    if (requestedCrafts.length > 0) {
      const { craft_preferences: _currentCrafts, ...withoutCraft } = constraints
      const crossCraft = await applyHardConstraints(enrichedCandidates, { ...withoutCraft, craft_preferences: [] })
      const otherCrafts = crossCraft.eligible_candidates.filter(candidate => !matchesCraftPreferences(candidate, requestedCrafts))
      otherCraftPool = applyScoreThreshold(await rankCandidates(otherCrafts, profile)).map(c => ({
        ...c,
        craft_display: craftDisplay(exploreSeed, c.experience_id),
      }))
      const sessionState = body.session_id ? await loadConversationState(body.session_id) : undefined
      const historyCrafts = (sessionState?.turn_history ?? []).flatMap(entry => {
        const val = entry.slots.craft?.value
        return Array.isArray(val) ? val : typeof val === 'string' ? [val] : []
      })
      for (const rawCraft of [...historyCrafts].reverse()) {
        const craft = normalizeCraftPreference(rawCraft)
        if (craft && !requestedCrafts.includes(craft) && !recentCrafts.includes(craft)) recentCrafts.push(craft)
      }
    }
    const recs = await buildRecommendations(ranked.map(c => ({
      ...c,
      craft_display: craftDisplay(exploreSeed, c.experience_id),
    })), profile, { otherCraftPool, recentCrafts })
    const lookup = (id: string) => ranked.find(r => r.experience_id === id) ?? otherCraftPool.find(r => r.experience_id === id)
    const withCard = <T extends { experience_id: string }>(m: T) => {
      const card = matchingCardView(exploreSeed, m.experience_id, profileGuests(profile))
      const matched = lookup(m.experience_id) as { pickup_distance_km?: number } | undefined
      if (card && pickupLabel && typeof matched?.pickup_distance_km === 'number') {
        return {
          ...m,
          card: {
            ...card,
            distance: `Cách điểm đón ${pickupLabel} khoảng ${matched.pickup_distance_km.toLocaleString('vi-VN')} km`,
          },
        }
      }
      return { ...m, card }
    }

    return NextResponse.json({
      top_matches: recs.top_matches.map(m => withCard({
        ...m,
        // Carry through display fields
        village_name: ranked.find(r => r.experience_id === m.experience_id)?.village_name ?? '',
        price_per_person: ranked.find(r => r.experience_id === m.experience_id)?.price_per_person,
        max_participants: ranked.find(r => r.experience_id === m.experience_id)?.max_participants,
        provider_name: ranked.find(r => r.experience_id === m.experience_id)?.provider_name ?? '',
      })),
      additional_suggestions: recs.additional_suggestions.map(m => withCard({
        ...m,
        village_name: lookup(m.experience_id)?.village_name ?? '',
        price_per_person: lookup(m.experience_id)?.price_per_person,
        max_participants: lookup(m.experience_id)?.max_participants,
      })),
    })
  } catch (err: any) {
    // Database or host details stay on the server; the browser only gets a generic text.
    return errorResponse(err, 'matching')
  }
}
