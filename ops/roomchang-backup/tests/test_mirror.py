"""Exercise the real mirror/remote read protocol with local files, never SSH hosts."""
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from zoneinfo import ZoneInfo


MIRROR=Path(__file__).resolve().parents[1] / "mirror.py"
SSH_FIXTURE=r'''
import json,pathlib,shlex,subprocess,sys,time
root=pathlib.Path(__file__).parent
mode=json.loads((root/"mode.json").read_text())
with (root/"calls.jsonl").open("a") as f: f.write(json.dumps(sys.argv[1:])+"\n")
if mode.get("network_fail"):
    print("private-connection-diagnostic",file=sys.stderr); sys.exit(5)
parts=shlex.split(sys.argv[-1])
if mode.get("sleep"): time.sleep(mode["sleep"])
if parts[3]=="list" and "listing" in mode:
    print(json.dumps(mode["listing"])); sys.exit(0)
sys.exit(subprocess.run([sys.executable,*parts[1:]]).returncode)
'''


class MirrorTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name).resolve()
        self.remote=self.root/"remote"
        self.remote.mkdir(mode=0o700)
        self.local=self.root/"local"
        self.ssh=self.root/"ssh"
        self.ssh.write_text("#!"+sys.executable+"\n"+SSH_FIXTURE)
        self.ssh.chmod(0o700)
        self.mode({})
        self.config={"ssh_target":"fixture-alias","local_dir":str(self.local),
                     "remote_dir":str(self.remote),"binaries":{"ssh":str(self.ssh)}}
        self.config_file=self.root/"mirror.json"

    def tearDown(self): self.tmp.cleanup()

    def mode(self,value): (self.root/"mode.json").write_text(json.dumps(value))

    def bundle(self, *, hours=0, suffix="abcdef01"):
        finished=datetime.now(timezone.utc)-timedelta(hours=hours)
        name=finished.astimezone(ZoneInfo("Asia/Phnom_Penh")).strftime("%Y-%m-%dT%H%M%S%z")+"-"+suffix
        directory=self.remote/name
        directory.mkdir(mode=0o700)
        files=[]
        for source in ("cms","legacy"):
            for kind in ("dump","roles.json"):
                filename=f"{source}.{kind}.age"
                data=b"age-encryption.org/v1\nfixture-encrypted-bytes-"+filename.encode()
                (directory/filename).write_bytes(data)
                files.append({"name":filename,"bytes":len(data),"sha256":hashlib.sha256(data).hexdigest()})
        manifest={"format":1,"status":"complete","bundle":name,"started_at":finished.isoformat(),
                  "finished_at":finished.isoformat(),"sources":[{"name":"cms"},{"name":"legacy"}],"files":files}
        (directory/"manifest.json").write_text(json.dumps(manifest))
        (directory/"SHA256SUMS").write_text("".join(f'{x["sha256"]}  {x["name"]}\n' for x in files))
        for path in directory.iterdir(): path.chmod(0o600)
        return directory

    def write_config(self):
        self.config_file.write_text(json.dumps(self.config))
        self.config_file.chmod(0o600)

    def run_mirror(self):
        self.write_config()
        return subprocess.run([sys.executable,str(MIRROR),"--config",str(self.config_file)],
            capture_output=True,text=True,timeout=30)

    def status(self): return json.loads((self.local/"latest-mirror-status.json").read_text())

    def test_complete_ciphertext_bundle_is_verified_atomic_and_private(self):
        remote=self.bundle()
        result=self.run_mirror()
        self.assertEqual(result.returncode,0,result.stderr)
        copied=self.local/remote.name
        self.assertEqual({p.name for p in copied.iterdir()},{p.name for p in remote.iterdir()})
        self.assertEqual(copied.stat().st_mode&0o777,0o700)
        for path in copied.iterdir():
            self.assertEqual(path.read_bytes(),(remote/path.name).read_bytes())
            self.assertEqual(path.stat().st_mode&0o777,0o600)
        self.assertEqual(self.status()["status"],"complete")
        self.assertEqual(self.status()["latest_bundle"],remote.name)
        self.assertFalse(list(self.local.glob(".incomplete-*")))
        calls=[json.loads(x) for x in (self.root/"calls.jsonl").read_text().splitlines()]
        for args in calls:
            self.assertIn("BatchMode=yes",args)
            self.assertIn("StrictHostKeyChecking=yes",args)
            self.assertIn("ConnectTimeout=15",args)
            self.assertNotIn("--delete",args)

    def test_existing_good_copy_is_not_replaced_and_old_copies_are_retained(self):
        first=self.bundle(hours=12)
        self.assertEqual(self.run_mirror().returncode,0)
        copied=self.local/first.name
        before=(copied/"cms.dump.age").stat().st_mtime_ns
        (first/"cms.dump.age").write_bytes(b"corrupted remote after immutable publication")
        second=self.bundle(suffix="abcdef02")
        self.assertEqual(self.run_mirror().returncode,0)
        self.assertEqual((copied/"cms.dump.age").stat().st_mtime_ns,before)
        self.assertTrue((self.local/second.name).exists())

    def test_corruption_and_invalid_metadata_never_publish_or_damage_good_copy(self):
        good=self.bundle(hours=1)
        self.assertEqual(self.run_mirror().returncode,0)
        good_bytes=(self.local/good.name/"cms.dump.age").read_bytes()
        bad=self.bundle(suffix="abcdef02")
        (bad/"cms.dump.age").write_bytes(b"not ciphertext")
        result=self.run_mirror()
        self.assertNotEqual(result.returncode,0)
        self.assertEqual(self.status()["status"],"failed")
        self.assertFalse((self.local/bad.name).exists())
        self.assertEqual((self.local/good.name/"cms.dump.age").read_bytes(),good_bytes)
        self.assertFalse(list(self.local.glob(".incomplete-*")))

    def test_remote_symlink_and_traversal_listings_fail_closed(self):
        good=self.bundle()
        link=self.remote/(good.name[:-8]+"abcdef02")
        link.symlink_to(good,target_is_directory=True)
        self.assertNotEqual(self.run_mirror().returncode,0)
        link.unlink()
        for listing in (["../escape"],["/absolute"],[good.name,good.name],{"unexpected":"shape"}):
            with self.subTest(listing=listing):
                self.mode({"listing":listing})
                self.assertNotEqual(self.run_mirror().returncode,0)
        self.assertFalse((self.root/"escape").exists())

    def test_remote_symlink_file_and_manifest_paths_are_rejected(self):
        bundle=self.bundle()
        archive=bundle/"cms.dump.age"
        archive.unlink()
        archive.symlink_to(self.root/"mode.json")
        self.assertNotEqual(self.run_mirror().returncode,0)
        archive.unlink()
        archive.write_bytes(b"age-encryption.org/v1\nfixture")
        manifest=json.loads((bundle/"manifest.json").read_text())
        manifest["files"][0]["name"]="../../outside.age"
        (bundle/"manifest.json").write_text(json.dumps(manifest))
        self.assertNotEqual(self.run_mirror().returncode,0)
        self.assertFalse((self.root/"outside.age").exists())

    def test_stale_empty_and_network_failures_are_sanitized(self):
        self.assertNotEqual(self.run_mirror().returncode,0)
        self.assertTrue((self.local/"latest-mirror-status.json").exists())
        self.assertEqual(self.status()["code"],"no_complete_bundles")
        remote=self.bundle(hours=37)
        self.assertNotEqual(self.run_mirror().returncode,0)
        self.assertEqual(self.status()["code"],"stale_backup")
        self.assertTrue((self.local/remote.name).exists())
        self.mode({"network_fail":True})
        result=self.run_mirror()
        self.assertNotEqual(result.returncode,0)
        self.assertNotIn("private-connection-diagnostic",result.stdout+result.stderr)
        self.assertTrue((self.local/remote.name).exists())

    def test_unsafe_alias_config_and_local_paths_are_rejected(self):
        for alias in ("host;touch /tmp/no","user@host","-F","host name"):
            self.config["ssh_target"]=alias
            self.assertNotEqual(self.run_mirror().returncode,0)
        self.config["ssh_target"]="fixture-alias"
        self.config["local_dir"]=str(self.root/"local-link")
        (self.root/"local-link").symlink_to(self.remote,target_is_directory=True)
        self.assertNotEqual(self.run_mirror().returncode,0)

    def test_hash_size_and_checksum_manifest_must_all_agree(self):
        remote=self.bundle()
        archive=remote/"cms.dump.age"
        original=archive.read_bytes()
        manifest=(remote/"manifest.json").read_text()
        sums=(remote/"SHA256SUMS").read_text()
        for failure in ("hash","size","sums"):
            with self.subTest(failure=failure):
                archive.write_bytes(original)
                (remote/"manifest.json").write_text(manifest)
                (remote/"SHA256SUMS").write_text(sums)
                if failure=="hash": archive.write_bytes(original[:-1]+b"!")
                elif failure=="size":
                    value=json.loads(manifest)
                    value["files"][0]["bytes"]+=1
                    (remote/"manifest.json").write_text(json.dumps(value))
                else: (remote/"SHA256SUMS").write_text("0"*64+sums[64:])
                self.assertNotEqual(self.run_mirror().returncode,0)
                self.assertFalse((self.local/remote.name).exists())
                self.assertFalse(list(self.local.glob(".incomplete-*")))

    def test_incomplete_remote_bundles_are_not_copied(self):
        incomplete=self.bundle(hours=2)
        manifest=json.loads((incomplete/"manifest.json").read_text())
        manifest["status"]="incomplete"
        (incomplete/"manifest.json").write_text(json.dumps(manifest))
        (self.remote/".incomplete-private-work").mkdir()
        complete=self.bundle()
        self.assertEqual(self.run_mirror().returncode,0)
        self.assertFalse((self.local/incomplete.name).exists())
        self.assertTrue((self.local/complete.name).exists())

    def test_corrupt_existing_local_copy_is_not_overwritten(self):
        remote=self.bundle()
        self.assertEqual(self.run_mirror().returncode,0)
        local=self.local/remote.name/"cms.dump.age"
        changed=local.read_bytes()[:-1]+b"!"
        local.write_bytes(changed)
        self.assertNotEqual(self.run_mirror().returncode,0)
        self.assertEqual(local.read_bytes(),changed)
        self.assertEqual(self.status()["code"],"ciphertext_checksum_mismatch")

    def test_parallel_mirror_cannot_change_active_status(self):
        self.bundle()
        self.mode({"sleep":0.15})
        self.write_config()
        command=[sys.executable,str(MIRROR),"--config",str(self.config_file)]
        first=subprocess.Popen(command,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        try:
            deadline=time.monotonic()+5
            while not (self.local/".mirror.lock").exists() and time.monotonic()<deadline: time.sleep(0.02)
            second=subprocess.run(command,capture_output=True,text=True,timeout=10)
            self.assertEqual(second.returncode,2,second.stderr)
            out,err=first.communicate(timeout=20)
            self.assertEqual(first.returncode,0,err)
            self.assertEqual(self.status()["status"],"complete")
        finally:
            if first.poll() is None: first.kill(); first.communicate()


if __name__=="__main__": unittest.main()
