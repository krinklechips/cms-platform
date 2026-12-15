import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import type { SQLiteAdapter } from '@payloadcms/db-sqlite'
import {
  Forbidden,
  JWT_AUTH_VERSION,
  JWTAuthentication,
  jwtSign,
  type AuthStrategyFunction,
  type CollectionAfterOperationHook,
  type CollectionBeforeOperationHook,
  type CollectionMeHook,
  type CollectionRefreshHook,
  type Payload,
  type refreshOperation,
} from 'payload'
import { parseCookies } from 'payload/shared'
import { cmsRequestHost, cmsPublicOrigin, isPlatformHost, trustedCMSOrigins } from './cms-browser-security'
import { getTenantIdentityByHost } from './get-tenant-by-host'

const strategy = 'workspace-session'
const signedInWorkspaces = new WeakMap<object, { exp: number; token: string }>()

export type HQWorkspaceSession = {
  userId: string | number
  sourceSessionId: string
  expiresAt: number
}

type WorkspaceSession = {
  id: string | number
  sid: string
  sourceSid: string
  tenantId: string
  exp: number
}

/** Match exact configured origins using the public Host that arrived at the app. */
function trustedRequestOrigin(headers: Headers): string | undefined {
  const host = cmsRequestHost(headers)
  if (!host) return
  return trustedCMSOrigins().find(origin => new URL(origin).host === host)
}

function browserSessionCookie(payload: Payload, headers: Headers) {
  const origin = trustedRequestOrigin(headers)
  const requestOrigin = headers.get('origin')
  if (!origin || (requestOrigin && requestOrigin !== origin)) return
  if (!requestOrigin && headers.get('sec-fetch-site') === 'cross-site') return
  const token = parseCookies(headers).get(`${payload.config.cookiePrefix}-token`)
  if (token) return { origin, token }
}

function readClaimSet(encoded: string | undefined): Record<string, unknown> | null {
  if (!encoded) return null
  try {
    const value: unknown = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  } catch {
    return null
  }
}

function sessionExpiry(user: { sessions?: { id: string; expiresAt: string }[] | null }, sid: string) {
  return Date.parse(user.sessions?.find(session => session.id === sid)?.expiresAt ?? '')
}

function workspaceKey(payload: Payload) {
  return createHmac('sha256', payload.secret).update('serviette-cms/workspace-session/v1').digest('hex')
}

function verifyWorkspaceToken(payload: Payload, token: string, origin: string): WorkspaceSession | null {
  if (token.length > 4096) return null
  const parts = token.split('.')
  if (parts.length !== 3 || !parts.every(part => /^[A-Za-z0-9_-]+$/.test(part))) return null
  const [header, body, signature] = parts
  const expected = createHmac('sha256', workspaceKey(payload)).update(`${header}.${body}`).digest()
  const actual = Buffer.from(signature, 'base64url')
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) return null
  const protectedHeader = readClaimSet(header)
  const claims = readClaimSet(body)
  if (protectedHeader?.alg !== 'HS256' || protectedHeader.authVersion !== JWT_AUTH_VERSION ||
      claims?.purpose !== strategy || claims.aud !== origin ||
      (typeof claims.id !== 'string' && typeof claims.id !== 'number') ||
      typeof claims.sid !== 'string' || typeof claims.sourceSid !== 'string' ||
      typeof claims.tenantId !== 'string' || typeof claims.exp !== 'number' ||
      !Number.isSafeInteger(claims.exp) || claims.exp * 1000 <= Date.now()) return null
  return {
    id: claims.id,
    sid: claims.sid,
    sourceSid: claims.sourceSid,
    tenantId: claims.tenantId,
    exp: claims.exp,
  }
}

/** Authorize only a regular native session cookie presented to canonical HQ. */
export async function readHQWorkspaceSession(payload: Payload, requestHeaders: Headers): Promise<HQWorkspaceSession | null> {
  const browser = browserSessionCookie(payload, requestHeaders)
  if (!browser || browser.origin !== cmsPublicOrigin()) return null
  const headers = new Headers(requestHeaders)
  headers.delete('authorization')
  headers.set('DisableAutologin', 'true')
  const { user } = await JWTAuthentication({ headers, payload })
  const sourceSessionId = (user as { _sid?: string } | null)?._sid
  if (user?.collection !== 'users' || !user.roles?.includes('super-admin') || !sourceSessionId) return null
  const exp = readClaimSet(browser.token.split('.')[1])?.exp
  if (typeof exp !== 'number' || !Number.isSafeInteger(exp)) return null
  const expiresAt = Math.min(exp * 1000, sessionExpiry(user, sourceSessionId))
  return expiresAt > Date.now() ? { userId: user.id, sourceSessionId, expiresAt } : null
}

/** Scope the editor's own session without rewriting the user record or its other sessions. */
async function insertWorkspaceSession(payload: Payload, userId: string | number, sourceSid: string, sid: string, expiresAt: Date) {
  const now = new Date().toISOString()
  const statement = sql`
    INSERT INTO users_sessions (_order, _parent_id, id, created_at, expires_at)
    SELECT COALESCE(MAX(_order), 0) + 1, ${userId}, ${sid}, ${now}, ${expiresAt.toISOString()}
    FROM users_sessions
    WHERE _parent_id = ${userId}
    HAVING EXISTS (
      SELECT 1 FROM users_sessions AS source WHERE source._parent_id = ${userId}
        AND source.id = ${sourceSid} AND source.expires_at > ${now}
    )
    RETURNING id
  `
  if (payload.db.name === 'postgres') {
    return (await (payload.db as unknown as PostgresAdapter).drizzle.execute<{ id: string }>(statement)).rows.length === 1
  }
  if (payload.db.name === 'sqlite') {
    return (await (payload.db as unknown as SQLiteAdapter).drizzle.all<{ id: string }>(statement)).length === 1
  }
  return false
}

export async function createWorkspaceSessionCookie(
  payload: Payload,
  details: HQWorkspaceSession & { tenantId: string | number; origin: string },
) {
  if (!trustedCMSOrigins().includes(details.origin)) return null
  const host = new URL(details.origin).hostname
  if (isPlatformHost(host)) return null
  const tenant = await getTenantIdentityByHost(payload, host, { requireUnique: true })
  if (!tenant || String(tenant.id) !== String(details.tenantId)) return null

  const user = await payload.findByID({
    collection: 'users', id: details.userId, depth: 0, disableErrors: true, overrideAccess: true,
  })
  if (!user?.roles?.includes('super-admin')) return null
  const end = Math.min(details.expiresAt, sessionExpiry(user, details.sourceSessionId))
  const tokenExpiration = Math.floor(end / 1000) - Math.floor(Date.now() / 1000)
  if (!Number.isSafeInteger(tokenExpiration) || tokenExpiration <= 0) return null
  const sid = randomUUID()
  const { exp, token } = await jwtSign({
    fieldsToSign: {
      id: user.id, sid, sourceSid: details.sourceSessionId,
      tenantId: String(tenant.id), aud: details.origin, purpose: strategy,
    },
    secret: workspaceKey(payload),
    tokenExpiration,
  })
  if (exp * 1000 > end) return null
  const expires = new Date(exp * 1000)
  if (!await insertWorkspaceSession(payload, user.id, details.sourceSessionId, sid, expires)) return null
  return {
    name: `${payload.config.cookiePrefix}-token`,
    value: token,
    expires,
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: new URL(details.origin).protocol === 'https:',
  }
}

const authenticate: AuthStrategyFunction = async ({ headers, payload, isGraphQL, req }) => {
  if (headers.has('authorization')) return { user: null }
  const browser = browserSessionCookie(payload, headers)
  if (!browser) return { user: null }
  const host = new URL(browser.origin).hostname
  if (isPlatformHost(host)) return { user: null }
  const workspace = verifyWorkspaceToken(payload, browser.token, browser.origin)
  if (!workspace) return { user: null }
  const tenant = await getTenantIdentityByHost(payload, host, { requireUnique: true })
  if (!tenant || String(tenant.id) !== workspace.tenantId) return { user: null }

  const readReq = req ? Object.assign(Object.create(req), req, { query: { ...req.query } }) : undefined
  const auth = payload.collections.users.config.auth
  const user = await payload.findByID({
    collection: 'users', id: workspace.id, disableErrors: true, overrideAccess: true,
    depth: isGraphQL ? 0 : auth.depth,
    ...(readReq ? { req: readReq } : {}),
  })
  const now = Date.now()
  if (!user?.roles?.includes('super-admin') || (auth.verify && !('_verified' in user && user._verified)) ||
      !(sessionExpiry(user, workspace.sid) > now) ||
      !(sessionExpiry(user, workspace.sourceSid) > now)) return { user: null }
  // Payload copies the authenticated user before its native tenant provider
  // reads tenant options through the Local API without request headers.
  const scopedUser = { ...user, collection: 'users' as const, _sid: workspace.sid, _strategy: strategy,
    _workspaceTenantId: tenant.id }
  signedInWorkspaces.set(scopedUser, { exp: workspace.exp, token: browser.token })
  return { user: scopedUser }
}

export const workspaceAuthStrategy = { name: strategy, authenticate }

export const isWorkspaceSession = (user: object | null | undefined): boolean =>
  !!user && '_strategy' in user && user._strategy === strategy

export function workspaceSessionTenant(user: object) {
  if (isWorkspaceSession(user) && '_workspaceTenantId' in user) {
    const id = user._workspaceTenantId
    if (typeof id === 'number' || typeof id === 'string') return id
  }
}

/** Keep native refresh from extending the backing row beyond the signed expiry. */
export const preserveWorkspaceExpiry: CollectionBeforeOperationHook = ({ args, operation, req }) => {
  if (operation !== 'refresh' || !isWorkspaceSession(req.user)) return
  // Payload's GraphQL handler always sets a cookie and returns the same bearer in the response.
  if (req.payloadAPI === 'GraphQL') throw new Forbidden(req.t)
  const refreshArgs = args as Parameters<typeof refreshOperation>[0]
  const { collection } = refreshArgs
  return {
    ...refreshArgs,
    collection: {
      ...collection,
      config: { ...collection.config, auth: { ...collection.config.auth, useSessions: false } },
    },
  }
}

/** Native refresh must preserve the workspace scope and absolute HQ expiry. */
export const refreshWorkspaceSession: CollectionRefreshHook = ({ args: { req }, user }) => {
  if (!req.user || !isWorkspaceSession(req.user)) return
  const workspace = signedInWorkspaces.get(req.user)
  if (!workspace || workspace.exp * 1000 <= Date.now()) throw new Forbidden(req.t)
  return { exp: workspace.exp, refreshedToken: workspace.token, setCookie: false, user }
}

export const workspaceMe: CollectionMeHook = ({ args: { req }, user }) => {
  if (!req.user || !isWorkspaceSession(req.user)) return
  const workspace = signedInWorkspaces.get(req.user)
  if (!workspace || !user) throw new Forbidden(req.t)
  return { exp: workspace.exp, user }
}

/** REST retains its existing HttpOnly cookie. Next's server-side refresh still needs the token. */
export const omitWorkspaceBearer: CollectionAfterOperationHook = ({ operation, req, result }) => {
  if (operation === 'refresh' && req.payloadAPI === 'REST' && isWorkspaceSession(req.user)) {
    Reflect.deleteProperty(result as object, 'refreshedToken')
  }
}
