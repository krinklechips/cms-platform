import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { NextRequest } from 'next/server'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { getPayload, handleEndpoints } from 'payload'
import { loadPayloadConfig } from './helpers/load-payload-config'
import proxy, { config as proxyConfig } from '../src/proxy'

test('actual CMS cookie authentication rejects sibling origins while preserving staff and service workflows', { timeout: 120000 }, async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cms-auth-security-'))
  const previous = { NODE_ENV: process.env.NODE_ENV, DATABASE_URI: process.env.DATABASE_URI,
    PAYLOAD_SECRET: process.env.PAYLOAD_SECRET, PAYLOAD_FORCE_DRIZZLE_PUSH: process.env.PAYLOAD_FORCE_DRIZZLE_PUSH }
  Object.assign(process.env, { NODE_ENV: 'production', DATABASE_URI: `file:${path.join(dir, 'fixture.db')}`,
    PAYLOAD_SECRET: 'isolated-auth-security-only', PAYLOAD_FORCE_DRIZZLE_PUSH: 'true' })
  const original = await loadPayloadConfig()
  const key = randomUUID()
  // Preserve production auth settings, but push only this newly owned SQLite fixture.
  Object.assign(process.env, { NODE_ENV: 'test' })
  const cms = await getPayload({ key, config: { ...original, telemetry: false,
    db: sqliteAdapter({ client: { url: process.env.DATABASE_URI! }, transactionOptions: {} }) as typeof original.db,
    typescript: { ...original.typescript, autoGenerate: false },
    email: () => ({ name: 'no-delivery-fixture', defaultFromAddress: 'cms@example.invalid', defaultFromName: 'Fixture', sendEmail: async () => undefined }),
  } })
  Object.assign(process.env, { NODE_ENV: 'production' })
  try {
    const tenant = await cms.db.create({ collection: 'tenants', data: { name: 'Authentication fixture', slug: 'authentication-fixture', enabledCollections: ['pages'], domains: [{ id: randomUUID(), domain: 'roomchang.serviettelab.com' }] } })
    const password = 'isolated-auth-fixture-password-1234'
    const staff = await cms.create({ collection: 'users', data: { email: 'auth-owner@example.invalid', password, roles: ['super-admin'] } as never })
    const invoke = async (pathname: string, init: RequestInit, throughProxy = true, host = 'roomchang.serviettelab.com') => {
      const headers = new Headers(init.headers)
      headers.set('Host', host)
      const request = new Request(`https://${host}/api/${pathname}`, { ...init, headers })
      if (throughProxy && proxyConfig.matcher.some(pattern => pattern.startsWith('/api'))) {
        const rejected = proxy(new NextRequest(request.clone()))
        if (rejected) return rejected
      }
      return handleEndpoints({ config: cms.config, payloadInstanceCacheKey: key, request })
    }
    const login = await invoke('users/login', { method: 'POST', headers: { Origin: 'https://roomchang.serviettelab.com', 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
      body: JSON.stringify({ email: staff.email, password }) })
    assert.equal(login.status, 200)
    const loggedIn = await login.json()
    const cookie = `${cms.config.cookiePrefix}-token=${loggedIn.token}`
    const ownHeaders = { Cookie: cookie, Origin: 'https://roomchang.serviettelab.com', 'Sec-Fetch-Site': 'same-origin' }
    const accountForm = () => {
      const form = new FormData()
      form.set('_payload', JSON.stringify({ email: `${randomUUID()}@example.invalid`, password, roles: ['super-admin'] }))
      return form
    }

    await t.test('native backend itself refuses the reproduced sibling-origin account creation', async () => {
      const response = await invoke('users', { method: 'POST', body: accountForm(),
        headers: { Cookie: cookie, Origin: 'https://untrusted-sibling.serviettelab.com', 'Sec-Fetch-Site': 'same-site' } }, false)
      assert.equal(response.status, 403)
    })
    await t.test('browser entry points reject sibling, null, cross-portal and originless same-site writes', async () => {
      const attempts: Record<string, string>[] = [
        { Origin: 'https://untrusted-sibling.serviettelab.com', 'Sec-Fetch-Site': 'same-site' },
        { Origin: 'null', 'Sec-Fetch-Site': 'same-site' },
        { Origin: 'https://attacker.example.invalid', 'Sec-Fetch-Site': 'cross-site' },
        { Origin: 'https://serviettelab.com', 'Sec-Fetch-Site': 'same-site' },
        { 'Sec-Fetch-Site': 'same-site' },
        { 'Sec-Fetch-Site': 'cross-site' },
        { Authorization: 'JWT fake-cannot-bypass-cookie-origin-check', 'Sec-Fetch-Site': 'same-site' },
      ]
      for (const headers of attempts) {
        const before = (await cms.count({ collection: 'users' })).totalDocs
        const response = await invoke('users', { method: 'POST', body: accountForm(), headers: { Cookie: cookie, ...headers } as HeadersInit })
        assert.equal(response.status, 403)
        assert.equal((await cms.count({ collection: 'users' })).totalDocs, before)
      }
    })
    await t.test('hosted cookies are Secure and HttpOnly, keeping SameSite Lax and two-hour sessions', () => {
      const setCookie = login.headers.get('set-cookie') || ''
      assert.match(setCookie, /;\s*Secure(?:=true)?(?:;|$)/i)
      assert.match(setCookie, /;\s*HttpOnly(?:=true)?(?:;|$)/i)
      assert.match(setCookie, /;\s*SameSite=Lax(?:;|$)/i)
      const claims = JSON.parse(Buffer.from(loggedIn.token.split('.')[1], 'base64url').toString())
      assert.equal(claims.exp - claims.iat, 7200)
    })
    await t.test('legitimate staff can save and publish each locale without publishing the other saved drafts', async () => {
      const created = await invoke('pages?locale=en', { method: 'POST', headers: { ...ownHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenant: tenant.id, title: 'EN published original', _status: 'published' }) })
      assert.equal(created.status, 201)
      const id = (await created.json()).doc.id
      const read = async (locale: string, draft: boolean) => {
        const response = await invoke(`pages/${id}?locale=${locale}&draft=${draft}&fallback-locale=none`, { headers: ownHeaders })
        assert.equal(response.status, 200)
        return response.json()
      }
      const write = async (locale: string, title: string, draft: boolean) => {
        const opened = await read(locale, true)
        const response = await invoke(`pages/${id}?locale=${locale}&draft=${draft}`, { method: 'PATCH',
          headers: { ...ownHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify({ title,
            _editorialRevision: opened._editorialRevision, _status: draft ? 'draft' : 'published' }) })
        assert.equal(response.status, 200)
      }
      for (const locale of ['kh', 'cn']) await write(locale, `${locale} published original`, false)
      for (const locale of ['en', 'kh', 'cn']) await write(locale, `${locale} private draft`, true)
      for (const locale of ['en', 'kh', 'cn']) {
        await write(locale, `${locale} published update`, false)
        assert.equal((await read(locale, false)).title, `${locale} published update`)
        for (const pending of ['en', 'kh', 'cn'].slice(['en', 'kh', 'cn'].indexOf(locale) + 1)) {
          assert.equal((await read(pending, true)).title, `${pending} private draft`)
          assert.equal((await read(pending, false)).title, pending === 'en' ? 'EN published original' : `${pending} published original`)
        }
      }
    })
    await t.test('tenant hosts scope signed-in staff to their active workspace, including super-admins', async () => {
      const second = await cms.db.create({ collection: 'tenants', data: { name: 'Second workspace',
        slug: 'second-workspace', enabledCollections: ['pages'], domains: [{ id: randomUUID(), domain: 'second.serviettelab.com' }] } })
      const editor = await cms.create({ collection: 'users', data: { email: 'auth-editor@example.invalid',
        password, roles: ['editor'], tenants: [{ tenant: tenant.id }] } as never })
      const fixturePage = (owner: typeof tenant) => cms.create({ collection: 'pages', draft: true, user: staff as never,
        data: { tenant: owner.id, title: owner.name, _status: 'draft' } as never })
      const own = await fixturePage(tenant)
      const other = await fixturePage(second)
      const memberLogin = await invoke('users/login', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://roomchang.serviettelab.com' },
        body: JSON.stringify({ email: editor.email, password }) })
      assert.equal(memberLogin.status, 200)
      const memberCookie = `${cms.config.cookiePrefix}-token=${(await memberLogin.json()).token}`
      const ownId = own.id
      const secondId = other.id
      const read = (path: string, host: string, token = cookie) => invoke(path, { headers: { Cookie: token, 'Sec-Fetch-Site': 'same-origin' } }, true, host)
      const tenantHost = 'roomchang.serviettelab.com'
      const otherHost = 'second.serviettelab.com'
      const platformHost = 'serviettelab.com'

      const memberCreated = await invoke('pages?locale=en&draft=true', { method: 'POST',
        headers: { ...ownHeaders, Cookie: memberCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenant: tenant.id, title: 'Editor draft', _status: 'draft' }) })
      assert.equal(memberCreated.status, 201, await memberCreated.clone().text())
      const { doc: memberDoc } = await memberCreated.json()
      const openedOwn = await (await read(`pages/${memberDoc.id}?locale=en&draft=true`, tenantHost, memberCookie)).json()
      const memberSaved = await invoke(`pages/${memberDoc.id}?locale=en&draft=true`, { method: 'PATCH',
        headers: { ...ownHeaders, Cookie: memberCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Updated editor draft', _editorialRevision: openedOwn._editorialRevision }) })
      assert.equal(memberSaved.status, 200, await memberSaved.clone().text())

      for (const token of [cookie, memberCookie]) {
        assert.equal((await read(`pages/${ownId}?draft=true`, tenantHost, token)).status, 200)
        assert.equal((await read(`pages/${secondId}?draft=true`, tenantHost, token)).status, 404)
        const response = await read('pages?draft=true', tenantHost, token)
        assert.equal(response.status, 200)
        const { docs } = await response.json()
        assert.ok(docs.length)
        assert.ok(docs.every((doc: { tenant: { id: number } }) => doc.tenant.id === tenant.id))
      }
      assert.equal((await read(`pages/${secondId}?draft=true`, otherHost)).status, 200)
      assert.equal((await read(`pages/${ownId}?draft=true`, otherHost, memberCookie)).status, 404)
      assert.equal((await read(`pages/${secondId}?draft=true`, platformHost)).status, 200)
      assert.equal((await read(`pages/${ownId}?draft=true`, 'unassigned.serviettelab.com')).status, 403)

      const rawVersions = await cms.findVersions({ collection: 'pages', where: { parent: { equals: secondId } } })
      assert.ok(rawVersions.docs.length)
      const versionID = rawVersions.docs[0].id
      assert.equal((await read(`pages/versions/${versionID}`, tenantHost)).status, 403)
      assert.equal((await read(`pages/versions/${versionID}`, platformHost)).status, 200)

      const tenants = await read('tenants', tenantHost)
      assert.equal(tenants.status, 200)
      assert.deepEqual((await tenants.json()).docs.map((row: { id: number }) => row.id), [tenant.id])
      assert.equal((await read(`users/${editor.id}`, tenantHost)).status, 404)
      assert.equal((await read(`users/${editor.id}`, platformHost)).status, 200)
      const opened = await (await read(`pages/${secondId}?locale=en&draft=true`, platformHost)).json()
      const changed = await invoke(`pages/${secondId}?locale=en&draft=true`, { method: 'PATCH',
        headers: { ...ownHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Outside this workspace', _editorialRevision: opened._editorialRevision }) })
      assert.ok([403, 404].includes(changed.status))
      const assigned = await invoke('pages', { method: 'POST',
        headers: { ...ownHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenant: second.id, title: 'Outside this workspace' }) })
      assert.equal(assigned.status, 403)
    })
    await t.test('header-authenticated server integrations keep working without browser cookies or Origin', async () => {
      const apiKey = randomBytes(32).toString('hex')
      await cms.update({ collection: 'users', id: staff.id, data: { enableAPIKey: true, apiKey } as never })
      const response = await invoke('users/me', { headers: { Authorization: `users API-Key ${apiKey}` } })
      assert.equal(response.status, 200)
      assert.equal((await response.json()).user.id, staff.id)
    })
    await t.test('refresh retains two-hour sessions, logout removes the cookie, and old token no longer authenticates', async () => {
      const refresh = await invoke('users/refresh-token', { method: 'POST', headers: ownHeaders })
      assert.equal(refresh.status, 200)
      const refreshData = await refresh.json()
      const claims = JSON.parse(Buffer.from(refreshData.refreshedToken.split('.')[1], 'base64url').toString())
      assert.equal(claims.exp - claims.iat, 7200)
      const logout = await invoke('users/logout', { method: 'POST', headers: ownHeaders })
      assert.equal(logout.status, 200)
      assert.match(logout.headers.get('set-cookie') || '', /;\s*Secure(?:=true)?(?:;|$)/i)
      const me = await invoke('users/me', { headers: ownHeaders })
      assert.equal((await me.json()).user, null)
    })
  } finally {
    await cms.destroy()
    await rm(dir, { recursive: true, force: true })
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})
