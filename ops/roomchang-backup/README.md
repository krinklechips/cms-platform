# Encrypted Roomchang database backups

This standalone Python 3.9+ runner exports both configured Supabase databases sequentially. It never writes source rows or schemas. Each database gets a full consistent custom-format `pg_dump` archive (all schemas, data, ownership and grants). Preflight currently supports sources with **zero PostgreSQL large objects only**, failing closed otherwise. The two databases have separate snapshots; this is not a cross-database transaction. No schema/data filters or row-security partial-export option are used. PostgreSQL's complete-export permission checks remain enabled.

`pg_dump` stdout goes directly to `age` stdin. Only ciphertext is written to disk. Roles and memberships are read with `psql` into memory and encrypted separately; the explicit column list excludes password hashes. PostgreSQL client stderr is suppressed, and only fixed error codes reach logs or status files. No shell, URLs containing passwords, or passwords in process arguments are used. `PGPASSWORD` is passed only in the PostgreSQL child environment; the dedicated OS account and disabled core dumps matter because root/the same UID can inspect that environment.

## Private configuration

Root owns deployment, reader-role provisioning, credentials and recovery. Do not commit a populated configuration, passwords, private age identities, archives, or cloud write keys. The example contains deliberately unusable placeholders, including the age recipient; replace them privately.

- Install the root-owned code under `/opt/roomchang-backup/backup.py` and the two units in `/etc/systemd/system/`. Install PostgreSQL 17 clients (or a major version at least as new as both servers) and `age`. Use absolute, real executable paths as in the example; symlink components are refused.
- Create a dedicated `roomchang-backup` OS user/group. Keep `/etc/roomchang-backup` owner-private. Configuration and one-line password files must be owned by that user and mode `0600`; certificates may be root-owned `0644`, and must not be group/world writable. Store verified Supabase CA roots in those certificate files. Paths must be absolute, without symlinks or `..`.
- `backup_dir` is `/var/lib/roomchang-backup/bundles`, owner-private `0700`; systemd creates its private parent via `StateDirectory`. The service permits writes only within this state directory (plus systemd's isolated temporary filesystem), has no home access, caps CPU/memory, and lowers IO priority. Keep the default output path unless updating the unit's write allowance too.
- `age_recipient` is the **public** `age1…` recipient. Keep the recovery identity on the Mac, with an independently protected recovery copy. The VM needs no decryption identity.
- Each source specifies `name`, `expected_project_ref`, `host`, `port`, `database`, `user`, `password_file`, `ca_file`. Exactly two distinct projects are required. Direct hosts must be `db.<expected_project_ref>.supabase.co:5432`. IPv4 session poolers can use `aws-<number>-<region>.pooler.supabase.com:5432` with `user` equal to `<dedicated_role>.<expected_project_ref>`. Transaction poolers/port 6543, arbitrary hosts, admin-like role names, connection strings and extra config keys are refused. Pooler routing is bound to its verified Supabase TLS hostname and the project suffix; preflight also verifies the authenticated base role and database.
- Reader roles must have `LOGIN`, inherited `pg_read_all_data` and `BYPASSRLS`, with no superuser, role/database creation, replication, or dangerous role membership. The runner counts `pg_largeobject_metadata` and refuses any nonzero count with `unsupported_large_objects`; reviewed PostgreSQL 17 large-object ACL support is not implemented. Both initial sources had zero large objects. All connections enforce `verify-full`, the supplied CA, TLS 1.2+, and read-only transactions. Inherited libpq variables/service files cannot override these settings. Read-only defaults are an accident guard, not a claim that all inherited `PUBLIC` functions are harmless; audit reader privileges separately.

Run the first job as the service account after root has reviewed the private config:

```sh
sudo -u roomchang-backup /usr/bin/python3 /opt/roomchang-backup/backup.py --config /etc/roomchang-backup/config.json
```

The runner preflights both sources before exporting either. It checks client/server versions, role restrictions, effective read access, authenticated identity, TLS, read-only mode and absence of large objects. The actual client connection must report TLS 1.2 or 1.3 through `psql \conninfo`, using the same `verify-full`/trusted CA environment as every export. `pg_stat_ssl` is recorded separately as `backend_ssl`: Supavisor can terminate client TLS and report an unencrypted internal backend leg. Client TLS validation remains mandatory even when that backend flag is false. Exports requiring missing managed-schema privileges fail rather than producing a partial success. A failure code is intentionally terse; investigate privately without copying credentials into shell arguments or journals.

## Bundles and failure behavior

Complete dated directories are named `YYYY-MM-DDTHHMMSS+0700-<random>`. Files and status are `0600`, directories `0700`:

```text
cms.dump.age               website.dump.age
cms.roles.json.age         website.roles.json.age
manifest.json              SHA256SUMS
```

`manifest.json` records only project identifiers, versions, large-object counts, UTC start/end times, ciphertext lengths and SHA-256 checksums. `SHA256SUMS` covers the four encrypted files. These checksums detect corruption; the authenticated age ciphertext supplies integrity protection. Password hashes are intentionally absent from role JSON, so login secrets must be recreated separately during recovery. Role metadata requires review/reconstruction, not blind SQL execution.

The process takes a nonblocking advisory lock. Exit `2` means another job owns it; the second job leaves status untouched. Exit `1` means failure, and exit `0` means a complete new bundle. `latest-status.json` is atomically replaced with sanitized success/failure metadata. Temporary `.incomplete-*` directories are never recovery candidates. Normal failures/termination remove the active partial bundle and stop its children; power loss/SIGKILL may leave a private incomplete directory, which is ignored and may be removed manually after checking the lock.

No completed bundle is replaced. Retention runs **only after both sources, role exports, checksums and the complete bundle are durable**. The default keeps 30 successful bundles (manual extra runs count); failed runs never prune. Only correctly named directories containing a private complete manifest are eligible. Unrelated files and incomplete bundles are left alone. Retention IO failure emits `backup_complete_retention_failed`; the new backup remains valid. The lock is for a local Linux filesystem, not an NFS/distributed scheduler.

## Timer and monitoring

After verifying the first bundle and a disposable restore, root can enable the timer:

```sh
sudo systemd-analyze verify /etc/systemd/system/roomchang-backup.service /etc/systemd/system/roomchang-backup.timer
systemd-analyze calendar '*-*-* 03:00:00 Asia/Phnom_Penh'
sudo systemctl daemon-reload
sudo systemctl enable --now roomchang-backup.timer
systemctl list-timers roomchang-backup.timer
systemctl status roomchang-backup.service
journalctl -u roomchang-backup.service
```

`Persistent=true` catches a missed scheduled run after the VM returns. There is no retry loop or external failure alert integration in this job. Check the last successful bundle date as well as the service exit status; a failed newer status does not invalidate an older complete archive. Disk capacity and off-device copies need operational monitoring.

## Recovery boundaries and verification

Before use, verify a copied bundle with `sha256sum -c SHA256SUMS`. On the recovery Mac, decrypt with its private identity. An archive listing is a format check only:

```sh
age --decrypt --identity /private/path/recovery.agekey cms.dump.age | pg_restore --list
```

Root must rehearse actual schema/data recovery to private disposable databases and compare real record/history counts. Supabase-managed schemas, platform-owned roles, Vault/external encryption keys, extensions, database settings and platform configuration can need provider-specific reconstruction. Database metadata does not back up object-storage/media bytes. This runner does not copy archives to the Mac or schedule that copy; root must verify the independent encrypted recovery copy and report whether its refresh is recurring. Do not claim a dump alone proves recoverability.

Focused local tests use real harmless subprocess fixtures, including a deliberately fake age codec, with no hosted connections or credentials. They test orchestration and failure handling, not age's cryptography or provider permissions. Production uses the trusted installed age binary; deployment verification must decrypt its output and perform the isolated restore.

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s ops/roomchang-backup/tests -p test_backup.py -v
```

PostgreSQL references: [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html), [TLS validation](https://www.postgresql.org/docs/17/libpq-ssl.html), [connection environment](https://www.postgresql.org/docs/17/libpq-envars.html), [predefined roles](https://www.postgresql.org/docs/17/predefined-roles.html).

## Independent encrypted Mac mirror

`mirror.py` is a separate Python 3.9+ pull job for the Mac. It needs only the existing SSH alias and trusted host key, not source database credentials or an age private identity on the VM. SSH enforces `BatchMode=yes`, a 15-second connection timeout, `StrictHostKeyChecking=yes`, and disabled agent/X11/port forwarding. Host-key enrollment belongs to the operator; this job will not accept an unknown key.

Keep its private JSON config outside Git with mode `0600`, and keep the destination directory mode `0700`. For example:

```json
{
  "ssh_target": "backup-vm",
  "local_dir": "/Users/OWNER/Library/Application Support/RoomchangBackups",
  "remote_dir": "/var/lib/roomchang-backup",
  "binaries": { "ssh": "/usr/bin/ssh" }
}
```

`remote_dir` must contain the dated bundle folders directly. The SSH target accepts only an alias of letters/digits/underscores/dots/hyphens, with no username, shell syntax or command options. A fixed read-only Python program lists complete bundles and streams only `manifest.json`, `SHA256SUMS`, and the four encrypted files derived from the two safe source names. It opens each remote path component and file with `O_NOFOLLOW`; neither SCP nor recursive copying/extraction is used. No remote writes, database connections or VM decryption keys are needed.

```sh
/absolute/path/to/python3 /absolute/path/to/mirror.py --config /absolute/private/mirror.json
```

The mirror stages a private directory, validates the exact six filenames, complete manifest, encrypted file headers, byte lengths, all four SHA-256 values, and agreement with `SHA256SUMS`, then renames the bundle atomically. Local files are `0600`. Existing local copies are reverified and reused, never overwritten or automatically repaired. The mirror never deletes/prunes old copies and never uses `--delete`; monitor Mac disk space separately. Previously mirrored immutable bundles are not downloaded again to audit their remote copies.

`latest-mirror-status.json` is sanitized and atomically updated. Exit `0` means the latest verified available bundle is no more than 36 hours old; exit `1` means stale/no available bundle, network/read/checksum failure, unsafe metadata or another failure. Exit `2` means another mirror already holds the local lock and status is left untouched. Failures preserve earlier copies. Stale complete archives may still be copied as recovery material, but they never produce a successful freshness status. Check both status and last successful archive time; no external alerts are implemented.

Root installs the Mac LaunchAgent separately with absolute `ProgramArguments`, `RunAtLoad=true` and `StartInterval=21600` (six hours), private log paths, and this config. Recurrence depends on the Mac being available/awake and able to connect; it is not an always-on off-device service. The VM's daily timer operates independently. Initial successful mirroring does not prove future copies will occur while the Mac is unavailable.

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s ops/roomchang-backup/tests -p test_mirror.py -v
```

Tests execute the exact remote reader through a local SSH fixture and real file streams; they do not contact any external host or verify the operator's real SSH configuration.
