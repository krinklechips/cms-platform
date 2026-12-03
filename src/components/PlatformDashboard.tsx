import React from 'react'
import Link from 'next/link'
import { Gutter } from '@payloadcms/ui'
import type { Payload } from 'payload'
import { OpenTenantContent } from './OpenTenantContent'

type Props = {
  payload?: Payload
  user?: { roles?: string[] } | null
  hostTenant?: { id: number | string; name: string } | null
}

const fmtUSD = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

export const PlatformDashboard: React.FC<Props> = async ({ payload, user, hostTenant }) => {
  if (!payload || !user?.roles?.includes('super-admin')) return null

  let rows
  try {
    const [allTenants, modules, invoices] = await Promise.all([
      payload.find({ collection: 'tenants', limit: 100, depth: 0, overrideAccess: true }),
      payload.find({ collection: 'modules', limit: 100, depth: 0, overrideAccess: true }),
      payload.find({ collection: 'invoices', limit: 500, depth: 0, overrideAccess: true }),
    ])

    // Tenant-domain visit → cockpit shows ONLY that tenant.
    const tenants = hostTenant
      ? { ...allTenants, docs: allTenants.docs.filter((t) => String(t.id) === String(hostTenant.id)) }
      : allTenants

    const modById = new Map(
      modules.docs.map((m) => [String(m.id), m as { name?: string; defaultMonthlyPrice?: number }]),
    )

    rows = tenants.docs.map((t) => {
      const tenant = t as {
        id: number | string
        name: string
        domains?: { domain: string }[]
        subscriptions?: { module?: number | string | { id: number | string }; monthlyPrice?: number | null; active?: boolean | null }[]
        enabledCollections?: unknown
      }
      const subs = (tenant.subscriptions ?? []).filter((s) => s.active !== false && s.module)
      const moduleNames: string[] = []
      let mrr = 0
      for (const s of subs) {
        const id = typeof s.module === 'object' && s.module !== null ? s.module.id : s.module
        const mod = id !== undefined && id !== null ? modById.get(String(id)) : undefined
        moduleNames.push(mod?.name ?? String(id))
        mrr += s.monthlyPrice ?? mod?.defaultMonthlyPrice ?? 0
      }
      const tInvoices = invoices.docs.filter((inv) => {
        const tid = (inv as { tenant?: number | string | { id: number | string } }).tenant
        return (typeof tid === 'object' && tid !== null ? tid.id : tid) === tenant.id
      })
      const byStatus = (s: string) => tInvoices.filter((i) => (i as { status?: string }).status === s).length
      return {
        id: tenant.id,
        name: tenant.name,
        domains: (tenant.domains ?? []).map((d) => d.domain),
        enabledCollections: Array.isArray(tenant.enabledCollections)
          ? (tenant.enabledCollections as string[])
          : [],
        moduleNames,
        mrr,
        draft: byStatus('draft'),
        sent: byStatus('sent'),
        paid: byStatus('paid'),
      }
    })
  } catch {
    return (
      <Gutter>
        <section className="cms-platform-dashboard">
          <h1>Overview</h1>
          <p role="status">Tenant information couldn’t load. Refresh the page to try again.</p>
        </section>
      </Gutter>
    )
  }

  const totalMRR = rows.reduce((sum, row) => sum + row.mrr, 0)
  const DashboardHeading = hostTenant ? 'h2' : 'h1'
  const TenantHeading = hostTenant ? 'h3' : 'h2'

  return (
    <Gutter>
      <section className="cms-platform-dashboard" aria-labelledby="cms-platform-title">
        <header className="cms-platform-dashboard__header">
          <DashboardHeading id="cms-platform-title">{hostTenant ? `${hostTenant.name} workspace` : 'Overview'}</DashboardHeading>
          <p>
            {hostTenant ? <a href="https://serviettelab.com/admin">All tenants</a> : (
              <>
                {rows.length === 1 ? '1 tenant' : `${rows.length} tenants`}
                {totalMRR > 0 && ` · ${fmtUSD(totalMRR)}/mo in subscriptions`}
              </>
            )}
          </p>
        </header>

        {rows.length === 0 && <p>No tenants to display.</p>}
        <div className="cms-platform-dashboard__tenants">
          {rows.map((tenant) => (
            <article key={tenant.id} className="cms-platform-tenant">
              <TenantHeading>
                <Link href={`/admin/collections/tenants/${tenant.id}`} prefetch={false}>{tenant.name}</Link>
              </TenantHeading>
              <dl>
                <div>
                  <dt>Domains</dt>
                  <dd>{tenant.domains.length ? tenant.domains.join(', ') : 'No domains configured'}</dd>
                </div>
                <div>
                  <dt>Modules</dt>
                  <dd>{tenant.moduleNames.length ? tenant.moduleNames.join(', ') : 'No active modules'}</dd>
                </div>
                <div>
                  <dt>Invoices</dt>
                  <dd>{tenant.draft || tenant.sent || tenant.paid
                    ? `${tenant.draft} draft · ${tenant.sent} sent · ${tenant.paid} paid`
                    : 'No invoices'}</dd>
                </div>
                {totalMRR > 0 && <div><dt>Monthly subscription</dt><dd>{fmtUSD(tenant.mrr)}</dd></div>}
              </dl>
              <div className="cms-platform-tenant__actions">
                <OpenTenantContent tenantId={tenant.id} tenantName={tenant.name} collections={tenant.enabledCollections} />
              </div>
            </article>
          ))}
        </div>
      </section>
    </Gutter>
  )
}
