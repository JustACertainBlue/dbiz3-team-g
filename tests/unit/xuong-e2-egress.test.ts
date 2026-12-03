/**
 * Xưởng E2: saving slots reads experience_slots, provider_operating_hours and bookings by key (one Experience / one Provider),
 * never the whole table (docs/build/drafts/egress-audit.md: Supabase "Shared Pooler Egress"). Rows are counted on the fixture store.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { createExperience, updateExperience, getExperienceById } from '@/lib/prf/experience-service'
import { countingStore } from '../helpers/counting-store'

const image = (category: string, name: string) => ({ url: `https://img.test/${name}.jpg`, category, media_type: 'image/jpeg', file_size_bytes: 1_000_000, width_px: 1920, height_px: 1080 })
const input = (extra: Record<string, unknown> = {}) => ({
  name: 'Ca giờ egress', description: 'Trải nghiệm kiểm thử lượng đọc khi lưu ca giờ.', category: 'Workshop/Hands-on', duration_minutes: 120,
  price_per_person: 250000, max_participants: 10, notice_period_hours: 24, images: [image('Activity', 'a'), image('Space', 's'), image('Product', 'p')], slots: [{ start: '09:00' }], ...extra,
}) as never
const SLOT_TABLES = ['experience_slots', 'provider_operating_hours', 'bookings']

describe('egress | slot saves are keyed reads', () => {
  beforeEach(() => json().reset())
  it('create, edit (add / delete / duration) and the experience page data scan none of the slot tables', async () => {
    const { store, meter } = countingStore()
    await withApplicationStore(store, async () => {
      const { experience_id } = await createExperience(DEMO_IDENTITIES.provider, input())
      await updateExperience(experience_id, DEMO_IDENTITIES.provider, { slots: [{ start: '09:00' }, { start: '13:00' }] } as never)
      await updateExperience(experience_id, DEMO_IDENTITIES.provider, { slots: [{ start: '13:00' }] } as never)
      await updateExperience(experience_id, DEMO_IDENTITIES.provider, { duration_minutes: 60 } as never)
      await getExperienceById(experience_id)
    })
    for (const table of SLOT_TABLES) expect(meter.scans[table] ?? 0, table).toBe(0)
  })
  it('an edit that does not touch slots or duration reads no slot table at all', async () => {
    const { experience_id } = await createExperience(DEMO_IDENTITIES.provider, input())
    const { store, meter } = countingStore()
    await withApplicationStore(store, () => updateExperience(experience_id, DEMO_IDENTITIES.provider, { description: 'Mô tả mới đủ dài để hợp lệ.' } as never))
    for (const table of ['experience_slots', 'provider_operating_hours']) expect(meter.byTable[table] ?? 0, table).toBe(0)
  })
})
