/**
 * H21 (Entry see build-log, Khánh Linh 13/12): supabase/manual/h21_contacts_apply.sql REMOVES a fake phone_number / business_email
 * key from contact_information when the CSV gives no new value. The three places that show the workshop's contact must then hide
 * that line instead of showing an empty "Điện thoại" / "Email":
 *   - "Thông tin & liên hệ" of the workshop page and of the experience detail (view.info),
 *   - the owner card of the experience detail (view.owner.phone, "Điện thoại …"),
 *   - the owner card of the workshop page (view.owner.phone / view.owner.email).
 * This test pins behaviour that already exists on main (it was green the first time it ran); it guards the data change.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { loadExperienceSlots, loadExploreRuntime } from '@/lib/explore/seed-repository'
import { detailView } from '@/lib/explore/v3-detail'
import { providerView } from '@/lib/explore/v3-provider'
import type { ExploreSeed } from '@/lib/explore/catalog'

const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const agency = { kind: 'agency', agencyId: '__test__' } as const
const guest = { kind: 'guest' } as const
const NOW = new Date('2026-12-13T03:00:00Z')

/** The published version of the experience's workshop, with contact_information replaced by `contact`. */
function withContact(seed: ExploreSeed, contact: Record<string, string>) {
  const providerId = seed.experiences.find(row => row.experience_id === EXPERIENCE)!.provider_id
  const provider = seed.provider_profiles.find(row => row.provider_id === providerId)!
  const version = seed.provider_profile_versions.find(row => row.provider_id === providerId && row.version_no === provider.published_version_no)!
  version.contact_information = JSON.stringify(contact)
  return providerId
}
const labels = (rows: Array<{ label: string }>) => rows.map(row => row.label)

describe('H21 | a removed phone / e-mail key hides its line on the three contact places', () => {
  beforeEach(() => demoRepository().reset())

  const cases: Array<[string, Record<string, string>, { phone: boolean; email: boolean }]> = [
    ['no phone_number key', { contact_person_name: 'Nghệ nhân thử', business_email: 'xuong@example.test' }, { phone: false, email: true }],
    ['no business_email key', { contact_person_name: 'Nghệ nhân thử', phone_number: '+84912000001' }, { phone: true, email: false }],
    ['neither key', { contact_person_name: 'Nghệ nhân thử' }, { phone: false, email: false }],
  ]

  for (const [name, contact, shown] of cases) {
    it(`${name}: experience detail (info + owner card) for an agency`, async () => {
      const seed = await loadExploreRuntime()
      withContact(seed, contact)
      const view = detailView(seed, EXPERIENCE, agency as never, { date: '', guests: null }, await loadExperienceSlots(), true)!
      expect(labels(view.info).includes('Điện thoại')).toBe(shown.phone)
      expect(labels(view.info).includes('Email')).toBe(shown.email)
      expect(view.info.every(row => row.label === 'Xưởng tổ chức' || row.value || row.locked)).toBe(true)
      expect(view.owner.phone).toBe(shown.phone ? contact.phone_number : null)
    })

    it(`${name}: experience detail for a guest shows no locked line for a missing key`, async () => {
      const seed = await loadExploreRuntime()
      withContact(seed, contact)
      const view = detailView(seed, EXPERIENCE, guest as never, { date: '', guests: null }, await loadExperienceSlots(), true)!
      expect(labels(view.info).includes('Điện thoại')).toBe(shown.phone)
      expect(labels(view.info).includes('Email')).toBe(shown.email)
      expect(view.owner.phone).toBeNull()
    })

    it(`${name}: workshop page (info + owner card) for an agency`, async () => {
      const seed = await loadExploreRuntime()
      const providerId = withContact(seed, contact)
      const view = providerView(seed, providerId, agency as never, NOW, true)!
      expect(labels(view.info).includes('Điện thoại')).toBe(shown.phone)
      expect(labels(view.info).includes('Email')).toBe(shown.email)
      expect(view.info.every(row => row.value)).toBe(true)
      expect(view.owner.phone).toBe(shown.phone ? contact.phone_number : null)
      expect(view.owner.email).toBe(shown.email ? contact.business_email : null)
    })
  }
})
