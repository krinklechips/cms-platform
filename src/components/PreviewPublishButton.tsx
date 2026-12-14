'use client'

import React, { useState } from 'react'
import { PublishButton, useDocumentInfo, useFormModified, useLocale } from '@payloadcms/ui'
import { dentalCollections } from '../lib/dental-workspaces'
import { useRoomchangWorkspace } from '../lib/roomchang-workspace'
import { ProductionPublishButton } from './ProductionPublishButton'

const sandboxStatus = {
  publishing: 'Publishing to sandbox…',
  published: 'Published to sandbox',
  failed: 'Sandbox publish failed',
} as const

const RoomchangSandboxPublishButton = () => {
  const modified = useFormModified()
  const { hasPublishPermission } = useDocumentInfo()
  const [phase, setPhase] = useState<keyof typeof sandboxStatus | null>(null)
  const status = phase && !(phase === 'published' && modified) ? sandboxStatus[phase] : ''
  if (!hasPublishPermission) return null
  return <div className="cms-sandbox-actions">
    <PublishButton label="Publish to sandbox" localeLabel="Publish to sandbox" onPublishStatusChange={setPhase} />
    <span className="cms-publish-progress" role="status">
      {phase === 'publishing' && <span className="cms-publish-spinner" aria-hidden="true" />}
      {status}
    </span>
  </div>
}

const RoomchangPublishControls = () => {
  const { collectionSlug, id } = useDocumentInfo()
  const { code } = useLocale()
  return <><RoomchangSandboxPublishButton key={`${collectionSlug}:${id}:${code}`} /><ProductionPublishButton /></>
}

// Payload owns permissions, validation and the locale-specific submit.
export const PreviewPublishButton = () => {
  const roomchang = useRoomchangWorkspace()
  const { collectionSlug } = useDocumentInfo()
  if (dentalCollections.some(slug => slug === collectionSlug)) {
    return <PublishButton label="Publish to website" localeLabel="Publish to website" />
  }
  return roomchang ? <RoomchangPublishControls /> : <PublishButton label="Publish to preview" />
}
