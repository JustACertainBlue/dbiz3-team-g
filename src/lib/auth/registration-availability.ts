import { emailMode } from '../email/config'

/** A configured provider, or the local outbox outside production. */
export function registrationEmailAvailable(): boolean {
  return emailMode() !== null
}
