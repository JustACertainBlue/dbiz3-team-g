import React from 'react'
import Link from 'next/link'
import { loadExploreRuntime } from '@/lib/explore/seed-repository'
import { villageMapPoints } from '@/lib/explore/village-map'
import VillageMap from './VillageMap'
import 'leaflet/dist/leaflet.css'
import '@/app/explore/v3/explore-v3.css'
import '@/app/explore/v3/village-v3.css'
import './village-map.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Bản đồ làng nghề — Hanoi Artisan Bridge' }

export default async function VillageMapPage() {
  const points = villageMapPoints(await loadExploreRuntime())
  return <section className="hab-band v3d-sec v3d-sec--top v3l">
    <nav aria-label="Đường dẫn" className="v3-crumbs v3v-crumbs"><Link href="/explore">Trang chủ</Link><span aria-hidden="true">›</span><Link href="/villages">Làng nghề</Link><span aria-hidden="true">›</span><span aria-current="page">Bản đồ</span></nav>
    <h1 className="v3-h1 v3l-h1">Bản đồ làng nghề</h1>
    <p className="v3l-sub">Chọn một làng trên bản đồ hoặc trong danh sách để xem các xưởng đang nhận đoàn.</p>
    {points.length ? <VillageMap points={points} /> : <p className="v3-empty">Chưa có làng nghề đang nhận đoàn.</p>}
  </section>
}
