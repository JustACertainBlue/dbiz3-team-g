import React from 'react'
import Link from 'next/link'
import type { VillageMapPoint } from '@/lib/explore/village-map'
import VillageMap from './VillageMap'
import 'leaflet/dist/leaflet.css'
import './village-map.css'

/** The village map at the end of another page. `focus` opens it at one village; without that village's position there is no section. */
export default function VillageMapSection({ points, focus, className }: { points: VillageMapPoint[]; focus?: string; className: string }) {
  const placed = points.filter(point => point.position)
  const own = focus ? placed.find(point => point.id === focus) : undefined
  if (!placed.length || (focus && !own)) return null
  return <section id="ban-do" className={`hab-band ${className}`} aria-labelledby="vmap-title">
    <div className="v3-head">
      <div><h2 id="vmap-title" className="v3-h2">{own ? `${own.name} ở đâu?` : 'Các làng nghề trên bản đồ'}</h2>
        <p className="v3-sub">{own ? 'Xem đường đến làng và các làng nghề gần đó.' : 'Chọn một làng để xem các xưởng và đường đi.'}</p></div>
      <Link href="/villages/map" className="v3-more">Mở bản đồ lớn ›</Link>
    </div>
    <VillageMap points={placed} embed focus={own?.id} />
  </section>
}
