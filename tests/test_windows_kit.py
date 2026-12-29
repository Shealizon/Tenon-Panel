"""Offline Windows regressions. No listeners, child processes or user profiles."""

from contextlib import nullcontext
from email.message import Message
import importlib.util
import io
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from tenon_panel import launcher
from tenon_panel.server import _LocalEditor
from tenon_panel.transfers import Transfers
from tenon_runtime.state import RunError

spec = importlib.util.spec_from_file_location("windows_kit", Path(__file__).parents[1] / "scripts/windows.py")
windows = importlib.util.module_from_spec(spec)
spec.loader.exec_module(windows)


class WindowsKitTests(unittest.TestCase):
    def test_check_isolates_profiles_and_preserves_lean_discovery(self):
        with (
            TemporaryDirectory() as tmp,
            patch.object(windows, "HERE", Path(tmp)),
            patch.dict(
                os.environ,
                LOCALAPPDATA="local-profile",
                TENON_TOOLS_HOME="managed-tools",
                TENON_FEEDBACK_HOME="private-feedback",
                TENON_TOKEN_FILE="private-token",
            ),
            patch.object(windows.subprocess, "run") as run,
            patch("builtins.print"),
        ):
            run.return_value.returncode = 0
            for lean in (False, True):
                run.reset_mock()
                self.assertEqual(windows.check(["app/build/Scripts/python.exe"], lean), 0)
                self.assertEqual(run.call_count, 4)
                for call in run.call_args_list:
                    env = call.kwargs["env"]
                    native = lean and "-c" in call.args[0]
                    self.assertEqual(env["LOCALAPPDATA"] == "local-profile", native)
                    self.assertEqual(env["TENON_TOOLS_HOME"] == "managed-tools", native)
                    self.assertEqual(env["TENON_FEEDBACK_HOME"], "local")
                    self.assertNotIn("TENON_TOKEN_FILE", env)
                self.assertNotIn("private", (Path(tmp) / "windows-check.txt").read_text())

    def test_same_release_different_build_never_silently_opens_old_panel(self):
        build = "py312-" + "a" * 16
        owner = dict(running=True, reused=True, version=launcher.__version__)
        opts = SimpleNamespace(preview=False, home=Path.cwd(), detach=False, status=False, stop=False)
        with (
            patch.object(sys, "platform", "win32"),
            patch.object(sys, "prefix", build),
            patch.object(launcher, "endpoint", return_value=None),
            patch.object(launcher, "reserve", return_value=nullcontext(owner)),
            patch.object(launcher, "_announce") as announce,
            patch.object(launcher, "DesktopServer", side_effect=AssertionError("no server")),
        ):
            for old in (None, "py312-" + "b" * 16):
                if old:
                    owner["build"] = old
                with self.assertRaisesRegex(RuntimeError, "Start.cmd stop"):
                    launcher._launch(opts)
            announce.assert_not_called()
            opts.status = True
            launcher._launch(opts)
            opts.status = False
            owner["build"] = build
            launcher._launch(opts)
            self.assertEqual(announce.call_count, 2)

    def request(self, path, payload, media):
        editor = object.__new__(_LocalEditor)
        editor.server = SimpleNamespace(home=None, interactive=True, server_port=1234)
        editor.path = path
        editor.rfile = io.BytesIO(payload)
        editor.headers = Message()
        editor.headers["Host"] = "127.0.0.1:1234"
        editor.headers["Origin"] = "http://127.0.0.1:1234"
        editor.headers["Content-Type"] = media
        editor.headers["Content-Length"] = str(len(payload))
        editor._send = lambda status, data: (status, data)
        return editor

    def test_mathlib_first_use_returns_only_safe_diagnostic(self):
        editor = self.request("/api/presets", b'{"action":"install_mathlib"}', "application/json")
        error = RunError("private path")
        info = dict(stage="unpack", reason="locked", exit_code=32)
        error.diagnostic = dict(info, trace="private path")
        with patch("tenon_runtime.presets.dispatch", side_effect=error):
            status, result = editor._post()
        self.assertEqual(status, 400)
        self.assertEqual(result["diagnostic"], info)
        self.assertNotIn("private", json.dumps(result))
        error.diagnostic = dict(info, reason="private error", trace="private path")
        editor.rfile.seek(0)
        with patch("tenon_runtime.presets.dispatch", side_effect=error):
            self.assertEqual(editor._post(), (400, {"error": "Mathlib 安装失败", "diagnostic": {}}))

    def test_upload_storage_errors_are_not_network_failures(self):
        queue = Transfers(None, SimpleNamespace(PACKAGE_LIMIT=1024))
        with patch("tenon_panel.transfers.TemporaryFile") as spool:
            for exc in (PermissionError("private path"), OSError(28, "private disk")):
                editor = self.request("/api/projects/transfer", b"data", "application/octet-stream")
                editor.server.transfers = queue
                if isinstance(exc, PermissionError):
                    spool.side_effect = exc
                else:
                    spool.side_effect = None
                    spool.return_value.write.side_effect = exc
                status, response = editor._post()
                self.assertEqual(status, 503)
                self.assertNotIn("private", response["error"])
                self.assertFalse(queue.status)
            spool.return_value.close.assert_called_once()
