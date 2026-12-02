import { readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'

/** @param {string} root @param {string} file */
export function typographySource(root, file) {
  const checkout = realpathSync(root)
  const source = realpathSync(resolve(checkout, file))
  const within = relative(checkout, source)
  if (within === '..' || within.startsWith('..' + sep) || isAbsolute(within) || !statSync(source).isFile()) {
    throw new Error('Typography source must be a regular file inside its checkout.')
  }
  return source
}

/** @param {string} root */
export function typographySiteRoot(root) {
  const checkout = realpathSync(root)
  const pkg = JSON.parse(readFileSync(typographySource(checkout, 'package.json'), 'utf8'))
  if (pkg.name !== 'roomchang-foundation') throw new Error('Expected the Roomchang website checkout.')
  return checkout
}
