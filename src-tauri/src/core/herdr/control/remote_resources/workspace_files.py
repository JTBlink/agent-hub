"""File operations inside the remote process's working directory."""

import base64
import hashlib
import json
import os
import stat
import sys
import tempfile
from pathlib import Path

LIMIT = 1024 * 1024
LIST_LIMIT = 500
ROOT = Path.cwd().resolve(strict=True)


def inside(relative):
    path = ROOT
    for part in relative.split("/") if relative else []:
        if part in ("", ".", "..") or any(char in part for char in (":", "\\")) or part.lower() == ".git":
            raise ValueError("Use a path within the remote workspace")
        path = path / part
        if path.is_symlink() or path.resolve().parent != path.parent.resolve():
            raise ValueError("Links outside the remote workspace cannot be opened")
    path.resolve().relative_to(ROOT)
    return path


def list_directory(path):
    entries = []
    with os.scandir(path) as directory:
        for entry in directory:
            if entry.name.lower() == ".git" or entry.is_symlink():
                continue
            # Skip Windows junctions as well as symlinks and special files.
            kind = entry.stat(follow_symlinks=False)
            if getattr(kind, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0):
                continue
            if not (stat.S_ISDIR(kind.st_mode) or stat.S_ISREG(kind.st_mode)):
                continue
            if len(entries) == LIST_LIMIT:
                return {"entries": ordered(entries), "truncated": True, "root": str(ROOT)}
            entries.append({"name": entry.name, "directory": entry.is_dir(follow_symlinks=False)})
    return {"entries": ordered(entries), "truncated": False, "root": str(ROOT)}


def ordered(entries):
    return sorted(entries, key=lambda entry: (not entry["directory"], entry["name"].casefold(), entry["name"]))


def read_bytes(path):
    if not stat.S_ISREG(path.stat().st_mode):
        raise ValueError("Only regular remote files can be opened")
    with path.open("rb") as source:
        data = source.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise ValueError("This remote operation supports files up to 1 MiB")
    return data


def revision(data):
    return hashlib.sha256(data).hexdigest()


def save(path, data, expected):
    if len(data) > LIMIT:
        raise ValueError("This remote operation supports files up to 1 MiB")
    original = read_bytes(path) if path.exists() else None
    if expected is None and original is not None:
        raise ValueError("A file with that name already exists")
    if expected is not None and (original is None or revision(original) != expected):
        raise ValueError("The remote file changed. Reopen it before saving.")
    fd, staged = tempfile.mkstemp(prefix=".agenthub-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as output:
            output.write(data)
            output.flush()
            os.fsync(output.fileno())
        inside(path.relative_to(ROOT).as_posix())
        if expected is None:
            # Link into place only after staging all bytes. Concurrent uploads
            # cannot replace the other client's file.
            os.link(staged, path)
        else:
            os.chmod(staged, stat.S_IMODE(path.stat().st_mode))
            if revision(read_bytes(path)) != expected:
                raise ValueError("The remote file changed. Reopen it before saving.")
            os.replace(staged, path)
    finally:
        if os.path.exists(staged):
            os.unlink(staged)
    return {"revision": revision(data)}


def execute(request):
    path = inside(request["path"])
    action = request["action"]
    if action == "list":
        return list_directory(path)
    if action == "read":
        data = read_bytes(path)
        try:
            content = data.decode("utf-8") if b"\0" not in data else None
        except UnicodeDecodeError:
            content = None
        return {"content": content, "revision": revision(data)}
    if action == "download":
        return {"data": base64.b64encode(read_bytes(path)).decode("ascii")}
    if action == "save":
        return save(path, request["content"].encode("utf-8"), request["revision"])
    if action == "upload":
        return save(path, base64.b64decode(request["data"], validate=True), None)
    if action == "mkdir":
        path.mkdir()
        return None
    raise ValueError("Unsupported remote file operation")


try:
    payload = json.loads(sys.stdin.buffer.read(LIMIT * 2 + 1))
    print(json.dumps(execute(payload), ensure_ascii=True))
except (OSError, ValueError) as error:
    sys.stderr.buffer.write(str(error).encode("utf-8", errors="replace"))
    sys.exit(1)
