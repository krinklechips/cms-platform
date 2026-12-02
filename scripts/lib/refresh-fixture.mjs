/** @param {string} value */
export function refreshFixtureConnection(value) {
  const invalid = () => new Error('Only the password-free loopback cms_refresh_fixture on port 55439 is permitted.')
  if (!URL.canParse(value)) throw invalid()
  const parsed = new URL(value)
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !['127.0.0.1', 'localhost'].includes(parsed.hostname)
    || parsed.port !== '55439' || parsed.pathname !== '/cms_refresh_fixture' || parsed.search || parsed.hash || parsed.password) {
    throw invalid()
  }

  let user
  try { user = decodeURIComponent(parsed.username) || undefined } catch { throw invalid() }
  if (user?.includes('\0')) throw invalid()

  // Keep the destination fixed. Pass the role as data without parsing another connection string.
  return { host: '127.0.0.1', port: 55439, database: 'cms_refresh_fixture', user }
}
