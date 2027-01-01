'use client'
// Leaflet touches `window` when it loads, so it is imported inside the effect; the list works without it.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import type { Map as LeafletMap, Marker } from 'leaflet'
import { MapPin, Navigation } from 'lucide-react'
import type { VillageMapPoint } from '@/lib/explore/village-map'
import { variantSrc } from '@/lib/prf/media-urls'

const VILLAGE_ZOOM = 14
/** On a village page: wide enough to show the road to the city and the villages nearby. */
const FOCUS_ZOOM = 12
const narrow = () => window.matchMedia('(max-width: 899px)').matches
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Built with DOM nodes: a village name is text, never markup. */
function pinElement(point: VillageMapPoint) {
  const pin = document.createElement('span')
  pin.className = 'vmap-pin'
  const photo = document.createElement('img')
  photo.src = variantSrc(point.image.url, 400)
  photo.alt = ''
  photo.onerror = () => photo.remove()
  const name = document.createElement('span')
  name.textContent = point.name
  pin.append(photo, name)
  return pin
}

/** What a chosen village shows. `own` is the village whose page this is: its workshops and page link are already there. */
function VillageMore({ point, own = false }: { point: VillageMapPoint; own?: boolean }) {
  return <div className="vmap-more">
    {point.distance && <p><MapPin aria-hidden="true" />{point.distance}</p>}
    {!point.position && <p>Làng này chưa có vị trí trên bản đồ.</p>}
    {point.position?.approximate && <p>Ghim đặt ở trung tâm xã, vị trí làng là gần đúng.</p>}
    {!own && <ul>{point.workshops.map(workshop => <li key={workshop.id}><Link href={`/explore/providers/${workshop.id}`}>{workshop.name}</Link><span>{workshop.line}</span></li>)}</ul>}
    <div className="vmap-acts">
      {!own && <Link className="hab-btn hab-btn--primary" href={`/village/${point.id}`}>Xem làng</Link>}
      <a className="vmap-dir" href={point.directions} target="_blank" rel="noopener"><Navigation aria-hidden="true" />Chỉ đường</a>
    </div>
  </div>
}

/** `embed`: the map inside another page. No list, a card for the chosen village, and the page keeps its own scrolling. */
export default function VillageMap({ points: given, embed = false, focus = '' }: { points: VillageMapPoint[]; embed?: boolean; focus?: string }) {
  // The Explore page refreshes itself (router.refresh): the same villages again must not rebuild the map under the visitor.
  const content = JSON.stringify(given)
  const points = useMemo<VillageMapPoint[]>(() => JSON.parse(content), [content])
  const [selected, setSelected] = useState(focus)
  const [failed, setFailed] = useState(false)
  const frame = useRef<HTMLDivElement>(null)
  const map = useRef<LeafletMap | null>(null)
  const markers = useRef(new Map<string, Marker>())
  const list = useRef<HTMLUListElement>(null)
  const overview = useRef<() => void>(() => {})

  useEffect(() => {
    let gone = false
    const pins = markers.current
    const start = () => import('leaflet').then(module => {
      if (gone || !frame.current) return
      const L = module.default ?? module
      const leaflet = L.map(frame.current, {
        zoomControl: false, minZoom: 9, maxZoom: 18, scrollWheelZoom: !embed,
        // One finger scrolls the page past an embedded map; two fingers move and zoom the map.
        dragging: !embed || !window.matchMedia('(pointer: coarse)').matches,
      })
      map.current = leaflet
      L.control.zoom({ position: 'topright', zoomInTitle: 'Phóng to', zoomOutTitle: 'Thu nhỏ' }).addTo(leaflet)
      if (!embed) L.control.scale({ imperial: false }).addTo(leaflet)
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(leaflet)
      const placed = points.filter(point => point.position)
      for (const point of placed) {
        const marker = L.marker([point.position!.lat, point.position!.lng], {
          icon: L.divIcon({ className: 'vmap-icon', html: pinElement(point), iconSize: [0, 0] }), title: point.name, alt: `Làng ${point.name}`, riseOnHover: true,
        }).addTo(leaflet)
        marker.on('click', () => setSelected(point.id))
        pins.set(point.id, marker)
      }
      const bounds = L.latLngBounds(placed.map(point => [point.position!.lat, point.position!.lng] as [number, number]))
      overview.current = () => {
        if (!bounds.isValid()) return void leaflet.setView([21.0285, 105.8542], 10)
        leaflet.fitBounds(bounds, { paddingTopLeft: [50, 80], paddingBottomRight: [50, 30], animate: !calm() })
      }
      const own = placed.find(point => point.id === focus)
      if (own) {
        leaflet.setView([own.position!.lat, own.position!.lng], FOCUS_ZOOM)
        pins.get(own.id)?.getElement()?.classList.add('vmap-icon--on')
        pins.get(own.id)?.setZIndexOffset(1000)
      } else overview.current()
    }).catch(() => { if (!gone) setFailed(true) })
    // At the end of a page: nothing is loaded until the visitor scrolls near it.
    const seen = embed && 'IntersectionObserver' in window
      ? new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { seen?.disconnect(); void start() } }, { rootMargin: '300px' }) : null
    if (seen && frame.current) seen.observe(frame.current)
    else void start()
    return () => { gone = true; seen?.disconnect(); map.current?.remove(); map.current = null; pins.clear() }
  }, [points, embed, focus])

  useEffect(() => {
    for (const [id, marker] of markers.current) {
      marker.getElement()?.classList.toggle('vmap-icon--on', id === selected)
      marker.setZIndexOffset(id === selected ? 1000 : 0)
    }
    const position = points.find(point => point.id === selected)?.position
    if (!map.current || !position) return
    if (calm()) map.current.setView([position.lat, position.lng], VILLAGE_ZOOM)
    else map.current.flyTo([position.lat, position.lng], VILLAGE_ZOOM, { duration: 1.4 })
    // Beside the map the list scrolls to the open village. Below the map (narrow screens) CSS puts that village first instead.
    const box = list.current, item = document.getElementById(`vmap-${selected}`)
    if (box && item && !narrow()) box.scrollTo({ top: item.offsetTop - box.offsetTop, behavior: calm() ? 'auto' : 'smooth' })
  }, [selected, points])

  const pickFromList = (id: string) => {
    setSelected(id)
    if (narrow()) frame.current?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' })
  }
  const chosen = points.find(point => point.id === selected)
  const showAll = () => { setSelected(''); overview.current() }

  return <div className={embed ? 'vmap vmap--embed' : 'vmap'}>
    <div className="vmap-stage">
      <div ref={frame} className="vmap-map" role="region" aria-label="Bản đồ các làng nghề quanh Hà Nội" />
      {selected && !failed && <button type="button" className="vmap-all" onClick={showAll}>Xem tất cả làng</button>}
      {failed && <p className="vmap-fail" role="status">Chưa tải được bản đồ. {embed ? 'Bạn thử tải lại trang nhé.' : 'Bạn vẫn xem được các làng trong danh sách.'}</p>}
    </div>
    {embed ? chosen && <div className="vmap-card" aria-live="polite">
      <p className="vmap-card__t">{chosen.name}</p>
      <p className="vmap-card__s">{[chosen.craft, chosen.area].filter(Boolean).join(' · ')}</p>
      <VillageMore point={chosen} own={chosen.id === focus} />
    </div> : <ul ref={list} className="vmap-list" aria-label="Danh sách làng">{points.map(point => {
      const open = point.id === selected
      return <li key={point.id} id={`vmap-${point.id}`} className={`vmap-item${open ? ' vmap-item--on' : ''}`}>
        <button type="button" className="vmap-row" aria-expanded={open} onClick={() => open ? showAll() : pickFromList(point.id)}>
          <img src={variantSrc(point.image.url, 400)} alt="" loading="lazy" />
          <span><b>{point.name}</b> <span>{[point.craft, point.area].filter(Boolean).join(' · ')}</span> <span>{point.workshops.length} xưởng · {point.experiences} trải nghiệm</span></span>
        </button>
        {open && <VillageMore point={point} />}
      </li>
    })}</ul>}
  </div>
}
