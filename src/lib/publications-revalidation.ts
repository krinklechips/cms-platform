import { after } from 'next/server'

export function queueRoomchangPublicationsRefresh(
  collection: string, tenant: string | number, action: string, status?: unknown,
  schedule: (work: () => Promise<void>) => void = after,
) {
  const secret = process.env.ROOMCHANG_PUBLICATIONS_REVALIDATE_SECRET
  if (!secret || !['publications', 'website-text'].includes(collection) || String(tenant) !== process.env.ROOMCHANG_PUBLICATIONS_TENANT_ID) return
  if (!['publish', 'unpublish', 'delete'].includes(action) && !(action === 'create' && status === 'published')) return

  try {
    // Schedule after the REST response, so the sandbox reads the committed publication.
    schedule(async () => {
      try {
        const response = await fetch('https://roomchang-sandbox.vercel.app/api/revalidate-publications', {
          method: 'POST', headers: { Authorization: `Bearer ${secret}` },
          redirect: 'error', signal: AbortSignal.timeout(2500),
        })
        if (!response.ok) console.warn('Roomchang Publications cache notification returned', response.status)
      } catch {
        console.warn('Roomchang Publications cache notification could not be delivered')
      }
    })
  } catch {
    // Local scripts outside a Next.js request rely on the sandbox's timed refresh.
    console.warn('Roomchang Publications cache notification could not be scheduled')
  }
}
