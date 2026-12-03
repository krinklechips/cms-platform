import React from 'react'
import { DefaultTemplate } from '@payloadcms/next/templates'
import { notFound } from 'next/navigation'
import type { AdminViewServerProps, PayloadRequest } from 'payload'
import { isCollectionEntitled } from '@/lib/content-collections'
import { getHostTenant } from '@/lib/host-scope'
import { hasWorkspaceMembership } from '@/lib/meanpack-workspace'
import { groupPricingRows } from '@/lib/pricing-workspace'
import { PricingWorkspaceEditor } from './PricingWorkspaceEditor'

const supportedLocale = (value: unknown): 'en' | 'kh' | 'cn' =>
  value === 'kh' || value === 'cn' ? value : 'en'

async function readPricingCollection(req: PayloadRequest, collection: 'pricing-categories' | 'pricing-items', tenant: number | string, locale: 'en' | 'kh' | 'cn') {
  const docs = []
  for (let page = 1;; page++) {
    const result = await req.payload.find({
      collection, where: { tenant: { equals: tenant } }, sort: ['order', 'id'], page, limit: 200,
      depth: 0, draft: true, locale, overrideAccess: false, req, user: req.user,
    })
    docs.push(...result.docs)
    if (!result.hasNextPage) return docs
  }
}

export async function PricingWorkspace({ initPageResult }: AdminViewServerProps) {
  const { req, locale: selectedLocale, visibleEntities, permissions } = initPageResult
  const tenant = await getHostTenant(req)
  const collections = ['website-text', 'pricing-categories', 'pricing-items'] as const
  if (!req.user || !tenant || tenant.slug !== 'roomchang' || !hasWorkspaceMembership(tenant, req.user)
    || collections.some(slug => !visibleEntities.collections.includes(slug)
      || !permissions.collections?.[slug]?.read
      || !isCollectionEntitled(tenant.enabledCollections, slug))) notFound()

  const locale = supportedLocale(selectedLocale?.code ?? req.locale)
  const adminRoute = req.payload.config.routes.admin
  const [sections, prices, text] = await Promise.all([
    readPricingCollection(req, 'pricing-categories', tenant.id, locale),
    readPricingCollection(req, 'pricing-items', tenant.id, locale),
    req.payload.find({
      collection: 'website-text', where: { and: [{ tenant: { equals: tenant.id } }, { page: { in: ['pricing', 'warranty'] } }] },
      limit: 2, depth: 0, draft: true, locale, select: { page: true }, overrideAccess: false, req, user: req.user,
    }),
  ])
  const categories = sections.flatMap(doc => 'title' in doc ? [{
    id: doc.id, title: doc.title, sourceId: doc.sourceId,
  }] : [])
  const treatments = prices.flatMap(doc => 'name' in doc ? [{
    id: doc.id, name: doc.name, price: doc.price, category: doc.category,
    sourceCategoryId: doc.sourceCategoryId, _status: doc._status,
  }] : [])
  return <DefaultTemplate req={req} payload={req.payload} i18n={req.i18n} locale={selectedLocale}
    permissions={permissions} user={req.user}
    visibleEntities={{ collections: visibleEntities.collections, globals: visibleEntities.globals }}>
    <PricingWorkspaceEditor key={locale} adminRoute={adminRoute} locale={locale}
      introID={text.docs.find(doc => doc.page === 'pricing')?.id}
      warrantyID={text.docs.find(doc => doc.page === 'warranty')?.id}
      canCreatePrice={Boolean(permissions.collections?.['pricing-items']?.create)}
      {...groupPricingRows(categories, treatments)} />
  </DefaultTemplate>
}
