"""Exercise real installer leases without touching the developer's tools or projects."""

import hashlib
from contextlib import ExitStack
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from tenon import portable
from tenon_runtime import protocol
from tenon_panel import maintenance, setup_service as service


class ComponentTests(unittest.TestCase):
    def setUp(self):
        stack = self.stack = ExitStack()
        self.addCleanup(stack.close)
        self.root = Path(stack.enter_context(TemporaryDirectory())).resolve()
        self.tools = self.root / "tools"
        self.home = self.root / "workspace"
        self.home.mkdir()
        self.setup = service.Setup(self.home)
        stack.enter_context(patch.object(service, "ROOT", self.tools))
        stack.enter_context(patch.object(service, "core_path", return_value=None))
        stack.enter_context(patch.object(maintenance, "_core", return_value=None))
        stack.enter_context(
            patch.dict(
                os.environ,
                HOME=str(self.root),
                TENON_HOME=str(self.home),
                TENON_TOOLS_HOME=str(self.tools),
                ELAN_HOME=str(self.tools / "elan"),
                PATH=str(self.tools / "elan/bin"),
            )
        )

    def build(self, index, legacy=False):
        digest = hashlib.sha256(str(index).encode()).hexdigest()
        root = self.tools / "core" / digest[:20]
        (root / "tenon").mkdir(parents=True)
        (root / "tenon/__init__.py").touch()
        (root / ".ready").write_text(digest)
        os.utime(root / ".ready", (index, index))
        if not legacy:
            for name in ("portable.py", "_win32.py"):
                shutil.copy(Path(portable.__file__).parent / name, root / "tenon" / name)
        maintenance.seal_core(root)
        return root

    def download(self):
        data = b"tenon fixture"
        sha = hashlib.sha256(data).hexdigest()
        self.stack.enter_context(
            patch.object(service, "package_spec", return_value=("a", dict(sha256=sha, bytes=len(data))))
        )
        dest = self.tools / "downloads" / (sha + ".part")
        dest.parent.mkdir(parents=True)
        dest.write_bytes(data)
        return dest

    def cache(self):
        return maintenance.components(self.setup)["cache"]

    def test_location_and_size_limited_to_known_packages(self):
        core = self.root / "site-packages"
        (core / "tenon_runtime").mkdir(parents=True)
        (core / "tenon_runtime/cli.py").write_bytes(b"123")
        (core / "unrelated.py").write_bytes(b"never include")
        self.stack.enter_context(patch.object(maintenance, "_core", return_value=core))
        suffix = ".exe" if os.name == "nt" else ""
        elan = self.tools / "elan/bin" / ("elan" + suffix)
        elan.parent.mkdir(parents=True)
        elan.write_bytes(b"installer")
        codex = self.root / ("codex" + suffix)
        codex.write_bytes(b"external")
        self.stack.enter_context(patch.object(service, "codex", return_value=str(codex)))
        self.stack.enter_context(patch.object(shutil, "which", return_value=str(elan)))
        chain = self.tools / "elan/toolchains" / service.CHAIN.replace("/", "--").replace(":", "---")
        (chain / "bin").mkdir(parents=True)
        (chain / "bin" / ("lean" + suffix)).write_bytes(b"compiler")
        (chain / "bin" / ("lake" + suffix)).write_bytes(b"lake")
        (chain / "lib").write_bytes(b"library")
        (self.tools / "elan/toolchains/unrelated").write_bytes(b"ignore")
        self.setup.lean_cmd = ["elan", "run", service.CHAIN]
        mathlib = self.home / "cache/mathlib/fake/main"
        mathlib.mkdir(parents=True)
        (mathlib / "file").write_bytes(b"mathlib")
        self.stack.enter_context(patch.object(protocol, "mathlib_environment", return_value=mathlib))
        for key in self.setup.rows:
            self.setup.update(key, "ready", source="local", version="1")
        self.assertNotIn(str(self.home), repr(self.setup.state()["rows"]))
        rows = maintenance.components(self.setup)["components"]
        expected = dict(
            core=(core, 3), elan=(elan, 9), lean=(chain, 19), mathlib=(mathlib, 7), codex=(codex, 8)
        )
        for key, (path, size) in expected.items():
            self.assertEqual(rows[key]["path"], str(path))
            self.assertEqual(rows[key]["bytes"], size)
        self.assertEqual(rows["mathlib"]["version"], protocol.MATHLIB_REVISION[:12])
        self.assertEqual(self.cache()["count"], 0)

    @unittest.skipIf(os.name == "nt", "Unprivileged symlinks require developer mode on Windows")
    def test_size_skips_links_and_does_not_count_hardlinks_twice(self):
        inside = self.root / "include"
        inside.mkdir()
        (self.root / "secret").write_bytes(b"outside")
        (inside / "exact").write_bytes(b"one")
        os.link(inside / "exact", inside / "copy")
        (inside / "link").symlink_to(self.root, target_is_directory=True)
        self.assertEqual(maintenance._size([inside]), 3)

    def test_no_known_cache_rejects_token_and_creates_nothing(self):
        self.assertFalse(self.cache()["token"])
        for token in ("", "arbitrary/path", None):
            with self.assertRaisesRegex(ValueError, "stale"):
                maintenance.cleanup(self.setup, token)
        self.assertFalse(self.tools.exists())

    def test_keep_current_and_two_newest_and_legacy_and_modified(self):
        a, b, active, legacy, changed, prior, latest = [self.build(n, legacy=n == 4) for n in range(1, 8)]
        self.stack.enter_context(patch.object(maintenance, "_core", return_value=active))
        (changed / "custom").write_bytes(b"data")
        self.assertFalse((legacy / ".lease").exists())
        download = self.download()
        untouched = download.parent / ("b" * 64 + ".part")
        untouched.write_bytes(b"unknown")
        cache = self.cache()
        self.assertEqual(cache["count"], 3)
        self.assertEqual(
            maintenance.cleanup(self.setup, cache["token"]), dict(removed=3, bytes=cache["bytes"])
        )
        self.assertFalse(any(path.exists() for path in (a, b, download)))
        self.assertTrue(all(path.exists() for path in (active, legacy, changed, prior, latest, untouched)))
        self.assertEqual(self.cache()["count"], 0)

    def test_retired_build_remembers_its_download_but_not_incomplete_ones(self):
        old, damaged, prior, active = [self.build(i) for i in range(4)]
        folder = self.tools / "downloads"
        folder.mkdir()

        def archive(build):
            return folder / ((build / ".ready").read_text() + ".part")

        retired, partial, rollback = map(archive, [old, damaged, prior])
        retired.write_bytes(b"0")
        partial.write_bytes(b"incomplete")
        rollback.write_bytes(b"2")
        cache = self.cache()
        self.assertEqual(cache["count"], 3)
        self.assertEqual(maintenance.cleanup(self.setup, cache["token"])["removed"], 3)
        self.assertFalse(retired.exists())
        self.assertTrue(all(p.exists() for p in (partial, rollback, active, prior)))

    def test_change_after_preview_does_not_remove_anything(self):
        old, other, _prior, _latest = [self.build(n) for n in range(4)]
        cache = self.cache()
        self.assertEqual(cache["count"], 2)
        (old / "tenon/portable.py").write_text("changed")
        with self.assertRaisesRegex(ValueError, "stale"):
            maintenance.cleanup(self.setup, cache["token"])
        self.assertTrue(old.exists() and other.exists())

    def test_preserves_release_target_ambiguous_rollback_and_damaged_directory(self):
        target, old, tied, prior, latest, damaged = [self.build(n) for n in range(6)]
        self.stack.enter_context(patch.object(service, "core_path", return_value=target))
        os.utime(tied / ".ready", (3, 3))
        (damaged / ".ready").write_bytes(b"\xff" * 64)
        cache = self.cache()
        self.assertEqual(cache["count"], 1)
        maintenance.cleanup(self.setup, cache["token"])
        self.assertFalse(old.exists())
        self.assertTrue(all(path.exists() for path in (target, tied, prior, latest, damaged)))

    def test_cleanup_rejects_paths_and_unconfirmed_requests(self):
        download = self.download()
        self.stack.enter_context(patch.object(service, "core_ready", return_value="0.22.0"))
        self.stack.enter_context(patch.object(self.setup, "show", return_value=False))
        token = self.setup.dispatch(dict(action="components"))["cache"]["token"]
        with self.assertRaises(ValueError):
            self.setup.dispatch(dict(action="cleanup", token=token, path=str(self.home)))
        for busy, why in ((True, "busy"), (False, "stale")):
            self.setup.busy = busy
            self.assertEqual(self.setup.dispatch(dict(action="cleanup", token="invalid")), {"error": why})
        self.assertTrue(download.exists())
        self.assertEqual(self.setup.dispatch(dict(action="cleanup", token=token))["removed"], 1)
        self.assertTrue(self.home.exists())

    @unittest.skipIf(os.name == "nt", "Unprivileged symlinks require developer mode on Windows")
    def test_symlinks_and_shared_inodes_are_never_reclaimed(self):
        a, b, c, _prior, _latest = [self.build(n) for n in range(5)]
        (a / "tenon/portable.py").unlink()
        (a / "tenon/portable.py").symlink_to(self.root / "file")
        os.link(b / "tenon/portable.py", self.root / "file")
        (c / "sub").symlink_to(self.home, target_is_directory=True)
        download = self.download()
        external = self.root / "elsewhere"
        download.rename(external)
        download.symlink_to(external)
        self.assertEqual(self.cache()["count"], 0)
        self.assertTrue(external.is_file())

    def test_download_busy_partial_and_wrong_hash_retained(self):
        download = self.download()
        cache = self.cache()
        with maintenance.installing(self.tools):
            with self.assertRaises(BlockingIOError):
                maintenance.cleanup(self.setup, cache["token"])
        for blob in (b"partial", b"x" * len(download.read_bytes())):
            download.write_bytes(blob)
            self.assertEqual(self.cache()["count"], 0)
            with self.assertRaisesRegex(ValueError, "stale"):
                maintenance.cleanup(self.setup, cache["token"])
            self.assertEqual(download.read_bytes(), blob)

    def test_running_core_in_other_workspace_holds_lease(self):
        old, prior, latest = [self.build(n) for n in range(3)]
        cache = self.cache()
        self.assertEqual(cache["count"], 1)
        worker = "import sys; sys.path.insert(0,sys.argv[1]); import tenon.portable; print('ready',flush=True);input()"
        with subprocess.Popen(
            [sys.executable, "-I", "-B", "-c", worker, str(old)],
            env=dict(os.environ, TENON_HOME=str(self.root / "other")),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
        ) as proc:
            try:
                self.assertEqual(proc.stdout.readline().strip(), "ready")
                self.assertEqual(self.cache()["count"], 0)
                with self.assertRaisesRegex(ValueError, "stale"):
                    maintenance.cleanup(self.setup, cache["token"])
            finally:
                proc.communicate("\n", timeout=10)
        self.assertEqual(self.cache()["count"], 1)
        self.assertEqual(maintenance.cleanup(self.setup, cache["token"])["removed"], 1)
        self.assertTrue(prior.exists() and latest.exists())
        self.assertFalse(old.exists())
