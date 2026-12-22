'use client'
// "Gợi ý bất ngờ" (jade 22/12): one large card outside the agency's pattern; "Gợi ý khác" turns to the next one. The server
// already sent every option, so turning costs no request.
import React, { useState } from 'react'
import Link from 'next/link'
import { MapPin, Shuffle, Sparkles } from 'lucide-react'
import type { CardView } from '@/lib/explore/v3-home'
import CoverImage from './CoverImage'
import { vnd } from './ExperienceCard'
import { SURPRISE_SIZES } from './image-sizes'

export default function SurpriseSpot({ cards }: { cards: CardView[] }) {
  const [turn, setTurn] = useState(0)
  const card = cards[turn % Math.max(1, cards.length)]
  if (!card) return null
  const href = `/explore/experiences/${card.id}`
  const data = { 'data-exp-action': 'click_card', 'data-exp-id': card.id, 'data-provider-id': card.providerId }
  return <section className="hab-band v3x-sec" aria-labelledby="v3x-surprise">
    <div className="v3-surprise">
      <CoverImage key={card.id} image={card.image} fallback={card.fallbackImage} alt={card.name} sizes={SURPRISE_SIZES} className="v3-surprise__img" />
      <div className="v3-surprise__body">
        <h2 id="v3x-surprise" className="v3-surprise__eyebrow"><Sparkles aria-hidden="true" />Gợi ý bất ngờ</h2>
        <div aria-live="polite" className="v3-surprise__card">
          <h3 className="v3-surprise__name"><Link href={href} className="v3-xcard__title" {...data}>{card.name}</Link></h3>
          {card.why && <p className="v3-surprise__why">{card.why}</p>}
          <p className="v3-xcard__place"><MapPin aria-hidden="true" />{card.location}</p>
          <p className="v3-xcard__meta">{card.meta}</p>
          <p className="v3-surprise__price"><span className="v3-cap">Giá từ</span> <b className="v3-price">{vnd(card.priceFrom)}</b><span className="v3-cap"> /khách</span></p>
        </div>
        <div className="v3-surprise__row">
          <Link href={href} className="hab-btn hab-btn--primary" {...data}>Xem thử</Link>
          {cards.length > 1 && <button type="button" className="hab-btn hab-btn--secondary" onClick={() => setTurn(value => value + 1)}><Shuffle aria-hidden="true" />Gợi ý khác</button>}
        </div>
      </div>
    </div>
  </section>
}
