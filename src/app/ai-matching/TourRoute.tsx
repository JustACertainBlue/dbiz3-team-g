'use client'
// After the Agency settles on villages in the chat: those villages as one tour on a real map. The model chooses nothing here;
// the stops are the cards, the times are measured roads. Leaflet and the road file load only when a tour is shown.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Navigation } from 'lucide-react'
import type { LayerGroup, Map as LeafletMap } from 'leaflet'
import { HANOI_PICKUP_LOCATIONS, HANOI_PICKUP_NAMES } from '@/lib/ai/pickup-locations'
import { VILLAGE_POSITIONS } from '@/lib/explore/village-positions'
import { decodeLine, DEFAULT_START, googleMapsTour, MAX_STOPS, minutesText, planTour, type RouteLegs, type TourPlan, type TourStop } from '@/lib/ait/tour-route'
import type { Tour } from '@/lib/ait/tour-choice'
import 'leaflet/dist/leaflet.css'
import './tour-route.css'

const km = (value: number) => `${value.toLocaleString('vi-VN')} km`

function pin(label: string, name: string, start: boolean) {
  const element = document.createElement('span')
  element.className = `aimr-pin${start ? ' aimr-pin--start' : ''}`
  const mark = document.createElement('b')
  mark.textContent = label
  element.append(mark, name)
  return element
}

function TourMap({ plan, start, names }: { plan: TourPlan | null; start: string; names: Record<string, string> }) {
  const frame = useRef<HTMLDivElement>(null)
  const map = useRef<{ leaflet: LeafletMap; layer: LayerGroup; L: typeof import('leaflet') } | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let gone = false
    import('leaflet').then(module => {
      if (gone || !frame.current) return
      const L = (module.default ?? module) as typeof import('leaflet')
      // The page scrolls under the pointer: the wheel must not be caught by the map.
      const leaflet = L.map(frame.current, { scrollWheelZoom: false, zoomControl: false, minZoom: 9, maxZoom: 17 }).setView([21.0285, 105.8542], 10)
      L.control.zoom({ position: 'topright', zoomInTitle: 'Phóng to', zoomOutTitle: 'Thu nhỏ' }).addTo(leaflet)
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(leaflet)
      map.current = { leaflet, L, layer: L.layerGroup().addTo(leaflet) }
      setReady(true)
    }).catch(() => { if (!gone) setFailed(true) })
    return () => { gone = true; map.current?.leaflet.remove(); map.current = null }
  }, [])

  useEffect(() => {
    const current = map.current
    if (!ready || !current) return
    const { L, layer, leaflet } = current
    layer.clearLayers()
    const from = HANOI_PICKUP_LOCATIONS.find(place => place.address === start)
    const bounds = L.latLngBounds([])
    const add = (lat: number, lng: number, element: HTMLElement, title: string) => {
      bounds.extend([lat, lng])
      layer.addLayer(L.marker([lat, lng], { icon: L.divIcon({ className: 'aimr-icon', html: element, iconSize: [0, 0] }), title, alt: title, keyboard: false, interactive: false }))
    }
    plan?.legs.forEach((leg, i) => {
      const line = decodeLine(leg.line)
      if (line.length < 2) return
      const back = i === plan.legs.length - 1
      if (!back) layer.addLayer(L.polyline(line, { className: 'aimr-line aimr-line--under', weight: 9, interactive: false }))
      layer.addLayer(L.polyline(line, { className: `aimr-line${back ? ' aimr-line--back' : ''}`, weight: back ? 4 : 5, interactive: false, ...(back ? { dashArray: '2 9' } : {}) }))
      bounds.extend(L.latLngBounds(line))
    })
    if (from) add(from.lat, from.lng, pin('', start, true), `Điểm đón ${start}`)
    plan?.order.forEach((key, i) => add(VILLAGE_POSITIONS[key].lat, VILLAGE_POSITIONS[key].lng, pin(String(i + 1), names[key] ?? key, false), `Chặng ${i + 1}: ${names[key] ?? key}`))
    if (bounds.isValid()) leaflet.fitBounds(bounds, { paddingTopLeft: [48, 56], paddingBottomRight: [48, 24], maxZoom: 13, animate: false })
  }, [ready, plan, start, names])

  return <div className="aimr-stage">
    <div ref={frame} className="aimr-map" role="region" aria-label="Bản đồ tuyến đi" />
    {failed && <p className="aimr-fail" role="status">Chưa tải được bản đồ. Thứ tự và thời gian bên cạnh vẫn đúng.</p>}
  </div>
}

export function TourRouteView({ stops, origin, legs }: { stops: TourStop[]; origin?: string; legs: RouteLegs }) {
  const known = Boolean(origin && HANOI_PICKUP_NAMES.includes(origin))
  const [start, setStart] = useState(known ? origin! : DEFAULT_START)
  const [chosen, setChosen] = useState<string[]>(() => stops.filter(stop => !stop.suggested).slice(0, MAX_STOPS).map(stop => stop.key))
  const plan = useMemo(() => planTour(start, chosen, legs), [start, chosen, legs])
  const names = useMemo(() => Object.fromEntries(stops.map(stop => [stop.key, stop.village])), [stops])
  const byKey = new Map(stops.map(stop => [stop.key, stop]))
  const toggle = (key: string) => setChosen(list => list.includes(key) ? list.filter(item => item !== key) : list.length < MAX_STOPS ? [...list, key] : list)
  const times = plan?.order.map(key => byKey.get(key)?.minutes ?? null) ?? []
  const activity = times.length && times.every(value => value !== null) ? times.reduce<number>((sum, value) => sum + value!, 0) : null

  return <div className="aimr">
    <div className="aimr-pick">
      <label className="aimr-from">Điểm đón<select value={start} onChange={event => setStart(event.target.value)}>{HANOI_PICKUP_NAMES.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
      <div className="aimr-chips" role="group" aria-label="Làng trong tuyến">{stops.map(stop => {
        const on = chosen.includes(stop.key)
        return <button key={stop.key} type="button" className="aimr-chip" aria-pressed={on} disabled={!on && chosen.length >= MAX_STOPS} onClick={() => toggle(stop.key)}>{on ? '' : '+ '}{stop.village}</button>
      })}</div>
    </div>
    {origin && !known && <p className="aimr-note">Chưa có đường đi từ {origin}, tuyến đang tính từ {DEFAULT_START}.</p>}
    <div className="aimr-body">
      <TourMap plan={plan} start={start} names={names} />
      <div className="aimr-side">
        {plan ? <>
          <p className="aimr-total"><b>{minutesText(plan.minutes)}</b> trên xe cả đi và về · {km(plan.km)}</p>
          {activity !== null && <p className="aimr-sum">Thêm {minutesText(activity)} làm nghề, cả tour khoảng {minutesText(plan.minutes + activity)}, chưa tính ăn nghỉ.</p>}
          <ol className="aimr-legs">
            <li><b>Đón ở {start}</b></li>
            {plan.order.map((key, i) => {
              const stop = byKey.get(key)!
              return <li key={key}><span className="aimr-drive">{minutesText(plan.legs[i].minutes)} · {km(plan.legs[i].km)}</span>
                <b>{i + 1}. {stop.villageId ? <Link href={`/village/${stop.villageId}`}>{stop.village}</Link> : stop.village}</b>
                {stop.experience && <span><Link href={`/explore/experiences/${encodeURIComponent(stop.experienceId)}`}>{stop.experience}</Link>{stop.minutes ? ` · ${minutesText(stop.minutes)}` : ''}</span>}</li>
            })}
            <li><span className="aimr-drive">{minutesText(plan.legs.at(-1)!.minutes)} · {km(plan.legs.at(-1)!.km)}</span><b>Về {start}</b></li>
          </ol>
          {plan.order.length > 1 && <p className="aimr-note">Đây là thứ tự đi ít thời gian trên xe nhất. Thời gian xe là ước tính, chưa tính tắc đường.</p>}
          <a className="aimr-open" href={googleMapsTour(start, plan.order.map(key => names[key]))} target="_blank" rel="noopener"><Navigation aria-hidden="true" />Mở tuyến trong Google Maps</a>
        </> : <p className="aimr-sum">{chosen.length ? 'Chưa có đường đi cho các làng này.' : 'Chọn ít nhất một làng để xem tuyến.'}</p>}
      </div>
    </div>
  </div>
}

export default function TourRoute({ tour }: { tour: Tour }) {
  const [legs, setLegs] = useState<RouteLegs | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let gone = false
    import('@/lib/explore/village-routes.json')
      .then(module => { if (!gone) setLegs((module.default ?? module) as unknown as RouteLegs) })
      .catch(() => { if (!gone) setFailed(true) })
    return () => { gone = true }
  }, [])
  return <section className="aimr-box" aria-label="Tuyến ghép các làng">
    {legs ? <TourRouteView stops={tour.stops} origin={tour.origin} legs={legs} />
      : <p className="aimr-wait" role="status">{failed ? 'Chưa tải được dữ liệu đường đi.' : 'Đang tính tuyến…'}</p>}
  </section>
}
