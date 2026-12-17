"""Run the real runner with harmless executable fixtures, never database connections."""
import base64
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest


RUNNER = Path(__file__).resolve().parents[1] / "backup.py"
PG_TEST_BIN = Path(os.environ.get("ROOMCHANG_TEST_PG_BIN", "/opt/homebrew/opt/postgresql@18/bin"))
FIXTURE = r'''
import base64, json, os, pathlib, sys, time
root = pathlib.Path(__file__).parent
kind = pathlib.Path(sys.argv[0]).name
mode = json.loads((root / "mode.json").read_text())
with (root / "calls.jsonl").open("a") as f:
    f.write(json.dumps({"kind":kind,"pid":os.getpid(),"args":sys.argv[1:],"env":{k:v for k,v in os.environ.items() if k.startswith("PG")}})+"\n")
if "--version" in sys.argv:
    print("pg_dump (PostgreSQL) " + mode.get("client", "17.6")); sys.exit(0)
if kind == "psql":
    query = sys.argv[sys.argv.index("--command") + 1]
    if query == r"\conninfo":
        if mode.get("conninfo_fail"):
            print(os.environ["PGPASSWORD"],file=sys.stderr); sys.exit(6)
        print('You are connected to database "postgres" as user "roomchang_backup".')
        if mode.get("conninfo_ssl",True):
            print("SSL connection (protocol: " + mode.get("tls_protocol","TLSv1.3") + ", cipher: TLS_AES_256_GCM_SHA384, compression: off)")
        sys.exit(0)
    if mode.get("preflight_fail"):
        print("postgresql://admin:fixture-secret@host " + os.environ["PGPASSWORD"], file=sys.stderr); sys.exit(3)
    flags = dict(superuser=False, create_role=False, create_db=False, replication=False, bypass_rls=True, can_login=True)
    flags.update(mode.get("flags", {}))
    # Model the database's selected JSON fields, so missing source columns cannot
    # be hidden by a fixture that always returns richer metadata than the query.
    memberships = [{k:v for k,v in row.items() if "'"+k+"'" in query}
        for row in mode.get("memberships", [])]
    print(json.dumps(dict(server_version_num=mode.get("server",170006), current_user=mode.get("current_user","roomchang_backup"),
        database="postgres", read_only="on", backend_ssl=mode.get("backend_ssl",True), flags=flags,
        read_all_data=True, dangerous_memberships=mode.get("dangerous_memberships",[]),
        large_objects=mode.get("large_objects",0),
        roles=[{"name":"postgres","superuser":True}], memberships=memberships)))
elif kind == "pg_dump":
    if mode.get("sleep"): time.sleep(mode["sleep"])
    sys.stdout.buffer.write(b"PGDMP-harmless-full-records-and-version-history-" + os.environ["PGHOST"].encode())
    sys.stdout.buffer.flush()
    if mode.get("dump_fail") or mode.get("fail_host")==os.environ["PGHOST"]:
        print(os.environ["PGPASSWORD"],file=sys.stderr); sys.exit(4)
elif kind == "age":
    if mode.get("age_fail"):
        print("fixture-secret",file=sys.stderr); sys.exit(5)
    data = sys.stdin.buffer.read()
    sys.stdout.buffer.write(b"age-encryption.org/v1\nFIXTURE-NOT-CRYPTO\n" + base64.b64encode(data))
'''


class BackupTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name).resolve()
        self.bin = self.root / "bin"
        self.bin.mkdir()
        for name in ("pg_dump", "psql", "age"):
            p = self.bin / name
            p.write_text("#!" + sys.executable + "\n" + FIXTURE)
            p.chmod(0o700)
        self.mode({})
        self.password = self.root / "password"
        self.password.write_text("fixture-secret\n")
        self.password.chmod(0o600)
        self.ca = self.root / "ca.crt"
        self.ca.write_text("fixture trust root")
        self.ca.chmod(0o644)
        self.destination = self.root / "backups"
        self.config = dict(backup_dir=str(self.destination), age_recipient="age1" + "q"*58,
            retain_bundles=30, timeout_seconds=10,
            binaries={k:str(self.bin / k) for k in ("pg_dump","psql","age")},
            sources=[dict(name=n, expected_project_ref=r, host=f"db.{r}.supabase.co", port=5432,
                database="postgres", user="roomchang_backup", password_file=str(self.password), ca_file=str(self.ca))
                for n,r in (("cms","a"*20),("website","b"*20))])
        self.config_file = self.root / "config.json"

    def tearDown(self):
        self.tmp.cleanup()

    def mode(self, value):
        (self.bin / "mode.json").write_text(json.dumps(value))

    def write_config(self):
        self.config_file.write_text(json.dumps(self.config))
        self.config_file.chmod(0o600)

    def run_backup(self, env=None):
        self.write_config()
        return subprocess.run([sys.executable,str(RUNNER),"--config",str(self.config_file)],
            capture_output=True,text=True,env=env,timeout=20)

    def bundles(self):
        return sorted(self.destination.glob("20*"))

    def test_success_is_atomic_private_complete_and_encrypted(self):
        result = self.run_backup()
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertEqual(len(self.bundles()),1)
        bundle = self.bundles()[0]
        manifest = json.loads((bundle / "manifest.json").read_text())
        self.assertEqual(manifest["status"],"complete")
        self.assertEqual([x["name"] for x in manifest["sources"]],["cms","website"])
        self.assertTrue(all(x["large_object_policy"]=="zero_only" for x in manifest["sources"]))
        self.assertEqual(len(manifest["files"]),4)
        self.assertEqual(bundle.stat().st_mode & 0o777,0o700)
        for entry in manifest["files"]:
            p = bundle / entry["name"]
            self.assertEqual(p.stat().st_mode & 0o777,0o600)
            self.assertEqual(hashlib.sha256(p.read_bytes()).hexdigest(),entry["sha256"])
            self.assertTrue(p.read_bytes().startswith(b"age-encryption.org/v1\n"))
            self.assertNotIn(b"full-records",p.read_bytes())
        calls = [json.loads(x) for x in (self.bin / "calls.jsonl").read_text().splitlines()]
        dumps = [x for x in calls if x["kind"]=="pg_dump" and "--version" not in x["args"]]
        self.assertEqual([x["env"]["PGHOST"] for x in dumps],[s["host"] for s in self.config["sources"]])
        for call in dumps:
            self.assertIn("--format=custom",call["args"])
            self.assertIn("--large-objects",call["args"])
            self.assertNotIn("--enable-row-security",call["args"])
            self.assertNotIn("fixture-secret"," ".join(call["args"]))
            self.assertEqual(call["env"]["PGSSLMODE"],"verify-full")
            self.assertIn("default_transaction_read_only=on",call["env"]["PGOPTIONS"])
        roles = base64.b64decode((bundle / "cms.roles.json.age").read_bytes().split(b"\n",2)[2])
        self.assertEqual(json.loads(roles)["roles"],[{"name":"postgres","superuser":True}])
        self.assertNotIn(b"rolpassword",roles)
        self.assertFalse(list(self.destination.glob(".incomplete-*")))

    def test_failures_never_publish_or_prune_and_never_print_secrets(self):
        self.assertEqual(self.run_backup().returncode,0)
        before = {p.name:(p / "manifest.json").read_bytes() for p in self.bundles()}
        for failure in ("dump_fail","age_fail","preflight_fail"):
            with self.subTest(failure=failure):
                self.mode({failure:True})
                result = self.run_backup()
                self.assertNotEqual(result.returncode,0)
                self.assertEqual({p.name:(p / "manifest.json").read_bytes() for p in self.bundles()},before)
                self.assertFalse(list(self.destination.glob(".incomplete-*")))
                status = (self.destination / "latest-status.json").read_text()
                self.assertEqual(json.loads(status)["status"],"failed")
                self.assertNotIn("fixture-secret",result.stdout+result.stderr+status)
                self.assertNotIn("postgresql://",result.stdout+result.stderr+status)

    def test_refuses_connection_overrides_admins_and_unsafe_paths(self):
        cases = [("host","db.wrong.supabase.co"),("host","127.0.0.1"),("port",6543),
                 ("user","postgres"),("user","postgres."+"a"*20),("database","postgres host=evil")]
        for key,value in cases:
            with self.subTest(key=key,value=value):
                old=self.config["sources"][0][key]
                self.config["sources"][0][key]=value
                self.assertNotEqual(self.run_backup().returncode,0)
                self.config["sources"][0][key]=old
        target=self.root / "unsafe"
        target.mkdir(mode=0o777)
        target.chmod(0o777)
        self.config["backup_dir"]=str(target)
        self.assertNotEqual(self.run_backup().returncode,0)
        self.config["backup_dir"]=str(self.root / "link")
        (self.root / "link").symlink_to(target, target_is_directory=True)
        self.assertNotEqual(self.run_backup().returncode,0)
        self.assertFalse(list(target.iterdir()))

    def test_ignores_inherited_libpq_connection_environment(self):
        env = dict(os.environ,PGHOST="evil",PGHOSTADDR="127.0.0.1",PGSERVICE="admin",PGOPTIONS="-c default_transaction_read_only=off",PGPASSWORD="wrong")
        result = self.run_backup(env)
        self.assertEqual(result.returncode,0,result.stderr)
        calls = [json.loads(x) for x in (self.bin / "calls.jsonl").read_text().splitlines()]
        for call in (c for c in calls if c["kind"]=="psql"):
            self.assertNotIn("PGHOSTADDR",call["env"])
            self.assertNotIn("PGSERVICE",call["env"])
            self.assertEqual(call["env"]["PGPASSWORD"],"fixture-secret")

    def test_preflight_rejects_unsafe_or_incomplete_sources_before_dump(self):
        for mode in ({"flags":{"superuser":True}}, {"flags":{"create_role":True}},
                     {"flags":{"bypass_rls":False}}, {"conninfo_ssl":False}, {"server":180000},
                     {"current_user":"postgres"}, {"large_objects":1},
                     {"dangerous_memberships":["pg_write_all_data"]}):
            with self.subTest(mode=mode):
                (self.bin / "calls.jsonl").unlink(missing_ok=True)
                self.mode(mode)
                self.assertNotEqual(self.run_backup().returncode,0)
                call_file = self.bin / "calls.jsonl"
                calls = [json.loads(x) for x in call_file.read_text().splitlines()] if call_file.exists() else []
                self.assertTrue([x for x in calls if x["kind"]=="psql"])
                self.assertFalse([x for x in calls if x["kind"]=="pg_dump" and "--version" not in x["args"]])

    def test_large_objects_fail_closed_with_explicit_coverage_limit(self):
        self.mode({"large_objects":1})
        result=self.run_backup()
        self.assertNotEqual(result.returncode,0)
        status=json.loads((self.destination / "latest-status.json").read_text())
        self.assertEqual(status["code"],"unsupported_large_objects")
        self.assertFalse(self.bundles())

    def test_verified_client_tls_supports_unencrypted_pooler_backend_leg(self):
        self.mode({"backend_ssl":False})
        for source in self.config["sources"]:
            source["host"]="aws-0-ap-southeast-1.pooler.supabase.com"
            source["user"]="roomchang_backup."+source["expected_project_ref"]
        result=self.run_backup()
        self.assertEqual(result.returncode,0,result.stderr)
        manifest=json.loads((self.bundles()[0] / "manifest.json").read_text())
        for source in manifest["sources"]:
            self.assertIs(source["backend_ssl"],False)
            self.assertEqual(source["client_tls"],{"protocol":"TLSv1.3","cipher":"TLS_AES_256_GCM_SHA384"})
        calls=[json.loads(x) for x in (self.bin / "calls.jsonl").read_text().splitlines()]
        self.assertEqual(len([x for x in calls if x["kind"]=="psql" and r"\conninfo" in x["args"]]),2)
        for call in (x for x in calls if x["kind"]=="psql"):
            self.assertEqual(call["env"]["PGSSLMODE"],"verify-full")
            self.assertEqual(call["env"]["PGSSLROOTCERT"],str(self.ca))

    def test_client_tls_proof_failure_rejects_dump_even_when_backend_ssl_is_true(self):
        for mode in ({"conninfo_ssl":False},{"conninfo_fail":True},{"tls_protocol":"TLSv1.1"}):
            with self.subTest(mode=mode):
                self.mode(mode)
                (self.bin / "calls.jsonl").unlink(missing_ok=True)
                result=self.run_backup()
                self.assertNotEqual(result.returncode,0)
                status=json.loads((self.destination / "latest-status.json").read_text())
                self.assertEqual(status["code"],"client_tls_failed")
                self.assertNotIn("fixture-secret",result.stdout+result.stderr)
                calls=[json.loads(x) for x in (self.bin / "calls.jsonl").read_text().splitlines()]
                self.assertFalse([x for x in calls if x["kind"]=="pg_dump" and "--version" not in x["args"]])

    def test_concurrent_run_cannot_change_active_run_or_status(self):
        self.mode({"sleep":0.7})
        self.write_config()
        command=[sys.executable,str(RUNNER),"--config",str(self.config_file)]
        first=subprocess.Popen(command,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        try:
            deadline=time.monotonic()+5
            while not (self.destination / ".backup.lock").exists() and time.monotonic()<deadline:
                time.sleep(0.02)
            second=subprocess.run(command,capture_output=True,text=True,timeout=5)
            self.assertEqual(second.returncode,2,second.stderr)
            out,err=first.communicate(timeout=10)
            self.assertEqual(first.returncode,0,err)
            self.assertEqual(len(self.bundles()),1)
            self.assertEqual(json.loads((self.destination / "latest-status.json").read_text())["status"],"complete")
        finally:
            if first.poll() is None: first.kill(); first.communicate()

    def test_retains_30_complete_bundles_only_after_success(self):
        self.destination.mkdir(mode=0o700)
        for i in range(31):
            p=self.destination / f"2026-10-{i+1:02d}T030000+0700-deadbeef"
            p.mkdir(mode=0o700)
            manifest=p / "manifest.json"
            manifest.write_text(json.dumps({"status":"complete"}))
            manifest.chmod(0o600)
        unknown=self.destination / "unrelated-directory"
        unknown.mkdir()
        self.mode({"dump_fail":True})
        self.assertNotEqual(self.run_backup().returncode,0)
        self.assertEqual(len(self.bundles()),31)
        self.mode({})
        self.assertEqual(self.run_backup().returncode,0)
        self.assertEqual(len(self.bundles()),30)
        self.assertTrue(unknown.exists())

    def test_second_source_failure_discards_first_source_ciphertext(self):
        self.mode({"fail_host":self.config["sources"][1]["host"]})
        result=self.run_backup()
        self.assertNotEqual(result.returncode,0)
        self.assertFalse(self.bundles())
        self.assertFalse(list(self.destination.glob(".incomplete-*")))
        calls=[json.loads(x) for x in (self.bin / "calls.jsonl").read_text().splitlines()]
        self.assertEqual(len([c for c in calls if c["kind"]=="age"]),3)

    def test_timeout_stops_pipeline_children_and_does_not_publish(self):
        self.mode({"sleep":5})
        self.config["timeout_seconds"]=1
        started=time.monotonic()
        result=self.run_backup()
        self.assertNotEqual(result.returncode,0)
        self.assertLess(time.monotonic()-started,4)
        self.assertFalse(self.bundles())
        self.assertFalse(list(self.destination.glob(".incomplete-*")))
        calls=[json.loads(x) for x in (self.bin / "calls.jsonl").read_text().splitlines()]
        for child in (c for c in calls if c["kind"] in ("pg_dump","age")):
            with self.assertRaises(ProcessLookupError): os.kill(child["pid"],0)

    def test_session_pooler_binds_user_suffix_to_expected_project(self):
        for source in self.config["sources"]:
            source["host"]="aws-0-ap-southeast-1.pooler.supabase.com"
            source["user"]="roomchang_backup."+source["expected_project_ref"]
        result=self.run_backup()
        self.assertEqual(result.returncode,0,result.stderr)
        self.config["sources"][0]["user"]="roomchang_backup."+"c"*20
        self.assertNotEqual(self.run_backup().returncode,0)

    def test_private_credentials_and_strict_config_required(self):
        self.password.chmod(0o644)
        self.assertNotEqual(self.run_backup().returncode,0)
        self.password.chmod(0o600)
        self.config["PGHOSTADDR"]="127.0.0.1"
        self.assertNotEqual(self.run_backup().returncode,0)

    def test_membership_privilege_options_survive_encrypted_export(self):
        memberships=[
            {"role":"read_group", "member":"reader_a", "grantor":"postgres",
             "admin_option":False, "inherit_option":True, "set_option":False},
            {"role":"read_group", "member":"reader_b", "grantor":"postgres",
             "admin_option":True, "inherit_option":False, "set_option":True}]
        self.mode({"memberships":memberships})
        result=self.run_backup()
        self.assertEqual(result.returncode,0,result.stderr)
        for source in ("cms","website"):
            encrypted=(self.bundles()[0] / (source+".roles.json.age")).read_bytes()
            metadata=json.loads(base64.b64decode(encrypted.split(b"\n",2)[2]))
            self.assertEqual(metadata["memberships"],memberships)

    def test_termination_stops_children_and_records_sanitized_failure(self):
        self.mode({"sleep":10})
        self.write_config()
        process=subprocess.Popen([sys.executable,str(RUNNER),"--config",str(self.config_file)],
            stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        try:
            calls=[]
            deadline=time.monotonic()+5
            while time.monotonic()<deadline:
                log=self.bin / "calls.jsonl"
                calls=[json.loads(x) for x in log.read_text().splitlines()] if log.exists() else []
                if any(c["kind"]=="pg_dump" and "--version" not in c["args"] for c in calls): break
                time.sleep(0.02)
            self.assertTrue(any(c["kind"]=="pg_dump" and "--version" not in c["args"] for c in calls))
            process.terminate()
            out,err=process.communicate(timeout=5)
            self.assertEqual(process.returncode,1,err)
            status=json.loads((self.destination / "latest-status.json").read_text())
            self.assertEqual(status["code"],"interrupted")
            self.assertNotIn("fixture-secret",out+err)
            self.assertFalse(self.bundles())
            self.assertFalse(list(self.destination.glob(".incomplete-*")))
        finally:
            if process.poll() is None: process.kill(); process.communicate()


@unittest.skipUnless((PG_TEST_BIN / "postgres").exists() and os.geteuid()!=0,
                     "Set ROOMCHANG_TEST_PG_BIN to PostgreSQL17+ binaries; initdb needs a non-root user")
class NativePreflightSQLTest(unittest.TestCase):
    """Compile and execute the exact production SQL against a private real server."""
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory(prefix="rcpg-",dir=Path("/tmp").resolve())
        cls.root=Path(cls.tmp.name)
        cls.socket=cls.root / "socket"
        cls.socket.mkdir(mode=0o700)
        cls.env={"PATH":"/usr/bin:/bin","LANG":"C","HOME":str(cls.root),
                 "PGHOST":str(cls.socket),"PGUSER":"fixture_owner","PGDATABASE":"postgres"}
        initialized=subprocess.run([str(PG_TEST_BIN / "initdb"),"-D",str(cls.root / "data"),
            "--username=fixture_owner","--auth-local=trust","--auth-host=reject","--no-locale"],
            env=cls.env,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,text=True,timeout=30)
        if initialized.returncode:
            cls.tmp.cleanup()
            raise RuntimeError(initialized.stderr)
        cls.log=(cls.root / "postgres.log").open("w")
        cls.process=subprocess.Popen([str(PG_TEST_BIN / "postgres"),"-D",str(cls.root / "data"),
            "-h","","-k",str(cls.socket)],env=cls.env,stdout=cls.log,stderr=cls.log)
        deadline=time.monotonic()+15
        while time.monotonic()<deadline:
            ready=cls.query("SELECT 1")
            if ready.returncode==0: break
            time.sleep(0.05)
        else:
            cls.tearDownClass()
            raise RuntimeError("Private PostgreSQL fixture did not start")
        spec=importlib.util.spec_from_file_location("roomchang_backup",RUNNER)
        cls.runner=importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.runner)

    @classmethod
    def query(cls, sql, *, read_only=False):
        env=dict(cls.env)
        if read_only: env["PGOPTIONS"]="-c default_transaction_read_only=on"
        return subprocess.run([str(PG_TEST_BIN / "psql"),"--no-psqlrc","--no-password",
            "--tuples-only","--no-align","--set=ON_ERROR_STOP=1","--command",sql],
            env=env,capture_output=True,text=True,timeout=15)

    @classmethod
    def tearDownClass(cls):
        cls.process.terminate()
        try: cls.process.wait(timeout=10)
        except subprocess.TimeoutExpired: cls.process.kill(); cls.process.wait()
        cls.log.close()
        cls.tmp.cleanup()

    def test_exact_preflight_sql_executes_and_reports_large_object_presence(self):
        result=self.query(self.runner.PREFLIGHT_SQL,read_only=True)
        self.assertEqual(result.returncode,0,result.stderr)
        metadata=json.loads(result.stdout)
        self.assertEqual(metadata["large_objects"],0)
        self.assertNotIn("unreadable_large_objects",metadata)
        self.assertEqual(metadata["read_only"],"on")
        self.assertGreaterEqual(metadata["server_version_num"],170000)
        created=self.query("SELECT lo_create(0)")
        self.assertEqual(created.returncode,0,created.stderr)
        try:
            result=self.query(self.runner.PREFLIGHT_SQL,read_only=True)
            self.assertEqual(result.returncode,0,result.stderr)
            self.assertEqual(json.loads(result.stdout)["large_objects"],1)
        finally:
            self.query("SELECT lo_unlink("+str(int(created.stdout.strip()))+")")


if __name__ == "__main__":
    unittest.main()
