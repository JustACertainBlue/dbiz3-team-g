import { describe, expect, it } from 'vitest'
import {
  coordinatesForVillage,
  estimateDistanceKm,
  isNoPickupNeeded,
  resolveHanoiPickupLocation,
  resolvePickupInput,
} from '@/lib/ai/pickup-locations'

describe('Hanoi pickup location normalization and village distances', () => {
  it('maps accented, unaccented, and landmark Hanoi areas to pickup coordinates (EXT-02)', () => {
    const accented = resolveHanoiPickupLocation('đón ở Ba Đình')
    const unaccented = resolveHanoiPickupLocation('ba dinh')
    const oldQuarter = resolveHanoiPickupLocation('phố cổ')
    const oldQuarterPlain = resolveHanoiPickupLocation('pho co')

    expect(accented).toBeDefined()
    expect(accented?.address).toBe('Ba Đình')
    expect(unaccented).toEqual(accented)

    expect(oldQuarter).toBeDefined()
    expect(oldQuarter?.address).toBe('Phố cổ')
    expect(oldQuarterPlain).toEqual(oldQuarter)

    expect(resolvePickupInput('ba dinh', true)).toMatchObject({
      kind: 'resolved',
      location: { address: 'Ba Đình' },
    })
    expect(resolvePickupInput('phố cổ', false)).toMatchObject({
      kind: 'resolved',
      location: { address: 'Phố cổ' },
    })
  })

  it('recognizes no-pickup phrases as origin waivers (SOFT-06 / EXT-02)', () => {
    expect(isNoPickupNeeded('không cần đón')).toBe(true)
    expect(isNoPickupNeeded('khong can don')).toBe(true)
    expect(isNoPickupNeeded('đoàn tự túc di chuyển')).toBe(true)

    expect(resolvePickupInput('không cần đón', true)).toMatchObject({ kind: 'waived' })
    expect(resolvePickupInput('không cần đón', false)).toMatchObject({ kind: 'waived' })
  })

  it('flags ambiguous pickup text only when pickup is pending and never mistakes craft villages for districts', () => {
    expect(resolveHanoiPickupLocation('làng Bát Tràng')).toBeUndefined()
    expect(resolvePickupInput('ở khu trung tâm', true)).toMatchObject({ kind: 'ambiguous' })
    expect(resolvePickupInput('ở khu trung tâm', false)).toEqual({ kind: 'none' })
  })

  it('computes distinct non-zero distances from Hanoi pickup points to villages', () => {
    const baDinh = resolveHanoiPickupLocation('Ba Đình')!
    const hoanKiem = resolveHanoiPickupLocation('Phố cổ')!
    const batTrang = coordinatesForVillage('Làng gốm Bát Tràng')
    const vanPhuc = coordinatesForVillage('Làng lụa Vạn Phúc')

    expect(batTrang).toBeDefined()
    expect(vanPhuc).toBeDefined()

    const bdToBatTrang = estimateDistanceKm(baDinh, batTrang!)
    const hkToBatTrang = estimateDistanceKm(hoanKiem, batTrang!)
    const bdToVanPhuc = estimateDistanceKm(baDinh, vanPhuc!)

    expect(bdToBatTrang).toBeGreaterThan(10)
    expect(hkToBatTrang).toBeLessThan(bdToBatTrang)
    expect(bdToVanPhuc).toBeGreaterThan(5)
  })
})
