/** Keep both dashboard and signed editor previews on Mean Pack's known deployments. */
export function meanpackPreviewOrigin(env: Record<string, string | undefined> = process.env): string | undefined {
  try {
    const url = new URL(env.MEANPACK_SITE_URL?.trim() ?? '')
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return undefined
    const foreign = env.DUMMY_SITE_URL ? new URL(env.DUMMY_SITE_URL).origin : undefined
    if (url.origin === foreign) return undefined
    const approved = ['https://meanpack.com', 'https://www.meanpack.com', 'https://meanpack.vercel.app', 'https://meanpack-cms-preview-krinklechips.vercel.app']
    if (approved.includes(url.origin)) return url.origin
    if (env.NODE_ENV !== 'production' && url.origin === 'https://meanpack-preview.example.test') return url.origin
    if (env.NODE_ENV === 'development' && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return url.origin
  } catch { /* Missing or unsafe configuration has no preview action. */ }
  return undefined
}
