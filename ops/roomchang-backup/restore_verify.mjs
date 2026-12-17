#!/usr/bin/env node
/** Local-only public application restore rehearsal. Never accepts a connection URI. */
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { chmod, lstat, mkdir, mkdtemp, open, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { recoveryProcessEnvironment } from '../../scripts/lib/recovery-safety.mjs'

export const PG_BIN = '/opt/homebrew/opt/postgresql@18/bin'
const TYPES = ['PUBLICATION TABLES IN SCHEMA', 'MATERIALIZED VIEW DATA', 'SEQUENCE OWNED BY',
  'TEXT SEARCH CONFIGURATION', 'TEXT SEARCH DICTIONARY', 'TEXT SEARCH TEMPLATE', 'TEXT SEARCH PARSER',
  'FOREIGN DATA WRAPPER', 'DATABASE PROPERTIES', 'DEFAULT ACL', 'FK CONSTRAINT', 'CHECK CONSTRAINT',
  'DOMAIN CONSTRAINT', 'PUBLICATION TABLE', 'TABLE DATA', 'SEQUENCE SET', 'OPERATOR CLASS', 'OPERATOR FAMILY',
  'MATERIALIZED VIEW', 'TABLE ATTACH', 'INDEX ATTACH', 'ROW SECURITY', 'USER MAPPING', 'FOREIGN TABLE',
  'BLOB COMMENTS', 'SECURITY LABEL', 'STATISTICS DATA', 'EVENT TRIGGER', 'ACCESS METHOD',
  'SCHEMA', 'EXTENSION', 'COMMENT', 'ACL', 'DEFAULT', 'TABLE', 'SEQUENCE', 'INDEX', 'CONSTRAINT', 'TYPE', 'DOMAIN',
  'FUNCTION', 'PROCEDURE', 'AGGREGATE', 'OPERATOR', 'CAST', 'TRANSFORM', 'TRIGGER', 'RULE', 'POLICY',
  'VIEW', 'COLLATION', 'CONVERSION', 'SERVER', 'BLOBS', 'BLOB', 'LARGE OBJECT', 'PUBLICATION',
  'SUBSCRIPTION', 'STATISTICS', 'DATABASE', 'ENCODING', 'STDSTRINGS', 'SEARCHPATH']

export function parseTOC(listing) {
  return listing.split('\n').filter(line => line && !line.startsWith(';')).map(line => {
    const match = /^(\d+);\s+\d+\s+\d+\s+(.+)$/.exec(line)
    const type = match && TYPES.find(candidate => match[2].startsWith(candidate + ' '))
    if (!type) throw new Error('Unrecognized TOC entry; review the archive before restoring')
    const rest = match[2].slice(type.length + 1)
    const space = rest.indexOf(' ')
    if (space === -1) throw new Error('Malformed TOC entry')
    return { id: Number(match[1]), type, schema: rest.slice(0, space), object: rest.slice(space + 1), line }
  })
}

function isLegacyAuthSupport(entry) {
  return (entry.type === 'SCHEMA' && entry.schema === '-' && entry.object.startsWith('auth ')) ||
    (entry.type === 'FUNCTION' && entry.schema === 'auth' && entry.object.startsWith('role() '))
}

export function selectApplicationTOC(entries, { legacyAuthSupport = false } = {}) {
  const included = [], omitted = []
  if (legacyAuthSupport && (entries.filter(entry => isLegacyAuthSupport(entry) && entry.type === 'SCHEMA').length !== 1 ||
      entries.filter(entry => isLegacyAuthSupport(entry) && entry.type === 'FUNCTION').length !== 1)) {
    throw new Error('Legacy support requires the exact archived auth schema and auth.role() function, each once')
  }
  for (const entry of entries) {
    let reason
    if (['ACL', 'DEFAULT ACL'].includes(entry.type)) reason = 'Privileges require separate reviewed role reconstruction'
    else if (entry.type.startsWith('PUBLICATION') || entry.type === 'SUBSCRIPTION') reason = 'Provider replication configuration is outside the local rehearsal'
    else if (entry.schema !== 'public' && !(entry.type === 'SCHEMA' && entry.object.startsWith('public ')) &&
        !(legacyAuthSupport && isLegacyAuthSupport(entry))) {
      reason = entry.type === 'EXTENSION' ? 'Extension installation is provider-specific; dependencies must still restore successfully'
        : 'Outside public application schema (managed/global object)'
    }
    if (reason) omitted.push({ ...entry, reason })
    else included.push(entry)
  }
  if (!included.some(entry => entry.type === 'TABLE DATA')) throw new Error('Archive has no selected public table data')
  return { included, omitted }
}

export function parseArgs(args) {
  const values = {}
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--legacy-auth-support' && !values.legacyAuthSupport) {
      values.legacyAuthSupport = true
      continue
    }
    const key = args[i]?.slice(2)
    if (!['archive', 'label', 'expected'].includes(key) || args[i] !== '--' + key || !args[i + 1] || values[key]) {
      throw new Error('Usage: restore_verify.mjs --archive /private/full.dump --label cms|website|legacy [--expected /private/inventory.json] [--legacy-auth-support]')
    }
    values[key] = args[++i]
  }
  if (!values.archive || !path.isAbsolute(values.archive) || !['cms', 'website', 'legacy'].includes(values.label) ||
      (values.expected && !path.isAbsolute(values.expected)) || (values.legacyAuthSupport && values.label !== 'legacy')) {
    throw new Error('Absolute archive path and a known label are required; legacy support is only allowed for the legacy label')
  }
  return { archive: values.archive, label: values.label, expected: values.expected, legacyAuthSupport: values.legacyAuthSupport === true }
}

async function privateFile(filename) {
  const info = await lstat(filename)
  if (!info.isFile() || info.isSymbolicLink() || info.uid !== process.getuid() || (info.mode & 0o077)) {
    throw new Error('Input must be an owner-private regular file, without a symlink')
  }
}
async function digest(filename) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filename)) hash.update(chunk)
  return hash.digest('hex')
}
const quote = name => '"' + name.replaceAll('"', '""') + '"'
const baseEnv = () => ({ ...recoveryProcessEnvironment({ PATH: '/usr/bin:/bin', HOME: '/nonexistent' }),
  PGSERVICEFILE: '/dev/null', PGPASSFILE: '/dev/null', PGCONNECT_TIMEOUT: '10', PGSSLMODE: 'disable' })

async function command(binary, args, { env = baseEnv(), log, input, timeout = 300_000 } = {}) {
  return await new Promise((resolve, reject) => {
    const child = spawn(path.join(PG_BIN, binary), args, { env, stdio: ['pipe', 'pipe', 'pipe'] })
    const output = [], errors = []
    let length = 0, failure
    const timer = setTimeout(() => { failure = new Error('Local PostgreSQL command timed out'); child.kill('SIGTERM') }, timeout)
    child.stdout.on('data', data => {
      length += data.length
      if (length > 32 * 1024 * 1024) { failure = new Error('Local command output exceeded its bound'); child.kill('SIGTERM') }
      else output.push(data)
    })
    child.stderr.on('data', data => { if (errors.reduce((n, x) => n + x.length, 0) < 1024 * 1024) errors.push(data) })
    child.on('error', error => { failure = error })
    child.on('close', async code => {
      clearTimeout(timer)
      try {
        if (log && errors.length) await writeFile(log, Buffer.concat(errors), { mode: 0o600, flag: 'a' })
        if (failure || code !== 0) reject(failure || new Error(`${binary} failed; inspect the private command log`))
        else resolve(Buffer.concat(output).toString('utf8'))
      } catch (error) { reject(error) }
    })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

/** All writable databases are born here. There is deliberately no caller-supplied endpoint. */
export async function startLocalCluster(label = 'fixture') {
  const root = path.join(homedir(), '.codex', 'backups', 'roomchang-daily')
  await mkdir(root, { recursive: true, mode: 0o700 })
  for (let current = root; current !== homedir(); current = path.dirname(current)) {
    const info = await lstat(current)
    if (!info.isDirectory() || info.isSymbolicLink() || info.uid !== process.getuid() || (info.mode & 0o022)) {
      throw new Error('Unsafe private recovery directory')
    }
  }
  await chmod(root, 0o700)
  const directory = await mkdtemp(path.join(root, 'restore-'))
  const data = path.join(directory, 'data'), socket = path.join(directory, 's')
  const log = path.join(directory, 'commands.log')
  await mkdir(socket, { mode: 0o700 })
  if (Buffer.byteLength(path.join(socket, '.s.PGSQL.55432')) >= 104) throw new Error('Private socket path exceeds the platform limit')
  const database = `cms_recovery_${label}_${randomBytes(4).toString('hex')}`
  const env = { ...baseEnv(), PGHOST: socket, PGPORT: '55432', PGUSER: 'restore_local', PGDATABASE: database }
  let started = false
  const cluster = { directory, data, socket, database, env, log,
    pg: (binary, args, options = {}) => command(binary, args, { env, log, ...options }),
    sql: sql => command('psql', ['-X', '-w', '-q', '-A', '-t', '--set=ON_ERROR_STOP=1'], { env, log, input: sql }),
    stop: async () => {
      if (started) { await command('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'], { log }); started = false }
    },
  }
  try {
    await command('initdb', ['-D', data, '-U', 'restore_local', '--auth-local=trust', '--auth-host=reject', '--no-locale', '--encoding=UTF8'], { log })
    await writeFile(path.join(data, 'postgresql.conf'), `\nlisten_addresses = ''\nport = 55432\nunix_socket_directories = '${socket.replaceAll("'", "''")}'\nunix_socket_permissions = 0700\n`, { flag: 'a', mode: 0o600 })
    await command('pg_ctl', ['-D', data, '-l', path.join(directory, 'postgres.log'), '-w', 'start'], { log })
    started = true
    await cluster.pg('createdb', ['--no-password', '--template=template0', database])
    const state = JSON.parse(await cluster.sql(`SELECT json_build_object('listen',current_setting('listen_addresses'),'socket',current_setting('unix_socket_directories'),'database',current_database(),'serverVersion',current_setting('server_version'),'tcpAddress',inet_server_addr());`))
    if (state.listen !== '' || state.socket !== socket || state.database !== database || state.tcpAddress !== null) throw new Error('Local socket isolation check failed')
    cluster.state = state
    return cluster
  } catch (error) { await cluster.stop(); throw error }
}

async function tableFingerprint(cluster, table) {
  return await new Promise((resolve, reject) => {
    const child = spawn(path.join(PG_BIN, 'psql'), ['-X', '-w', '-q', '-A', '-t', '--set=ON_ERROR_STOP=1'], { env: cluster.env, stdio: ['pipe', 'pipe', 'pipe'] })
    const hashes = [], errors = []
    let failure
    const timer = setTimeout(() => { failure = new Error('Row fingerprint timed out'); child.kill('SIGTERM') }, 300_000)
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
    lines.on('line', row => { hashes.push(createHash('sha256').update(row).digest('hex')) })
    child.stderr.on('data', data => { if (errors.length < 100) errors.push(data) })
    child.on('error', error => { failure = error })
    child.on('close', async code => {
      clearTimeout(timer)
      try {
        if (errors.length) await writeFile(cluster.log, Buffer.concat(errors), { flag: 'a', mode: 0o600 })
        if (failure || code !== 0) { reject(failure || new Error('Table fingerprint failed; inspect private log')); return }
        hashes.sort()
        const hash = createHash('sha256')
        hashes.forEach((value, i) => { if (i) hash.update('\n'); hash.update(value) })
        resolve({ count: hashes.length, sha256: hash.digest('hex') })
      } catch (error) { reject(error) }
    })
    child.stdin.on('error', () => {})
    child.stdin.end(`SET timezone='UTC'; SET extra_float_digits=3; SELECT row_to_json(t)::text FROM ONLY public.${quote(table)} t;`)
  })
}

export async function inventory(cluster) {
  const tables = JSON.parse(await cluster.sql(`SELECT coalesce(json_agg(json_build_object('name',c.relname,'kind',c.relkind,'rls',c.relrowsecurity,'forceRls',c.relforcerowsecurity) ORDER BY c.relname),'[]'::json) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','m');`))
  for (const table of tables) Object.assign(table, await tableFingerprint(cluster, table.name))
  const columns = JSON.parse(await cluster.sql(`SELECT coalesce(json_agg(row_to_json(t)),'[]'::json) FROM (SELECT c.relname AS table_name,a.attname AS column_name,format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS not_null,a.attidentity AS identity,pg_get_expr(d.adbin,d.adrelid) AS default_expression FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE n.nspname='public' AND c.relkind IN ('r','p','m') AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum) t;`))
  const constraints = JSON.parse(await cluster.sql(`SELECT coalesce(json_agg(row_to_json(t)),'[]'::json) FROM (SELECT c.relname AS table_name,co.conname AS name,co.contype AS type,pg_get_constraintdef(co.oid) AS definition FROM pg_constraint co JOIN pg_class c ON c.oid=co.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' ORDER BY c.relname,co.conname) t;`))
  const indexes = JSON.parse(await cluster.sql(`SELECT coalesce(json_agg(row_to_json(t)),'[]'::json) FROM (SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY tablename,indexname) t;`))
  const policies = JSON.parse(await cluster.sql(`SELECT coalesce(json_agg(row_to_json(t)),'[]'::json) FROM (SELECT tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname) t;`))
  const sequences = JSON.parse(await cluster.sql(`SELECT coalesce(json_agg(row_to_json(t)),'[]'::json) FROM (SELECT sequencename,start_value::text,min_value::text,max_value::text,increment_by::text,cycle,cache_size::text FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename) t;`))
  for (const sequence of sequences) Object.assign(sequence, JSON.parse(await cluster.sql(`SELECT row_to_json(t) FROM (SELECT last_value::text,is_called FROM public.${quote(sequence.sequencename)}) t;`)))
  return { algorithm: 'sha256(sorted(sha256(PostgreSQL row_to_json text)), joined by LF); UTC; extra_float_digits=3; ONLY each relation',
    tables, columns, constraints, indexes, policies, sequences,
    historyTables: tables.filter(table => /(^_|version|history|publication|release)/i.test(table.name)).map(table => ({ name: table.name, count: table.count, sha256: table.sha256 })) }
}

export async function verifyArchive(options) {
  if (options.legacyAuthSupport && options.label !== 'legacy') throw new Error('Legacy support is only allowed for the legacy label')
  await privateFile(options.archive)
  if (options.expected) await privateFile(options.expected)
  const handle = await open(options.archive, 'r')
  try { const header = Buffer.alloc(5); await handle.read(header, 0, 5, 0); if (header.toString() !== 'PGDMP') throw new Error('A custom-format pg_dump archive is required') } finally { await handle.close() }
  const archiveSha256 = await digest(options.archive)
  const listing = await command('pg_restore', ['--list', options.archive])
  const toc = parseTOC(listing)
  const selection = selectApplicationTOC(toc, options)
  const cluster = await startLocalCluster(options.label)
  const evidencePath = path.join(cluster.directory, 'verification.json')
  const report = { label: options.label, startedAt: new Date().toISOString(), scope: 'Local public application schema/data rehearsal; NOT a full Supabase platform restore',
    status: 'failed', archive: { path: options.archive, sha256: archiveSha256,
      sourceVersion: /^;\s+Dumped from database version: (.+)$/m.exec(listing)?.[1] ?? null,
      dumpVersion: /^;\s+Dumped by pg_dump version: (.+)$/m.exec(listing)?.[1] ?? null }, local: cluster.state,
    sourceComparison: options.expected ? 'pending' : 'NOT PERFORMED: no source snapshot manifest supplied',
    included: selection.included, omitted: selection.omitted,
    adaptations: options.legacyAuthSupport ? {
      archivedSupportEntries: selection.included.filter(isLegacyAuthSupport),
      localRolePlaceholders: ['authenticated', 'service_role'].map(name => ({ name, canLogin: false,
        superuser: false, createDb: false, createRole: false, inherit: false, replication: false, bypassRls: false, memberships: [] })),
      limitation: 'Provider authentication and role semantics are not reconstructed; inert local roles only allow unchanged policy definitions to restore.',
    } : null,
    limitations: ['Managed schemas/global objects are omitted individually above; original full archive is retained unchanged.',
      'Ownership and ACL/default privileges are not restored; roles/passwords require separate reviewed reconstruction.',
      'Vault keys, platform configuration, managed extensions and media/object bytes are not verified.',
      'Local PG18/C collation is a rehearsal environment; source database settings/collation and provider runtime behavior are not reproduced.',
      'A successful local restore/hash inventory alone does not establish equality with the live source.'] }
  try {
    await writeFile(path.join(cluster.directory, 'archive.toc'), listing, { mode: 0o600, flag: 'wx' })
    if (options.legacyAuthSupport) {
      await cluster.sql(['authenticated', 'service_role'].map(name =>
        `CREATE ROLE ${quote(name)} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;`).join('\n'))
      const roles = JSON.parse(await cluster.sql(`SELECT json_agg(json_build_object('name',rolname,'canLogin',rolcanlogin,'superuser',rolsuper,'createDb',rolcreatedb,'createRole',rolcreaterole,'inherit',rolinherit,'replication',rolreplication,'bypassRls',rolbypassrls,'memberships',(SELECT coalesce(json_agg(pg_get_userbyid(roleid)),'[]'::json) FROM pg_auth_members WHERE member=r.oid)) ORDER BY rolname) FROM pg_roles r WHERE rolname IN ('authenticated','service_role');`))
      if (!isDeepStrictEqual(roles, report.adaptations.localRolePlaceholders)) throw new Error('Local placeholder role restrictions were not preserved')
      report.adaptations.localRolePlaceholders = roles
    }
    const list = path.join(cluster.directory, 'application.toc')
    await writeFile(list, selection.included.map(entry => entry.line).join('\n') + '\n', { mode: 0o600, flag: 'wx' })
    await cluster.pg('pg_restore', ['--exit-on-error', '--single-transaction', '--no-owner', '--no-privileges', '--no-password', '--use-list', list, '--dbname', cluster.database, options.archive], { timeout: 900_000 })
    if (options.legacyAuthSupport) report.adaptations.authRoleDefinitionSha256 = createHash('sha256')
      .update(await cluster.sql("SELECT pg_get_functiondef('auth.role()'::regprocedure);")).digest('hex')
    report.inventory = await inventory(cluster)
    const expectedDataEntries = selection.included.filter(entry => entry.type === 'TABLE DATA').length
    if (report.inventory.tables.length < expectedDataEntries) throw new Error('Restored relation inventory is incomplete')
    if (options.expected) {
      const expected = JSON.parse(await readFile(options.expected, 'utf8'))
      if (expected.algorithm !== report.inventory.algorithm || !isDeepStrictEqual(expected, report.inventory)) throw new Error('Source inventory comparison failed')
      report.sourceComparison = 'MATCH: all supplied inventory fields, counts, hashes and sequence states'
    }
    if (await digest(options.archive) !== archiveSha256) throw new Error('Original archive changed during verification')
    report.status = 'passed-public-application-restore'
    return { evidencePath, report }
  } catch (error) {
    report.error = error.message
    error.evidencePath = evidencePath
    throw error
  } finally {
    try { await cluster.stop(); report.clusterStopped = true } catch (error) { report.clusterStopped = false; report.stopError = error.message; report.status = 'failed'; throw error }
    finally { report.finishedAt = new Date().toISOString(); await writeFile(evidencePath, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 }) }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.umask(0o077)
    const result = await verifyArchive(parseArgs(process.argv.slice(2)))
    console.log(JSON.stringify({ status: result.report.status, evidencePath: result.evidencePath,
      tables: result.report.inventory.tables.length, rows: result.report.inventory.tables.reduce((n, t) => n + t.count, 0),
      omitted: result.report.omitted.length, sourceComparison: result.report.sourceComparison }))
  } catch (error) {
    console.error(JSON.stringify({ status: 'failed', error: error.message, ...(error.evidencePath ? { evidencePath: error.evidencePath } : {}) }))
    process.exitCode = 1
  }
}
