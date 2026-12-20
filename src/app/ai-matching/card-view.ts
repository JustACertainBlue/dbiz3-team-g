// Pure view model of one recommendation card (mockup 22). Only API fields are used; nothing is invented.
import type { RecommendationView } from './matching-view'
import type { PriceView } from '@/lib/explore/v3-search'

export interface BookingContext { date?: string; guests?: number }

/** Carry only a concrete, valid day and a group size accepted by the destination form. */
export function bookingContextFromProfile(profile: unknown): BookingContext {
  const hard = (profile as { hard_constraints?: { group_size?: unknown; target_date_or_range?: { start_date?: unknown; end_date?: unknown; date?: unknown } } } | null)?.hard_constraints
  const range = hard?.target_date_or_range
  const day = range?.date ?? (!range?.end_date || range.end_date === range.start_date ? range?.start_date : undefined)
  const parsed = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(day + 'T00:00:00Z') : null
  const date = parsed && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day as string : undefined
  const guests = typeof hard?.group_size === 'number' && Number.isInteger(hard.group_size) && hard.group_size > 0 && hard.group_size <= 500 ? hard.group_size : undefined
  return { ...(date ? { date } : {}), ...(guests ? { guests } : {}) }
}

export function recommendationCardView(rec: Partial<RecommendationView> & Pick<RecommendationView, 'experience_id' | 'provider_id'>) {
  const params = new URLSearchParams()
  if (rec.bookingContext?.date) params.set('date', rec.bookingContext.date)
  if (rec.bookingContext?.guests) params.set('guests', String(rec.bookingContext.guests))
  const href = `/explore/experiences/${encodeURIComponent(rec.experience_id)}${params.size ? `?${params}` : ''}`
  const card = rec.card
  const tags = card?.tags ?? []
  const duration = tags[0] ?? ''
  const capacity = tags.find(tag => /^Tối đa\b/i.test(tag))
    ?? (typeof rec.max_participants === 'number' ? `Tối đa ${rec.max_participants} khách/ca` : '')
  const booking = tags.find(tag => /^Đặt trước\b/i.test(tag)) ?? ''
  const excludedTags = new Set([duration, capacity, booking].filter(Boolean))
  const distanceValue = card?.distance.match(/(?:khoảng\s+)?([\d.,]+)\s*km/i)?.[1]
  const normalizedDistance = distanceValue
    ? (distanceValue.includes(',') ? distanceValue.replace(/\./g, '').replace(',', '.') : distanceValue)
    : ''
  const distanceKm = normalizedDistance ? Number(normalizedDistance) : Number.NaN
  return {
    id: rec.experience_id,
    href,
    scheduleHref: `${href}#lich`,
    name: rec.experience_name ?? '',
    where: card?.villageLine ?? rec.village_name ?? '',
    villageId: card?.villageId ?? '',
    providerName: card?.providerName ?? rec.provider_name ?? '',
    image: card?.image ?? null,
    fallbackImage: card?.fallbackImage ?? null,
    craft: card?.craft ?? '',
    distance: Number.isFinite(distanceKm) ? `Khoảng ${Math.round(distanceKm)} km` : '',
    duration,
    capacity,
    booking,
    extraTags: tags.filter(tag => !excludedTags.has(tag)),
    included: card?.included ?? false,
    // A line with no letter or digit ("-", "•") would show as an empty bullet.
    highlights: (card?.highlights ?? []).map(text => text.replace(/^[\s\-–•*·]+/u, '').trim()).filter(text => /[\p{L}\d]/u.test(text)),
    price: card?.price ?? null,
    pricePerPerson: typeof rec.price_per_person === 'number' ? rec.price_per_person : null,
    // A model reason wins; until it arrives the criteria reason shows, with the "gần nhất" distance note after it.
    why: rec.explanation && !/^Được ưu tiên theo khoảng cách/.test(rec.explanation.trim())
      ? rec.explanation
      : [rec.fit_reason, rec.explanation].filter(Boolean).join(' '),
  }
}

export function hasRecommendationDetails(view: Pick<ReturnType<typeof recommendationCardView>, 'why' | 'highlights'>): boolean {
  return Boolean(view.why.trim() || view.highlights.some(text => text.trim()))
}

export function perGuest(price: PriceView): number | null {
  return price.kind === 'group' && price.guests > 0 ? Math.round(price.total / price.guests) : null
}

export function recommendationPriceSummary(
  price: PriceView | null,
  fallbackPerPerson: number | null,
  groupSize?: number,
) {
  const amount = (price?.kind === 'group' ? perGuest(price) : price?.perPerson) ?? fallbackPerPerson
  if (amount === null) return null
  const guests = typeof groupSize === 'number' && Number.isInteger(groupSize) && groupSize > 0
    ? groupSize
    : null
  return {
    label: 'Giá chỉ từ',
    primary: amount,
    estimate: guests === null ? null : Math.round(amount * guests),
    guests,
  }
}

/** Keep the compact card's reason focused on fit rather than repeating capacity or budget details. */
export function conciseExplanation(explanation: string): string {
  const sentences = explanation.trim().split(/(?<=\.)\s+(?=\p{Lu})/u)
  const distinctReasons = sentences.filter(sentence =>
    !/^(Sức chứa tối đa|\d[\d.,]*đ\/người, trong ngân sách)/i.test(sentence.trim())
  )
  return (distinctReasons.length > 0 ? distinctReasons : sentences.slice(0, 1)).join(' ').trim()
}
