'use client'

import React from 'react'
import { SaveDraftButton } from '@payloadcms/ui'
import { useRoomchangWorkspace } from '../lib/roomchang-workspace'
import { RoomchangPreviewControl } from './RoomchangPreviewControl'

/** Payload owns the draft button and form; the adjacent preview never submits it. */
export const RoomchangSaveDraftButton = () => <>
  <SaveDraftButton />
  {useRoomchangWorkspace() && <RoomchangPreviewControl />}
</>
