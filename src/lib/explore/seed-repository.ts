import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'csv-parse/sync';
import type { CsvRow, ExploreSeed } from './catalog';
import { demoRepository } from '../db/application-store';
import { cachedRows } from '../db/read-cache';

const tables = [
  'experiences', 'provider_profiles', 'provider_profile_versions', 'villages',
  'user_accounts', 'agency_profiles', 'agency_preference_profiles',
  'profile_media', 'stored_files', 'provider_operating_hours', 'bookings',
  'experience_discount_rules', 'provider_version_media', 'ranking_parameter_versions', 'explore_interactions', 'explore_sessions'
] as const;

export function loadExploreSeed(root = process.cwd()): ExploreSeed {
  const result: Partial<ExploreSeed> = {};
  for (const table of tables) {
    const csv = readFileSync(join(root, 'data', 'seed', `${table}.csv`), 'utf8');
    result[table] = parse(csv, { columns: true, skip_empty_lines: true, bom: true }) as CsvRow[];
  }
  return result as ExploreSeed;
}

// Egress audit: pages used to snapshot 16 tables (including the unbounded explore_sessions / explore_interactions and
// every password hash) on each render. Round 4 (Supabase Query Performance 19/12: bookings, experiences, explore_sessions
// and explore_interactions were read whole thousands of times):
//  - catalog tables, agencies, preference weights and the account names come from the in-process cache (read-cache.ts,
//    5 min; a write by this process drops the table at once, Render runs one instance);
//  - bookings are read fresh but narrow: the On hold / Booked rows (the only ones availability looks at), plus, on a workshop
//    page, that workshop's rows of any status ("Bạn và xưởng này"); light columns only (no conditions_snapshot / agreed_conditions);
//  - Explore sessions: only the request's own session and its interactions; popularity is summed in SQL (explore_quality).
export const CATALOG_TABLES = ['experiences', 'provider_profiles', 'provider_profile_versions', 'villages', 'profile_media', 'stored_files',
  'provider_operating_hours', 'experience_discount_rules', 'provider_version_media', 'ranking_parameter_versions',
  'agency_profiles', 'agency_preference_profiles'] as const;
const ACCOUNT_COLUMNS = ['user_id', 'role_code', 'account_status', 'full_name'] as const;
/** Every bookings column a page snapshot uses (availability, hold banner, "đã đặt cùng xưởng"); never the policy texts. */
export const SNAPSHOT_BOOKING_COLUMNS = ['booking_id', 'agency_id', 'provider_id', 'experience_id', 'status', 'start_at', 'end_at',
  'group_size', 'hold_expires_at', 'paid_reported_at', 'created_at', 'updated_at'] as const;
const BLOCKING_STATUSES = ['On hold', 'Booked'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rows of a catalog table through the in-process cache (read-cache.ts); a write by this process drops it. */
export async function catalogRows(name: typeof CATALOG_TABLES[number]): Promise<CsvRow[]> {
  return (await cachedRows(name, () => demoRepository().all(name))) as unknown as CsvRow[];
}

export interface ExploreLoadOptions {
  /** The request's Explore session (cookie value): its row and its interactions are loaded; no other session is. */
  exploreSession?: string;
  /** Also load this workshop's bookings of every status (workshop page "Bạn và xưởng này": the viewer's own bookings with it).
   *  Known from the URL, so it adds no round trip after the login (H24). */
  providerBookings?: string;
  /** false: the caller has its own bookings rows and needs only the catalog (no bookings read at all). */
  bookings?: false;
  /** The Explore ranking will run (demoRuntime): also load the popularity points summed in SQL (explore_quality). */
  ranking?: boolean;
  /** /explore personal feed: also load the bookings (any status) and quote requests of the agency that owns the Explore session,
   *  by key. The owner comes from the session row, so nothing waits for the login (H24); the page still keeps only the rows of
   *  the agency that is signed in. */
  history?: boolean;
}

export async function loadExploreRuntime(options: ExploreLoadOptions = {}): Promise<ExploreSeed> {
  const repository = demoRepository();
  const columns = SNAPSHOT_BOOKING_COLUMNS;
  const session = options.exploreSession && UUID.test(options.exploreSession) ? options.exploreSession : '';
  const sessionRow = session ? repository.where('explore_sessions', { session_id: session }) : Promise.resolve([]);
  const agency = options.history ? sessionRow.then(rows => rows[0]?.agency_id || null) : Promise.resolve(null);
  const quotes = async () => {
    const agencyId = await agency;
    return agencyId ? repository.select('quote_requests', { where: { agency_id: agencyId }, columns: ['quote_request_id', 'agency_id', 'experience_id', 'created_at'] }) : [];
  };
  const bookings = async () => {
    if (options.bookings === false) return [];
    const providerId = options.providerBookings && UUID.test(options.providerBookings) ? options.providerBookings : '';
    const agencyId = await agency;
    // One query: (status On hold / Booked) OR (provider_id = the workshop of the page) OR (the agency's own, for its personal feed).
    const own: Array<Record<string, string>> = [...(providerId ? [{ provider_id: providerId }] : []), ...(agencyId ? [{ agency_id: agencyId }] : [])];
    return repository.select('bookings', { where: own.length ? [{ status: BLOCKING_STATUSES }, ...own] : { status: BLOCKING_STATUSES }, columns });
  };
  const [catalog, live, quality, explore_sessions, explore_interactions, accounts, quote_requests] = await Promise.all([
    Promise.all(CATALOG_TABLES.map(async name => [name, await catalogRows(name)] as const)).then(Object.fromEntries),
    bookings(),
    // Cached under the table it is summed from, so a new interaction written by this process drops it.
    options.ranking ? cachedRows('explore_interactions', () => repository.exploreQuality()) : Promise.resolve(undefined),
    sessionRow,
    session ? repository.where('explore_interactions', { session_id: session }) : Promise.resolve([]),
    // Cached under user_accounts: only these four columns, never password hashes.
    cachedRows('user_accounts', () => repository.project('user_accounts', ACCOUNT_COLUMNS)),
    options.history ? quotes() : Promise.resolve(undefined),
  ]);
  return { ...catalog, bookings: live, explore_quality: quality, explore_sessions, explore_interactions, user_accounts: accounts, ...(quote_requests ? { quote_requests } : {}) } as unknown as ExploreSeed;
}

/**
 * experience_slots (migration 20261118120000_hab_ui_v3_content.sql, UI v3 Đợt 1). Until the migration is applied the
 * table does not exist (live store: "Unknown persisted table"; JSON fixtures: no such table), so an empty list is
 * returned and the slot table on the detail page shows its empty state.
 */
export async function loadExperienceSlots(): Promise<CsvRow[]> {
  try { return (await cachedRows('experience_slots', () => demoRepository().all('experience_slots'))) as unknown as CsvRow[] } catch { return [] }
}

/**
 * The two tables the workshop calendar reads (monthCalendar / defaultCalendarDay), scoped to one provider. Screen 30 (owner
 * preview of the agency's calendar) uses this instead of reading every provider's bookings and opening hours.
 */
export async function loadProviderCalendarSeed(providerId: string): Promise<Required<Pick<ExploreSeed, 'provider_operating_hours' | 'bookings'>>> {
  const repository = demoRepository();
  const [provider_operating_hours, bookings] = await Promise.all([
    repository.where('provider_operating_hours', { provider_id: providerId }),
    repository.where('bookings', { provider_id: providerId }),
  ]);
  return { provider_operating_hours, bookings } as unknown as Required<Pick<ExploreSeed, 'provider_operating_hours' | 'bookings'>>;
}
