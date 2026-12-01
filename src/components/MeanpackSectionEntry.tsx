'use client'

import React, { useEffect, useRef } from 'react'
import { useDocumentInfo } from '@payloadcms/ui'
import { useSearchParams } from 'next/navigation'
import { MEANPACK_SECTIONS } from '../lib/meanpack-workspace'

/** Let the native tab control own selection, preferences and unsaved form state. */
export function MeanpackSectionEntry() {
  const marker = useRef<HTMLSpanElement>(null)
  const applied = useRef('')
  const { collectionSlug, id } = useDocumentInfo()
  const search = useSearchParams()
  const section = MEANPACK_SECTIONS.find(item => item.key === search.get('meanpackSection'))

  useEffect(() => {
    if (collectionSlug !== 'meanpack-websites' || !section) return
    const key = `${id}:${section.key}`
    if (applied.current === key) return
    const editor = marker.current?.closest('.collection-edit')
    if (!editor) return
    const select = () => {
      const bar = editor.querySelector('.tabs-field__tabs')
      const button = bar?.children[section.tabIndex]
      if (!(button instanceof HTMLButtonElement)) return false
      applied.current = key
      observer.disconnect()
      button.click()
      return true
    }
    const observer = new MutationObserver(select)
    if (select()) return
    observer.observe(editor, { childList: true, subtree: true })
    const timeout = setTimeout(() => observer.disconnect(), 10_000)
    return () => { clearTimeout(timeout); observer.disconnect() }
  }, [collectionSlug, id, section])

  return <span ref={marker} hidden />
}
