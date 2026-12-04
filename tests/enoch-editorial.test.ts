import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { getPayload, handleEndpoints } from 'payload'
import { loadPayloadConfig } from './helpers/load-payload-config'

test('ENOCH publishes editorial copy while drafts and foreign workspaces stay private', { timeout: 120_000 }, async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cms-enoch-editorial-'))
  const database = `file:${path.join(dir, 'fixture.db')}`
  Object.assign(process.env, { PAYLOAD_SECRET: 'isolated-site-fixture-only', DATABASE_URI: database, PAYLOAD_FORCE_DRIZZLE_PUSH: 'true' })
  const original = await loadPayloadConfig()
  const key = randomUUID()
  const cms = await getPayload({ key, config: {
    ...original, telemetry: false, typescript: { ...original.typescript, autoGenerate: false },
    db: sqliteAdapter({ client: { url: database }, transactionOptions: {} }) as typeof original.db,
  } })
  try {
    const tenant = await cms.create({ collection: 'tenants', data: {
      name: 'ENOCH', slug: 'wearenoch', domains: [{ domain: 'wearenoch.serviettelab.com' }],
    } })
    const other = await cms.create({ collection: 'tenants', data: {
      name: 'Roomchang', slug: 'roomchang', domains: [{ domain: 'roomchang.serviettelab.com' }],
    } })
    const createEditor = async (owner: typeof tenant) => ({
      ...await cms.create({
        collection: 'users',
        data: { email: `${owner.slug}@example.test`, password: 'Local CMS fixture password',
          roles: ['editor'], tenants: [{ tenant: owner.id }] },
      }), collection: 'users' as const,
    })
    const editor = await createEditor(tenant)
    const outsider = await createEditor(other)
    const enochHeaders = new Headers({ host: 'wearenoch.serviettelab.com' })
    const readStorefront = async () => {
      const response = await handleEndpoints({ config: cms.config, payloadInstanceCacheKey: key, request:
        new Request('https://serviettelab.com/api/enoch-editorial', { headers: { host: 'serviettelab.com' } }),
      })
      assert.equal(response.status, 200)
      return response.json()
    }
    const home = await cms.create({ collection: 'enoch-pages', draft: true, user: editor, req: { headers: enochHeaders }, data: {
      tenant: tenant.id, page: 'homepage', title: 'Private homepage',
    } })
    assert.deepEqual(await readStorefront(), {})
    await assert.rejects(() => cms.findByID({ collection: 'enoch-pages', id: home.id, overrideAccess: false }))
    await assert.rejects(() => cms.update({ collection: 'enoch-pages', id: home.id, user: outsider,
      overrideAccess: false, req: { headers: enochHeaders }, data: { title: 'Foreign edit' },
    }))
    const save = async (title: string, draft: boolean) => {
      const saved = await cms.findByID({ collection: 'enoch-pages', id: home.id, draft: true,
        user: editor, overrideAccess: false, req: { headers: enochHeaders },
      })
      return cms.update({ collection: 'enoch-pages', id: home.id,
        user: editor, overrideAccess: false, req: { headers: enochHeaders }, draft,
        data: { title, _status: draft ? 'draft' : 'published', _editorialRevision: saved._editorialRevision },
      })
    }
    await save('Released homepage', false)
    const live = await readStorefront()
    assert.equal(live.homepage.title, 'Released homepage')
    assert.deepEqual(Object.keys(live), ['homepage'])
    assert.ok(!('tenant' in live.homepage))
    await save('Next private draft', true)
    assert.deepEqual(await readStorefront(), live)
  } finally {
    await cms.destroy()
    await rm(dir, { recursive: true, force: true })
  }
})
