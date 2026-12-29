"""HTTP transport shared by the desktop and lower-permission local monitors."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import socket
from socketserver import TCPServer
import subprocess
import threading
import time


class LoopbackHandler(BaseHTTPRequestHandler):
    _rejected_post = False

    def send_response(self, code, message=None):
        if self.command == "POST" and code >= 400:
            self.close_connection = True
            self._rejected_post = True
        super().send_response(code, message)

    def finish(self):
        super().finish()
        if not self._rejected_post:
            return
        # Closing with a POST body in flight can reset the reply on Windows.
        # Send EOF first, then discard a bounded tail without trusting framing.
        try:
            self.connection.shutdown(socket.SHUT_WR)
            deadline = time.monotonic() + 0.1
            remaining = 64 * 1024
            while remaining:
                timeout = deadline - time.monotonic()
                if timeout <= 0:
                    break
                self.connection.settimeout(timeout)
                data = self.connection.recv(min(remaining, 8192))
                if not data:
                    break
                remaining -= len(data)
        except OSError:
            pass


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
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)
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
