'use client'

import React, { useEffect, useLayoutEffect, useRef } from 'react'
import { Button, MinimizeMaximizeIcon, PopupList, useDocumentDrawerContext, useDocumentInfo, useLivePreviewContext, useWindowInfo } from '@payloadcms/ui'
import { observePreviewToolbarLayout } from '../lib/preview-toolbar-layout'
import { TranslationStatus } from './TranslationStatus'

export const RoomchangPreviewControl = () => {
  const { collectionSlug, id } = useDocumentInfo()
  const { drawerSlug } = useDocumentDrawerContext()
  const { breakpoints: { m: mobile } } = useWindowInfo()
  const { isLivePreviewEnabled, isLivePreviewing, previewWindowType, setIsLivePreviewing, setPreviewWindowType, url } = useLivePreviewContext()
  const initializedEditor = useRef<string | null>(null)
  const actionRef = useRef<HTMLDivElement | null>(null)
  const editor = `${collectionSlug}:${id}`
  const canPreview = Boolean(id && !drawerSlug && isLivePreviewEnabled && url)
  const panelOpen = isLivePreviewing && previewWindowType === 'iframe'

  useLayoutEffect(() => {
    if (actionRef.current) return observePreviewToolbarLayout(actionRef.current)
  }, [editor])
  useEffect(() => {
    if (!canPreview || mobile === undefined || initializedEditor.current === editor) return
    initializedEditor.current = editor
    if (previewWindowType !== 'iframe') setPreviewWindowType('iframe')
    setIsLivePreviewing(!mobile)
  }, [canPreview, editor, mobile, previewWindowType, setIsLivePreviewing, setPreviewWindowType])

  return <div className="cms-preview-action cms-compact-preview" ref={actionRef}>
    <Button type="button" margin={false} buttonStyle="secondary" size="medium" className="cms-preview-toggle"
      icon={<MinimizeMaximizeIcon isMinimized={!panelOpen} />} iconPosition="left" disabled={!canPreview}
      extraButtonProps={{ 'aria-expanded': panelOpen, 'aria-controls': 'live-preview-iframe' }}
      tooltip={canPreview ? panelOpen ? 'Hide the saved draft preview' : 'Show the saved draft preview' : 'Save this document before opening its preview'}
      onClick={() => { if (previewWindowType !== 'iframe') setPreviewWindowType('iframe'); setIsLivePreviewing(!panelOpen) }}
      enableSubMenu={canPreview}
      SubMenuPopupContent={canPreview ? () => <PopupList.ButtonGroup>
        <Button el="anchor" buttonStyle="none" className="popup-button-list__button" margin={false} url={url ?? undefined} newTab>Open saved draft in new tab</Button>
        <TranslationStatus />
      </PopupList.ButtonGroup> : undefined}
    >Preview</Button>
  </div>
}
