import { mkdtemp, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { getPayload, type Field } from 'payload'
import { loadPayloadConfig } from './load-payload-config'
import { MeanpackWebsites } from '../../src/collections/MeanpackWebsites'
import copyKeys from '../../src/collections/meanpack-copy-keys.json'
import interfaceCopy from '../../src/collections/meanpack-interface-copy.json'

export const fixtureLocales = ['en', 'kh', 'cn'] as const

/** An owned, file-only fixture. No application connection settings or live credentials are read. */
export async function openMeanpackFixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'meanpack-business-'))
  const databaseURI = `file:${path.join(directory, 'cms.sqlite')}`
  Object.assign(process.env, { DATABASE_URI: databaseURI, PAYLOAD_SECRET: 'meanpack-business-local-fixture-only',
    CMS_PUBLIC_URL: 'https://cms.example.test', CMS_TRUSTED_ORIGINS: 'http://localhost:32980,http://127.0.0.1:32980',
    R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '', R2_ACCOUNT_ID: '', R2_BUCKET_NAME: '',
    MEANPACK_SITE_URL: 'https://meanpack-preview.example.test', MEANPACK_PREVIEW_SECRET: 'meanpack-fixture-preview',
    DUMMY_SITE_URL: 'https://roomchang-preview.example.test', PREVIEW_SECRET: 'roomchang-fixture-preview' })
  const original = await loadPayloadConfig()
  const cms = await getPayload({ key: randomUUID(), config: { ...original, telemetry: false, serverURL: 'https://cms.example.test',
    db: sqliteAdapter({ client: { url: databaseURI }, transactionOptions: {} }) as typeof original.db,
    typescript: { ...original.typescript, autoGenerate: false },
  } })
  try {
  const mod = await cms.create({ collection: 'modules', data: { name: 'Fixture website', key: 'fixture-website', defaultMonthlyPrice: 0,
    contentCollections: ['meanpack-websites', 'pages'] } as never })
  const tenants = []
  for (const slug of ['roomchang', 'meanpack']) tenants.push(await cms.create({ collection: 'tenants', data: {
    name: slug === 'meanpack' ? 'Mean Pack' : 'Roomchang', slug, domains: [{ domain: slug === 'meanpack' ? 'localhost' : '127.0.0.1' }], subscriptions: [{ module: mod.id, active: true }],
  } }))
  const password = 'meanpack-fixture-password-123'
  const users = []
  for (const tenant of tenants) users.push({ ...await cms.create({ collection: 'users', data: {
    email: `${tenant.slug}@example.invalid`, password, roles: ['editor'], tenants: [{ tenant: tenant.id }],
  } as never }), collection: 'users' as const })
  const [roomchang, meanpack] = tenants
  const [foreignEditor, editor] = users
  const now = new Date().toISOString()
  const media = []
  for (const kind of ['image', 'video']) media.push(await cms.db.create({ collection: 'media', data: {
    tenant: meanpack.id, filename: `meanpack-fixture.${kind === 'image' ? 'webp' : 'mp4'}`, mimeType: `${kind}/${kind === 'image' ? 'webp' : 'mp4'}`,
    url: `https://media.example.test/meanpack-${kind}`, filesize: 100, alt: { en: 'English image', kh: 'Khmer image', cn: 'Chinese image' },
    createdAt: now, updatedAt: now,
  } }))
  const [photo, film] = media
  const row = (slug: string, extra = {}) => ({ id: randomUUID(), slug, title: `Existing ${slug}`, description: `Existing description ${slug}`, ...extra })
  const en = {
    tenant: meanpack.id, name: 'Mean Pack website', _status: 'published', createdAt: now, updatedAt: now,
    copy: Object.fromEntries(copyKeys.map(key => [key, `Existing ${key}`])), ui: interfaceCopy,
    contact: { phone: '+855000000', email: 'fixture@example.invalid', address: 'Existing address',
      ...Object.fromEntries(['whatsapp', 'telegram', 'facebook', 'googleMaps'].map(key => [key, 'https://example.test/' + key])) },
    identity: Object.fromEntries(['legalName', 'legalNameKhmer', 'legalNameChinese', 'tagline', 'taglineKhmer', 'taglineChinese', 'location'].map(key => [key, `Existing ${key}`])),
    logo: photo.id, scenes: Object.fromEntries(['heroFilm', 'heroPoster', 'orchard', 'orchardPortrait', 'harvest', 'harvestDetail', 'qualityBunch', 'qualityClose', 'about'].map(key => [key, key === 'heroFilm' ? film.id : photo.id])),
    products: [row('longan', { name: 'Existing longan', summary: 'Existing summary', featuredNote: '', image: photo.id, featured: true, published: true })],
    media: [row('orchard-photo', { kind: 'photo', category: 'orchard', file: photo.id, published: true })],
    phases: ['receive', 'prepare', 'pack', 'protect', 'dispatch'].map(slug => row(slug)),
    processStages: [row('receive-produce', { phase: 'receive' })], capabilities: [row('packing', { mark: '01' })],
    qualityChecks: [row('quality')], principles: [row('care')], galleryChapters: [row('orchard')], routeSteps: [row('origin')],
  }
  function localize(fields: Field[], data: Record<string, unknown>): Record<string, unknown> {
    const result: Record<string, unknown> = { ...data }
    function flatten(items: Field[]): Field[] {
      return items.flatMap(field => field.type === 'tabs' ? field.tabs.flatMap(tab => flatten(tab.fields))
        : 'fields' in field && !('name' in field) ? flatten(field.fields) : [field])
    }
    for (const field of flatten(fields)) {
      if ('name' in field) {
        const value = data[field.name]
        if (value === undefined) continue
        if ('localized' in field && field.localized) result[field.name] = Object.fromEntries(fixtureLocales.map(locale => [locale,
          typeof value === 'string' ? `${locale}: ${value}` : value]))
        else if (field.type === 'group') result[field.name] = localize(field.fields, value as Record<string, unknown>)
        else if (field.type === 'array') result[field.name] = (value as Record<string, unknown>[]).map(item => localize(field.fields, item))
      }
    }
    return result
  }
  const website = await cms.db.create({ collection: 'meanpack-websites', data: localize(MeanpackWebsites.fields, en) })
  const opened = await cms.findByID({ collection: 'meanpack-websites', id: website.id, user: editor, overrideAccess: false, locale: 'en', draft: true })
  await cms.update({ collection: 'meanpack-websites', id: website.id, user: editor, overrideAccess: false, locale: 'en', draft: true,
    data: { _status: 'draft', _editorialRevision: opened._editorialRevision } as never })
  const control = await cms.create({ collection: 'pages', user: foreignEditor, overrideAccess: false,
    data: { tenant: roomchang.id, title: 'Roomchang unchanged', slug: 'roomchang-control', _status: 'published' } as never })
  return { cms, directory, databaseURI, website, editor, foreignEditor, meanpack, roomchang, photo, film, control, password,
    close: async () => { await cms.destroy(); await rm(directory, { recursive: true, force: true }) } }
  } catch (error) {
    await cms.destroy(); await rm(directory, { recursive: true, force: true }); throw error
  }
}
