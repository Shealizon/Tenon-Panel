"""Double-click launcher, independent of the Tenon core and external Python modules."""

import argparse
import errno
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import urlsplit
import webbrowser

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tenon_panel import __version__
from tenon_panel.desktop_session import endpoint, portable, reserve, serve
from tenon_panel.local_http import LoopbackHandler, LoopbackServer, detached_info
from tenon_panel.setup_service import Setup, core_ready, environment

from tenon_panel.assets import ASSETS, asset


class Bootstrap(LoopbackHandler):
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
        # An open project tab can outlive an upgrade. A missing Core says
        # nothing about that project's existence. Older panels also retry 503.
        if path in ("/api/capabilities", "/api/runs") or path.startswith("/api/runs/"):
            return self.send({"code": "setup_pending"}, 503)
        if path == "/":
            path = "/start.html"
        if path not in ASSETS:
            return self.send({}, 404)
        content, mime = asset(path)
        self.send(content, mime=mime)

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
            if not isinstance(data, dict) or data.get("action") not in (
                "state",
                "check",
                "install",
                "verify",
                "stop",
                "pause",
                "resume",
            ):
                raise ValueError
            self.send(self.server.setup.dispatch(data))
        except (ImportError, RuntimeError, ValueError, KeyError, OSError, TypeError):
            self.send({"error": "setup"}, 400)


class DesktopServer(LoopbackServer):
    def finish_request(self, request, client_address):
        handler = Bootstrap
        if core_ready():
            from tenon_panel.server import _LocalEditor, attach_workspace

            with self.setup.lock:
                if not hasattr(self, "library"):
                    from tenon_runtime import feedback

                    if hasattr(feedback, "configure"):
                        feedback.configure()

                    attach_workspace(self)
            handler = _LocalEditor
        handler(request, client_address, self)


def _browse(url):
    """Keep the printed URL usable if the browser is missing or cannot be activated."""
    try:
        if sys.platform == "darwin":
            opened = (
                subprocess.run(
                    ["/usr/bin/open", url], timeout=10, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
                ).returncode
                == 0
            )
        else:
            opened = webbrowser.open(url)
    except (OSError, subprocess.SubprocessError, webbrowser.Error):
        opened = False
    if not opened:
        print(f"Open this link in your browser. 请在浏览器打开 {url}", file=sys.stderr, flush=True)


def _announce(info, opts, *, starting=False):
    view = info
    if opts.run and info["running"]:
        view = dict(info, url=info["url"] + "?run=" + opts.run)
    print(
        json.dumps(view) if opts.json else view["url"] or "Tenon is stopped. 面板已停止。",
        flush=True,
    )
    if view["running"] and not (opts.status or opts.stop or opts.no_browser):
        if starting:
            # Browser startup can wait for a response from the very server we are starting.
            import threading

            threading.Thread(target=_browse, args=(view["url"],), daemon=True).start()
        else:
            _browse(view["url"])


def _detach(opts, home):
    # The child participates in the same election as foreground and Finder launches.
    cmd = [sys.executable, "-X", "utf8", "-B", "-s", str(Path(__file__).resolve()), "--no-browser", "--json"]
    if sys.flags.isolated:
        cmd[1:1] = ["-I", "-X", f"pycache_prefix={sys.executable}"]
    if opts.preview:
        cmd.append("--preview")
        if opts.home:
            cmd.extend(("--home", str(opts.home.expanduser().resolve())))
    else:
        cmd.extend(("--home", str(home)))
    cmd.extend(("--port", str(opts.port)))
    return detached_info(cmd)


def _launch(opts):
    base = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state") / "tenon"
    if opts.preview:
        base = (opts.home or base.parent / "tenon-preview") / "sandbox"
        os.environ["TENON_PRACTICE"] = "1"
    else:
        base = opts.home or Path(os.getenv("TENON_HOME") or base)
    home = base.expanduser().resolve()
    if opts.detach:
        _announce(_detach(opts, home), opts)
        return
    # The Windows kit installs by wheel manifest. Two kits can share __version__.
    build = Path(sys.prefix).name if sys.platform == "win32" else ""
    if not re.fullmatch(r"py\d+-[0-9a-f]{16}", build):
        build = ""
    with reserve(endpoint(home, opts.preview), status=opts.status, stop=opts.stop) as session:
        if isinstance(session, dict):
            if build and not (opts.status or opts.stop) and session.get("build") != build:
                raise RuntimeError(
                    "Another Tenon build is running. Run Start.cmd stop before switching. "
                    "此工作区正在使用另一版面板，请先运行 Start.cmd stop，再打开新版。"
                )
            _announce(session, opts)
            return
        os.environ["TENON_HOME"] = str(home)
        if opts.preview and "TENON_TOOLS_HOME" not in os.environ:
            from tenon_panel import setup_service

            setup_service.ROOT = home / "tools"
        environment()
        if build and not core_ready():
            raise RuntimeError("Core package missing. 未找到配套内核。")
        if os.name == "nt":
            portable().private_dir(home, parents=True)
        else:
            home.mkdir(mode=0o700, parents=True, exist_ok=True)
        with DesktopServer(("127.0.0.1", opts.port), Bootstrap) as server:
            server.home = home
            server.interactive = True
            if opts.preview:
                from tenon_panel.setup_service import preview_catalog

                preview_catalog(home)
            server.setup = Setup(home, opts.preview)
            server.setup.dispatch({"action": "check"})
            info = dict(
                url=f"http://127.0.0.1:{server.server_port}/",
                pid=os.getpid(),
                running=True,
                reused=False,
                version=__version__,
            )
            if build:
                info["build"] = build
            _announce(info, opts, starting=True)
            serve(server, session, info)


def main(argv=None, *, propagate=False):
    lang = os.getenv("TENON_LANG")

    def help_text(en, zh):
        if lang in ("en", "zh-CN"):
            return en if lang == "en" else zh
        return en + "\n" + zh

    parser = argparse.ArgumentParser(
        formatter_class=argparse.RawTextHelpFormatter,
        description=help_text("Open or reuse Tenon Desktop", "打开或复用 Tenon 面板"),
    )
    parser.add_argument("--version", action="version", version=f"Tenon Desktop {__version__}")
    parser.add_argument(
        "--port", type=int, default=0, help=help_text("Preferred port on first start", "首次启动端口")
    )
    parser.add_argument("--home", type=Path, help=help_text("Workspace directory", "工作区目录"))
    parser.add_argument("--run", help=help_text("Open a project by ID", "打开指定项目"))
    parser.add_argument("--preview", action="store_true", help=help_text("Isolated tutorial", "隔离演示"))
    parser.add_argument(
        "--no-browser", action="store_true", help=help_text("Print the URL only", "仅返回地址")
    )
    parser.add_argument(
        "--json", action="store_true", help=help_text("Machine-readable status", "机器可读状态")
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--detach", action="store_true", help=help_text("Run in background", "后台运行"))
    mode.add_argument("--status", action="store_true", help=help_text("Show the active URL", "查询面板地址"))
    mode.add_argument(
        "--stop", action="store_true", help=help_text("Stop only this desktop", "关闭此工作区面板")
    )
    opts = parser.parse_args(argv)
    if opts.run and not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", opts.run):
        parser.error(help_text("Invalid project ID", "无效的项目编号"))
    if not 0 <= opts.port <= 65535:
        parser.error(help_text("Invalid port", "无效的端口号"))
    try:
        _launch(opts)
    except KeyboardInterrupt:
        if propagate:
            raise
        return 130
    except (RuntimeError, ValueError, OSError) as exc:
        error = str(exc)
        if isinstance(exc, OSError) and (
            exc.errno == errno.EADDRINUSE or getattr(exc, "winerror", None) in (10013, 10048)
        ):
            error = f"Port {opts.port} is busy. Try --port 0. 端口已占用，请用 --port 0 自动选择。"
        if propagate:
            raise RuntimeError(error) from exc
        print(json.dumps({"error": error}) if opts.json else error, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
