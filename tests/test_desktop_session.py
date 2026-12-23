"""Exercise real launchers in temporary workspaces, without accounts or a browser."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stderr
from io import StringIO
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.request import urlopen

from tenon_panel import launcher
from tenon_panel.desktop_session import _file_session, endpoint, serve


class DesktopSessionTests(unittest.TestCase):
    def setUp(self):
        isolated = tempfile.TemporaryDirectory(prefix="tenon desktop test ")
        self.addCleanup(isolated.cleanup)
        self.root = Path(isolated.name).resolve()
        self.home = self.root / ("测试 " + "workspace " * (3 if os.name == "nt" else 12) + "home")
        self.env = dict(
            os.environ,
            HOME=str(self.root),
            PYTHONUTF8="1",
            TENON_HOME=str(self.home),
            CODEX_HOME=str(self.root / "mock-codex"),
            TENON_CODEX="/usr/bin/false",
            ELAN_HOME=str(self.root / "elan"),
            TENON_TOOLS_HOME=str(self.root / "tools"),
        )
        self.env.pop("TENON_TOKEN_FILE", None)
        self.addCleanup(self.run_cli, "--stop")

    def run_cli(self, *args):
        result = subprocess.run(
            [sys.executable, "-B", "-m", "tenon_panel.launcher", "--no-browser", "--json", *args],
            text=True,
            capture_output=True,
            env=self.env,
            timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_profile_control_lifecycle_and_stale_marker(self):
        marker = self.root / "desktop"
        marker.write_bytes(b"invalid")
        with _file_session(marker, True, False) as state:
            self.assertFalse(state["running"])
        self.assertFalse(marker.exists())

        def owner():
            with _file_session(marker, False, False) as control:
                with launcher.DesktopServer(("127.0.0.1", 0), launcher.Bootstrap) as server:
                    url = f"http://127.0.0.1:{server.server_port}/"
                    ready.set()
                    serve(server, control, dict(url=url, pid=os.getpid(), running=True))

        ready = threading.Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            task = pool.submit(owner)
            try:
                self.assertTrue(ready.wait(3))
                with _file_session(marker, False, False) as reuse:
                    self.assertTrue(reuse["reused"])
                    self.assertEqual(reuse["pid"], os.getpid())
            finally:
                with _file_session(marker, False, True) as stopped:
                    self.assertFalse(stopped["running"])
            task.result(timeout=3)
        self.assertFalse(marker.exists())

    def test_offline_start_never_looks_up_local_hostname(self):
        from tenon_panel.server import listener

        with patch("socket.getfqdn", side_effect=AssertionError("Unexpected DNS lookup")):
            with launcher.DesktopServer(("127.0.0.1", 0), launcher.Bootstrap) as desktop:
                self.assertEqual(desktop.server_name, "127.0.0.1")
                self.assertGreater(desktop.server_port, 0)
            with listener(self.home, 0) as monitor:
                self.assertEqual(monitor.server_name, "127.0.0.1")
                self.assertGreater(monitor.server_port, 0)

    def test_concurrent_launch_and_stop(self):
        self.assertFalse(self.run_cli("--status")["running"])
        self.assertFalse(self.home.exists())
        with ThreadPoolExecutor(max_workers=6) as pool:
            infos = list(pool.map(lambda _: self.run_cli("--detach"), range(6)))
        owner = infos[0]
        self.assertEqual(len({v["pid"] for v in infos}), 1)
        self.assertEqual(len({v["url"] for v in infos}), 1)
        self.assertEqual(sum(not v["reused"] for v in infos), 1)
        with urlopen(owner["url"], timeout=6) as response:
            self.assertIn(b"start.js", response.read())
        self.assertEqual(self.run_cli("--status")["pid"], owner["pid"])
        self.assertEqual(self.run_cli("--run", "sample")["url"], owner["url"] + "?run=sample")
        self.assertFalse(self.run_cli("--stop")["running"])
        self.assertFalse(self.run_cli("--status")["running"])
        self.assertFalse(self.run_cli("--stop")["running"])
        self.assertFalse(self.run_cli("--detach")["reused"])

    def test_workspace_aliases_and_preview(self):
        self.home.mkdir()
        if os.name == "nt":
            # No Developer Mode or symlink privileges required.
            alias = self.home / ".." / self.home.name
        else:
            alias = self.root / "link"
            alias.symlink_to(self.home, target_is_directory=True)
        live = self.run_cli("--detach")
        self.assertEqual(self.run_cli("--home", str(alias))["pid"], live["pid"])
        other = self.root / "other"
        self.addCleanup(self.run_cli, "--home", str(other), "--stop")
        self.addCleanup(self.run_cli, "--preview", "--home", str(other), "--stop")
        second = self.run_cli("--detach", "--home", str(other))
        preview = self.run_cli("--detach", "--preview", "--home", str(other))
        self.assertEqual(len({s["pid"] for s in (live, second, preview)}), 3)
        self.run_cli("--stop", "--home", str(other))
        self.assertTrue(self.run_cli("--status")["running"])
        self.assertTrue(self.run_cli("--status", "--preview", "--home", str(other))["running"])

    def test_crashed_owner_and_port_conflict(self):
        sock = endpoint(self.home)
        if os.name == "nt":
            sock.write_bytes(b"stale")
        else:
            with socket.socket(socket.AF_UNIX) as stale:
                stale.bind(str(sock))
        with socket.socket() as taken:
            taken.bind(("127.0.0.1", 0))
            taken.listen()
            with redirect_stderr(StringIO()) as errors:
                code = launcher.main(
                    [
                        "--home",
                        str(self.home),
                        "--port",
                        str(taken.getsockname()[1]),
                        "--json",
                        "--no-browser",
                    ]
                )
            self.assertEqual(code, 2)
            self.assertIn("--port 0", json.loads(errors.getvalue())["error"])
        self.assertFalse(self.run_cli("--detach")["reused"])

    def test_repeat_opens_same_url_and_fallback(self):
        owner = self.run_cli("--detach")
        with patch.object(launcher, "_browse") as browse, patch.dict(os.environ, self.env):
            self.assertEqual(launcher.main([]), 0)
            browse.assert_called_once_with(owner["url"])
            self.assertEqual(launcher.main(["--status"]), 0)
            self.assertEqual(launcher.main(["--no-browser"]), 0)
            browse.assert_called_once()
        with (
            patch.object(launcher.sys, "platform", "darwin"),
            patch.object(launcher.subprocess, "run", side_effect=OSError),
            redirect_stderr(StringIO()) as err,
        ):
            launcher._browse(owner["url"])
            self.assertIn(owner["url"], err.getvalue())


if __name__ == "__main__":
    unittest.main()
