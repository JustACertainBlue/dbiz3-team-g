// Cross-team test 20/12, sheet of Trúc Linh: PQ-08 (workshop revision reviewed by UBND).
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { getProviderProfile, reviewProvider, updateProviderProfile } from '@/lib/prf/provider-service'
import { providerSession, ubndSession, SEED_IDS } from '../prf/helpers/mockSession'
import { profileChanges } from '@/app/admin/_v3/profile-format'

const BAT_TRANG = SEED_IDS.provider1Verified
const owner = providerSession(BAT_TRANG, SEED_IDS.provider1VerifiedUserId)
const ubnd = ubndSession(SEED_IDS.village1)
const v1 = () => demoRepository().all('provider_profile_versions').find(row => row.provider_id === BAT_TRANG && row.version_no === '1')!
const save = (registration: string) => updateProviderProfile(BAT_TRANG, owner, {
  business_name: v1().business_name, craft_type: v1().craft_type, business_registration: registration,
  location_address: v1().location_address, general_description: v1().description,
})

describe('PQ-08: the workshop sees the UBND comment where it edits its profile', () => {
  beforeEach(() => demoRepository().reset())
  it('the owner profile (read by the edit page) carries the comment while the revision needs changes, and not after a new save', async () => {
    await save('0109999999')
    await reviewProvider(BAT_TRANG, ubnd, 'Request Revision', 'Số đăng ký không khớp giấy phép, gửi lại số cũ.')
    const profile = await getProviderProfile(BAT_TRANG, owner)
    expect(profile?.verification_status).toBe('Revision Required')
    expect(profile?.revision_comments).toBe('Số đăng ký không khớp giấy phép, gửi lại số cũ.')
    await save(v1().business_registration_number)
    expect((await getProviderProfile(BAT_TRANG, owner))?.revision_comments).toBeUndefined()
  })
  it('the edit page shows it', async () => {
    const { readFileSync } = await import('node:fs')
    const page = readFileSync('src/app/provider/[providerId]/edit/page.tsx', 'utf8')
    expect(page).toMatch(/UBND yêu cầu bổ sung/)
    expect(page).toMatch(/revision_comments/)
  })
})

describe('PQ-08: UBND sees which fields the revision changes, as the Department does for a company', () => {
  it('lists the rows whose value differs from the published version', () => {
    const published: Array<[string, string]> = [['Mã đăng ký kinh doanh', '0101'], ['Làng nghề', 'Bát Tràng'], ['Mô tả', 'a']]
    const current: Array<[string, string]> = [['Mã đăng ký kinh doanh', '0109'], ['Làng nghề', 'Bát Tràng'], ['Mô tả', 'a']]
    expect(profileChanges(published, current)).toEqual(new Map([['Mã đăng ký kinh doanh', '0101']]))
    expect(profileChanges(undefined, current).size).toBe(0)
  })
  it('the UBND detail page marks the old and the new value', async () => {
    const { readFileSync } = await import('node:fs')
    const page = readFileSync('src/app/admin/providers/[id]/page.tsx', 'utf8')
    expect(page).toMatch(/profileChanges\(/)
    expect(page).toMatch(/av3-old/)
  })
})
