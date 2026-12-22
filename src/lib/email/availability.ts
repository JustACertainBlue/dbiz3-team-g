import { emailMode } from './config'

/** For the pages: a real provider, the local test outbox, or nothing. */
export function emailAvailability(): 'real' | 'test' | 'none' {
  const mode = emailMode()
  return mode === null ? 'none' : mode === 'dev-outbox' ? 'test' : 'real'
}
