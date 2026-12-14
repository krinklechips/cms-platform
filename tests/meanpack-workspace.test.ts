import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { gatherActivity } from '../src/lib/site-activity'
import { isNavigationItemActive } from '../src/lib/navigation-state'

const workspace = async () => ({ ...await import('../src/lib/meanpack-workspace'), ...await import('../src/lib/meanpack-workspace-access') })

test('Meanpack destinations are tenant-specific and never use Roomchang preview settings', async () => {
  const { getMeanpackWorkspace } = await workspace()
  const env = { MEANPACK_SITE_URL: 'https://meanpack-preview.example.test/', DUMMY_SITE_URL: 'https://roomchang-preview.example.test' }
  assert.equal(getMeanpackWorkspace('roomchang', env), null)
  assert.equal(getMeanpackWorkspace('unknown', env), null)
  const own = getMeanpackWorkspace('meanpack', env)!
  assert.equal(own.siteUrl, 'https://meanpack.com')
  assert.equal(own.previewUrl, 'https://meanpack-preview.example.test')
  assert.match(own.environmentLabel, /Mean Pack/)
  assert.doesNotMatch(own.environmentDescription, /roomchang|preview only/i)
  for (const site of ['', 'https://user:password@example.test', 'https://example.test/?secret=x', 'http://example.test', 'https://example.test/path', 'https://unrelated.example', env.DUMMY_SITE_URL, 'https://roomchang-sandbox.vercel.app']) {
    assert.equal(getMeanpackWorkspace('meanpack', { ...env, MEANPACK_SITE_URL: site })!.previewUrl, undefined)
  }
  assert.equal(getMeanpackWorkspace('meanpack', { DUMMY_SITE_URL: env.DUMMY_SITE_URL })!.previewUrl, undefined)
  assert.equal(getMeanpackWorkspace('meanpack', { NODE_ENV: 'production', MEANPACK_SITE_URL: 'https://meanpack-cms-preview-krinklechips.vercel.app' })!.previewUrl, 'https://meanpack-cms-preview-krinklechips.vercel.app')
})

test('Meanpack navigation uses only permission-filtered entries and the persisted singleton ID', async () => {
  const { meanpackNavigation, meanpackContentHref } = await workspace()
  const groups = [{ label: 'Website', items: [
    { id: 'nav-meanpack-websites', label: 'Mean Pack website', href: '/manage/collections/meanpack-websites' },
    { id: 'nav-media', label: 'Images & Files', href: '/manage/collections/media' },
  ] }]
  const before = structuredClone(groups)
  const result = meanpackNavigation(groups, 7, '/manage', 'kh')
  const [pages, shared] = result
  const adminPath = '/manage/collections/meanpack-websites/7'
  assert.deepEqual(pages.items.map(item => new URL(item.href, 'https://cms.example.test').searchParams.get('meanpackPage')),
    ['home', 'products', 'services', 'facility', 'quality', 'gallery', 'about', 'partnerships', 'privacy'])
  assert.equal(pages.items[0].href, adminPath + '?locale=kh&meanpackPage=home')
  assert.equal(pages.items[0].sameDocument, true)
  assert.deepEqual(shared.items.map(item => item.label), [
    'Navigation & enquiry text', 'Buyer enquiries & business identity', 'All website content', 'Photos & files',
  ])
  assert.ok(isNavigationItemActive(adminPath, pages.items[1].href, 'meanpackPage=products&locale=cn'))
  assert.ok(!isNavigationItemActive(adminPath, pages.items[0].href, 'meanpackPage=products&locale=cn'))
  assert.ok(!isNavigationItemActive(adminPath, shared.items[2].href, 'meanpackPage=products&locale=cn'))
  assert.ok(isNavigationItemActive(adminPath, shared.items[0].href, 'meanpackSection=shared&locale=kh'))
  assert.deepEqual(groups, before)
  assert.deepEqual(meanpackNavigation([], 7), [])
  assert.deepEqual(meanpackNavigation(groups, undefined).flatMap(g => g.items).map(x => x.id), ['nav-media'])
  assert.equal(meanpackNavigation([{ ...groups[0], items: [groups[0].items[1]] }], 7)[0].items.length, 1)
  const url = new URL(meanpackContentHref(7, 'crops', '/manage', 'kh'), 'https://cms.example.test')
  assert.equal(url.pathname, '/manage/collections/meanpack-websites/7')
  assert.equal(url.searchParams.get('meanpackSection'), 'crops')
  assert.equal(url.searchParams.get('locale'), 'kh')
})

test('workspace reads respect tenant entitlement and editor access and reject foreign or duplicate singleton results', async () => {
  const { readMeanpackWebsite } = await workspace()
  const tenant = { id: 3, slug: 'meanpack', enabledCollections: ['meanpack-websites'] }
  const user = { id: 5 }
  let reads = 0
  let docs: unknown[] = [{ id: 7, tenant: 3 }]
  const { en } = await import('@payloadcms/translations/languages/en')
  const payload = { config: { admin: { user: 'users' }, i18n: { fallbackLanguage: 'en', supportedLanguages: { en } } },
    collections: { 'meanpack-websites': { config: { access: { update: () => true } } } },
    findByID: async () => docs[0], find: async (args: Record<string, unknown>) => {
    reads++
    assert.equal(args.overrideAccess, false)
    assert.equal(args.user, user)
    assert.equal(args.depth, 0)
    assert.equal(args.fallbackLocale, false)
    assert.deepEqual(args.where, { tenant: { equals: 3 } })
    return { docs }
  } }
  assert.equal((await readMeanpackWebsite(payload as never, tenant, user as never))?.id, 7)
  docs = [{ id: 1, tenant: 1 }]
  assert.equal(await readMeanpackWebsite(payload as never, tenant, user as never), null)
  docs = [{ id: 7, tenant: 3 }, { id: 8, tenant: 3 }]
  assert.equal(await readMeanpackWebsite(payload as never, tenant, user as never), null)
  const before = reads
  assert.equal(await readMeanpackWebsite(payload as never, { ...tenant, enabledCollections: [] }, user as never), null)
  assert.equal(await readMeanpackWebsite(payload as never, tenant, null), null)
  assert.equal(reads, before)
})

test('Meanpack activity only queries its entitled website, retaining normal tenant/access filters', async () => {
  const calls: Record<string, unknown>[] = []
  const payload = { collections: Object.fromEntries(['meanpack-websites', 'pages'].map(slug => [slug, { config: { versions: { drafts: true }, admin: {} } }])),
    find: async (args: Record<string, unknown>) => { calls.push(args); return { docs: [], totalDocs: 0 } } }
  const user = { id: 5 }
  await gatherActivity(payload as never, 3, user as never, ['meanpack-websites'])
  assert.equal(calls.length, 2)
  for (const call of calls) {
    assert.equal(call.collection, 'meanpack-websites')
    assert.equal(call.overrideAccess, false)
    assert.equal(call.user, user)
    assert.match(JSON.stringify(call.where), /"tenant":\{"equals":3\}/)
  }
})

function component(file: string, name: string) {
  const source = new URL('../src/components/' + file, import.meta.url)
  const require = createRequire(source)
  const output = { exports: {} as Record<string, React.ComponentType<Record<string, unknown>>> }
  const code = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText
  new Function('require', 'module', 'exports', code)((id: string) => {
    if (id === '@payloadcms/ui') return { Gutter: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children) }
    if (id === 'next/link') return function LinkMock({ children, prefetch: _prefetch, ...props }: Record<string, unknown>) { return React.createElement('a', props, children as React.ReactNode) }
    if (id.startsWith('@/')) return require('../' + id.slice(2))
    return require(id)
  }, output, output.exports)
  return output.exports[name]
}

test('Meanpack dashboard describes its business, while Roomchang keeps its existing activity dashboard', async () => {
  const { getMeanpackWorkspace } = await workspace()
  const activity = { recent: [], unpublished: [], unpublishedTotal: 0, incomplete: false }
  const own = renderToStaticMarkup(React.createElement(component('MeanpackDashboard.tsx', 'MeanpackDashboard'), {
    ...activity, workspace: getMeanpackWorkspace('meanpack', {}), tenantName: 'Mean Pack', websiteId: 7,
  }))
  for (const text of ['Website pages', 'Home page', 'Products', 'Packing facility', 'Quality', 'Gallery', 'Partnerships', 'Privacy', 'Publish']) assert.match(own, new RegExp(text, 'i'))
  assert.match(own, /https:\/\/meanpack\.com/)
  assert.match(own, /meanpack-websites\/7/)
  assert.doesNotMatch(own, /doctor|patient|roomchang|not connected|preview only/i)
  const legacy = renderToStaticMarkup(React.createElement(component('SiteActivityDashboard.tsx', 'SiteActivityDashboard'), {
    ...activity, tenantName: 'Roomchang', previewUrl: 'https://roomchang-preview.example.test', siteUrl: 'https://www.roomchang.com',
  }))
  for (const text of ['Publishing: Preview only', 'Doctor', 'Patient testimonial', 'roomchang-preview.example.test']) assert.match(legacy, new RegExp(text))
})
