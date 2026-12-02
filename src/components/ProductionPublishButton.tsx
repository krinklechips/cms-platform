'use client'

import React, { useEffect, useState } from 'react'
import { Button, PopupList, useConfig, useDocumentInfo, useFormModified, useFormProcessing, useLocale } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import { useRoomchangWorkspace } from '../lib/roomchang-workspace'

type ReleaseState = { endpoint: string; previewRevision: string | null; productionRevision?: string | null; canPublish: boolean; productionPublished: boolean; releasedAt?: string | null; previewUrl?: string | null }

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
  const roomchang = useRoomchangWorkspace()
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
  }, [enabled, endpoint, modified, processing, info.hasPublishedDoc, info.unpublishedVersionCount, info.lastUpdateTime])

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
  const alreadyLive = Boolean(state?.productionPublished && state.previewRevision && state.productionRevision === state.previewRevision)
  const reason = busy || processing ? 'Wait for the current save or publication to finish.'
    : modified ? 'Publish your changes to preview before publishing to production.'
      : info.uploadStatus === 'uploading' ? 'Wait for the upload to finish.'
        : !state?.canPublish || !state.previewRevision ? 'Publish this language to preview first.'
          : alreadyLive ? 'The saved preview is already live. Publish your draft changes to preview first.' : ''
  const disabled = Boolean(reason)
  const descriptionID = `production-state-${info.collectionSlug}-${info.id}-${locale.code}`
  return <div className="cms-production-actions" role="group" aria-label="Production publishing" title={reason || undefined}>
    <Button type="button" margin={false} size="medium" disabled={disabled} tooltip={reason || 'Publish the saved preview to the public website'}
      extraButtonProps={{ 'aria-describedby': descriptionID }} onClick={() => { void publish('publish') }}
      enableSubMenu={!busy && !processing}
      SubMenuPopupContent={state?.previewUrl || state?.productionPublished ? ({ close }) => <PopupList.ButtonGroup>
        {state.previewUrl && <Button el="anchor" buttonStyle="none" className="popup-button-list__button" margin={false} url={state.previewUrl} newTab>View published preview</Button>}
        {state.productionPublished && <PopupList.Button disabled={busy || modified || processing} onClick={() => { close(); void publish('unpublish') }}>Unpublish from production</PopupList.Button>}
      </PopupList.ButtonGroup> : undefined}
    >Publish to production</Button>
    <span role="status" aria-live="polite" className="cms-production-badge">{busy ? 'Updating…' : state?.productionPublished ? 'Live' : state ? 'Not live' : 'Checking…'}</span>
    <span id={descriptionID} className="cms-sr-only">{reason}</span>
    {error && <span role="alert">{error}</span>}
  </div>
}
