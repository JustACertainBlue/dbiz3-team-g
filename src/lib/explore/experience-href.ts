const EXPERIENCE_PATH = /^\/explore\/experiences\/([0-9a-f-]{36})\/?$/i

/** The experience a link of this site opens, or null for any other link. */
export function experienceIdFromHref(href: string, origin: string): string | null {
  try {
    const url = new URL(href, origin)
    return url.origin === origin ? EXPERIENCE_PATH.exec(url.pathname)?.[1] ?? null : null
  } catch { return null }
}
