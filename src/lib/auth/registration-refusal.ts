/** What the public registration API answers instead of "Email already exists" / "Tax ID already registered". It names the field to
 * change (jade, 22/12: only the field with the problem, both only when both have one) but never says that the value is
 * registered. The exact reason stays in the server log. */
export const EMAIL_REFUSED = 'Use another login email'
export const TAX_REFUSED = 'Check the Tax ID'
export const BOTH_REFUSED = 'Use another login email and check the Tax ID'

export function publicRefusal(message: string): string {
  const email = message.includes('Email already exists'), tax = message.includes('Tax ID already registered')
  return email && tax ? BOTH_REFUSED : email ? EMAIL_REFUSED : tax ? TAX_REFUSED : message
}
