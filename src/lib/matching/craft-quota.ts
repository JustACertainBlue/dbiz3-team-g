export function allocateCraftQuotas(craftCount: number, total = 5): number[] {
  if (!Number.isInteger(craftCount) || craftCount <= 0 || !Number.isInteger(total) || total <= 0) return []
  const perCraft = Math.floor(total / craftCount)
  const remainder = total % craftCount
  return Array.from({ length: craftCount }, (_, index) => perCraft + (index < remainder ? 1 : 0))
}
