"""HTTP transport shared by the desktop and lower-permission local monitors."""

from http.server import ThreadingHTTPServer
from socketserver import TCPServer


class LoopbackServer(ThreadingHTTPServer):
    # The initial browser tab requests many JS and CSS modules in parallel.
    request_queue_size = 64

    def server_bind(self):
        # HTTPServer resolves the host name, which can block macOS startup while
        # offline. Our origin is always the literal loopback IP and assigned port.
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]
