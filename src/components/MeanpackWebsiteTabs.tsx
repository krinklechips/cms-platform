'use client'

import React, { useEffect, useRef, useState } from 'react'
import { TabsField, useDocumentInfo, usePreferences } from '@payloadcms/ui'
import { useSearchParams } from 'next/navigation'
import type { TabsFieldClientProps } from 'payload'
import { MEANPACK_SECTIONS } from '../lib/meanpack-workspace'

/** Section links choose a native tab through Payload's own preference API. Form fields stay native. */
export function MeanpackWebsiteTabs(props: TabsFieldClientProps) {
  const search = useSearchParams()
  const section = MEANPACK_SECTIONS.find(item => item.key === search.get('meanpackSection'))
  const { preferencesKey } = useDocumentInfo()
  const { getPreference, setPreference } = usePreferences()
  const [result, setResult] = useState<{ key: string; failed?: boolean } | null>(null)
  const key = `${preferencesKey}:${props.path}:${props.indexPath}:${section?.key ?? ''}`
  const latest = useRef(key)
  const pending = useRef(Promise.resolve())

  useEffect(() => {
    latest.current = key
    if (!section || !preferencesKey) return
    let cancelled = false
    pending.current = pending.current.catch(() => {}).then(async () => {
      try {
        const saved = await getPreference<Record<string, unknown>>(preferencesKey) ?? {}
        if (cancelled || latest.current !== key) return
        const fields = saved.fields as Record<string, Record<string, unknown>> | undefined
        const fieldKey = props.path || `tabs-${props.indexPath}`
        await setPreference(preferencesKey, { ...saved, fields: { ...fields,
          [fieldKey]: { ...fields?.[fieldKey], tabIndex: section.tabIndex },
        } })
        if (!cancelled && latest.current === key) setResult({ key })
      } catch {
        if (!cancelled && latest.current === key) setResult({ key, failed: true })
      }
    })
    return () => { cancelled = true }
  }, [section, preferencesKey, key, props.path, props.indexPath, getPreference, setPreference])

  if (section && preferencesKey && result?.key !== key) return <p role="status">Opening {section.label.toLowerCase()}…</p>
  return <>
    {result?.key === key && result.failed && <p role="status">Choose the section below; its shortcut could not be opened.</p>}
    <TabsField {...props} key={key} />
  </>
}
