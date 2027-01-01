'use client'
// Leaflet touches `window` when it loads, so it is imported inside the effect; the list works without it.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import type { Map as LeafletMap, Marker } from 'leaflet'
import { MapPin, Navigation, Search } from 'lucide-react'
import type { VillageMapPoint } from '@/lib/explore/village-map'
import { searchVillages } from '@/lib/explore/village-search'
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
  const [query, setQuery] = useState('')
  const shown = useMemo(() => searchVillages(points, query), [points, query])
  const shownNow = useRef(shown)
  shownNow.current = shown
  const selectedNow = useRef(selected)
  selectedNow.current = selected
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
        if (!shownNow.current.includes(point)) marker.getElement()?.classList.add('vmap-icon--off')
        pins.set(point.id, marker)
      }
      overview.current = () => {
        // The villages the search leaves; one village alone is not zoomed closer than choosing it does.
        const bounds = L.latLngBounds(shownNow.current.filter(point => point.position).map(point => [point.position!.lat, point.position!.lng] as [number, number]))
        if (!bounds.isValid()) return void leaflet.setView([21.0285, 105.8542], 10)
        leaflet.fitBounds(bounds, { paddingTopLeft: [50, 80], paddingBottomRight: [50, 30], maxZoom: VILLAGE_ZOOM, animate: !calm() })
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

  const ids = shown.map(point => point.id).join()
  const searched = useRef(ids)
  useEffect(() => {
    if (searched.current === ids) return
    searched.current = ids
    const left = new Set(ids.split(','))
    for (const [id, marker] of markers.current) marker.getElement()?.classList.toggle('vmap-icon--off', !left.has(id))
    // The chosen village stays on screen while the search keeps it (and after choosing it from the results).
    if (left.has(selectedNow.current)) return
    setSelected('')
    if (!ids) return
    // After the typing stops: Leaflet drops a move that starts during another one.
    const move = setTimeout(() => { if (!selectedNow.current) overview.current() }, 300)
    return () => clearTimeout(move)
  }, [ids])

  const pickFromList = (id: string) => {
    setSelected(id)
    if (narrow()) frame.current?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' })
  }
  const chosen = points.find(point => point.id === selected)
  const showAll = () => { setSelected(''); setQuery(''); overview.current() }
  const pickFirst = () => { if (query.trim() && shown.length) (embed ? pickFound : pickFromList)(shown[0].id) }
  const pickFound = (id: string) => { setQuery(''); setSelected(id) }

  return <div className={embed ? 'vmap vmap--embed' : 'vmap'}>
    <div className="vmap-stage">
      <div ref={frame} className="vmap-map" role="region" aria-label="Bản đồ các làng nghề quanh Hà Nội" />
      <div className="vmap-search" role="search">
        <label><Search aria-hidden="true" /><input type="search" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) pickFirst() }} placeholder="Tìm làng, nghề, xưởng" aria-label="Tìm làng, nghề hoặc xưởng" autoComplete="off" /></label>
        {embed && query.trim() && shown.length > 0 && <ul>{shown.slice(0, 5).map(point => <li key={point.id}><button type="button" onClick={() => pickFound(point.id)}><b>{point.name}</b> <span>{[point.craft, point.area].filter(Boolean).join(' · ')}</span></button></li>)}</ul>}
        {!shown.length && <p role="status">Không có làng nào khớp.</p>}
      </div>
      {selected && !query && !failed && <button type="button" className="vmap-all" onClick={showAll}>Xem tất cả làng</button>}
      {failed && <p className="vmap-fail" role="status">Chưa tải được bản đồ. {embed ? 'Bạn thử tải lại trang nhé.' : 'Bạn vẫn xem được các làng trong danh sách.'}</p>}
    </div>
    {embed ? chosen && <div className="vmap-card" aria-live="polite">
      <p className="vmap-card__t">{chosen.name}</p>
      <p className="vmap-card__s">{[chosen.craft, chosen.area].filter(Boolean).join(' · ')}</p>
      <VillageMore point={chosen} own={chosen.id === focus} />
    </div> : <ul ref={list} className="vmap-list" aria-label="Danh sách làng">{shown.map(point => {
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
