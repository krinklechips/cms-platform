import assert from 'node:assert/strict'
import { test } from 'node:test'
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
test('native Payload publication preserves the backed-up source, produces zero repeat writes, and refuses a saved draft', {
  skip: !rehearsalEnvironment,
}, async () => {
  const { readFile } = await import('node:fs/promises')
  const { resolve } = await import('node:path')
  const { localizeMeanpack, openLocalizationPayload, readLocalizationInputs } = await import('../scripts/localize-meanpack')
  const config = JSON.parse(await readFile(rehearsalEnvironment!, 'utf8')) as Record<string, string>
  const uri = new URL(config.DATABASE_URI)
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(uri.hostname) && uri.pathname !== '/', 'rehearsal requires an explicit loopback database')
  Object.assign(process.env, config)
  const inputs = await readLocalizationInputs(resolve(process.env.MEANPACK_LOCALIZATION_BASELINE!), resolve(process.env.MEANPACK_LOCALIZATION_WEBSITE_SOURCE!))
  const cms = await openLocalizationPayload()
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
    assert.deepEqual(await localizeMeanpack({ ...options, apply: false }), { websiteWrites: 3, websiteFields: 746, mediaWrites: 76 })
    assert.equal((await read('en')).updatedAt, unchanged.updatedAt)
    assert.deepEqual(await localizeMeanpack({ ...options, apply: true }), { websiteWrites: 3, websiteFields: 746, mediaWrites: 76 })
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
  } finally {
    await cms.db.rollbackTransaction(tx)
    await cms.destroy()
  }
})
