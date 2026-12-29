"""Start the offline Windows wheel bundle without changing the system interpreter."""

import argparse
import hashlib
import json
import os
import platform
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import venv
from zipfile import BadZipFile, ZipFile

HERE = Path(__file__).resolve().parent
WHEELS = HERE / "wheels"


MANIFEST_SHA256 = None  # Set in the Windows release, never inferred from an installed copy.
CONFLICT = "Tenon package mismatch. 配套版本或安装文件不一致，请使用原完整发行包。"


def _regular(path):
    info = path.lstat()
    if (
        not stat.S_ISREG(info.st_mode)
        or info.st_nlink != 1
        or getattr(info, "st_file_attributes", 0) & 0x400
        or path.resolve() != path
    ):
        raise ValueError(CONFLICT)
    return info


def _release():
    sums = WHEELS / "SHA256SUMS"
    if _regular(sums).st_size > 1024:
        raise ValueError(CONFLICT)
    manifest = sums.read_bytes()
    if hashlib.sha256(manifest).hexdigest() != MANIFEST_SHA256:
        raise ValueError(CONFLICT)
    wheels = sorted(WHEELS.glob("*.whl"))
    if len(wheels) != 2:
        raise ValueError(CONFLICT)
    core, panel = wheels
    hashes = {}
    for wheel in wheels:
        if _regular(wheel).st_size > 64 * 1024 * 1024:
            raise ValueError(CONFLICT)
        hashes[wheel.name] = hashlib.sha256(wheel.read_bytes()).hexdigest()
    if manifest.decode("ascii").splitlines() != [f"{d}  {n}" for n, d in hashes.items()]:
        raise ValueError(CONFLICT)
    with ZipFile(panel) as archive:
        spec = json.loads(archive.read("tenon_panel/installers.json")).get(core.name)
    if (
        not core.name.startswith("tenon_lean-")
        or panel.name != core.name.replace("tenon_lean-", "tenon_panel-", 1)
        or spec != dict(sha256=hashes[core.name], bytes=core.stat().st_size)
    ):
        raise ValueError(CONFLICT)
    return wheels, manifest


def _installed(site, wheels):
    # Check the actual files before Python imports even the launcher. The
    # interpreter ignores existing bytecode under these package directories.
    if os.path.lexists(site / "core.json"):
        raise ValueError(CONFLICT)
    remaining = set()
    budget = 8192
    for package in ("tenon", "tenon_runtime", "tenon_panel"):
        pending = [site / package]
        while pending:
            folder = pending.pop()
            info = folder.lstat()
            if (
                not stat.S_ISDIR(info.st_mode)
                or getattr(info, "st_file_attributes", 0) & 0x400
                or folder.resolve() != folder
            ):
                raise ValueError(CONFLICT)
            for path in folder.iterdir():
                budget -= 1
                if budget < 0:
                    raise ValueError(CONFLICT)
                info = path.lstat()
                if getattr(info, "st_file_attributes", 0) & 0x400 or stat.S_ISLNK(info.st_mode):
                    raise ValueError(CONFLICT)
                if stat.S_ISDIR(info.st_mode):
                    if path.name != "__pycache__":
                        pending.append(path)
                else:
                    remaining.add(path.relative_to(site).as_posix())
    for wheel, prefixes in zip(wheels, (("tenon/", "tenon_runtime/"), ("tenon_panel/",))):
        with ZipFile(wheel) as archive:
            for item in archive.infolist():
                if item.is_dir() or not item.filename.startswith(prefixes):
                    continue
                name = item.filename
                if (
                    name not in remaining
                    or _regular(site / name).st_size != item.file_size
                    or (site / name).read_bytes() != archive.read(item)
                ):
                    raise ValueError(CONFLICT)
                remaining.remove(name)
    if remaining:
        raise ValueError(CONFLICT)


def install():
    wheels, manifest = _release()

    # Keep upgrades away from the interpreter in use and from proof workspaces.
    build = f"py{sys.version_info.major}{sys.version_info.minor}-" + hashlib.sha256(manifest).hexdigest()[:16]
    base = Path(os.environ["LOCALAPPDATA"]) / "Tenon" / "app" / build
    python = base / "Scripts" / "python.exe"
    marker = base / ".ready"
    if base.resolve() != base:
        raise ValueError(CONFLICT)
    if not python.is_file() or not marker.is_file():
        import msvcrt

        base.mkdir(parents=True, exist_ok=True, mode=0o700)
        lockfile = base / ".install"
        if os.path.lexists(lockfile):
            _regular(lockfile)
        with lockfile.open("a+b") as lock:
            if not os.path.samestat(os.fstat(lock.fileno()), _regular(lockfile)):
                raise ValueError(CONFLICT)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
            if not python.is_file() or not marker.is_file():
                if any(p.name != ".install" for p in base.iterdir()):
                    raise ValueError(
                        "Incomplete installation. 此版本安装不完整，已保留原目录，请联系维护人员。"
                    )
                print("Installing Tenon from local wheels…", flush=True)
                venv.EnvBuilder(with_pip=True).create(base)
                subprocess.run(
                    [
                        python,
                        "-I",
                        "-m",
                        "pip",
                        "--isolated",
                        "install",
                        "--no-index",
                        "--disable-pip-version-check",
                        "--no-cache-dir",
                        "--no-deps",
                        "--force-reinstall",
                        *wheels,
                    ],
                    check=True,
                )
                _installed(base / "Lib/site-packages", wheels)
                marker.touch(exist_ok=False)
                return _command(python, marker)
    _installed(base / "Lib/site-packages", wheels)
    return _command(python, marker)


def _command(python, marker):
    _regular(python)
    _regular(marker)
    # -B suppresses writes only. A regular file cannot contain a stale .pyc.
    return [str(python), "-I", "-X", "utf8", "-B", "-X", f"pycache_prefix={marker}"]


def check(python, lean):
    # The OS vault test creates and removes only its own generated credential.
    report = [
        f"OS {platform.system()} {platform.release()} {platform.machine()}",
        f"Python {platform.python_version()}",
        f"Build {Path(python[0]).parents[1].name}",
        f"Lean {'enabled' if lean else 'skipped (check-lean to enable)'}",
    ]
    with tempfile.TemporaryDirectory(prefix="tenon-check-") as tmp:
        env = dict(
            os.environ,
            TENON_HOME=str(Path(tmp) / "home"),
            TENON_FEEDBACK_HOME="local",
            CODEX_HOME=str(Path(tmp) / "codex"),
            TENON_CODEX="missing-tenon-smoke",
            PYTHONUTF8="1",
            TENON_TEST_VAULT="1",
            TENON_TEST_LEAN="1" if lean else "0",
        )
        for name in ("PYTHONPATH", "PYTHONHOME", "TENON_TOKEN_FILE"):
            env.pop(name, None)
        suites = [
            ["test_native_port.py"],
            ["test_evidence_history.py"],
            ["test_credential_platforms.py", "WindowsAPI", "SystemVault"],
            ["test_desktop_session.py"],
        ]
        failures = 0
        needs_desktop = False
        for suite in suites:
            print(f"\n{suite[0]}", flush=True)
            suite_env = env.copy()
            prefix = []
            if lean and suite[0] == "test_native_port.py":
                # Discover Elan in the same tools and LOCALAPPDATA paths as Start.cmd.
                prefix = [
                    "-c",
                    "from tenon_panel.setup_service import environment; import runpy,sys; "
                    "environment(); sys.argv.pop(0); runpy.run_path(sys.argv[0],run_name='__main__')",
                ]
            else:
                suite_env.update(
                    LOCALAPPDATA=str(Path(tmp) / "local"), TENON_TOOLS_HOME=str(Path(tmp) / "tools")
                )
            result = subprocess.run(
                [*python, *prefix, HERE / suite[0], *suite[1:], "-v"], cwd=tmp, env=suite_env
            )
            if result.returncode == 3 and "SystemVault" in suite:
                report.append(f"{suite[0]} DESKTOP_REQUIRED")
                needs_desktop = True
                continue
            failures += result.returncode != 0
            report.append(f"{suite[0]} {'OK' if result.returncode == 0 else 'FAILED'}")
    # Do not save tracebacks, workspace paths, host names, account data or test keys.
    (HERE / "windows-check.txt").write_text("\n".join(report) + "\n", encoding="utf-8")
    if failures:
        raise RuntimeError(f"{failures} Windows checks failed")
    if needs_desktop:
        print("Credential Manager check pending. 请在 Windows 桌面登录后双击 Check.cmd。")
        return 3
    print("Windows checks passed.")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "action", nargs="?", choices=("start", "stop", "status", "check", "check-lean"), default="start"
    )
    action = parser.parse_args().action
    if sys.platform != "win32" or sys.version_info < (3, 12) or sys.maxsize < 2**32:
        raise RuntimeError("Install 64-bit Python 3.12 or newer for Windows.")
    python = install()
    print("CLI", Path(python[0]).with_name("tenon.exe"), flush=True)
    if action.startswith("check"):
        return check(python, action == "check-lean")
    option = "--detach" if action == "start" else "--" + action
    return subprocess.call([*python, "-m", "tenon_panel.launcher", option])


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, RuntimeError, ValueError, BadZipFile, subprocess.CalledProcessError) as exc:
        print(exc, file=sys.stderr)
        sys.exit(1)
