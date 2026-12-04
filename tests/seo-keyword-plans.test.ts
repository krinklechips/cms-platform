import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { getPayload, ValidationError, type TypedUser } from 'payload'
import { readWorkspaceSeoPlan, SEO_KEYWORD_PLANS } from '../src/lib/seo-keyword-plans'
import { loadPayloadConfig } from './helpers/load-payload-config'

test('SEO keyword plans enforce the allowance and stay private to the assigned workspace', { timeout: 120_000 }, async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cms-seo-fixture-'))
  const database = `file:${path.join(dir, 'seo.db')}`
  Object.assign(process.env, { PAYLOAD_SECRET: 'isolated-seo-fixture-only', DATABASE_URI: database, PAYLOAD_FORCE_DRIZZLE_PUSH: 'true' })
  const original = await loadPayloadConfig()
  const cms = await getPayload({ key: randomUUID(), config: {
    ...original, telemetry: false, typescript: { ...original.typescript, autoGenerate: false },
    db: sqliteAdapter({ client: { url: database }, transactionOptions: {} }) as typeof original.db,
  } })

  try {
    const roomchangHost = new Headers({ host: 'roomchang.serviettelab.com' })
    const enochHost = new Headers({ host: 'wearenoch.serviettelab.com' })
    const platformHost = new Headers({ host: 'serviettelab.com' })
    const roomchang = await cms.create({ collection: 'tenants', data: { name: 'Roomchang', slug: 'roomchang',
      domains: [{ domain: roomchangHost.get('host')! }] } })
    const enoch = await cms.create({ collection: 'tenants', data: { name: 'ENOCH', slug: 'wearenoch',
      domains: [{ domain: enochHost.get('host')! }] } })
    const actor = (id: number, role: TypedUser['roles'][number], tenant?: number): TypedUser => ({
      id, collection: 'users', roles: [role], email: `seo-${id}@example.test`,
      createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
      tenants: tenant === undefined ? [] : [{ tenant }],
    })
    const manager = actor(100, 'super-admin')
    const editor = actor(101, 'editor', roomchang.id)
    const other = actor(102, 'tenant-admin', enoch.id)
    const plan = await cms.create({ collection: SEO_KEYWORD_PLANS, overrideAccess: false, req: { headers: platformHost },
      user: manager, data: { tenant: roomchang.id } as never })
    assert.equal(plan.includedKeywords, 10)
    assert.deepEqual(plan.keywords ?? [], [])

    await t.test('manager can change the package and terms within its limits', async () => {
      const save = (data: { includedKeywords?: number; keywords?: { keyword: string }[] }) => cms.update({
        collection: SEO_KEYWORD_PLANS, id: plan.id, data, user: manager, overrideAccess: false, req: { headers: platformHost },
      })
      const saved = await save({ includedKeywords: 2, keywords: [{ keyword: '  Dental   Implants ' }, { keyword: 'Khmer dentist' }] })
      assert.deepEqual(saved.keywords?.map(entry => entry.keyword), ['Dental Implants', 'Khmer dentist'])
      await assert.rejects(() => save({ includedKeywords: 1 }), ValidationError)
      await assert.rejects(() => save({ includedKeywords: 1.5 }), ValidationError)
      await assert.rejects(() => save({ keywords: [{ keyword: 'DENTAL IMPLANTS' }, { keyword: 'dental implants' }] }), ValidationError)
      await assert.rejects(() => save({ keywords: [{ keyword: ' ' }] }), ValidationError)
      await assert.rejects(() => cms.create({ collection: SEO_KEYWORD_PLANS, overrideAccess: false,
        user: manager, req: { headers: platformHost }, data: { tenant: roomchang.id, includedKeywords: 10 } }))
      const current = await cms.findByID({ collection: SEO_KEYWORD_PLANS, id: plan.id })
      assert.equal(current.includedKeywords, 2)
      assert.deepEqual(current.keywords?.map(entry => entry.keyword), ['Dental Implants', 'Khmer dentist'])
    })

    await t.test('tenant readers need the right host and membership, and cannot change or create a plan', async () => {
      const visible = await cms.find({ collection: SEO_KEYWORD_PLANS, user: editor, overrideAccess: false, req: { headers: roomchangHost } })
      assert.equal(visible.docs.length, 1)
      assert.deepEqual(visible.docs[0].keywords?.map(entry => entry.keyword), ['Dental Implants', 'Khmer dentist'])
      assert.equal((await readWorkspaceSeoPlan(cms, roomchang, editor, roomchangHost))?.id, plan.id)
      assert.equal((await readWorkspaceSeoPlan(cms, roomchang, manager, roomchangHost))?.id, plan.id)
      assert.equal(await readWorkspaceSeoPlan(cms, enoch, other, enochHost), null)
      assert.equal(await readWorkspaceSeoPlan(cms, roomchang, other, roomchangHost), null)
      assert.equal(await readWorkspaceSeoPlan(cms, roomchang, editor, platformHost), null)
      await assert.rejects(() => cms.findByID({ collection: SEO_KEYWORD_PLANS, id: plan.id, overrideAccess: false,
        req: { headers: roomchangHost } }))
      await assert.rejects(() => cms.findByID({ collection: SEO_KEYWORD_PLANS, id: plan.id, user: other, overrideAccess: false,
        req: { headers: enochHost } }))
      await assert.rejects(() => cms.update({ collection: SEO_KEYWORD_PLANS, id: plan.id, user: editor, overrideAccess: false,
        req: { headers: roomchangHost }, data: { includedKeywords: 30 } }))
      await assert.rejects(() => cms.create({ collection: SEO_KEYWORD_PLANS, user: other, overrideAccess: false,
        req: { headers: enochHost }, data: { tenant: enoch.id, includedKeywords: 10 } }))
      await assert.rejects(() => cms.delete({ collection: SEO_KEYWORD_PLANS, id: plan.id, user: editor, overrideAccess: false,
        req: { headers: roomchangHost } }))
    })

    await t.test('adding a plan for a second tenant keeps both term lists separate', async () => {
      const second = await cms.create({ collection: SEO_KEYWORD_PLANS, overrideAccess: false, user: manager,
        req: { headers: platformHost }, data: { tenant: enoch.id, includedKeywords: 1, keywords: [{ keyword: 'Clothing' }] } })
      const enochPlans = await cms.find({ collection: SEO_KEYWORD_PLANS, overrideAccess: false, user: other, req: { headers: enochHost } })
      assert.deepEqual(enochPlans.docs.map(doc => doc.id), [second.id])
      assert.deepEqual(enochPlans.docs[0].keywords?.map(entry => entry.keyword), ['Clothing'])
      await cms.update({ collection: SEO_KEYWORD_PLANS, id: plan.id, data: { tenant: enoch.id },
        user: manager, overrideAccess: false, req: { headers: platformHost } })
      assert.equal((await readWorkspaceSeoPlan(cms, roomchang, editor, roomchangHost))?.id, plan.id)
    })
  } finally {
    await cms.destroy()
    await rm(dir, { recursive: true, force: true })
  }
})
