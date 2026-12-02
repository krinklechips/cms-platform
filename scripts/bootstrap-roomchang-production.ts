import { loadEnv } from 'payload/node'
import { getPayload } from 'payload'
import { bootstrapProductionReleases, editorialPreservationFingerprint } from '../src/lib/production-bootstrap'

loadEnv()
const args = process.argv.slice(2)
if (args.some(arg => !['--apply'].includes(arg))) throw new Error('Usage: npm run bootstrap:roomchang-production -- [--apply]')
if (!process.env.DATABASE_URI || !process.env.PAYLOAD_SECRET) throw new Error('Set the CMS DATABASE_URI and PAYLOAD_SECRET explicitly. No default database is allowed.')
// Import only after environment validation. PostgreSQL configuration has push:false; this script never migrates.
const config = (await import('../src/payload.config')).default
const payload = await getPayload({ config })
try {
  const before = await editorialPreservationFingerprint(payload)
  const result = await bootstrapProductionReleases(payload, { host: 'roomchang.serviettelab.com', apply: args.includes('--apply') })
  const after = await editorialPreservationFingerprint(payload)
  const unchanged = JSON.stringify(before) === JSON.stringify(after)
  console.log(JSON.stringify({ ...result, editorialUnchanged: unchanged, before, after }, null, 2))
  if (!unchanged) throw new Error('Editorial preservation fingerprints changed during bootstrap. Check concurrent editorial activity; this helper only writes release storage.')
} finally { await payload.destroy() }
