'use client'
import React, { createContext, useContext } from 'react'

const Availability = createContext(false)
export const useRegistrationAvailability = () => useContext(Availability)
export default function RegistrationAvailability({ available, children }: { available: boolean; children: React.ReactNode }) {
  return <Availability.Provider value={available}>{children}</Availability.Provider>
}
