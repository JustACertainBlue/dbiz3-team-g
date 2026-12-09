function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function isOriginGroundedInUserText(origin: string, userText: string): boolean {
  const needle = normalize(origin)
  if (!needle) return false
  return normalize(userText).includes(needle)
}

const COUNTRIES = new Set([
  'y', 'italia', 'italy', 'phap', 'france', 'duc', 'germany', 'nhat', 'nhat ban', 'japan',
  'han', 'han quoc', 'korea', 'south korea', 'my', 'hoa ky', 'usa', 'united states', 'anh',
  'vuong quoc anh', 'uk', 'united kingdom', 'england', 'uc', 'australia', 'trung quoc', 'china',
  'an do', 'india', 'thai lan', 'thailand', 'tay ban nha', 'spain', 'canada', 'nga', 'russia',
  'singapore', 'malaysia', 'indonesia', 'philippines', 'dai loan', 'taiwan', 'ha lan', 'netherlands',
  'bi', 'belgium', 'thuy si', 'switzerland', 'thuy dien', 'sweden', 'dan mach', 'denmark', 'na uy',
  'norway', 'bo dao nha', 'portugal', 'ao', 'austria', 'new zealand', 'brazil', 'mexico', 'lao',
  'campuchia', 'cambodia', 'myanmar',
])

/** True when the text names a country or nationality rather than a place in Hanoi. */
export function isNationalityOrigin(origin: string): boolean {
  const key = normalize(origin).replace(/^(?:nuoc|quoc gia)\s+/, '')
  return COUNTRIES.has(key)
}

export function isUsableOrigin(origin: string, userText: string): boolean {
  return isOriginGroundedInUserText(origin, userText) && !isNationalityOrigin(origin)
}
