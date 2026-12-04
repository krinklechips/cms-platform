import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as workspace from '../src/lib/meanpack-workspace'

function load(file: string, doubles: Record<string, unknown>) {
  const source = new URL('../src/components/' + file + '.tsx', import.meta.url)
  const require = createRequire(source)
  const output = { exports: {} as Record<string, (props: unknown) => Promise<React.ReactNode>> }
  const code = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText
  new Function('require', 'module', 'exports', code)((id: string) => id in doubles ? doubles[id] : require(id), output, output.exports)
  return output.exports[file]
}

test('resolved tenant routing keeps Meanpack actions out of unresolved or foreign workspaces', async () => {
  let tenant: { id: number; slug: string; name: string; enabledCollections: string[] } | null = null
  let lookupFails = false
  let editable = true
  const meanpack = { id: 3, slug: 'meanpack', name: 'Mean Pack', enabledCollections: ['meanpack-websites'] }
  const roomchang = { id: 1, slug: 'roomchang', name: 'Roomchang', enabledCollections: ['pages'] }
  const user = { id: 5, roles: ['editor'], tenants: [{ tenant: 3 }] }
  const activity = { recent: [], unpublished: [], unpublishedTotal: 0, incomplete: false }
  const tenantDoubles = { getTenantByHost: async () => { if (lookupFails) throw Error('Lookup unavailable'); return tenant }, normalizeHost: (host: string) => host }
  const helper = { ...workspace, readMeanpackWebsite: async () => editable ? { id: 7 } : null }
  const payload = { config: { routes: { admin: '/admin' }, globals: [], collections: [{ slug: 'meanpack-websites' }, { slug: 'media' }] } }
  const dashboard = load('PlatformDashboardView', {
    '@payloadcms/ui': { Gutter: ({ children }: { children: React.ReactNode }) => children },
    'next/headers': { headers: async () => new Headers({ host: 'workspace.example.test' }) },
    '@/lib/get-tenant-by-host': tenantDoubles, '@/lib/meanpack-workspace': helper, '@/lib/meanpack-workspace-access': helper,
    '@/lib/site-activity': { gatherActivity: async () => activity },
    './PlatformDashboard': { PlatformDashboard: () => null },
    './SiteActivityDashboard': { SiteActivityDashboard: () => React.createElement('p', null, 'Roomchang preview and Doctor') },
    './MeanpackDashboard': { MeanpackDashboard: ({ websiteId }: { websiteId?: number }) => React.createElement('div', null, 'Mean Pack workspace', websiteId && React.createElement('a', { href: '/admin/collections/meanpack-websites/' + websiteId }, 'Crops')) },
  })
  const nav = load('PlatformNav', {
    'next/link': { default: 'a' }, '@payloadcms/next/rsc': { DefaultNav: () => React.createElement('div', null, 'Default navigation') },
    '@payloadcms/ui/shared': { EntityType: { collection: 'collections' }, groupNavItems: (items: { entity: { slug: string } }[]) => [{ label: 'Website', entities: items.map(({ entity }) => ({ slug: entity.slug, type: 'collections', label: entity.slug })) }] },
    '@payloadcms/translations': { getTranslation: (label: string) => label },
    '@/lib/get-tenant-by-host': tenantDoubles, '@/lib/meanpack-workspace': helper, '@/lib/meanpack-workspace-access': helper,
    '@/lib/stat-pages': { withStatPageLinks: (groups: unknown) => groups },
    '@/lib/content-collections': { isCollectionEntitled: () => true },
    './PlatformBackLink': { PlatformBackLink: () => null },
    './TenantNavigation': { TenantNavigation: ({ groups, environment }: { groups: { items: { href: string; label: string }[] }[]; environment?: { label: string } }) => React.createElement('nav', null, environment?.label, groups.flatMap(g => g.items).map(item => React.createElement('a', { href: item.href, key: item.href }, item.label))) },
  })
  const navigation = async () => renderToStaticMarkup(await nav({ user, payload, i18n: {}, permissions: {}, visibleEntities: { collections: ['meanpack-websites', 'media'] }, req: { headers: new Headers({ host: 'workspace.example.test' }) } }))
  for (const state of [null, roomchang, 'failed'] as const) {
    tenant = state === 'failed' ? null : state; lookupFails = state === 'failed'
    const html = renderToStaticMarkup(await dashboard({ user, payload }))
    assert.doesNotMatch(html, /Roomchang|Doctor|meanpack-websites|preview/i)
    assert.match(html, /workspace/i)
    assert.doesNotMatch(await navigation(), /meanpack-websites/)
  }
  lookupFails = false; tenant = meanpack
  assert.match(renderToStaticMarkup(await dashboard({ user, payload })), /meanpack-websites\/7/)
  assert.match(await navigation(), /meanpack-websites\/7/)
  editable = false
  assert.doesNotMatch(renderToStaticMarkup(await dashboard({ user, payload })), /meanpack-websites/)
  assert.doesNotMatch(await navigation(), /meanpack-websites/)
  tenant = roomchang
  assert.match(renderToStaticMarkup(await dashboard({ user: { ...user, tenants: [{ tenant: 1 }] }, payload })), /Roomchang preview and Doctor/)
})
