'use client'

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, ConfirmationModal, PopupList, useConfig, useDocumentInfo, useFormModified, useFormProcessing, useLocale, useModal } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import { publishingState } from '../lib/publishing-state'
import { useRoomchangWorkspace } from '../lib/roomchang-workspace'

type ReleaseStatus = { previewRevision: string | null; productionRevision?: string | null; canPublish: boolean; productionPublished: boolean; releasedAt?: string | null; cannotPublishReason?: string }
type ReleaseState = ReleaseStatus & { endpoint: string }
type PublishIntent = { endpoint: string; documentID: string; locale: string; revision: string; label: string; modalSlug: string }

const unavailableStatus = 'Could not check production status. Try again.'

async function readReleaseStatus(response: Response, fallback: string): Promise<ReleaseStatus> {
  if (response.status === 401 || response.redirected) throw new Error('Sign in to the CMS again, then retry.')
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    const message = result?.errors?.[0]?.message
    if (typeof message === 'string' && message !== 'An unknown error occurred.') throw new Error(message)
    if (response.status === 403) throw new Error('The CMS denied this publishing request. Check your workspace access.')
    throw new Error(fallback)
  }
  if (typeof result?.canPublish !== 'boolean' || typeof result.productionPublished !== 'boolean'
    || (result.previewRevision !== null && typeof result.previewRevision !== 'string')
    || (result.cannotPublishReason !== undefined && (typeof result.cannotPublishReason !== 'string' || result.cannotPublishReason.length > 200))) throw new Error(fallback)
  return result
}

/** Context changes unmount pending confirmation, preventing publication of a previous document/language. */
export const ProductionPublishButton = () => {
  const { collectionSlug, id } = useDocumentInfo()
  const locale = useLocale()
  return <ScopedProductionPublishButton key={`${collectionSlug}:${id}:${locale.code}`} />
}

/** Native Payload remains the sandbox editor; production promotes only its confirmed saved public revision. */
const ScopedProductionPublishButton = () => {
  const info = useDocumentInfo()
  const { config } = useConfig()
  const locale = useLocale()
  const modified = useFormModified()
  const processing = useFormProcessing()
  const [loaded, setState] = useState<ReleaseState | null>(null)
  const [activeAction, setActiveAction] = useState<'publish' | 'unpublish' | null>(null)
  const busy = activeAction !== null
  const [error, setError] = useState('')
  const [statusCheck, setStatusCheck] = useState(0)
  const [pending, setPending] = useState<PublishIntent | null>(null)
  const currentIntent = useRef<PublishIntent | null>(null)
  const alive = useRef(true)
  const guard = useRef({ enabled: false, modified, processing, busy, uploading: false, endpoint: '' })
  const { openModal, closeModal } = useModal()
  const roomchang = useRoomchangWorkspace()
  const enabled = roomchang && Boolean(info.id && info.hasPublishPermission) && info.collectionSlug !== 'meanpack-websites'
  const endpoint = formatAdminURL({ apiRoute: config.routes.api,
    path: `/production-publishing/${encodeURIComponent(info.collectionSlug ?? '')}/${encodeURIComponent(String(info.id))}?locale=${encodeURIComponent(String(locale.code))}` })

  const state = loaded?.endpoint === endpoint ? loaded : null
  const ready = enabled && state !== null
  const modalSlug = `production-publish-${info.collectionSlug}-${info.id}-${locale.code}`

  useLayoutEffect(() => {
    guard.current = { enabled: ready, modified, processing, busy, uploading: info.uploadStatus === 'uploading', endpoint }
    if (!ready || modified || processing || info.uploadStatus === 'uploading') {
      currentIntent.current = null
      if (pending) closeModal(pending.modalSlug)
    }
  }, [ready, modified, processing, busy, info.uploadStatus, endpoint, pending, closeModal])
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      currentIntent.current = null
      closeModal(modalSlug)
    }
  }, [modalSlug, closeModal])

  useEffect(() => {
    if (!enabled || modified || processing) return
    const controller = new AbortController()
    fetch(endpoint, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal })
      .then(response => readReleaseStatus(response, unavailableStatus))
      .then(result => {
        if (!controller.signal.aborted) { setState({ ...result, endpoint }); setError('') }
      }).catch(error => {
        if (!controller.signal.aborted) {
          setState(null)
          setError(error instanceof Error && !(error instanceof TypeError) ? error.message : unavailableStatus)
        }
      })
    return () => controller.abort()
  }, [enabled, endpoint, modified, processing, info.hasPublishedDoc, info.unpublishedVersionCount, info.lastUpdateTime, statusCheck])

  if (!enabled) return null
  const publish = async (action: 'publish' | 'unpublish', intent?: PublishIntent) => {
    const current = guard.current
    if (!alive.current || !current.enabled || current.modified || current.processing || current.busy || current.uploading) return
    if (action === 'publish' && (!intent || currentIntent.current !== intent || intent.endpoint !== current.endpoint
      || intent.documentID !== String(info.id) || intent.locale !== String(locale.code))) return
    if (state?.cannotPublishReason || (action === 'unpublish' && !state)) return
    const target = intent?.endpoint ?? endpoint
    const expectedRevision = intent?.revision ?? state?.previewRevision
    currentIntent.current = null
    setActiveAction(action); setError('')
    try {
      const response = await fetch(target, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, expectedRevision }) })
      const result = await readReleaseStatus(response, 'Could not confirm the production change. Check status before trying again.')
      if (alive.current) setState({ ...result, endpoint: target })
    } catch (error) {
      if (alive.current) {
        setState(null)
        setError(error instanceof Error && !(error instanceof TypeError) ? error.message : 'Could not confirm the production change.')
      }
    } finally { if (alive.current) setActiveAction(null) }
  }
  const alreadyLive = Boolean(state?.productionPublished && state.previewRevision && state.productionRevision === state.previewRevision)
  const reason = busy || processing ? 'Wait for the current save or publication to finish.'
    : modified ? 'Publish your changes to sandbox before publishing to production.'
      : info.uploadStatus === 'uploading' ? 'Wait for the upload to finish.'
        : !state ? error || 'Checking production status.'
        : state.cannotPublishReason ? state.cannotPublishReason
        : !state.canPublish || !state.previewRevision ? 'Publish this language to sandbox first.'
          : alreadyLive ? 'The saved sandbox is already live. Publish your draft changes to sandbox first.' : ''
  const disabled = Boolean(reason)
  const statusUnavailable = Boolean(error && !state)
  const idleStatus = statusUnavailable ? 'Unavailable' : 'Checking…'
  const publishedStatus = alreadyLive ? 'Published to production' : 'Earlier version published'
  const productionStatus = state?.productionPublished ? publishedStatus : 'Not published'
  const editorialStatus = modified || info.unpublishedVersionCount > 0
    ? publishingState({ modified, processing, hasPublishedDoc: info.hasPublishedDoc, unpublishedVersionCount: info.unpublishedVersionCount })
    : null
  const status = editorialStatus ?? (state ? productionStatus : idleStatus)
  const progress = activeAction === 'unpublish' ? 'Unpublishing from production…' : 'Publishing to production…'
  const descriptionID = `production-state-${info.collectionSlug}-${info.id}-${locale.code}`
  const openConfirmation = () => {
    if (disabled || !state?.previewRevision) return
    const admin = info.docConfig?.admin
    const titleField = admin && 'useAsTitle' in admin ? admin.useAsTitle : undefined
    const value = titleField ? info.data?.[titleField] : undefined
    const label = typeof value === 'string' && value.trim() ? value.trim().slice(0, 160) : 'this document'
    const intent = { endpoint, documentID: String(info.id), locale: String(locale.code), revision: state.previewRevision, label, modalSlug }
    currentIntent.current = intent
    setPending(intent)
    openModal(modalSlug)
  }
  const language = pending?.locale === 'kh' ? 'Khmer' : pending?.locale === 'cn' ? 'Chinese' : 'English'
  return <div className="cms-production-actions" role="group" aria-label="Production publishing" title={reason || undefined}>
    <Button type="button" margin={false} size="medium" disabled={disabled} tooltip={reason || 'Publish the saved sandbox to the public website'}
      extraButtonProps={{ 'aria-describedby': descriptionID }} onClick={openConfirmation}
      enableSubMenu={!busy && !processing}
      SubMenuPopupContent={state?.productionPublished ? ({ close }) => <PopupList.ButtonGroup>
        <PopupList.Button disabled={busy || modified || processing || info.uploadStatus === 'uploading' || Boolean(state?.cannotPublishReason)} onClick={() => { close(); void publish('unpublish') }}>Unpublish from production</PopupList.Button>
      </PopupList.ButtonGroup> : undefined}
    >Publish to production</Button>
    <span role="status" className="cms-production-badge cms-publish-progress">
      {busy && <span className="cms-publish-spinner" aria-hidden="true" />}
      {busy ? progress : status}
    </span>
    <span id={descriptionID} className="cms-sr-only">{reason}</span>
    {error && <span role="alert">{error}</span>}
    {statusUnavailable && <Button type="button" size="small" margin={false} buttonStyle="secondary"
      disabled={busy || modified || processing} onClick={() => { setError(''); setStatusCheck(previous => previous + 1) }}>
      Retry status
    </Button>}
    {pending && <ConfirmationModal modalSlug={pending.modalSlug} heading="Publish to production?"
      className={activeAction === 'publish' ? 'cms-production-confirmation--publishing' : undefined}
      body={<p>Publish <strong>{pending.label}</strong> in <strong>{language}</strong> from the saved sandbox to production? Shared images apply to all languages.</p>}
      cancelLabel="Cancel" confirmLabel="Publish to production" confirmingLabel="Publishing to production…"
      onCancel={() => { currentIntent.current = null; setPending(null) }}
      onConfirm={() => publish('publish', pending)} />}
  </div>
}
