'use client'

import React, { useEffect, useState } from 'react'
import { Button, useConfig, useDocumentInfo, useFormModified, useFormProcessing, useLocale } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'

type ReleaseState = { endpoint: string; previewRevision: string | null; canPublish: boolean; productionPublished: boolean; releasedAt?: string | null; previewUrl?: string | null }

/** Native Payload remains the preview editor; production always promotes its saved public revision. */
export const ProductionPublishButton = () => {
  const info = useDocumentInfo()
  const { config } = useConfig()
  const locale = useLocale()
  const modified = useFormModified()
  const processing = useFormProcessing()
  const [loaded, setState] = useState<ReleaseState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const roomchang = typeof window !== 'undefined' && (window.location.hostname === 'roomchang.serviettelab.com' || window.location.hostname === 'roomchang.localhost')
  const enabled = roomchang && Boolean(info.id && info.hasPublishPermission) && info.collectionSlug !== 'meanpack-websites'
  const endpoint = formatAdminURL({ apiRoute: config.routes.api,
    path: `/production-publishing/${encodeURIComponent(info.collectionSlug ?? '')}/${encodeURIComponent(String(info.id))}?locale=${encodeURIComponent(String(locale.code))}` })

  const state = loaded?.endpoint === endpoint ? loaded : null

  useEffect(() => {
    if (!enabled || modified || processing) return
    const controller = new AbortController()
    fetch(endpoint, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal }).then(async response => {
      if (!response.ok) throw Error('Production status unavailable. Reload and try again.')
      const result = await response.json()
      if (!controller.signal.aborted) { setState({ ...result, endpoint }); setError('') }
    }).catch(error => { if (!controller.signal.aborted) setError(error.message) })
    return () => controller.abort()
  }, [enabled, endpoint, modified, processing, info.hasPublishedDoc, info.unpublishedVersionCount])

  if (!enabled) return null
  const publish = async (action: 'publish' | 'unpublish') => {
    if (!state || modified || processing || busy) return
    setBusy(true); setError('')
    try {
      const response = await fetch(endpoint, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, expectedRevision: state.previewRevision }) })
      const result = await response.json()
      if (!response.ok) throw Error(result.errors?.[0]?.message || 'Production publication failed.')
      setState({ ...result, endpoint })
    } catch (error) {
      setState(null)
      setError(error instanceof Error ? error.message : 'Production publication failed. Reload and retry.')
    } finally { setBusy(false) }
  }
  const disabled = busy || processing || modified || !state?.canPublish || !state.previewRevision || info.uploadStatus === 'uploading'
  return <div className="cms-production-actions" role="group" aria-label="Production publishing">
    <span role="status">{busy ? 'Updating production…' : state?.productionPublished ? 'Production: published' : state ? 'Production: not published' : 'Production status pending'}</span>
    {state?.previewUrl && <a href={state.previewUrl} target="_blank" rel="noreferrer">View published preview</a>}
    <Button type="button" margin={false} size="medium" disabled={disabled} onClick={() => { void publish('publish') }}>Publish to production</Button>
    {state?.productionPublished && <details><summary>Remove from production</summary>
      <p>Removes this language from the public website. Preview and saved drafts stay available.</p>
      <Button type="button" margin={false} buttonStyle="secondary" disabled={busy || modified || processing} onClick={() => { void publish('unpublish') }}>Unpublish from production</Button>
    </details>}
    <small>Publishes the saved preview for this language, including shared images. Draft changes stay private.</small>
    {error && <span role="alert">{error}</span>}
  </div>
}
