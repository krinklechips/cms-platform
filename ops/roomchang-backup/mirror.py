#!/usr/bin/env python3
"""Pull completed encrypted backup bundles over pinned SSH without replacing copies."""
import argparse
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shlex
import shutil
import signal
import stat
import subprocess
import sys
import uuid


class MirrorError(Exception):
    """Only fixed sanitized codes may reach status or logs."""


BUNDLE=re.compile(r"\d{4}-\d{2}-\d{2}T\d{6}\+0700-[a-f0-9]{8}\Z")
SOURCE=re.compile(r"[a-z][a-z0-9_-]{0,47}\Z")
SSH_OPTIONS=["-T","-o","BatchMode=yes","-o","ConnectTimeout=15",
             "-o","StrictHostKeyChecking=yes","-o","ForwardAgent=no",
             "-o","ForwardX11=no","-o","ClearAllForwardings=yes","-o","PermitLocalCommand=no"]

# The only remote program. It opens every path component/file with O_NOFOLLOW,
# accepts no arbitrary paths, and only lists or streams already-complete bundles.
REMOTE_READ=r'''
import json,os,re,stat,sys
action,root=sys.argv[1:3]
pattern=re.compile(r"\d{4}-\d{2}-\d{2}T\d{6}\+0700-[a-f0-9]{8}\Z")
flags=os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW
rootfd=os.open("/",flags)
for part in root.split("/"):
    if not part: continue
    if part in (".",".."): raise ValueError("unsafe_directory")
    child=os.open(part,flags,dir_fd=rootfd)
    os.close(rootfd); rootfd=child
def open_bundle(name):
    if not pattern.fullmatch(name): raise ValueError("unsafe_bundle")
    return os.open(name,flags,dir_fd=rootfd)
def open_file(directory,name):
    if not re.fullmatch(r"manifest\.json|SHA256SUMS|[a-z][a-z0-9_-]{0,47}\.(?:dump|roles\.json)\.age",name):
        raise ValueError("unsafe_file")
    fd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW,dir_fd=directory)
    if not stat.S_ISREG(os.fstat(fd).st_mode): raise ValueError("not_regular_file")
    return fd
def manifest(directory):
    with os.fdopen(open_file(directory,"manifest.json"),"rb") as file:
        raw=file.read(1048577)
    if len(raw)>1048576: raise ValueError("manifest_too_large")
    return json.loads(raw)
if action=="list":
    names=[]
    for name in sorted(os.listdir(rootfd)):
        if not pattern.fullmatch(name): continue
        directory=open_bundle(name)
        try:
            if manifest(directory).get("status")=="complete": names.append(name)
        finally: os.close(directory)
    if len(names)>1000: raise ValueError("too_many_bundles")
    print(json.dumps(names))
elif action=="read":
    directory=open_bundle(sys.argv[3])
    if manifest(directory).get("status")!="complete": raise ValueError("incomplete_bundle")
    with os.fdopen(open_file(directory,sys.argv[4]),"rb") as file:
        if sys.argv[4] in ("manifest.json","SHA256SUMS") and os.fstat(file.fileno()).st_size>1048576:
            raise ValueError("metadata_too_large")
        while True:
            chunk=file.read(1048576)
            if not chunk: break
            sys.stdout.buffer.write(chunk)
else: raise ValueError("unsupported_operation")
'''


def checked_path(value, *, private=False, directory=False, executable=False):
    if not isinstance(value,str) or not Path(value).is_absolute(): raise MirrorError("unsafe_path")
    path=Path(value)
    if ".." in path.parts or any(p.is_symlink() for p in [path,*path.parents]): raise MirrorError("unsafe_path")
    info=path.stat()
    if not (stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode)):
        raise MirrorError("unsafe_path")
    if info.st_uid not in (0,os.getuid()) or info.st_mode&(0o077 if private else 0o022):
        raise MirrorError("unsafe_permissions")
    if executable and not os.access(path,os.X_OK): raise MirrorError("unsafe_executable")
    return path


def load_config(filename):
    config=json.loads(checked_path(filename,private=True).read_text())
    if set(config)!={"ssh_target","local_dir","remote_dir","binaries"} or set(config["binaries"])!={"ssh"}:
        raise MirrorError("invalid_config_keys")
    if not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}",config["ssh_target"]):
        raise MirrorError("unsafe_ssh_target")
    remote=config["remote_dir"]
    if not isinstance(remote,str) or not re.fullmatch(r"/[A-Za-z0-9_/-]+",remote) or \
       any(part in (".","..") for part in PurePosixPath(remote).parts):
        raise MirrorError("unsafe_remote_directory")
    checked_path(config["binaries"]["ssh"],executable=True)
    return config


def ssh_command(config, action, *args):
    command=shlex.join(["python3","-c",REMOTE_READ,action,config["remote_dir"],*args])
    return [config["binaries"]["ssh"],*SSH_OPTIONS,"--",config["ssh_target"],command]


def ssh_environment():
    env={"PATH":"/usr/bin:/bin","HOME":str(Path.home()),"LANG":"C"}
    if "SSH_AUTH_SOCK" in os.environ: env["SSH_AUTH_SOCK"]=os.environ["SSH_AUTH_SOCK"]
    return env


def bundle_name(name):
    if not isinstance(name,str) or not BUNDLE.fullmatch(name): raise MirrorError("unsafe_remote_listing")
    try: datetime.strptime(name[:22],"%Y-%m-%dT%H%M%S%z")
    except ValueError: raise MirrorError("unsafe_remote_listing") from None
    return name


def list_bundles(config):
    result=subprocess.run(ssh_command(config,"list"),stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                          env=ssh_environment(),timeout=120,check=False)
    if result.returncode: raise MirrorError("remote_list_failed")
    if len(result.stdout)>1048576: raise MirrorError("invalid_remote_listing")
    names=json.loads(result.stdout)
    if not isinstance(names,list) or len(names)>1000 or any(not isinstance(n,str) for n in names):
        raise MirrorError("invalid_remote_listing")
    if len(names)!=len(set(names)): raise MirrorError("invalid_remote_listing")
    return sorted(bundle_name(name) for name in names)


def download(config,bundle,filename,destination):
    with destination.open("xb") as output:
        result=subprocess.run(ssh_command(config,"read",bundle,filename),stdout=output,
            stderr=subprocess.DEVNULL,env=ssh_environment(),timeout=600,check=False)
        if result.returncode: raise MirrorError("remote_read_failed")
        output.flush()
        os.fsync(output.fileno())


def manifest_for(directory,name):
    path=checked_path(str(directory/"manifest.json"),private=True)
    if path.stat().st_size>1048576: raise MirrorError("invalid_manifest")
    manifest=json.loads(path.read_text())
    if manifest.get("format")!=1 or manifest.get("status")!="complete" or manifest.get("bundle")!=name:
        raise MirrorError("invalid_manifest")
    sources=manifest["sources"]
    if not isinstance(sources,list) or len(sources)!=2: raise MirrorError("invalid_manifest")
    names=[source["name"] for source in sources]
    if any(not isinstance(n,str) or not SOURCE.fullmatch(n) for n in names) or len(set(names))!=2:
        raise MirrorError("invalid_manifest")
    expected={f"{source}.{kind}.age" for source in names for kind in ("dump","roles.json")}
    entries=manifest["files"]
    if not isinstance(entries,list) or len(entries)!=4 or {e["name"] for e in entries}!=expected:
        raise MirrorError("invalid_manifest")
    for entry in entries:
        if type(entry["bytes"]) is not int or entry["bytes"]<=22 or \
           not isinstance(entry["sha256"],str) or not re.fullmatch(r"[a-f0-9]{64}",entry["sha256"]):
            raise MirrorError("invalid_manifest")
    finished=datetime.fromisoformat(manifest["finished_at"].replace("Z","+00:00"))
    if finished.tzinfo is None: raise MirrorError("invalid_manifest_timestamp")
    return manifest,finished


def verify(directory,name):
    checked_path(str(directory),private=True,directory=True)
    manifest,finished=manifest_for(directory,name)
    expected={entry["name"]:entry for entry in manifest["files"]}
    if {p.name for p in directory.iterdir()}!=set(expected)|{"manifest.json","SHA256SUMS"}:
        raise MirrorError("unexpected_bundle_files")
    sums=checked_path(str(directory/"SHA256SUMS"),private=True)
    if sums.stat().st_size>1048576: raise MirrorError("invalid_checksums")
    checksums={}
    for line in sums.read_text().splitlines():
        match=re.fullmatch(r"([a-f0-9]{64})  ([a-z][a-z0-9_-]{0,47}\.(?:dump|roles\.json)\.age)",line)
        if not match or match[2] in checksums: raise MirrorError("invalid_checksums")
        checksums[match[2]]=match[1]
    if checksums!={name:entry["sha256"] for name,entry in expected.items()}: raise MirrorError("invalid_checksums")
    for filename,entry in expected.items():
        path=checked_path(str(directory/filename),private=True)
        if path.stat().st_size!=entry["bytes"]: raise MirrorError("ciphertext_size_mismatch")
        digest=hashlib.sha256()
        with path.open("rb") as archive:
            if archive.read(22)!=b"age-encryption.org/v1\n": raise MirrorError("invalid_ciphertext")
            archive.seek(0)
            for chunk in iter(lambda:archive.read(1048576),b""): digest.update(chunk)
        if digest.hexdigest()!=entry["sha256"]: raise MirrorError("ciphertext_checksum_mismatch")
    return finished


def sync_directory(directory):
    fd=os.open(directory,os.O_RDONLY|os.O_DIRECTORY)
    try: os.fsync(fd)
    finally: os.close(fd)


def write_status(directory,status):
    path=directory/(".mirror-status-"+uuid.uuid4().hex)
    try:
        with path.open("x") as output:
            json.dump(status,output,sort_keys=True)
            output.write("\n"); output.flush(); os.fsync(output.fileno())
        os.replace(path,directory/"latest-mirror-status.json")
        sync_directory(directory)
    finally: path.unlink(missing_ok=True)


def run(config):
    directory=Path(config["local_dir"])
    if not directory.is_absolute() or ".." in directory.parts or any(p.is_symlink() for p in [directory,*directory.parents]):
        raise MirrorError("unsafe_path")
    directory.mkdir(mode=0o700,parents=True,exist_ok=True)
    checked_path(str(directory),private=True,directory=True)
    lockfd=os.open(directory/".mirror.lock",os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    with os.fdopen(lockfd,"w") as lock:
        checked_path(str(directory/".mirror.lock"),private=True)
        try: fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError: raise MirrorError("already_running") from None
        started=datetime.now(timezone.utc).isoformat()
        pending=None
        try:
            bundles=list_bundles(config)
            if not bundles: raise MirrorError("no_complete_bundles")
            latest=None
            copied=reused=0
            for name in bundles:
                target=directory/name
                if target.exists() or target.is_symlink():
                    finished=verify(target,name)
                    reused+=1
                else:
                    pending=directory/(".incomplete-"+uuid.uuid4().hex)
                    pending.mkdir(mode=0o700)
                    download(config,name,"manifest.json",pending/"manifest.json")
                    manifest,_=manifest_for(pending,name)
                    download(config,name,"SHA256SUMS",pending/"SHA256SUMS")
                    for entry in manifest["files"]: download(config,name,entry["name"],pending/entry["name"])
                    finished=verify(pending,name)
                    sync_directory(pending)
                    # rename cannot replace any nonempty existing good directory.
                    os.rename(pending,target)
                    pending=None
                    sync_directory(directory)
                    copied+=1
                if latest is None or finished>latest[0]: latest=(finished,name)
            now=datetime.now(timezone.utc)
            age=(now-latest[0]).total_seconds()
            if age < -300: raise MirrorError("future_backup_timestamp")
            if age>36*3600: raise MirrorError("stale_backup")
            status={"status":"complete","started_at":started,"finished_at":now.isoformat(),
                    "latest_bundle":latest[1],"latest_backup_at":latest[0].isoformat(),
                    "age_hours":round(max(0,age)/3600,3),"copied":copied,"reused":reused}
            write_status(directory,status)
            print(json.dumps(status))
        except BaseException as error:
            if pending is not None: shutil.rmtree(pending,ignore_errors=True)
            code=str(error) if isinstance(error,MirrorError) else "mirror_failed"
            write_status(directory,{"status":"failed","code":code,"started_at":started,
                                    "finished_at":datetime.now(timezone.utc).isoformat()})
            raise MirrorError(code) from None


def main():
    os.umask(0o077)
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config",required=True)
    args=parser.parse_args()
    def interrupted(_signum,_frame): raise MirrorError("interrupted")
    signal.signal(signal.SIGTERM,interrupted)
    signal.signal(signal.SIGINT,interrupted)
    try:
        run(load_config(args.config))
        return 0
    except MirrorError as error:
        print(str(error),file=sys.stderr)
        return 2 if str(error)=="already_running" else 1
    except Exception:
        print("mirror_configuration_or_io_failed",file=sys.stderr)
        return 1


if __name__=="__main__": sys.exit(main())
