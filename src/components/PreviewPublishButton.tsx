'use client'

import React from 'react'
import { PublishButton } from '@payloadcms/ui'
import { useRoomchangWorkspace } from '../lib/roomchang-workspace'
import { ProductionPublishButton } from './ProductionPublishButton'

// Keep Payload's permissions, validation, locale publishing and error handling.
export const PreviewPublishButton = () => useRoomchangWorkspace()
  ? <><PublishButton label="Publish to sandbox" localeLabel="Publish to sandbox" /><ProductionPublishButton /></>
  : <PublishButton label="Publish to preview" />
