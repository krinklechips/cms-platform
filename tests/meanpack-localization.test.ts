import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import copyKeys from '../src/collections/meanpack-copy-keys.json'
import englishUI from '../src/collections/meanpack-interface-copy.json'

const loadOnboarding = () => import('../scripts/lib/meanpack-localization')

function website() {
  return {
    id: 1, tenant: 3, name: 'Mean Pack website', _status: 'published',
    copy: { homeTitle: 'Existing copy', homeEyebrow: null, homeBody: '', homeFilmCaption: '   ' },
    ui: { siteTitle: 'Editor title', siteDescription: null, skipToContent: '' },
    contact: { phone: 'Private fixture phone', address: null, facebook: 'https://example.invalid/fixture' },
    identity: { legalName: 'Private fixture identity' },
    logo: 9, scenes: { heroFilm: 10 },
    media: [{ id: 'media-1', slug: 'film', kind: 'video', category: 'films', file: 10, poster: 11, published: false, title: null, description: 'Editor film' }],
    products: [
      { id: 'product-2', slug: 'cashew', image: 12, published: false, featured: true, name: 'Editor crop', summary: null, description: '', featuredNote: null },
      { id: 'product-1', slug: 'longan', image: 13, published: true, featured: false, name: null, summary: null, description: null, featuredNote: null },
    ],
    phases: [{ id: 'phase-1', slug: 'receive', title: null, description: null }],
    processStages: [{ id: 'stage-1', slug: 'receipt', phase: 'receive', icon_key: 'crate', title: null, description: null }],
    capabilities: [{ id: 'capability-7', mark: 'arrow', title: null, description: null }],
    qualityChecks: [{ id: 'quality-5', title: null, description: null }],
    principles: [{ id: 'principle-1', title: null, description: null }],
    galleryChapters: [{ id: 'chapter-1', slug: 'visit', title: null, description: null }],
    routeSteps: [{ id: 'route-3', title: null }],
  }
}

function seeds() {
  const description = { title: 'Translated title', description: 'Translated description' }
  return {
    copy: Object.fromEntries(copyKeys.map(key => [key, 'Translated page copy'])),
    ui: { ...englishUI, siteTitle: 'Seed title', siteDescription: 'Translated site description' },
    contact: { address: 'Translated address' },
    products: {
      longan: { name: 'Translated longan', summary: 'Translated detail', description: 'Translated description', featuredNote: '' },
      cashew: { name: 'Translated cashew', summary: 'Translated detail', description: 'Translated description', featuredNote: 'Translated label' },
    },
    media: { film: description }, processStages: { receipt: description }, phases: { receive: description },
    capabilities: { 0: description }, qualityChecks: { 0: description }, principles: { 0: description },
    galleryChapters: { visit: description }, routeSteps: { 0: { title: 'Translated route' } },
    mediaAlt: { 'logo.webp': 'Translated logo', 'film.mp4': 'Translated film' },
  }
}

test('fills missing localized leaves and preserves nonempty copy, UI, contact links, and row identities', async () => {
  const { planWebsite } = await loadOnboarding()
  const before = website()
  const { patch } = planWebsite(before, 'kh', seeds())
  assert.equal(patch.copy?.homeTitle, 'Existing copy')
  for (const key of ['homeEyebrow', 'homeBody', 'homeFilmCaption']) assert.equal(patch.copy?.[key], 'Translated page copy')
  assert.equal(patch.ui?.siteTitle, 'Editor title')
  assert.equal(patch.ui?.siteDescription, 'Translated site description')
  assert.deepEqual(patch.contact, { ...before.contact, address: 'Translated address' })
  assert.deepEqual(patch.products, [
    { ...before.products[0], summary: 'Translated detail', description: 'Translated description', featuredNote: 'Translated label' },
    { ...before.products[1], name: 'Translated longan', summary: 'Translated detail', description: 'Translated description' },
  ])
  assert.deepEqual(patch.media, [{ ...before.media[0], title: 'Translated title' }])
  assert.deepEqual(patch.processStages, [{ ...before.processStages[0], title: 'Translated title', description: 'Translated description' }])
  assert.deepEqual(patch.capabilities, [{ ...before.capabilities[0], title: 'Translated title', description: 'Translated description' }])
  assert.deepEqual(patch.routeSteps, [{ ...before.routeSteps[0], title: 'Translated route' }])
  assert.equal(before.products[1].name, null)
})

test('repeat planning finds no writes and English only fills UI', async () => {
  const { planWebsite } = await loadOnboarding()
  const before = website()
  const { patch } = planWebsite(before, 'cn', seeds())
  assert.deepEqual(planWebsite({ ...before, ...patch }, 'cn', seeds()), { patch: {}, fields: 0 })
  const english = planWebsite(before, 'en', englishUI)
  assert.deepEqual(Object.keys(english.patch), ['ui'])
  assert.equal(english.patch.ui?.siteTitle, 'Editor title')
})

test('rejects foreign identities, source edits, unmatched rows, unsafe keys, and invalid existing types', async () => {
  const { assertEnglishBaseline, planWebsite } = await loadOnboarding()
  const before = website()
  assertEnglishBaseline({ ...before, ui: { siteTitle: 'New UI' }, updatedAt: 'later' }, before)
  for (const current of [
    { ...before, id: 2 }, { ...before, tenant: 4 },
    { ...before, copy: { ...before.copy, homeTitle: 'Edited after backup' } },
    { ...before, media: [{ ...before.media[0], description: 'Different media copy' }] },
    { ...before, products: [...before.products].reverse() },
    { ...before, contact: { ...before.contact, facebook: 'https://example.invalid/other' } },
  ]) assert.throws(() => assertEnglishBaseline(current, before))
  assert.throws(() => planWebsite({ ...before, tenant: 2 }, 'kh', seeds()), /identity/)
  assert.throws(() => planWebsite({ ...before, products: [...before.products, { ...before.products[0], id: 'duplicate' }] }, 'kh', seeds()), /row/)
  const seed = seeds()
  const unmatched = { ...seed, routeSteps: { 8: seed.routeSteps[0] } }
  assert.throws(() => planWebsite(before, 'kh', unmatched), /seed/)
  const unsafe = JSON.parse(JSON.stringify(seeds()))
  Object.defineProperty(unsafe.products.longan, '__proto__', { value: 'invalid', enumerable: true })
  assert.throws(() => planWebsite(before, 'kh', unsafe), /seed/)
  assert.throws(() => planWebsite({ ...before, contact: { ...before.contact, address: false } }, 'kh', seeds()), /text/)
})

test('rejects editorial drafts even when their content matches the published parent', async () => {
  const { assertPublishable } = await loadOnboarding()
  const published = website()
  const snapshot = { ...published, _status: 'draft', updatedAt: 'later' }
  assert.doesNotThrow(() => assertPublishable(published, snapshot, { snapshot: true, publishedLocale: 'kh', autosave: false }))
  assert.throws(() => assertPublishable(published, snapshot, { snapshot: false, publishedLocale: 'kh', autosave: false }), /draft/)
  assert.throws(() => assertPublishable(published, { ...snapshot, name: 'Unrelated editor change' }, { snapshot: true, publishedLocale: 'kh', autosave: false }), /draft/)
})

test('maps alt seed filenames to only owned media and preserves existing alt values', async () => {
  const { planMediaAlt } = await loadOnboarding()
  const englishMedia = [
    { id: 9, tenant: 3, filename: '123e4567-e89b-42d3-8123-426614174000-logo.webp', alt: 'English logo' },
    { id: 10, tenant: 3, filename: 'film.mp4', alt: 'English film' },
  ]
  const media = [{ ...englishMedia[0], alt: 'Editor alt' }, { ...englishMedia[1], alt: null }]
  assert.deepEqual(planMediaAlt(englishMedia, media, seeds().mediaAlt), [{ id: 10, alt: 'Translated film' }])
  assert.deepEqual(planMediaAlt(englishMedia, media.map(doc => ({ ...doc, alt: 'Editor alt' })), seeds().mediaAlt), [])
  assert.throws(() => planMediaAlt(englishMedia, [{ ...media[0], tenant: 1 }, media[1]], seeds().mediaAlt), /media/)
  assert.throws(() => planMediaAlt(englishMedia, [...media, { ...media[0], id: 20 }], seeds().mediaAlt), /media/)
  assert.throws(() => planMediaAlt([{ ...englishMedia[0], filename: '123e4567-e89b-42d3-8123-426614174000-logo.webp/invalid' }, englishMedia[1]], media, seeds().mediaAlt), /media/)
})

const rehearsalEnvironment = process.env.MEANPACK_LOCALIZATION_REHEARSAL_ENV

function parseRehearsalEnvironment(raw: string): Record<string, string> {
  let config: unknown
  try {
    config = JSON.parse(raw)
  } catch {
    throw new Error('invalid_rehearsal_environment')
  }
  if (!config || typeof config !== 'object' || Array.isArray(config) ||
      !Object.values(config).every(value => typeof value === 'string')) {
    throw new Error('invalid_rehearsal_environment')
  }
  const environment = config as Record<string, string>
  try {
    const uri = new URL(environment.DATABASE_URI)
    const database = decodeURIComponent(uri.pathname.slice(1))
    if (!['postgres:', 'postgresql:'].includes(uri.protocol) ||
        !['127.0.0.1', 'localhost', '[::1]'].includes(uri.hostname) ||
        !uri.pathname.startsWith('/') || !database.trim() || database.includes('/')) {
      throw new Error('invalid_fixture_destination')
    }
  } catch {
    throw new Error('invalid_rehearsal_database')
  }
  return environment
}

test('rehearsal credentials reject malformed JSON and PostgreSQL destinations without exposing the input', () => {
  const privateInput = 'private-fixture-credential-sentinel'
  for (const [input, expected] of [
    [`{invalid "${privateInput}"`, 'invalid_rehearsal_environment'],
    [JSON.stringify({ DATABASE_URI: `postgresql://user:${privateInput}@[invalid/database` }), 'invalid_rehearsal_database'],
    [JSON.stringify({ DATABASE_URI: 'postgresql://localhost' }), 'invalid_rehearsal_database'],
    [JSON.stringify({ DATABASE_URI: 'postgresql://localhost/%20' }), 'invalid_rehearsal_database'],
    [JSON.stringify({ DATABASE_URI: 'https://localhost/database' }), 'invalid_rehearsal_database'],
    [JSON.stringify({ DATABASE_URI: 'postgresql://remote.invalid/database' }), 'invalid_rehearsal_database'],
  ]) {
    let sanitized = false
    try { parseRehearsalEnvironment(input) } catch (error) {
      sanitized = error instanceof Error && error.message === expected && !Object.hasOwn(error, 'input') && !Object.hasOwn(error, 'cause')
    }
    assert.equal(sanitized, true, expected)
  }
  const allowed = { DATABASE_URI: 'postgresql://localhost/fixture' }
  assert.deepEqual(parseRehearsalEnvironment(JSON.stringify(allowed)), allowed)
})

async function openRehearsal() {
  const { readFile } = await import('node:fs/promises')
  const { resolve } = await import('node:path')
  const runtime = await import('../scripts/localize-meanpack')
  const raw = await readFile(rehearsalEnvironment!, 'utf8').catch(() => { throw new Error('invalid_rehearsal_environment') })
  const config = parseRehearsalEnvironment(raw)
  Object.assign(process.env, config)
  const inputs = await runtime.readLocalizationInputs(resolve(process.env.MEANPACK_LOCALIZATION_BASELINE!), resolve(process.env.MEANPACK_LOCALIZATION_WEBSITE_SOURCE!))
  const cms = await runtime.openLocalizationPayload()
  return { cms, inputs, runtime }
}

test('native dry-run refuses a plan that would trim version history', { skip: !rehearsalEnvironment }, async () => {
  const { cms, inputs, runtime } = await openRehearsal()
  const tx = await cms.db.beginTransaction({ isolationLevel: 'repeatable read', accessMode: 'read only' })
  assert.ok(tx)
  try {
    const actor = await cms.findByID({ collection: 'users', id: Number(process.env.MEANPACK_LOCALIZATION_ACTOR_ID), depth: 0 })
    const options = { cms, actor, inputs, transactionID: tx }
    const version = cms.collections['meanpack-websites'].config.versions
    assert.ok(version && version.drafts)
    const oldLimit = version.maxPerDoc
    version.maxPerDoc = 6
    try {
      await assert.rejects(() => runtime.localizeMeanpack({ ...options, apply: false }), /would_trim_website_history/)
    } finally {
      version.maxPerDoc = oldLimit
    }
  } finally {
    await cms.db.rollbackTransaction(tx)
    await cms.destroy()
  }
})

test('idle pg errors latch a sanitized failure without reporting the underlying client', { skip: !rehearsalEnvironment }, async () => {
  const { cms, inputs, runtime } = await openRehearsal()
  const db = cms.db as unknown as import('@payloadcms/db-postgres').PostgresAdapter
  try {
    const actor = await cms.findByID({ collection: 'users', id: Number(process.env.MEANPACK_LOCALIZATION_ACTOR_ID), depth: 0 })
    const tx = await cms.db.beginTransaction({ isolationLevel: 'repeatable read', accessMode: 'read only' })
    assert.ok(tx)
    try {
      const client = await db.pool.connect()
      client.release()
      const fakeDriverError = new Error('private fixture credential sentinel')
      let escaped = false
      try { client.emit('error', fakeDriverError) } catch { escaped = true }
      assert.equal(escaped, false, 'the idle error escaped the pool boundary')
      await assert.rejects(() => runtime.localizeMeanpack({ cms, actor, inputs, transactionID: tx, apply: false }), error =>
        error instanceof Error && error.message === 'database_pool_unavailable' && !Object.hasOwn(error, 'client') && !Object.hasOwn(error, 'cause'))
    } finally {
      await cms.db.rollbackTransaction(tx)
    }
  } finally {
    await cms.destroy()
  }
})

test('native Payload publication preserves the backed-up source, produces zero repeat writes, and refuses a saved draft', {
  skip: !rehearsalEnvironment,
}, async () => {
  const { sql } = await import('@payloadcms/db-postgres')
  const { cms, inputs, runtime: { localizeMeanpack } } = await openRehearsal()
  const tx = await cms.db.beginTransaction({ isolationLevel: 'read committed' })
  assert.ok(tx)
  try {
    const actor = await cms.findByID({ collection: 'users', id: Number(process.env.MEANPACK_LOCALIZATION_ACTOR_ID), depth: 0 })
    const req = { transactionID: tx }
    const read = (locale: 'en' | 'kh' | 'cn', draft = false) => cms.findByID({
      collection: 'meanpack-websites', id: 1, draft, locale, fallbackLocale: false, depth: 0, overrideAccess: false, user: actor, req: { ...req },
    })
    const options = { cms, actor, transactionID: tx, inputs }
    const unchanged = await read('en')
    const logoID = Number(unchanged.logo)
    assert.ok(Number.isSafeInteger(logoID))
    const db = cms.db as unknown as import('@payloadcms/db-postgres').PostgresAdapter
    const session = db.sessions[tx]
    assert.ok(session?.db && 'execute' in session.db)
    const query = session.db.execute.bind(session.db)
    const storedURL = 'https://legacy-storage.example.invalid/fixture-logo'
    await query(sql`UPDATE media SET url = ${storedURL} WHERE id = ${logoID} AND tenant_id = 3`)
    await query(sql`UPDATE media SET url = NULL WHERE id = (
      SELECT min(id) FROM media WHERE tenant_id = 3 AND id <> ${logoID}
    )`)
    const readRaw = async () => (await query(sql`SELECT to_jsonb(m) - 'updated_at' AS row
      FROM media m WHERE tenant_id = 3 ORDER BY id`)).rows
    const beforeRaw = await readRaw()
    assert.equal(beforeRaw.length, 38)
    const beforeAPI = await cms.findByID({ collection: 'media', id: logoID, locale: 'en', fallbackLocale: false, depth: 0, req: { ...req } })
    assert.ok(typeof beforeAPI.url === 'string' && beforeAPI.url !== storedURL, 'the fixture needs its R2 URL generator enabled')
    assert.deepEqual(await localizeMeanpack({ ...options, apply: false }), { websiteWrites: 3, websiteFields: 746, mediaWrites: 76 })
    assert.equal((await read('en')).updatedAt, unchanged.updatedAt)
    assert.deepEqual(await localizeMeanpack({ ...options, apply: true }), { websiteWrites: 3, websiteFields: 746, mediaWrites: 76 })
    const afterRaw = await readRaw()
    assert.ok(isDeepStrictEqual(afterRaw, beforeRaw), 'persisted media storage metadata changed')
    const afterAPI = await cms.findByID({ collection: 'media', id: logoID, locale: 'en', fallbackLocale: false, depth: 0, req: { ...req } })
    assert.ok(afterAPI.url === beforeAPI.url, 'the R2-rendered URL changed')
    assert.equal(cms.config.telemetry, false)
    assert.deepEqual(await localizeMeanpack({ ...options, apply: true }), { websiteWrites: 0, websiteFields: 0, mediaWrites: 0 })
    assert.equal((await read('en')).copy.homeTitle, unchanged.copy.homeTitle)
    for (const locale of ['kh', 'cn'] as const) {
      const published = await read(locale)
      assert.equal(typeof published.copy.homeTitle, 'string')
      assert.notEqual(published.copy.homeTitle, unchanged.copy.homeTitle)
      assert.equal(published.products?.[0]?.id, unchanged.products?.[0]?.id)
    }

    const draft = await read('kh', true)
    await cms.update({
      collection: 'meanpack-websites', id: 1, locale: 'kh', fallbackLocale: false, user: actor, overrideAccess: false,
      draft: true, req: { ...req }, data: { copy: { homeTitle: 'Disposable rehearsal draft' }, _editorialRevision: draft._editorialRevision } as never,
    })
    await assert.rejects(() => localizeMeanpack({ ...options, apply: true }), /unrelated_website_draft/)
    assert.equal((await read('kh', true)).copy.homeTitle, 'Disposable rehearsal draft')
    assert.notEqual((await read('kh')).copy.homeTitle, 'Disposable rehearsal draft')

    // Use a real tenant editor for the draft-to-publication transition within this rollback-only fixture.
    const editor = { ...await cms.create({ collection: 'users', req: { ...req }, user: actor, overrideAccess: true,
      data: { email: 'meanpack-final-publication@example.invalid', password: randomUUID(), roles: ['editor'], tenants: [{ tenant: 3 }] },
    }), collection: 'users' as const }
    const editing = await cms.findByID({ collection: 'meanpack-websites', id: 1, locale: 'kh', fallbackLocale: false,
      draft: true, depth: 0, user: editor, overrideAccess: false, req: { ...req } })
    const products = editing.products!.map((product, index) => index === 0 ? { ...product, name: ' ' } : product)
    const updated = await cms.update({
      collection: 'meanpack-websites', id: 1, locale: 'kh', user: editor, overrideAccess: false,
      draft: true, req: { ...req }, data: { products, _editorialRevision: editing._editorialRevision },
    })
    assert.equal(updated.products![0].name?.trim(), '')
    assert.ok((await read('kh')).products![0].name?.trim())
    await query(sql`DELETE FROM media_locales WHERE _parent_id = ${logoID} AND _locale = 'kh'`)
    await assert.rejects(() => cms.update({
      collection: 'meanpack-websites', id: 1, locale: 'kh', publishSpecificLocale: 'kh',
      user: editor, overrideAccess: false, req: { ...req },
      data: { _status: 'published', _editorialRevision: updated._editorialRevision },
    }), (error: unknown) => {
      const fields = (error as { data?: { errors?: { path: string }[] } }).data?.errors?.map(issue => issue.path) ?? []
      return fields.includes('products.0.name') && fields.includes('logo')
    }, 'publishing must reject the saved blank crop name and the missing Khmer logo alt')
  } finally {
    await cms.db.rollbackTransaction(tx)
    await cms.destroy()
  }
})
