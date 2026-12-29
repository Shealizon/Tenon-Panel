"""On-demand local inventory and explicit removal of verified installer caches."""

from contextlib import ExitStack, contextmanager
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import stat
import time

from . import setup_service as service


def _link(info):
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & 0x400)


def _size(paths):
    """Count logical bytes of known components only, without following links or counting hardlinks twice."""
    deadline = time.monotonic() + 6
    seen = set()
    total = 0
    pending = list(paths)
    while pending:
        if time.monotonic() > deadline:
            return None
        path = pending.pop()
        info = path.lstat()
        if _link(info):
            continue
        if stat.S_ISDIR(info.st_mode):
            with os.scandir(path) as entries:
                for entry in entries:
                    if time.monotonic() > deadline or len(pending) > 250_000:
                        return None
                    leaf = entry.stat(follow_symlinks=False)
                    if _link(leaf):
                        continue
                    if stat.S_ISREG(leaf.st_mode) and leaf.st_nlink == 1:
                        total += leaf.st_size
                    else:
                        pending.append(Path(entry.path))
        elif stat.S_ISREG(info.st_mode) and (info.st_dev, info.st_ino) not in seen:
            seen.add((info.st_dev, info.st_ino))
            total += info.st_size
    return total


def _core():
    spec = importlib.util.find_spec("tenon_runtime")
    if spec and spec.origin:
        return Path(spec.origin).resolve().parent.parent
    return None


def _location(setup, key, row):
    if key == "core":
        root = _core()
        if root:
            # Site-packages and source trees contain unrelated user data.
            packages = [root / pkg for pkg in ("tenon", "tenon_runtime") if (root / pkg).is_dir()]
            return root, packages
    elif key == "mathlib":
        from tenon_runtime.protocol import MATHLIB_REVISION, mathlib_environment

        root = mathlib_environment(setup.home, service.CHAIN, revision=MATHLIB_REVISION)
        row["version"] = MATHLIB_REVISION[:12]
        return root, [root]
    elif key == "lean":
        suffix = ".exe" if os.name == "nt" else ""
        if setup.lean_cmd:
            name = service.CHAIN.replace("/", "--").replace(":", "---")
            root = Path(os.getenv("ELAN_HOME") or Path.home() / ".elan") / "toolchains" / name
            if all((root / "bin" / (exe + suffix)).is_file() for exe in ("lean", "lake")):
                return root, [root]
            return None, []
        paths = [Path(shutil.which(exe)).resolve() for exe in ("lean", "lake")]
        return paths[0], paths
    else:
        exe = service.codex() if key == "codex" else shutil.which("elan")
        if exe:
            path = Path(exe).resolve()
            return path, [path]
    return None, []


def _managed(path, *, directory=False):
    info = path.lstat()
    if (
        _link(info)
        or (hasattr(os, "getuid") and info.st_uid != os.getuid())
        or not (
            stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode) and info.st_nlink == 1
        )
    ):
        raise OSError("Unsafe cache entry")
    return info


@contextmanager
def installing(root):
    """One installer or cleaner across workspaces, including when Core isn't installed yet."""
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    _managed(root, directory=True)
    path = root / ".install.lock"
    flags = os.O_RDWR | os.O_CREAT
    if path.exists() or path.is_symlink():
        _managed(path)
    if os.name == "nt":
        from .desktop_session import portable

        native = portable()
        fd = native.open_local(path, flags)
    else:
        import fcntl

        fd = os.open(path, flags | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    with os.fdopen(fd, "r+b") as lease:
        if not os.path.samestat(os.fstat(lease.fileno()), _managed(path)):
            raise OSError("Installer lock changed")
        if os.name == "nt":
            native.file_lock(lease, blocking=False)
        else:
            fcntl.flock(lease, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def _hash(path, size):
    info = _managed(path)
    if info.st_size != size:
        raise OSError("Invalid size")
    digest = hashlib.sha256()
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    with os.fdopen(os.open(path, flags), "rb") as stream:
        if not os.path.samestat(info, os.fstat(stream.fileno())):
            raise OSError("Changed file")
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _tree(root, *, files=None, site=False):
    """An extra file, changed content, link or non-package entry disqualifies the entire build."""
    digest = hashlib.sha256()
    size = 0
    pending = [root / "tenon", root / "tenon_runtime"] if site else [root]
    remaining = 4096
    while pending:
        directory = pending.pop()
        _managed(directory, directory=True)
        children = []
        for child in directory.iterdir():
            remaining -= 1
            if remaining < 0:
                raise OSError("Unexpected package contents")
            children.append(child)
        for child in sorted(children):
            if child == root / ".lease":
                continue
            if site and child.name == "__pycache__":
                _managed(child, directory=True)
                continue  # The paired launcher redirects bytecode lookups away from this tree.
            digest.update(os.fsencode(child.relative_to(root)) + b"\0")
            if stat.S_ISDIR(child.lstat().st_mode):
                pending.append(child)
            else:
                n = _managed(child).st_size
                size += n
                if size > 64 * 1024 * 1024:
                    raise OSError("Unexpected package size")
                value = _hash(child, n)
                if files is not None and child.relative_to(root).parts[0] in ("tenon", "tenon_runtime"):
                    files[child.relative_to(root).as_posix()] = value
                digest.update(value.encode())
    return digest.hexdigest(), size


def seal_core(root):
    """Only versions whose processes actually participate in the lease are collectable."""
    portable = root / "tenon" / "portable.py"
    if portable.is_file() and b"_managed_core_lease = _hold_managed_core()" in portable.read_bytes():
        with (root / ".lease").open("x", encoding="ascii") as out:
            out.write(_tree(root)[0])


def _builds(root, stack):
    from tenon.portable import file_lock, open_local

    _managed(root, directory=True)
    builds = []
    for d in root.iterdir():
        if not re.fullmatch("[0-9a-f]{20}", d.name):
            continue
        try:
            _managed(d, directory=True)
            info = _managed(d / ".ready")
            if info.st_size != 64 or not re.fullmatch(
                d.name + "[0-9a-f]{44}", (d / ".ready").read_text("ascii")
            ):
                continue
            builds.append((info.st_mtime_ns, d))
        except (OSError, ValueError):
            continue
    # Keep the current install and a rollback build even after the last panel exits.
    active = {_core(), service.core_path()}
    builds.sort(reverse=True)
    for stamp, d in builds[2:]:
        if stamp == builds[1][0] or d in active:
            continue
        try:
            marker = _managed(d / ".lease")
            if marker.st_size != 64:
                continue
            digest, size = _tree(d)
            # Inventory probes usage briefly. Only cleanup holds leases until removal.
            with ExitStack() as probe:
                lease = probe.enter_context(os.fdopen(open_local(d / ".lease", os.O_RDWR), "r+b"))
                if not os.path.samestat(os.fstat(lease.fileno()), marker) or lease.read() != digest.encode():
                    continue
                file_lock(lease, blocking=False)
                if stack is not None:
                    stack.enter_context(probe.pop_all())
            yield d, size + 64, digest
            # A retired build no longer appears in the current release manifest.
            # Its sealed marker pins the original download, if the user kept it.
            downloads = root.parent / "downloads"
            _managed(downloads, directory=True)
            archive = (d / ".ready").read_text("ascii")
            if re.fullmatch(d.name + "[0-9a-f]{44}", archive):
                path = downloads / (archive + ".part")
                n = _managed(path).st_size
                if 0 < n <= 64 * 1024 * 1024 and _hash(path, n) == archive:
                    yield path, n, archive
        except (OSError, ValueError):
            continue


def _downloads(root):
    _managed(root, directory=True)
    for key in ("core", "elan", "codex"):
        try:
            _, spec = service.package_spec(key)
            digest, size = spec["sha256"], spec["bytes"]
            if not re.fullmatch("[0-9a-f]{64}", digest):
                continue
            path = root / (digest + ".part")
            if _hash(path, size) == digest:
                yield path, size, digest
        except (OSError, KeyError, ValueError, RuntimeError):
            continue


def _cache(stack=None):
    root = service.ROOT
    items = {}
    _managed(root, directory=True)
    for source in (_builds(root / "core", stack), _downloads(root / "downloads")):
        try:
            for path, size, digest in source:
                items[path] = (size, digest, path.lstat().st_ino)
        except (OSError, ImportError, ValueError, RuntimeError):
            continue
    fingerprint = json.dumps([(str(k), v) for k, v in sorted(items.items())]).encode()
    token = hashlib.sha256(fingerprint).hexdigest() if items else ""
    return items, dict(count=len(items), bytes=sum(v[0] for v in items.values()), token=token)


def components(setup):
    rows = {}
    for key, installed in setup.rows.copy().items():
        row = rows[key] = dict(
            source=installed.get("source", ""), version=installed.get("version", ""), path="", bytes=None
        )
        if installed["status"] == "ready":
            try:
                path, paths = _location(setup, key, row)
                if path:
                    row["path"] = str(path)
                    row["bytes"] = _size(paths)
            except (OSError, TypeError, ValueError, RuntimeError, ImportError):
                pass  # A disappearing external tool doesn't break inventory of the others.
    cache = dict(count=0, bytes=0, token="")
    if service.ROOT.is_dir() and not setup.busy:
        try:
            cache = _cache()[1]
        except OSError:
            pass
    return dict(components=rows, cache=cache)


def cleanup(setup, token):
    if setup.busy:
        raise BlockingIOError("busy")
    if not token or not isinstance(token, str) or not service.ROOT.is_dir():
        raise ValueError("stale")
    with installing(service.ROOT), ExitStack() as stack:
        items, cache = _cache(stack)
        if not items or token != cache["token"]:
            raise ValueError("stale")
        for path, (_, _, ino) in items.items():
            is_core = path.parent.name == "core"
            if _managed(path, directory=is_core).st_ino != ino:
                raise ValueError("stale")
            if is_core:
                shutil.rmtree(path)
            else:
                path.unlink()
        return dict(removed=len(items), bytes=cache["bytes"])
