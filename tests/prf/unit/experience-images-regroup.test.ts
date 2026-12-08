/**
 * Xưởng H3 (design 07/12): a kept photo can change group ({ file_id, category }). BR-015 still holds: every group keeps one photo.
 * The order of the list is the saved display_order ("Ảnh chính" = first). Written before the change.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { updateExperience } from '@/lib/prf/experience-service'
import { providerSession, SEED_IDS } from '../helpers/mockSession'

const owner = providerSession(SEED_IDS.provider1Verified, SEED_IDS.provider1VerifiedUserId)
const EXP = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const F = { Activity: '6f899cb2-eead-50bc-9dd9-aa96fc36b82b', Space: 'bdfab530-2097-5dbd-ad6d-13fca233286c', Product: '6698a1ac-581c-5b1b-9995-79b8c940618c' }
const upload = (category: string) => ({ url: `upload://t/${category}.jpg`, file_name: `${category}.jpg`, category, media_type: 'image/jpeg', file_size_bytes: 2_000_000, width_px: 1920, height_px: 1080 })
const media = () => demoRepository().all('profile_media').filter(row => row.experience_id === EXP).sort((a, b) => Number(a.display_order) - Number(b.display_order))

describe('H3 | regroup and reorder kept photos', () => {
  beforeEach(() => demoRepository().reset())

  it('a kept photo moves to the group given with its file_id when every group still has a photo', async () => {
    await updateExperience(EXP, owner, { images: [{ file_id: F.Activity }, { file_id: F.Space }, { file_id: F.Product }, upload('Space')] } as never)
    await updateExperience(EXP, owner, { images: [{ file_id: F.Activity }, { file_id: F.Space, category: 'Product' }, { file_id: F.Product }, upload('Space')] } as never)
    const rows = media()
    expect(rows.find(row => row.file_id === F.Space)!.category).toBe('Product')
  })

  it('refuses a regroup that leaves a group empty (BR-015) and changes nothing', async () => {
    await expect(updateExperience(EXP, owner, { images: [{ file_id: F.Activity }, { file_id: F.Space, category: 'Activity' }, { file_id: F.Product }] } as never)).rejects.toThrow(/Space/)
    expect(media().find(row => row.file_id === F.Space)!.category).toBe('Space')
  })

  it('refuses an unknown group', async () => {
    await expect(updateExperience(EXP, owner, { images: [{ file_id: F.Activity }, { file_id: F.Space, category: 'Banner' }, { file_id: F.Product }] } as never)).rejects.toThrow()
  })

  it('a kept photo without category keeps its stored group (the old payload still works)', async () => {
    await updateExperience(EXP, owner, { images: [{ file_id: F.Product }, { file_id: F.Activity }, { file_id: F.Space }] } as never)
    expect(media().map(row => row.file_id)).toEqual([F.Product, F.Activity, F.Space])
    expect(media().map(row => row.category)).toEqual(['Product', 'Activity', 'Space'])
  })
})
