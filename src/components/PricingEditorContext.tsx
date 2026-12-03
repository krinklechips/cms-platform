'use client'

import { createContext, useContext, useEffect } from 'react'

type PricingEditorScope = {
  setModified: (modified: boolean) => void
  textSection?: string
}

export const PricingEditorContext = createContext<PricingEditorScope | null>(null)

export const usePricingTextSection = () => useContext(PricingEditorContext)?.textSection

export function usePricingEditorModified(modified: boolean) {
  const report = useContext(PricingEditorContext)?.setModified
  useEffect(() => { report?.(modified) }, [modified, report])
}
