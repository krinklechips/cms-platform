import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { migrations } from '../src/migrations'

const name = '20261201_120000_meanpack_interface_copy'
const currentFile = new URL(`../src/migrations/${name}.json`, import.meta.url)

test('Mean Pack storage adds only nullable JSON columns to the published locale and version locale tables', async () => {
  assert.ok(existsSync(currentFile), 'Mean Pack interface migration snapshot is missing')
  const predecessor = JSON.parse(readFileSync(new URL('../src/migrations/20261120_110000_website_text.json', import.meta.url), 'utf8'))
  const current = JSON.parse(readFileSync(currentFile, 'utf8'))
  assert.equal(current.prevId, predecessor.id)
  for (const [table, column] of [
    ['public.meanpack_websites_locales', 'ui'], ['public._meanpack_websites_v_locales', 'version_ui'],
  ]) {
    assert.deepEqual(current.tables[table].columns[column], { name: column, type: 'jsonb', primaryKey: false, notNull: false })
    delete current.tables[table].columns[column]
  }
  assert.deepEqual({ ...current, id: predecessor.id, prevId: predecessor.prevId }, predecessor)
  const migration = migrations.find(item => item.name === name)
  assert.ok(migration)
  await assert.rejects(migration.down({} as never), /retained/i)
})
