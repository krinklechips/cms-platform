import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { fixtureLocales, openMeanpackFixture } from './helpers/meanpack-cms-fixture'
import { gatherActivity } from '../src/lib/site-activity'
import { readMeanpackWebsite } from '../src/lib/meanpack-workspace-access'

test('native Meanpack publication keeps all three languages renderable and isolates Roomchang', async t => {
  const f = await openMeanpackFixture()
  const { cms, editor } = f
  const read = (locale: typeof fixtureLocales[number], draft = true) => cms.findByID({ collection: 'meanpack-websites', id: f.website.id,
    locale, fallbackLocale: false, depth: 0, draft, user: editor, overrideAccess: false })
  const publicDocs = () => Promise.all(fixtureLocales.map(locale => read(locale, false)))
  const comparable = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (key, val) => ['updatedAt', '_editorialRevision'].includes(key) ? undefined : val))
  const missingTranslation = (error: unknown) => Boolean((error as { data?: { errors?: { message?: string }[] } }).data?.errors?.some(issue => /Khmer|Chinese/.test(issue.message ?? '')))
  const write = async (locale: typeof fixtureLocales[number], data: Record<string, unknown>, draft = true, all = false) => {
    const doc = await read(locale)
    return cms.update({ collection: 'meanpack-websites', id: f.website.id, locale, fallbackLocale: false, depth: 0,
      user: editor, overrideAccess: false, draft, ...(all ? { publishAllLocales: true } : draft ? {} : { publishSpecificLocale: locale }),
      data: { ...data, _status: draft ? 'draft' : 'published', _editorialRevision: doc._editorialRevision } as never })
  }
  const alt = async (value: string) => {
    // Model an upload with a missing translation without bypassing any website publication hook.
    return cms.db.updateOne({ collection: 'media', id: f.photo.id,
      data: { alt: { en: 'English image', kh: 'Khmer image', cn: value } } })
  }
  try {
    await t.test('ambiguous or conflicting all-language intent cannot unpublish the parent or change drafts', async () => {
      const publicBefore = await publicDocs()
      const draftsBefore = await Promise.all(fixtureLocales.map(locale => read(locale)))
      for (const conflict of [{}, { _status: 'draft' }, { _status: 'published', draft: true }]) {
        const { draft, ...data } = conflict as { draft?: boolean; _status?: string }
        await assert.rejects(() => cms.update({ collection: 'meanpack-websites', id: f.website.id,
          user: editor, overrideAccess: false, locale: 'en', publishAllLocales: true, draft,
          data: { ...data, _editorialRevision: draftsBefore[0]._editorialRevision } as never }), /explicit.*publish|publish.*explicit/i)
        assert.deepEqual(await publicDocs(), publicBefore)
        assert.deepEqual(await Promise.all(fixtureLocales.map(locale => read(locale))), draftsBefore)
      }
    })
    for (const locale of fixtureLocales) {
      const initial = await read(locale, false)
      assert.ok(initial.copy?.homeTitle)
      assert.equal(Object.keys(initial.ui as object).length, 88)
      assert.ok(initial.products?.[0]?.name)
      assert.ok(initial.phases?.every(row => row.title))
    }
    const original = comparable(await publicDocs())
    const control = await cms.findByID({ collection: 'pages', id: f.control.id, locale: 'all', depth: 0 })
    const id = randomUUID()
    await t.test('incomplete new shared steps can be saved privately but cannot break another published language', async () => {
      const doc = await read('en')
      await write('en', { routeSteps: [...doc.routeSteps!, { id, title: 'New English step' }] })
      assert.deepEqual(comparable(await publicDocs()), original)
      await assert.rejects(() => write('en', {}, false), missingTranslation)
      assert.deepEqual(comparable(await publicDocs()), original)
    })
    await t.test('all-language publication rejects missing translations without publishing any language', async () => {
      await assert.rejects(() => write('en', {}, false, true), missingTranslation)
      assert.deepEqual(comparable(await publicDocs()), original)
    })
    await t.test('an explicit all-language action publishes completed saved translations by stable row ID', async () => {
      for (const locale of ['kh', 'cn'] as const) {
        const doc = await read(locale)
        await write(locale, { routeSteps: doc.routeSteps!.map(item => item.id === id ? { ...item, title: `${locale} new step` } : item) })
      }
      await assert.rejects(() => write('en', {}, false), missingTranslation)
      await write('en', {}, false, true)
      const published = await publicDocs()
      assert.equal(published[0].routeSteps!.find(row => row.id === id)?.title, 'New English step')
      assert.equal(published[1].routeSteps!.find(row => row.id === id)?.title, 'kh new step')
      assert.equal(published[2].routeSteps!.find(row => row.id === id)?.title, 'cn new step')
    })
    await t.test('a completed single-language publish does not appear as an unpublished draft', async () => {
      await write('en', { copy: { homeTitle: 'Published English update' } }, false)
      const activity = await gatherActivity(cms, f.meanpack.id, editor, ['meanpack-websites'])
      assert.equal(activity.incomplete, false)
      assert.equal(activity.unpublishedTotal, 0)
    })
    await t.test('reordering shared rows keeps translations attached to their IDs and active-only publishing preserves other drafts', async () => {
      const chinese = await read('cn')
      const originalChinese = (await read('cn', false)).copy!.homeTitle
      await write('cn', { copy: { homeTitle: 'Chinese draft stays private' } })
      const en = await read('en')
      const prior = await publicDocs()
      await write('en', { routeSteps: [...en.routeSteps!].reverse() }, false)
      const published = await publicDocs()
      assert.equal(published[2].copy!.homeTitle, originalChinese)
      assert.equal((await read('cn')).copy!.homeTitle, 'Chinese draft stays private')
      for (let i = 0; i < fixtureLocales.length; i++) for (const row of published[i].routeSteps!) {
        assert.equal(row.title, prior[i].routeSteps!.find(old => old.id === row.id)?.title)
      }
      assert.equal(chinese.routeSteps!.length, 2)
      assert.equal((await gatherActivity(cms, f.meanpack.id, editor, ['meanpack-websites'])).unpublishedTotal, 1)
    })
    await t.test('a locale-publish snapshot with no remaining changes is not shown as a saved draft', async () => {
      await write('en', {}, false, true)
      await write('en', { copy: { homeTitle: 'English published only' } }, false)
      assert.equal((await gatherActivity(cms, f.meanpack.id, editor, ['meanpack-websites'])).unpublishedTotal, 0)
    })
    await t.test('missing translated media alt blocks all-language publication and rolls back the whole action', async () => {
      await alt('')
      const before = comparable(await publicDocs())
      await assert.rejects(() => write('en', { copy: { homeTitle: 'Must not publish' } }, false, true), missingTranslation)
      assert.deepEqual(comparable(await publicDocs()), before)
      await alt('Chinese image')
    })
    await t.test('a hidden crop can be staged, while making it visible requires translated names', async () => {
      const en = await read('en')
      const cropId = randomUUID()
      await write('en', { products: [...en.products!, { id: cropId, slug: 'new-crop', image: f.photo.id, published: false, name: '' }] }, false)
      const saved = await read('en')
      await assert.rejects(() => write('en', { products: saved.products!.map(row => row.id === cropId ? { ...row, name: 'New crop', published: true } : row) }, false), missingTranslation)
      for (const doc of await publicDocs()) assert.equal(doc.products!.find(row => row.id === cropId)?.published, false)
    })
    await t.test('stale or foreign editors cannot use the all-language action', async () => {
      const stale = await read('en')
      await write('kh', { copy: { homeTitle: 'Latest saved Khmer draft' } })
      const before = comparable(await publicDocs())
      await assert.rejects(() => cms.update({ collection: 'meanpack-websites', id: f.website.id, locale: 'en', user: editor, overrideAccess: false,
        publishAllLocales: true, data: { _status: 'published', _editorialRevision: stale._editorialRevision } as never }), /newer saved version/)
      await assert.rejects(async () => cms.update({ collection: 'meanpack-websites', id: f.website.id, locale: 'en', user: f.foreignEditor, overrideAccess: false,
        publishAllLocales: true, data: { _status: 'published', _editorialRevision: (await read('en'))._editorialRevision } as never }))
      assert.deepEqual(comparable(await publicDocs()), before)
    })
    await t.test('the all-language action works from a non-English form without replacing English text', async () => {
      const englishTitle = (await read('en', false)).copy!.homeTitle
      await write('cn', {}, false, true)
      assert.equal((await read('en', false)).copy!.homeTitle, englishTitle)
      assert.equal((await read('kh', false)).copy!.homeTitle, 'Latest saved Khmer draft')
      assert.equal((await read('cn', false)).copy!.homeTitle, 'Chinese draft stays private')
    })
    assert.deepEqual(await cms.findByID({ collection: 'pages', id: f.control.id, locale: 'all', depth: 0 }), control)
    await t.test('workspace editing shortcuts require document update permission on the persisted parent', async () => {
      assert.ok(await readMeanpackWebsite(cms, { ...f.meanpack, enabledCollections: ['meanpack-websites'] }, editor))
      const access = cms.collections['meanpack-websites'].config.access.update
      try {
        cms.collections['meanpack-websites'].config.access.update = () => false
        assert.equal(await readMeanpackWebsite(cms, { ...f.meanpack, enabledCollections: ['meanpack-websites'] }, editor), null)
      } finally { cms.collections['meanpack-websites'].config.access.update = access }
      await cms.db.updateOne({ collection: 'meanpack-websites', id: f.website.id, data: { tenant: f.roomchang.id } })
      assert.equal(await readMeanpackWebsite(cms, { ...f.meanpack, enabledCollections: ['meanpack-websites'] }, editor), null)
    })
  } finally { await f.close() }
})
