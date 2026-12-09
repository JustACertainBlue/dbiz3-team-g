// Whole numbers in the Experience form (design 07/12): the box shows "200.000", the server gets 200000.
export const formatThousands = (value: number | string): string => {
  const n = typeof value === 'number' ? value : parseWholeNumber(value)
  return Number.isFinite(n) && n > 0 ? String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''
}

/** Keeps the digits only ("200.000", "2a0b0.000 ₫" → 200000); nothing left → 0. */
export const parseWholeNumber = (text: string): number => {
  const digits = text.replace(/\D/g, '')
  return digits ? Number(digits) : 0
}
