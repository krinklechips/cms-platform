'use client'

import React, { useEffect, useRef } from 'react'
import { useDocumentInfo, useLivePreviewContext } from '@payloadcms/ui'
import { useSearchParams } from 'next/navigation'
import { findMeanpackPage, MEANPACK_SECTIONS, meanpackPreviewPath, type MeanpackSection } from '../lib/meanpack-workspace'

export function MeanpackSectionEntry() {
  const marker = useRef<HTMLDivElement>(null)
  const applied = useRef('')
  const { collectionSlug, id } = useDocumentInfo()
  const { url, setURL } = useLivePreviewContext()
  const search = useSearchParams()
  const page = findMeanpackPage(search.get('meanpackPage'))
  const previousPage = useRef(page?.key)
  const tabs: readonly MeanpackSection[] = page ? ['pages', ...page.tabs] : []
  const requested = MEANPACK_SECTIONS.find(item => item.key === search.get('meanpackSection'))
  const section = page && (!requested || !tabs.includes(requested.key))
    ? MEANPACK_SECTIONS.find(item => item.key === 'pages')
    : requested

  useEffect(() => {
    if (collectionSlug !== 'meanpack-websites') return
    if (!section) {
      applied.current = ''
      return
    }
    const key = `${id}:${page?.key ?? ''}:${section.key}`
    if (applied.current === key) return
    const editor = marker.current?.closest('.collection-edit')
    if (!editor) return
    const select = () => {
      const bar = editor.querySelector('.meanpack-business-tabs > .tabs-field__tabs-wrap > .tabs-field__tabs')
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
  }, [collectionSlug, id, page, section])

  useEffect(() => {
    if (page && previousPage.current !== page.key) marker.current?.querySelector('h2')?.focus()
    previousPage.current = page?.key
  }, [page])

  // In-place page links preserve Payload's form. Retarget only the preview URL
  // already issued for this document by the server.
  useEffect(() => {
    if (collectionSlug !== 'meanpack-websites' || !url) return
    const preview = new URL(url)
    if (preview.pathname !== '/api/preview') return
    const redirect = preview.searchParams.get('redirect')
    const locale = /^\/(en|kh|cn)(?:\/|$)/.exec(redirect ?? '')?.[1]
    if (locale !== 'en' && locale !== 'kh' && locale !== 'cn') return
    const next = meanpackPreviewPath(locale, page?.key)
    if (redirect === next) return
    preview.searchParams.set('redirect', next)
    setURL(preview.href)
  }, [collectionSlug, page, setURL, url])

  return <div
    ref={marker}
    className="cms-meanpack-page-heading"
    data-meanpack-page={page?.key}
    data-meanpack-tabs={page ? MEANPACK_SECTIONS.filter(item => tabs.includes(item.key)).map(item => item.tabIndex + 1).join(' ') : undefined}
    hidden={!page}
  >{page && <h2 tabIndex={-1}>{page.label}</h2>}</div>
}
