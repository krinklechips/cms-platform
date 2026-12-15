import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { NextRequest } from 'next/server'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { createLocalReq, createPayloadRequest, getPayload, handleEndpoints, refreshOperation } from 'payload'
import { applyUserReadAccess } from 'payload/internal'
import { workspaceSignInHandlers } from '../src/lib/workspace-sign-in'
import { WORKSPACE_SIGN_IN_PATH } from '../src/lib/workspace-links'
import { loadPayloadConfig } from './helpers/load-payload-config'

const hq = 'https://serviettelab.com'
const hqAlias = 'https://www.serviettelab.com'
const first = 'https://roomchang.serviettelab.com'
const second = 'https://wearenoch.serviettelab.com'
const verifierName = '__Host-cms-workspace-verifier'
const renderAuthority = 'cms-fixture.onrender.com'

test('native HQ sessions hand off only to the requested tenant in the initiating browser', { timeout: 120_000 }, async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cms-workspace-sign-in-'))
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URI: `file:${path.join(dir, 'fixture.db')}`,
    PAYLOAD_SECRET: randomUUID(), PAYLOAD_FORCE_DRIZZLE_PUSH: 'true', CMS_PUBLIC_URL: hq, CMS_TRUSTED_ORIGINS: hqAlias,
    RENDER_EXTERNAL_HOSTNAME: renderAuthority,
  })
  const config = await loadPayloadConfig()
  const key = randomUUID()
  const cms = await getPayload({ key, config: { ...config, telemetry: false,
    db: sqliteAdapter({ client: { url: process.env.DATABASE_URI! }, transactionOptions: {} }) as typeof config.db,
    typescript: { ...config.typescript, autoGenerate: false },
    admin: { ...config.admin, importMap: { ...config.admin.importMap, autoGenerate: false } },
  } })
  t.after(async () => { await cms.destroy(); await rm(dir, { recursive: true, force: true }) })
  Object.assign(process.env, { NODE_ENV: 'production' })

  const password = randomUUID()
  const tenant = async (origin: string, slug: string) => cms.db.create({ collection: 'tenants', data: {
    name: `${slug} fixture`, slug, enabledCollections: ['pages'], domains: [{ id: randomUUID(), domain: new URL(origin).host }],
  } })
  const [firstTenant, secondTenant] = await Promise.all([tenant(first, 'roomchang'), tenant(second, 'wearenoch')])
  const makeAdmin = (name: string) => cms.create({ collection: 'users', data: {
    email: `${name}@example.invalid`, password, roles: ['super-admin'],
  } })
  const manager = await makeAdmin('manager')
  const editor = await cms.create({ collection: 'users', data: {
    email: 'editor@example.invalid', password, roles: ['editor'], tenants: [{ tenant: firstTenant.id }],
  } })
  const firstPage = await cms.create({ collection: 'pages', user: manager, draft: true,
    data: { tenant: firstTenant.id, title: 'First workspace fixture', _status: 'draft' } })
  const secondPage = await cms.create({ collection: 'pages', user: manager, draft: true,
    data: { tenant: secondTenant.id, title: 'Second workspace fixture', _status: 'draft' } })

  const applyHost = (headers: Headers, url: URL) => {
    const tenant = [first, second].includes(url.origin)
    headers.set('Host', tenant ? renderAuthority : url.host)
    if (tenant) headers.set('X-Forwarded-Host', url.host)
  }
  const api = (origin: string, route: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    applyHost(headers, new URL(origin))
    headers.set('Sec-Fetch-Site', 'same-origin')
    return handleEndpoints({ config: cms.config, payloadInstanceCacheKey: key,
      request: new Request(`${origin}/api/${route}`, { ...init, headers }) })
  }
  const login = async (origin: string, email: string) => {
    const result = await api(origin, 'users/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }) })
    assert.equal(result.status, 200, await result.clone().text())
    const cookie = result.headers.get('set-cookie')?.split(';')[0]
    assert.ok(cookie)
    return cookie
  }
  const me = async (origin: string, cookie: string) => (await (await api(origin, 'users/me', { headers: { Cookie: cookie } })).json()).user
  const logout = (origin: string, cookie: string) => api(origin, 'users/logout', { method: 'POST', headers: { Origin: origin, Cookie: cookie } })
  const readDraft = (origin: string, cookie: string, id: number) => api(origin, `pages/${id}?draft=true`, { headers: { Cookie: cookie } })
  const handlers = workspaceSignInHandlers(async () => cms)
  const browserRequest = (url: URL, init: ConstructorParameters<typeof NextRequest>[1] = {}) => {
    const headers = new Headers(init.headers)
    applyHost(headers, url)
    headers.set('X-Forwarded-Proto', 'https')
    headers.set('Sec-Fetch-Site', 'same-site')
    return new NextRequest(`http://localhost:10000${url.pathname}${url.search}`, { ...init, headers })
  }
  const begin = async (origin: string) => {
    const response = await handlers.GET(browserRequest(new URL(WORKSPACE_SIGN_IN_PATH, origin)))
    assert.equal(response.status, 303)
    const verifier = response.cookies.get(verifierName)
    assert.ok(verifier?.httpOnly && verifier.secure)
    assert.equal(verifier.domain, undefined)
    assert.equal(verifier.path, '/')
    const next = new URL(response.headers.get('location')!)
    assert.equal(next.origin, hq)
    assert.equal(next.searchParams.get('destination'), origin)
    assert.ok(!next.href.includes(verifier.value))
    return { next, browserCookie: `${verifierName}=${verifier.value}` }
  }
  const approve = (next: URL, cookie: string) => handlers.GET(browserRequest(next, { headers: { Cookie: cookie } }))
  const grant = async (flow: Awaited<ReturnType<typeof begin>>, managerCookie: string) => {
    const response = await approve(flow.next, managerCookie)
    assert.equal(response.status, 200, await response.clone().text())
    assert.match(response.headers.get('cache-control') ?? '', /no-store/)
    const html = await response.text()
    const destination = new URL(flow.next.searchParams.get('destination')!)
    assert.ok(html.includes(`action="${new URL(WORKSPACE_SIGN_IN_PATH, destination)}"`))
    const code = html.match(/name="code" value="([\w.-]+)"/)?.[1]
    assert.ok(code)
    return code
  }
  const redeem = (destination: string, browserCookie: string, code: string, origin = hq) =>
    handlers.POST(browserRequest(new URL(WORKSPACE_SIGN_IN_PATH, destination), { method: 'POST',
      headers: { Origin: origin, Cookie: browserCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code }).toString(),
    }))
  const signedIn = async (origin: string, browserCookie: string, code: string) => {
    const response = await redeem(origin, browserCookie, code)
    assert.equal(response.status, 303, await response.clone().text())
    assert.equal(response.headers.get('location'), `${origin}${cms.config.routes.admin}`)
    assert.equal(response.cookies.get(verifierName)?.maxAge, 0)
    const session = response.cookies.get(`${cms.config.cookiePrefix}-token`)
    assert.ok(session?.httpOnly && session.secure)
    assert.equal(session.domain, undefined)
    assert.equal(session.sameSite, 'lax')
    return `${session.name}=${session.value}`
  }

  await t.test('regular tenant staff retain their own workspace and cannot approve a handoff', async () => {
    const editorCookie = await login(first, editor.email)
    assert.equal((await readDraft(first, editorCookie, firstPage.id)).status, 200)
    assert.equal((await readDraft(first, editorCookie, secondPage.id)).status, 404)
    const flow = await begin(first)
    const denied = await approve(flow.next, await login(hq, editor.email))
    assert.equal(denied.status, 303)
    assert.equal(denied.headers.get('location'), `${hq}${cms.config.routes.admin}`)
    assert.deepEqual(await cms.kv.keys(), [])
  })

  await t.test('HQ aliases cannot serve as tenant sign-in destinations', async () => {
    await tenant(hqAlias, 'misconfigured-platform-alias')
    const target = await handlers.GET(browserRequest(new URL(WORKSPACE_SIGN_IN_PATH, hqAlias)))
    assert.equal(target.status, 404)
    assert.equal(target.cookies.get(verifierName), undefined)
    const flow = await begin(first)
    flow.next.searchParams.set('destination', hqAlias)
    const approval = await approve(flow.next, await login(hq, manager.email))
    assert.equal(approval.status, 400)
    assert.deepEqual(await cms.kv.keys(), [])
  })

  await t.test('a manager can enter each tenant while sessions and owner permissions stay scoped', async () => {
    const hqCookie = await login(hq, manager.email)
    const flow = await begin(first)
    const code = await grant(flow, hqCookie)
    const otherBrowser = await begin(first)
    assert.equal((await redeem(first, otherBrowser.browserCookie, code)).status, 403)
    assert.equal((await redeem(second, flow.browserCookie, code)).status, 403)
    assert.equal((await redeem(hqAlias, flow.browserCookie, code)).status, 403)
    assert.equal((await redeem(first, flow.browserCookie, code, second)).status, 403)
    const workspaceCookie = await signedIn(first, flow.browserCookie, code)
    assert.equal((await redeem(first, flow.browserCookie, code)).status, 403)

    const workspaceAccount = await (await api(first, 'users/me', { headers: { Cookie: workspaceCookie } })).json()
    assert.equal(workspaceAccount.user.id, manager.id)
    assert.equal(workspaceAccount.token, undefined)
    assert.equal(await me(second, workspaceCookie), null)
    assert.equal(await me(hq, workspaceCookie), null)
    assert.equal((await readDraft(first, workspaceCookie, firstPage.id)).status, 200)
    assert.equal((await readDraft(first, workspaceCookie, secondPage.id)).status, 404)
    assert.equal((await readDraft(hq, hqCookie, secondPage.id)).status, 200)
    // Payload's admin renders tenant options with a sanitized user and no
    // explicit request headers on the subsequent Local API query.
    const headers = new Headers({ Cookie: workspaceCookie })
    applyHost(headers, new URL(first))
    const { user } = await cms.auth({ headers })
    assert.ok(user)
    const adminReq = await createLocalReq({ user, req: { headers } }, cms)
    const adminUser = await applyUserReadAccess({
      collection: cms.collections.users.config, depth: 0, overrideAccess: false,
      req: adminReq, showHiddenFields: false, user,
    })
    const tenantOptions = await cms.find({
      collection: 'tenants', depth: 0, overrideAccess: false, select: { name: true }, user: adminUser,
    })
    assert.deepEqual(tenantOptions.docs.map(tenant => tenant.id), [firstTenant.id])

    const opened = await (await readDraft(first, workspaceCookie, firstPage.id)).json()
    const saved = await api(first, `pages/${firstPage.id}?draft=true`, { method: 'PATCH',
      headers: { Cookie: workspaceCookie, Origin: first, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Updated fixture', _editorialRevision: opened._editorialRevision }),
    })
    assert.equal(saved.status, 200, await saved.clone().text())

    const accountEdit = await api(first, `users/${manager.id}`, { method: 'PATCH',
      headers: { Cookie: workspaceCookie, Origin: first, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'different-manager@example.invalid', enableAPIKey: true, password: randomUUID() }),
    })
    assert.equal(accountEdit.status, 403)
    assert.equal((await me(hq, hqCookie)).email, manager.email)
    const refresh = await api(first, 'users/refresh-token', { method: 'POST', headers: { Cookie: workspaceCookie, Origin: first } })
    assert.equal(refresh.status, 200, await refresh.clone().text())
    const refreshed = await refresh.json()
    assert.equal(refreshed.user.id, manager.id)
    assert.equal(typeof refreshed.exp, 'number')
    assert.equal(refreshed.refreshedToken, undefined)
    assert.equal(refresh.headers.get('set-cookie'), null)
    const graphqlReq = await createPayloadRequest({ config: cms.config, payloadInstanceCacheKey: key,
      request: new Request(`${first}/api/graphql`, { method: 'POST',
        headers: { Host: new URL(first).host, Origin: first, Cookie: workspaceCookie },
      }),
    })
    assert.equal(graphqlReq.payloadAPI, 'GraphQL')
    assert.equal(graphqlReq.user?.id, manager.id)
    await assert.rejects(() => refreshOperation({ collection: cms.collections.users, req: graphqlReq }), { status: 403 })
    const allSessionsLogout = await api(first, 'users/logout?allSessions=true', { method: 'POST',
      headers: { Cookie: workspaceCookie, Origin: first },
    })
    assert.equal(allSessionsLogout.status, 403)
    assert.equal((await logout(first, workspaceCookie)).status, 200)
    assert.equal(await me(first, workspaceCookie), null)
    assert.equal((await me(hq, hqCookie)).id, manager.id)

    const secondFlow = await begin(second)
    const secondCookie = await signedIn(second, secondFlow.browserCookie, await grant(secondFlow, hqCookie))
    assert.equal((await readDraft(second, secondCookie, secondPage.id)).status, 200)
    assert.equal((await readDraft(second, secondCookie, firstPage.id)).status, 404)
  })

  for (const change of ['sign-out', 'demotion'] as const) {
    await t.test(`HQ ${change} invalidates issued grants and existing workspace sessions`, async () => {
      const accountable = await makeAdmin(`manager-${change}`)
      const hqCookie = await login(hq, accountable.email)
      const flow = await begin(first)
      const active = await signedIn(first, flow.browserCookie, await grant(flow, hqCookie))
      const pending = await grant(flow, hqCookie)

      if (change === 'sign-out') {
        assert.equal((await logout(hq, hqCookie)).status, 200)
      } else {
        await cms.update({ collection: 'users', id: accountable.id,
          data: { roles: ['editor'], tenants: [{ tenant: firstTenant.id }] } })
      }
      assert.equal(await me(first, active), null)
      assert.equal((await redeem(first, flow.browserCookie, pending)).status, 403)
    })
  }
})
