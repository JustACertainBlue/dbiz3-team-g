import { revalidatePath } from 'next/cache'

/**
 * H18: drop the Next.js page cache of these paths after a write. Outside a request (unit tests calling a route handler
 * directly) Next throws; the save must not fail because of that, so the error is swallowed.
 */
export function revalidatePaths(paths: string[]): void {
  for (const path of paths) {
    try { revalidatePath(path) } catch { /* no Next.js request context */ }
  }
}
