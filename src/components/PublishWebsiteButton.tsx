'use client'
import React from 'react'
import { FormSubmit, PopupList, PublishButton, useConfig, useDocumentInfo, useForm, useFormModified, useFormProcessing, useLocale } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'

/** Meanpack's singleton has shared crop/process rows as well as language-specific text. */
export const PublishWebsiteButton = () => {
  const info = useDocumentInfo()
  const { config } = useConfig()
  const { submit } = useForm()
  const modified = useFormModified()
  const processing = useFormProcessing()
  const locale = useLocale()
  if (info.collectionSlug !== 'meanpack-websites') return <PublishButton label="Publish website" />
  if (!info.hasPublishPermission) return null
  const canPublish = !processing && info.uploadStatus !== 'uploading' && (modified || info.unpublishedVersionCount > 0 || !info.hasPublishedDoc)
  const code = locale.code
  const label = code === 'kh' ? 'Khmer' : code === 'cn' ? 'Chinese' : 'English'

  const publish = async (all: boolean) => {
    if (!canPublish) return
    const query = new URLSearchParams({ locale: String(code), depth: '0',
      ...(all ? { publishAllLocales: 'true' } : { publishSpecificLocale: String(code) }) })
    const action = formatAdminURL({ apiRoute: config.routes.api,
      path: `/meanpack-websites${info.id == null ? '' : '/' + encodeURIComponent(String(info.id))}?${query}` })
    const result = await submit({ action, method: info.id == null ? 'POST' : 'PATCH', overrides: { _status: 'published' } })
    if (result) {
      info.setUnpublishedVersionCount(0)
      info.setMostRecentVersionIsAutosaved(false)
      info.setHasPublishedDoc(true)
    }
  }
  return <FormSubmit buttonId="action-save" type="button" size="medium" disabled={!canPublish} enableSubMenu={Boolean(info.id) && canPublish}
    onClick={() => { void publish(false) }}
    SubMenuPopupContent={info.id != null && canPublish ? ({ close }) => <PopupList.ButtonGroup>
      <p style={{ maxWidth: 280, padding: '0 12px', fontSize: 12 }}>Publishes this form and saved changes in English, Khmer and Chinese together. Complete every translation first.</p>
      <PopupList.Button onClick={() => { close(); void publish(true) }}>Publish all languages</PopupList.Button>
    </PopupList.ButtonGroup> : undefined}
  >Publish {label}</FormSubmit>
}
