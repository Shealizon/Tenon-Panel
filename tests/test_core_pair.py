"""Cold Windows launch and managed slots. Synthetic payloads, no pip or listeners."""

import hashlib
import io
import importlib.util
import os
import py_compile
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import Mock, patch
from zipfile import ZipFile

from tenon_panel import maintenance, setup_service as setup

ROOT = Path(__file__).resolve().parents[1]


def script(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


builder = script("build_packages")


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


PROBE = """
from pathlib import Path
import sys
site, expected = sys.argv[1:3]
sys.prefix = str(Path(site).parents[1])
sys.path.insert(0, site)
from tenon_panel import setup_service as s
s.WINDOWS = True
assert s._kit()
if len(sys.argv) > 3 and sys.argv[3] == 'shadow':
    import tenon_runtime.version
try:
    assert s.core_ready() == s.__version__
except RuntimeError as exc:
    assert not expected and str(exc) == s._PAIR_ERROR, str(exc)
    if len(sys.argv) == 3:
        assert 'tenon_runtime' not in sys.modules
else:
    assert expected
    import tenon_runtime.session as session
    assert Path(session.__file__) == Path(expected) / 'tenon_runtime/session.py'
    service = s.Setup(Path(site))
    selected = []
    service.command = lambda argv, **kw: selected.append(argv)
    service.install("mathlib")
    assert len(selected) == 1 and selected[0][1:5] == ["-I", "-S", "-B", "-c"]
    assert selected[0][-2] == expected
    if len(sys.argv) > 3 and sys.argv[3] == 'swap':
        Path(session.__file__).write_text('raise AssertionError()')
        service.command = lambda *a, **kw: sys.exit('unverified child')
        try:
            service.install('mathlib')
        except RuntimeError as exc:
            assert str(exc) == s._PAIR_ERROR
        else:
            raise AssertionError('substitution accepted')
"""


class CorePairTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.wheels = self.base / "wheels"
        self.wheels.mkdir()
        self.core = self.wheels / setup.CORE_WHEEL
        with ZipFile(self.core, "x") as z:
            z.writestr("tenon/__init__.py", "")
            z.writestr("tenon/portable.py", "# _managed_core_lease = _hold_managed_core()\n")
            z.writestr("tenon/_win32.py", "")
            z.writestr("tenon_runtime/__init__.py", "")
            z.writestr("tenon_runtime/version.py", f'__version__ = "{setup.__version__}"\n')
            z.writestr("tenon_runtime/session.py", "TEST = 1\n")
        pkg = self.base / "tenon_panel"
        pkg.mkdir()
        for name in ("__init__.py", "maintenance.py", "setup_service.py", "installers.json"):
            shutil.copyfile(ROOT / "tenon_panel" / name, pkg / name)
        builder.pin_core(pkg, self.core)
        self.panel = self.wheels / setup.CORE_WHEEL.replace("tenon_lean-", "tenon_panel-")
        with ZipFile(self.panel, "x") as z:
            for f in sorted(pkg.iterdir()):
                z.write(f, "tenon_panel/" + f.name)
        self.sums = self.wheels / "SHA256SUMS"
        self.write_sums()
        entry = ROOT / "scripts/windows.py"
        launcher = self.base / "windows.py"
        launcher.write_bytes(builder.pin_launcher(entry.read_bytes(), self.sums.read_bytes()))
        spec = importlib.util.spec_from_file_location("kit", launcher)
        self.kit = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.kit)
        build = f"py{sys.version_info.major}{sys.version_info.minor}-{sha(self.sums)[:16]}"
        self.prefix = self.base / "Tenon/app" / build
        self.site = self.prefix / "Lib/site-packages"
        for wheel in (self.core, self.panel):
            with ZipFile(wheel) as z:
                z.extractall(self.site)
        self.slot = self.base / "tools/core" / sha(self.core)[:20]
        (self.prefix / ".ready").touch()
        (self.prefix / "Scripts").mkdir()
        (self.prefix / "Scripts/python.exe").touch()

    def write_sums(self):
        self.sums.write_bytes("".join(f"{sha(p)}  {p.name}\n" for p in (self.core, self.panel)).encode())

    def managed(self):
        with ZipFile(self.core) as z:
            z.extractall(self.slot)
        (self.slot / ".ready").write_text(sha(self.core))
        maintenance.seal_core(self.slot)

    def probe(self, root="", *args):
        subprocess.run(
            [sys.executable, "-IBS", "-c", PROBE, str(self.site), str(root), *args],
            env=dict(os.environ, TENON_TOOLS_HOME=str(self.base / "tools")),
            check=True,
            timeout=15,
            cwd=self.base,
        )

    def test_approved_kit_and_replaced_wheels(self):
        with patch.dict(os.environ, LOCALAPPDATA=str(self.base)):
            self.assertIn("-I", self.kit.install())
            with self.panel.open("ab") as out:
                out.write(b"replacement")
            self.write_sums()
            with self.assertRaises(ValueError):
                self.kit.install()

    def test_incomplete_install_is_not_repaired_in_place(self):
        (self.prefix / ".ready").unlink()
        marker = self.site / "tenon_runtime/session.py"
        before = sha(marker)
        with (
            patch.dict(os.environ, LOCALAPPDATA=str(self.base)),
            patch.dict(sys.modules, msvcrt=Mock()),
            patch.object(self.kit.venv, "EnvBuilder", side_effect=AssertionError),
            self.assertRaisesRegex(ValueError, "Incomplete"),
        ):
            self.kit.install()
        self.assertEqual(sha(marker), before)
        self.assertFalse((self.prefix / ".ready").exists())

    def test_reject_wrong_pair_even_when_relisted(self):
        with self.core.open("ab") as out:
            out.write(b"replacement")
        self.write_sums()
        with patch.object(self.kit, "MANIFEST_SHA256", sha(self.sums)), self.assertRaises(ValueError):
            self.kit._release()

    def test_reused_venv_requires_all_payloads(self):
        with patch.dict(os.environ, LOCALAPPDATA=str(self.base)):
            for name in (
                "tenon_panel/setup_service.py",
                "tenon_runtime/session.py",
                "tenon/portable.py",
                "tenon_runtime/extra.py",
                "core.json",
            ):
                with self.subTest(name=name):
                    f = self.site / name
                    old = f.read_bytes() if f.exists() else None
                    f.write_bytes(b"raise AssertionError()")
                    with self.assertRaises(ValueError):
                        self.kit.install()
                    if old is None:
                        f.unlink()
                    else:
                        f.write_bytes(old)
            (self.site / "tenon_runtime/session.py").unlink()
            with self.assertRaises(ValueError):
                self.kit.install()

    def test_local_old_only_then_coexisting_and_shadowed(self):
        self.probe(self.site)
        old = self.slot.parent / ("0" * 20)
        old.mkdir(parents=True)
        (old / ".ready").write_text("0" * 64)
        self.probe(self.site)
        self.managed()
        self.probe(self.slot)
        self.probe("", "shadow")
        self.assertEqual((old / ".ready").read_text(), "0" * 64)

    def test_slot_marker_and_resealed_replacement_not_authoritative(self):
        self.managed()
        (self.slot / "tenon_runtime/session.py").write_text("TEST = 2\n")
        self.probe()
        (self.slot / ".lease").unlink()
        maintenance.seal_core(self.slot)
        self.probe()
        (self.slot / ".ready").unlink()
        self.probe()

    def test_stale_bytecode_ignored(self):
        original = self.site / "tenon_runtime/session.py"
        stale = self.base / "stale.py"
        stale.write_text("raise AssertionError('stale session')")
        cache = original.parent / "__pycache__" / f"session.{sys.implementation.cache_tag}.pyc"
        py_compile.compile(
            str(stale),
            cfile=str(cache),
            doraise=True,
            invalidation_mode=py_compile.PycInvalidationMode.UNCHECKED_HASH,
        )
        self.probe(self.site)
        self.assertTrue(cache.exists())

    def test_same_bytes_hardlink_not_approved(self):
        self.managed()
        src = self.slot / "tenon_runtime/session.py"
        (self.base / "other").hardlink_to(src)
        self.probe()

    def test_edited_pair_or_substitution_before_child(self):
        self.managed()
        self.probe(self.slot, "swap")
        (self.site / "tenon_panel/installers.json").write_text("{}")
        self.probe()


class ReleaseArchiveTests(unittest.TestCase):
    def test_source_preserves_contents_and_executable_bit_without_host_metadata(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for i in (1, 2):
                src = root / f"src{i}.tar.gz"
                with tarfile.open(src, "w:gz") as tar:
                    for name, mode in (("pkg/bin/start", 0o750), ("pkg/文档.md", 0o600)):
                        item = tarfile.TarInfo(name)
                        item.uname = f"builder-{i}"
                        item.gname = "staff"
                        item.uid = item.gid = i
                        item.mtime = 1700000000 + i + 0.5
                        item.mode = mode
                        item.size = 3
                        tar.addfile(item, io.BytesIO(b"abc"))
                builder.write_source(src, root / f"out{i}.tar.gz", 1700000000)
            self.assertEqual(sha(root / "out1.tar.gz"), sha(root / "out2.tar.gz"))
            with tarfile.open(root / "out1.tar.gz") as tar:
                files = tar.getmembers()
                self.assertEqual([f.mode for f in files], [0o755, 0o644])
                for f in files:
                    self.assertEqual((f.uid, f.gid, f.uname, f.gname, f.mtime), (0, 0, "", "", 1700000000))
                    self.assertEqual(tar.extractfile(f).read(), b"abc")

    def test_windows_kit_ignores_input_mtime_and_pins_the_manifest(self):
        with tempfile.TemporaryDirectory() as temp, patch.dict(os.environ, SOURCE_DATE_EPOCH="1700000000"):
            root = Path(temp)
            (root / "tests").mkdir()
            for name in ("test_native_port.py", "test_evidence_history.py", "test_credential_platforms.py"):
                (root / "tests" / name).write_text("# fixture")
            for i in (1, 2):
                target = root / str(i)
                wheels = target / "wheels"
                wheels.mkdir(parents=True)
                manifest = wheels / "SHA256SUMS"
                manifest.write_bytes(b"fixture")
                os.utime(manifest, (1600000000, 1600000000 + 100 * i))
                with patch("builtins.print"):
                    builder.windows_bundle(target, root, "1.0.0")
            name = "Tenon-1.0.0-Windows"
            self.assertEqual(sha(root / "1" / (name + ".zip")), sha(root / "2" / (name + ".zip")))
            with ZipFile(root / "1" / (name + ".zip")) as archive:
                self.assertIn(sha(manifest).encode(), archive.read(name + "/windows.py"))
                self.assertIn(b"\r\n", archive.read(name + "/Start.cmd"))
