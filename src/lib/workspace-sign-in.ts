import { createHash, randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import type { Payload } from 'payload'
import { cmsRequestHost, cmsPublicOrigin, isPlatformHost, trustedCMSOrigins } from './cms-browser-security'
import { getTenantIdentityByHost } from './get-tenant-by-host'
import { WORKSPACE_SIGN_IN_PATH } from './workspace-links'
import { consumeWorkspaceHandoffGrant, issueWorkspaceHandoffGrant } from './workspace-handoff-grants'
import { createWorkspaceSessionCookie, readHQWorkspaceSession } from './workspace-session'

const secretPattern = /^[A-Za-z0-9_-]{43}$/
const responseHeaders = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' }
const browserChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')

async function readGrantCode(request: NextRequest) {
  if (request.headers.get('content-type') !== 'application/x-www-form-urlencoded' || !request.body) return null
  // code= followed by the grant's timestamp and a 43-character base64url token.
  const body = Buffer.alloc(62)
  const stream = request.body.getReader()
  let offset = 0
  while (true) {
    const { done, value } = await stream.read()
    if (done) break
    if (offset + value.byteLength > body.length) {
      await stream.cancel()
      return null
    }
    body.set(value, offset)
    offset += value.byteLength
  }
  const code = new URLSearchParams(body.toString('utf8', 0, offset)).get('code')
  return code
}

function workspaceOrigin(request: NextRequest) {
  const host = cmsRequestHost(request.headers)
  return trustedCMSOrigins().find(origin => new URL(origin).host === host)
}

function unavailable(status: number) {
  return new NextResponse('Workspace sign-in is unavailable. Open it again from the HQ dashboard.', {
    status, headers: responseHeaders,
  })
}

function redirect(url: URL) {
  return NextResponse.redirect(url, { status: 303, headers: responseHeaders })
}

function verifierCookie(origin: string) {
  const secure = origin.startsWith('https:')
  return {
    name: secure ? '__Host-cms-workspace-verifier' : 'cms-workspace-verifier',
    path: '/' as const,
    httpOnly: true,
    sameSite: secure ? 'none' as const : 'lax' as const,
    secure,
  }
}

function grantForm(origin: string, code: string) {
  const nonce = randomBytes(18).toString('base64')
  // Encode the configured destination for an HTML attribute.
  const action = new URL(WORKSPACE_SIGN_IN_PATH, origin).href
    .replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Opening workspace</title></head>
<body><form method="post" action="${action}">
<input type="hidden" name="code" value="${code}">
<button type="submit">Continue to workspace</button>
</form><script nonce="${nonce}">document.forms[0].submit()</script></body></html>`
  return new NextResponse(html, {
    headers: {
      ...responseHeaders,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; form-action ${origin}; frame-ancestors 'none'; base-uri 'none'`,
      // Strip the path and challenge while keeping the Origin on the form POST.
      'Referrer-Policy': 'strict-origin',
    },
  })
}

export function workspaceSignInHandlers(getCMS: () => Promise<Payload>) {
  return {
    async GET(request: NextRequest) {
      try {
        const origin = workspaceOrigin(request)
        if (!origin || request.method !== 'GET') return unavailable(404)
        const platform = cmsPublicOrigin()
        const params = request.nextUrl.searchParams
        const payload = await getCMS()
        const adminRoute = payload.config.routes.admin

        if (origin !== platform) {
          const host = new URL(origin).hostname
          if (isPlatformHost(host)) return unavailable(404)
          const tenant = await getTenantIdentityByHost(payload, host, { requireUnique: true })
          if (!tenant) return unavailable(404)

          const verifier = randomBytes(32).toString('base64url')
          const hq = new URL(WORKSPACE_SIGN_IN_PATH, platform)
          hq.searchParams.set('destination', origin)
          hq.searchParams.set('challenge', browserChallenge(verifier))
          const response = redirect(hq)
          response.cookies.set({ ...verifierCookie(origin), value: verifier, maxAge: 120 })
          return response
        }

        const destination = params.get('destination')
        const challenge = params.get('challenge')
        if (!destination || !trustedCMSOrigins().includes(destination) || isPlatformHost(new URL(destination).hostname) ||
            !challenge || !secretPattern.test(challenge)) return unavailable(400)
        const source = await readHQWorkspaceSession(payload, request.headers)
        if (!source) return redirect(new URL(adminRoute, platform))

        const tenant = await getTenantIdentityByHost(payload, new URL(destination).hostname, { requireUnique: true })
        if (!tenant) return unavailable(404)
        const code = await issueWorkspaceHandoffGrant(payload, {
          origin: destination, tenantId: tenant.id, challenge, source,
        })
        return code ? grantForm(destination, code) : unavailable(403)
      } catch {
        return unavailable(503)
      }
    },
    async POST(request: NextRequest) {
      try {
        const origin = workspaceOrigin(request)
        const platform = cmsPublicOrigin()
        if (!origin || isPlatformHost(new URL(origin).hostname) || request.headers.get('origin') !== platform) return unavailable(403)
        const verifier = request.cookies.get(verifierCookie(origin).name)?.value
        if (!verifier || !secretPattern.test(verifier)) return unavailable(403)

        const code = await readGrantCode(request)
        if (!code) return unavailable(400)

        const payload = await getCMS()
        const tenant = await getTenantIdentityByHost(payload, new URL(origin).hostname, { requireUnique: true })
        if (!tenant) return unavailable(404)
        const source = await consumeWorkspaceHandoffGrant(payload, {
          code, origin, tenantId: tenant.id, challenge: browserChallenge(verifier),
        })
        if (!source) return unavailable(403)

        const session = await createWorkspaceSessionCookie(payload, { ...source, origin, tenantId: tenant.id })
        if (!session) return unavailable(403)
        const response = redirect(new URL(payload.config.routes.admin, origin))
        response.cookies.set({ ...verifierCookie(origin), value: '', maxAge: 0 })
        response.cookies.set(session)
        return response
      } catch {
        return unavailable(503)
      }
    },
  }
}
