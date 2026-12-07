import React from 'react'
import Link from 'next/link'
import { Gutter } from '@payloadcms/ui'
import type { Payload } from 'payload'
import { OpenTenantContent } from './OpenTenantContent'
import { ENOCH_CMS_ORIGIN, ENOCH_TENANT_SLUG } from '@/collections/EnochEditorial'
import { isPageWorkspace, tenantPagesHref } from '@/lib/tenant-pages'

/**
 * Serviette Labs HQ — the platform-owner cockpit.
 *
 * Rendered via admin.components.beforeDashboard, the slot verified to support
 * an async RSC receiving `payload` + `user` as serverProps inside the
 * auth-protected Dashboard (unlike graphics.Logo, which white-screened).
 * Renders ONLY for super-admins; tenant users see nothing extra.
 */

type Props = {
  payload?: Payload
  user?: { roles?: string[] } | null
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

  const totalMRR = rows.reduce((sum, r) => sum + r.mrr, 0)
  const anyPrices = totalMRR > 0

  return (
    <Gutter>
      <div style={S.wrap}>
        <h2 style={S.h2}>{hostTenant ? `${hostTenant.name} — workspace` : 'Serviette Labs — HQ'}</h2>
        <p style={S.sub}>
          {hostTenant ? (
            <>
              tenant workspace (this domain) · full platform view at{' '}
              <a href="https://serviettelab.com/admin" style={S.link}>
                serviettelab.com/admin
              </a>
            </>
          ) : (
            <>
              {rows.length} tenant{rows.length === 1 ? '' : 's'}
              {anyPrices ? ` · ${fmtUSD(totalMRR)}/mo subscribed` : ' · module prices not set yet'} · platform view
            </>
          )}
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
                  <Link href={`/admin/collections/tenants/${r.id}`} prefetch={false} style={S.link}>
                    <strong>{r.name}</strong>
                  </Link>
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
                  {!hostTenant && isPageWorkspace(r.slug) && <div>
                    <Link href={tenantPagesHref(r.slug)} prefetch={false} style={S.link} aria-label={`Pages for ${r.name}`}>Pages</Link>
                  </div>}
                  {r.slug === ENOCH_TENANT_SLUG && r.domains.includes(new URL(ENOCH_CMS_ORIGIN).hostname) ? (
                    <a href={`${ENOCH_CMS_ORIGIN}/admin`} style={S.link}>Open workspace</a>
                  ) : <OpenTenantContent tenantId={r.id} collections={r.enabledCollections} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={S.totals}>
          Manage: <Link href="/admin/collections/tenants" prefetch={false} style={S.link}>Tenants</Link> ·{' '}
          <Link href="/admin/collections/modules" prefetch={false} style={S.link}>Modules</Link> ·{' '}
          {!hostTenant && <><Link href="/admin/collections/seo-keyword-plans" prefetch={false} style={S.link}>SEO keywords</Link> ·{' '}</>}
          <Link href="/admin/collections/invoices" prefetch={false} style={S.link}>Invoices</Link> ·{' '}
          <Link href="/admin/collections/users" prefetch={false} style={S.link}>Users</Link>
        </div>
      </div>
    </Gutter>
  )
}
