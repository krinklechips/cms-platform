import { DefaultTemplate } from '@payloadcms/next/templates'
import { Gutter } from '@payloadcms/ui'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { AdminViewServerProps } from 'payload'
import {
  canViewTenantPages, isPageWorkspace, pageWorkspaces, readTenantPageInventory, tenantPagesHref, type TenantPageRow,
} from '@/lib/tenant-pages'

function PagesList({ rows }: { rows: TenantPageRow[] }) {
  return <ul className="tenant-pages__list">{rows.map(({ key, label, path, editors }) =>
    <li key={key}>
      <div>
        <strong>{label}</strong>
        {path && <span className="tenant-pages__path">{path}</span>}
      </div>
      {editors.length > 0
        ? <ul aria-label={`Editors for ${label}`}>{editors.map(editor =>
          <li key={editor.href}><a href={editor.href}>{editor.label}</a></li>,
        )}</ul>
        : <span className="tenant-pages__path">No editor available</span>}
    </li>,
  )}</ul>
}

export async function TenantPagesView({ initPageResult }: AdminViewServerProps) {
  const { req, locale, visibleEntities, permissions } = initPageResult
  if (!canViewTenantPages(req)) notFound()
  const workspace = req.query.workspace ?? 'roomchang'
  if (!isPageWorkspace(workspace)) notFound()

  const requestPage = Number(req.query.customPage)
  const customPage = Number.isSafeInteger(requestPage) && requestPage > 0 ? requestPage : 1
  const admin = req.payload.config.routes.admin
  const inventory = await readTenantPageInventory(req, workspace, customPage).catch(() => null)
  const custom = inventory?.custom

  return <DefaultTemplate req={req} payload={req.payload} i18n={req.i18n} locale={locale}
    permissions={permissions} user={req.user ?? undefined}
    visibleEntities={{ collections: visibleEntities.collections, globals: visibleEntities.globals }}>
    <Gutter>
      <main className="tenant-pages">
        <Link href={admin} prefetch={false}>← Dashboard</Link>
        <h1>Pages</h1>
        <nav className="tenant-pages__workspaces" aria-label="Tenant pages">
          {Object.keys(pageWorkspaces).filter(isPageWorkspace).map(site => (
            <Link key={site} href={tenantPagesHref(site, admin)} prefetch={false}
              aria-current={site === workspace ? 'page' : undefined}>{pageWorkspaces[site].label}</Link>
          ))}
        </nav>
        {inventory ? <>
          <header className="tenant-pages__heading">
            <h2>{inventory.name}</h2>
            <a href={pageWorkspaces[workspace].siteOrigin}>Open website</a>
          </header>
          <PagesList rows={inventory.builtIn} />
          {custom && <section aria-labelledby="tenant-custom-pages">
            <h3 id="tenant-custom-pages">Custom pages ({custom.total})</h3>
            {custom.rows.length ? <PagesList rows={custom.rows} /> : <p>No custom pages on this page.</p>}
            {(custom.previous || custom.next) && <nav className="tenant-pages__pagination" aria-label="Custom page results">
              {custom.previous && <Link prefetch={false} href={tenantPagesHref(workspace, admin, custom.previous)}>Previous</Link>}
              <span>Page {custom.current}</span>
              {custom.next && <Link prefetch={false} href={tenantPagesHref(workspace, admin, custom.next)}>Next</Link>}
            </nav>}
          </section>}
        </> : <p role="status">Pages are unavailable for {pageWorkspaces[workspace].label}.</p>}
      </main>
    </Gutter>
  </DefaultTemplate>
}
