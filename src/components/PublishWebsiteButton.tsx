'use client'
import React, { useState } from 'react'
import { FormSubmit, PopupList, PublishButton, useConfig, useDocumentInfo, useForm, useFormModified, useFormProcessing, useLocale } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import { hasMeanpackDraftChanges } from '../lib/meanpack-draft-state'

/** Meanpack's singleton has shared crop/process rows as well as language-specific text. */
export const PublishWebsiteButton = () => {
  const info = useDocumentInfo()
  const { config } = useConfig()
  const { submit } = useForm()
  const modified = useFormModified()
  const processing = useFormProcessing()
  const locale = useLocale()
  const [publishing, setPublishing] = useState(false)
  const [refreshFailed, setRefreshFailed] = useState(false)
  if (info.collectionSlug !== 'meanpack-websites') return <PublishButton label="Publish website" />
  if (!info.hasPublishPermission) return null
  const canPublish = !publishing && !processing && info.uploadStatus !== 'uploading' && (modified || info.unpublishedVersionCount > 0 || !info.hasPublishedDoc)
  const code = locale.code
  const label = code === 'kh' ? 'Khmer' : code === 'cn' ? 'Chinese' : 'English'

  const publish = async (all: boolean) => {
    if (!canPublish) return
    setPublishing(true)
    setRefreshFailed(false)
    try {
      const query = new URLSearchParams({ locale: String(code), depth: '0',
        ...(all ? { publishAllLocales: 'true' } : { publishSpecificLocale: String(code) }) })
      const action = formatAdminURL({ apiRoute: config.routes.api,
        path: `/meanpack-websites${info.id == null ? '' : '/' + encodeURIComponent(String(info.id))}?${query}` })
      const result = await submit({ action, method: info.id == null ? 'POST' : 'PATCH', overrides: { _status: 'published' } })
      if (result) {
        if (all) info.setUnpublishedVersionCount(0)
        else if (info.id != null) {
          try {
            const base = formatAdminURL({ apiRoute: config.routes.api, path: `/meanpack-websites/${encodeURIComponent(String(info.id))}` })
            const responses = await Promise.all([true, false].map(draft => fetch(`${base}?locale=all&fallback-locale=none&depth=0&draft=${draft}`, { credentials: 'same-origin', cache: 'no-store' })))
            if (responses.some(response => !response.ok)) throw Error('Draft status unavailable')
            const [draft, published] = await Promise.all(responses.map(response => response.json()))
            info.setUnpublishedVersionCount(hasMeanpackDraftChanges(draft, published) ? 1 : 0)
          } catch {
            info.setUnpublishedVersionCount(1)
            setRefreshFailed(true)
          }
        }
        info.setMostRecentVersionIsAutosaved(false)
        info.setHasPublishedDoc(true)
      }
    } finally { setPublishing(false) }
  }
  return <>{refreshFailed && <span role="status">Publication succeeded. Reload to refresh the remaining draft status.</span>}<FormSubmit buttonId="action-save" type="button" size="medium" disabled={!canPublish} enableSubMenu={Boolean(info.id) && canPublish}
    onClick={() => { void publish(false) }}
    SubMenuPopupContent={info.id != null && canPublish ? ({ close }) => <PopupList.ButtonGroup>
      <p style={{ maxWidth: 280, padding: '0 12px', fontSize: 12 }}>Publishes this form and saved changes in English, Khmer and Chinese together. Complete every translation first.</p>
      <PopupList.Button onClick={() => { close(); void publish(true) }}>Publish all languages</PopupList.Button>
    </PopupList.ButtonGroup> : undefined}
  >Publish {label}</FormSubmit></>
}
