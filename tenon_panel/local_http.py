"""HTTP transport shared by the desktop and lower-permission local monitors."""

from http.server import ThreadingHTTPServer
import json
import socket
from socketserver import TCPServer
import subprocess
import threading


class LoopbackServer(ThreadingHTTPServer):
    # The initial browser tab requests many JS and CSS modules in parallel.
    request_queue_size = 64

    def server_bind(self):
        # HTTPServer resolves the host name, which can block macOS startup while
        # offline. Our origin is always the literal loopback IP and assigned port.
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.allow_reuse_address = False
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


def detached_info(cmd, *, cwd=None):
    """Read the launch handshake with a deadline, also on Windows anonymous pipes."""
    child = subprocess.Popen(
        cmd,
        cwd=cwd,
        start_new_session=True,
        creationflags=getattr(subprocess, "DETACHED_PROCESS", 0)
        | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    lines = []
    reader = threading.Thread(target=lambda: lines.append(child.stdout.readline(8192)), daemon=True)
    try:
        reader.start()
        reader.join(timeout=25)
        if reader.is_alive():
            raise TimeoutError("Desktop startup timed out. 面板启动超时。")
        try:
            data = json.loads(lines[0]) if lines else {}
        except ValueError:
            data = {}
        if not data.get("url"):
            raise RuntimeError(data.get("error", "Desktop failed to start. 面板启动失败。"))
        return data
    except BaseException:
        if child.poll() is None:
            child.terminate()
        child.wait(timeout=3)
        raise
    finally:
        child.stdout.close()
