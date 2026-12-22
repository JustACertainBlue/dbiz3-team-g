'use client'
import React, { createContext, useContext } from 'react'

export type RegistrationEmail = 'real' | 'test' | 'none'
const Availability = createContext<RegistrationEmail>('none')
export const useRegistrationAvailability = () => useContext(Availability)
export default function RegistrationAvailability({ value, children }: { value: RegistrationEmail; children: React.ReactNode }) {
  return <Availability.Provider value={value}>{children}</Availability.Provider>
}
