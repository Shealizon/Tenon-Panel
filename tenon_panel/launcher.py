"""Double-click launcher, independent of the Tenon core and external Python modules."""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
from urllib.parse import urlsplit
import webbrowser

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tenon_panel.setup_service import HERE, Setup, core_ready, environment

FILES = {
    "start.html": "text/html",
    "start.css": "text/css",
    "controls.js": "text/javascript",
    "controls.css": "text/css",
    "start.js": "text/javascript",
    "i18n.js": "text/javascript",
    "lean.svg": "image/svg+xml",
    "community.svg": "image/svg+xml",
    "codex.png": "image/png",
    "mark.svg": "image/svg+xml",
}


class Bootstrap(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def valid(self, write=False):
        host = f"127.0.0.1:{self.server.server_port}"
        return (
            self.headers.get_all("Host") == [host]
            and (not write or self.headers.get_all("Origin") == ["http://" + host])
            and self.headers.get("Sec-Fetch-Site") in (None, "none", "same-origin")
        )

    def send(self, data, code=200, mime="application/json"):
        content = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        )
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        if not self.valid():
            return self.send({}, 403)
        path = urlsplit(self.path).path
        filename = "start.html" if path == "/" else path[1:]
        if filename not in FILES:
            return self.send({}, 404)
        self.send((HERE / "web" / filename).read_bytes(), mime=FILES[filename])

    def do_POST(self):
        if (
            not self.valid(True)
            or self.path != "/api/setup"
            or self.headers.get_content_type() != "application/json"
            or "Transfer-Encoding" in self.headers
            or len(self.headers.get_all("Content-Length", [])) != 1
        ):
            return self.send({}, 403)
        try:
            n = int(self.headers["Content-Length"])
            if not 0 < n <= 4096:
                raise ValueError
            data = json.loads(self.rfile.read(n))
            if not isinstance(data, dict) or data.get("action") in ("accounts", "save"):
                raise ValueError
            self.send(self.server.setup.dispatch(data))
        except (ImportError, RuntimeError, ValueError, KeyError, OSError, TypeError):
            self.send({"error": "setup"}, 400)


class DesktopServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 64

    def finish_request(self, request, client_address):
        handler = Bootstrap
        if core_ready():
            from tenon_panel.server import _LocalEditor, Library

            with self.setup.lock:
                if not hasattr(self, "library"):
                    from tenon_runtime.purge import Purge

                    self.library = Library(self.home)
                    self.purge = Purge(self.home)
            handler = _LocalEditor
        handler(request, client_address, self)


def main():
    parser = argparse.ArgumentParser(description="Tenon desktop")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--home", type=Path)
    parser.add_argument(
        "--preview", action="store_true", help="Isolate data, block model calls and simulate sign-in"
    )
    parser.add_argument("--no-browser", action="store_true")
    opts = parser.parse_args()
    base = Path(os.environ.get("XDG_STATE_HOME", Path.home() / ".local/state")) / "tenon"
    if opts.preview:
        base = (opts.home or base.parent / "tenon-preview") / "sandbox"
        os.environ.update(TENON_PRACTICE="1", CODEX_HOME=str(base / "mock-codex"))
    else:
        base = opts.home or Path(os.getenv("TENON_HOME", base))
    os.environ["TENON_HOME"] = str(base.resolve())
    if opts.preview and "TENON_TOOLS_HOME" not in os.environ:
        from tenon_panel import setup_service

        setup_service.ROOT = (base / "tools").resolve()
    environment()
    with DesktopServer(("127.0.0.1", opts.port), Bootstrap) as server:
        server.home = base.resolve()
        server.home.mkdir(mode=0o700, parents=True, exist_ok=True)
        server.interactive = True
        if opts.preview:
            from tenon_panel.setup_service import preview_catalog

            preview_catalog(server.home)
        server.setup = Setup(server.home, opts.preview)
        server.setup.dispatch({"action": "check"})
        url = f"http://127.0.0.1:{server.server_port}/"
        print(url, flush=True)
        if not opts.no_browser:
            webbrowser.open(url)
        server.serve_forever()


if __name__ == "__main__":
    main()
