import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload, type CollectionSlug, type Where } from 'payload'
import type { WebsiteText } from '../src/payload-types'
import { bootstrapRoomchangWebsiteText } from '../src/lib/website-text-bootstrap'
import type { WarrantyTerms } from '../src/lib/warranty-content'
import { websiteTextPages } from '../src/lib/website-text'
import { loadPayloadConfig } from './helpers/load-payload-config'

const host = 'roomchang.serviettelab.com'
const terms: WarrantyTerms = {
  intro: '  Synthetic warranty introduction.\n',
  coverageRows: [{ treatment: 'Fixture A', coverage: 'Example A', period: '2 years' },
    { treatment: 'Fixture B', coverage: 'Example B', period: '1 year' }],
  covered: ['Fixture list entry'],
  notCovered: [],
  validityConditions: [],
  validityNote: null,
  postWarrantyIntro: null,
  postWarrantyBenefit: null,
  postWarrantyTerms: [],
  limitationOfLiability: null,
  nonTransferability: null,
  clinicalAssessment: null,
  contactEmail: 'warranty@example.invalid',
  contactWebsite: 'www.example.invalid',
  contactPhone: null,
  discrepancyNote: '',
}

async function setupFixture() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'website-text-bootstrap-'))
  Object.assign(process.env, { PAYLOAD_SECRET: 'website-text-bootstrap-disposable-fixture-only',
    DATABASE_URI: `file:${path.join(dir, 'fixture.sqlite')}`, PAYLOAD_FORCE_DRIZZLE_PUSH: 'true' })
  const config = await loadPayloadConfig()
  const payload = await getPayload({ key: randomUUID(), config: { ...config, telemetry: false,
    typescript: { ...config.typescript, autoGenerate: false }, admin: { ...config.admin, importMap: { ...config.admin.importMap, autoGenerate: false } },
    db: sqliteAdapter({ client: { url: process.env.DATABASE_URI! }, transactionOptions: {} }) as typeof config.db } })

  const fixtureModule = await payload.create({ collection: 'modules', data: {
    name: 'Bootstrap fixture', key: 'bootstrap-fixture', defaultMonthlyPrice: 0, contentCollections: ['pages', 'homepage'],
  } })
  const addTenant = (slug: string, domain: string) => payload.create({ collection: 'tenants', data: {
    name: slug, slug, domains: [{ domain }], subscriptions: [{ module: fixtureModule.id, active: true }],
  } })
  const roomchang = await addTenant('roomchang', host)
  const addEditor = async (tenantID: number, email: string) => ({
    ...await payload.create({ collection: 'users', data: {
      name: 'Isolated fixture editor', email, password: 'disposable-bootstrap-fixture-password', roles: ['editor'],
      tenants: [{ tenant: tenantID }],
    } }), collection: 'users' as const,
  })
  const editor = await addEditor(roomchang.id, 'roomchang@example.invalid')
  const cleanup = async () => {
    await payload.destroy()
    await rm(dir, { recursive: true, force: true })
  }
  return { payload, roomchang, editor, addTenant, addEditor, cleanup }
}

test('native website-text bootstrap creates missing English drafts and preserves all existing state', { timeout: 120000 }, async t => {
  const { payload, roomchang, editor, addTenant, addEditor, cleanup } = await setupFixture()

  try {
    const foreign = await addTenant('foreign-bootstrap', 'foreign-bootstrap.example.invalid')
    const foreignEditor = await addEditor(foreign.id, 'foreign@example.invalid')
    const published = await payload.create({ collection: 'website-text', locale: 'en', user: editor, overrideAccess: false,
      data: { tenant: roomchang.id, page: 'footer', copy: { 'footer.tagline': 'Fixture published footer' }, _status: 'published' } })
    await payload.update({ collection: 'website-text', id: published.id, user: editor, locale: 'kh', overrideAccess: false, draft: true,
      data: { copy: { 'footer.tagline': 'Fixture Khmer draft' }, _status: 'draft',
        _editorialRevision: (await payload.findByID({ collection: 'website-text', id: published.id, locale: 'kh', user: editor, draft: true }))._editorialRevision } })
    const draft = await payload.create({ collection: 'website-text', locale: 'en', draft: true, user: editor, overrideAccess: false,
      data: { tenant: roomchang.id, page: 'about', copy: { 'about.hero.heading': 'Existing fixture draft' }, _status: 'draft' } })
    const foreignDraft = await payload.create({ collection: 'website-text', locale: 'en', draft: true, user: foreignEditor, overrideAccess: false,
      data: { tenant: foreign.id, page: 'director-message', copy: {}, _status: 'draft' } })
    await payload.create({ collection: 'homepage', locale: 'en', draft: true, user: editor, overrideAccess: false,
      data: { tenant: roomchang.id, heroPill: 'Existing fixture homepage draft', _status: 'draft' } })
    const stamp = '2026-01-01T00:00:00.000Z'
    await payload.db.create({ collection: 'media', data: { tenant: roomchang.id, prefix: 'roomchang/homepage', filename: 'fixture.webp',
      mimeType: 'image/webp', filesize: 64, url: 'https://example.invalid/fixture.webp', createdAt: stamp, updatedAt: stamp } })
    await payload.create({ collection: 'production-releases', data: { tenant: roomchang.id, docCollection: 'website-text', documentID: String(published.id),
      locales: ['en'], revisions: { en: 'fixture-revision' }, snapshots: { en: published }, releasedAt: stamp } })
    await payload.create({ collection: 'production-release-events', data: { tenant: roomchang.id, docCollection: 'website-text', documentID: String(published.id),
      locale: 'en', action: 'publish', previewRevision: 'fixture-revision', actorID: String(editor.id), timestamp: stamp } })

    const documentWhere = { id: { in: [published.id, draft.id, foreignDraft.id] } }
    const versionWhere = { parent: { in: [published.id, draft.id, foreignDraft.id] } }
    const rows = async (collection: CollectionSlug, where?: Where) =>
      (await payload.db.find({ collection, where, locale: 'all', sort: 'id', pagination: false })).docs
    const versions = async (collection: CollectionSlug, where?: Where) =>
      (await payload.db.findVersions({ collection, where, locale: 'all', sort: 'id', pagination: false })).docs
    const initialAudit = await rows('editorial-audit')
    const preserved = async () => ({
      websiteText: await rows('website-text', documentWhere), websiteTextVersions: await versions('website-text', versionWhere),
      homepage: await rows('homepage'), homepageVersions: await versions('homepage'), media: await rows('media'),
      releases: await rows('production-releases'), releasesHistory: await rows('production-release-events'),
      users: await rows('users'), tenants: await rows('tenants'),
      audit: await rows('editorial-audit', { id: { in: initialAudit.map(row => row.id) } }),
    })
    const initial = await preserved()
    const candidatePages = websiteTextPages.map(page => page.page).filter(page => page !== 'footer' && page !== 'about')
    const options = { host, apply: true, actorID: editor.id, warrantyTerms: terms }

    await t.test('dry run plans every missing registry page and makes zero writes', async () => {
      assert.deepEqual(await bootstrapRoomchangWebsiteText(payload, { host }), {
        apply: false, tenantID: roomchang.id, candidates: candidatePages, created: [], skipped: ['about', 'footer'],
      })
      assert.deepEqual(await preserved(), initial)
      assert.equal((await rows('website-text')).length, 3)
      assert.equal((await rows('editorial-audit')).length, initialAudit.length)
    })

    await t.test('an unbound host, foreign actor or missing legacy input cannot write', async () => {
      await assert.rejects(() => bootstrapRoomchangWebsiteText(payload, { ...options, host: 'foreign-bootstrap.example.invalid' }), /Roomchang CMS host/)
      await assert.rejects(() => bootstrapRoomchangWebsiteText(payload, { ...options, actorID: foreignEditor.id }), /Roomchang staff actor/)
      await assert.rejects(() => bootstrapRoomchangWebsiteText(payload, { host, apply: true, actorID: editor.id }), /legacy warranty terms/)
      await assert.rejects(() => bootstrapRoomchangWebsiteText(payload, { ...options, warrantyTerms: {} as WarrantyTerms }), /legacy warranty terms/)
      assert.deepEqual(await preserved(), initial)
      assert.equal((await rows('website-text')).length, 3)
      assert.equal((await rows('editorial-audit')).length, initialAudit.length)
    })

    await t.test('a failed native create rolls back the earlier draft, version and audit inserts', async () => {
      const hooks = payload.collections['website-text'].config.hooks
      const beforeChange = hooks.beforeChange
      hooks.beforeChange = [...beforeChange ?? [], ({ data }) => {
        if (data?.page === 'facilities') throw new Error('Injected create failure')
        return data
      }]
      try {
        await assert.rejects(() => bootstrapRoomchangWebsiteText(payload, options), /Injected create failure/)
      } finally {
        hooks.beforeChange = beforeChange
      }
      assert.deepEqual(await preserved(), initial)
      assert.equal((await rows('website-text')).length, 3)
      assert.equal((await versions('website-text')).length, initial.websiteTextVersions.length)
      assert.equal((await rows('editorial-audit')).length, initialAudit.length)
    })

    await t.test('apply creates the exact legacy copy and leaves every existing record and version unchanged', async () => {
      const beforeTerms = structuredClone(terms)
      const applied = await bootstrapRoomchangWebsiteText(payload, { ...options, warrantyTerms: Object.freeze(terms) })
      assert.equal(applied.apply, true)
      assert.deepEqual(applied.created, candidatePages)
      assert.deepEqual(terms, beforeTerms)
      assert.deepEqual(await preserved(), initial)
      const newDocs = await rows('website-text', { and: [{ tenant: { equals: roomchang.id } }, { page: { in: candidatePages } }] }) as WebsiteText[]
      assert.equal(newDocs.length, candidatePages.length)
      assert.ok(newDocs.every(doc => doc._status === 'draft'))
      for (const doc of newDocs) {
        assert.deepEqual(doc.copy, { en: doc.page === 'warranty' ? { 'warranty.terms': beforeTerms } : {} })
      }
      const draftVersions = await versions('website-text', { parent: { in: newDocs.map(doc => doc.id) } })
      assert.equal(draftVersions.length, newDocs.length)
      assert.ok(draftVersions.every(doc => doc.version._status === 'draft'))
      const sandboxReq = await createLocalReq({ locale: 'en', fallbackLocale: false, req: { headers: new Headers({ host }) } }, payload)
      const sandbox = await payload.find({ collection: 'website-text', overrideAccess: false, draft: false, req: sandboxReq })
      assert.deepEqual(sandbox.docs.map(doc => doc.id), [published.id])
      assert.equal((await rows('editorial-audit')).length, initialAudit.length + newDocs.length)
    })

    await t.test('rerun skips every draft and release and does not create another version or audit record', async () => {
      const snapshot = { docs: await rows('website-text'), versions: await versions('website-text'), audit: await rows('editorial-audit') }
      const rerun = await bootstrapRoomchangWebsiteText(payload, { host, apply: true, actorID: editor.id, warrantyTerms: null })
      assert.deepEqual(rerun, { apply: true, tenantID: roomchang.id, candidates: [], created: [], skipped: websiteTextPages.map(page => page.page) })
      assert.deepEqual({ docs: await rows('website-text'), versions: await versions('website-text'), audit: await rows('editorial-audit') }, snapshot)
      assert.deepEqual(await preserved(), initial)
    })

    await t.test('ambiguous canonical hostname binding fails before creating anything', async () => {
      await addTenant('duplicate-bootstrap-host', host)
      await assert.rejects(() => bootstrapRoomchangWebsiteText(payload, options), /Roomchang CMS host/)
      assert.equal((await rows('website-text')).length, websiteTextPages.length + 1)
    })
  } finally {
    await cleanup()
  }
})

test('concurrent bootstrap calls cannot duplicate records or replace explicit null warranty copy', { timeout: 120000 }, async () => {
  const { payload, roomchang, editor, cleanup } = await setupFixture()
  try {
    const options = { host, apply: true, actorID: editor.id, warrantyTerms: null }
    const results = await Promise.allSettled([
      bootstrapRoomchangWebsiteText(payload, options), bootstrapRoomchangWebsiteText(payload, options),
    ])
    for (const result of results) {
      if (result.status === 'rejected') assert.match(String(result.reason), /SQLITE_BUSY/)
    }
    const created = results.flatMap(result => result.status === 'fulfilled' ? result.value.created : [])
    assert.deepEqual(created, websiteTextPages.map(page => page.page))
    const docs = (await payload.find({ collection: 'website-text', draft: true, locale: 'en', fallbackLocale: false,
      pagination: false, where: { tenant: { equals: roomchang.id } }, depth: 0 })).docs
    assert.equal(docs.length, websiteTextPages.length)
    assert.equal(new Set(docs.map(doc => doc.page)).size, docs.length)
    assert.deepEqual(docs.find(doc => String(doc.page) === 'warranty')?.copy, { 'warranty.terms': null })
    assert.equal((await payload.db.findVersions({ collection: 'website-text', pagination: false })).docs.length, docs.length)
    assert.equal((await payload.count({ collection: 'editorial-audit' })).totalDocs, docs.length)
    const rerun = await bootstrapRoomchangWebsiteText(payload, { ...options, warrantyTerms: terms })
    assert.deepEqual(rerun.created, [])
    const warranty = docs.find(doc => String(doc.page) === 'warranty')
    assert.ok(warranty)
    assert.deepEqual((await payload.findByID({ collection: 'website-text', id: warranty.id, draft: true, locale: 'en' })).copy,
      { 'warranty.terms': null })
  } finally {
    await cleanup()
  }
})
