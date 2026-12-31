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
import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { errorResponse } from '@/lib/ai/safe-error'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { getMatchingSession, getMessages } from '@/lib/matching/session-service'
import { languageForConversation } from '@/lib/ai/llm-service'
import { getVerifiedCandidates } from '@/lib/matching/candidate-repo'
import { applyHardConstraints } from '@/lib/matching/constraint-engine'
import { rankCandidates } from '@/lib/matching/scoring-engine'
import {
  applyScoreThreshold,
  buildRecommendations,
  requirementReason,
  buildRelaxationSuggestions,
} from '@/lib/matching/recommendation-service'
import { loadExperiences, loadVillages } from '@/lib/db/seed-loader'
import { loadExploreRuntime } from '@/lib/explore/seed-repository'
import { listableRows } from '@/lib/explore/v3-home'
import { craftDisplay, matchingCardView, profileGuests } from '@/lib/matching/card-data'
import { matchesCraftPreferences } from '@/lib/matching/constraint-engine'
import { craftLabelFor, craftLabelVi } from '@/lib/ai/turn-guards'
import { classifyCandidateCraft, normalizeCraftPreference } from '@/lib/matching/craft-taxonomy'
import { loadConversationState, saveConversationState } from '@/lib/ai/conversation-store'
import { buildTourPreferenceProfile } from '@/lib/ai/extractor'
import { applyConversationState } from '@/lib/ait/conversation-state'
import { learnFromMatchingTurn } from '@/lib/preferences/chat-learning'
import { evaluateSameDayCombination } from '@/lib/matching/same-day-availability'
import { allocateCraftQuotas } from '@/lib/matching/craft-quota'
import { candidatePrice, effectivePrice, groupDiscountRules } from '@/lib/matching/effective-price'
import { dateFitFor, dateNoteFor, isDateBlocked, SOON_DAY_NOTE, type DateFit } from '@/lib/matching/date-availability'
import { demoRepository } from '@/lib/db/application-store'
import { loadExperienceSlots } from '@/lib/explore/seed-repository'
import { systemClock } from '@/lib/booking/clock'
import {
  coordinatesForVillage,
  estimateDistanceKm,
  findPickupLocationByName,
} from '@/lib/ai/pickup-locations'
import { logger } from '@/lib/log'
import { recentShownIds, withShownTurn } from '@/lib/ait/recent-shown'
import { criteriaUsed, type SearchTrace } from '@/lib/ait/search-trace'
import { summary } from '@/lib/ait/v2/brain'

export async function POST(request: Request) {
  const requestStartedAt = performance.now()
  let language: 'English' | 'Vietnamese' = 'Vietnamese'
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
    if (body.language === 'English' || body.language === 'Vietnamese') {
      language = body.language
    } else if (body.session_id) {
      language = languageForConversation(await getMessages(body.session_id))
    }
    const isVi = language === 'Vietnamese'
    const sessionState = typeof body.session_id === 'string'
      ? await loadConversationState(body.session_id)
      : undefined
    const suggestionsOnly = body.suggestions_only === true
    // Cards first, reasons after: the page asks for this, and the reasons come from /api/ait/matching/reasons.
    const deferReasons = body.defer_reasons === true && !suggestionsOnly && typeof body.session_id === 'string' && Boolean(sessionState)
    const excludedIdsValue = body.exclude_experience_ids
    if (
      excludedIdsValue !== undefined
      && (!Array.isArray(excludedIdsValue)
        || excludedIdsValue.length > 500
        || excludedIdsValue.some((id: unknown) => typeof id !== 'string' || id.length < 1 || id.length > 100))
    ) {
      return NextResponse.json({ error: 'Invalid excluded experience list' }, { status: 400 })
    }
    // After the Agency changed a criterion (budget, date, group) the page sends include_shown: cards shown earlier may
    // fit the new search and are shown again. Without it, cards already shown are left out ("còn chỗ nào khác?").
    const includeShown = body.include_shown === true && !suggestionsOnly
    // Only the cards of the last two answers are skipped (jade 18/12); a chat saved before keeps its last answer's cards.
    const excludedIds = new Set<string>(includeShown ? [] : [
      ...(excludedIdsValue ?? []),
      ...recentShownIds(sessionState?.shown_turns ?? (sessionState?.last_shown_experience_ids ? [sessionState.last_shown_experience_ids] : [])),
    ])
    const selectedExperienceId = body.selected_experience_id
    if (selectedExperienceId !== undefined && (typeof selectedExperienceId !== 'string' || selectedExperienceId.length < 1 || selectedExperienceId.length > 100)) {
      return NextResponse.json({ error: 'Invalid selected experience' }, { status: 400 })
    }
    let profile = body.tour_preference_profile
    if (!profile && suggestionsOnly && typeof body.session_id === 'string') {
      const state = sessionState!
      profile = await buildTourPreferenceProfile(applyConversationState({}, state), {
        villages: state.exclusions.villages,
        crafts: state.exclusions.crafts,
      }, {
        cheapest: state.ranking_preferences?.cheapest === true,
        nearest: state.ranking_preferences?.nearest === true,
      })
    }

    if (!profile) {
      return NextResponse.json(
        { error: 'tour_preference_profile is required' },
        { status: 400 }
      )
    }

    // 1. Retrieve verified candidates from seed catalog (BR-003)
    const exploreLoadStartedAt = performance.now()
    const exploreSeed = await loadExploreRuntime()
    logger.info('[AIT] stage completed', {
      stage: 'matching_explore_runtime_load',
      duration_ms: Math.round(performance.now() - exploreLoadStartedAt),
    })
    // Experiences with no card image (own or village cover) are not recommended (UI v3 integration 21/11).
    const candidateRetrievalStartedAt = performance.now()
    const listedIds = new Set(listableRows(exploreSeed).map(row => row.experience.experience_id))
    const enrichmentLoadStartedAt = performance.now()
    const allExperiences = await loadExperiences()
    logger.info('[AIT] stage completed', {
      stage: 'matching_experience_enrichment_load',
      duration_ms: Math.round(performance.now() - enrichmentLoadStartedAt),
      experience_count: allExperiences.length,
    })
    const verifiedCandidates = await getVerifiedCandidates(profile, allExperiences)
    const rawCandidates = verifiedCandidates.filter(candidate => listedIds.has(candidate.experience_id))
    logger.info('[AIT] stage completed', {
      stage: 'matching_verified_candidate_retrieval',
      duration_ms: Math.round(performance.now() - candidateRetrievalStartedAt),
      verified_candidate_count: verifiedCandidates.length,
      listed_candidate_count: rawCandidates.length,
    })

    // Enrich candidates with village_name for display (look up from experience location)
    const expMap = new Map(allExperiences.map(e => [e.experience_id, e]))
    // The card shows the village the workshop belongs to; the address split is only a fallback (it gave the district).
    const villageNameById = new Map((await loadVillages()).map(v => [v.village_id, v.name]))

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

    const enrichmentStartedAt = performance.now()
    const guests = profileGuests(profile)
    const enrichedBase = rawCandidates.map(c => {
      const exp = expMap.get(c.experience_id)
      // The price the group really pays (group discount reached), used by the budget filter, "rẻ nhất" and the reasons.
      const price = effectivePrice(Number(c.price_per_person), guests, groupDiscountRules(c.experience_id, exploreSeed.experience_discount_rules ?? []))
      // Derive village name from experience_location_address (last 2 segments before city)
      const village_name = (exp?.village_id ? villageNameById.get(exp.village_id) : undefined)
        ?? exp?.experience_location_address?.split(',')[1]?.trim() ?? ''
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
        effective_price_per_person: price.per_person,
        village_name,
        provider_name: c.provider_name || '',
        distance_km,
        ...(pickupDistanceKm !== undefined ? { pickup_distance_km: pickupDistanceKm } : {}),
        recommendation_facts: {
          experience_name: card?.name || c.name,
          craft: card?.craft || c.craft_type,
          capacity: c.max_participants,
          // Only the price the group pays; the base price is a fact only when a discount applies, labelled as such.
          price_per_person: Math.round(price.per_person),
          ...(price.discount_pct > 0 ? { base_price_per_person: price.base_per_person, group_discount_pct: price.discount_pct } : {}),
          group_price: card?.price,
          distance_km,
          ...(pickupLabel && pickupDistanceKm !== undefined ? { pickup_origin: pickupLabel } : {}),
          duration_minutes: c.duration_minutes,
          schedule: card?.availability?.text,
          highlights: card?.highlights?.map(text => text.trim()).filter(Boolean) ?? [],
          // H11 "Thông tin thêm": quoted "tên: nội dung" lines (already read with the experience rows), never joined into a sentence.
          ...(exp?.experience_extra_info?.length ? { experience_extra_info: exp.experience_extra_info } : {}),
          ...(exp?.workshop_extra_info?.length ? { workshop_extra_info: exp.workshop_extra_info } : {}),
          // H15 "Câu hỏi thường gặp": the owner's stored questions only, as quoted lines.
          ...(exp?.experience_faq?.length ? { experience_faq: exp.experience_faq } : {}),
          ...(exp?.workshop_faq?.length ? { workshop_faq: exp.workshop_faq } : {}),
        },
      }
    })
    // Calendar on the wanted date (fresh bookings: a released hold frees the day at once) and completed tours.
    const wantedDate = profile?.hard_constraints?.target_date_or_range?.start_date
    const hasWantedDate = typeof wantedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(wantedDate)
    const calendar = hasWantedDate
      ? { hours: (exploreSeed.provider_operating_hours ?? []) as any[], bookings: (exploreSeed.bookings ?? []) as any[], slots: (await loadExperienceSlots()) as any[] }
      : undefined
    const nowMs = systemClock().getTime()
    // Egress round 4: the page snapshot holds only On hold / Booked bookings; Completed tours are counted in SQL.
    const completedTours = new Map(Object.entries(await demoRepository().countBy('bookings', 'experience_id', { status: 'Completed' })))
    const enrichedCandidates = enrichedBase.map(c => {
      const fit: DateFit = calendar ? dateFitFor(c as any, wantedDate, guests ?? 1, calendar, nowMs) : { state: 'unknown' }
      return {
        ...c,
        // H29: a day with every slot within 24 h is not "Còn trống" for the reason writer
        ...(fit.state === 'soon' && c.recommendation_facts ? { recommendation_facts: { ...c.recommendation_facts, schedule: SOON_DAY_NOTE } } : {}),
        completed_tours: completedTours.get(c.experience_id) ?? 0,
        date_state: fit.state,
        ...(fit.next_open ? { date_next_open: fit.next_open } : {}),
      }
    })
    logger.info('[AIT] stage completed', {
      stage: 'matching_candidate_enrichment',
      duration_ms: Math.round(performance.now() - enrichmentStartedAt),
      candidate_count: enrichedCandidates.length,
      date_blocked_count: enrichedCandidates.filter(c => isDateBlocked(c.date_state)).length,
    })
    const notExcluded = enrichedCandidates.filter(candidate =>
      !excludedIds.has(candidate.experience_id) || candidate.experience_id === selectedExperienceId,
    )
    // A full or past day hides the experience (the one the Agency picked stays, with the note).
    const dateBlocked = notExcluded.filter(candidate => isDateBlocked(candidate.date_state) && candidate.experience_id !== selectedExperienceId)
    const candidatesForSearch = notExcluded.filter(candidate => !dateBlocked.includes(candidate))

    // 2. Apply hard constraints: capacity + budget (BR-005)
    const matchingAttributes: unknown[] = Array.isArray(profile.matching_attributes) ? profile.matching_attributes : []
    const requestedCrafts = [...new Set(matchingAttributes.flatMap(attribute => {
      if (!attribute || typeof attribute !== 'object') return []
      const record = attribute as Record<string, unknown>
      return record.type === 'craft_preference' && typeof record.value === 'string'
        ? [record.value.toLowerCase()]
        : []
    }))]
    const strictConstraints = { ...(profile.hard_constraints || {}), craft_preferences: requestedCrafts }
    // AI matching v2 (jade 16/12): when fewer than 3 workshops fit the budget, ones at most budget_tolerance_pct over it are
    // shown too, each named in a note. Without the field (v1) the budget stays a strict limit.
    const wantedBudget: number | undefined = strictConstraints.max_budget_per_person ?? strictConstraints.budget_per_person
    const budgetTolerance = Number(profile.hard_constraints?.budget_tolerance_pct) || 0
    let constraints = strictConstraints
    if (budgetTolerance > 0 && typeof wantedBudget === 'number') {
      const strict = await applyHardConstraints(candidatesForSearch, strictConstraints)
      if (strict.eligible_candidates.length < 3) {
        constraints = { ...strictConstraints, max_budget_per_person: Math.round(wantedBudget * (1 + budgetTolerance / 100)), budget_per_person: undefined }
      }
    }
    const craftCandidates = rawCandidates.filter(candidate => matchesCraftPreferences(candidate, requestedCrafts))
    const constraintsStartedAt = performance.now()
    const filtered = await applyHardConstraints(candidatesForSearch, constraints)
    const nearestRequested = profile.ranking_preferences?.nearest === true
    // v1: "gần nhất" also brings nearer workshops of other crafts. v2 (jade, step 1 C10): only the wanted craft, nearest first.
    const nearestOtherCrafts = nearestRequested && profile.ranking_preferences?.same_craft_only !== true
    const nearestPool = nearestOtherCrafts && requestedCrafts.length > 0
      ? await applyHardConstraints(candidatesForSearch, { ...constraints, craft_preferences: [] })
      : filtered
    const eligible = nearestPool.eligible_candidates
    const craftEligibility = await Promise.all(requestedCrafts.map(async craft => {
      const byCraft = await applyHardConstraints(enrichedCandidates, { ...constraints, craft_preferences: [craft] })
      return { craft, candidates: byCraft.eligible_candidates }
    }))
    const missingCrafts = requestedCrafts.filter(craft =>
      !rawCandidates.some(candidate => matchesCraftPreferences(candidate, [craft])),
    )
    logger.info('[AIT] stage completed', {
      stage: 'matching_hard_constraints',
      duration_ms: Math.round(performance.now() - constraintsStartedAt),
      candidate_count: candidatesForSearch.length,
      eligible_candidate_count: eligible.length,
      requested_craft_count: requestedCrafts.length,
    })

    // 3. Score + rank surviving candidates (FR-007) and drop those below 60/100 (BR-020, #30)
    const rankingStartedAt = performance.now()
    let ranked = applyScoreThreshold(await rankCandidates(eligible, profile))
    logger.info('[AIT] stage completed', {
      stage: 'matching_primary_ranking',
      duration_ms: Math.round(performance.now() - rankingStartedAt),
      eligible_candidate_count: eligible.length,
      ranked_candidate_count: ranked.length,
    })
    // The counts behind the "thinking" line. Not for a tapped suggestion or "Gợi ý thêm" alone: those are not a search.
    const searchTrace = (top: number, more: number): { search_trace?: SearchTrace } => suggestionsOnly || selectedExperienceId ? {} : {
      search_trace: {
        understood: sessionState ? summary(sessionState) : '',
        considered: rawCandidates.length,
        skipped_shown: rawCandidates.length - notExcluded.length,
        ...(hasWantedDate ? { date: { wanted: wantedDate, blocked: dateBlocked.length } } : {}),
        criteria: criteriaUsed(nearestOtherCrafts ? { ...constraints, craft_preferences: [] } : constraints),
        ...(constraints !== strictConstraints ? { budget_widened_pct: budgetTolerance } : {}),
        fitting: eligible.length,
        top,
        more,
      },
    }
    let selectedCandidate: typeof enrichedCandidates[number] | undefined
    if (selectedExperienceId) {
      selectedCandidate = enrichedCandidates.find(candidate => candidate.experience_id === selectedExperienceId)
      if (!selectedCandidate) {
        return NextResponse.json({ error: 'Selected experience is unavailable' }, { status: 404 })
      }
      const { craft_preferences: _craftPreferences, ...withoutCraft } = constraints
      const selectedCheck = await applyHardConstraints([selectedCandidate], { ...withoutCraft, craft_preferences: [] })
      if (selectedCheck.eligible_candidates.length === 0) {
        return NextResponse.json({ error: 'Selected experience no longer meets the tour constraints' }, { status: 409 })
      }
      const selectedRanked = await rankCandidates([selectedCandidate], profile)
      ranked = [
        ...selectedRanked,
        ...ranked.filter(candidate => candidate.experience_id !== selectedExperienceId),
      ]
    }

    // 4. No candidate left → relaxation suggestions (BR-011, FR-012, #23, #24)
    if (ranked.length === 0) {
      const availableCraftKeys = [...new Set(
        rawCandidates
          .map(candidate => classifyCandidateCraft(candidate))
          .filter((craft): craft is string => Boolean(craft))
      )]
      const availableCrafts = availableCraftKeys.map(craft => craftLabelFor(craft, isVi))
      // Instead of listing every craft on the platform (the list grows), at most four crafts that still fit the group's
      // other conditions are offered as options the Agency can tap (TC-UI-32). None when another craft would not help.
      const rankedWithoutCraft = await stillMatching(candidatesForSearch, { ...constraints, craft_preferences: [] }, profile)
      const craftCounts = new Map<string, number>()
      for (const candidate of rankedWithoutCraft) {
        const craft = classifyCandidateCraft(candidate)
        if (craft && !requestedCrafts.includes(craft)) craftCounts.set(craft, (craftCounts.get(craft) ?? 0) + 1)
      }
      const craftOptions = [...craftCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([craft]) => craftLabelFor(craft, isVi))
      const nextOptions: NextOption[] = craftOptions.map(label => ({ label, message: isVi ? `Đổi sang nghề ${label}` : `Switch to ${label}` }))
      const availableCraftsText = craftOptions.length > 0
        ? (isVi ? 'Bạn có thể chọn một nghề khác bên dưới để mình tìm lại.' : 'You can pick another craft below and I will search again.')
        : ''

      if (suggestionsOnly) {
        return NextResponse.json({
          top_matches: [],
          additional_suggestions: [],
          suggestions_exhausted: true,
          missing_crafts: missingCrafts.map(craftLabelVi),
          ...(nextOptions.length ? { next_options: nextOptions } : {}),
        })
      }
      if (requestedCrafts.length > 0 && craftCandidates.length === 0) {
        const label = requestedCrafts.map(craftLabelVi).join(' / ')
        return NextResponse.json({
          top_matches: [],
          additional_suggestions: [],
          available_crafts: availableCrafts,
          available_crafts_text: availableCraftsText,
          ...(nextOptions.length ? { next_options: nextOptions } : {}),
          missing_crafts: missingCrafts.map(craftLabelVi),
          relaxation_suggestions: {
            relaxation_suggestions: [],
            conversation_prompt: `Hiện chưa có trải nghiệm nghề ${label} trong danh sách xưởng đã xác minh.`,
          },
        })
      }
      const { max_budget_per_person: _budget, budget_per_person: _legacyBudget, ...withoutBudget } = constraints
      const budgetFree = await applyHardConstraints(candidatesForSearch, withoutBudget)
      const budgetFreeRanked = await rankCandidates(budgetFree.eligible_candidates, profile)
      const {
        group_size: _groupSize,
        min_group_size: _minGroupSize,
        max_participants: _maxParticipants,
        ...withoutGroupSize
      } = constraints
      const capacityCandidates = await applyHardConstraints(rawCandidates, withoutGroupSize)
      const largestGroup = capacityCandidates.eligible_candidates.reduce(
        (max, candidate) => Math.max(max, Number(candidate.max_participants) || 0),
        0,
      )
      const relaxation = await buildRelaxationSuggestions(budgetFreeRanked, strictConstraints, {
        largest_group_size: largestGroup || undefined,
        language,
      })
      // Matching workshops hidden only because the day is full: suggest their nearest free day.
      const blockedMatches = hasWantedDate ? dateBlocked.filter(c => matchesCraftPreferences(c, requestedCrafts)) : []
      const nextOpen = blockedMatches.map(c => c.date_next_open).filter((d): d is string => typeof d === 'string').sort()[0]
      // A concrete free day replaces the generic "change the date" suggestion.
      const dateSuggestion = nextOpen
        ? [{ criterion: 'Dates' as const, suggested_value: `${Number(nextOpen.slice(8, 10))}/${Number(nextOpen.slice(5, 7))}/${nextOpen.slice(0, 4)}` }]
        : []
      // Which condition the Agency set (maybe turns ago) blocks every match: each village condition is dropped alone and the
      // search re-run, so the reply names it instead of a generic "loosen something" (TC-UI-09, TC-UI-11).
      const craftText = requestedCrafts.map(craftLabelVi).join(' / ')
      const excludedVillageIds: string[] = Array.isArray(constraints.excluded_village_ids) ? constraints.excluded_village_ids : []
      const includedVillageIds: string[] = Array.isArray(constraints.included_village_ids) ? constraints.included_village_ids : []
      const villageNames = (ids: string[]) => [...new Set(enrichedCandidates.filter(c => ids.includes(c.village_id)).map(c => String(c.village_name || '').trim()).filter(Boolean))]
      const onlyInExcluded = excludedVillageIds.length
        ? villageNames((await stillMatching(candidatesForSearch, { ...constraints, excluded_village_ids: [] }, profile)).map(c => c.village_id).filter(id => excludedVillageIds.includes(id)))
        : []
      const outsideIncluded = includedVillageIds.length
        ? (await stillMatching(candidatesForSearch, { ...constraints, included_village_ids: [] }, profile)).length > 0
        : false
      let villagePrompt = ''
      if (onlyInExcluded.length) {
        villagePrompt = isVi
          ? `Các xưởng ${craftText ? `${craftText} ` : ''}phù hợp với đoàn đều ở ${onlyInExcluded.join(', ')}, nơi đoàn đã chọn không đi. Bạn có thể vẫn đi ${onlyInExcluded.join(', ')}${nextOptions.length ? ' hoặc chọn nghề khác bên dưới' : ''}.`
          : `Every ${craftText ? `${craftText} ` : ''}workshop that fits the group is in ${onlyInExcluded.join(', ')}, which the group left out. You can include ${onlyInExcluded.join(', ')} again${nextOptions.length ? ' or pick another craft below' : ''}.`
        nextOptions.unshift(...onlyInExcluded.slice(0, 2).map(name => ({ label: isVi ? `Vẫn đi ${name}` : `Include ${name}`, message: isVi ? `Vẫn đi ${name} cũng được` : `${name} is fine` })))
      } else if (outsideIncluded) {
        const names = villageNames(includedVillageIds)
        villagePrompt = isVi
          ? `Ở ${names.join(', ') || 'làng đoàn chọn'} chưa có xưởng ${craftText ? `${craftText} ` : ''}nào đáp ứng yêu cầu của đoàn, nhưng ở làng khác thì có. Bạn có thể bỏ điều kiện làng để mình tìm rộng hơn.`
          : `No ${craftText ? `${craftText} ` : ''}workshop in ${names.join(', ') || 'the chosen village'} fits the group, but other villages have some. You can drop the village condition to search wider.`
      }
      const capacityBlocks = typeof (constraints.group_size ?? constraints.min_group_size) === 'number' && largestGroup > 0 && (constraints.group_size ?? constraints.min_group_size) > largestGroup
      const budgetBlocks = relaxation.relaxation_suggestions.some(item => item.criterion === 'Budget')
      // Every fitting workshop was already shown in this chat ("còn chỗ nào khác?"): say so, not "no workshop fits".
      const allShown = !villagePrompt && excludedIds.size > 0
        && (await stillMatching(enrichedCandidates.filter(c => !isDateBlocked(c.date_state)), constraints, profile)).length > 0
      const shownPrompt = allShown
        ? (isVi ? 'Mình đã đưa hết các xưởng phù hợp với yêu cầu này ở trên. Bạn có thể đổi một điều kiện (nghề, ngân sách, ngày) để xem thêm lựa chọn khác.' : 'Every workshop that fits these requirements is already shown above. Change one condition (craft, budget, date) to see other options.')
        : ''
      // Nothing single to name: say which conditions the search held at the same time, kept from earlier turns too.
      let heldPrompt = ''
      if (!villagePrompt && !allShown && !capacityBlocks && !budgetBlocks && isVi) {
        const held = [
          craftText ? `nghề ${craftText}` : '',
          typeof constraints.group_size === 'number' ? `${constraints.group_size} khách` : '',
          typeof wantedBudget === 'number' ? `ngân sách dưới ${wantedBudget.toLocaleString('vi-VN')} ₫/người` : '',
          hasWantedDate ? `ngày ${Number(wantedDate.slice(8, 10))}/${Number(wantedDate.slice(5, 7))}` : '',
          excludedVillageIds.length ? `không đi ${villageNames(excludedVillageIds).join(', ') || 'làng đã loại'}` : '',
        ].filter(Boolean)
        if (held.length > 1) heldPrompt = `Chưa có xưởng nào đáp ứng cùng lúc: ${held.join(', ')}. Bạn bỏ bớt một điều kiện để mình tìm lại nhé.`
      }
      // Remember why nothing matched, so "tại sao không có?" is answered from facts, not guessed.
      if (body.session_id && sessionState && !suggestionsOnly) {
        const budget = wantedBudget
        const groupSize = constraints.group_size ?? constraints.min_group_size
        const cheapest = budgetFreeRanked.map(c => Math.ceil(candidatePrice(c))).filter(Number.isFinite).sort((a, b) => a - b)[0]
        const reasons: string[] = []
        if (missingCrafts.length) reasons.push(`chưa có xưởng nghề ${missingCrafts.map(craftLabelVi).join(', ')} đã xác minh`)
        if (typeof groupSize === 'number' && largestGroup > 0 && groupSize > largestGroup) reasons.push(`xưởng phù hợp lớn nhất chỉ nhận ${largestGroup} khách/ca, ít hơn đoàn ${groupSize} người`)
        if (typeof budget === 'number' && cheapest !== undefined && cheapest > budget) reasons.push(`giá thấp nhất của các xưởng còn lại là ${cheapest.toLocaleString('vi-VN')} ₫/người, cao hơn ngân sách ${budget.toLocaleString('vi-VN')} ₫`)
        if (hasWantedDate && blockedMatches.length > 0) {
          const day = `${Number(wantedDate.slice(8, 10))}/${Number(wantedDate.slice(5, 7))}`
          const next = nextOpen ? `; ngày trống gần nhất là ${Number(nextOpen.slice(8, 10))}/${Number(nextOpen.slice(5, 7))}` : ''
          reasons.push(`${blockedMatches.length} xưởng phù hợp đã kín lịch ngày ${day}${next}`)
        }
        if (onlyInExcluded.length) reasons.push(`các xưởng ${craftText ? `${craftText} ` : ''}phù hợp đều ở ${onlyInExcluded.join(', ')}, nơi đoàn đã chọn không đi`)
        else if (outsideIncluded) reasons.push(`ở làng đoàn chọn chưa có xưởng ${craftText ? `${craftText} ` : ''}phù hợp`)
        if (reasons.length === 0) reasons.push('các xưởng còn lại chưa khớp đủ các yêu cầu cùng lúc (nghề, số khách, ngân sách, ngày)')
        await saveConversationState(body.session_id, { ...sessionState, last_no_match_reasons: reasons, last_shown_experience_ids: [], ...(sessionState.shown_turns ? { shown_turns: withShownTurn(sessionState.shown_turns, []) } : {}) })
      }
      return NextResponse.json({
        top_matches: [],
        additional_suggestions: [],
        missing_crafts: missingCrafts.map(craftLabelVi),
        available_crafts: availableCrafts,
        available_crafts_text: villagePrompt && onlyInExcluded.length ? '' : availableCraftsText,
        ...(nextOptions.length ? { next_options: nextOptions } : {}),
        relaxation_suggestions: {
          // Only suggestions that can bring a match back (#23, #24): a date change only when matching workshops are full
          // that day, nothing about date or distance when the group size or a village condition is what blocks.
          relaxation_suggestions: [
            ...relaxation.relaxation_suggestions.filter(item => item.criterion !== 'Dates' && !(item.criterion === 'Distance' && (capacityBlocks || villagePrompt))),
            ...(capacityBlocks || villagePrompt || !blockedMatches.length ? [] : dateSuggestion.length ? dateSuggestion : relaxation.relaxation_suggestions.filter(item => item.criterion === 'Dates')),
          ],
          conversation_prompt: villagePrompt || shownPrompt || heldPrompt || relaxation.conversation_prompt,
        },
        ...(hasWantedDate ? dateNotes(wantedDate, blockedMatches, []) : {}),
        ...searchTrace(0, 0),
      })
    }

    // 5. Build recommendation output (FR-008, BR-007, #25)
    // Screen 22: card data of screen 02 added to every recommendation (additive; no existing field changes).
    // "Gợi ý thêm": with a craft filter, experiences of other crafts that still meet every other constraint, led
    // by a stable per-session-turn seeded selection.
    let otherCraftPool: any[] = []
    const recentCrafts: string[] = []
    const otherCraftStartedAt = performance.now()
    if (requestedCrafts.length > 0) {
      const { craft_preferences: _currentCrafts, ...withoutCraft } = constraints
      const crossCraft = await applyHardConstraints(candidatesForSearch, { ...withoutCraft, craft_preferences: [] })
      const otherCrafts = crossCraft.eligible_candidates.filter(candidate => !matchesCraftPreferences(candidate, requestedCrafts))
      otherCraftPool = applyScoreThreshold(await rankCandidates(otherCrafts, profile)).map(c => ({
        ...c,
        craft_display: craftDisplay(exploreSeed, c.experience_id),
      }))
      const historyCrafts = (sessionState?.turn_history ?? []).flatMap(entry => {
        const val = entry.slots.craft?.value
        return Array.isArray(val) ? val : typeof val === 'string' ? [val] : []
      })
      for (const rawCraft of [...historyCrafts].reverse()) {
        const craft = normalizeCraftPreference(rawCraft)
        if (craft && !requestedCrafts.includes(craft) && !recentCrafts.includes(craft)) recentCrafts.push(craft)
      }
    }
    if (requestedCrafts.length > 0) {
      logger.info('[AIT] stage completed', {
        stage: 'matching_other_craft_ranking',
        duration_ms: Math.round(performance.now() - otherCraftStartedAt),
        candidate_count: otherCraftPool.length,
      })
    }
    const recommendationsStartedAt = performance.now()
    const recs = await buildRecommendations(ranked.map(c => ({
      ...c,
      craft_display: craftDisplay(exploreSeed, c.experience_id),
    })), profile, {
      otherCraftPool,
      recentCrafts,
      suggestionSeed: `${body.session_id ?? 'anonymous'}:${sessionState?.turn_history.length ?? 0}`,
      deferReasons,
      // The wishes too (AI-22, 20/12): without them the written "Vì sao hợp" never answered "chỗ chụp ảnh".
      intent: {
        audience: sessionState?.audience,
        purpose: sessionState?.purpose,
        experience_kinds: sessionState?.experience_types,
        wishes: sessionState?.soft_prefs,
      },
    })
    // The card the Agency tapped in "Gợi ý thêm" is shown first among the main cards, whatever its craft (AI-12, 20/12).
    if (selectedExperienceId) {
      const picked = [...recs.top_matches, ...recs.additional_suggestions].find(item => item.experience_id === selectedExperienceId)
      if (picked) {
        recs.top_matches = [{ ...picked, rank: 1 }, ...recs.top_matches.filter(item => item.experience_id !== selectedExperienceId)]
        recs.additional_suggestions = recs.additional_suggestions.filter(item => item.experience_id !== selectedExperienceId)
      }
    }
    const reasonJobId = recs.reason_job ? randomUUID() : undefined
    logger.info('[AIT] stage completed', {
      stage: 'matching_recommendation_build',
      duration_ms: Math.round(performance.now() - recommendationsStartedAt),
      top_match_count: recs.top_matches.length,
      additional_suggestion_count: recs.additional_suggestions.length,
    })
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
    const reasonIntent = { audience: sessionState?.audience, purpose: sessionState?.purpose, experience_kinds: sessionState?.experience_types, wishes: sessionState?.soft_prefs }
    // The instant "why it fits" from the customer's own criteria; the card shows it until a model reason arrives.
    const withFitReason = <T extends { experience_id: string }>(item: T) => {
      const fit = requirementReason(lookup(item.experience_id) ?? {}, profile, reasonIntent)
      return fit ? { ...item, fit_reason: fit } : item
    }
    // H29: the card note of a day whose slots all start within 24 h
    const withDateNote = <T extends { experience_id: string }>(item: T) => {
      const note = dateNoteFor((lookup(item.experience_id) as { date_state?: string } | undefined)?.date_state)
      return note ? { ...item, date_note: note } : item
    }
    const withDistanceReason = <T extends { explanation?: string; experience_id: string }>(item: T) => {
      if (!nearestRequested || /\bkm\b/i.test(item.explanation ?? '')) return item
      const distance = lookup(item.experience_id)?.distance_km
      if (typeof distance !== 'number' || !Number.isFinite(distance)) return item
      const reason = `Được ưu tiên theo khoảng cách gần; khoảng ${distance.toLocaleString('vi-VN')} km.`
      return { ...item, explanation: [item.explanation?.trim(), reason].filter(Boolean).join(' ') }
    }

    const topMatches = recs.top_matches.map(m => withDateNote(withFitReason(withDistanceReason(withCard({
        ...m,
        // Carry through display fields
        village_name: ranked.find(r => r.experience_id === m.experience_id)?.village_name ?? '',
        price_per_person: ranked.find(r => r.experience_id === m.experience_id)?.price_per_person,
        max_participants: ranked.find(r => r.experience_id === m.experience_id)?.max_participants,
        provider_name: ranked.find(r => r.experience_id === m.experience_id)?.provider_name ?? '',
        craft_preference: m.craft_preference ?? classifyCandidateCraft(ranked.find(r => r.experience_id === m.experience_id) ?? {}),
        craft_label: m.craft_label || craftLabelVi(classifyCandidateCraft(ranked.find(r => r.experience_id === m.experience_id) ?? {}) ?? ''),
        group_size: profile.hard_constraints?.group_size,
      })))))
    const additionalSuggestions = recs.additional_suggestions.map(m => withDateNote(withFitReason(withDistanceReason(withCard({
        ...m,
        village_name: lookup(m.experience_id)?.village_name ?? '',
        price_per_person: lookup(m.experience_id)?.price_per_person,
        max_participants: lookup(m.experience_id)?.max_participants,
        craft_preference: m.craft_preference ?? classifyCandidateCraft(lookup(m.experience_id) ?? {}),
        craft_label: m.craft_label || craftLabelVi(classifyCandidateCraft(lookup(m.experience_id) ?? {}) ?? ''),
        group_size: profile.hard_constraints?.group_size,
      })))))
    const requestedDate = profile.hard_constraints?.target_date_or_range?.start_date
      ?? profile.hard_constraints?.target_date_or_range?.date
    const sameDayCombination = requestedCrafts.length > 1 && requestedDate
      ? evaluateSameDayCombination(
          requestedCrafts.map(craft => ({
            craft,
            candidates: craftEligibility.find(item => item.craft === craft)?.candidates ?? [],
          })),
          requestedDate,
          exploreSeed,
          nowMs,
        )
      : undefined
    const suggestionItems = suggestionsOnly
      ? [...topMatches, ...additionalSuggestions].slice(0, 5)
      : additionalSuggestions
    const visibleItems = suggestionsOnly ? suggestionItems : [...topMatches, ...additionalSuggestions]
    const craftQuotas = allocateCraftQuotas(requestedCrafts.length)
    const craftShortfalls = nearestOtherCrafts
      ? []
      : requestedCrafts.filter((craft, index) =>
          topMatches.filter(item => item.craft_preference === craft).length < (craftQuotas[index] ?? 0),
        )
    if (body.session_id && sessionState && visibleItems.length > 0) {
      const { last_no_match_reasons: _previousNoMatch, ...withoutNoMatch } = sessionState
      await saveConversationState(body.session_id, {
        ...withoutNoMatch,
        shown_experience_ids: [...new Set([
          ...(sessionState.shown_experience_ids ?? []),
          ...visibleItems.map(item => item.experience_id),
        ])].slice(-500),
        last_shown_experience_ids: visibleItems.map(item => item.experience_id).slice(0, 20),
        shown_turns: withShownTurn(sessionState.shown_turns, visibleItems.map(item => item.experience_id)),
        ...(recs.reason_job && reasonJobId ? { pending_reason_job: { id: reasonJobId, job: recs.reason_job } } : {}),
      })
    }
    if (body.session_id && sessionState && visibleItems.length > 0) {
      // Learning loop: keys and budget only, never the chat text. A failure here never blocks the results.
      await learnFromMatchingTurn({ agencyId: actor.agencyId, sessionId: body.session_id, state: sessionState })
        .catch(() => logger.warn('[AIT] preference learning skipped', { stage: 'chat_learning' }))
    }
    return NextResponse.json({
      top_matches: suggestionsOnly ? [] : topMatches,
      additional_suggestions: suggestionItems,
      suggestions_exhausted: suggestionItems.length === 0,
      missing_crafts: missingCrafts.map(craftLabelVi),
      craft_shortfalls: craftShortfalls.map(craftLabelVi),
      requested_crafts: requestedCrafts,
      ...(pickupLabel ? { tour_origin: pickupLabel } : {}),
      expanded_by_nearest: nearestRequested && topMatches.some(item =>
        Boolean(item.craft_preference && !requestedCrafts.includes(item.craft_preference)),
      ),
      ...(sameDayCombination ? { same_day_combination: sameDayCombination } : {}),
      // Only the cards of the wanted craft are named: "Gợi ý thêm" of another craft is not what the budget was asked for (TC-UI-22).
      ...(typeof wantedBudget === 'number' && budgetTolerance > 0 ? overBudgetNotes((suggestionsOnly ? suggestionItems : topMatches).map(item => lookup(item.experience_id) ?? item), wantedBudget) : {}),
      ...(recs.reason_job && reasonJobId && visibleItems.length > 0 ? { reasons_pending: true, reason_job_id: reasonJobId } : {}),
      ...(hasWantedDate ? dateNotes(wantedDate, dateBlocked.filter(c => matchesCraftPreferences(c, requestedCrafts)), visibleItems.map(item => lookup(item.experience_id) ?? item)) : {}),
      ...searchTrace(topMatches.length, suggestionItems.length),
    })
  } catch (err: any) {
    // Database or host details stay on the server; the browser only gets a generic text.
    return errorResponse(err, 'matching', undefined, language)
  } finally {
    logger.info('[AIT] stage completed', {
      stage: 'matching_request_total',
      duration_ms: Math.round(performance.now() - requestStartedAt),
    })
  }
}

/** One option the Agency can tap under a no-match reply: the label shown, and the message sent as if typed. */
type NextOption = { label: string; message: string }

/** The candidates that pass these constraints and reach the 60/100 threshold (the same test the search itself uses). */
async function stillMatching(candidates: any[], constraints: any, profile: any): Promise<any[]> {
  const result = await applyHardConstraints(candidates, constraints)
  return applyScoreThreshold(await rankCandidates(result.eligible_candidates, profile))
}

/** Shown workshops that cost more than the budget (only possible with the v2 tolerance), with how much more per person. */
function overBudgetNotes(shown: any[], budget: number) {
  const over = shown
    .map(item => ({ item, price: Math.ceil(Number(item?.effective_price_per_person ?? item?.price_per_person)) }))
    // Every card over the budget is named (AI-04, 20/12): the cards shown are few, and an unnamed one reads as in budget.
    .filter(entry => Number.isFinite(entry.price) && entry.price > budget)
    .map(({ item, price }) => ({ experience_name: String(item.experience_name || item.name || ''), provider_name: String(item.provider_name || ''), over_by: price - budget }))
  return over.length ? { over_budget: over } : {}
}

/** What the page says about the wanted date: matching workshops it hid (with their next free day), and shown ones that
 * are only held by another group's hold or have no opening hours that weekday. Names only, at most three each. */
function dateNotes(date: string, blocked: any[], shown: any[]) {
  const label = (item: any) => ({
    experience_name: String(item.experience_name || item.name || ''),
    provider_name: String(item.provider_name || ''),
    village_name: String(item.village_name || ''),
    ...(item.date_next_open ? { next_open: item.date_next_open } : {}),
  })
  const unavailable = blocked.slice(0, 3).map(label)
  const held = shown.filter(item => item?.date_state === 'held').slice(0, 3).map(label)
  const closed = shown.filter(item => item?.date_state === 'closed').slice(0, 3).map(label)
  return {
    wanted_date: date,
    ...(unavailable.length ? { date_unavailable: unavailable, date_unavailable_count: blocked.length } : {}),
    ...(held.length ? { date_held: held } : {}),
    ...(closed.length ? { date_closed: closed } : {}),
  }
}
