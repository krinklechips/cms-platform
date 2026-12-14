import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload } from 'payload'
import { loadPayloadConfig } from './helpers/load-payload-config'
import englishInterface from '../src/collections/meanpack-interface-copy.json'
import { getPreviewUrl } from '../src/lib/preview-routes'
import type { MeanpackWebsite, Page, User } from '../src/payload-types'

test('actual tenant editors only receive previews for the configured tenant and saved document owner', { timeout: 120000 }, async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cms-preview-isolation-'))
  const keys = ['DATABASE_URI', 'PAYLOAD_SECRET', 'DUMMY_SITE_URL', 'DUMMY_SITE_TENANT_ID', 'PREVIEW_SECRET',
    'MEANPACK_SITE_URL', 'MEANPACK_PREVIEW_SECRET', 'MEANPACK_TENANT_ID', 'NODE_ENV'] as const
  const environment: Record<string, string | undefined> = process.env
  const previous = Object.fromEntries(keys.map(key => [key, environment[key]]))
  Object.assign(process.env, { DATABASE_URI: `file:${path.join(dir, 'fixture.db')}`, PAYLOAD_SECRET: 'isolated-preview-test-only',
    DUMMY_SITE_URL: 'https://preview.example.test', PREVIEW_SECRET: 'synthetic-local-preview-secret-only',
    MEANPACK_SITE_URL: 'https://meanpack-preview.example.test/', MEANPACK_PREVIEW_SECRET: 'meanpack-fixture &?' })
  const original = await loadPayloadConfig()
  const cms = await getPayload({ key: randomUUID(), config: { ...original, telemetry: false,
    db: sqliteAdapter({ client: { url: process.env.DATABASE_URI! }, transactionOptions: {} }) as typeof original.db,
    typescript: { ...original.typescript, autoGenerate: false },
  } })
  try {
    const tenants: { id: number | string }[] = []
    const editors: (User & { collection: 'users' })[] = []
    const pages: Page[] = []
    const websites: MeanpackWebsite[] = []
    for (let index = 0; index < 2; index++) {
      const tenant = await cms.db.create({ collection: 'tenants', data: { name: `Tenant ${index}`, slug: `preview-fixture-${index}`, enabledCollections: ['pages', 'meanpack-websites'] } })
      tenants.push(tenant)
      const editor = { ...await cms.create({ collection: 'users', data: { email: `preview-${index}@example.invalid`, password: 'isolated-preview-password-1234',
        roles: ['editor'], tenants: [{ tenant: tenant.id }] } as never }), collection: 'users' as const }
      editors.push(editor)
      pages.push(await cms.create({ collection: 'pages', user: editor, overrideAccess: false, locale: 'en',
        data: { tenant: tenant.id, title: `Private page ${index}`, _status: 'draft' } as never }))
      websites.push(await cms.create({ collection: 'meanpack-websites', user: editor, overrideAccess: false,
        locale: 'en', draft: true, data: { tenant: tenant.id, name: `Private website ${index}` } as never }))
    }
    const owner = { ...await cms.create({ collection: 'users', data: { email: 'preview-owner@example.invalid', password: 'isolated-preview-password-1234', roles: ['super-admin'] } as never }), collection: 'users' as const }
    process.env.DUMMY_SITE_TENANT_ID = String(tenants[0].id)
    process.env.MEANPACK_TENANT_ID = String(tenants[1].id)
    const preview = async (user: typeof owner | null, data: Page | Record<string, unknown>, code = 'en') => getPreviewUrl({
      data, locale: { code }, collectionConfig: cms.collections.pages.config,
      req: await createLocalReq({ user: user ?? undefined, locale: code as 'en' | 'kh' | 'cn' }, cms),
    } as Parameters<typeof getPreviewUrl>[0])
    const meanpackPreview = async (user: typeof owner | null, data: MeanpackWebsite | Record<string, unknown>, code = 'en', headers?: Headers) => getPreviewUrl({
      data, locale: { code }, collectionConfig: cms.collections['meanpack-websites'].config,
      req: await createLocalReq({ req: { headers }, user: user ?? undefined, locale: code as 'en' | 'kh' | 'cn' }, cms),
    } as Parameters<typeof getPreviewUrl>[0])

    await t.test('another tenant cannot obtain a Roomchang grant by supplying their own or forged tenant data', async () => {
      for (const code of ['en', 'kh', 'cn']) {
        assert.equal(await preview(editors[1], pages[1], code), null)
        assert.equal(await preview(editors[1], { ...pages[1], tenant: tenants[0].id }, code), null)
        assert.equal(await preview(editors[1], pages[0], code), null)
      }
    })
    await t.test('both authorized staff and platform owner preview the actual saved page in all locales', async () => {
      for (const user of [editors[0], owner]) for (const code of ['en', 'kh', 'cn']) {
        const url = new URL((await preview(user, pages[0], code))!)
        assert.equal(url.origin, 'https://preview.example.test')
        assert.equal(url.searchParams.get('secret'), process.env.PREVIEW_SECRET)
        assert.equal(url.searchParams.get('redirect'), `/${code}/${pages[0].slug}`)
      }
    })
    await t.test('platform privileges or forged form ownership cannot turn a foreign saved page into a configured-tenant preview', async () => {
      assert.equal(await preview(owner, { ...pages[1], tenant: tenants[0].id }), null)
      assert.equal(await preview(editors[0], { ...pages[1], tenant: tenants[0].id }), null)
      assert.equal(await preview(null, pages[0]), null)
      assert.equal(await preview(editors[0], { tenant: tenants[0].id, slug: 'unsaved-page' }), null)
      assert.equal(await preview(editors[0], { ...pages[0], id: 99999999 }), null)
    })
    await t.test('missing server-side tenant configuration never emits a global preview credential', async () => {
      const configured = process.env.DUMMY_SITE_TENANT_ID!
      try {
        delete process.env.DUMMY_SITE_TENANT_ID
        assert.equal(await preview(owner, pages[0]), null)
      } finally {
        process.env.DUMMY_SITE_TENANT_ID = configured
      }
    })
    await t.test('Mean Pack previews use its own grant and localize the saved website for authorized staff', async () => {
      for (const user of [editors[1], owner]) for (const code of ['en', 'kh', 'cn']) {
        const result = await meanpackPreview(user, websites[1], code)
        assert.ok(result, `${code} preview should be available`)
        const url = new URL(result)
        assert.equal(url.origin, 'https://meanpack-preview.example.test')
        assert.equal(url.pathname, '/api/preview')
        assert.equal(url.searchParams.get('secret'), 'meanpack-fixture &?')
        assert.equal(url.searchParams.get('redirect'), `/${code}`)
        const editor = 'https://meanpack.serviettelab.com/admin/collections/meanpack-websites/'
        const current = new Headers({ referer: `${editor}${websites[1].id}?meanpackPage=quality` })
        assert.equal(new URL((await meanpackPreview(user, websites[1], code, current))!).searchParams.get('redirect'), `/${code}/quality`)
        const unrelated = new Headers({ referer: `${editor}${websites[0].id}?meanpackPage=quality` })
        assert.equal(new URL((await meanpackPreview(user, websites[1], code, unrelated))!).searchParams.get('redirect'), `/${code}`)
        current.set('referer', `${editor}${websites[1].id}?meanpackPage=https://unrelated.example`)
        assert.equal(new URL((await meanpackPreview(user, websites[1], code, current))!).searchParams.get('redirect'), `/${code}`)
      }
      assert.equal(await meanpackPreview(editors[1], websites[1], 'unsupported'), null)
      assert.equal(await preview(editors[1], pages[1]), null)
    })
    await t.test('Mean Pack grants require a saved document owned by the configured tenant', async () => {
      const forged = { ...websites[0], tenant: { id: tenants[1].id } }
      assert.equal(await meanpackPreview(editors[0], forged), null)
      assert.equal(await meanpackPreview(editors[1], forged), null)
      assert.equal(await meanpackPreview(owner, forged), null)
      assert.equal(await meanpackPreview(editors[0], websites[1]), null)
      assert.equal(await meanpackPreview(null, websites[1]), null)
      assert.equal(await meanpackPreview(owner, { tenant: tenants[1].id }), null)
    })
    await t.test('Mean Pack requires separate complete preview configuration and HTTPS outside local development', async () => {
      const roomchangTenant = process.env.DUMMY_SITE_TENANT_ID!
      process.env.DUMMY_SITE_TENANT_ID = String(tenants[1].id)
      try {
        for (const key of ['MEANPACK_SITE_URL', 'MEANPACK_PREVIEW_SECRET', 'MEANPACK_TENANT_ID'] as const) {
          const value = process.env[key]!
          delete process.env[key]
          assert.equal(await meanpackPreview(owner, websites[1]), null)
          process.env[key] = value
        }
      } finally {
        process.env.DUMMY_SITE_TENANT_ID = roomchangTenant
      }
      for (const site of ['http://meanpack-preview.example.test', 'https://example.test/api', 'https://example.test/?x=1', 'javascript:alert(1)', 'https://unrelated.example', 'https://roomchang-sandbox.vercel.app', process.env.DUMMY_SITE_URL!]) {
        process.env.MEANPACK_SITE_URL = site
        assert.equal(await meanpackPreview(owner, websites[1]), null)
      }
      environment.NODE_ENV = 'production'
      process.env.MEANPACK_SITE_URL = 'http://127.0.0.1:3000'
      assert.equal(await meanpackPreview(owner, websites[1]), null)
      environment.NODE_ENV = 'development'
      assert.match((await meanpackPreview(owner, websites[1])) ?? '', /^http:\/\/127\.0\.0\.1:3000\/api\/preview\?/)
    })
    await t.test('draft shared text may be incomplete but keeps the locale and validates supplied values', async () => {
      const id = websites[1].id
      const user = editors[1]
      const locale = 'kh' as const
      const opened = await cms.findByID({ collection: 'meanpack-websites', id, user, locale, draft: true })
      const data = (ui: unknown) => ({ ui, _editorialRevision: opened._editorialRevision }) as never
      const update = (ui: unknown) => cms.update({ collection: 'meanpack-websites', id, user, overrideAccess: false,
        locale, draft: true, data: data(ui) })
      const ui = { navProducts: 'ផលិតផល', enquiryFieldLine: '{value} — {label}' }
      const updated = await update(ui)
      assert.deepEqual((updated as { ui?: unknown }).ui, ui)
      const english = await cms.findByID({ collection: 'meanpack-websites', id, user, locale: 'en', draft: true })
      assert.equal((english as { ui?: unknown }).ui ?? null, null)
      for (const invalid of [{ incorrect: 'Text' }, { navProducts: 42 }, JSON.parse('{"__proto__":"Text"}'),
        { enquiryFieldLine: '{value} {value} {label}' }, { enquiryFieldLine: '{value}' }]) {
        await assert.rejects(() => cms.update({ collection: 'meanpack-websites', id, user, overrideAccess: false,
          locale, draft: true, data: { ui: invalid, _editorialRevision: updated._editorialRevision } as never }), { name: 'ValidationError' })
      }
      await assert.rejects(() => cms.update({ collection: 'meanpack-websites', id, user, overrideAccess: false,
        locale, draft: false, data: { ui, _editorialRevision: updated._editorialRevision, _status: 'published' } as never }), (error: unknown) => {
        const issues = (error as { data?: { errors?: { path: string }[] } }).data?.errors ?? []
        return issues.some(issue => issue.path === 'ui')
      })
    })
    await t.test('Meanpack all-language publication rejects incomplete translations without promoting drafts', async () => {
      const id = websites[1].id
      const user = editors[1]
      const locale = 'en' as const
      const opened = await cms.findByID({ collection: 'meanpack-websites', id, user, locale, draft: true })
      const before = await cms.findByID({ collection: 'meanpack-websites', id, user, locale: 'all', draft: false, depth: 0 })
      await assert.rejects(() => cms.update({ collection: 'meanpack-websites', id, user, overrideAccess: false,
        locale, publishAllLocales: true, data: { ui: englishInterface, _editorialRevision: opened._editorialRevision, _status: 'published' } }),
      (error: unknown) => (error as { status?: number }).status === 400 && Boolean(
        (error as { data?: { errors?: { message?: string }[] } }).data?.errors?.some(issue => /Khmer|Chinese/.test(issue.message ?? ''))))
      assert.deepEqual(await cms.findByID({ collection: 'meanpack-websites', id, user, locale: 'all', draft: false, depth: 0 }), before)
    })
  } finally {
    await cms.destroy()
    await rm(dir, { recursive: true, force: true })
    for (const key of keys) {
      if (previous[key] === undefined) delete environment[key]
      else environment[key] = previous[key]
    }
  }
})
