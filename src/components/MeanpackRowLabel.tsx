'use client'

import React from 'react'
import { useRowLabel } from '@payloadcms/ui'

export function MeanpackRowLabel() {
  const { data, rowNumber } = useRowLabel<Record<string, unknown>>()
  const label = [data?.name, data?.title, data?.slug].find(value => typeof value === 'string' && value.trim())
  return <span>{typeof label === 'string' ? label : `Item ${(rowNumber ?? 0) + 1}`}</span>
}
