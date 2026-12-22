/** One answer for a used email and a used Tax ID: a Guest must not learn from the public registration API which of them the
 * system already knows (jade, 22/12). The exact reason stays in the server log. */
export const CHECK_IDENTITY = 'Check the login email and the Tax ID'
const HIDDEN = new Set(['Email already exists', 'Tax ID already registered'])

export const publicRefusal = (message: string): string => (HIDDEN.has(message) ? CHECK_IDENTITY : message)
