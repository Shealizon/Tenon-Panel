"""Local proof workspace. Budget edits and interactive actions are opt-in."""

import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
from functools import cache
from pathlib import Path
from tempfile import TemporaryFile
from urllib.parse import unquote, urlsplit

from tenon.plan import ID, unique_keys
from tenon_runtime import budget, role_models, slots
from tenon_runtime.monitor_data import SnapshotUnavailable, definitions, earlier_events, list_runs, snapshot
from tenon_runtime.monitor_library import Library
from tenon_runtime.state import (
    RUN_ID,
    UNPREPARED,
    RunError,
    encode,
    run_path,
)
from tenon_runtime.workspace import (
    ActionConflict,
    ActionDenied,
    InvalidAction,
    control,
    RestartRequired,
    accepted_proof,
    project_operation,
    editable_folder,
    project_owner,
    save_budget,
    validate_settings,
    save_settings,
    visible,
)

from .local_http import LoopbackHandler, LoopbackServer, detached_info

from .assets import ASSETS, WEB as WEB, asset


@cache
def _web_build():
    # Local builds may share a release version. Hash the shipped UI once
    # per server process, never on each poll or from any workspace data.
    digest = hashlib.sha256()
    for name in sorted(
        {file for file, _ in ASSETS.values() if file.endswith((".html", ".js", ".css", ".mjs"))}
    ):
        digest.update(name.encode() + b"\0")
        digest.update((WEB / name).read_bytes())
    return digest.hexdigest()[:20]


class Monitor(LoopbackHandler):
    edit_budget = False

    def log_message(self, *args):
        pass

    def _send(self, code, data, mime="application/json", *, filename=None, content_range=None, digest=None):
        content = data if digest or isinstance(data, bytes) else encode(data).encode()
        # The project transfer controls also depend on the loaded Core.
        build = _web_build() + ("-t" if getattr(self.server, "transfers", None) else "")
        if mime == "text/html":
            content = content.replace(b'data-tenon-build=""', f'data-tenon-build="{build}"'.encode(), 1)
        private = (
            self.command == "POST"
            or self.path.startswith("/api/me/feedback")
            or "/library/rejected/" in self.path
        )
        etag = None if private else '"' + hashlib.sha256(content).hexdigest() + '"'
        if etag and code == 200 and self.headers.get("If-None-Match") == etag:
            code, content = 304, b""
        self.send_response(code)
        if code in (200, 304) and self.path.startswith(("/api/runs", "/api/capabilities")):
            self.send_header("X-Tenon-Build", build)
        self.send_header("Content-Type", mime if filename else mime + "; charset=utf-8")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        if content_range:
            self.send_header("Content-Range", content_range)
        if private:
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
        if digest:
            self.send_header("X-Tenon-SHA256", digest)
            size = content.seek(0, 2)
            content.seek(0)
        else:
            size = len(content)
        self.send_header("Content-Length", str(size))
        self.end_headers()
        if self.command != "HEAD":
            if digest:
                shutil.copyfileobj(content, self.wfile, 1024 * 1024)
            else:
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
            return self._send(200, *asset(path))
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
                    if getattr(self.server, "feedback_uploads", None) and not getattr(
                        setup, "preview", False
                    ):
                        options["feedbackImages"] = True
                    if getattr(self.server, "transfers", None):
                        options["transfer"] = True
                    if setup:
                        options.update(
                            onboarding=True,
                            preview=setup.preview,
                            prefs=setup.prefs(),
                            needsSetup=setup.needs_model(),
                        )
                    options["collections"] = True
                    from tenon_runtime import monitor_data

                    options["targetOutcomes"] = hasattr(monitor_data, "_catalog_outcome")
                    options["max_agents_limit"] = slots.MAX_SLOTS
                    if setup and not setup.preview and getattr(getattr(slots, "host_resources", None), "ENABLED", False):
                        options["hostResources"] = True
                    options["choices"] = role_models.snapshot({}, editable=False, home=self.server.home)[
                        "choices"
                    ]
                return self._send(200, options)
            if self.server.interactive and path.startswith("/api/me/feedback"):
                from tenon_runtime.feedback import inbox

                match = re.fullmatch(r"/api/me/feedback(?:/([1-9][0-9]{0,18})(?:/([0-9]{1,5})\.png)?)?", path)
                if match and not urlsplit(self.path).query and not (setup and setup.preview):
                    number, image = match.groups()
                    if image is not None:
                        return self._send(
                            200, inbox(self.server.home, int(number), image=int(image)), "image/png"
                        )
                    return self._send(200, inbox(self.server.home, int(number) if number else None))
                return self._send(404, {"error": "未找到该资源"})
            if self.server.interactive and path.endswith("/owner"):
                match = re.fullmatch(r"/api/runs/([^/]+)/owner", path)
                if match and RUN_ID.fullmatch(match[1]):
                    from tenon_runtime.monitor_data import owner_activity

                    view = owner_activity(self.server.home, match[1])
                    if view is None:
                        return self._send(403, {"error": "此项目不允许与 Owner 对话"})
                    return self._send(200, view)
            if path == "/api/runs":
                query = urlsplit(self.path).query
                from tenon_runtime import monitor_data

                if (
                    self.server.interactive
                    and query in ("outcomes=1", "outcomes=recent")
                    and hasattr(monitor_data, "_catalog_outcome")
                ):
                    # Only the home page's five recent rows need a verdict here.
                    if query == "outcomes=recent":
                        rows = [item for item in list_runs(self.server.home) if not item.get("archived")]
                        rows.sort(key=lambda item: item.get("updated") or item["created"], reverse=True)
                        ids = {item["id"] for item in rows[:5]}
                        rows = list_runs(self.server.home, outcomes=ids) if ids else []
                    else:
                        rows = list_runs(self.server.home, outcomes=True)
                else:
                    rows = list_runs(self.server.home)
                if not self.server.interactive:
                    for item in rows:
                        item.pop("copy_source", None)
                return self._send(200, rows)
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
                try:
                    view = snapshot(
                        self.server.home,
                        run,
                        edit_budget=self.edit_budget,
                        after=int(cursor[1]) if cursor else 0,
                        interactive=self.server.interactive,
                    )
                except RunError as exc:
                    # A locked journal, invalid registration or unavailable
                    # external volume must not be advertised as a deleted run.
                    try:
                        if not (run_path(self.server.home, run) / "runtime.sqlite3").exists():
                            return self._send(
                                404, {"code": "project_not_found", "error": "未找到可读取的运行记录"}
                            )
                    except RunError:
                        pass
                    raise SnapshotUnavailable("暂时无法读取运行记录") from exc
                return self._send(200, display_labels(self.server.home, run, view))
            if path.startswith(prefix) and "/library" in path:
                run_id, _, endpoint = path[len(prefix) :].partition("/")
                rejected = re.fullmatch(r"library/rejected/([1-9][0-9]{0,17})", endpoint)
                if rejected and self.server.interactive and RUN_ID.fullmatch(run_id):
                    return self._send(200, self.server.library.rejected(run_id, int(rejected[1])))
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
            r"/api/projects/(inspect|pick|template|update|summary|export|open|doctor|quota|claims|delivery|duplicate|transfer)",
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
        elif self.path == "/api/me/feedback/attachments" and self.server.interactive:
            endpoint, limit = "feedback_attachment", 6 * 1024 * 1024
        elif self.path == "/api/me/feedback" and self.server.interactive:
            endpoint, limit = "feedback", 512 * 1024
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
        package = (
            endpoint == "transfer"
            and media == "application/octet-stream"
            and getattr(self.server, "transfers", None)
        )
        if package:
            limit = self.server.transfers.transfer.PACKAGE_LIMIT
        if (not pdf and not package and media != "application/json") or len(
            self.headers.get_all("Content-Type", [])
        ) != 1:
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
            if package:
                return self._project(
                    "transfer",
                    {
                        "package": self.rfile,
                        "size": size,
                        "readonly": self.headers.get("X-Tenon-Read-Only") == "1",
                        "inspect": self.headers.get("X-Tenon-Inspect") == "1",
                        "collection": self.headers.get("X-Tenon-Collection", ""),
                        "expected": self.headers.get("X-Tenon-SHA256", ""),
                        "title": unquote(self.headers.get("X-Tenon-Title", ""), errors="strict"),
                    },
                )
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
            reference_processing = endpoint == "references" and (
                action in ("parse", "deep", "batch_retry")
                or action == "batch"
                and isinstance(data.get("items"), list)
                and any(
                    isinstance(item, dict)
                    and (item.get("action") in ("parse", "deep") or item.get("analyze"))
                    for item in data["items"]
                )
            )
            if (
                setup
                and not setup.preview
                and (
                    (endpoint == "examples" and action != "list")
                    or endpoint in ("create", "action", "quota")
                    or (endpoint == "doctor" and setup.show(""))
                    or (endpoint == "delivery" and action == "note")
                    or (
                        endpoint == "pilot"
                        and (action in ("send", "retry", "confirm_draft", "apply", "organize"))
                    )
                    or reference_processing
                )
                and setup.needs_model()
            ):
                return self._send(
                    409, {"error": "Finish setup first." if self._language() == "en" else "请先完成配置。"}
                )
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
                if (action in ("host_resources", "save_host_resources")
                        and self.headers.get("X-Tenon-Practice") == "1"):
                    return self._send(403, {"error": "Preview only · 仅供预览"})
                try:
                    return self._send(200, self.server.setup.dispatch(data))
                except (OSError, ValueError, TypeError, KeyError, AttributeError, RuntimeError):
                    return self._send(400, {"error": "Setup unavailable. Check your settings and try again."})
            preview = getattr(getattr(self.server, "setup", None), "preview", False)
            if preview or self.headers.get("X-Tenon-Practice") == "1":
                if (
                    reference_processing
                    or (endpoint == "connections" and data.get("action") != "list")
                    or endpoint in ("create", "action", "quota", "open", "doctor", "delivery")
                    or (
                        endpoint == "pilot"
                        and data.get("action") in ("send", "retry", "confirm_draft", "apply", "organize")
                    )
                ):
                    return self._send(
                        403, {"error": "Preview only" if self._language() == "en" else "仅供预览"}
                    )
            if endpoint in ("feedback", "feedback_attachment"):
                if preview or self.headers.get("X-Tenon-Practice") == "1":
                    return self._send(403, {"error": "仅供预览"})
                from tenon_runtime.feedback import collaborate, inbox

                if set(data) == {"search"}:
                    return self._send(200, inbox(self.server.home, query=data["search"]))
                try:
                    if endpoint == "feedback_attachment" or "attachment" in data:
                        uploads = getattr(self.server, "feedback_uploads", None)
                        if not uploads or uploads.home != self.server.home:
                            return self._send(409, {"error": "请更新面板与内核后再提交截图"})
                        if endpoint == "feedback_attachment":
                            return self._send(200, uploads.stage(data))
                        row = uploads.submit(data)
                    else:
                        row = collaborate(self.server.home, data, channel="panel")
                except (OSError, sqlite3.Error):
                    return self._send(503, {"error": "未能保存反馈，请重试"})

                return self._send(200, {"id": row["id"]})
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
                validate_settings(endpoint, data)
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
                    if endpoint == "pilot":
                        result = dispatch(self.server.home, data, language=self._language())
                    else:
                        result = dispatch(self.server.home, data)
                    if endpoint == "presets" and data["action"] == "export":
                        name, content = result
                        return self._send(200, content, "application/zip", filename=name)
                    if endpoint == "pilot" and data.get("action") == "download_file":
                        body, mime, filename = result
                        return self._send(200, body, mime, filename=filename)
                    return self._send(200, result)
                return self._project(endpoint, data)
            except SnapshotUnavailable as exc:
                return self._read_error(exc)
            except RunError as exc:
                if (
                    endpoint == "presets"
                    and data.get("action") == "install_mathlib"
                    and hasattr(exc, "diagnostic")
                ):
                    from .setup_service import mathlib_diagnostic

                    return self._send(
                        400, {"error": "Mathlib 安装失败", "diagnostic": mathlib_diagnostic(exc.diagnostic)}
                    )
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
        if endpoint == "transfer":
            setup = getattr(self.server, "setup", None)
            if setup and setup.show(""):
                return self._send(409, {"error": "请先完成本地环境配置"})
            if not getattr(self.server, "transfers", None):
                raise RunError("请更新 Tenon Core 后重试")
            try:
                result = self.server.transfers.dispatch(data)
            except ActionConflict as exc:
                return self._send(409, {"error": str(exc)})
            except (ConnectionError, TimeoutError):
                raise
            except OSError:
                return self._send(503, {"error": "未能导入项目，请检查可用空间和本机权限"})
            return self._send(200, result)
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
            kind = "Lean 工程" if data["kind"] == "environment" else "项目保存位置"
            if os.name == "nt":
                # Tk owns its main thread in a short-lived, isolated process.
                script = (
                    "import json,sys; from tkinter import filedialog; "
                    "print(json.dumps(filedialog.askdirectory(title=sys.argv[1], mustexist=True)))"
                )
                result = subprocess.run(
                    [sys.executable, "-I", "-c", script, "选择" + kind],
                    capture_output=True,
                    creationflags=subprocess.CREATE_NO_WINDOW,
                    timeout=180,
                )
                if result.returncode:
                    raise RunError("无法打开选择窗口，请粘贴本机目录路径")
                return self._send(200, {"path": json.loads(result.stdout)})
            if sys.platform != "darwin":
                raise RunError("当前系统请粘贴本机目录路径")
            script = f'POSIX path of (choose folder with prompt "选择{kind}")'
            result = subprocess.run(
                ["/usr/bin/osascript", "-e", script], capture_output=True, text=True, timeout=180
            )
            if result.returncode and "-128" not in result.stderr:
                raise RunError("无法打开选择窗口，请粘贴本机目录路径")
            return self._send(200, {"path": result.stdout.rstrip("\n")})
        if endpoint == "create" and "edit" not in data:
            start, thread = data.pop("start", False), data.pop("thread", None)
            # Previous Core versions prepare paused commissions synchronously.
            result = getattr(commission, "submit", commission.create)(
                home,
                data,
                start=start,
                thread=thread,
                language=self._language(),
            )
            return self._send(200, result)
        run_id = data.get("edit" if endpoint == "create" else "id")
        if not isinstance(run_id, str) or not RUN_ID.fullmatch(run_id):
            raise RunError("请选择有效的项目")
        extra = {"update": {"changes"}, "export": {"kind"}, "open": {"where"}}
        optional = {
            "template": {"request_id"},
            "duplicate": {"title", "request_id"},
            "summary": {"citations", "preview"},
            "export": {"parts"}
            if data.get("kind") == "copy"
            else {"citations", "expected_revision", "expected_fingerprint"},
        }
        if endpoint != "create":
            required = {"id"} | extra.get(endpoint, set())
            allowed = required | optional.get(endpoint, set())
            if not required <= set(data) or set(data) - allowed:
                raise RunError("请检查项目参数")
        if endpoint in ("create", "update", "doctor", "quota", "duplicate"):
            verb = "edit" if endpoint == "create" else endpoint
            params = data if verb in ("edit", "duplicate") else data.get("changes", {})
            try:
                return self._send(200, project_operation(home, run_id, verb, params))
            except ActionConflict as exc:
                return self._send(409, {"error": str(exc)})
            except ActionDenied as exc:
                return self._send(403, {"error": str(exc)})
        folder, state, owned = project_owner(home, run_id)
        if not owned:
            return self._send(403, {"error": "仅项目所有者可操作"})
        if endpoint == "template":
            if "request_id" in data:
                if not isinstance(data["request_id"], str):
                    raise RunError("提交编号无效")
                phase = (
                    commission.edit_stage(home, run_id, data["request_id"])
                    if hasattr(commission, "edit_stage")
                    else None
                )
                return self._send(200, {"phase": phase})
            return self._send(200, commission.template(home, run_id))
        if state in UNPREPARED and endpoint not in ("update", "open"):
            raise RunError("工程尚未准备就绪")
        if endpoint in ("summary", "export", "open"):
            from tenon_runtime import monitor_report

            if endpoint == "summary":
                if "preview" in data:
                    guard = data["preview"]
                    if (
                        not hasattr(monitor_report, "preview")
                        or "citations" in data
                        or not isinstance(guard, dict)
                        or set(guard) != {"expected_revision", "expected_fingerprint"}
                    ):
                        raise RunError("请重新打开导出")
                    return self._send(200, monitor_report.preview(home, run_id, **guard))
                if data.get("citations") is True and hasattr(monitor_report, "_citation_index"):
                    summary = monitor_report.summary(home, run_id, with_citations=True)
                    summary["article_preview"] = hasattr(monitor_report, "preview")
                else:
                    summary = monitor_report.summary(home, run_id)
                return self._send(200, dict(summary, folder=str(folder)))
            if endpoint == "export":
                if data["kind"] == "copy" and getattr(self.server, "transfers", None):
                    if "parts" in data and not isinstance(data["parts"], list):
                        raise RunError("请选择要分享的内容")
                    with TemporaryFile() as stream:
                        digest = self.server.transfers.transfer.package(
                            home, run_id, parts=data.get("parts"), out=stream
                        )
                        suffix = ".share.tenon" if "parts" in data else ".tenon"
                        return self._send(
                            200, stream, "application/zip", filename=run_id + suffix, digest=digest
                        )
                if data["kind"] not in (
                    "bundle",
                    "project",
                    "readable",
                    "report",
                    "full",
                    "full-stats",
                    "pdf",
                    "pdf-stats",
                    "tex",
                    "tex-stats",
                ):
                    raise RunError("请选择导出内容")
                options = {k: data[k] for k in optional["export"] if k in data}
                if "citations" in options and not hasattr(monitor_report, "_citation_index"):
                    raise RunError("请更新 Tenon Core 后再导出关联资料")
                if "expected_revision" in options or "expected_fingerprint" in options:
                    from inspect import signature

                    if "expected_revision" not in signature(monitor_report.export).parameters:
                        raise RunError("请更新 Tenon Core 后再导出")
                name, content = monitor_report.export(home, run_id, data["kind"], **options)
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
            if os.name == "nt":
                os.startfile(str(target), "explore")
            elif sys.platform == "darwin":
                subprocess.run(["/usr/bin/open", "-a", "Finder", str(target)], check=True, timeout=10)
            else:
                raise RunError("请复制目录路径后打开")
            return self._send(200, {"ok": True})
        raise RunError("未知的项目操作")

    def _action(self, run_id, data):
        from tenon_runtime.codex import CodexError

        try:
            result = control(self.server.home, run_id, data)
        except InvalidAction as exc:
            return self._send(400, {"error": visible(str(exc))})
        except ActionDenied as exc:
            return self._send(403, {"error": visible(str(exc))})
        except ActionConflict as exc:
            return self._send(409, {"error": visible(str(exc))})
        except RunError as exc:
            return self._read_error(exc)
        except CodexError:
            return self._send(503, {"error": "Owner 暂时无法回复，请检查 Codex 连接"})
        except (OSError, sqlite3.Error, KeyError, ValueError, TypeError, RuntimeError):
            return self._send(503, {"error": "暂时无法完成操作，请检查运行记录"})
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


def attach_workspace(server):
    """Shared by explicit listeners and the first desktop request after Core installation."""
    if server.interactive:
        from tenon_runtime import feedback
        from tenon_runtime.purge import Purge

        from .feedback_uploads import FeedbackUploads
        from .transfers import Transfers, available_core

        if hasattr(feedback, "PanelImage"):
            server.feedback_uploads = FeedbackUploads(server.home)
        server.purge = Purge(server.home)
        if transfer := available_core(getattr(server, "setup", None)):
            server.transfers = Transfers(server.home, transfer)
    # Last: the desktop launcher checks this marker under the setup lock.
    server.library = Library(server.home)


def listener(home, port, *, edit_budget=False, interactive=False):
    if not 0 <= port <= 65535:
        raise RunError("端口应介于 0 和 65535 之间")
    try:
        server = LoopbackServer(("127.0.0.1", port), _LocalEditor if edit_budget or interactive else Monitor)
    except OSError as exc:
        raise RunError(f"无法监听本机端口 {port}，可用 --port 0 自动选择") from exc
    server.home = Path(home).expanduser().resolve()
    server.interactive = interactive
    attach_workspace(server)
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
    if interactive:
        # Full-access sessions share the desktop. Read-only and budget-only
        # sessions must never reuse a server with broader permissions.
        from .launcher import main as desktop

        argv = ["--home", str(home), "--port", str(args.port)]
        if args.run:
            argv += ["--run", args.run]
        if not args.open:
            argv.append("--no-browser")
        if args.detach:
            argv.append("--detach")
        if args.json:
            argv.append("--json")
        try:
            desktop(argv, propagate=True)
        except RuntimeError as exc:
            raise RunError(str(exc)) from exc
        return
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
        try:
            info = detached_info(cmd, cwd=Path(__file__).resolve().parents[1])
        except (OSError, RuntimeError) as exc:
            raise RunError(str(exc)) from exc
        announce(args, info)
        return
    with listener(home, args.port, edit_budget=edit_budget, interactive=interactive) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        if args.run:
            url += "?run=" + args.run
        announce(args, {"url": url, "pid": os.getpid()})
        server.serve_forever()
