#!/usr/bin/env python3
"""Read-only PostgreSQL exports streamed into age; never stage plaintext on disk."""
import argparse
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import stat
import subprocess
import sys
import time
import uuid
from zoneinfo import ZoneInfo


class BackupError(Exception):
    """Only fixed, credential-free codes reach logs/status."""


PREFLIGHT_SQL = """
SELECT json_build_object(
 'server_version_num', current_setting('server_version_num')::int,
 'current_user', current_user, 'database', current_database(),
 'read_only', current_setting('transaction_read_only'),
 'backend_ssl', COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()), false),
 'flags', (SELECT json_build_object('superuser',rolsuper,'create_role',rolcreaterole,
   'create_db',rolcreatedb,'replication',rolreplication,'bypass_rls',rolbypassrls,
   'can_login',rolcanlogin) FROM pg_roles WHERE rolname=current_user),
 'read_all_data', pg_has_role(current_user,'pg_read_all_data','USAGE'),
 'dangerous_memberships', (SELECT COALESCE(json_agg(rolname),'[]'::json)
   FROM pg_roles WHERE rolname<>current_user AND pg_has_role(current_user,oid,'MEMBER')
   AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolname IN
   ('pg_write_all_data','pg_read_server_files','pg_write_server_files','pg_execute_server_program'))),
 'large_objects', (SELECT count(*) FROM pg_largeobject_metadata),
 'roles', (SELECT COALESCE(json_agg(json_build_object('name',rolname,'superuser',rolsuper,
   'inherit',rolinherit,'create_role',rolcreaterole,'create_db',rolcreatedb,
   'can_login',rolcanlogin,'replication',rolreplication,'bypass_rls',rolbypassrls,
   'connection_limit',rolconnlimit,'valid_until',rolvaliduntil,'settings',rolconfig)
   ORDER BY rolname),'[]'::json) FROM pg_roles),
 'memberships', (SELECT COALESCE(json_agg(json_build_object(
   'role',pg_get_userbyid(roleid),'member',pg_get_userbyid(member),
   'grantor',pg_get_userbyid(grantor),'admin_option',admin_option,
   'inherit_option',inherit_option,'set_option',set_option)),'[]'::json)
   FROM pg_auth_members)
);
"""
SAFE_NAME = re.compile(r"[a-z][a-z0-9_-]{0,47}\Z")
BUNDLE_NAME = re.compile(r"\d{4}-\d{2}-\d{2}T\d{6}\+0700-[a-f0-9]{8}\Z")


def checked_path(value, *, private=False, directory=False, executable=False):
    if not isinstance(value, str) or not Path(value).is_absolute():
        raise BackupError("unsafe_path")
    path = Path(value)
    if ".." in path.parts or any(p.is_symlink() for p in [path, *path.parents]):
        raise BackupError("unsafe_path")
    info = path.stat()
    if (directory and not stat.S_ISDIR(info.st_mode)) or (not directory and not stat.S_ISREG(info.st_mode)):
        raise BackupError("unsafe_path")
    if info.st_uid not in (0, os.getuid()) or info.st_mode & (0o077 if private else 0o022):
        raise BackupError("unsafe_permissions")
    if executable and not os.access(path, os.X_OK):
        raise BackupError("unsafe_executable")
    return path


def load_config(filename):
    path = checked_path(filename, private=True)
    config = json.loads(path.read_text())
    if set(config) - {"backup_dir", "age_recipient", "retain_bundles", "timeout_seconds", "sources", "binaries"}:
        raise BackupError("unknown_config_key")
    if not re.fullmatch(r"age1[023456789acdefghjklmnpqrstuvwxyz]{58}", config["age_recipient"]):
        raise BackupError("invalid_public_recipient")
    config.setdefault("retain_bundles", 30)
    config.setdefault("timeout_seconds", 3600)
    if type(config["retain_bundles"]) is not int or not 1 <= config["retain_bundles"] <= 365:
        raise BackupError("invalid_retention")
    if type(config["timeout_seconds"]) is not int or not 1 <= config["timeout_seconds"] <= 7200:
        raise BackupError("invalid_timeout")
    if set(config["binaries"]) != {"pg_dump", "psql", "age"}:
        raise BackupError("invalid_binaries")
    for value in config["binaries"].values():
        checked_path(value, executable=True)
    sources = config["sources"]
    if len(sources) != 2 or len({s["name"] for s in sources}) != 2:
        raise BackupError("two_distinct_sources_required")
    for source in sources:
        if set(source) != {"name", "expected_project_ref", "host", "port", "database", "user", "password_file", "ca_file"}:
            raise BackupError("invalid_source_keys")
        ref, host, user = source["expected_project_ref"], source["host"], source["user"]
        if not SAFE_NAME.fullmatch(source["name"]) or not re.fullmatch(r"[a-z]{20}", ref):
            raise BackupError("invalid_source_identity")
        pooler = re.fullmatch(r"aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com", host)
        if source["port"] != 5432 or not (host == f"db.{ref}.supabase.co" or pooler):
            raise BackupError("source_host_mismatch")
        role = user.removesuffix("." + ref) if pooler else user
        if pooler and user != role + "." + ref:
            raise BackupError("source_user_mismatch")
        if not SAFE_NAME.fullmatch(role) or any(word in role for word in ("postgres", "admin", "supabase", "root", "owner")):
            raise BackupError("administrator_credentials_refused")
        if not SAFE_NAME.fullmatch(source["database"]):
            raise BackupError("invalid_database")
        checked_path(source["password_file"], private=True)
        checked_path(source["ca_file"])
    if len({s["expected_project_ref"] for s in sources}) != 2:
        raise BackupError("two_distinct_projects_required")
    return config


def pg_environment(source):
    # Start from an allowlist: inherited libpq/service/host/SSL options cannot override config.
    password = checked_path(source["password_file"], private=True).read_text().removesuffix("\n")
    if not password or "\n" in password or "\x00" in password or len(password) > 4096:
        raise BackupError("invalid_password_file")
    return {"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8", "HOME": "/nonexistent",
        "PGHOST": source["host"], "PGPORT": str(source["port"]),
        "PGDATABASE": source["database"], "PGUSER": source["user"], "PGPASSWORD": password,
        "PGSSLMODE": "verify-full", "PGSSLROOTCERT": source["ca_file"],
        "PGSSLMINPROTOCOLVERSION": "TLSv1.2", "PGGSSENCMODE": "disable",
        "PGCONNECT_TIMEOUT": "30", "PGAPPNAME": "roomchang-encrypted-backup",
        "PGSERVICEFILE": "/dev/null", "PGPASSFILE": "/dev/null",
        "PGOPTIONS": "-c default_transaction_read_only=on -c statement_timeout=0"}


def preflight(config, source, env):
    binary = config["binaries"]
    version = subprocess.run([binary["pg_dump"], "--version"], env={"PATH":"/usr/bin:/bin", "LANG":"C"},
        check=False, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30)
    match = re.search(rb"PostgreSQL\)?\s+(\d+)", version.stdout)
    if version.returncode or not match:
        raise BackupError("client_version_failed")
    if env.get("PGSSLMODE") != "verify-full" or env.get("PGSSLROOTCERT") != source["ca_file"] or \
       env.get("PGSSLMINPROTOCOLVERSION") != "TLSv1.2":
        raise BackupError("tls_configuration_failed")
    # Supavisor's server-side pg_stat_ssl describes its backend leg. Check the
    # actual libpq client leg under the same verified TLS environment as pg_dump.
    connection = subprocess.run([binary["psql"], "--no-psqlrc", "--no-password",
        "--set=ON_ERROR_STOP=1", "--command", "\\conninfo"], env=env, check=False,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=60)
    tls = re.search(rb"(?:^|\n)SSL connection \(protocol: (TLSv1\.[23]), cipher: ([A-Za-z0-9_-]+),", connection.stdout)
    if connection.returncode or not tls:
        raise BackupError("client_tls_failed")
    result = subprocess.run([binary["psql"], "--no-psqlrc", "--no-password", "--tuples-only",
        "--no-align", "--set=ON_ERROR_STOP=1", "--command", PREFLIGHT_SQL],
        env=env, check=False, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=60)
    if result.returncode:
        raise BackupError("preflight_query_failed")
    meta = json.loads(result.stdout)
    meta["client_tls"] = {"protocol":tls[1].decode("ascii"), "cipher":tls[2].decode("ascii")}
    flags = meta["flags"]
    expected_user = source["user"].split(".")[0]
    if meta["current_user"] != expected_user or meta["database"] != source["database"]:
        raise BackupError("authenticated_identity_mismatch")
    if meta["read_only"] != "on":
        raise BackupError("read_only_failed")
    if any(flags.get(k) is not False for k in ("superuser", "create_role", "create_db", "replication")) or \
       any(flags.get(k) is not True for k in ("bypass_rls", "can_login")) or \
       meta["read_all_data"] is not True or meta["dangerous_memberships"]:
        raise BackupError("unsafe_or_incomplete_backup_role")
    if int(match[1]) < int(meta["server_version_num"]) // 10000:
        raise BackupError("client_older_than_server")
    if meta["large_objects"] != 0:
        raise BackupError("unsupported_large_objects")
    return meta


def stop_process(process):
    if process is not None and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def encrypt(config, destination, *, dump_env=None, metadata=None):
    dump = age = None
    try:
        with destination.open("xb") as output:
            if dump_env is not None:
                dump = subprocess.Popen([config["binaries"]["pg_dump"], "--format=custom",
                    "--compress=6", "--large-objects", "--no-password", "--lock-wait-timeout=60000"],
                    env=dump_env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            age = subprocess.Popen([config["binaries"]["age"], "--encrypt", "--recipient", config["age_recipient"]],
                stdin=dump.stdout if dump else subprocess.PIPE, stdout=output, stderr=subprocess.DEVNULL,
                env={"PATH":"/usr/bin:/bin", "LANG":"C", "HOME":"/nonexistent"})
            if dump:
                dump.stdout.close()
            else:
                # Role metadata is small and stays only in memory until encrypted.
                age.communicate(json.dumps(metadata, sort_keys=True).encode(), timeout=config["timeout_seconds"])
            deadline = time.monotonic() + config["timeout_seconds"]
            while True:
                codes = [p.poll() for p in (dump, age) if p is not None]
                if any(code not in (None, 0) for code in codes):
                    raise BackupError("dump_or_encryption_failed")
                if all(code == 0 for code in codes):
                    break
                if time.monotonic() >= deadline:
                    raise BackupError("pipeline_timeout")
                time.sleep(0.05)
            output.flush()
            os.fsync(output.fileno())
        with destination.open("rb") as archive:
            if archive.read(22) != b"age-encryption.org/v1\n":
                raise BackupError("invalid_ciphertext")
    finally:
        stop_process(age)
        stop_process(dump)


def fsync_directory(directory):
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def atomic_json(path, value):
    temporary = path.with_name("." + path.name + "-" + uuid.uuid4().hex)
    try:
        with temporary.open("x") as output:
            json.dump(value, output, sort_keys=True, indent=2)
            output.write("\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
        fsync_directory(path.parent)
    finally:
        temporary.unlink(missing_ok=True)


def prune(directory, keep):
    complete = []
    for path in directory.iterdir():
        if not BUNDLE_NAME.fullmatch(path.name) or path.is_symlink() or not path.is_dir():
            continue
        try:
            manifest = checked_path(str(path / "manifest.json"), private=True)
            if json.loads(manifest.read_text()).get("status") == "complete":
                complete.append(path)
        except (OSError, ValueError, BackupError):
            continue
    for old in sorted(complete, reverse=True)[keep:]:
        shutil.rmtree(old)


def run(config):
    directory = Path(config["backup_dir"])
    if not directory.is_absolute() or ".." in directory.parts or any(p.is_symlink() for p in [directory, *directory.parents]):
        raise BackupError("unsafe_path")
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    checked_path(str(directory), private=True, directory=True)
    lock_fd = os.open(directory / ".backup.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(lock_fd, "w") as lock:
        checked_path(str(directory / ".backup.lock"), private=True)
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise BackupError("already_running")
        started = datetime.now(timezone.utc).isoformat()
        bundle_id = datetime.now(ZoneInfo("Asia/Phnom_Penh")).strftime("%Y-%m-%dT%H%M%S%z") + "-" + uuid.uuid4().hex[:8]
        pending = directory / (".incomplete-" + bundle_id)
        pending.mkdir(mode=0o700)
        manifest = {"format":1, "status":"complete", "bundle":bundle_id, "started_at":started,
            "timezone":"Asia/Phnom_Penh", "sources":[], "files":[]}
        try:
            # Check both projects before starting either dump.
            prepared = []
            for source in config["sources"]:
                env = pg_environment(source)
                prepared.append((source, env, preflight(config, source, env)))
            for source, env, meta in prepared:
                name = source["name"]
                encrypt(config, pending / (name + ".dump.age"), dump_env=env)
                encrypt(config, pending / (name + ".roles.json.age"), metadata={
                    "roles":meta["roles"], "memberships":meta["memberships"],
                    "note":"Password hashes are intentionally excluded. Review before reconstructing roles."})
                manifest["sources"].append({"name":name, "project_ref":source["expected_project_ref"],
                    "server_version_num":meta["server_version_num"], "large_objects":meta["large_objects"],
                    "large_object_policy":"zero_only", "backend_ssl":meta["backend_ssl"],
                    "client_tls":meta["client_tls"]})
            for path in sorted(pending.iterdir()):
                digest = hashlib.sha256()
                with path.open("rb") as archive:
                    for chunk in iter(lambda: archive.read(1024*1024), b""):
                        digest.update(chunk)
                manifest["files"].append({"name":path.name,"bytes":path.stat().st_size,"sha256":digest.hexdigest()})
            manifest["finished_at"] = datetime.now(timezone.utc).isoformat()
            atomic_json(pending / "manifest.json", manifest)
            with (pending / "SHA256SUMS").open("x") as sums:
                for entry in manifest["files"]:
                    sums.write(entry["sha256"] + "  " + entry["name"] + "\n")
                sums.flush()
                os.fsync(sums.fileno())
            fsync_directory(pending)
            os.rename(pending, directory / bundle_id)
            fsync_directory(directory)
            atomic_json(directory / "latest-status.json", {"status":"complete", "bundle":bundle_id,
                "started_at":started,"finished_at":manifest["finished_at"]})
        except BaseException as error:
            shutil.rmtree(pending, ignore_errors=True)
            code = str(error) if isinstance(error, BackupError) else "backup_failed"
            atomic_json(directory / "latest-status.json", {"status":"failed", "code":code,
                "started_at":started,"finished_at":datetime.now(timezone.utc).isoformat()})
            raise BackupError(code) from None
        # No retention occurs on any preceding failure. A cleanup error does not invalidate a completed bundle.
        try:
            prune(directory, config["retain_bundles"])
        except OSError:
            print("backup_complete_retention_failed", file=sys.stderr)
        print(json.dumps({"status":"complete","bundle":bundle_id}))


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", required=True)
    args = parser.parse_args()
    def interrupted(_signum, _frame):
        raise BackupError("interrupted")
    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)
    try:
        run(load_config(args.config))
        return 0
    except BackupError as error:
        print(str(error), file=sys.stderr)
        return 2 if str(error) == "already_running" else 1
    except Exception:
        # Neither Python tracebacks nor raw client messages may disclose credentials/configuration.
        print("backup_configuration_or_io_failed", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
