import React from 'react';
import { notFound } from 'next/navigation';
import { resolveViewer } from '../../../../lib/explore/catalog';
import { loadExploreRuntime } from '../../../../lib/explore/seed-repository';
import { providerView } from '../../../../lib/explore/v3-provider';
import { parseSearch } from '../../../../lib/explore/v3-search';
import { currentServerSession } from '../../../../lib/auth/server-session';
import { paymentsEnabled } from '../../../../lib/flags';
import ExploreTracker from '../../ExploreTracker';
import ProviderProfileBody from '../../v3/ProviderProfileBody';
import { pathWithQuery } from '@/app/messages/chat-open';
import '../../v3/explore-v3.css';

export const dynamic = 'force-dynamic';

type Params = Record<string, string | string[] | undefined>;

// UI v3 Đợt 1: DSC122 (Tour Agency) / DSC123 (Guest) = mockup 24 (human decisions 2026-11-18 #4, #5, #9, #10).
// H18b: the markup lives in ProviderProfileBody, shared with the owner's preview (/provider/[providerId]).
export default async function ProviderPage({ params, searchParams }: { params: { id: string }; searchParams: Params }) {
  // H24: catalog and session are read in parallel. Egress round 4: bookings = On hold / Booked ones plus this workshop's
  // (for "Bạn và xưởng này"), one keyed query instead of the whole table. ranking: the cached popularity points that order "Xưởng hợp với".
  const [seed, session] = await Promise.all([loadExploreRuntime({ providerBookings: params.id, ranking: true }), currentServerSession()]);
  const viewer = resolveViewer(seed, session.role === 'Tour_Agency' ? session.agencyId : null, true);
  const isAgency = viewer.kind === 'agency';
  const query = parseSearch(searchParams);
  const now = new Date();
  const view = providerView(seed, params.id, viewer, now, paymentsEnabled(), { date: query.date, guests: query.guests });
  if (!view) notFound();
  // H20 (design 12/12, screen 13): no "Lịch trống" tab or month calendar any more; each experience page keeps "Giá & lịch trống".

  return <ProviderProfileBody view={view} mode={isAgency ? 'agency' : 'guest'} signedIn={session.authenticated} loginNext={pathWithQuery(`/explore/providers/${params.id}`, searchParams)} searchParams={searchParams} tracker={<ExploreTracker demoAgencyId={isAgency ? viewer.agencyId : undefined} />} />;
}
