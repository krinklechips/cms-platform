import React from 'react'
import Link from 'next/link'
import { Gutter } from '@payloadcms/ui'
import type { Payload, TypedUser } from 'payload'
import { cmsPublicOrigin } from '@/lib/cms-browser-security'
import { OpenTenantContent } from './OpenTenantContent'
import { tenantRecordHref, TENANT_DETAILS_PATH, workspaceLinks } from '@/lib/workspace-links'
import { ENOCH_CMS_ORIGIN, ENOCH_TENANT_SLUG } from '@/collections/EnochEditorial'

/**
 * Platform-owner dashboard. The HQ directory and the existing scoped
 * summary are available only to super-admins.
 */

type Props = {
  payload?: Payload
  user?: TypedUser | null
  /** When the admin is opened on a tenant's own domain, scope the cockpit to
   *  that tenant — other tenants must not appear there (Enoch, 2026-08-18). */
  hostTenant?: { id: number | string; name: string } | null
}

const fmtUSD = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

const S: Record<string, React.CSSProperties> = {
  wrap: {
    border: '1px solid var(--theme-elevation-150)',
    borderRadius: 8,
    padding: '20px 24px',
    marginBottom: 28,
    background: 'var(--theme-elevation-50)',
  },
  h2: { margin: '0 0 4px', fontSize: 18, fontWeight: 650 },
  sub: { margin: '0 0 16px', fontSize: 13, color: 'var(--theme-elevation-500)' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th: {
    textAlign: 'left' as const,
    padding: '6px 10px',
    borderBottom: '1px solid var(--theme-elevation-150)',
    color: 'var(--theme-elevation-500)',
    fontWeight: 500,
  },
  td: { padding: '8px 10px', borderBottom: '1px solid var(--theme-elevation-100)', verticalAlign: 'top' as const },
  badge: {
    display: 'inline-block',
    padding: '1px 8px',
    borderRadius: 10,
    fontSize: 11,
    background: 'var(--theme-elevation-100)',
    marginRight: 4,
    marginBottom: 2,
  },
  totals: { marginTop: 12, fontSize: 13, color: 'var(--theme-elevation-600)' },
  link: { color: 'inherit' },
}

async function renderWorkspaceDirectory(payload: Payload, user: TypedUser) {
  const adminRoute = payload.config.routes.admin
  try {
    const { docs: tenants } = await payload.find({
      collection: 'tenants',
      sort: 'name',
      select: { name: true, domains: { domain: true } },
      depth: 0,
      pagination: false,
      limit: 0,
      overrideAccess: false,
      user,
    })
    const links = workspaceLinks(tenants)

    return (
      <Gutter>
        <main className="cms-hq-directory">
          <header className="cms-hq-directory__header">
            <h1>Workspaces</h1>
            <p>{tenants.length} {tenants.length === 1 ? 'tenant' : 'tenants'}</p>
          </header>
          {tenants.length ? (
            <ul className="cms-hq-directory__list" aria-label="Tenant workspaces">
              {tenants.map(tenant => {
                const workspace = links.get(tenant.id)
                const details = tenantRecordHref(adminRoute, tenant.id) + TENANT_DETAILS_PATH
                return (
                  <li key={tenant.id} className="cms-hq-directory__row">
                    <div className="cms-hq-directory__identity">
                      <h2>{tenant.name}</h2>
                      <p>{workspace?.host ?? 'CMS address unavailable'}</p>
                    </div>
                    <div className="cms-hq-directory__actions">
                      {workspace ? (
                        <>
                          <Link className="btn btn--style-subtle btn--size-medium" href={details} prefetch={false} aria-label={`Details for ${tenant.name}`}>Tenant details</Link>
                          <a className="btn btn--style-primary btn--size-medium" href={workspace.href} aria-label={`Open workspace for ${tenant.name}`}>
                            Open workspace
                          </a>
                        </>
                      ) : (
                        <Link className="btn btn--style-subtle btn--size-medium" href={details} prefetch={false} aria-label={`Details for ${tenant.name}`}>
                          Tenant details
                        </Link>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : <p className="cms-hq-directory__state">No tenant workspaces yet.</p>}
        </main>
      </Gutter>
    )
  } catch {
    return <Gutter><main className="cms-hq-directory">
      <header className="cms-hq-directory__header"><h1>Workspaces</h1></header>
      <p className="cms-hq-directory__state" role="alert">Workspaces are unavailable. Refresh the page to try again.</p>
    </main></Gutter>
  }
}

export const PlatformDashboard: React.FC<Props> = async ({ payload, user, hostTenant }) => {
  if (!payload || !user?.roles?.includes('super-admin')) return null
  if (!hostTenant) return renderWorkspaceDirectory(payload, user)

  let rows
  try {
    const [tenantResult, modules, invoices] = await Promise.all([
      payload.find({ collection: 'tenants', where: { id: { equals: hostTenant.id } }, limit: 1, depth: 0, overrideAccess: true }),
      payload.find({ collection: 'modules', limit: 100, depth: 0, overrideAccess: true }),
      payload.find({ collection: 'invoices', where: { tenant: { equals: hostTenant.id } }, limit: 500, depth: 0, overrideAccess: true }),
    ])

    const modById = new Map(
      modules.docs.map((m) => [String(m.id), m as { name?: string; defaultMonthlyPrice?: number }]),
    )

    rows = tenantResult.docs.filter(t => String(t.id) === String(hostTenant.id)).map((t) => {
      const tenant = t as {
        id: number | string
        name: string
        slug: string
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
        slug: tenant.slug,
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
  } catch (e) {
    // Data failures must not take down the rest of the dashboard.
    return (
      <Gutter>
        <div style={S.wrap}>
          <h2 style={S.h2}>Serviette Labs — HQ</h2>
          <p style={S.sub}>Cockpit failed to load: {(e as Error).message}</p>
        </div>
      </Gutter>
    )
  }

  const platformAdmin = `${cmsPublicOrigin()}${payload.config.routes.admin}`
  const totalMRR = rows.reduce((sum, r) => sum + r.mrr, 0)
  const anyPrices = totalMRR > 0

  return (
    <Gutter>
      <div style={S.wrap}>
        <h2 style={S.h2}>{hostTenant.name} — workspace</h2>
        <p style={S.sub}>
          tenant workspace (this domain) · full platform view at{' '}
          <a href={platformAdmin} style={S.link}>Serviette Labs dashboard</a>
        </p>
        <table style={S.table}>
          <thead>
            <tr>
              <th style={S.th}>Tenant</th>
              <th style={S.th}>Domains</th>
              <th style={S.th}>Modules</th>
              {anyPrices && <th style={S.th}>MRR</th>}
              <th style={S.th}>Invoices (draft / sent / paid)</th>
              <th style={S.th}>Content</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={String(r.id)}>
                <td style={S.td}>
                  <a href={`${platformAdmin}/collections/tenants/${r.id}`} style={S.link}>
                    <strong>{r.name}</strong>
                  </a>
                  <div style={{ color: 'var(--theme-elevation-450)', fontSize: 11 }}>{r.slug}</div>
                </td>
                <td style={S.td}>{r.domains.length ? r.domains.join(', ') : '—'}</td>
                <td style={S.td}>
                  {r.moduleNames.length ? (
                    r.moduleNames.map((m, i) => (
                      <span key={i} style={S.badge}>
                        {m}
                      </span>
                    ))
                  ) : (
                    '—'
                  )}
                </td>
                {anyPrices && <td style={S.td}>{fmtUSD(r.mrr)}</td>}
                <td style={S.td}>
                  {r.draft} / {r.sent} / {r.paid}
                </td>
                <td style={S.td}>
                  {r.slug === ENOCH_TENANT_SLUG && r.domains.includes(new URL(ENOCH_CMS_ORIGIN).hostname) ? (
                    <a href={`${ENOCH_CMS_ORIGIN}/admin`} style={S.link}>Open workspace</a>
                  ) : <OpenTenantContent tenantId={r.id} collections={r.enabledCollections} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={S.totals}>
          Manage: <a href={`${platformAdmin}/collections/tenants`} style={S.link}>Tenants</a> ·{' '}
          <a href={`${platformAdmin}/collections/modules`} style={S.link}>Modules</a> ·{' '}
          <a href={`${platformAdmin}/collections/invoices`} style={S.link}>Invoices</a> ·{' '}
          <a href={`${platformAdmin}/collections/users`} style={S.link}>Users</a>
        </div>
      </div>
    </Gutter>
  )
}
