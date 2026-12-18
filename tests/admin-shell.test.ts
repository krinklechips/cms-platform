import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { after, before, test } from 'node:test'
import React, { act } from 'react'
import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import ts from 'typescript'
import { workspaceLinks } from '../src/lib/workspace-links'

const { Window } = await import('happy-dom')
const window = new Window({ url: 'https://roomchang.serviettelab.com/admin' })
Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
const { hydrateRoot } = await import('react-dom/client')
after(() => window.happyDOM.abort())

function loadSource(path: string, exports: object, doubles: Record<string, unknown> = {}) {
  const url = new URL(path, import.meta.url)
  const require = createRequire(url)
  const compiled = ts.transpileModule(readFileSync(url, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText
  new Function('require', 'module', 'exports', compiled)((name: string) => name in doubles ? doubles[name] : require(name), { exports }, exports)
}

const brand: { AdminLogo?: React.ComponentType; AdminIcon?: React.ComponentType } = {}
loadSource('../src/components/AdminBrand.tsx', brand)
before(() => {
  assert.ok(brand.AdminLogo)
  assert.ok(brand.AdminIcon)
})
const AdminLogo = brand.AdminLogo!
const AdminIcon = brand.AdminIcon!

test('shared-header menu retains native navigation state, accessible labels and desktop preference behavior', async () => {
  for (const open of [true, false]) for (const mobile of [true, false]) {
    let next: boolean | undefined
    const preferences: unknown[][] = []
    const controls: { SidebarControl?: () => React.ReactElement<React.ComponentProps<'button'>> } = {}
    loadSource('../src/components/SidebarControl.tsx', controls, {
      '@payloadcms/ui': {
        MenuIcon: () => null, useNav: () => ({ navOpen: open, setNavOpen: (value: boolean) => { next = value } }),
        useWindowInfo: () => ({ breakpoints: { l: mobile } }),
        usePreferences: () => ({ setPreference: async (...args: unknown[]) => { preferences.push(args) } }),
      },
    })
    const button = controls.SidebarControl!()
    assert.equal(button.type, 'button')
    assert.equal(button.props['aria-expanded'], open)
    assert.equal(button.props['aria-label'], open ? 'Hide sidebar' : 'Show sidebar')
    assert.equal(button.props['aria-controls'], 'cms-tenant-navigation')
    await button.props.onClick!({} as never)
    assert.equal(next, !open)
    assert.equal(preferences.length, mobile ? 0 : 1)
    if (!mobile) assert.deepEqual(preferences[0].slice(1), [{ open: !open }, true])
  }
})

test('temporary branding lookup failure never removes the tenant workspace menu', async () => {
  const header: { TenantWorkspaceHeader?: (props: object) => Promise<React.ReactNode> } = {}
  loadSource('../src/components/TenantWorkspaceHeader.tsx', header, {
    './SidebarControl': { SidebarControl: () => React.createElement('button', { 'aria-label': 'Show sidebar' }) },
    './TenantNavBanner': { TenantNavBanner: async () => null },
  })
  const html = renderToStaticMarkup(await header.TenantWorkspaceHeader!({}))
  assert.match(html, /cms-workspace-header/)
  assert.match(html, /aria-label="Show sidebar"/)
})

for (const [host, name, src] of [
  ['roomchang.serviettelab.com', 'Roomchang Dental Hospital', '/roomchang-mark.png'],
  ['serviettelab.com', 'Serviette Labs', '/serviette-logo.png'],
]) {
  test(`branding hydrates the server placeholder on ${host} without changing identity`, async () => {
    window.happyDOM.setURL(`https://${host}/admin`)
    const tree = React.createElement(React.Fragment, null, React.createElement(AdminLogo), React.createElement(AdminIcon))
    const html = renderToString(tree)
    assert.doesNotMatch(html, /<img|Roomchang|Serviette/)
    const container = document.createElement('div')
    container.innerHTML = html
    document.body.append(container)
    const hydrationErrors: unknown[] = []
    let root: ReturnType<typeof hydrateRoot> | undefined
    try {
      await act(() => { root = hydrateRoot(container, tree, { onRecoverableError: error => hydrationErrors.push(error) }) })
      const images = [...container.querySelectorAll('img')]
      assert.equal(images.length, 2)
      assert.ok(images.every(image => image.getAttribute('src') === src))
      assert.equal(images[1].alt, name)
      assert.ok(container.textContent?.includes(name) || images[0].alt === name)
      assert.deepEqual(hydrationErrors, [])
    } finally {
      await act(() => root?.unmount())
      container.remove()
    }
  })
}

type FindResult = { docs: Record<string, unknown>[] }
type DashboardProps = {
  payload?: { config?: { routes: { admin: string } }; find: (args: { collection: string }) => Promise<FindResult> }
  user?: { roles?: string[] } | null
  hostTenant?: { id: number | string; name: string } | null
}
const dashboard: { PlatformDashboard?: (props: DashboardProps) => Promise<React.ReactNode> } = {}
loadSource('../src/components/PlatformDashboard.tsx', dashboard, {
  '@payloadcms/ui': { Gutter: ({ children }: { children: React.ReactNode }) => children },
  './OpenTenantContent': { OpenTenantContent: () => null },
})
before(() => { assert.ok(dashboard.PlatformDashboard) })
const PlatformDashboard = dashboard.PlatformDashboard!

const collections: Record<string, FindResult> = {
  tenants: { docs: [
    { id: 1, name: 'Roomchang', slug: 'roomchang', domains: [{ domain: 'roomchang.com' }, { domain: 'roomchang.serviettelab.com' }], subscriptions: [
      { module: 10, active: true }, { module: { id: 11 }, monthlyPrice: 0 }, { module: 12, active: false, monthlyPrice: 900 },
    ] },
    { id: 2, name: 'Other workspace', slug: 'other', subscriptions: [{ module: 10, monthlyPrice: 25 }] },
  ] },
  modules: { docs: [{ id: 10, name: 'Website', defaultMonthlyPrice: 100 }, { id: 11, name: 'Media', defaultMonthlyPrice: 40 }] },
  invoices: { docs: [
    { tenant: 1, status: 'draft' }, { tenant: { id: 1 }, status: 'sent' }, { tenant: 1, status: 'paid' }, { tenant: 2, status: 'paid' },
  ] },
}
const payload = {
  config: { routes: { admin: '/admin' } },
  find: async ({ collection }: { collection: string }) => collections[collection],
}
const superAdmin = { roles: ['super-admin'] }

type LinkProps = { href?: string; prefetch?: boolean; children?: React.ReactNode }
function internalLinks(node: React.ReactNode): React.ReactElement<LinkProps>[] {
  if (Array.isArray(node)) return node.flatMap(internalLinks)
  if (!React.isValidElement<LinkProps>(node)) return []
  return [
    ...(node.props.href?.startsWith('/') ? [node] : []),
    ...internalLinks(node.props.children),
  ]
}

test('HQ reads only tenant identities and makes the appropriate workspace the main action', async () => {
  let reads = 0
  assert.equal(await PlatformDashboard({ payload: { find: async () => { reads++; throw new Error('Unexpected read') } }, user: { roles: ['tenant-admin'] } }), null)
  assert.equal(reads, 0)

  const calls: { collection: string }[] = []
  const tree = await PlatformDashboard({
    payload: { ...payload, find: async args => { calls.push(args); return payload.find(args) } },
    user: superAdmin,
  })
  const html = renderToStaticMarkup(tree)
  assert.deepEqual(calls.map(call => call.collection), ['tenants'])
  assert.deepEqual(calls[0], {
    collection: 'tenants', sort: 'name', select: { name: true, domains: { domain: true } },
    depth: 0, pagination: false, limit: 0, overrideAccess: false, user: superAdmin,
  })
  assert.match(html, /2 tenants/)
  assert.match(html, /href="https:\/\/roomchang\.serviettelab\.com\/workspace-sign-in" aria-label="Open workspace for Roomchang"/)
  assert.doesNotMatch(html, /href="https:\/\/roomchang\.com\/admin"|Invoices|Monthly subscription|1 \/ 1 \/ 1/)
  assert.match(html, /href="\/admin\/collections\/tenants\/1\/details"/)
  assert.match(html, /aria-label="Details for Other workspace" href="\/admin\/collections\/tenants\/2\/details"/)
  assert.ok(internalLinks(tree).every(link => link.type !== 'a' && link.props.prefetch === false))
})

test('HQ workspaces share the native collection presentation and stay keyboard accessible in narrow content areas', { timeout: 90000 }, async t => {
  const { chromiumExecutable, closeTypographyBrowser, typographyPage } = await import('./fixtures/typography-browser')
  if (!chromiumExecutable) { t.skip('Chromium required for workspace layout'); return }
  const { adminHeaderCSS } = await import('./fixtures/admin-header')
  const longHost = 'clinic-with-a-long-name-and-several-specialist-departments.serviettelab.com'
  const previous = process.env.CMS_TRUSTED_ORIGINS
  process.env.CMS_TRUSTED_ORIGINS = [previous, `https://${longHost}`].filter(Boolean).join(',')
  try {
    const tenants = [
      { id: 1, name: 'Roomchang', domains: [{ domain: 'roomchang.serviettelab.com' }] },
      { id: 2, name: 'International Dental Hospital and Specialist Referral Centre', domains: [{ domain: longHost }] },
      { id: 3, name: 'Other workspace', domains: [] },
    ]
    const markup = renderToStaticMarkup(await PlatformDashboard({
      payload: { ...payload, find: async () => ({ docs: tenants }) }, user: superAdmin,
    }))
    assert.ok(markup.includes(longHost))
    for (const [viewportWidth, contentWidth] of [[1440, 1180], [1440, 800], [1440, 650], [1440, 560], [320, 288]]) {
      for (const dark of [false, true]) {
        const html = `<html lang="en" data-theme="${dark ? 'dark' : 'light'}"><head><meta charset="utf-8"></head><body><div id="fixture" style="max-width:${contentWidth}px;margin-inline:auto">${markup}</div><div id="native" class="collection-list" style="position:absolute;visibility:hidden;inline-size:100px"><div class="list-header"><h1 class="list-header__title">Customer sites</h1></div><div class="table"><table><tbody><tr><td>First</td></tr><tr><td>Second</td></tr></tbody></table></div><a href="/admin" class="btn btn--style-primary btn--size-medium">Open workspace</a><a href="/admin" class="btn btn--style-subtle btn--size-medium">Tenant details</a></div></body></html>`
        const page = await typographyPage(html, adminHeaderCSS, viewportWidth)
        try {
          const result = await page.evaluate<{
            rowCount: number; contained: boolean; fullWidth: boolean; nativeHeading: boolean; nativeRows: boolean; nativeActions: boolean; legible: boolean; focusVisible: boolean; wideActionsAligned: boolean; stackedActions: boolean;
          }>(`(() => {
            const directory = document.querySelector('.cms-hq-directory');
            const rows = [...directory.querySelectorAll('.cms-hq-directory__row')];
            const actions = [...directory.querySelectorAll('.cms-hq-directory__actions')];
            const buttons = actions.flatMap(group => [...group.querySelectorAll('a')]);
            const rect = element => element.getBoundingClientRect();
            const within = (element, container) => rect(element).left >= rect(container).left - 1 && rect(element).right <= rect(container).right + 1;
            const noOverflow = element => element.scrollWidth <= element.clientWidth + 1;
            const nativeRows = [...document.querySelectorAll('#native tbody tr')];
            const nativeHeadingStyle = getComputedStyle(document.querySelector('#native h1'));
            const heading = getComputedStyle(directory.querySelector('h1'));
            const headingRect = rect(directory.querySelector('h1'));
            const fixtureRect = rect(document.querySelector('#fixture'));
            const nativeHeading = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight'].every(key => heading[key] === nativeHeadingStyle[key])
              && Math.abs(headingRect.left - fixtureRect.left) <= 1 && Math.abs(headingRect.top - fixtureRect.top) <= 8;
            const nativeRowsMatch = String(getComputedStyle(nativeRows[0]).backgroundColor) !== String(getComputedStyle(nativeRows[1]).backgroundColor)
              && rows.every((row, index) => {
                const style = getComputedStyle(row);
                const gap = index ? rect(row).top - rect(rows[index - 1]).bottom : 0;
                const expected = getComputedStyle(nativeRows[index % 2]);
                const plainEven = index % 2 === 1 && style.backgroundColor === getComputedStyle(document.documentElement).backgroundColor;
                return (style.backgroundColor === expected.backgroundColor || plainEven)
                  && (index % 2 === 1 || style.borderRadius === expected.borderRadius)
                  && ['borderTopWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderRightWidth'].every(side => parseFloat(style[side]) === 0)
                  && (index === 0 || (gap >= 0 && gap <= 4));
              });
            const actionDifferences = buttons.flatMap(button => {
              const primary = button.getAttribute('aria-label')?.startsWith('Open workspace for');
              const expected = getComputedStyle(document.querySelector('#native ' + (primary ? '.btn--style-primary' : '.btn--style-subtle')));
              const style = getComputedStyle(button);
              return ['fontFamily', 'fontSize', 'borderRadius', 'backgroundColor', 'color'].filter(key => style[key] !== expected[key]).map(key => ({ button: button.textContent, key, actual: style[key], expected: expected[key] }));
            });
            const focusVisible = buttons.every(button => {
              const originalShadow = getComputedStyle(button).boxShadow;
              button.focus();
              const style = getComputedStyle(button);
              return document.activeElement === button && button.matches(':focus-visible') && ((style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || (style.boxShadow !== 'none' && style.boxShadow !== originalShadow));
            });
            const openButtons = buttons.filter(button => button.getAttribute('aria-label')?.startsWith('Open workspace for'));
            const detailButtons = buttons.filter(button => button.getAttribute('aria-label')?.startsWith('Details for'));
            const contained = within(directory, document.querySelector('#fixture')) && noOverflow(directory)
              && rows.every(row => within(row, directory) && noOverflow(row))
              && actions.every(group => within(group, group.closest('.cms-hq-directory__row')) && noOverflow(group)
                && [...group.querySelectorAll('a')].every(button => within(button, group)))
              && document.documentElement.scrollWidth <= innerWidth + 1;
            const legible = rows.every(row => parseFloat(getComputedStyle(row.querySelector('h2')).fontSize) >= 14
              && parseFloat(getComputedStyle(row.querySelector('.cms-hq-directory__identity p')).fontSize) >= 12)
              && buttons.every(button => parseFloat(getComputedStyle(button).fontSize) >= 12 && rect(button).height >= 44);
            const stackedActions = actions.every(group => {
              const identity = group.closest('.cms-hq-directory__row').querySelector('.cms-hq-directory__identity');
              return rect(group).top >= rect(identity).bottom;
            });
            const alignedPairs = actions.filter(group => group.querySelectorAll('a').length === 2).every(group => {
              const [details, open] = group.querySelectorAll('a');
              return Math.abs(rect(details).top - rect(open).top) <= 1;
            });
            return {
              rowCount: rows.length, nativeHeading, nativeRows: nativeRowsMatch, nativeActions: actionDifferences.length === 0, actionDifferences, focusVisible, contained, legible, stackedActions,
              fullWidth: Math.abs(rect(directory).width - rect(document.querySelector('#fixture')).width) <= 1,
              wideActionsAligned: alignedPairs && Math.abs(rect(openButtons[0]).right - rect(openButtons[1]).right) <= 1
                && detailButtons.every(button => Math.abs(rect(button).left - rect(detailButtons[0]).left) <= 1),
            };
          })()`)
          const context = `${viewportWidth}px viewport, ${contentWidth}px content, ${dark ? 'dark' : 'light'}`
          t.diagnostic(JSON.stringify({ context, ...result }))
          assert.equal(result.rowCount, 3, context)
          assert.equal(result.contained, true, context)
          assert.equal(result.nativeHeading, true, context)
          assert.equal(result.nativeRows, true, context)
          assert.equal(result.nativeActions, true, context)
          assert.equal(result.legible, true, context)
          assert.equal(result.focusVisible, true, context)
          assert.equal(result.fullWidth, true, context)
          if (contentWidth === 1180) assert.equal(result.wideActionsAligned, true, context)
          if (contentWidth <= 560) assert.equal(result.stackedActions, true, context)
        } finally { await page.close() }
      }
    }
  } finally {
    if (previous === undefined) delete process.env.CMS_TRUSTED_ORIGINS
    else process.env.CMS_TRUSTED_ORIGINS = previous
    await closeTypographyBrowser()
  }
})

test('HQ Customer Sites logos fit without cropping or a long filename inflating the cell', { timeout: 90000 }, async t => {
  const { chromiumExecutable, closeTypographyBrowser, typographyPage } = await import('./fixtures/typography-browser')
  if (!chromiumExecutable) { t.skip('Chromium required for logo cell layout'); return }
  const { adminHeaderCSS } = await import('./fixtures/admin-header')
  const filename = 'fb71808f-eb45-4b88-ade3-a337f8b7d80e-meanpack-logo-official.webp'
  // Match the shipped upload relationship cell, including the native thumbnail and full filename.
  const collection = (slug: string) => `<div class="collection-list collection-list--${slug}"><div class="table"><table><tbody><tr><td class="cell-logo"><div class="file"><div class="file__thumbnail thumbnail thumbnail--size-small"><img alt="Logo" width="128" height="32"></div><span class="file__filename">${filename}</span></div></td></tr></tbody></table></div></div>`
  try {
    for (const hq of [true, false]) {
      const html = `<html lang="en" data-theme="light" dir="ltr"><head><meta charset="utf-8"></head><body>${hq ? '<nav class="cms-hq-nav"></nav>' : ''}${collection('tenants')}${collection('other')}</body></html>`
      const page = await typographyPage(html, adminHeaderCSS, 1024)
      try {
        const result = await page.evaluate<{
          tenants: { width: number; height: number; objectFit: string; ellipsis: boolean; cappedWidth: boolean; fullFilename: string };
          other: { objectFit: string; ellipsis: boolean };
        }>(`(() => {
          const logo = slug => {
            const file = document.querySelector('.collection-list--' + slug + ' .file');
            const thumbnail = file.querySelector('.file__thumbnail');
            const filename = file.querySelector('.file__filename');
            const bounds = thumbnail.getBoundingClientRect();
            const style = getComputedStyle(filename);
            return {
              width: bounds.width, height: bounds.height, objectFit: getComputedStyle(thumbnail.querySelector('img')).objectFit,
              ellipsis: style.overflowX === 'hidden' && style.textOverflow === 'ellipsis' && filename.scrollWidth > filename.clientWidth,
              cappedWidth: filename.clientWidth <= parseFloat(getComputedStyle(document.documentElement).fontSize) * 12 + 1,
              fullFilename: filename.textContent,
            };
          };
          return { tenants: logo('tenants'), other: logo('other') };
        })()`)
        assert.equal(result.tenants.fullFilename, filename)
        assert.equal(result.tenants.objectFit, hq ? 'contain' : 'cover')
        assert.equal(result.tenants.ellipsis, hq)
        if (hq) {
          assert.equal(result.tenants.cappedWidth, true)
          assert.ok(Math.abs(result.tenants.width - 36) <= 1)
          assert.ok(Math.abs(result.tenants.height - 36) <= 1)
        }
        assert.equal(result.other.objectFit, 'cover')
        assert.equal(result.other.ellipsis, false)
      } finally { await page.close() }
    }
  } finally { await closeTypographyBrowser() }
})

test('a scoped tenant workspace preserves its existing summary without showing other tenants', async () => {
  const scoped = renderToStaticMarkup(await PlatformDashboard({ payload, user: superAdmin, hostTenant: { id: '1', name: 'Roomchang' } }))
  assert.match(scoped, /Roomchang.*workspace/)
  assert.doesNotMatch(scoped, /Other workspace|tenants\/2/)
  assert.match(scoped, /\$100/)
  assert.match(scoped, /Website/)
  assert.match(scoped, /Media/)
  assert.match(scoped, /1 \/ 1 \/ 1/)
})

test('failed HQ reads show an unavailable state instead of an empty directory', async () => {
  const tree = await PlatformDashboard({ payload: { ...payload, find: async () => { throw new Error('Database unavailable') } }, user: superAdmin })
  assert.match(renderToStaticMarkup(tree), /role="alert">Workspaces are unavailable/)
})

test('workspace URL selection excludes the platform origin and ambiguous CMS domains', () => {
  const links = workspaceLinks([
    { id: 1, domains: [{ domain: 'serviettelab.com' }, { domain: 'shared.example' }, { domain: 'enoch.example' }] },
    { id: 2, domains: [{ domain: 'shared.example' }, { domain: 'tenant.example' }] },
    { id: 3, domains: [{ domain: 'https://enoch.example' }] },
  ], { NODE_ENV: 'production', CMS_TRUSTED_ORIGINS: 'https://shared.example,https://enoch.example' })
  assert.deepEqual([...links], [[1, { href: 'https://enoch.example/workspace-sign-in', host: 'enoch.example' }]])
})

test('tenant details use saved subscriptions and count only the selected tenant’s invoices', async () => {
  type TenantViewFixture = {
    doc: Record<string, unknown>
    initPageResult: { req: { payload: object; user: { roles: string[] } } }
  }
  const details: { TenantDetailsView?: (props: TenantViewFixture) => Promise<React.ReactNode> } = {}
  loadSource('../src/components/TenantDetailsView.tsx', details, {
    '@payloadcms/ui': { Gutter: ({ children }: { children: React.ReactNode }) => children },
    './OpenTenantContent': { OpenTenantContent: () => null },
  })
  const queryRequests: Record<string, unknown>[] = []
  const req = { user: superAdmin, payload: {
    config: { routes: { admin: '/admin' } },
    find: async (args: Record<string, unknown>) => { queryRequests.push(args); return collections.modules },
    count: async (args: { where: { status: { equals: string } } }) => {
      queryRequests.push(args)
      return { totalDocs: args.where.status.equals === 'paid' ? 2 : 0 }
    },
  } }
  const doc = collections.tenants.docs[0]
  assert.equal(await details.TenantDetailsView!({ doc, initPageResult: { req: { ...req, user: { roles: ['tenant-admin'] } } } }), null)
  assert.equal(queryRequests.length, 0)
  const markup = renderToStaticMarkup(await details.TenantDetailsView!({ doc, initPageResult: { req } }))
  assert.equal(queryRequests.length, 4)
  assert.deepEqual(queryRequests[0].where, { id: { in: [10, 11] } })
  for (const args of queryRequests.slice(1)) {
    assert.equal(args.collection, 'invoices')
    assert.equal((args.where as { tenant: { equals: number } }).tenant.equals, 1)
    assert.equal(args.overrideAccess, false)
    assert.equal(args.req, req)
  }
  assert.match(markup, /Website.*\$100\.00 \/ mo/)
  assert.match(markup, /Media.*\$0\.00 \/ mo/)
  assert.match(markup, /Monthly subscription<\/dt><dd>\$100\.00/)
  assert.match(markup, /Paid<\/dt><dd>2/)
  assert.match(markup, /href="\/admin\/collections\/invoices\?where%5Btenant%5D%5Bequals%5D=1"/)
})

test('platform navigation preserves destinations, highlights the current section and never prefetches logout', async () => {
  type HQNavigationProps = { links: [string, string][] }
  const hqNavigation: { HQNavigation?: (props: HQNavigationProps) => React.ReactNode } = {}
  let pathname = '/admin'
  loadSource('../src/components/HQNavigation.tsx', hqNavigation, {
    'next/navigation': { usePathname: () => pathname },
  })
  const navigation: { PlatformNav?: (props: { user: { roles: string[] }; req: { headers: Headers } }) => Promise<React.ReactNode> } = {}
  loadSource('../src/components/PlatformNav.tsx', navigation, {
    '@payloadcms/next/rsc': {}, '@payloadcms/ui/shared': {}, '@payloadcms/translations': {},
    '@/lib/get-tenant-by-host': { normalizeHost: (host: string) => host },
    './TenantNavigation': {}, './TenantNavBanner': {}, './PlatformBackLink': {}, '@/lib/stat-pages': {},
    './HQNavigation': hqNavigation,
  })
  assert.ok(navigation.PlatformNav)
  assert.ok(hqNavigation.HQNavigation)
  const sidebar = await navigation.PlatformNav({ user: superAdmin, req: { headers: new Headers({ host: 'serviettelab.com' }) } })
  assert.ok(React.isValidElement<HQNavigationProps>(sidebar))
  assert.equal(sidebar.type, hqNavigation.HQNavigation)
  const renderLinks = () => internalLinks(hqNavigation.HQNavigation!(sidebar.props)) as React.ReactElement<LinkProps & React.AriaAttributes>[]
  const links = renderLinks()
  assert.deepEqual(links.map(link => link.props.href), [
    '/admin', '/admin/collections/tenants', '/admin/collections/modules', '/admin/collections/enoch-pages', '/admin/collections/seo-keyword-plans',
    '/admin/collections/invoices', '/admin/collections/users', '/admin/logout',
  ])
  assert.equal(links.find(link => link.props.href === '/admin/collections/tenants')?.props.children, 'Customer Sites')
  for (const link of links) {
    assert.notEqual(link.type, 'a')
    assert.equal(link.props.prefetch, false)
  }
  for (const [route, activeHref] of [
    ['/admin', '/admin'],
    ['/admin/', '/admin'],
    ['/admin/collections/tenants', '/admin/collections/tenants'],
    ['/admin/collections/tenants/1/details', '/admin/collections/tenants'],
    ['/admin/collections/modules/1', '/admin/collections/modules'],
    ['/admin/collections/enoch-pages/1', '/admin/collections/enoch-pages'],
    ['/admin/collections/seo-keyword-plans/1', '/admin/collections/seo-keyword-plans'],
    ['/admin/collections/invoices', '/admin/collections/invoices'],
    ['/admin/collections/users/1', '/admin/collections/users'],
    ['/admin/collections/tenants-archived', null],
    ['/admin/account', null],
    ['/admin/logout', null],
  ] as const) {
    pathname = route
    assert.deepEqual(renderLinks().filter(link => link.props['aria-current'] === 'page').map(link => link.props.href), activeHref ? [activeHref] : [], route)
  }
})

test('portal and tenant banner keep their branded admin destination without prefetching', async () => {
  let hostTenant: { name: string; slug: string; logoUrl: string } | null = { name: 'Roomchang', slug: 'roomchang', logoUrl: '/roomchang-mark.png' }
  const doubles = {
    'next/headers': { headers: async () => new Headers({ host: 'roomchang.example' }) },
    'next/headers.js': { headers: async () => new Headers({ host: 'roomchang.example' }) },
    '@/lib/get-tenant-by-host': { getTenantByHost: async () => hostTenant },
    '@/payload.config': {}, payload: { getPayload: async () => ({}) },
  }
  const portal: { default?: () => Promise<React.ReactNode> } = {}
  const banner: { TenantNavBanner?: (props: { payload: object }) => Promise<React.ReactNode> } = {}
  loadSource('../src/app/(frontend)/page.tsx', portal, doubles)
  loadSource('../src/components/TenantNavBanner.tsx', banner, doubles)
  assert.ok(portal.default)
  assert.ok(banner.TenantNavBanner)
  const trees = [await portal.default(), await banner.TenantNavBanner({ payload: {} })]
  hostTenant = null
  trees.push(await portal.default())
  hostTenant = { name: 'Other tenant', slug: 'other-tenant', logoUrl: '/other-logo.png' }
  trees.push(await portal.default())
  for (const tree of trees) {
    const links = internalLinks(tree)
    assert.equal(links.length, 1)
    assert.equal(links[0].props.href, '/admin')
    assert.equal(links[0].props.prefetch, false)
    assert.notEqual(links[0].type, 'a')
  }
  const roomchangPortal = renderToStaticMarkup(trees[0])
  assert.match(roomchangPortal, /Roomchang.*Staff sign in/)
  assert.doesNotMatch(roomchangPortal, /Content portal/)
  assert.match(renderToStaticMarkup(trees[1]), /Roomchang dashboard.*Preview workspace/)
  assert.match(renderToStaticMarkup(trees[2]), /Serviette Labs.*Sign in/)
  assert.match(renderToStaticMarkup(trees[3]), /Other tenant.*Content portal.*Staff sign in/)
})

test('incomplete activity retains its retry and preview-only publishing warning', () => {
  const activity: { SiteActivityDashboard?: typeof import('../src/components/SiteActivityDashboard').SiteActivityDashboard } = {}
  loadSource('../src/components/SiteActivityDashboard.tsx', activity, {
    '@payloadcms/ui': { Gutter: ({ children }: { children: React.ReactNode }) => children },
    '@/lib/site-pages': { UNMODELED_PAGES: [] },
  })
  assert.ok(activity.SiteActivityDashboard)
  const props = { previewUrl: 'https://preview.example.test/en', recent: [], unpublished: [], unpublishedTotal: 0, incomplete: true }
  const html = renderToStaticMarkup(React.createElement(activity.SiteActivityDashboard, props))
  assert.match(html, /Publishing: Preview only/)
  assert.match(html, /Publishing status is not verified/)
  assert.match(html, /href="\/admin">Retry/)
  assert.match(html, /Recent edits unavailable/)
  assert.match(html, /Draft status unavailable/)
})

type SwitcherProps = {
  payload: {
    config: { routes: { admin: string } }
    find: () => Promise<{ docs: { id: number; name: string; domains: { domain: string }[] }[] }>
  }
  user?: { roles?: string[] } | null
}

test('manager workspace switcher links only validated workspaces and retains tenant management for other tenants', async () => {
  const exports: { PlatformBackLink?: (props: SwitcherProps) => Promise<React.ReactNode> } = {}
  let resolvedHost: string | undefined
  loadSource('../src/components/PlatformBackLink.tsx', exports, {
    'next/headers': { headers: async () => new Headers({ host: 'roomchang.serviettelab.com', 'x-forwarded-host': 'cms.example' }) },
    '@/lib/get-tenant-by-host': { getTenantIdentityByHost: async (_payload: unknown, host: string) => { resolvedHost = host; return { id: 1 } } },
    '@/lib/cms-browser-security': {
      cmsRequestHost: (headers: Headers) => headers.get('host'),
      cmsPublicOrigin: () => 'https://serviettelab.com',
      trustedCMSOrigins: () => [
        'https://serviettelab.com', 'https://roomchang.serviettelab.com', 'https://wearenoch.serviettelab.com', 'https://shared.example',
      ],
    },
  })
  const payload = {
    config: { routes: { admin: '/admin' } },
    find: async () => ({ docs: [
      { id: 1, name: 'Roomchang', domains: [{ domain: 'roomchang.serviettelab.com' }] },
      { id: 2, name: 'ENOCH', domains: [{ domain: 'wearenoch.com' }, { domain: 'wearenoch.serviettelab.com' }] },
      { id: 3, name: 'Other tenant', domains: [{ domain: 'other.example' }] },
      { id: 4, name: 'Shared host A', domains: [{ domain: 'shared.example' }] },
      { id: 5, name: 'Shared host B', domains: [{ domain: 'shared.example' }] },
    ] }),
  }
  const html = renderToStaticMarkup(await exports.PlatformBackLink!({ payload, user: superAdmin }))
  assert.equal(resolvedHost, 'roomchang.serviettelab.com')
  assert.match(html, /<details class="cms-workspace-switcher"><summary>Switch workspace<\/summary>/)
  assert.match(html, /href="https:\/\/serviettelab\.com\/admin\/collections\/tenants">Manage tenants/)
  assert.match(html, /aria-current="true">Roomchang/)
  assert.match(html, /href="https:\/\/wearenoch\.serviettelab\.com\/workspace-sign-in">ENOCH/)
  assert.match(html, /href="https:\/\/serviettelab\.com\/admin\/collections\/tenants\/3" aria-label="Manage Other tenant"/)
  assert.match(html, /href="https:\/\/serviettelab\.com\/admin\/collections\/tenants\/4" aria-label="Manage Shared host A"/)
  assert.doesNotMatch(html, /href="https:\/\/(?:roomchang\.serviettelab\.com|wearenoch\.com|other\.example|shared\.example)\//)

  const { chromiumExecutable, closeTypographyBrowser, typographyPage } = await import('./fixtures/typography-browser')
  if (!chromiumExecutable) return
  const { adminHeaderCSS, adminHeaderMarkup } = await import('./fixtures/admin-header')
  try {
    for (const width of [320, 1440]) {
      const markup = (await adminHeaderMarkup('English', true, width === 320))
        .replace('<div class="cms-nav-footer">', html + '<div class="cms-nav-footer">')
      const page = await typographyPage(markup, adminHeaderCSS, width)
      const geometry = await page.evaluate<{ focused: boolean; opened: boolean; contained: boolean; summaryHeight: number }>(`(() => {
        const panel = document.querySelector('.cms-workspace-switcher')
        const summary = panel.querySelector('summary')
        const nav = panel.closest('.cms-tenant-nav').getBoundingClientRect()
        summary.focus()
        summary.click()
        const panelRect = panel.getBoundingClientRect()
        return {
          focused: document.activeElement === summary,
          opened: panel.open,
          contained: panelRect.left >= nav.left && panelRect.right <= nav.right && panel.scrollWidth <= Math.ceil(panel.clientWidth),
          summaryHeight: summary.getBoundingClientRect().height
        }
      })()`)
      assert.equal(geometry.focused, true)
      assert.equal(geometry.opened, true)
      assert.equal(geometry.contained, true)
      assert.ok(geometry.summaryHeight >= 40)
      await page.close()
    }
  } finally { await closeTypographyBrowser() }
})

test('workspace switcher skips ordinary accounts and unknown workspaces and keeps the management link when listing fails', async () => {
  const exports: { PlatformBackLink?: (props: SwitcherProps) => Promise<React.ReactNode> } = {}
  let tenantResolves = false
  let hostReads = 0
  let listReads = 0
  loadSource('../src/components/PlatformBackLink.tsx', exports, {
    'next/headers': { headers: async () => new Headers({ host: 'roomchang.serviettelab.com' }) },
    '@/lib/get-tenant-by-host': {
      getTenantIdentityByHost: async () => { hostReads++; return tenantResolves ? { id: 1 } : null },
    },
    '@/lib/cms-browser-security': {
      cmsRequestHost: (headers: Headers) => headers.get('host'),
      cmsPublicOrigin: () => 'https://serviettelab.com',
      trustedCMSOrigins: () => ['https://serviettelab.com'],
    },
  })
  const payload = {
    config: { routes: { admin: '/admin' } },
    find: async () => { listReads++; throw new Error('Unavailable') },
  }
  assert.equal(await exports.PlatformBackLink!({ payload, user: { roles: ['tenant-admin'] } }), null)
  assert.equal(hostReads, 0)
  assert.equal(await exports.PlatformBackLink!({ payload, user: superAdmin }), null)
  assert.equal(listReads, 0)

  tenantResolves = true
  const html = renderToStaticMarkup(await exports.PlatformBackLink!({ payload, user: superAdmin }))
  assert.match(html, /href="https:\/\/serviettelab\.com\/admin\/collections\/tenants">Manage tenants/)
  assert.equal(listReads, 1)
})
