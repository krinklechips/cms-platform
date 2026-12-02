import { after } from 'next/server'

export function queueRoomchangProductionRefresh(
  collection: string,
  schedule: (work: () => Promise<void>) => void = after,
) {
  const secret = process.env.ROOMCHANG_PRODUCTION_REVALIDATE_SECRET
  if (!secret) return

  try {
    schedule(async () => {
      try {
        const response = await fetch('https://www.roomchang.com/api/revalidate-production', {
          method: 'POST',
          headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ collection }),
          redirect: 'error',
          signal: AbortSignal.timeout(2500),
        })
        if (!response.ok) console.warn('Roomchang production cache refresh returned', response.status)
      } catch {
        console.warn('Roomchang production cache refresh could not be delivered')
      }
    })
  } catch {
    console.warn('Roomchang production cache refresh could not be scheduled')
  }
}
