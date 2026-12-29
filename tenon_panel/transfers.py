"""Interactive, one-at-a-time imports. No persistent queue or automatic resume."""

from inspect import signature
import os
import re
import secrets
import threading
from tempfile import TemporaryFile

from tenon_runtime.state import RunError
from tenon_runtime.workspace import ActionConflict, visible


def available_core(setup):
    if getattr(setup, "preview", False) or os.getenv("TENON_TOKEN_FILE"):
        return None
    try:
        from tenon_runtime import transfer
    except ImportError:
        return None
    # Never send a selection to a legacy Core that can only emit full archives.
    return transfer if callable(getattr(transfer, "available", None)) else None


class Transfers:
    def __init__(self, home, transfer):
        self.home, self.transfer = home, transfer
        self.lock = threading.Lock()
        self.status = {}
        self.pending = None
        self.confirmed = None

    def dispatch(self, data):
        if set(data) == {"id"}:
            return {"parts": self.transfer.available(self.home, data["id"])}
        with self.lock:
            job = data.get("job")
            if set(data) == {"job"} and job and job in (self.status.get("job"), self.confirmed):
                return self.status.copy()
            title = data.get("title", "")
            if not isinstance(title, str) or len(title) > 80 or (title and not title.isprintable()):
                raise RunError("请输入有效的项目名称")
            collection = data.get("collection", "")
            if (
                not isinstance(collection, str)
                or collection
                and not re.fullmatch(r"[a-f0-9]{32}", collection)
            ):
                raise RunError("请选择本工作区的项目集")
            if "confirm" in data:
                if (
                    not job
                    or type(data["confirm"]) is not bool
                    or data.keys() - {"job", "confirm", "title", "collection"}
                ):
                    raise RunError("请重新选择项目包")
                # Retried confirmations and status queries must follow the same import.
                if job == self.confirmed and data["confirm"]:
                    return self.status.copy()
                if not self.pending or job != self.status["job"]:
                    raise ActionConflict("检查已过期，请重新选择项目包")
                payload, expected, timer = self.pending
                self.pending = None
                timer.cancel()
                if not data["confirm"]:
                    payload.close()
                    self.status = {}
                    return {}
                return self._start(payload, expected, title, collection, confirmed=job)
            if data.keys() - {"collection", "expected", "title", "readonly", "inspect"} != {
                "package",
                "size",
            } or not hasattr(data["package"], "read"):
                raise RunError("请选择项目包或刷新项目列表")
            if self.status.get("running"):
                raise ActionConflict("正在导入其他项目，请稍后再试")
            inspect = data.get("inspect", False)
            if inspect and "inspect_only" not in signature(self.transfer.unpack).parameters:
                raise RunError("请更新 Tenon Core 后重试")
            remaining = data["size"]
            if not 0 < remaining <= self.transfer.PACKAGE_LIMIT:
                raise RunError("项目包为空或超过 2 GiB")
            payload = TemporaryFile()
            try:
                while remaining:
                    chunk = data["package"].read(min(remaining, 1024 * 1024))
                    if not chunk:
                        raise RunError("未收到完整的项目包")
                    payload.write(chunk)
                    remaining -= len(chunk)
            except BaseException:
                payload.close()
                raise
            if self.pending:
                self._discard()
            return self._start(
                payload,
                data.get("expected", ""),
                title,
                collection,
                readonly=inspect or data.get("readonly", False),
                inspect=inspect,
            )

    def _start(self, payload, expected, title, collection, *, readonly=False, inspect=False, confirmed=None):
        self.confirmed = confirmed
        self.status = dict(job=secrets.token_hex(16), running=True, phase="check")
        options = dict(
            expected=expected, title=title.strip() or None, collection=collection, readonly=readonly
        )
        if inspect:
            options["inspect_only"] = True
        try:
            threading.Thread(
                target=self._receive, args=(payload, options), name="tenon-import", daemon=True
            ).start()
        except BaseException:
            payload.close()
            self.status = {}
            self.confirmed = None
            raise
        return self.status.copy()

    def _discard(self):
        payload, _, timer = self.pending
        self.pending = None
        timer.cancel()
        payload.close()
        self.status = {}

    def _expire(self, job):
        with self.lock:
            if self.pending and self.status["job"] == job:
                self._discard()

    def _receive(self, payload, options):
        def update(phase):
            with self.lock:
                self.status["phase"] = phase

        try:
            result = self.transfer.unpack(self.home, payload, progress=update, **options)
        except RunError as exc:
            result = {"error": visible(str(exc))}
        except Exception:
            result = {"error": "未能导入项目，请检查可用空间和本机权限"}
        with self.lock:
            if result.get("confirm") and options.get("inspect_only"):
                timer = threading.Timer(600, self._expire, args=(self.status["job"],))
                timer.daemon = True
                self.pending = payload, options["expected"], timer
                timer.start()
            else:
                payload.close()
            self.status.update(result, running=False)
