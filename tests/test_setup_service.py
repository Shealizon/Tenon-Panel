"""Exercise desktop setup with private homes, simulated downloads and local protocol peers."""

from contextlib import ExitStack
import hashlib
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
import shlex
import sys
import tarfile
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
import zipfile

from tenon_panel import setup_service as setup
from tenon_panel.launcher import Bootstrap, DesktopServer
from tenon_runtime import api_client, codex_login, commission, connections, preferences


PREFS = dict(max_agents=3, lean_slots=2, max_turns=17, preset="performance")
SECRET = "setup-test-only"

# Only account and model-list messages are implemented. No turn can be started.
CODEX = """
import json, os, sys
from pathlib import Path
profile = Path(os.environ['CODEX_HOME'])
assert profile.is_relative_to(Path.home() / 'workspace' / 'codex')
if sys.argv[-2:] == ['login', 'status']:
    sys.exit(0 if (profile / 'auth.json').is_file() else 1)
assert sys.argv[1] == 'app-server'
def send(**message):
    print(json.dumps(message), flush=True)
for line in sys.stdin:
    call = json.loads(line)
    if 'id' not in call:
        continue
    method = call['method']
    if method == 'initialize':
        result = {}
    elif method == 'account/login/start':
        assert call['params']['type'] == 'chatgpt'
        (profile / 'auth.json').write_text('setup-test-only')
        result = dict(type='chatgpt', loginId='local', authUrl='https://auth.openai.com/test')
    elif method == 'account/read':
        assert call["params"] == {"refreshToken": False}
        result = dict(account=dict(type='chatgpt', email='scientist+lab@example.invalid', internal='setup-test-only'))
    elif method == 'model/list':
        assert not call['params']['includeHidden']
        result = dict(data=[
            dict(model='gpt-6.3-astra', hidden=True),
            dict(model='gpt-5.1-mini', isDefault=True),
            dict(model='gpt-5.4', supportedReasoningEfforts=[dict(reasoningEffort='high')]),
        ])
    else:
        raise AssertionError(method)
    send(id=call['id'], result=result)
    if method == 'account/login/start':
        send(method='account/login/completed', params=dict(loginId='local', success=True))
"""


class ModelCatalog(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.server.requests.append((self.path, self.headers.get("Authorization")))
        data = json.dumps(dict(data=[dict(id="gpt-5-mini"), dict(id="gpt-5.2", reasoning_efforts=["high"])]))
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data.encode())


def response(data, status=200):
    body = io.BytesIO(data)
    body.status = status
    return body


class SetupTests(unittest.TestCase):
    def setUp(self):
        stack = self.stack = ExitStack()
        self.addCleanup(stack.close)
        root = self.root = Path(stack.enter_context(tempfile.TemporaryDirectory())).resolve()
        self.tools = root / "tools"
        self.home = root / "workspace"
        self.home.mkdir()
        self.bin = root / "bin"
        self.bin.mkdir()
        self.codex = self.bin / "codex"
        env = dict(
            HOME=str(root),
            PATH=str(self.bin),
            TENON_HOME=str(self.home),
            CODEX_HOME=str(root / "cli"),
            TENON_TOOLS_HOME=str(self.tools),
            TENON_CODEX=str(self.codex),
            ELAN_HOME=str(root / "elan"),
        )
        stack.enter_context(patch.dict(os.environ, env, clear=True))
        stack.enter_context(patch.object(setup, "ROOT", self.tools))
        stack.enter_context(patch.object(setup, "CODEX_APP", str(self.codex)))
        stack.enter_context(patch.object(setup, "CODEX_APPS", ()))
        self.open = stack.enter_context(
            patch.object(setup, "urlopen", side_effect=AssertionError("no network"))
        )
        self.vault = stack.enter_context(patch.object(connections, "_vault"))
        self.paid = stack.enter_context(
            patch.object(api_client, "probe", side_effect=AssertionError("no inference"))
        )
        self.prepare_example = stack.enter_context(patch("tenon_panel.examples._prepare"))
        self.setup = setup.Setup(self.home)
        self.addCleanup(self.stop)

    def stop(self):
        if self.setup.busy:
            self.setup.dispatch({"action": "stop"})
            self.wait()
        self.paid.assert_not_called()

    def wait(self):
        deadline = time.monotonic() + 5
        while self.setup.busy and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertFalse(self.setup.busy)
        return self.setup.state()

    def serve(self, server):
        thread = threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join, 3)
        self.addCleanup(server.shutdown)
        return server.server_port

    def panel(self):
        server = DesktopServer(("127.0.0.1", 0), Bootstrap)
        server.setup, server.home, server.interactive = self.setup, self.home, True
        self.port = self.serve(server)
        return server

    def capabilities(self, status=200):
        conn = HTTPConnection("127.0.0.1", self.port, timeout=8)
        try:
            conn.request("GET", "/api/capabilities")
            response = conn.getresponse()
            self.assertEqual(response.status, status)
            return json.loads(response.read())
        finally:
            conn.close()

    def test_desktop_transfer_on_cold_start_and_first_install(self):
        from concurrent.futures import ThreadPoolExecutor

        self.panel()
        self.assertTrue(self.capabilities()["transfer"])
        with patch("tenon_panel.launcher.core_ready", return_value=False):
            server = self.panel()
            self.assertEqual(self.capabilities(503), {"code": "setup_pending"})
            for path in ("/api/runs", "/api/runs/20261214-001122-0123456789?after=8"):
                conn = HTTPConnection("127.0.0.1", self.port, timeout=3)
                try:
                    conn.request("GET", path)
                    response = conn.getresponse()
                    self.assertEqual(response.status, 503)
                    self.assertEqual(json.loads(response.read()), {"code": "setup_pending"})
                    self.assertEqual(response.headers["Cache-Control"], "no-store")
                finally:
                    conn.close()
            self.assertFalse(hasattr(server, "library"))
        with ThreadPoolExecutor(4) as pool:
            states = list(pool.map(lambda _: (self.capabilities(), server.transfers), range(4)))
        self.assertTrue(all(s["transfer"] and service is server.transfers for s, service in states))
        self.assertTrue(server.purge and server.library)
        self.post("import", endpoint="projects/transfer", expected=409)

    def test_migration_unavailable_for_preview_participant_and_old_core(self):
        from tenon_runtime import transfer
        from tenon_panel.server import listener

        self.setup.preview = True
        self.panel()
        self.assertNotIn("transfer", self.capabilities())
        self.setup.preview = False
        with patch.dict(os.environ, TENON_TOKEN_FILE="participant"):
            self.panel()
            self.assertNotIn("transfer", self.capabilities())
        with patch.object(transfer, "available", None, create=True):
            self.panel()
            self.assertNotIn("transfer", self.capabilities())
        with listener(self.home, 0) as readonly:
            self.assertFalse(hasattr(readonly, "transfers"))

    def post(self, action, *, endpoint="setup", expected=200, origin=None, **data):
        conn = HTTPConnection("127.0.0.1", self.port, timeout=8)
        try:
            headers = {
                "Content-Type": "application/json",
                "Origin": origin or f"http://127.0.0.1:{self.port}",
            }
            conn.request("POST", "/api/" + endpoint, json.dumps(dict(action=action, **data)), headers)
            result = conn.getresponse()
            raw = result.read().decode()
            self.assertNotIn(SECRET, raw)
            self.assertEqual(result.status, expected, raw)
            return json.loads(raw)
        finally:
            conn.close()

    def test_deferred_account_allows_local_import_only_after_verification(self):
        self.panel()
        self.post("defer", prefs=PREFS, expected=400)
        self.setup.verified = True
        with patch.dict(os.environ, TENON_TOKEN_FILE="participant"):
            self.post("defer", prefs=PREFS, expected=400)
        self.assertTrue(self.post("state")["canDefer"])
        self.post("defer", prefs=PREFS)
        self.assertTrue(self.capabilities()["needsSetup"])
        self.assertTrue(self.capabilities()["transfer"])
        self.assertFalse((self.home / "connections.json").exists())
        restarted = setup.Setup(self.home)
        self.assertFalse(restarted.show(""))
        self.assertTrue(restarted.needs_model())
        self.assertTrue(restarted.show("setup=1"))
        self.post("save_preferences", prefs=PREFS, expected=400)
        self.post("defer", prefs=PREFS, expected=400)
        self.post("create", endpoint="projects", expected=409)
        self.post("send", endpoint="pilot", expected=409)
        self.post("resume", endpoint="runs/20261214-001122-0123456789/action", expected=409)
        self.post("refresh", endpoint="projects/quota", expected=409)

    def test_browsing_before_setup_cannot_start_a_live_task(self):
        self.panel()
        self.assertTrue(self.setup.show(""))
        for op in ("send", "retry", "confirm_draft", "organize"):
            self.post(op, endpoint="pilot", expected=409)
        self.post("create", endpoint="projects", expected=409)
        self.post("import", endpoint="examples", key="even", expected=409)
        self.post("state")

    def test_manifest_and_input_validation(self):
        for system in ("Darwin", "Linux", "Windows"):
            for machine in ("arm64", "AMD64"):
                with (
                    patch.object(setup.platform, "system", return_value=system),
                    patch.object(setup.platform, "machine", return_value=machine),
                ):
                    for key in ("elan", "codex"):
                        name, spec = setup.package_spec(key)
                        if system == "Windows":
                            self.assertTrue(name.endswith(".zip"))
                        self.assertTrue(spec["url"].startswith("https://github.com/"))
                        self.assertTrue(spec["url"].endswith("/" + name))
                        self.assertRegex(spec["sha256"], "^[0-9a-f]{64}$")
                        self.assertGreater(spec["bytes"], 0)
        self.panel()
        self.post("install", keys=["core"], url="https://example.invalid", expected=400)
        self.post("install", keys=["other"], expected=400)
        self.post("install", keys="lean", expected=400)
        self.post("check", origin="https://example.invalid", expected=403)
        self.assertFalse(self.tools.exists())
        self.open.assert_not_called()

    @staticmethod
    def core_wheel(dest, *, version=setup.__version__, bad=""):
        with zipfile.ZipFile(dest, "w") as wheel:
            if bad != "missing":
                for name in (
                    "tenon_runtime/__init__.py",
                    "tenon_runtime/cli.py",
                    "tenon/portable.py",
                    "tenon/Probe.lean",
                    "tenon/ProofUse.lean.inc",
                ):
                    wheel.writestr(name, "# fixture")
            wheel.writestr("tenon_runtime/version.py", f'__version__ = "{version}"')
            if "/" in bad:
                wheel.writestr(bad, "no")

    def test_core_checksum_and_permanent_install(self):
        folder = self.root / "bundle/tenon_panel"
        folder.mkdir(parents=True)
        archive = folder.parent / setup.CORE_WHEEL
        self.core_wheel(archive)
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        (folder.parent / "core.json").write_text(json.dumps(dict(file=archive.name, sha256=digest)))
        with patch.object(setup, "HERE", folder), patch.object(setup, "activate") as activate:
            original = archive.read_bytes()
            archive.write_bytes(original + b"corrupted")
            with self.assertRaisesRegex(ValueError, "checksum"):
                self.setup.install_core()
            activate.assert_not_called()
            self.assertFalse(self.tools.exists())
            archive.write_bytes(original)
            self.setup.install("core")
            self.assertEqual((setup.core_path() / ".ready").read_text(), digest)
            activate.assert_called_with(setup.core_path())
        self.open.assert_not_called()

    def test_panel_only_release_resume_and_offline_pin(self):
        panel = self.root / "site/tenon_panel"
        panel.mkdir(parents=True)
        data = io.BytesIO()
        self.core_wheel(data)
        payload = data.getvalue()
        digest = hashlib.sha256(payload).hexdigest()
        (panel / "installers.json").write_text(
            json.dumps(
                {setup.CORE_WHEEL: dict(sha256=digest, bytes=len(payload), url="https://example.invalid/")}
            )
        )
        with patch.object(setup, "HERE", panel), patch.object(setup, "activate"):
            self.open.side_effect = [response(payload[:31]), response(payload[31:], 206)]
            with self.assertRaisesRegex(RuntimeError, "download"):
                self.setup.install_core()
            self.assertFalse(setup.core_path().exists())
            offline = self.tools / "downloads" / setup.CORE_WHEEL
            offline.write_bytes(b"x" * len(payload))
            with self.assertRaisesRegex(ValueError, "offline"):
                self.setup.install_core()
            self.assertTrue(offline.exists())
            offline.unlink()
            self.setup.install_core()
            req = self.open.call_args.args[0]
            self.assertEqual(req.get_header("Range"), "bytes=31-")
            self.assertEqual(
                req.full_url,
                f"https://github.com/Shealizon/Tenon/releases/download/v{setup.__version__}/{setup.CORE_WHEEL}",
            )
            self.assertEqual((setup.core_path() / ".ready").read_text(), digest)

    def test_reject_incomplete_wrong_version_or_unsafe_core_before_publish(self):
        panel = self.root / "app/tenon_panel"
        panel.mkdir(parents=True)
        archive = panel.parent / setup.CORE_WHEEL
        with patch.object(setup, "HERE", panel), patch.object(setup, "activate") as activate:
            for bad in ("missing", "version", "../outside", "tenon/../../escape"):
                with self.subTest(bad=bad):
                    version = "0.1.0" if bad == "version" else setup.__version__
                    self.core_wheel(archive, version=version, bad=bad)
                    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
                    (panel.parent / "core.json").write_text(
                        json.dumps(dict(file=archive.name, sha256=digest))
                    )
                    with self.assertRaisesRegex(ValueError, "version"):
                        self.setup.install_core()
                    self.assertFalse(setup.core_path().exists())
            activate.assert_not_called()
            self.open.assert_not_called()

    def manifest(self, payload):
        name, spec = setup.package_spec("codex")
        spec.update(sha256=hashlib.sha256(payload).hexdigest(), bytes=len(payload))
        self.stack.enter_context(patch.object(setup, "package_spec", return_value=(name, spec)))
        self.open.side_effect = None
        self.tools.mkdir(exist_ok=True)
        return self.tools / "downloads" / (spec["sha256"] + ".part")

    def test_download_range_restart_cache_and_checksum(self):
        data = b"archived package"
        path = self.manifest(data)
        path.parent.mkdir()
        for status in (206, 200):
            path.write_bytes(data[:3])
            self.open.return_value = response(data[3:] if status == 206 else data, status)
            result, _ = self.setup.download("codex")
            self.assertEqual(self.open.call_args.args[0].get_header("Range"), "bytes=3-")
            self.assertEqual(result.read_bytes(), data)
            self.assertEqual(self.setup.rows["codex"]["done"], len(data))
        self.open.reset_mock()
        self.setup.download("codex")
        self.open.assert_not_called()
        path.write_bytes(b"X" * len(data))
        with self.assertRaisesRegex(ValueError, "checksum"):
            self.setup.download("codex")
        self.assertFalse(path.exists())

    def test_windows_install_verified_bundle_and_elan(self):
        with patch.object(setup.platform, "system", return_value="Windows"):
            for key in ("codex", "elan"):
                name, _ = setup.package_spec(key)
                raw = io.BytesIO()
                with zipfile.ZipFile(raw, "w") as archive:
                    archive.writestr("elan-init.exe" if key == "elan" else name[:-4], b"binary")
                    archive.writestr("bin/codex-exec-server.exe", b"helper")
                archive_file = self.root / name
                archive_file.write_bytes(raw.getvalue())
                with (
                    patch.object(self.setup, "download", return_value=(archive_file, name[:-4])),
                    patch.object(self.setup, "command") as command,
                    patch.object(setup, "WINDOWS", True),
                    patch.object(self.setup, "probe_codex") as probe,
                ):
                    self.setup.install(key)
                    if key == "codex":
                        probe.assert_called_once()
                    if key == "elan":
                        self.assertTrue(command.call_args.args[0][0].endswith("elan-init.exe"))
                    else:
                        self.assertEqual((self.tools / "bin/codex.exe").read_bytes(), b"binary")
                        self.assertEqual(
                            (self.tools / "bin/bin/codex-exec-server.exe").read_bytes(), b"helper"
                        )
                        self.assertEqual(os.environ["TENON_CODEX"], str(self.tools / "bin" / "codex.exe"))

    def test_local_and_managed_cli_switch_only_after_probe_and_remember_selection(self):
        self.codex.write_text("#!/bin/sh\necho local\n")
        self.codex.chmod(0o700)
        managed = self.tools / "bin/codex"
        managed.parent.mkdir(parents=True)
        managed.write_text("#!/bin/sh\nexit 1\n")
        managed.chmod(0o700)
        self.stack.enter_context(patch.object(setup, "core_ready", return_value=None))
        self.setup.check()
        self.assertEqual(self.setup.rows["codex"]["source"], "local")

        def switch(which):
            self.setup.dispatch(dict(action="install", keys=["codex"], source=which))
            return self.wait()["rows"]["codex"]

        failed = switch("managed")
        self.assertTrue(failed["switch_failed"])
        self.assertEqual(failed["status"], "ready")
        self.assertEqual(setup.codex(), str(self.codex))
        managed.write_text("#!/bin/sh\necho managed\n")
        self.assertEqual(switch("managed")["source"], "managed")
        self.assertEqual(setup.codex(), str(managed))
        self.assertEqual(switch("local")["source"], "local")
        os.environ.pop("TENON_CODEX")
        setup.environment()
        self.assertEqual(setup.codex(), str(self.codex))
        self.assertFalse((self.root / "cli").exists())
        self.open.assert_not_called()
        self.vault.assert_not_called()

    def test_finder_can_find_mactex_without_overriding_user_tools(self):
        texbin = str(Path("/Library/TeX/texbin"))
        with patch.object(setup, "WINDOWS", False), patch.object(sys, "platform", "linux"):
            setup.environment()
            self.assertNotIn(texbin, os.get_exec_path())
        with patch.object(setup, "WINDOWS", False), patch.object(sys, "platform", "darwin"):
            setup.environment()
            setup.environment()
            paths = os.get_exec_path()
            self.assertEqual(paths.count(texbin), 1)
            self.assertLess(paths.index(str(self.bin)), paths.index(texbin))

    def test_panel_only_local_cli_when_managed_path_is_stale(self):
        self.codex.write_text("#!/bin/sh\necho 'codex-cli 1'\n")
        self.codex.chmod(0o700)
        os.environ["TENON_CODEX"] = str(setup.managed_codex())
        with (
            patch.object(setup, "core_ready", return_value=""),
            patch.object(self.setup, "verify_lean") as lean,
        ):
            self.panel()
            self.post("check")
            row = self.wait()["rows"]["codex"]
            self.assertEqual(row["status"], "missing")
            self.assertTrue(row["has_local"])
            self.post("install", keys=["codex"], source="local")
            row = self.wait()["rows"]["codex"]
            self.assertEqual((row["source"], row["status"]), ("local", "ready"))
            self.assertEqual(setup.codex(), str(self.codex))
            self.assertTrue((self.tools / "use-local-codex").is_file())
            self.assertFalse(setup.managed_codex().exists())
            os.environ["TENON_CODEX"] = str(setup.managed_codex())
            setup.environment()
            self.assertEqual(setup.codex(), str(self.codex))
            self.assertFalse((self.root / "cli").exists())
            self.open.assert_not_called()
            self.vault.assert_not_called()
            lean.assert_not_called()

    def test_windows_local_cli_probe_before_switch_is_offline_and_isolated(self):
        from tenon_runtime.codex import CodexError

        self.setup.preview = True
        self.setup.checked = self.setup.verified = True
        local = self.root / "Programs/Codex/codex.exe"
        managed = self.tools / "bin/codex.exe"
        os.environ.update(LOCALAPPDATA=str(self.root), TENON_CODEX=str(managed))
        for tool in (managed, local):
            tool.parent.mkdir(parents=True)
            tool.write_text("#!/bin/sh\necho 'codex-cli 1'\n")
            tool.chmod(0o700)
        with (
            patch.object(setup, "WINDOWS", True),
            patch("tenon_runtime.codex.Codex") as ctor,
            patch.object(self.setup, "verify_lean") as lean,
        ):
            client = ctor.return_value.__enter__.return_value
            self.setup.check_codex(True)
            self.assertTrue(self.setup.rows["codex"]["has_local"])
            client._open_thread.side_effect = CodexError("old", "unsupported_protocol")
            for failed, expected in ((True, managed), (False, local)):
                self.setup.dispatch(dict(action="install", keys=["codex"], source="local"))
                state = self.wait()
                self.assertEqual(state["rows"]["codex"].get("switch_failed", False), failed)
                self.assertEqual(setup.codex(), str(expected))
                self.assertEqual((self.tools / "use-local-codex").exists(), not failed)
                self.assertTrue(state["verified"])
                client._open_thread.side_effect = None
            self.assertEqual(ctor.call_count, 3)
            self.assertFalse(Path(ctor.call_args.kwargs["home"]).exists())
            self.assertFalse((self.root / "cli").exists())
            client.turn.assert_not_called()
            lean.assert_not_called()
        self.open.assert_not_called()
        self.vault.assert_not_called()

    def test_explicit_cli_overrides_persisted_source(self):
        self.tools.mkdir()
        (self.tools / "use-local-codex").touch()
        admin = self.bin / "admin"
        for tool in (self.codex, admin, setup.managed_codex()):
            tool.parent.mkdir(exist_ok=True)
            tool.write_text("#!/bin/sh\nexit 1\n")
            tool.chmod(0o700)
        for selection in (str(admin), "admin"):
            os.environ["TENON_CODEX"] = selection
            setup.environment()
            self.assertEqual(setup.codex(), str(admin))

    def test_install_only_the_named_executable(self):
        buf = io.BytesIO()
        script = b"#!/bin/sh\necho offline-codex\n"
        with tarfile.open(fileobj=buf, mode="w:gz") as tar:
            for name in ("unused.txt", "payload/codex"):
                member = tarfile.TarInfo(name)
                member.size = len(script)
                tar.addfile(member, io.BytesIO(script))
        raw = buf.getvalue()
        self.manifest(raw)
        self.open.return_value = response(raw)
        self.setup.install("codex")
        binary = self.tools / "bin/codex"
        self.assertEqual(binary.read_bytes(), script)
        self.assertTrue(os.access(binary, os.X_OK))
        self.assertFalse(list(self.tools.rglob("unused.txt")))
        self.assertEqual(self.setup.rows["codex"]["status"], "ready")

    def test_pause_resume_and_stop_during_download(self):
        data = b"x" * 200000
        self.manifest(data)
        for action in ("resume", "stop"):
            self.setup = setup.Setup(self.home)
            self.setup.checked = True
            self.setup.update("codex", "missing")
            started, release = threading.Event(), threading.Event()
            original = self.setup.progress

            def progress(*args):
                original(*args)
                started.set()
                release.wait(3)

            self.open.return_value = response(data)
            with (
                patch.object(self.setup, "progress", side_effect=progress),
                patch.object(self.setup, "install", side_effect=self.setup.download),
                patch.object(self.setup, "check", side_effect=lambda: self.setup.update("codex", "ready")),
            ):
                self.setup.dispatch(dict(action="install", keys=["codex"]))
                self.assertTrue(started.wait(2))
                paused = self.setup.dispatch(dict(action="pause"))
                self.assertTrue(paused["paused"])
                self.assertLess(paused["rows"]["codex"]["done"], len(data))
                self.setup.dispatch(dict(action="install", keys=["codex"]))
                release.set()
                self.setup.dispatch(dict(action=action))
                self.assertFalse(self.wait()["paused"])
                self.assertEqual(self.setup.cancel.is_set(), action == "stop")
            (downloaded,) = (self.tools / "downloads").glob("*.part")
            if action == "resume":
                self.assertEqual(downloaded.read_bytes(), data)
                downloaded.unlink()
            else:
                self.assertLess(downloaded.stat().st_size, len(data))
        self.assertEqual(self.open.call_count, 2)

    def test_lean_install_includes_elan_and_checks_the_pinned_version(self):
        # Simulate a full dependency pass. Never invoke a host elan shim or an installer.
        installed = set()

        def inspect(argv):
            if argv == ["elan", "--version"] and "elan" in installed:
                return "elan 4.5.0"
            if argv == ["elan", "toolchain", "list"] and "lean" in installed:
                return setup.CHAIN + " (default)"
            if argv[:3] == ["elan", "run", setup.CHAIN] and "lean" in installed:
                return "Lean (version 4.35.0, test)" if argv[3] == "lean" else "Lake 5.0"
            return ""

        def command(argv, cwd):
            self.assertEqual(argv, ["elan", "run", setup.CHAIN, "lean", "Check.lean"])
            self.assertIn(":= rfl", (cwd / "Check.lean").read_text())

        with (
            patch.object(setup, "inspect", side_effect=inspect),
            patch.object(setup.shutil, "which", return_value=None),
            patch.object(self.setup, "install", side_effect=installed.add) as install,
            patch.object(self.setup, "command", side_effect=command) as verify,
        ):
            self.setup.dispatch(dict(action="install", keys=["lean"]))
            final = self.wait()
            self.assertEqual([call.args[0] for call in install.call_args_list], ["elan", "lean"])
            self.assertTrue(final["verified"], final)
            verify.assert_called_once()
            verify.side_effect = setup.CommandError(17, io.BytesIO(SECRET.encode()))
            self.setup.dispatch(dict(action="verify"))
            failed = self.wait()
            self.assertFalse(failed["verified"])
            self.assertEqual(
                failed["rows"]["lean"], dict(status="error", code="lean_check", exit_code=17, reason="")
            )
            self.assertNotIn(SECRET, json.dumps(failed))
            verify.side_effect = command
            self.setup.dispatch(dict(action="install", keys=["lean"]))
            self.assertTrue(self.wait()["verified"])
            self.assertEqual(verify.call_count, 3)
            self.assertEqual(install.call_count, 2)
        self.open.assert_not_called()

    def test_lean_windows_file_lock_retries_once_without_bypassing_verification(self):
        self.setup.checked = True
        self.setup.lean_cmd = ["elan", "run", setup.CHAIN]
        self.setup.update("core", "ready")
        self.setup.update("lean", "ready")
        with patch.object(setup, "WINDOWS", True), patch.object(self.setup, "command") as run:
            locked = setup.CommandError(1, io.BytesIO(b"sharing violation (os error 32)"))
            run.side_effect = [locked, None]
            self.setup.worker(["lean"], True)
            self.assertTrue(self.setup.verified)
            self.assertNotEqual(run.call_args_list[0].args[1], run.call_args_list[1].args[1])
            run.reset_mock()
            run.side_effect = locked
            self.setup.worker(["lean"], True)
            self.assertFalse(self.setup.verified)
            self.assertEqual(run.call_count, 2)
            self.assertEqual(self.setup.rows["lean"]["reason"], "locked")
            self.assertEqual(self.setup.rows["lean"]["code"], "lean_check")

    def test_lean_installation_failure_is_distinct_from_proof_failure(self):
        self.setup.checked = True
        self.setup.update("lean", "missing")
        failure = setup.CommandError(1, io.BytesIO(b"could not resolve host: private-host"))
        with patch.object(self.setup, "command", side_effect=failure):
            self.setup.worker(["lean"], True)
        self.assertFalse(self.setup.verified)
        self.assertEqual(
            self.setup.rows["lean"], dict(status="error", code="lean_install", exit_code=1, reason="network")
        )

    def test_signed_out_and_preview_never_offer_unobserved_models(self):
        self.panel()
        self.assertEqual(self.post("accounts")["routes"], [])
        self.setup.preview = True
        self.post("save", model="demo", version=0, prefs=PREFS, expected=400)
        self.post("codex_login", endpoint="connections", version=0, expected=403)
        self.assertFalse((self.home / "preferences.json").exists())
        self.vault.assert_not_called()

    def test_identity_omits_unknown_and_invalid_account_fields(self):
        from unittest.mock import Mock

        peer = Mock()
        for account in [
            None,
            dict(type="apiKey", email="unexpected@example.invalid"),
            dict(type="chatgpt", email=SECRET),
            dict(type="chatgpt", email="ignored@example.com\r\n"),
            dict(type="chatgpt", email="<tag>@example.com"),
            dict(type="chatgpt", email=123),
        ]:
            peer._rpc.return_value = dict(account=account)
            from tenon_runtime.connections import display_email

            self.assertIsNone(display_email(peer))
        self.setup.preview = True
        self.assertEqual(self.setup.dispatch(dict(action="identity", version=0)), dict(email=None))

    def test_browser_login_refresh_and_defaults(self):
        self.panel()
        peer = self.root / "peer.py"
        peer.write_text(CODEX)
        self.codex.write_text(
            f'#!/bin/sh\nexec {shlex.quote(sys.executable)} -I -B {shlex.quote(str(peer))} "$@"\n'
        )
        self.codex.chmod(0o700)
        personal = self.root / "cli" / "auth.json"
        personal.parent.mkdir()
        personal.write_text("personal-account")
        self.assertFalse(self.post("accounts")["login"])
        self.assertEqual(self.post("list", endpoint="connections")["codex_login"], "signed-out")
        ticket = self.post("codex_login", endpoint="connections", version=0)["ticket"]
        self.addCleanup(codex_login._pending.pop, self.home, None)
        deadline = time.monotonic() + 6
        while time.monotonic() < deadline:
            status = self.post("codex_status", endpoint="connections", ticket=ticket)
            if status["status"] not in ("starting", "waiting"):
                break
            time.sleep(0.02)
        self.assertEqual(status["status"], "complete", status)
        self.assertNotIn("scientist+lab", json.dumps(status))
        account = self.post("accounts", refresh=True)
        self.assertTrue(account["login"])
        self.assertEqual(account["email"], "scientist+lab@example.invalid")
        self.assertEqual(self.post("identity", version=account["version"]), {"email": account["email"]})
        self.assertIsNone(self.post("identity", version=0)["email"])
        self.assertNotIn("email", self.setup.account)
        self.assertNotIn("scientist+lab", json.dumps(self.post("state")))
        self.assertNotIn("scientist+lab", json.dumps(self.post("list", endpoint="connections")))
        (route,) = account["routes"]
        self.assertEqual(route["preferred"], "gpt-5.4")
        self.assertEqual(route["choices"], ["gpt-5.4", "gpt-5.1-mini"])
        self.assertEqual(route["levels"]["gpt-5.4"], ["high"])
        self.setup.verified = True
        self.post("defer", prefs=PREFS)
        self.post("save", model="gpt-6.3-astra", version=account["version"], prefs=PREFS, expected=400)
        self.prepare_example.assert_not_called()
        self.post(
            "save",
            model=route["preferred"],
            version=account["version"],
            prefs=PREFS,
            effort="high",
            lang="zh-CN",
        )
        self.prepare_example.assert_not_called()
        self.assertFalse((self.home / "collections.json").exists())
        self.assertFalse(self.capabilities()["needsSetup"])
        self.assertEqual(connections.defaults(self.home)["model"], "gpt-5.4")
        for name in ("preferences.json", "connections.json"):
            self.assertNotIn("scientist+lab", (self.home / name).read_text())
        view = self.post("list", endpoint="connections")
        self.assertEqual(view["codex_login"], "managed")
        signed_out = self.post("codex_logout", endpoint="connections", version=view["version"])
        self.assertEqual(signed_out["codex_login"], "signed-out")
        self.assertFalse(self.post("accounts")["login"])
        self.assertEqual(personal.read_text(), "personal-account")
        self.open.assert_not_called()
        self.vault.assert_not_called()

    def test_api_catalog_save_and_new_commission_defaults(self):
        self.panel()
        catalog = ThreadingHTTPServer(("127.0.0.1", 0), ModelCatalog)
        catalog.requests = []
        port = self.serve(catalog)
        config = dict(
            name="Local peer", provider="openai", base_url=f"http://127.0.0.1:{port}/v1", key=SECRET
        )
        config["models"] = self.post("test", endpoint="connections", connection=config)["models"]
        self.assertEqual(catalog.requests, [("/v1/models", "Bearer " + SECRET)])
        self.post("save", endpoint="connections", version=0, connection=config)
        self.vault.assert_called_once()
        self.assertNotIn(SECRET, (self.home / "connections.json").read_text())
        account = self.post("accounts")
        (route,) = account["routes"]
        model = route["preferred"]
        self.assertTrue(model.endswith(":gpt-5.2"))
        fields = dict(model=model, version=account["version"], prefs=PREFS, effort="high")
        self.post("save", **fields, expected=400)
        self.setup.verified = True
        for invalid in (
            {"version": 0},
            {"version": True},
            {"lang": "unknown"},
            {"effort": "unsupported"},
            {"model": "missing"},
            {"prefs": dict(PREFS, max_agents=True)},
            {"prefs": dict(PREFS, max_turns=0)},
            {"prefs": dict(PREFS, lean_slots=9)},
        ):
            self.post("save", **{**fields, **invalid}, expected=400)
        self.assertFalse(preferences.load(self.home))
        self.assertTrue(self.post("save", **fields)["ok"])
        self.assertEqual(self.post("state")["prefs"], dict(PREFS, mode="fast"))
        self.assertFalse(self.setup.show(""))
        self.assertTrue(self.setup.show("setup=1"))
        self.post("save", **fields, expected=400)
        defaults = connections.defaults(self.home)
        self.assertEqual(defaults["model"], model)
        self.assertEqual(defaults["efforts"], dict.fromkeys(connections.ROLES, "high"))
        with patch.object(commission, "_prepare", return_value=dict(id="new")) as prepare:
            commission.create(self.home, dict(problem="Offline", system_env="basic"))
            args = prepare.call_args.args[0]
            self.assertEqual(
                (args.model, args.max_agents, args.lean_slots, args.max_turns, args.mode),
                (model, 3, 2, 17, "fast"),
            )
            commission.create(
                self.home, dict(problem="Override", max_agents=1, lean_slots=0, system_env="basic")
            )
            args = prepare.call_args.args[0]
            self.assertEqual((args.max_agents, args.lean_slots), (1, 0))
        new_account = self.post("accounts")
        new_fields = dict(fields, version=new_account["version"], effort="keep")
        self.post("save", **new_fields)
        self.prepare_example.assert_not_called()
        self.assertFalse((self.home / "collections.json").exists())
        self.assertEqual(connections.defaults(self.home)["efforts"], defaults["efforts"])
        self.assertEqual(len(catalog.requests), 1)
        self.open.assert_not_called()

    def test_failed_download_can_be_retried_without_replacing_the_old_tool(self):
        executable = self.tools / "bin/codex"
        self.manifest(b"verified")
        executable.parent.mkdir()
        executable.write_text("previous")
        self.setup.checked = True
        self.setup.update("codex", "missing")
        for outcome, code in ((OSError(SECRET), "download"), (response(b"tampered"), "checksum")):
            self.open.side_effect = [outcome]
            self.setup.dispatch(dict(action="install", keys=["codex"]))
            state = self.wait()
            self.assertEqual(state["rows"]["codex"], dict(status="error", code=code))
            self.assertNotIn(SECRET, json.dumps(state))
            self.assertEqual(executable.read_text(), "previous")
            self.assertFalse(state["paused"])
            self.assertFalse(state["verified"])

    def test_stop_paused_local_command_and_report_errors(self):
        marker = self.home / "started"
        script = "from pathlib import Path; import time; Path('started').touch(); time.sleep(10)"

        def install(key):
            self.setup.current = key
            self.setup.command([sys.executable, "-I", "-B", "-c", script], cwd=self.home)

        self.setup.checked = True
        self.setup.update("lean", "missing")
        self.setup.update("elan", "ready")
        with patch.object(self.setup, "install", side_effect=install):
            self.setup.dispatch(dict(action="install", keys=["lean"]))
            deadline = time.monotonic() + 3
            while not marker.exists() and time.monotonic() < deadline:
                time.sleep(0.01)
            self.assertTrue(marker.exists())
            proc = self.setup.process
            self.assertTrue(self.setup.dispatch({"action": "pause"})["paused"])
            self.assertIsNone(proc.poll())
            self.setup.dispatch({"action": "stop"})
            final = self.wait()
            self.assertEqual(final["rows"]["lean"]["status"], "missing")
            self.assertIsNone(self.setup.process)
            self.assertIsNotNone(proc.poll())
        self.setup.cancel.clear()
        with self.assertRaisesRegex(RuntimeError, "command"):
            self.setup.command([sys.executable, "-I", "-B", "-c", "raise SystemExit(1)"], cwd=self.home)

    def test_lean_shim_is_not_invoked_before_toolchain_install(self):
        elan = self.bin / "elan"
        elan.write_text("#!/bin/sh\nexit 1\n")
        elan.chmod(0o700)
        (self.bin / "lean").symlink_to(elan)
        with patch.object(setup, "inspect", return_value="") as inspect:
            self.setup.check()
            self.assertEqual(self.setup.rows["lean"]["status"], "missing")
            self.assertFalse(any(call.args[0][0] == "lean" for call in inspect.call_args_list))
        self.open.assert_not_called()

    def test_missing_git_is_actionable_and_mathlib_stays_optional(self):
        self.setup.checked = True
        for key in ("core", "lean", "elan"):
            self.setup.update(key, "ready")
        self.setup.update("mathlib", "optional")
        with (
            patch.object(setup.shutil, "which", return_value=None),
            patch.object(self.setup, "command") as cmd,
        ):
            self.setup.dispatch(dict(action="install", keys=["mathlib"]))
            state = self.wait()
            self.assertEqual(state["rows"]["mathlib"], dict(status="error", code="git"))
            self.assertEqual(state["rows"]["lean"]["status"], "ready")
            cmd.assert_not_called()
            self.open.assert_not_called()

    def test_mathlib_retry_label_is_scoped(self):
        read = self.setup.read_mathlib_progress
        read(io.BytesIO(b'{"stage":"deps","retry":true,"secret":"hidden"}\n'))
        self.assertEqual(self.setup.rows["mathlib"], dict(status="installing", stage="deps", retry=True))
        for line in (b'{"stage":"build","retry":true}', b'{"stage":"deps","retry":1}'):
            read(io.BytesIO(line))
            self.assertNotIn("retry", self.setup.rows["mathlib"])

    def test_mathlib_uses_selected_core_and_cancel_is_private(self):
        import tenon_runtime

        def fake(root, code):
            folder = root / "tenon_runtime"
            folder.mkdir(parents=True)
            (folder / "__init__.py").touch()
            (folder / "presets.py").write_text(code)
            return str(folder / "__init__.py")

        stale = self.root / "stale"
        os.environ["PYTHONPATH"] = str(stale)
        bad = "raise AssertionError('unexpected import')"
        fake(stale, bad)
        fake(self.tools, bad)
        src = fake(
            self.root / "selected",
            """
def dispatch(home, data, *, cancel, progress):
    assert data == {"action": "install_mathlib"}
    progress(dict(stage='deps', retry=True))
    assert cancel.wait(5)
    (home / 'clean').touch()
""",
        )
        with (
            patch.object(tenon_runtime, "__file__", src),
            patch.object(self.setup, "update", wraps=self.setup.update) as update,
        ):

            def observe(key, status, **details):
                if details.get("retry"):
                    self.setup.cancel.set()

            update.side_effect = observe
            with self.assertRaises(InterruptedError):
                self.setup.install("mathlib")
        self.assertTrue((self.home / "clean").exists())
        self.assertIsNone(self.setup.process)
        self.setup.cancel.clear()
        old = fake(self.root / "old", "def dispatch(home, data): (home / 'old').touch()")
        with patch.object(tenon_runtime, "__file__", old):
            self.setup.install("mathlib")
        self.assertTrue((self.home / "old").exists())

    def test_mathlib_progress_is_live_and_only_publish_marks_it_ready(self):
        self.setup.checked = True
        for key in ("core", "lean", "elan"):
            self.setup.update(key, "ready")
        self.setup.update("mathlib", "optional")
        self.tools.mkdir(exist_ok=True)
        # A real child blocks after flushing one update. No network or Lake required.
        script = """
from pathlib import Path
import time
print('{"stage":"download","done":18,"total":24,"private":"not public"}',flush=True)
while not Path('release').is_file(): time.sleep(.02)
print('{"stage":"verify"}',flush=True)
"""
        run = self.setup.command

        def launch(argv, **kwargs):
            self.assertTrue(kwargs["mathlib"])
            run([sys.executable, "-I", "-B", "-c", script], **kwargs)

        def check():
            self.assertEqual(self.setup.rows["mathlib"], dict(status="installing", stage="verify"))
            self.setup.update("mathlib", "ready")

        with (
            patch.object(setup.shutil, "which", return_value="git"),
            patch.object(self.setup, "command", side_effect=launch),
            patch.object(self.setup, "check_mathlib", side_effect=check),
            patch.object(self.setup, "verify_lean"),
        ):
            initial = self.setup.dispatch(dict(action="install", keys=["mathlib"]))
            self.assertIn(initial["rows"]["mathlib"]["status"], ("installing", "queued"))
            try:
                deadline = time.monotonic() + 4
                while time.monotonic() < deadline:
                    row = self.setup.dispatch(dict(action="state"))["rows"]["mathlib"]
                    if row.get("done") == 18:
                        break
                    time.sleep(0.02)
                self.assertGreaterEqual(row.pop("elapsed"), 0)
                self.assertEqual(row, dict(status="installing", stage="download", done=18, total=24))
            finally:
                (self.tools / "release").touch()
            self.assertEqual(self.wait()["rows"]["mathlib"], {"status": "ready"})

    def test_mathlib_failure_keeps_last_stage_without_log_or_stale_percentage(self):
        self.setup.checked = True

        def fail(key):
            self.setup.current = key
            self.setup.read_mathlib_progress(
                io.BytesIO(b'{"stage":"download","done":1,"total":2,"cleaning":true}\n')
            )
            self.assertEqual(self.setup.rows[key], dict(status="installing", stage="download", cleaning=True))
            raise setup.CommandError(1, io.BytesIO(b"private paths here"))

        with patch.object(self.setup, "install", side_effect=fail):
            self.setup.worker(["mathlib"], False)
        self.assertEqual(
            self.setup.rows["mathlib"],
            dict(status="error", stage="download", code="command", exit_code=1, reason=""),
        )

    def test_mathlib_is_queued_while_required_component_is_active(self):
        self.setup.mathlib_started = time.monotonic()
        self.setup.current = "lean"
        self.setup.update("mathlib", "optional")
        state = self.setup.state()
        self.assertEqual(state["rows"]["mathlib"], {"status": "queued", "stage": "prepare"})

    def test_mathlib_cleanup_reports_only_lake_diagnostics_and_clears_on_retry(self):
        self.setup.checked = True

        def fail(*args, **kwargs):
            raw = dict(stage="unpack", cleaning=True, done=5, total=8, log=SECRET, **diagnostic)
            self.setup.read_mathlib_progress(io.BytesIO(json.dumps(raw).encode()))
            self.assertNotIn(SECRET, json.dumps(self.setup.rows))
            raise setup.CommandError(1, io.BytesIO(b"permission denied C:\\private"))

        with patch.object(self.setup, "command", side_effect=fail):
            for diagnostic in (
                dict(reason="path_too_long", exit_code=206),
                dict(reason="space", exit_code=0xC0000005),
                dict(reason="timeout"),
                dict(reason="io"),
            ):
                self.setup.worker(["mathlib"], False)
                self.assertEqual(
                    self.setup.rows["mathlib"],
                    dict(status="error", stage="unpack", code="command", **diagnostic),
                )

        with (
            patch.object(self.setup, "command"),
            patch.object(
                self.setup, "check_mathlib", side_effect=lambda: self.setup.update("mathlib", "ready")
            ),
        ):
            self.setup.worker(["mathlib"], False)
        self.assertEqual(self.setup.rows["mathlib"], {"status": "ready"})

    def test_mathlib_diagnostic_rejects_unsafe_fields(self):
        for reason in ("private-path", [], {}, None):
            self.assertEqual(setup.mathlib_diagnostic(dict(stage="unpack", reason=reason)), {})
        for code in (True, 0, "42", 1 << 32, -(1 << 31) - 1):
            row = dict(stage="unpack", reason="locked")
            self.assertEqual(setup.mathlib_diagnostic(dict(row, exit_code=code, trace=SECRET)), row)

    def test_mathlib_dependency_diagnostic_survives_cleanup_without_private_data(self):
        self.setup.checked = True
        row = dict(
            stage="deps",
            reason="command",
            git_step="clone",
            detail_code="certificate",
            git_exit_code=128,
            exit_code=1,
        )
        self.assertEqual(setup.mathlib_diagnostic(dict(row, trace=SECRET)), row)

        def fail(*args, **kwargs):
            data = json.dumps(dict(row, cleaning=True, log=SECRET)).encode() + b"\n"
            self.assertLess(len(data), 256)
            self.setup.read_mathlib_progress(io.BytesIO(data))
            raise setup.CommandError(2, io.BytesIO(b"private wrapper"))

        with patch.object(self.setup, "command", side_effect=fail):
            self.setup.worker(["mathlib"], False)
        self.assertEqual(self.setup.rows["mathlib"], dict(row, status="error", code="command"))
        for code in (True, 0, -1, 256, "128", []):
            diagnostic = setup.mathlib_diagnostic(
                dict(row, git_step=SECRET, detail_code=SECRET, git_exit_code=code)
            )
            self.assertEqual(diagnostic, dict(stage="deps", reason="command", exit_code=1))
        self.assertEqual(
            setup.mathlib_diagnostic(dict(row, stage="unpack")),
            dict(stage="unpack", reason="command", exit_code=1),
        )

    def test_dependency_legacy_wrapper_exit_is_not_lake(self):
        self.setup.checked = True

        def fail(*args, **kwargs):
            self.setup.read_mathlib_progress(io.BytesIO(b'{"stage":"deps"}\n'))
            raise setup.CommandError(2, io.BytesIO(b"private wrapper"))

        with patch.object(self.setup, "command", side_effect=fail):
            self.setup.worker(["mathlib"], False)
        self.assertEqual(
            self.setup.rows["mathlib"],
            dict(
                status="error", code="command", stage="deps", exit_origin="installer", exit_code=2, reason=""
            ),
        )

    def test_localized_windows_errors_keep_only_a_reason(self):
        with patch.object(setup, "WINDOWS", True):
            for code, reason in (
                (32, "locked"),
                (33, "locked"),
                (206, "path_too_long"),
                (112, "space"),
                (5, "access"),
            ):
                log = io.BytesIO(f"[WinError {code}] 操作失败 C:\\Users\\{SECRET}".encode())
                error = setup.CommandError(1, log)
                self.assertEqual(error.reason, reason)
                self.assertNotIn(SECRET, repr(vars(error)))

    def test_mathlib_progress_cannot_publish_or_expose_logs(self):
        self.setup.read_mathlib_progress(
            io.BytesIO(
                b'warning: secret\n{"stage":"build","done":6,"total":1}\n{"stage":"ready","private":true}\n'
            )
        )
        self.assertEqual(self.setup.rows["mathlib"], dict(status="installing", stage="build"))

    def test_signed_in_without_model_inventory_has_no_fallback_selection(self):
        self.codex.write_text("#!/bin/sh\nexit 0\n")
        self.codex.chmod(0o700)
        with (
            patch("tenon_runtime.codex.Codex") as codex,
            patch("tenon_runtime.codex_login._models", return_value={}),
        ):
            self.panel()
            account = self.post("accounts", refresh=True)
            codex.return_value.__enter__.return_value._connect.assert_called_once()
            self.assertTrue(account["login"])
            self.assertEqual(account["routes"][0]["choices"], [])
            self.assertIsNone(account["routes"][0]["preferred"])
            self.setup.verified = True
            self.post("save", version=account["version"], model="gpt-6.3-astra", prefs=PREFS, expected=400)
            self.assertFalse(preferences.load(self.home))

    def test_dismissed_setup_leaves_existing_accounts_and_default_roles_intact(self):
        self.panel()
        self.codex.write_text("#!/bin/sh\nexit 0\n")
        self.codex.chmod(0o700)
        previous = dict(
            version=7,
            connections=[],
            defaults=dict(
                model="gpt-5.4",
                roles={"prover": "gpt-5.1-mini", "doctor": "gpt-6.3-astra"},
                efforts={"owner": "high", "prover": "low", "doctor": "ultra", "manager": "max"},
            ),
            codex_models={"gpt-6.3-astra": ["ultra"], "gpt-5.4": ["max"]},
        )
        path = self.home / "connections.json"
        saved = json.dumps(previous)
        path.write_text(saved)
        with patch("tenon_runtime.codex.Codex"), patch("tenon_runtime.codex_login._models") as inventory:
            inventory.return_value = {"gpt-5.4": ["high"], "gpt-5.1-mini": ["low"]}
            for refresh in (True, False):
                account = self.post("accounts", refresh=refresh)
                self.assertEqual(account["version"], 7)
                self.assertEqual(account["routes"][0]["choices"], ["gpt-5.4", "gpt-5.1-mini"])
                self.assertEqual(path.read_text(), saved)
            self.setup.verified = True
            self.post("save", version=7, model="gpt-5.4", prefs=PREFS, effort="keep")
            current = connections._read(self.home)
            self.assertEqual(current["version"], 8)
            self.assertEqual(current["defaults"]["roles"], {"prover": "gpt-5.1-mini"})
            self.assertEqual(current["defaults"]["efforts"], {"owner": "high", "prover": "low"})
            self.assertEqual(current["codex_models"], inventory.return_value)
        self.vault.assert_not_called()

    def test_missing_inventory_never_reuses_another_subscription(self):
        self.panel()
        self.codex.write_text("#!/bin/sh\nexit 0\n")
        self.codex.chmod(0o700)
        path = self.home / "connections.json"
        previous = json.dumps(
            dict(version=3, connections=[], defaults={}, codex_models={"gpt-6.3-astra": []})
        )
        path.write_text(previous)
        with patch("tenon_runtime.codex.Codex"), patch("tenon_runtime.codex_login._models", return_value={}):
            account = self.post("accounts", refresh=True)
            self.assertTrue(account["login"])
            self.assertEqual(account["routes"][0]["choices"], [])
            self.setup.verified = True
            self.post("save", version=3, model="gpt-6.3-astra", prefs=PREFS, expected=400)
            self.assertEqual(path.read_text(), previous)
        self.vault.assert_not_called()

    def test_startup_and_upgraded_cli_refresh_once_without_delaying_setup(self):
        entered, release = threading.Event(), threading.Event()

        def refresh(*args, **kwargs):
            entered.set()
            release.wait(5)

        with (
            patch.object(setup, "codex", return_value=str(self.codex)),
            patch.object(setup, "inspect", return_value="codex-cli 1") as inspect,
            patch.object(codex_login, "refresh_models", side_effect=refresh) as lookup,
        ):
            try:
                self.setup.dispatch({"action": "check"})
                self.assertTrue(entered.wait(2))
                self.assertTrue(self.wait()["checked"])
                self.setup.check()
                lookup.assert_called_once_with(self.home, tool=str(self.codex), background=True)
                entered.clear()
                inspect.return_value = "codex-cli 2"
                self.setup.check()
                self.assertTrue(entered.wait(2))
                self.setup.preview = True
                inspect.return_value = "codex-cli 3"
                self.setup.check()
                self.assertEqual(lookup.call_count, 2)
            finally:
                release.set()

    def test_windows_login_alone_cannot_certify_codex_thread_support(self):
        from tenon_runtime.codex import CodexError

        with patch.object(setup, "WINDOWS", True), patch("tenon_runtime.codex.Codex") as ctor:
            client = ctor.return_value.__enter__.return_value
            client._open_thread.side_effect = CodexError("private", "unsupported_protocol")
            self.assertEqual(setup.codex_status(self.codex, "codex-cli 0.118.0"), "incompatible")
            client._open_thread.assert_called_once_with(None)
            self.assertNotEqual(ctor.call_args.kwargs["home"], self.home)
            client._open_thread.side_effect = None
            self.assertEqual(setup.codex_status(self.codex, "codex-cli 0.179.0"), "ready")
            client.turn.assert_not_called()

    def test_windows_transient_probe_failure_retries_without_assuming_incompatibility(self):
        from tenon_runtime.codex import CodexError, CodexTimeout

        with patch.object(setup, "WINDOWS", True), patch("tenon_runtime.codex.Codex") as ctor:
            client = ctor.return_value.__enter__.return_value
            client._open_thread.side_effect = [PermissionError(), None]
            self.assertEqual(setup.codex_status(self.codex, "codex-cli 0.179.0"), "ready")
            self.assertEqual(ctor.call_count, 2)
            self.assertNotEqual(ctor.call_args_list[0].kwargs["home"], ctor.call_args_list[1].kwargs["home"])
            client._open_thread.side_effect = [CodexTimeout("late"), CodexError("closed", "transport")]
            self.assertEqual(setup.codex_status(self.codex, "codex-cli 0.179.0"), "error")
            self.assertEqual(ctor.call_count, 4)
            client.turn.assert_not_called()

    def test_blank_workspace_still_opens_setup_and_respects_explicit_codex_path(self):
        (self.home / "runs").mkdir()
        self.assertTrue(self.setup.show(""))
        fallback = self.bin / "app-codex"
        fallback.write_text("#!/bin/sh\nexit 0\n")
        fallback.chmod(0o700)
        with patch.object(setup, "CODEX_APP", str(fallback)):
            self.assertIsNone(setup.codex())
            del os.environ["TENON_CODEX"]
            self.assertEqual(setup.codex(), str(fallback))

    def test_panel_only_readonly_examples_need_no_core_or_workspace_write(self):
        """The static examples route remains available in a panel-only install."""
        self.panel()
        before = sorted(p.relative_to(self.home) for p in self.home.rglob("*") if p.is_file())
        conn = HTTPConnection("127.0.0.1", self.port, timeout=8)
        try:
            conn.request("GET", "/examples-readonly")
            response = conn.getresponse()
            body = response.read()
        finally:
            conn.close()
        self.assertEqual(response.status, 200)
        self.assertIn("只读示例".encode(), body)
        self.assertIn("无需安装组件".encode(), body)
        after = sorted(p.relative_to(self.home) for p in self.home.rglob("*") if p.is_file())
        self.assertEqual(before, after)
        self.assertEqual(self.setup.rows["core"]["status"], "checking")

    def test_local_tool_sources_are_reported_and_stale_codex_path_is_replaced(self):
        managed = self.tools / "bin/codex"
        managed.parent.mkdir(parents=True)
        managed.write_text("#!/bin/sh\necho managed\n")
        managed.chmod(0o700)
        os.environ["TENON_CODEX"] = str(self.root / "stale-codex")
        setup.environment()
        self.assertEqual(Path(setup.codex()), managed)
        self.assertEqual(setup.codex_source(str(managed)), "managed")

        with (
            patch.object(setup, "core_path", return_value=None),
            patch.object(
                setup.importlib.util,
                "find_spec",
                return_value=type("Spec", (), {"origin": str(self.root / "tenon_runtime" / "__init__.py")})(),
            ),
        ):
            self.assertEqual(setup.core_source(), "local")

    def test_missing_core_and_lean_explain_mathlib_blockers(self):
        # The test process itself is run from a source checkout. Mask that
        # importable core so this reproduces a true Panel-only installation.
        with patch.object(setup, "core_ready", return_value=""):
            self.setup.check()
        row = self.setup.state()["rows"]["mathlib"]
        self.assertEqual(row["status"], "optional")
        self.assertIn("core", row.get("blocked_by", []))
        self.assertIn("lean", row.get("blocked_by", []))
