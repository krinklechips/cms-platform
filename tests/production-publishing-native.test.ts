import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { getPayload, handleEndpoints, createLocalReq } from 'payload'
import { loadPayloadConfig } from './helpers/load-payload-config'

test('native Roomchang production releases freeze reviewed preview content and isolate editorial state', { timeout: 180000 }, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'roomchang-production-'))
  Object.assign(process.env, { DATABASE_URI: `file:${path.join(directory, 'fixture.sqlite')}`, PAYLOAD_SECRET: 'production-release-fixture-only',
    PAYLOAD_FORCE_DRIZZLE_PUSH: 'true', R2_ACCESS_KEY_ID: 'isolated-fixture', R2_SECRET_ACCESS_KEY: 'isolated-fixture', R2_ACCOUNT_ID: 'isolated-fixture', R2_BUCKET_NAME: 'isolated-fixture',
    R2_PUBLIC_BASE_URL: 'https://pub-2b835c19d8644293b271deaeb97352b1.r2.dev' })
  const original = await loadPayloadConfig()
  const key = randomUUID()
  const cms = await getPayload({ key, config: { ...original, telemetry: false,
    db: sqliteAdapter({ client: { url: process.env.DATABASE_URI! }, transactionOptions: {} }) as typeof original.db,
    typescript: { ...original.typescript, autoGenerate: false }, admin: { ...original.admin, importMap: { ...original.admin.importMap, autoGenerate: false } },
  } })
  const host = 'https://roomchang.serviettelab.com'
  const invoke = (route: string, init: RequestInit = {}, base = host) => handleEndpoints({ config: cms.config, payloadInstanceCacheKey: key,
    request: new Request(`${base}/api/${route}`, { ...init, headers: { Host: new URL(base).host, ...Object.fromEntries(new Headers(init.headers)) } }) })
  try {
    assert.ok(cms.config.endpoints.some(endpoint => endpoint.path === '/production-content/:collection'), 'Production content endpoint must be registered')
    const fixtureModule = await cms.create({ collection: 'modules', data: { name: 'Fixture', key: 'production-fixture', defaultMonthlyPrice: 0,
      contentCollections: ['services', 'pages', 'homepage', 'doctors', 'technology'] } as never })
    const tenants = []
    for (const slug of ['roomchang', 'foreign']) tenants.push(await cms.create({ collection: 'tenants', data: { name: slug, slug,
      domains: [{ domain: `${slug}.serviettelab.com` }], subscriptions: [{ module: fixtureModule.id, active: true }] } }))
    const [tenant, foreign] = tenants
    const password = 'isolated-production-fixture-password'
    const users = []
    for (const own of tenants) users.push({ ...await cms.create({ collection: 'users', data: { email: `${own.slug}@example.invalid`, password,
      roles: ['editor'], tenants: [{ tenant: own.id }] } as never }), collection: 'users' as const })
    const [editor, outsider] = users
    const login = await cms.login({ collection: 'users', data: { email: editor.email, password } })
    const foreignLogin = await cms.login({ collection: 'users', data: { email: outsider.email, password } })
    const headers = { Authorization: `JWT ${login.token}`, Origin: host, 'Content-Type': 'application/json' }
    const cookieHeaders = { Cookie: `payload-token=${login.token}`, Origin: host, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }
    const doc = await cms.create({ collection: 'services', user: editor, overrideAccess: false, locale: 'en', draft: true,
      data: { tenant: tenant.id, slug: 'implant-fixture', name: 'Private draft', imageUrl: 'https://roomchang.com/old.webp', _status: 'draft' } as never })
    const read = (locale = 'en', draft = true) => cms.findByID({ collection: 'services', id: doc.id, locale: locale as 'en', draft, depth: 0, fallbackLocale: false,
      user: editor, overrideAccess: false })
    const update = async (locale: string, data: Record<string, unknown>, draft = false) => cms.update({ collection: 'services', id: doc.id, locale: locale as 'en',
      user: editor, overrideAccess: false, draft, ...(draft ? {} : { publishSpecificLocale: locale as 'en' }),
      data: { ...data, _status: draft ? 'draft' : 'published', _editorialRevision: (await read(locale))._editorialRevision } as never })
    const status = async (locale = 'en') => {
      const response = await invoke(`production-publishing/services/${doc.id}?locale=${locale}`, { headers })
      assert.equal(response.status, 200, await response.clone().text())
      return response.json()
    }
    const release = async (locale = 'en', extra = {}) => invoke(`production-publishing/services/${doc.id}?locale=${locale}`, { method: 'POST', headers,
      body: JSON.stringify({ action: 'publish', expectedRevision: (await status(locale)).previewRevision, ...extra }) })
    const publicDocs = async (query = '') => {
      const response = await invoke(`production-content/services?locale=en&fallback-locale=none${query}`)
      assert.equal(response.status, 200, await response.clone().text())
      return response.json()
    }
    await t.test('Technology menu changes go through draft, sandbox and locale-specific release', async () => {
      const technology = await cms.create({ collection: 'technology', locale: 'en', user: editor, overrideAccess: false,
        data: { tenant: tenant.id, name: 'English menu item', slug: 'menu-test', order: 10, _status: 'published' } })
      await cms.create({ collection: 'technology', locale: 'en', user: outsider, overrideAccess: false,
        data: { tenant: foreign.id, name: 'Other workspace', slug: 'foreign-menu-item', showInTechnologyMenu: true, _status: 'published' } })
      assert.equal(technology.showInTechnologyMenu, false)
      const save = async (locale: 'en' | 'kh', data: { showInTechnologyMenu?: boolean; name?: string }, draft = false) => {
        const opened = await cms.findByID({ collection: 'technology', id: technology.id, locale, draft: true, user: editor, overrideAccess: false })
        return cms.update({ collection: 'technology', id: technology.id, locale, user: editor, draft, overrideAccess: false,
          ...(draft ? {} : { publishSpecificLocale: locale }), data: { ...data, _status: draft ? 'draft' : 'published', _editorialRevision: opened._editorialRevision } })
      }
      const promote = async (locale: 'en' | 'kh') => {
        const route = `production-publishing/technology/${technology.id}?locale=${locale}`
        const status = await invoke(route, { headers: cookieHeaders })
        assert.equal(status.status, 200, await status.clone().text())
        const { previewRevision } = await status.json()
        const release = await invoke(route, { method: 'POST', headers: cookieHeaders,
          body: JSON.stringify({ action: 'publish', expectedRevision: previewRevision }) })
        assert.equal(release.status, 200, await release.clone().text())
      }
      const links = async (locale: 'en' | 'kh', sandbox = false) => {
        const query = new URLSearchParams({ locale, 'fallback-locale': 'none', depth: '0',
          'where[showInTechnologyMenu][equals]': 'true', ...(sandbox ? {} : { view: 'technology-menu' }) })
        const response = await invoke(`${sandbox ? 'technology' : 'production-content/technology'}?${query}`)
        assert.equal(response.status, 200, await response.clone().text())
        return (await response.json()).docs
      }
      await promote('en')
      await save('en', { showInTechnologyMenu: true }, true)
      assert.deepEqual(await links('en', true), [], 'A saved draft must not change public sandbox navigation')
      assert.deepEqual(await links('en'), [], 'A saved draft must not change live navigation')
      await save('en', { showInTechnologyMenu: true })
      assert.deepEqual((await links('en', true)).map((record: { id: number }) => record.id), [technology.id])
      assert.deepEqual(await links('en'), [], 'Publishing to sandbox must not change live navigation')
      await promote('en')
      const expected = { id: technology.id, slug: 'menu-test', name: 'English menu item', order: 10, showInTechnologyMenu: true }
      assert.deepEqual(await links('en'), [expected])
      await save('kh', { name: 'Khmer menu item' })
      assert.deepEqual(await links('kh'), [], 'A menu link needs an active release in its own language')
      await promote('kh')
      assert.deepEqual(await links('kh'), [{ ...expected, name: 'Khmer menu item' }])
      assert.deepEqual(await links('en'), [expected])
      await save('en', { showInTechnologyMenu: false })
      await promote('en')
      assert.deepEqual(await links('en'), [])
      assert.deepEqual(await links('kh'), [])
    })
    await t.test('promoting doctor picker visibility updates all live languages and keeps each published profile', async () => {
      const doctor = await cms.create({ collection: 'doctors', locale: 'en', user: editor, overrideAccess: false,
        data: { tenant: tenant.id, name: 'English doctor', _status: 'published' } })
      const locales = ['en', 'kh', 'cn'] as const
      const update = async (locale: typeof locales[number], data: { name?: string; showInPreferredDoctorList?: boolean }) => {
        const opened = await cms.findByID({ collection: 'doctors', id: doctor.id, locale, draft: true,
          user: editor, overrideAccess: false })
        return cms.update({ collection: 'doctors', id: doctor.id, locale, publishSpecificLocale: locale,
          user: editor, overrideAccess: false, data: { ...data, _status: 'published', _editorialRevision: opened._editorialRevision } })
      }
      const promote = async (locale: typeof locales[number]) => {
        const route = `production-publishing/doctors/${doctor.id}?locale=${locale}`
        const { previewRevision } = await (await invoke(route, { headers: cookieHeaders })).json()
        const response = await invoke(route, { method: 'POST', headers: cookieHeaders,
          body: JSON.stringify({ action: 'publish', expectedRevision: previewRevision }) })
        assert.equal(response.status, 200, await response.clone().text())
      }
      const released = async (locale: typeof locales[number]) => {
        const response = await invoke(`production-content/doctors?locale=${locale}&fallback-locale=none`)
        assert.equal(response.status, 200)
        return (await response.json()).docs[0]
      }
      for (const locale of ['kh', 'cn'] as const) await update(locale, { name: `${locale} doctor` })
      for (const locale of locales) await promote(locale)
      const before = await Promise.all(locales.map(released))
      assert.ok(before.every(profile => profile?.showInPreferredDoctorList === true))
      await update('en', { showInPreferredDoctorList: false })
      await promote('en')
      for (const [index, locale] of locales.entries()) {
        const profile = await released(locale)
        assert.equal(profile?.id, doctor.id)
        assert.equal(profile.name, before[index].name)
        assert.equal(profile.showInPreferredDoctorList, false)
        assert.equal(profile._status, 'published')
      }
    })
    await t.test('doctor departments group sandbox profiles and release their headings independently', async () => {
      const department = await cms.create({ collection: 'doctor-departments', locale: 'en', user: editor, overrideAccess: false,
        data: { tenant: tenant.id, name: 'Endodontics', order: 40, _status: 'published' } })
      const foreignDepartment = await cms.create({ collection: 'doctor-departments', locale: 'en', user: outsider, overrideAccess: false,
        data: { tenant: foreign.id, name: 'Another workspace', order: 20, _status: 'published' } })
      const doctor = await cms.create({ collection: 'doctors', locale: 'en', user: editor, overrideAccess: false,
        data: { tenant: tenant.id, name: 'Grouping fixture', department: 'GENERAL', _status: 'published' } })
      const promote = async (collection: 'doctors' | 'doctor-departments', id: number) => {
        const route = `production-publishing/${collection}/${id}?locale=en`
        const status = await invoke(route, { headers: cookieHeaders })
        assert.equal(status.status, 200, await status.clone().text())
        const { previewRevision } = await status.json()
        const response = await invoke(route, { method: 'POST', headers: cookieHeaders,
          body: JSON.stringify({ action: 'publish', expectedRevision: previewRevision }) })
        assert.equal(response.status, 200, await response.clone().text())
      }
      const read = async (collection: string) => {
        const response = await invoke(`${collection}?locale=en&depth=1&limit=100`)
        assert.equal(response.status, 200, await response.clone().text())
        return (await response.json()).docs as Record<string, unknown>[]
      }
      const record = (docs: Record<string, unknown>[]) => docs.find(row => row.id === doctor.id)
      const update = async (doctorDepartment: number, draft: boolean) => {
        const opened = await cms.findByID({ collection: 'doctors', id: doctor.id, locale: 'en', draft: true,
          user: editor, overrideAccess: false })
        return cms.update({ collection: 'doctors', id: doctor.id, locale: 'en', draft,
          ...(draft ? {} : { publishSpecificLocale: 'en' as const }), user: editor, overrideAccess: false,
          data: { doctorDepartment, _status: draft ? 'draft' : 'published', _editorialRevision: opened._editorialRevision } })
      }

      await promote('doctors', doctor.id)
      await assert.rejects(() => update(foreignDepartment.id, true), /department|invalid/i)
      await update(department.id, true)
      assert.equal(record(await read('doctors'))?.doctorDepartment ?? null, null)
      await update(department.id, false)
      const preview = record(await read('doctors'))
      assert.equal((preview?.doctorDepartment as { id?: number })?.id, department.id)
      assert.equal(preview?.department, 'GENERAL')
      assert.deepEqual((await read('doctor-departments')).map(row => row.name), ['Endodontics'])
      assert.equal(record(await read('production-content/doctors'))?.doctorDepartment ?? null, null)
      assert.deepEqual(await read('production-content/doctor-departments'), [])

      await promote('doctors', doctor.id)
      assert.equal(record(await read('production-content/doctors'))?.doctorDepartment, department.id)
      assert.deepEqual(await read('production-content/doctor-departments'), [])
      await promote('doctor-departments', department.id)
      assert.deepEqual((await read('production-content/doctor-departments')).map(row => row.name), ['Endodontics'])
    })
    await t.test('a Roomchang editor can draft, publish to sandbox and promote Khmer Facilities copy using their browser session', async () => {
      const doc = await cms.create({ collection: 'website-text', user: editor, overrideAccess: false, locale: 'en',
        data: { tenant: tenant.id, page: 'facilities', copy: { 'facilities.hero.title': 'Fixture Facilities' }, _status: 'published' } })
      const route = `website-text/${doc.id}`
      const promoteRoute = `production-publishing/${route}?locale=kh`
      const khTitle = 'មន្ទីរព្យាបាល'
      const save = async (draft: boolean) => {
        const opened = await cms.findByID({ collection: 'website-text', id: doc.id, locale: 'kh',
          draft: true, user: editor, overrideAccess: false })
        const response = await invoke(`${route}?locale=kh&depth=0&${draft ? 'draft=true&fallback-locale=null' : 'publishSpecificLocale=kh'}`, {
          method: 'PATCH', headers: cookieHeaders, body: JSON.stringify({
            tenant: tenant.id, copy: { 'facilities.hero.title': khTitle },
            _status: draft ? 'draft' : 'published', _editorialRevision: opened._editorialRevision,
          }),
        })
        assert.equal(response.status, 200, await response.clone().text())
      }
      const read = async (collection: string) => (await (await invoke(`${collection}?locale=kh&where[page][equals]=facilities`)).json()).docs
      await save(true)
      assert.notEqual((await read('website-text'))[0].copy['facilities.hero.title'], khTitle)
      await save(false)
      assert.equal((await read('website-text'))[0].copy['facilities.hero.title'], khTitle)
      assert.deepEqual(await read('production-content/website-text'), [])
      const status = await invoke(promoteRoute, { headers: cookieHeaders })
      assert.equal(status.status, 200, await status.clone().text())
      const { previewRevision } = await status.json()
      const release = await invoke(promoteRoute, { method: 'POST', headers: cookieHeaders,
        body: JSON.stringify({ action: 'publish', expectedRevision: previewRevision }) })
      assert.equal(release.status, 200, await release.clone().text())
      assert.equal((await read('production-content/website-text'))[0].copy['facilities.hero.title'], khTitle)
    })
    await t.test('a Roomchang editor can turn the announcement on and off without changing the other channel', async () => {
      const query = new URLSearchParams({ locale: 'en', 'where[page][equals]': 'announcement' })
      const read = async (production = false) => {
        const response = await invoke(`${production ? 'production-content/' : ''}website-text?${query}`)
        assert.equal(response.status, 200, await response.clone().text())
        return (await response.json()).docs
      }
      const activeCopy = {
        'announcement.enabled': 'true',
        'announcement.imageUrl': '/og-default.jpg',
        'announcement.imageAlt': 'Happy New Year from Roomchang Dental Hospital',
      }
      const create = await invoke('website-text?locale=en&draft=true', { method: 'POST', headers: cookieHeaders,
        body: JSON.stringify({ page: 'announcement', tenant: tenant.id, copy: activeCopy, _status: 'draft' }) })
      assert.equal(create.status, 201, await create.clone().text())
      const { doc: announcement } = await create.json()
      const save = async (copy: Record<string, string>, draft = false) => {
        const opened = await cms.findByID({ collection: 'website-text', id: announcement.id, locale: 'en', draft: true,
          user: editor, overrideAccess: false })
        return invoke(`website-text/${announcement.id}?locale=en&${draft ? 'draft=true' : 'publishSpecificLocale=en'}`, {
          method: 'PATCH', headers: cookieHeaders, body: JSON.stringify({ tenant: tenant.id, copy,
            _status: draft ? 'draft' : 'published', _editorialRevision: opened._editorialRevision }),
        })
      }
      const promote = async () => {
        const route = `production-publishing/website-text/${announcement.id}?locale=en`
        const status = await invoke(route, { headers: cookieHeaders })
        assert.equal(status.status, 200, await status.clone().text())
        const { previewRevision } = await status.json()
        const response = await invoke(route, { method: 'POST', headers: cookieHeaders,
          body: JSON.stringify({ action: 'publish', expectedRevision: previewRevision }) })
        assert.equal(response.status, 200, await response.clone().text())
      }

      assert.deepEqual(await read(), [], 'A private draft must stay out of the sandbox feed')
      assert.deepEqual(await read(true), [])
      const missingAlt = await save({ ...activeCopy, 'announcement.imageAlt': '' })
      assert.ok(missingAlt.status >= 400, 'An enabled announcement needs an image description')
      const sandboxOn = await save(activeCopy)
      assert.equal(sandboxOn.status, 200, await sandboxOn.clone().text())
      assert.deepEqual((await read())[0].copy, activeCopy)
      assert.deepEqual(await read(true), [], 'A sandbox publish must stay out of the production feed')
      await promote()
      assert.deepEqual((await read(true))[0].copy, activeCopy)

      const disabledCopy = { ...activeCopy, 'announcement.enabled': 'false' }
      const draftOff = await save(disabledCopy, true)
      assert.equal(draftOff.status, 200, await draftOff.clone().text())
      assert.deepEqual((await read())[0].copy, activeCopy)
      const sandboxOff = await save(disabledCopy)
      assert.equal(sandboxOff.status, 200, await sandboxOff.clone().text())
      assert.deepEqual((await read())[0].copy, disabledCopy)
      assert.deepEqual((await read(true))[0].copy, activeCopy)
      await promote()
      assert.deepEqual((await read(true))[0].copy, disabledCopy)
    })
    await t.test('inconsistent saved Website Text cannot freeze invalid page, unknown keys or incomplete warranty content', async () => {
      const { readPublishedSnapshots } = await import('../src/lib/production-publishing')
      for (const [page, copy, expected] of [
        [null, {}, /valid page/],
        ['warranty', null, /warranty terms/],
        ['warranty', {}, /warranty terms/],
        ['warranty', { 'warranty.terms': { injected: 'invalid' } }, /invalid/],
        ['site-settings', { unknownSecret: 'private' }, /invalid/],
      ] as const) {
        const req = { context: {}, payload: { find: async () => ({ docs: [{ id: 1, tenant: tenant.id, page, copy, _status: 'published' }] }) } }
        await assert.rejects(() => readPublishedSnapshots(req as never, tenant.id, 'website-text', 1), expected)
      }
    })
    await t.test('Website Text snapshot retains source key order and null copy without manufacturing pending revisions', async () => {
      const { readPublishedSnapshots } = await import('../src/lib/production-publishing')
      const req = await createLocalReq({ user: editor, req: { headers: new Headers({ host: 'roomchang.serviettelab.com' }) } }, cms)
      const copy = { 'pricing.hero.body': 'Original body', 'pricing.hero.heading': 'Original heading' }
      const ordered = await cms.create({ collection: 'website-text', user: editor, overrideAccess: false, locale: 'en',
        data: { tenant: tenant.id, page: 'pricing', copy, _status: 'published' } })
      const frozen = await readPublishedSnapshots(req, tenant.id, 'website-text', ordered.id)
      assert.deepEqual(Object.keys((frozen.en as { copy: object }).copy), Object.keys(copy))
      const nullable = await cms.create({ collection: 'website-text', user: editor, overrideAccess: false, locale: 'en',
        data: { tenant: tenant.id, page: 'faq', copy: null, _status: 'published' } })
      const empty = await readPublishedSnapshots(req, tenant.id, 'website-text', nullable.id)
      assert.equal((empty.en as { copy: unknown }).copy, null)
    })
    await t.test('production retains registered public Website Text credentials and strips editorial tokens', async () => {
      const source = await cms.create({ collection: 'website-text', user: editor, overrideAccess: false, locale: 'en',
        data: { tenant: tenant.id, page: 'director-message', copy: { 'directorMessage.portrait.credentials': 'Public clinical qualifications' }, _status: 'published' } })
      const route = `production-publishing/website-text/${source.id}?locale=en`
      const state = await (await invoke(route, { headers: cookieHeaders })).json()
      const released = await invoke(route, { method: 'POST', headers: cookieHeaders,
        body: JSON.stringify({ action: 'publish', expectedRevision: state.previewRevision }) })
      assert.equal(released.status, 200, await released.clone().text())
      const response = await invoke('production-content/website-text?locale=en&fallback-locale=none&where[page][equals]=director-message')
      const result = (await response.json()).docs[0]
      assert.equal(result.copy['directorMessage.portrait.credentials'], 'Public clinical qualifications')
      assert.equal(JSON.stringify(result).includes('_editorialRevision'), false)
    })
    await t.test('shared website records can only save and promote from English, preserving every release and version on rejection', async () => {
      const shared = await cms.create({ collection: 'website-text', user: editor, overrideAccess: false, locale: 'en',
        data: { tenant: tenant.id, page: 'site-settings', copy: { 'siteSettings.socialSharingImage': '/og-default.jpg' }, _status: 'published' } })
      const route = `production-publishing/website-text/${shared.id}`
      const state = async (locale: string) => {
        const response = await invoke(`${route}?locale=${locale}`, { headers: cookieHeaders })
        assert.equal(response.status, 200, await response.clone().text())
        return response.json()
      }
      const { readPublishedSnapshots } = await import('../src/lib/production-publishing')
      const req = await createLocalReq({ user: editor, req: { headers: new Headers({ host: 'roomchang.serviettelab.com' }) } }, cms)
      assert.deepEqual(Object.keys(await readPublishedSnapshots(req, tenant.id, 'website-text', shared.id)), ['en'], 'Bootstrap must not obtain non-English shared snapshots')
      const english = await state('en')
      assert.equal(english.canPublish, true)
      assert.equal((await invoke(`${route}?locale=en`, { method: 'POST', headers: cookieHeaders,
        body: JSON.stringify({ action: 'publish', expectedRevision: english.previewRevision }) })).status, 200)
      const stores = async () => ({
        source: await cms.db.findOne({ collection: 'website-text', locale: 'all', where: { id: { equals: shared.id } } }),
        versions: await cms.db.findVersions({ collection: 'website-text', locale: 'all', pagination: false, sort: 'id', where: { parent: { equals: shared.id } } }),
        releases: await cms.db.find({ collection: 'production-releases', pagination: false, sort: 'id' }),
        events: await cms.db.find({ collection: 'production-release-events', pagination: false, sort: 'id' }),
      })
      const before = await stores()
      for (const locale of ['kh', 'cn']) {
        const denied = await state(locale)
        assert.equal(denied.canPublish, false)
        assert.match(denied.cannotPublishReason, /English/)
        for (const action of ['publish', 'unpublish']) {
          const response = await invoke(`${route}?locale=${locale}`, { method: 'POST', headers: cookieHeaders,
            body: JSON.stringify({ action, expectedRevision: denied.previewRevision }) })
          assert.equal(response.status, 403, await response.clone().text())
          assert.match(await response.text(), /English/)
        }
        const opened = await cms.findByID({ collection: 'website-text', id: shared.id, draft: true, locale: 'en', user: editor, overrideAccess: false })
        const response = await invoke(`website-text/${shared.id}?locale=${locale}&publishSpecificLocale=en`, { method: 'PATCH', headers: cookieHeaders,
          body: JSON.stringify({ copy: { 'siteSettings.socialSharingImage': '/changed.jpg' }, _status: 'published', _editorialRevision: opened._editorialRevision }) })
        assert.ok(response.status >= 400, await response.clone().text())
      }
      assert.deepEqual(await stores(), before, 'Rejected writes must preserve editorial, history and production stores')
    })
    await t.test('draft and preview publication do not create a production release', async () => {
      assert.deepEqual((await publicDocs()).docs, [])
      assert.equal((await status()).canPublish, false)
      assert.equal((await release()).status, 409)
      for (const locale of ['en', 'kh', 'cn']) await update(locale, { name: `${locale} preview original`, content: [{ type: 'text', text: `${locale} original body` }] })
      assert.deepEqual((await publicDocs('&draft=true')).docs, [])
    })
    await t.test('production promotion writes only releases and freezes each reviewed locale', async () => {
      const editorial = async () => ({ parent: await cms.db.findOne({ collection: 'services', locale: 'all', where: { id: { equals: doc.id } } }),
        versions: await cms.db.findVersions({ collection: 'services', locale: 'all', pagination: false, sort: 'id', where: { parent: { equals: doc.id } } }) })
      const before = await editorial()
      for (const locale of ['en', 'kh', 'cn']) assert.equal((await release(locale)).status, 200)
      assert.deepEqual(await editorial(), before, 'Release must preserve every editorial row, draft and version')
      const response = await publicDocs()
      assert.equal(response.docs[0].id, doc.id)
      assert.equal(response.docs[0].name, 'en preview original')
      assert.equal(JSON.stringify(response).includes('actor'), false)
      assert.equal((await status()).productionPublished, true)
    })
    await t.test('new drafts and preview publications cannot mutate frozen production', async () => {
      const before = await publicDocs()
      await update('kh', { name: 'Khmer private draft' }, true)
      await update('en', { name: 'New English preview', imageUrl: 'https://roomchang.com/new.webp', content: [{ type: 'text', text: 'New English body' }] })
      assert.deepEqual(await publicDocs(), before)
      assert.equal((await read('kh')).name, 'Khmer private draft')
      assert.equal((await release('en')).status, 200)
      for (const locale of ['en', 'kh', 'cn']) {
        const result = await invoke(`production-content/services?locale=${locale}&fallback-locale=none`)
        const released = (await result.json()).docs[0]
        assert.equal(released.imageUrl, 'https://roomchang.com/new.webp', 'Shared images propagate across released languages')
        assert.equal(released.name, locale === 'en' ? 'New English preview' : `${locale} preview original`)
        assert.equal(released.content[0].text, locale === 'en' ? 'New English body' : `${locale} original body`, 'Localized containers retain their language scope')
      }
      assert.equal((await read('kh')).name, 'Khmer private draft')
    })
    await t.test('stale reviews and client supplied snapshots are rejected', async () => {
      const reviewed = await status()
      await update('en', { name: 'Another published preview' })
      const stale = await invoke(`production-publishing/services/${doc.id}?locale=en`, { method: 'POST', headers,
        body: JSON.stringify({ action: 'publish', expectedRevision: reviewed.previewRevision }) })
      assert.equal(stale.status, 409)
      for (const injected of [{ snapshot: {} }, { tenant: foreign.id }, { data: { name: 'Injected' } }]) assert.equal((await release('en', injected)).status, 400)
      assert.equal((await publicDocs()).docs[0].name, 'New English preview')
    })
    await t.test('depth-one media captions are frozen until an explicit reviewed promotion', async () => {
      const now = new Date().toISOString()
      const media = await cms.db.create({ collection: 'media', data: { tenant: tenant.id, prefix: 'roomchang/homepage', filename: 'frozen-release.webp', mimeType: 'image/webp', filesize: 100,
        url: 'https://roomchang.com/frozen-release.webp', alt: { en: 'Original alt', kh: 'Khmer alt', cn: 'Chinese alt' }, createdAt: now, updatedAt: now } })
      const home = await cms.create({ collection: 'homepage', locale: 'en', user: editor, overrideAccess: false,
        data: { tenant: tenant.id, heroPill: 'Published homepage', slides: [{ image: media.id, title: 'English frozen caption' }], _status: 'published' } as never })
      const route = `production-publishing/homepage/${home.id}?locale=en`
      const state = async () => (await (await invoke(route, { headers })).json())
      let reviewed = await state()
      assert.equal((await invoke(route, { method: 'POST', headers, body: JSON.stringify({ action: 'publish', expectedRevision: reviewed.previewRevision }) })).status, 200)
      const publicHome = async () => (await (await invoke('production-content/homepage?locale=en&fallback-locale=none')).json()).docs[0]
      const before = await publicHome()
      assert.equal(before.slides[0].image.id, media.id)
      assert.equal(before.slides[0].image.alt, 'Original alt')
      const opened = await cms.findByID({ collection: 'media', id: media.id, locale: 'en', user: editor, overrideAccess: false })
      await cms.update({ collection: 'media', id: media.id, locale: 'en', user: editor, overrideAccess: false,
        data: { alt: 'Updated preview alt', _editorialRevision: opened._editorialRevision } as never })
      assert.deepEqual(await publicHome(), before)
      assert.equal((await invoke(route, { method: 'POST', headers, body: JSON.stringify({ action: 'publish', expectedRevision: reviewed.previewRevision }) })).status, 409)
      reviewed = await state()
      assert.equal((await invoke(route, { method: 'POST', headers, body: JSON.stringify({ action: 'publish', expectedRevision: reviewed.previewRevision }) })).status, 200)
      assert.equal((await publicHome()).slides[0].image.alt, 'Updated preview alt')
      const khRoute = `production-publishing/homepage/${home.id}?locale=kh`
      const khReview = await (await invoke(khRoute, { headers })).json()
      assert.equal((await invoke(khRoute, { method: 'POST', headers, body: JSON.stringify({ action: 'publish', expectedRevision: khReview.previewRevision }) })).status, 200)
      const noFallback = (await (await invoke('production-content/homepage?locale=kh&fallback-locale=none')).json()).docs[0]
      assert.ok(noFallback.slides[0].title == null)
      const withFallback = (await (await invoke('production-content/homepage?locale=kh&fallback-locale=en')).json()).docs[0]
      assert.equal(withFallback.slides[0].title, 'English frozen caption', 'Fallback applies inside shared arrays using released English data only')
    })
    await t.test('anonymous, cross tenant, native denied permissions and unsafe origins fail closed', async () => {
      const route = `production-publishing/services/${doc.id}?locale=en`
      assert.equal((await invoke(route, { method: 'POST', body: '{}' })).status, 403)
      assert.equal((await invoke(route, { headers: { Authorization: `JWT ${foreignLogin.token}` } })).status, 403)
      assert.equal((await invoke(route, { headers }, 'https://foreign.serviettelab.com')).status, 403)
      const request = { action: 'publish', expectedRevision: (await status()).previewRevision }
      for (const origin of ['https://attacker.invalid', 'https://serviettelab.com', 'null']) assert.equal((await invoke(route, { method: 'POST',
        headers: { ...cookieHeaders, Origin: origin }, body: JSON.stringify(request) })).status, 403)
      assert.equal((await invoke(route, { method: 'POST', headers: { Cookie: cookieHeaders.Cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(request) })).status, 403)
      const allowed = cms.collections.services.config.access.update
      try {
        cms.collections.services.config.access.update = () => false
        assert.equal((await invoke(route, { headers })).status, 403)
        cms.collections.services.config.access.update = ({ data }) => data?._status !== 'published'
        assert.equal((await invoke(route, { headers })).status, 403, 'Production requires native published-state update permission, not draft-only update permission')
      } finally { cms.collections.services.config.access.update = allowed }
      for (const privateRoute of ['production-releases', 'production-release-events']) assert.equal((await invoke(privateRoute, { headers })).status, 403)
    })
    await t.test('public reads resolve the tenant once without loading branding or modules', async () => {
      const originalFind = cms.find
      const tenantReads: Parameters<typeof cms.find>[0][] = []
      const releaseReads: Parameters<typeof cms.find>[0][] = []
      cms.find = (async (args: Parameters<typeof cms.find>[0]) => {
        if (args.collection === 'tenants') tenantReads.push(args)
        if (args.collection === 'production-releases') releaseReads.push(args)
        return originalFind(args)
      }) as typeof cms.find
      try {
        assert.equal((await publicDocs()).totalDocs, 1)
        assert.equal(tenantReads.length, 1)
        assert.deepEqual(tenantReads[0].where, { 'domains.domain': { equals: 'roomchang.serviettelab.com' } })
        assert.deepEqual(tenantReads[0].select, { slug: true })
        assert.equal(tenantReads[0].depth, 0)
        assert.equal(tenantReads[0].limit, 1)
        assert.equal(tenantReads[0].pagination, false)
        assert.equal(releaseReads.length, 1)
        assert.deepEqual(releaseReads[0].select, { snapshots: true, locales: true })
        assert.equal((await invoke('production-content/services', {}, 'https://foreign.serviettelab.com')).status, 403)
      } finally {
        cms.find = originalFind
      }
    })
    await t.test('production reads implement equality filters, locale all and bounded pagination without trusting query tenant', async () => {
      assert.equal((await publicDocs('&where[slug][equals]=missing')).totalDocs, 0)
      assert.equal((await publicDocs('&where[slug][equals]=implant-fixture&limit=1&page=1&sort=-order')).totalDocs, 1)
      assert.equal((await publicDocs('&where[tenant][equals]=' + foreign.id)).totalDocs, 0)
      const second = await publicDocs('&limit=1&page=2')
      assert.deepEqual(second.docs, []); assert.equal(second.totalDocs, 1); assert.equal(second.hasNextPage, false); assert.equal(second.nextPage, null)
      const all = await (await invoke('production-content/services?locale=all&fallback-locale=none')).json()
      assert.deepEqual(all.docs[0].name, { en: 'New English preview', kh: 'kh preview original', cn: 'cn preview original' })
      for (const route of ['production-content/users', 'production-content/meanpack-websites', 'production-content/services?locale=fr']) assert.equal((await invoke(route)).status, 400)
      assert.equal((await invoke('production-content/services', {}, 'https://serviettelab.com')).status, 403)
    })
    await t.test('explicit bootstrap seeds only missing releases, preserves all editorial data and remains frozen', async () => {
      const helper = new URL('../src/lib/production-bootstrap.ts', import.meta.url)
      const { existsSync } = await import('node:fs')
      assert.ok(existsSync(helper), 'An explicit bootstrap helper is required')
      const { bootstrapProductionReleases } = await import(helper.href)
      const page = await cms.create({ collection: 'pages', locale: 'en', user: editor, overrideAccess: false,
        data: { tenant: tenant.id, title: 'Bootstrap published page', _status: 'published' } as never })
      await cms.update({ collection: 'pages', id: page.id, locale: 'en', draft: true, user: editor, overrideAccess: false,
        data: { title: 'Bootstrap private draft', _status: 'draft', _editorialRevision: page._editorialRevision } as never })
      const before = await cms.db.findVersions({ collection: 'pages', locale: 'all', pagination: false, sort: 'id', where: { parent: { equals: page.id } } })
      const dry = await bootstrapProductionReleases(cms, { host: new URL(host).host, apply: false })
      assert.ok(dry.candidates > 0)
      assert.equal((await (await invoke('production-content/pages')).json()).totalDocs, 0)
      const seeded = await bootstrapProductionReleases(cms, { host: new URL(host).host, apply: true })
      assert.ok(seeded.created > 0)
      assert.deepEqual(await cms.db.findVersions({ collection: 'pages', locale: 'all', pagination: false, sort: 'id', where: { parent: { equals: page.id } } }), before)
      const published = await (await invoke('production-content/pages?locale=en&fallback-locale=none')).json()
      assert.equal(published.docs[0].title, 'Bootstrap published page')
      const latest = await cms.findByID({ collection: 'pages', id: page.id, locale: 'en', draft: true, user: editor })
      await cms.update({ collection: 'pages', id: page.id, locale: 'en', user: editor, data: { title: 'Later preview', _status: 'published', _editorialRevision: latest._editorialRevision } as never })
      assert.equal((await (await invoke('production-content/pages?locale=en')).json()).docs[0].title, 'Bootstrap published page')
      assert.equal((await bootstrapProductionReleases(cms, { host: new URL(host).host, apply: true })).created, 0, 'Bootstrap never overwrites existing releases')
    })
    await t.test('remote initial bootstrap requires Roomchang publisher authorization and never overwrites existing releases', async () => {
      assert.equal((await invoke('production-bootstrap', { method: 'POST', body: JSON.stringify({ action: 'bootstrap' }) })).status, 403)
      assert.equal((await invoke('production-bootstrap', { method: 'POST', headers: { ...headers, Authorization: `JWT ${foreignLogin.token}` }, body: JSON.stringify({ action: 'bootstrap' }) })).status, 403)
      assert.equal((await invoke('production-bootstrap', { method: 'POST', headers, body: JSON.stringify({ action: 'bootstrap', snapshots: {} }) })).status, 400)
      const page = await cms.create({ collection: 'pages', locale: 'en', user: editor, overrideAccess: false,
        data: { tenant: tenant.id, title: 'Remote bootstrap published page', _status: 'published' } as never })
      const before = await cms.db.findVersions({ collection: 'pages', locale: 'all', pagination: false, sort: 'id', where: { parent: { equals: page.id } } })
      const seeded = await invoke('production-bootstrap', { method: 'POST', headers, body: JSON.stringify({ action: 'bootstrap' }) })
      assert.equal(seeded.status, 200, await seeded.clone().text())
      assert.equal((await seeded.json()).created, 1)
      assert.deepEqual(await cms.db.findVersions({ collection: 'pages', locale: 'all', pagination: false, sort: 'id', where: { parent: { equals: page.id } } }), before)
      const again = await invoke('production-bootstrap', { method: 'POST', headers, body: JSON.stringify({ action: 'bootstrap' }) })
      assert.equal((await again.json()).created, 0)
    })
    await t.test('preview unpublish and delete never remove production; production unpublish is deliberate', async () => {
      await update('en', {}, true)
      assert.equal((await publicDocs()).totalDocs, 1)
      const reviewed = await status()
      const response = await invoke(`production-publishing/services/${doc.id}?locale=en`, { method: 'POST', headers,
        body: JSON.stringify({ action: 'unpublish', expectedRevision: reviewed.previewRevision }) })
      assert.equal(response.status, 200)
      assert.equal((await publicDocs()).totalDocs, 0)
      assert.equal((await (await invoke('production-content/services?locale=kh')).json()).totalDocs, 1)
      const deletionReq = await createLocalReq({ user: editor, locale: 'en' }, cms)
      deletionReq.headers.set('if-match', String((await read('en'))._editorialRevision))
      await cms.delete({ collection: 'services', id: doc.id, user: editor, overrideAccess: false, req: deletionReq })
      assert.equal((await (await invoke('production-content/services?locale=kh')).json()).totalDocs, 1)
    })
  } finally { await cms.destroy(); await rm(directory, { recursive: true, force: true }) }
})
