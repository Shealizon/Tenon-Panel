"""Package identities are independent of checkout permissions and previous build pins."""

import hashlib
import json
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile, ZipInfo

kit = runpy.run_path(str(Path(__file__).parents[1] / "scripts/build_packages.py"))


class RebuildTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)

    def wheel(self, bitmask, value=b"one"):
        path = self.home / str(bitmask) / "tenon_lean-0.23.1-py3-none-any.whl"
        path.parent.mkdir()
        with ZipFile(path, "x") as archive:
            for key, data in (
                ("tenon/portable.py", b"portable"),
                ("tenon/_win32.py", b"windows"),
                ("tenon_runtime/version.py", value),
                ("tenon_lean-0.23.1.dist-info/RECORD", b"metadata"),
            ):
                info = ZipInfo(key)
                info.external_attr = (0o100666 & ~bitmask) << 16
                archive.writestr(info, data)
        kit["normalize_wheel"](path, kit["DEFAULT_EPOCH"])
        return path

    def test_private_and_shared_build_dirs_produce_the_same_files(self):
        first = self.wheel(0o077)
        second = self.wheel(0o022)
        self.assertEqual(first.read_bytes(), second.read_bytes())
        with ZipFile(first) as archive:
            self.assertEqual(archive.read("tenon_lean-0.23.1.dist-info/RECORD"), b"metadata")
            self.assertEqual(archive.read("tenon_runtime/version.py"), b"one")
            for info in archive.infolist():
                self.assertEqual(info.external_attr >> 16, 0o100644)

    def test_repin_source_distribution(self):
        init = self.home / "__init__.py"
        init.write_text('"""Panel."""\n')
        manifest = self.home / "installers.json"
        manifest.write_text("{}")
        first, second = self.wheel(0o022), self.wheel(0o077, b"two")
        pin = kit["pin_core"]
        pin(self.home, first)
        original = init.read_bytes()
        pin(self.home, first)
        self.assertEqual(init.read_bytes(), original)
        pin(self.home, second)
        self.assertNotEqual(original, init.read_bytes())
        self.assertEqual(init.read_text().count("__core_pair__ ="), 1)
        self.assertEqual(json.loads(manifest.read_bytes())[second.name]["sha256"],
                         hashlib.sha256(second.read_bytes()).hexdigest())
        self.assertIn(hashlib.sha256(b"two").hexdigest(), init.read_text())

    def test_reject_nonfiles_without_modifying_input(self):
        path = self.home / "bad.whl"
        with ZipFile(path, "x") as archive:
            info = ZipInfo("tenon/link")
            info.external_attr = 0o120777 << 16
            archive.writestr(info, b"link")
        before = path.read_bytes()
        with self.assertRaises(ValueError):
            kit["normalize_wheel"](path, kit["DEFAULT_EPOCH"])
        self.assertEqual(path.read_bytes(), before)
