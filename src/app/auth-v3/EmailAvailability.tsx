'use client'
// Whether the server can send email, read once in a server layout and shared with the client pages under it.
import React, { createContext, useContext } from 'react'

export type EmailAvailability = 'real' | 'test' | 'none'
const Context = createContext<EmailAvailability>('real')
export const useEmailAvailability = () => useContext(Context)
export default function EmailAvailabilityProvider({ value, children }: { value: EmailAvailability; children: React.ReactNode }) {
  return <Context.Provider value={value}>{children}</Context.Provider>
}
