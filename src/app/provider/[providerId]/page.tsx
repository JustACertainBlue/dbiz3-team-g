// Screen 30 (PRF127 + entry to PRF128): "Hồ sơ xưởng của tôi". Mockup hab-mockup-v3/png/30: the owner sees the same page as
// screen 24 plus an edit button and links to their own experience pages (H20: no "Lịch trống", as on 24).
// Anyone else (UBND review panel), and a profile that is not published yet, get the previous page unchanged.
// H18b: the markup is ProviderProfileBody in mode "preview", the same body as /explore/providers/[id].
import React from 'react'
import { currentServerSession } from '@/lib/auth/server-session'
import { paymentsEnabled } from '@/lib/flags'
import { loadExploreRuntime } from '@/lib/explore/seed-repository'
import { pendingRevision, providerView } from '@/lib/explore/v3-provider'
import ProviderProfileBody from '@/app/explore/v3/ProviderProfileBody'
import LegacyProviderProfile from './LegacyProviderProfile'
import '@/app/explore/v3/explore-v3.css'
import '../v3/provider-v3.css'

export const dynamic = 'force-dynamic'

export default async function ProviderProfilePage({ params }: { params: { providerId: string } }) {
  const session = await currentServerSession()
  const owner = session.authenticated && session.role === 'Local_Provider' && session.providerId === params.providerId
  // ranking: the popularity points that order "Xưởng hợp với", so the owner sees the same tags as the public page.
  const seed = owner ? await loadExploreRuntime({ ranking: true }) : null
  // An agency-shaped viewer makes the view show the group prices and contact lines; nothing is looked up for the placeholder id.
  const view = seed ? providerView(seed, params.providerId, { kind: 'agency', agencyId: '__provider-owner__' }, new Date(), paymentsEnabled()) : null
  if (!view) return <LegacyProviderProfile params={params} />

  const id = params.providerId
  const waiting = pendingRevision(seed!, id) // H18 B2: a later version waits for UBND while this page shows the published one

  return <ProviderProfileBody view={view} mode="preview" pending={waiting} />
}
