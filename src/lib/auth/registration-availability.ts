/** The only currently supported adapter is an explicitly enabled local outbox, never PROD email. */
export function registrationEmailAvailable(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.HAB_EMAIL_MODE === 'dev-outbox'
}
