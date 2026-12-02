'use client'

import React, { useState } from 'react'
import { PublishButton, useDocumentInfo, useFormModified, useLocale } from '@payloadcms/ui'
import { useRoomchangWorkspace } from '../lib/roomchang-workspace'
import { ProductionPublishButton } from './ProductionPublishButton'

const sandboxStatus = {
  publishing: 'Publishing to sandbox…',
  published: 'Published to sandbox',
  failed: 'Sandbox publish failed',
} as const

const RoomchangSandboxPublishButton = () => {
  const modified = useFormModified()
  const [phase, setPhase] = useState<keyof typeof sandboxStatus | null>(null)
  const status = phase && !(phase === 'published' && modified) ? sandboxStatus[phase] : ''
  return <>
    <PublishButton label="Publish to sandbox" localeLabel="Publish to sandbox" onPublishStatusChange={setPhase} />
    <span className={status ? 'cms-publish-progress' : 'cms-sr-only'} role="status">
      {phase === 'publishing' && <span className="cms-publish-spinner" aria-hidden="true" />}
      {status}
    </span>
  </>
}

const RoomchangPublishControls = () => {
  const { collectionSlug, id } = useDocumentInfo()
  const { code } = useLocale()
  return <><RoomchangSandboxPublishButton key={`${collectionSlug}:${id}:${code}`} /><ProductionPublishButton /></>
}

// Payload owns permissions, validation and the locale-specific submit.
export const PreviewPublishButton = () => useRoomchangWorkspace()
  ? <RoomchangPublishControls />
  : <PublishButton label="Publish to preview" />
