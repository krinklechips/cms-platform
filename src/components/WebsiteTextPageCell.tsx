'use client'

import { DefaultCell, useConfig, useListDrawerContext, useLocale } from '@payloadcms/ui'
import type { DefaultCellComponentProps } from 'payload'
import { getWebsiteTextRecordHref } from '@/lib/page-editing-links'

export const WebsiteTextPageCell = (props: DefaultCellComponentProps) => {
  const { drawerSlug, onSelect } = useListDrawerContext()
  const { config: { routes: { admin: adminRoute } } } = useConfig()
  const locale = useLocale()
  const { id, page } = props.rowData ?? {}
  const linkURL = props.linkURL ?? (props.viewType !== 'trash' && typeof page === 'string' &&
    (typeof id === 'string' || typeof id === 'number') ? getWebsiteTextRecordHref(page, id, adminRoute, locale?.code) : undefined)

  // Custom cells bypass Payload's native adapter for selecting a record in a drawer.
  if (drawerSlug && props.link !== false && typeof onSelect === 'function') {
    return <DefaultCell {...props} link={false} onClick={({ collectionSlug, rowData }) => {
      onSelect({ collectionSlug, doc: rowData, docID: rowData.id })
    }} />
  }
  return <DefaultCell {...props} linkURL={linkURL} />
}
