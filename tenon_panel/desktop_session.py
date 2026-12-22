"""Per-workspace desktop lifecycle. Control stays on a private local Unix socket."""

from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path
import selectors
import socket
import stat
import time

from . import __version__


def endpoint(home, preview=False):
    # macOS has a 104-byte path limit for Unix sockets, even for deeply nested homes.
    folder = Path("/tmp") / f"tenon-desktop-{os.getuid()}"
    try:
        folder.mkdir(mode=0o700)
    except FileExistsError:
        pass
    info = folder.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise PermissionError("Unsafe desktop control directory. 请检查启动器目录的权限。")
    key = (b"preview:" if preview else b"live:") + os.fsencode(home.resolve())
    return folder / hashlib.sha256(key).hexdigest()[:32]


def inactive():
    return dict(running=False, pid=None, url=None, reused=False, version=__version__)


def _query(path, stop):
    with socket.socket(socket.AF_UNIX) as client:
        client.settimeout(4)
        client.connect(str(path))
        client.sendall(b"Q" if stop else b"S")
        with client.makefile("rb") as stream:
            line = stream.readline(1024)
            if not line:
                raise ConnectionResetError()
            data = json.loads(line)
    return data


@contextmanager
def reserve(path, *, status=False, stop=False):
    """Elect one owner before binding HTTP. Only a new owner may unlink a stale socket."""
    fd = os.open(str(path) + ".lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "r+b") as lock:
        end = time.monotonic() + 12
        while True:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                pass
            try:
                result = _query(path, stop)
            except (FileNotFoundError, ConnectionRefusedError, ConnectionResetError, BrokenPipeError):
                if time.monotonic() >= end:
                    raise TimeoutError("Tenon is still starting. 面板仍在启动，请重试。") from None
                time.sleep(0.05)
                continue
            yield result
            return
        path.unlink(missing_ok=True)
        if status or stop:
            yield inactive()
            return
        with socket.socket(socket.AF_UNIX) as control:
            control.bind(str(path))
            try:
                control.listen(32)
                yield control
            finally:
                path.unlink(missing_ok=True)


def serve(server, control, info):
    """The control socket is never reachable over HTTP. Shutdown never signals a stored PID."""
    with selectors.DefaultSelector() as selector:
        selector.register(server, selectors.EVENT_READ)
        selector.register(control, selectors.EVENT_READ)
        server.timeout = 0
        while True:
            for key, _ in selector.select():
                if key.fileobj is server:
                    server.handle_request()
                    continue
                with control.accept()[0] as client:
                    client.settimeout(1)
                    try:
                        command = client.recv(1)
                        if command == b"Q":
                            server.server_close()
                            try:
                                client.sendall(json.dumps(inactive()).encode() + b"\n")
                            except OSError:
                                pass  # The requesting terminal may already have closed.
                            return
                        if command == b"S":
                            client.sendall(json.dumps(dict(info, reused=True)).encode() + b"\n")
                    except (TimeoutError, ConnectionError, socket.timeout):
                        continue
