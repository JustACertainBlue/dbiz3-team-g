import React from 'react'
import { emailAvailability } from '@/lib/email/availability'
import EmailAvailabilityProvider from '../auth-v3/EmailAvailability'

export const dynamic = 'force-dynamic' // the email settings are read when the page is served, not when it is built

export default function ForgotPasswordLayout({ children }: { children: React.ReactNode }) {
  return <EmailAvailabilityProvider value={emailAvailability()}>{children}</EmailAvailabilityProvider>
}
