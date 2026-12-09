// Xưởng H11 (design 08/12): "Tên nghề" is typed when the craft group is "Nghề khác". It is part of the versioned craft
// (provider_profile_versions.craft_name), so a change goes to UBND with the craft group (Khánh Linh 09/12, Q3).

export class CraftNameError extends Error { readonly statusCode = 400 }

export const CRAFT_NAME_MAX = 60
export const CRAFT_NAME_TEXT = { missing: 'Nhập tên nghề', tooLong: `Tên nghề tối đa ${CRAFT_NAME_MAX} ký tự` } as const

/**
 * The craft_name to store, or undefined when the request does not touch the craft (nothing changes). Required (and at most 60) when
 * the craft group is "Other"; any other group clears it. A request that touches neither field never asks an old "Nghề khác" profile
 * for a name.
 */
export function craftNameFor(requestedType: string | undefined, requestedName: string | undefined, currentType: string | undefined, currentName?: string): string | undefined {
  if (requestedType === undefined && requestedName === undefined) return undefined
  const type = requestedType ?? currentType
  if (type !== 'Other') return ''
  const name = (requestedName ?? (requestedType === undefined || requestedType === currentType ? currentName : '') ?? '').trim()
  if (!name) throw new CraftNameError(CRAFT_NAME_TEXT.missing)
  if (name.length > CRAFT_NAME_MAX) throw new CraftNameError(CRAFT_NAME_TEXT.tooLong)
  return name
}
