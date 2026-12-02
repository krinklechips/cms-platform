import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const typographyScript = fileURLToPath(new URL('../scripts/test-typography.mjs', import.meta.url))

test('the typography CLI accepts an evidence switch and rejects path arguments', () => {
  const help = spawnSync(process.execPath, [typographyScript, '--evidence', '--help'], { encoding: 'utf8' })
  assert.equal(help.status, 0, help.stderr)

  for (const argument of ['--site-root', '--browser', '--evidence']) {
    const invocation = spawnSync(process.execPath, [typographyScript, '--help', argument, 'fixture'], { encoding: 'utf8' })
    assert.notEqual(invocation.status, 0)
  }
})

test('the refresh fixture uses structured options for a dedicated loopback database', async () => {
  const { refreshFixtureConnection } = await import('../scripts/lib/refresh-fixture.mjs')
  assert.deepEqual(refreshFixtureConnection('postgres://cms_fixture@localhost:55439/cms_refresh_fixture'), {
    host: '127.0.0.1', port: 55439, database: 'cms_refresh_fixture', user: 'cms_fixture',
  })
  assert.deepEqual(refreshFixtureConnection('postgresql://127.0.0.1:55439/cms_refresh_fixture'), {
    host: '127.0.0.1', port: 55439, database: 'cms_refresh_fixture', user: undefined,
  })
  for (const url of [
    'invalid-url',
    'postgres://cms_fixture@database.example.invalid:55439/cms_refresh_fixture',
    'postgres://localhost:5432/cms_refresh_fixture',
    'postgres://localhost:55439/other_fixture',
    'postgres://localhost:55439/cms_refresh_fixture?application_name=fixture',
  ]) {
    assert.throws(() => refreshFixtureConnection(url), /password-free loopback/)
  }
})
