import React from 'react'
import Link from 'next/link'
import { Gutter } from '@payloadcms/ui'
import type { DocumentViewServerProps } from 'payload'
import type { Tenant } from '../payload-types'
import { isKnownContentSlug } from '@/lib/content-collections'
import { tenantRecordHref } from '@/lib/workspace-links'
import { OpenTenantContent } from './OpenTenantContent'

const invoiceStatuses = ['draft', 'sent', 'paid'] as const
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export const TenantDetailsView: React.FC<DocumentViewServerProps> = async ({ doc, initPageResult }) => {
  const { req } = initPageResult
  const { payload, user } = req
  if (!user?.roles?.includes('super-admin')) return null

  const tenant = doc as Tenant | null
  if (tenant?.id == null) return null

  const active = (tenant.subscriptions ?? []).flatMap(subscription => {
    const id = typeof subscription.module === 'object' ? subscription.module?.id : subscription.module
    return id != null && subscription.active !== false ? [{ ...subscription, moduleId: id }] : []
  })
  const modules = active.length ? payload.find({
    collection: 'modules',
    where: { id: { in: [...new Set(active.map(subscription => subscription.moduleId))] } },
    select: { name: true, defaultMonthlyPrice: true },
    depth: 0,
    limit: 0,
    pagination: false,
    overrideAccess: false,
    req,
  }) : Promise.resolve({ docs: [] })

  const invoices = Promise.all(invoiceStatuses.map(async status => {
    const { totalDocs } = await payload.count({
      collection: 'invoices',
      where: { tenant: { equals: tenant.id }, status: { equals: status } },
      overrideAccess: false,
      req,
    })
    return { status, totalDocs }
  }))

  const [moduleResult, invoiceResult] = await Promise.allSettled([modules, invoices])
  const modulesById = new Map(moduleResult.status === 'fulfilled'
    ? moduleResult.value.docs.map(module => [module.id, module] as const) : [])
  const rows = active.map(subscription => {
    const moduleRecord = modulesById.get(subscription.moduleId)
    return {
      id: subscription.id ?? subscription.moduleId,
      name: moduleRecord?.name ?? `Module #${subscription.moduleId}`,
      monthlyPrice: subscription.monthlyPrice ?? moduleRecord?.defaultMonthlyPrice,
    }
  })
  const monthlyTotal = rows.every(module => module.monthlyPrice != null)
    ? rows.reduce((total, module) => total + (module.monthlyPrice ?? 0), 0) : null

  const adminRoute = payload.config.routes.admin
  const invoicesFilter = new URLSearchParams({ 'where[tenant][equals]': String(tenant.id) })
  const collections = Array.isArray(tenant.enabledCollections) ? tenant.enabledCollections.filter(isKnownContentSlug) : []

  return (
    <Gutter>
      <main className="cms-tenant-details">
        {collections.length > 0 && (
          <div className="cms-tenant-details__actions">
            <OpenTenantContent tenantId={tenant.id} collections={collections} adminRoute={adminRoute} />
          </div>
        )}
        <div className="cms-tenant-details__cards">
          <section aria-labelledby="tenant-module-heading">
            <header>
              <h2 id="tenant-module-heading">Active modules</h2>
              <Link href={tenantRecordHref(adminRoute, tenant.id)} prefetch={false}>Manage subscriptions</Link>
            </header>
            {moduleResult.status === 'rejected' ? <p role="alert">Modules are unavailable. Refresh the page to try again.</p> : (
              rows.length ? (
                <dl>
                  {rows.map(module => (
                    <div key={module.id}>
                      <dt>{module.name}</dt>
                      <dd>{module.monthlyPrice == null ? 'Price unavailable' : `${dollars.format(module.monthlyPrice)} / mo`}</dd>
                    </div>
                  ))}
                  <div className="cms-tenant-details__total">
                    <dt>Monthly subscription</dt>
                    <dd>{monthlyTotal == null ? 'Unavailable' : dollars.format(monthlyTotal)}</dd>
                  </div>
                </dl>
              ) : <p>No active modules.</p>
            )}
          </section>
          <section aria-labelledby="tenant-billing-heading">
            <header>
              <h2 id="tenant-billing-heading">Billing</h2>
              <Link href={`${adminRoute}/collections/invoices?${invoicesFilter}`} prefetch={false}>View invoices</Link>
            </header>
            {invoiceResult.status === 'rejected' ? <p role="alert">Invoice counts are unavailable. Refresh the page to try again.</p> : (
              invoiceResult.value.some(invoice => invoice.totalDocs > 0) ? (
                <dl>
                  {invoiceResult.value.map(invoice => (
                    <div key={invoice.status}>
                      <dt>{invoice.status[0].toUpperCase() + invoice.status.slice(1)}</dt>
                      <dd>{invoice.totalDocs}</dd>
                    </div>
                  ))}
                </dl>
              ) : <p>No invoices yet.</p>
            )}
          </section>
        </div>
      </main>
    </Gutter>
  )
}
