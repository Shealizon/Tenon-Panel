"""Local proof workspace. Budget edits and interactive actions are opt-in."""

import hashlib
import json
import os
import re
import sqlite3
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import unquote, urlsplit

from tenon.plan import ID, unique_keys
from tenon_runtime import budget, role_models, slots
from tenon_runtime.monitor_data import SnapshotUnavailable, definitions, earlier_events, list_runs, snapshot
from tenon_runtime.monitor_library import Library
from tenon_runtime.state import (
    FINISHED,
    LIVE,
    RUN_ID,
    UNPREPARED,
    RunError,
    encode,
)
from tenon_runtime.workspace import (
    ProjectJournal,
    RestartRequired,
    accepted_proof,
    action_context,
    action_lock,
    editable_folder,
    finish_submission,
    matches_state,
    project_owner,
    save_budget,
    save_settings,
    validate_action,
    visible,
)
from tenon_runtime.workspace import execute_action as _execute_action
from tenon_runtime.workspace import update_project as _update_project

WEB = Path(__file__).with_name("web")
ASSETS = {
    "/start.html": ("start.html", "text/html"),
    "/start.css": ("start.css", "text/css"),
    "/start.js": ("start.js", "text/javascript"),
    "/guide.css": ("guide.css", "text/css"),
    "/guide.js": ("guide.js", "text/javascript"),
    "/collections.css": ("collections.css", "text/css"),
    "/collections.js": ("collections.js", "text/javascript"),
    "/purge.css": ("purge.css", "text/css"),
    "/delivery.js": ("delivery.js", "text/javascript"),
    "/delivery.css": ("delivery.css", "text/css"),
    "/purge.js": ("purge.js", "text/javascript"),
    "/": ("index.html", "text/html"),
    "/amend.js": ("amend.js", "text/javascript"),
    "/references.js": ("references.js", "text/javascript"),
    "/pdf_reader.js": ("pdf_reader.js", "text/javascript"),
    "/pdfjs/pdf.min.mjs": ("pdfjs/pdf.min.mjs", "text/javascript"),
    "/pdfjs/pdf.worker.min.mjs": ("pdfjs/pdf.worker.min.mjs", "text/javascript"),
    "/reference_import.js": ("reference_import.js", "text/javascript"),
    "/references.css": ("references.css", "text/css"),
    "/panel.css": ("panel.css", "text/css"),
    "/i18n.js": ("i18n.js", "text/javascript"),
    "/locale.css": ("locale.css", "text/css"),
    "/panel.js": ("panel.js", "text/javascript"),
    "/controls.js": ("controls.js", "text/javascript"),
    "/controls.css": ("controls.css", "text/css"),
    "/search.js": ("search.js", "text/javascript"),
    "/search.css": ("search.css", "text/css"),
    "/explorer.js": ("explorer.js", "text/javascript"),
    "/ranges.js": ("ranges.js", "text/javascript"),
    "/outline.js": ("outline.js", "text/javascript"),
    "/explorer.css": ("explorer.css", "text/css"),
    "/ranges.css": ("ranges.css", "text/css"),
    "/outline.css": ("outline.css", "text/css"),
    "/budget.css": ("budget.css", "text/css"),
    "/budget.js": ("budget.js", "text/javascript"),
    "/connections.js": ("connections.js", "text/javascript"),
    "/connections.css": ("connections.css", "text/css"),
    "/models.js": ("models.js", "text/javascript"),
    "/studio.css": ("studio.css", "text/css"),
    "/studio.js": ("studio.js", "text/javascript"),
    "/workspace.css": ("workspace.css", "text/css"),
    "/presets.css": ("presets.css", "text/css"),
    "/pilot.js": ("pilot.js", "text/javascript"),
    "/suggestions.js": ("suggestions.js", "text/javascript"),
    "/quotes.js": ("quotes.js", "text/javascript"),
    "/presets.js": ("presets.js", "text/javascript"),
    "/intake.js": ("intake.js", "text/javascript"),
    "/projects.js": ("projects.js", "text/javascript"),
    "/projects.css": ("projects.css", "text/css"),
    "/markdown.js": ("markdown.js", "text/javascript"),
    "/math.js": ("math.js", "text/javascript"),
    "/math.css": ("math.css", "text/css"),
    "/katex/katex.min.js": ("katex/katex.min.js", "text/javascript"),
    "/katex/katex.min.css": ("katex/katex.min.css", "text/css"),
    "/splitter.js": ("splitter.js", "text/javascript"),
    "/entities.js": ("entities.js", "text/javascript"),
    "/flow.js": ("flow.js", "text/javascript"),
    "/library.js": ("library.js", "text/javascript"),
    "/library.css": ("library.css", "text/css"),
    "/model.js": ("model.js", "text/javascript"),
    "/lean.svg": ("lean.svg", "image/svg+xml"),
    "/community.svg": ("community.svg", "image/svg+xml"),
    "/codex.png": ("codex.png", "image/png"),
    "/mark.svg": ("mark.svg", "image/svg+xml"),
}
for font in (WEB / "katex" / "fonts").glob("KaTeX_*.woff2"):
    asset = "katex/fonts/" + font.name
    ASSETS["/" + asset] = (asset, "font/woff2")


class Monitor(BaseHTTPRequestHandler):
    edit_budget = False

    def log_message(self, *args):
        pass

    def _send(self, code, data, mime="application/json", *, filename=None, content_range=None):
        content = data if isinstance(data, bytes) else encode(data).encode()
        etag = None if self.command == "POST" else '"' + hashlib.sha256(content).hexdigest() + '"'
        if self.command != "POST" and code == 200 and self.headers.get("If-None-Match") == etag:
            code, content = 304, b""
        self.send_response(code)
        self.send_header("Content-Type", mime if filename else mime + "; charset=utf-8")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        if content_range:
            self.send_header("Content-Range", content_range)
        if self.command == "POST":
            self.send_header("Cache-Control", "no-store")
        else:
            self.send_header("Cache-Control", "private, no-cache")
            self.send_header("ETag", etag)
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
            "frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
        )
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Referrer-Policy", "same-origin" if self.edit_budget else "no-referrer")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(content)

    def do_GET(self):
        try:
            self._dispatch()
        except (ConnectionError, TimeoutError):
            pass

    do_HEAD = do_GET

    def _read_error(self, error):
        if isinstance(error, SnapshotUnavailable):
            return self._send(503, {"error": "暂时无法读取运行记录"})
        return self._send(404, {"error": "未找到可读取的运行记录"})

    def _local_host(self):
        port = self.server.server_port
        host = self.headers.get("Host")
        return host in (f"localhost:{port}", f"127.0.0.1:{port}") and self.headers.get_all("Host") == [host]

    def _language(self):
        value = self.headers.get("X-Tenon-Language")
        return value if value in ("en", "zh-CN") else None

    def _dispatch(self):
        # Keep other web origins and DNS rebinding away from the local journal.
        if not self._local_host():
            return self._send(403, {"error": "仅接受本机访问"})
        path = urlsplit(self.path).path
        setup = getattr(self.server, "setup", None)
        if path == "/" and setup and setup.show(urlsplit(self.path).query):
            path = "/start.html"
        if path in ASSETS:
            file, mime = ASSETS[path]
            return self._send(200, (WEB / file).read_bytes(), mime)
        if self.headers.get("Sec-Fetch-Site") not in (None, "none", "same-origin") or self.headers.get(
            "Origin"
        ) not in (None, "http://" + self.headers["Host"]):
            return self._send(403, {"error": "请通过本机证明空间查看"})
        try:
            if path == "/api/capabilities":
                options = {"interactive": self.server.interactive, "connections": self.server.interactive}
                if self.server.interactive:
                    options["workspace"] = True
                    options["purge"] = True
                    options["deliveryTools"] = True
                    if setup:
                        options.update(
                            onboarding=True,
                            preview=setup.preview,
                            prefs=setup.prefs(),
                            needsSetup=setup.show("") and not setup.preview,
                        )
                    options["collections"] = True
                    options["max_agents_limit"] = slots.MAX_SLOTS
                    options["choices"] = role_models.snapshot({}, editable=False, home=self.server.home)[
                        "choices"
                    ]
                return self._send(200, options)
            if self.server.interactive and path.endswith("/owner"):
                match = re.fullmatch(r"/api/runs/([^/]+)/owner", path)
                if match and RUN_ID.fullmatch(match[1]):
                    from tenon_runtime.monitor_data import owner_activity

                    view = owner_activity(self.server.home, match[1])
                    if view is None:
                        return self._send(403, {"error": "此项目不允许与 Owner 对话"})
                    return self._send(200, view)
            if path == "/api/runs":
                return self._send(200, list_runs(self.server.home))
            prefix = "/api/runs/"
            page = re.fullmatch(r"/api/runs/([^/]+)/events/([1-9][0-9]{0,17})", path)
            if page and RUN_ID.fullmatch(page[1]):
                from .examples import display_labels

                view = earlier_events(self.server.home, page[1], int(page[2]))
                return self._send(200, display_labels(self.server.home, page[1], view))
            if path.startswith(prefix) and RUN_ID.fullmatch(path[len(prefix) :]):
                from .examples import display_labels

                cursor = re.fullmatch(r"after=([1-9][0-9]{0,17})", urlsplit(self.path).query)
                run = path[len(prefix) :]
                view = snapshot(
                    self.server.home,
                    run,
                    edit_budget=self.edit_budget,
                    after=int(cursor[1]) if cursor else 0,
                    interactive=self.server.interactive,
                )
                return self._send(200, display_labels(self.server.home, run, view))
            if path.startswith(prefix) and "/library" in path:
                run_id, _, endpoint = path[len(prefix) :].partition("/")
                match = re.fullmatch(r"library(?:/([0-9a-f]{24}))?", endpoint)
                goal = (
                    unquote(endpoint[len("library/goal/") :]) if endpoint.startswith("library/goal/") else ""
                )
                if (match or ID.fullmatch(goal)) and RUN_ID.fullmatch(run_id):
                    try:
                        result = (
                            self.server.library.goal(run_id, goal)
                            if goal
                            else self.server.library.read(run_id, match[1])
                        )
                    except (KeyError, TypeError, IndexError, AttributeError, RuntimeError):
                        return self._send(404, {"error": "没有可读取的 LeanBlock"})
                    return self._send(200, result)
            if path.startswith(prefix) and "/definitions/" in path:
                run_id, _, goal = path[len(prefix) :].partition("/definitions/")
                if RUN_ID.fullmatch(run_id) and ID.fullmatch(unquote(goal)):
                    try:
                        result = definitions(self.server.home, run_id, unquote(goal))
                    except (KeyError, IndexError, TypeError, AttributeError, RuntimeError):
                        return self._send(404, {"error": "无法读取定义索引"})
                    return self._send(200, result)
            if path.startswith(prefix) and "/proof/" in path:
                run_id, _, goal = path[len(prefix) :].partition("/proof/")
                try:
                    proof = accepted_proof(self.server.home, run_id, unquote(goal))
                except (KeyError, TypeError, AttributeError, ValueError, OSError, RuntimeError):
                    return self._send(404, {"error": "没有可读取的已验收证明"})
                return self._send(200, proof)
        except RunError as exc:
            return self._read_error(exc)
        except (OSError, sqlite3.Error, ValueError):
            return self._send(503, {"error": "暂时无法读取运行记录"})
        return self._send(404, {"error": "未找到该资源"})


class _LocalEditor(Monitor):
    edit_budget = True

    def do_POST(self):
        try:
            self.connection.settimeout(5)
            self._post()
        except (ConnectionError, TimeoutError):
            pass

    def _post(self):
        # Require a browser-supplied, exact Origin. No cross-origin preflight,
        # form submissions, alternate paths, or generic runtime commands.
        if (
            not self._local_host()
            or self.headers.get_all("Origin") != ["http://" + self.headers["Host"]]
            or self.headers.get("Sec-Fetch-Site") not in (None, "same-origin")
        ):
            return self._send(403, {"error": "请通过本机证明空间操作"})
        match = re.fullmatch(r"/api/runs/([^/]+)/(budget|models|mode|action)", self.path)
        project = re.fullmatch(
            r"/api/projects/(inspect|pick|template|update|summary|export|open|doctor|quota|claims|delivery)",
            self.path,
        )
        media = self.headers.get_content_type()
        if self.path in ("/api/documents", "/api/references/pdf") and self.server.interactive:
            from tenon_runtime import documents

            endpoint, limit = "documents", documents.PDF_LIMIT if media == "application/pdf" else 512
        elif self.path == "/api/examples" and self.server.interactive:
            endpoint, limit = "examples", 4096
        elif self.path == "/api/purge" and self.server.interactive:
            endpoint, limit = "purge", 1024 * 1024
        elif self.path == "/api/collections" and self.server.interactive:
            endpoint, limit = "collections", 1024 * 1024
        elif self.path == "/api/setup" and getattr(self.server, "setup", None) and self.server.interactive:
            endpoint, limit = "setup", 4096
        elif self.path == "/api/connections" and self.server.interactive:
            endpoint, limit = "connections", 256 * 1024
        elif self.path == "/api/projects" and self.server.interactive:
            endpoint, limit = "create", 40 * 1024 * 1024
        elif (
            self.path in ("/api/pilot", "/api/presets", "/api/references", "/api/revisions")
            and self.server.interactive
        ):
            endpoint = self.path.rsplit("/", 1)[1]
            limit = (24 if endpoint == "presets" else 40) * 1024 * 1024
        elif project and self.server.interactive:
            endpoint, limit = project[1], 8192
        elif match and RUN_ID.fullmatch(match[1]) and (match[2] == "budget" or self.server.interactive):
            endpoint, limit = match[2], 1024 * 1024 if match[2] == "action" else 4096
        else:
            return self._send(404, {"error": "未找到该资源"})
        pdf = endpoint == "documents" and media == "application/pdf"
        if (not pdf and media != "application/json") or len(self.headers.get_all("Content-Type", [])) != 1:
            return self._send(415, {"error": "请使用 JSON 提交请求"})
        lengths = self.headers.get_all("Content-Length", [])
        if (
            "Transfer-Encoding" in self.headers
            or len(lengths) != 1
            or not re.fullmatch(r"[0-9]{1,10}", lengths[0])
        ):
            return self._send(400, {"error": "无效的请求长度"})
        size = int(lengths[0])
        if size > limit:
            return self._send(413, {"error": "PDF 文件不能超过 32 MiB" if pdf else "提交的内容过大"})
        try:
            body = self.rfile.read(size)
            if len(body) != size:
                raise ValueError
            if pdf:
                from tenon_runtime.references import parse_upload

                return self._send(
                    200, parse_upload(self.server.home, body, partial=self.path.endswith("/pdf"))
                )
            data = json.loads(body.decode("utf-8"), object_pairs_hook=unique_keys)
            if not isinstance(data, dict):
                raise ValueError
            setup = getattr(self.server, "setup", None)
            # Browsing recordings can temporarily load Core before the user
            # has chosen an account. Never fall back to a discovered CLI here.
            action = data.get("action")
            if (
                setup
                and not setup.preview
                and (
                    (endpoint == "examples" and action != "list")
                    or endpoint in ("create", "action", "doctor")
                    or (endpoint == "delivery" and action == "note")
                    or (
                        endpoint == "pilot"
                        and (action in ("send", "retry", "confirm_draft", "apply", "organize"))
                    )
                    or (endpoint == "references" and action in ("parse", "deep"))
                )
                and setup.show("")
            ):
                return self._send(409, {"error": "Finish setup first. · 请先完成配置。"})
            if endpoint == "examples":
                from .examples import dispatch as import_examples

                return self._send(200, import_examples(self.server.home, data))
            if endpoint == "purge":
                try:
                    return self._send(200, self.server.purge.dispatch(data))
                except RunError:
                    raise
                except (OSError, sqlite3.Error, RuntimeError, TypeError, AttributeError, KeyError):
                    return self._send(503, {"error": "操作未完成，请检查项目文件和本机权限"})
            if endpoint == "collections":
                from tenon_runtime.collections import dispatch

                try:
                    return self._send(200, dispatch(self.server.home, data))
                except (OSError, TypeError, AttributeError, KeyError):
                    return self._send(400, {"error": "项目集设置无效"})
            if endpoint == "setup":
                try:
                    return self._send(200, self.server.setup.dispatch(data))
                except (OSError, ValueError, TypeError, KeyError, AttributeError, RuntimeError):
                    return self._send(400, {"error": "Setup unavailable. Check your settings and try again."})
            preview = getattr(getattr(self.server, "setup", None), "preview", False)
            if preview or self.headers.get("X-Tenon-Practice") == "1":
                if (
                    (endpoint == "connections" and data.get("action") != "list")
                    or endpoint in ("create", "action", "quota", "open", "doctor", "delivery")
                    or (
                        endpoint == "pilot"
                        and data.get("action") in ("send", "retry", "confirm_draft", "apply", "organize")
                    )
                ):
                    return self._send(403, {"error": "Preview only · 仅供预览"})
            if endpoint == "connections":
                from tenon_runtime.connections import dispatch

                try:
                    return self._send(200, dispatch(self.server.home, data))
                except (OSError, TypeError, AttributeError, KeyError):
                    return self._send(400, {"error": "请检查连接设置与本机钥匙串"})
            if endpoint == "documents":
                from tenon_runtime.references import tex_companion

                return self._send(200, tex_companion(self.server.home, data))
            if endpoint in ("budget", "models", "mode"):
                if (
                    set(data) - ({"efforts", "adopt"} if endpoint == "models" else set())
                    != {"version", "changes"}
                    or type(data["version"]) is not int
                    or not 0 <= data["version"] <= budget.MAX_INTEGER
                ):
                    raise ValueError
                if not isinstance(data["changes"], dict) or (
                    endpoint == "mode" and set(data["changes"]) != {"mode"}
                ):
                    raise ValueError
            elif endpoint == "action":
                validate_action(data)
        except RunError as exc:
            return self._send(400, {"error": str(exc)})
        except (ValueError, RecursionError):
            return self._send(400, {"error": "请求格式无效，请刷新后重试"})
        if endpoint == "budget":
            return self._save_budget(match[1], data)
        if endpoint in ("models", "mode"):
            return self._save_settings(match[1], endpoint, data)
        if endpoint in ("create", "pilot", "presets", "references", "revisions") or project:
            try:
                if endpoint in ("references", "revisions"):
                    if endpoint == "references":
                        from tenon_runtime.references import dispatch

                        ranges = self.headers.get_all("Range")
                        result = dispatch(
                            self.server.home,
                            data,
                            byte_range=",".join(ranges) if ranges else None,
                            language=self._language(),
                        )
                    else:
                        from tenon_runtime.revisions import dispatch

                        result = dispatch(self.server.home, data)
                    if isinstance(result, tuple):
                        body, mime, filename, *part = result
                        if part and part[0]:
                            if not body:
                                return self._send(416, {"error": "原件范围无效"}, content_range=part[0])
                            return self._send(206, body, mime, filename=filename, content_range=part[0])
                        return self._send(200, body, mime, filename=filename)
                    return self._send(200, result)
                if endpoint in ("pilot", "presets"):
                    if endpoint == "presets":
                        from tenon_runtime.presets import dispatch
                    else:
                        from tenon_runtime.pilot import dispatch
                    if (
                        endpoint == "pilot"
                        and data.get("action") == "confirm_draft"
                        and data.get("start") is True
                    ):
                        pending = []
                        try:
                            result = dispatch(
                                self.server.home, data, pending_intake=pending, language=self._language()
                            )
                            if pending:
                                Thread(
                                    target=finish_submission,
                                    args=(pending[0],),
                                    daemon=True,
                                    name="intake-" + result["id"],
                                ).start()
                        except Exception:
                            if pending:
                                pending[0](abort=True)
                            raise
                    elif endpoint == "pilot":
                        result = dispatch(self.server.home, data, language=self._language())
                    else:
                        result = dispatch(self.server.home, data)
                    if endpoint == "pilot" and data.get("action") == "download_file":
                        body, mime, filename = result
                        return self._send(200, body, mime, filename=filename)
                    return self._send(200, result)
                return self._project(endpoint, data)
            except SnapshotUnavailable as exc:
                return self._read_error(exc)
            except RunError as exc:
                return self._send(400, {"error": visible(str(exc))})
            except (
                OSError,
                sqlite3.Error,
                ValueError,
                TypeError,
                RuntimeError,
                KeyError,
                AttributeError,
                subprocess.SubprocessError,
            ):
                return self._send(503, {"error": "操作未完成，请检查项目文件和本机权限"})
        return self._action(match[1], data)

    def _project(self, endpoint, data):
        from tenon_runtime import commission

        home = self.server.home
        if endpoint == "inspect":
            return self._send(200, commission.inspect_directory(data))
        if endpoint == "delivery":
            from tenon_runtime.delivery_tools import dispatch
            from tenon_runtime.state import Halt

            try:
                return self._send(200, dispatch(home, data))
            except Halt:
                return self._send(409, {"error": "请先检查当前项目状态。"})
        if endpoint == "claims":
            from tenon_runtime.monitor_data import claim_index

            ids = data.get("ids")
            if set(data) != {"ids"} or not isinstance(ids, list) or len(ids) > 12:
                raise RunError("请选择要搜索的项目")
            views = []
            for key in ids:
                try:
                    views.append(claim_index(home, key))
                except RunError:
                    continue
            return self._send(200, views)
        if endpoint == "pick":
            if set(data) != {"kind"} or data["kind"] not in ("location", "environment"):
                raise RunError("请选择目录用途")
            if sys.platform != "darwin":
                raise RunError("当前系统请粘贴本机目录路径")
            kind = "Lean 工程" if data["kind"] == "environment" else "项目保存位置"
            script = f'POSIX path of (choose folder with prompt "选择{kind}")'
            result = subprocess.run(
                ["/usr/bin/osascript", "-e", script], capture_output=True, text=True, timeout=180
            )
            if result.returncode and "-128" not in result.stderr:
                raise RunError("无法打开选择窗口，请粘贴本机目录路径")
            return self._send(200, {"path": result.stdout.rstrip("\n")})
        if endpoint == "create" and "edit" not in data:
            result = commission.create(home, data, language=self._language())
            if data.get("system_env") == "mathlib":
                from tenon_runtime.mathlib_warm import prewarm

                prewarm(home)
            return self._send(200, result)
        run_id = data.get("edit" if endpoint == "create" else "id")
        if not isinstance(run_id, str) or not RUN_ID.fullmatch(run_id):
            raise RunError("请选择有效的项目")
        extra = {"update": {"changes"}, "export": {"kind"}, "open": {"where"}}
        if endpoint != "create" and set(data) != {"id"} | extra.get(endpoint, set()):
            raise RunError("请检查项目参数")
        folder, state, owned = project_owner(home, run_id)
        if not owned:
            return self._send(403, {"error": "仅项目所有者可操作"})
        if endpoint == "template":
            return self._send(200, commission.template(home, run_id))
        if state in UNPREPARED and endpoint not in ("update", "open"):
            raise RunError("工程尚未准备就绪")
        if endpoint in ("summary", "export", "open"):
            from tenon_runtime import monitor_report

            if endpoint == "summary":
                summary = monitor_report.summary(home, run_id)
                return self._send(200, dict(summary, folder=str(folder)))
            if endpoint == "export":
                if data["kind"] not in (
                    "bundle",
                    "project",
                    "report",
                    "full",
                    "full-stats",
                    "pdf",
                    "pdf-stats",
                    "tex",
                    "tex-stats",
                ):
                    raise RunError("请选择导出内容")
                name, content = monitor_report.export(home, run_id, data["kind"])
                name = re.sub(r"[^a-zA-Z0-9._-]", "_", name)
                mime = {".pdf": "application/pdf", ".tex": "application/x-tex"}.get(
                    Path(name).suffix, "application/zip"
                )
                return self._send(200, content, mime, filename=name)
            if data["where"] not in ("workspace", "folder"):
                raise RunError("请选择打开的位置")
            target = folder if data["where"] == "folder" else monitor_report.workspace(home, run_id)
            if not target.is_dir() or target.resolve() != target or not target.is_relative_to(folder):
                raise RunError("无法打开该项目目录")
            if sys.platform != "darwin":
                raise RunError("请复制目录路径后打开")
            subprocess.run(["/usr/bin/open", "-a", "Finder", str(target)], check=True, timeout=10)
            return self._send(200, {"ok": True})
        lock = action_lock(run_id)
        if not lock.acquire(blocking=False):
            return self._send(409, {"error": "项目正在处理其他操作，请稍后重试"})
        try:
            journal = ProjectJournal(folder, home=home)
            if endpoint == "create":
                result = commission.create(home, data)
            elif endpoint == "update":
                result = _update_project(journal, data["changes"])
            elif endpoint == "doctor":
                from tenon_runtime.recovery import inspect_run

                report = inspect_run(journal, live=state in LIVE)
                result = {k: [visible(i["message"]) for i in report[k]] for k in ("issues", "warnings")}
            elif endpoint == "quota":
                from tenon_runtime.cli import codex_path

                if state in FINISHED or state in LIVE:
                    raise RunError("请在暂停后重新读取")
                budget.refresh(journal, codex_path(None))
                result = {"ok": True}
        finally:
            lock.release()
        return self._send(200, result)

    def _action(self, run_id, data):
        from tenon_runtime.codex import CodexError

        # Concurrent reads and budget changes remain available during an Owner chat.
        lock = action_lock(run_id)
        if not lock.acquire(blocking=False):
            return self._send(409, {"error": "本项目正在处理其他操作"})
        try:
            try:
                context = action_context(self.server.home, run_id)
                folder, state = context.folder, context.state
            except RunError as exc:
                return self._read_error(exc)
            if not context.owned or (data["action"] == "chat" and not context.delegated):
                return self._send(403, {"error": "此项目不允许该操作"})
            if (
                data["action"] not in context.actions
                or not matches_state(data.get("expected_state", state), state)
                or ("number" in data and data["number"] not in context.pending)
            ):
                return self._send(409, {"error": "运行状态已变化，请刷新后重试"})
            prefix = ""
            try:
                journal = ProjectJournal(folder, home=self.server.home)
                if "replan" in data:
                    from tenon_runtime.pilot import request_replan

                    request_replan(journal, state, data["replan"])
                    prefix = "已记录规划请求，未能确认启动。"
                result = _execute_action(journal, state, data)
            except RunError as exc:
                return self._send(409, {"error": prefix + visible(str(exc))})
            except CodexError:
                return self._send(503, {"error": prefix + "Owner 暂时无法回复，请检查 Codex 连接"})
            except (OSError, sqlite3.Error, KeyError, ValueError, TypeError, RuntimeError):
                return self._send(503, {"error": prefix + "暂时无法完成操作，请检查运行记录"})
        finally:
            lock.release()
        return self._send(200, result)

    def _save_settings(self, run_id, endpoint, data):
        label = "模式" if endpoint == "mode" else "模型"
        try:
            folder = editable_folder(self.server.home, run_id)
        except RunError as exc:
            return self._read_error(exc)
        if folder is None:
            return self._send(403, {"error": f"当前项目不可修改{label}"})
        try:
            result = save_settings(self.server.home, folder, run_id, endpoint, data)
        except RestartRequired as exc:
            return self._send(409, {"error": str(exc)})
        except PermissionError:
            return self._send(403, {"error": f"当前项目不可修改{label}"})
        except role_models.ModelConflict:
            return self._send(409, {"error": f"{label}已在其他位置修改，请重新载入"})
        except RunError as exc:
            if endpoint == "models" and data.get("adopt") is not None:
                return self._send(400, {"error": visible(str(exc))})
            return self._send(400, {"error": f"请检查项目和{label}设置"})
        except (OSError, sqlite3.Error, ValueError, TypeError, KeyError, AttributeError, RecursionError):
            return self._send(503, {"error": f"暂时无法保存{label}，请稍后重试"})
        return self._send(200, result)

    def _save_budget(self, run_id, data):
        try:
            budget.validate(data["changes"])
        except RunError as exc:
            return self._send(400, {"error": str(exc)})
        try:
            folder = editable_folder(self.server.home, run_id)
        except RunError as exc:
            return self._read_error(exc)
        if folder is None:
            return self._send(403, {"error": "当前项目不可修改预算"})
        try:
            result = save_budget(self.server.home, folder, run_id, data)
        except budget.BudgetConflict:
            return self._send(409, {"error": "预算已在其他位置修改，请刷新后确认"})
        except (
            RunError,
            OSError,
            sqlite3.Error,
            ValueError,
            TypeError,
            KeyError,
            AttributeError,
            RecursionError,
        ):
            return self._send(503, {"error": "暂时无法保存预算，请稍后重试"})
        return self._send(200, result)


class _MonitorServer(ThreadingHTTPServer):
    # Several tabs can request all the graph's JS and CSS in the same burst.
    # The default backlog of five can reset a module load before it reaches us.
    request_queue_size = 64


def listener(home, port, *, edit_budget=False, interactive=False):
    if not 0 <= port <= 65535:
        raise RunError("端口应介于 0 和 65535 之间")
    try:
        server = _MonitorServer(("127.0.0.1", port), _LocalEditor if edit_budget or interactive else Monitor)
    except OSError as exc:
        raise RunError(f"无法监听本机端口 {port}，可用 --port 0 自动选择") from exc
    server.home = Path(home).expanduser().resolve()
    server.interactive = interactive
    if interactive:
        from tenon_runtime.purge import Purge

        server.purge = Purge(server.home)
    server.library = Library(server.home)
    return server


def announce(args, info):
    if args.open:
        import webbrowser

        webbrowser.open(info["url"])
    print(encode(info) if args.json else f"Tenon 证明空间  {info['url']}    PID {info['pid']}", flush=True)


def serve(home, args):
    if args.run and not RUN_ID.fullmatch(args.run):
        raise RunError("运行 ID 格式无效")
    edit_budget = getattr(args, "edit_budget", False)
    interactive = getattr(args, "interactive", False)
    if args.detach:
        cmd = [
            sys.executable,
            "-B",
            "-m",
            "tenon_panel",
            "--json",
            "--port",
            str(args.port),
            "--home",
            str(home),
        ]
        if args.run:
            cmd += ["--run", args.run]
        if edit_budget:
            cmd.append("--edit-budget")
        if interactive:
            cmd.append("--interactive")
        process = subprocess.Popen(
            cmd,
            cwd=Path(__file__).resolve().parents[1],
            start_new_session=True,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )
        with process.stdout as pipe:
            line = pipe.readline()
        if not line:
            raise RunError("本机页面服务启动失败")
        info = json.loads(line)
        if "error" in info:
            raise RunError(info["error"])
        announce(args, info)
        return
    with listener(home, args.port, edit_budget=edit_budget, interactive=interactive) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        if args.run:
            url += "?run=" + args.run
        if interactive:
            from .setup_service import Setup

            server.setup = Setup(server.home)
        announce(args, {"url": url, "pid": os.getpid()})
        if interactive and not server.setup.show(""):
            from tenon_runtime.mathlib_warm import prewarm

            prewarm(home)
        server.serve_forever()
