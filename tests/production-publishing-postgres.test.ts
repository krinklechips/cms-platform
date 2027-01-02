import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import pg from 'pg'
import { drizzle } from '@payloadcms/db-postgres/drizzle/node-postgres'
import { postgresAdapter, type PostgresAdapter } from '@payloadcms/db-postgres'
import { buildConfig, createLocalReq, getPayload, handleEndpoints, initTransaction, commitTransaction, type Payload } from 'payload'
import { ProductionReleases, ProductionReleaseEvents } from '../src/collections/ProductionReleases'
import { productionPublishingEndpoints } from '../src/lib/production-publishing'
import { withDrafts } from '../src/lib/with-drafts'
import { withEditorialConcurrency } from '../src/lib/with-editorial-concurrency'
import { lockEditorialDocument } from '../src/lib/editorial-lock'
import { migrations } from '../src/migrations'

const binaries = '/opt/homebrew/opt/postgresql@18/bin'
test('isolated PostgreSQL release migration preserves all tables and native preview lock prevents stale promotion races', {
  timeout: 120000, skip: !existsSync(`${binaries}/initdb`) ? 'Local PostgreSQL unavailable' : false,
}, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'production-release-pg-'))
  const cluster = path.join(directory, 'cluster')
  const socket = net.createServer()
  await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve))
  const port = (socket.address() as net.AddressInfo).port
  await new Promise<void>(resolve => socket.close(() => resolve()))
  const command = (name: string, args: string[]) => execFileSync(`${binaries}/${name}`, args, {
    encoding: 'utf8', env: { PATH: process.env.PATH, HOME: directory, LC_ALL: 'C', NODE_ENV: 'test' },
  })
  let running = false; let cms: Payload | undefined; let pool: pg.Pool | undefined
  const acquired = new Set<pg.PoolClient>()
  class FixturePool extends pg.Pool {
    constructor(options?: pg.PoolConfig) { super(options); this.on('acquire', client => acquired.add(client)); this.on('release', (_error, client) => acquired.delete(client)) }
  }
  try {
    command('initdb', ['-D', cluster, '-U', 'production_fixture', '-A', 'trust', '--no-locale'])
    command('pg_ctl', ['-D', cluster, '-l', path.join(directory, 'postgres.log'), '-o', `-h 127.0.0.1 -p ${port} -k ${directory}`, '-w', 'start'])
    running = true
    const options = { host: '127.0.0.1', port, user: 'production_fixture', database: 'postgres', ssl: false as const }
    pool = new pg.Pool(options)
    await t.test('the real additive migration changes only the two new release tables', async () => {
      const migration = migrations.find(item => item.name === '20261202_140000_production_releases')!
      assert.ok(migration)
      for (const previous of migrations.slice(0, migrations.indexOf(migration))) await previous.up({ db: drizzle(pool!) } as never)
      const tenant = (await pool!.query("INSERT INTO tenants(name,slug) VALUES('Release fixture','release-fixture') RETURNING id")).rows[0].id
      const page = (await pool!.query("INSERT INTO pages(tenant_id,slug,_status) VALUES($1,'existing-release-page','published') RETURNING id", [tenant])).rows[0].id
      for (const locale of ['en', 'kh', 'cn']) await pool!.query('INSERT INTO pages_locales(_parent_id,_locale,title) VALUES($1,$2,$3)', [page, locale, `${locale} original`])
      const version = (await pool!.query("INSERT INTO _pages_v(parent_id,version_tenant_id,version__status,latest) VALUES($1,$2,'draft',true) RETURNING id", [page, tenant])).rows[0].id
      for (const locale of ['en', 'kh', 'cn']) await pool!.query('INSERT INTO _pages_v_locales(_parent_id,_locale,version_title) VALUES($1,$2,$3)', [version, locale, `${locale} private draft`])
      const tables = (await pool!.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name")).rows.map(row => row.table_name as string)
      const columns = async () => (await pool!.query("SELECT table_name,column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position")).rows
      const beforeColumns = await columns()
      const rows = new Map<string, unknown>()
      for (const table of tables) rows.set(table, (await pool!.query(`SELECT * FROM "${table}" ORDER BY id`)).rows)
      await migration.up({ db: drizzle(pool!) } as never)
      const added = new Set(['production_releases', 'production_release_events'])
      assert.deepEqual((await columns()).filter(row => !added.has(row.table_name)), beforeColumns)
      for (const table of tables) assert.deepEqual((await pool!.query(`SELECT * FROM "${table}" ORDER BY id`)).rows, rows.get(table), `${table} must be preserved`)
      await assert.rejects(() => migration.down({ db: drizzle(pool!) } as never), /retained/)
      t.diagnostic(`Verified preservation of ${tables.length} existing tables and all editorial/draft/version rows`)
    })
    await t.test('Website Text page migration only appends enum choices and preserves every existing table row', async () => {
      const migration = migrations.find(item => item.name === '20261203_032014_roomchang_editing_pages')!
      assert.ok(migration)
      const tables = (await pool!.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name")).rows.map(row => row.table_name as string)
      const before = new Map<string, unknown>()
      for (const table of tables) before.set(table, (await pool!.query(`SELECT * FROM "${table}" ORDER BY id`)).rows)
      const enums = async () => (await pool!.query("SELECT t.typname,e.enumlabel FROM pg_type t JOIN pg_enum e ON e.enumtypid=t.oid WHERE t.typname IN ('enum_website_text_page','enum__website_text_v_version_page') ORDER BY t.typname,e.enumsortorder")).rows
      const oldEnums = await enums()
      const client = await pool!.connect()
      try {
        await client.query('BEGIN')
        await migration.up({ db: drizzle(client) } as never)
        await client.query('COMMIT')
      } catch (error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
      const current = await enums()
      const snapshot = JSON.parse(readFileSync(new URL('../src/migrations/20261203_032014_roomchang_editing_pages.json', import.meta.url), 'utf8'))
      for (const name of ['enum_website_text_page', 'enum__website_text_v_version_page']) {
        assert.equal(oldEnums.filter(row => row.typname === name).length, 23)
        assert.deepEqual(current.filter(row => row.typname === name).map(row => row.enumlabel), snapshot.enums[`public.${name}`].values)
      }
      for (const table of tables) assert.deepEqual((await pool!.query(`SELECT * FROM "${table}" ORDER BY id`)).rows, before.get(table), `${table} must be preserved by enum-only migration`)
      await assert.rejects(() => migration.down({ db: drizzle(pool!) } as never), /retained/)
      t.diagnostic(`Verified enum-only migration and ${tables.length} unchanged tables`)
    })
    await t.test('ENOCH and SEO setup adds draft pages and Roomchang’s allowance without rewriting existing tenants', async () => {
      const migration = migrations.find(item => item.name.endsWith('_enoch_editorial_and_seo'))!
      assert.ok(migration)
      const roomchang = (await pool!.query("INSERT INTO tenants(name,slug) VALUES('Roomchang','roomchang') RETURNING id")).rows[0].id
      const tenantRows = async () => (await pool!.query("SELECT * FROM tenants WHERE slug <> 'wearenoch' ORDER BY id")).rows
      const before = await tenantRows()
      await migration.up({ db: drizzle(pool!) } as never)
      assert.deepEqual(await tenantRows(), before)
      const domain = await pool!.query("SELECT t.slug, d.domain FROM tenants t JOIN tenants_domains d ON t.id=d._parent_id WHERE t.slug='wearenoch'")
      assert.deepEqual(domain.rows, [{ slug: 'wearenoch', domain: 'wearenoch.serviettelab.com' }])
      const pages = await pool!.query("SELECT page::text AS page, _status FROM enoch_pages ORDER BY page::text")
      assert.deepEqual(pages.rows, ['about', 'banner', 'faq', 'homepage'].map(page => ({ page, _status: 'draft' })))
      assert.equal((await pool!.query('SELECT count(*)::int AS count FROM _enoch_pages_v WHERE latest=true')).rows[0].count, 4)
      assert.equal((await pool!.query('SELECT count(*)::int AS count FROM enoch_pages_sections')).rows[0].count, 12)
      assert.equal((await pool!.query('SELECT count(*)::int AS count FROM _enoch_pages_v_version_sections')).rows[0].count, 12)
      const seo = await pool!.query('SELECT tenant_id, included_keywords::int AS allowance FROM seo_keyword_plans')
      assert.deepEqual(seo.rows, [{ tenant_id: roomchang, allowance: 10 }])
      assert.equal((await pool!.query('SELECT count(*)::int AS count FROM seo_keyword_plans_keywords')).rows[0].count, 0)
      await assert.rejects(() => migration.down({ db: drizzle(pool!) } as never), /retained/)
    })
    await t.test('Technology menu migration preserves Technology drafts, published content and frozen releases', async () => {
      const menu = migrations.find(item => item.name.endsWith('_technology_menu'))!
      assert.ok(menu)
      const afterEnoch = migrations.findIndex(item => item.name.endsWith('_enoch_editorial_and_seo')) + 1
      const database = pool!
      const args = { db: drizzle(database) } as never
      for (const previous of migrations.slice(afterEnoch, migrations.indexOf(menu))) await previous.up(args)
      const tenantId = (await database.query("SELECT id FROM tenants WHERE slug='roomchang'")).rows[0].id
      const pageId = (await database.query("INSERT INTO technology(tenant_id,slug,_status) VALUES($1,'existing-technology','published') RETURNING id", [tenantId])).rows[0].id
      const versionId = (await database.query("INSERT INTO _technology_v(parent_id,version_tenant_id,version_slug,version__status,latest) VALUES($1,$2,'unpublished-title','draft',true) RETURNING id", [pageId, tenantId])).rows[0].id
      await database.query("INSERT INTO technology_locales(_parent_id,_locale,name) VALUES($1,'en','Existing Technology page')", [pageId])
      await database.query("INSERT INTO _technology_v_locales(_parent_id,_locale,version_name) VALUES($1,'en','Unsaved-to-live title')", [versionId])
      await database.query("INSERT INTO production_releases(tenant_id,doc_collection,document_i_d,snapshots,locales,revisions,released_at) VALUES($1,'technology',$2,$3,'[\"en\"]','{}',now())",
        [tenantId, String(pageId), JSON.stringify({ en: { id: pageId, slug: 'existing-technology', name: 'Frozen title' } })])
      const tables = ['technology', '_technology_v', 'technology_locales', '_technology_v_locales', 'production_releases']
      const records = () => Promise.all(tables.map(table => database.query(`SELECT to_jsonb(row) - 'show_in_technology_menu' - 'version_show_in_technology_menu' AS record FROM "${table}" AS row ORDER BY id`).then(result => result.rows)))
      const policies = () => database.query("SELECT relname,relrowsecurity FROM pg_class JOIN pg_namespace ON pg_namespace.oid = relnamespace WHERE nspname = 'public' ORDER BY relname").then(result => result.rows)
      const before = await records()
      const policiesBefore = await policies()
      await menu.up(args)
      assert.deepEqual(await records(), before)
      assert.deepEqual(await policies(), policiesBefore)
      assert.deepEqual((await database.query('SELECT show_in_technology_menu FROM technology WHERE id=$1', [pageId])).rows, [{ show_in_technology_menu: false }])
      assert.deepEqual((await database.query('SELECT version_show_in_technology_menu FROM _technology_v WHERE id=$1', [versionId])).rows, [{ version_show_in_technology_menu: false }])
      await assert.rejects(() => menu.down(args), /retained/)
    })
    await t.test('Announcement migration extends both page enums and preserves existing Website Text and release rows', async () => {
      const migration = migrations.find(item => item.name.endsWith('_roomchang_announcement'))!
      assert.ok(migration)
      const database = pool!
      const args = { db: drizzle(database) } as never
      const tenantId = (await database.query("SELECT id FROM tenants WHERE slug='roomchang'")).rows[0].id
      const parentId = (await database.query("INSERT INTO website_text(tenant_id,page,_status) VALUES($1,'site-settings','published') RETURNING id", [tenantId])).rows[0].id
      const versionId = (await database.query("INSERT INTO _website_text_v(parent_id,version_tenant_id,version_page,version__status,latest) VALUES($1,$2,'site-settings','draft',true) RETURNING id", [parentId, tenantId])).rows[0].id
      await database.query("INSERT INTO website_text_locales(_parent_id,_locale,copy) VALUES($1,'en',$2)", [parentId, { 'siteSettings.footerPhoneUrl': 'tel:+85569811338' }])
      await database.query("INSERT INTO _website_text_v_locales(_parent_id,_locale,version_copy) VALUES($1,'en',$2)", [versionId, { 'siteSettings.footerPhoneUrl': 'tel:+85511222333' }])
      const tables = ['website_text', 'website_text_locales', '_website_text_v', '_website_text_v_locales', 'production_releases']
      const records = () => Promise.all(tables.map(table => database.query(`SELECT * FROM "${table}" ORDER BY id`).then(result => result.rows)))
      const enumValues = async () => (await database.query(`SELECT
        enum_range(NULL::public.enum_website_text_page)::text[] AS page,
        enum_range(NULL::public.enum__website_text_v_version_page)::text[] AS version_page`)).rows[0]
      const before = await records()
      const beforeValues = await enumValues()
      await migration.up(args)
      assert.deepEqual(await records(), before)
      assert.deepEqual(await enumValues(), {
        page: [...beforeValues.page, 'announcement'],
        version_page: [...beforeValues.version_page, 'announcement'],
      })
      await assert.rejects(() => migration.down(args), /retained/)
    })
    // The native race uses a second empty owned database, leaving migration preservation evidence intact.
    await pool.query('CREATE DATABASE production_race_fixture')
    const key = randomUUID()
    cms = await getPayload({ key, config: buildConfig({ secret: 'production-race-fixture-only', telemetry: false, typescript: { autoGenerate: false },
      db: postgresAdapter({ pool: { ...options, database: 'production_race_fixture' }, push: true, disableCreateDatabase: true, pg: { ...pg, Pool: FixturePool } }),
      localization: { locales: ['en', 'kh', 'cn'], defaultLocale: 'en', fallback: false },
      endpoints: productionPublishingEndpoints,
      collections: [
        { slug: 'users', auth: true, fields: [{ name: 'roles', type: 'select', hasMany: true, options: ['editor'] },
          { name: 'tenants', type: 'array', fields: [{ name: 'tenant', type: 'relationship', relationTo: 'tenants' }] }] },
        { slug: 'tenants', fields: [{ name: 'name', type: 'text' }, { name: 'slug', type: 'text' }, { name: 'enabledCollections', type: 'json' },
          { name: 'domains', type: 'array', fields: [{ name: 'domain', type: 'text' }] }] },
        withEditorialConcurrency(withDrafts({ slug: 'pages', access: { read: () => true, update: ({ req }) => Boolean(req.user) },
          fields: [{ name: 'tenant', type: 'relationship', relationTo: 'tenants' }, { name: 'title', type: 'text', localized: true },
            { name: 'slug', type: 'text', localized: true }] })),
        { slug: 'website-text', fields: [{ name: 'page', type: 'text' }, { name: 'copy', type: 'json', localized: true }] },
        { slug: 'technology', fields: [{ name: 'slug', type: 'text' }, { name: 'name', type: 'text', localized: true },
          { name: 'order', type: 'number' }, { name: 'showInTechnologyMenu', type: 'checkbox' }] },
        ProductionReleases, ProductionReleaseEvents,
      ],
    }) })
    const payload = cms
    const tenant = await payload.create({ collection: 'tenants', data: { name: 'Roomchang', slug: 'roomchang', enabledCollections: ['pages'], domains: [{ domain: 'roomchang.serviettelab.com' }] } as never })
    const user = { ...await payload.create({ collection: 'users', data: { email: 'race@example.invalid', password: 'isolated-race-password', roles: ['editor'], tenants: [{ tenant: tenant.id }] } as never }), collection: 'users' as const }
    const login = await payload.login({ collection: 'users', data: { email: user.email, password: 'isolated-race-password' } })
    const source = await payload.create({ collection: 'pages', locale: 'en', data: { tenant: tenant.id, title: 'Reviewed preview', _status: 'published' } as never })
    const headers = { host: 'roomchang.serviettelab.com', authorization: `JWT ${login.token}`, 'Content-Type': 'application/json' }
    const invoke = (method = 'GET', body?: unknown) => handleEndpoints({ config: payload.config, payloadInstanceCacheKey: key,
      request: new Request(`https://roomchang.serviettelab.com/api/production-publishing/pages/${source.id}?locale=en`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }) })
    const reviewed = await (await invoke()).json()
    const writer = await createLocalReq({ locale: 'en', user }, payload)
    await initTransaction(writer)
    await lockEditorialDocument(writer, 'pages', source.id)
    const opened = await payload.findByID({ collection: 'pages', id: source.id, locale: 'en', draft: true, user, req: writer })
    await payload.update({ collection: 'pages', id: source.id, locale: 'en', user, req: writer,
      data: { title: 'New preview committed during promotion', _status: 'published', _editorialRevision: opened._editorialRevision } as never })
    let finished = false
    const pending = invoke('POST', { action: 'publish', expectedRevision: reviewed.previewRevision }).then(response => { finished = true; return response })
    const db = (payload.db as unknown as PostgresAdapter).pool
    let waiting = false
    for (let attempt = 0; attempt < 200; attempt++) {
      if ((await db.query("SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted")).rowCount) { waiting = true; break }
      if (finished) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.equal(waiting, true, 'Promotion must wait for the native preview document transaction lock')
    await commitTransaction(writer)
    assert.equal((await pending).status, 409, 'A preview committed during promotion invalidates the reviewed revision')
    assert.equal((await payload.count({ collection: 'production-releases' })).totalDocs, 0)
    const fresh = await (await invoke()).json()
    assert.equal((await invoke('POST', { action: 'publish', expectedRevision: fresh.previewRevision })).status, 200)

    await t.test('public slug lookup skips unrelated release payloads while preserving locale fallback and tenant scope', async t => {
      const otherTenant = await payload.create({ collection: 'tenants', data: { name: 'Other fixture', slug: 'another-fixture' } as never })
      const release = (id: number, en: Record<string, unknown>, kh: Record<string, unknown>, locales = ['en', 'kh'], owner = tenant.id) =>
        db.query('INSERT INTO production_releases (tenant_id, doc_collection, document_i_d, snapshots, locales, revisions, released_at) VALUES ($1,$2,$3,$4,$5,$6,now())',
          [owner, 'pages', String(id), JSON.stringify({ en: { id, ...en }, kh: { id, ...kh } }), JSON.stringify(locales), '{}'])
      await Promise.all([
        release(700, { slug: 'english-path', title: 'Shared title' }, { slug: 'fixture-slug', title: null }),
        release(701, { slug: 'fixture-slug', title: 'Fallback path' }, { slug: null, title: 'Khmer copy' }),
        release(702, { slug: 'fixture-slug' }, { slug: 'fixture-slug' }, ['en']),
        release(703, { slug: 'fixture-slug' }, { slug: 'fixture-slug' }, ['en', 'kh'], otherTenant.id),
        release(704, { slug: 'other-path' }, { slug: [{ id: 'fixture-slug' }], title: 'Legacy shape' }),
        ...Array.from({ length: 14 }, (_, i) => release(710 + i,
          { slug: `different-${i}`, body: 'fixture body '.repeat(700) },
          { slug: `different-${i}`, body: 'fixture body '.repeat(700) })),
      ])
      let fullCollectionReads = 0
      const originalFind = payload.find.bind(payload)
      t.mock.method(payload, 'find', (...args: Parameters<typeof payload.find>) => {
        if (args[0].collection === 'production-releases') fullCollectionReads++
        return originalFind(...args)
      })
      const lookup = async (fallbackLocale: 'en' | 'none') => {
        const query = new URLSearchParams({ locale: 'kh', 'fallback-locale': fallbackLocale,
          'where[slug][equals]': 'fixture-slug', sort: 'id', limit: '2' })
        const response = await handleEndpoints({ config: payload.config, payloadInstanceCacheKey: key,
          request: new Request(`https://roomchang.serviettelab.com/api/production-content/pages?${query}`, { headers: { host: 'roomchang.serviettelab.com' } }) })
        assert.equal(response.status, 200)
        return response.json()
      }
      const withFallback = await lookup('en')
      assert.equal(withFallback.totalDocs, 3)
      assert.equal(withFallback.nextPage, 2)
      assert.deepEqual(withFallback.docs.map(({ id, title }: { id: number; title: string }) => [id, title]),
        [[700, 'Shared title'], [701, 'Khmer copy']])
      const withoutFallback = await lookup('none')
      assert.equal(withoutFallback.totalDocs, 2)
      assert.deepEqual(withoutFallback.docs.map(({ id, title }: { id: number; title: string | null }) => [id, title]),
        [[700, null], [704, 'Legacy shape']])
      assert.equal(fullCollectionReads, 0, 'A PostgreSQL slug lookup must not load every release in the collection')
    })

    await t.test('public list and page reads transfer only the needed language snapshots', async t => {
      const release = async (id: number, page: string, locales = ['en', 'kh', 'cn']) => {
        const snapshots = {
          en: { id, page, copy: { title: 'English' } },
          kh: { id, page, copy: null },
          cn: { id, page, copy: { title: 'Chinese '.repeat(1000) } },
        }
        await db.query('INSERT INTO production_releases (tenant_id, doc_collection, document_i_d, snapshots, locales, revisions, released_at) VALUES ($1,$2,$3,$4,$5,$6,now())',
          [tenant.id, 'website-text', String(id), JSON.stringify(snapshots), JSON.stringify(locales), '{}'])
        return snapshots
      }
      const allSnapshots = await release(801, 'facilities')
      await release(802, 'warranty')
      await release(803, 'facilities', ['en'])

      const reads: Record<string, unknown>[][] = []
      const query = db.query.bind(db)
      t.mock.method(db, 'query', (...args: unknown[]) => {
        const result = Reflect.apply(query, db, args)
        if (typeof args[0] === 'string' && args[0].includes('jsonb_build_object') && args[0].includes('FROM production_releases')) {
          return (result as Promise<pg.QueryResult<{ snapshots: Record<string, unknown> }>>).then(response => {
            reads.push(response.rows.map(row => row.snapshots))
            return response
          })
        }
        return result
      })
      const read = async (query: string) => {
        const url = new URL(`https://roomchang.serviettelab.com/api/production-content/website-text?${query}`)
        const response = await handleEndpoints({ config: payload.config, payloadInstanceCacheKey: key,
          request: new Request(url, { headers: { host: url.host } }) })
        assert.equal(response.status, 200)
        return response.json()
      }

      const list = await read('locale=kh&fallback-locale=none&sort=id&limit=1&page=2')
      assert.equal(list.totalDocs, 2)
      assert.deepEqual(list.docs, [{ id: 802, page: 'warranty', copy: null }])
      assert.deepEqual(reads[0].map(Object.keys), [['kh'], ['kh']])

      const filtered = await read('locale=kh&where[page][equals]=facilities')
      assert.deepEqual(filtered.docs, [{ id: 801, page: 'facilities', copy: { title: 'English' } }])
      assert.deepEqual(reads[1], [{ en: allSnapshots.en, kh: allSnapshots.kh }])
      const projectedBytes = Buffer.byteLength(JSON.stringify(reads[1][0]))
      const fullBytes = Buffer.byteLength(JSON.stringify(allSnapshots))
      assert.ok(projectedBytes < fullBytes / 10, 'Unrequested language data must stay in PostgreSQL')
      t.diagnostic(`Sample snapshot JSON read: ${projectedBytes} bytes with projection, ${fullBytes} bytes without`)

      const all = await read('locale=all&where[page][equals]=facilities&sort=id')
      assert.equal(all.totalDocs, 2)
      assert.deepEqual(all.docs[0].copy.cn, allSnapshots.cn.copy)
      assert.equal(reads.length, 2, 'All-locale requests must keep every language')
    })

    await t.test('The PostgreSQL Technology menu query reads only small link records in the requested locale and tenant', async t => {
      const otherTenant = await payload.create({ collection: 'tenants', data: { name: 'Menu tenant', slug: 'menu-foreign-fixture' } as never })
      const technology = (id: number, slug: string, name: string | null, showInTechnologyMenu = true) =>
        ({ id, slug, name, order: id, showInTechnologyMenu, content: 'Full Technology page '.repeat(2000) })
      const released = (id: number, snapshots: Record<string, unknown>, locales: string[], owner = tenant.id) =>
        db.query("INSERT INTO production_releases(tenant_id,doc_collection,document_i_d,snapshots,locales,revisions,released_at) VALUES($1,'technology',$2,$3,$4,'{}',now())",
          [owner, String(id), JSON.stringify(snapshots), JSON.stringify(locales)])
      await Promise.all([
        released(901, { en: technology(901, 'opted-in', 'English'), kh: technology(901, 'opted-in', 'Khmer') }, ['en', 'kh']),
        released(902, { kh: technology(902, 'opted-out', 'Excluded', false) }, ['kh']),
        released(903, { en: technology(903, 'en-only', 'English release only'), kh: technology(903, 'en-only', 'No Khmer release') }, ['en']),
        released(904, { kh: technology(904, 'foreign', 'Wrong tenant') }, ['kh'], otherTenant.id),
        released(905, { en: technology(905, 'missing-khmer', 'English fallback'), kh: technology(905, 'missing-khmer', null) }, ['en', 'kh']),
      ])
      const reads: Record<string, unknown>[][] = []
      const query = db.query.bind(db)
      t.mock.method(db, 'query', (...args: unknown[]) => {
        const response = Reflect.apply(query, db, args)
        if (typeof args[0] !== 'string' || !args[0].includes('AS entry(snapshot)')) return response
        return (response as Promise<pg.QueryResult<{ snapshots: Record<string, unknown> }>>).then(result => {
          reads.push(result.rows.map(row => row.snapshots))
          return result
        })
      })
      const url = new URL('https://roomchang.serviettelab.com/api/production-content/technology?locale=kh&view=technology-menu')
      const response = await handleEndpoints({ config: payload.config, payloadInstanceCacheKey: key,
        request: new Request(url, { headers: { host: url.host } }) })
      assert.equal(response.status, 200, await response.clone().text())
      const actual = await response.json()
      assert.equal(actual.totalDocs, 1)
      assert.deepEqual(actual.docs, [{ id: 901, slug: 'opted-in', name: 'Khmer', order: 901, showInTechnologyMenu: true }])
      assert.equal(reads.length, 1)
      assert.equal(reads[0].length, 2, 'Unpublished languages, unchecked records and other tenants stay in PostgreSQL')
      assert.ok(Buffer.byteLength(JSON.stringify(reads[0])) < 1024, 'Full Technology page bodies stay in PostgreSQL')
    })
  } finally {
    if (cms) {
      const db = (cms.db as unknown as PostgresAdapter).pool
      await cms.destroy()
      for (const client of acquired) client.release(true)
      await db.end()
    }
    await pool?.end()
    if (running) command('pg_ctl', ['-D', cluster, '-m', 'immediate', '-w', 'stop'])
    await rm(directory, { recursive: true, force: true })
  }
})
