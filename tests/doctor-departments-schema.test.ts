import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { drizzle } from '@payloadcms/db-postgres/drizzle/node-postgres'
import pg from 'pg'
import { migrations } from '../src/migrations'

const migration = migrations.find(({ name }) => name.endsWith('_doctor_departments'))
const newTables = ['doctor_departments', 'doctor_departments_locales', '_doctor_departments_v', '_doctor_departments_v_locales']
const addedRelations = {
  doctors: 'doctor_department_id',
  _doctors_v: 'version_doctor_department_id',
  payload_locked_documents_rels: 'doctor_departments_id',
}

test('the doctor department snapshot adds only private department tables and nullable relationships', () => {
  assert.ok(migration, 'Register the additive doctor departments migration')
  const read = (name: string) => JSON.parse(readFileSync(new URL(`../src/migrations/${name}.json`, import.meta.url), 'utf8'))
  const previous = read('20261216_023000_preferred_doctor_visibility')
  const current = read(migration.name)
  assert.equal(current.prevId, previous.id)

  for (const table of newTables) {
    const key = `public.${table}`
    assert.equal(current.tables[key]?.isRLSEnabled, true)
    delete current.tables[key]
  }
  for (const key of Object.keys(current.enums)) {
    if (/^public\.enum__?doctor_departments_/.test(key)) delete current.enums[key]
  }
  for (const [table, relationship] of Object.entries(addedRelations)) {
    const entry = current.tables[`public.${table}`]
    assert.equal(entry.columns[relationship]?.notNull, false)
    delete entry.columns[relationship]
    for (const key of Object.keys(entry.indexes)) {
      if (entry.indexes[key].columns.some((column: { expression: string }) => column.expression === relationship)) delete entry.indexes[key]
    }
    for (const key of Object.keys(entry.foreignKeys)) {
      if (entry.foreignKeys[key].columnsFrom.includes(relationship)) {
        assert.equal(entry.foreignKeys[key].tableTo, 'doctor_departments')
        delete entry.foreignKeys[key]
      }
    }
  }
  assert.deepEqual({ ...current, id: previous.id, prevId: previous.prevId }, previous)
})

const binaries = '/opt/homebrew/opt/postgresql@18/bin'
test('the PostgreSQL migration groups Roomchang doctors without changing their content, drafts or releases', {
  timeout: 120000, skip: !existsSync(path.join(binaries, 'initdb')) ? 'Owned PostgreSQL fixture unavailable' : false,
}, async () => {
  assert.ok(migration)
  const directory = await mkdtemp(path.join(os.tmpdir(), 'doctor-departments-pg-'))
  const cluster = path.join(directory, 'cluster')
  const reservation = net.createServer()
  await new Promise<void>(resolve => reservation.listen(0, '127.0.0.1', resolve))
  const port = (reservation.address() as net.AddressInfo).port
  await new Promise<void>(resolve => reservation.close(() => resolve()))
  const command = (name: string, args: string[]) => execFileSync(path.join(binaries, name), args, {
    encoding: 'utf8', env: { PATH: process.env.PATH, HOME: directory, LC_ALL: 'C', NODE_ENV: 'test' },
  })
  let running = false
  let pool: pg.Pool | undefined
  try {
    command('initdb', ['-D', cluster, '-U', 'departments_fixture', '-A', 'trust', '--no-locale'])
    command('pg_ctl', ['-D', cluster, '-l', path.join(directory, 'postgres.log'), '-o', `-h 127.0.0.1 -p ${port} -k ${directory}`, '-w', 'start'])
    running = true
    pool = new pg.Pool({ host: '127.0.0.1', port, user: 'departments_fixture', database: 'postgres' })
    const db = pool
    const args = { db: drizzle(db) } as unknown as Parameters<typeof migration.up>[0]
    for (const previous of migrations.slice(0, migrations.indexOf(migration))) await previous.up(args)

    const tenant = (await db.query("INSERT INTO tenants (name,slug) VALUES ('Roomchang fixture','roomchang') RETURNING id")).rows[0].id
    const otherTenant = (await db.query("INSERT INTO tenants (name,slug) VALUES ('Other fixture','other-fixture') RETURNING id")).rows[0].id
    const createDoctor = async (owner: number, legacy: string | null, source: string) => (await db.query<{ id: number }>(
      "INSERT INTO doctors (tenant_id,department,source_id,_status) VALUES ($1,$2,$3,'published') RETURNING id", [owner, legacy, source],
    )).rows[0].id
    const doctor = await createDoctor(tenant, 'GENERAL', 'dr-peung')
    const director = await createDoctor(tenant, 'DIRECTOR', 'director-fixture')
    const unassigned = await createDoctor(tenant, null, 'unassigned-fixture')
    const otherDoctor = await createDoctor(otherTenant, 'GENERAL', 'other-fixture')
    const createVersion = async (parent: number, owner: number, legacy: string | null) => (await db.query<{ id: number }>(
      "INSERT INTO _doctors_v (parent_id,version_tenant_id,version_department,version__status,latest) VALUES ($1,$2,$3,'draft',true) RETURNING id", [parent, owner, legacy],
    )).rows[0].id
    const draft = await createVersion(doctor, tenant, 'ORTHODONTICS')
    const otherDraft = await createVersion(otherDoctor, otherTenant, 'ORTHODONTICS')
    for (const locale of ['en', 'kh', 'cn']) {
      await db.query('INSERT INTO doctors_locales (_parent_id,_locale,name) VALUES ($1,$2,$3)', [doctor, locale, `${locale} published`])
      await db.query('INSERT INTO _doctors_v_locales (_parent_id,_locale,version_name) VALUES ($1,$2,$3)', [draft, locale, `${locale} private draft`])
    }
    await db.query("INSERT INTO production_releases (tenant_id,doc_collection,document_i_d,snapshots,locales,revisions,released_at) VALUES ($1,'doctors',$2,$3,'[\"en\"]','{}',now())", [tenant, String(doctor), JSON.stringify({ en: { id: doctor, department: 'GENERAL' } })])

    const quote = (name: string) => `"${name.replaceAll('"', '""')}"`
    const tables = (await db.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(row => row.tablename)
    const columns = async (table: string) => (await db.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table],
    )).rows.map(row => row.column_name)
    const rows = async (table: string, names: string[]) => (await db.query(`SELECT ${names.map(quote).join(',')} FROM ${quote(table)} ORDER BY id`)).rows
    const prior = new Map<string, { columns: string[]; rows: unknown[] }>()
    for (const table of tables) {
      const names = await columns(table)
      prior.set(table, { columns: names, rows: await rows(table, names) })
    }

    await migration.up(args)
    for (const [table, before] of prior) assert.deepEqual(await rows(table, before.columns), before.rows, `${table} rows must be unchanged`)
    const security = await db.query<{ relname: string; relrowsecurity: boolean }>('SELECT relname,relrowsecurity FROM pg_class WHERE relname=ANY($1)', [newTables])
    assert.equal(security.rows.length, newTables.length)
    assert.ok(security.rows.every(row => row.relrowsecurity))
    const expectedDepartments = [
      ['IMPLANTOLOGY', 'Implantology and Oral Reconstruction', 10], ['COSMETIC', 'Cosmetic Dentistry', 20],
      ['GENERAL', 'General Dentistry', 30], ['PERIODONTICS', 'Periodontics', 40], ['ORTHODONTICS', 'Orthodontics', 50],
      ['PEDIATRICS', 'Pediatrics', 60], ['SENIOR_CONSULTANT', 'Senior Consultant', 70],
    ]
    const departments = await db.query('SELECT "d"."tenant_id", "d"."legacy_code", "l"."name", "d"."order"::int, "d"."_status" FROM "doctor_departments" AS "d" JOIN "doctor_departments_locales" AS "l" ON "l"."_parent_id" = "d"."id" AND "l"."_locale" = \'en\' ORDER BY "d"."order"')
    assert.deepEqual(departments.rows, expectedDepartments.map(([legacy_code, name, order]) => ({ tenant_id: tenant, legacy_code, name, order, _status: 'published' })))
    assert.equal((await db.query('SELECT count(*)::int AS n FROM "doctor_departments"')).rows[0].n, expectedDepartments.length)
    const headings = (await db.query('SELECT "d"."legacy_code", "l"."_locale", "l"."name" FROM "doctor_departments_locales" AS "l" JOIN "doctor_departments" AS "d" ON "l"."_parent_id" = "d"."id" ORDER BY "legacy_code", "_locale"')).rows
    assert.equal(headings.length, expectedDepartments.length * 3)
    assert.deepEqual(headings.filter(row => row.legacy_code === 'GENERAL').map(row => row.name), ['General Dentistry', 'ទន្តសាស្ត្រទូទៅ', '全科牙科'])
    const versionHeadings = (await db.query('SELECT "v"."version_legacy_code" AS "legacy_code", "l"."_locale", "l"."version_name" AS "name" FROM "_doctor_departments_v_locales" AS "l" JOIN "_doctor_departments_v" AS "v" ON "l"."_parent_id" = "v"."id" WHERE "v"."latest" = true AND "v"."version__status" = \'published\' ORDER BY "legacy_code", "_locale"')).rows
    assert.deepEqual(versionHeadings, headings)
    const assignments = await db.query('SELECT "d"."id", "group"."legacy_code" FROM "doctors" AS "d" LEFT JOIN "doctor_departments" AS "group" ON "d"."doctor_department_id" = "group"."id" ORDER BY "d"."id"')
    assert.deepEqual(assignments.rows, [
      { id: doctor, legacy_code: 'GENERAL' }, { id: director, legacy_code: 'IMPLANTOLOGY' },
      { id: unassigned, legacy_code: 'GENERAL' }, { id: otherDoctor, legacy_code: null },
    ])
    const assignmentsHistory = await db.query('SELECT "v"."id", "group"."legacy_code" FROM "_doctors_v" AS "v" LEFT JOIN "doctor_departments" AS "group" ON "v"."version_doctor_department_id" = "group"."id" ORDER BY "v"."id"')
    assert.deepEqual(assignmentsHistory.rows, [{ id: draft, legacy_code: 'ORTHODONTICS' }, { id: otherDraft, legacy_code: null }])
    assert.ok((await columns('payload_locked_documents_rels')).includes('doctor_departments_id'))
    await assert.rejects(() => migration.down({} as Parameters<typeof migration.down>[0]), /retained|roll back/i)
  } finally {
    await pool?.end()
    if (running) command('pg_ctl', ['-D', cluster, '-m', 'immediate', '-w', 'stop'])
    await rm(directory, { recursive: true, force: true })
  }
})
