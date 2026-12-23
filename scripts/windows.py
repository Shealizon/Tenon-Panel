"""Start the offline Windows wheel bundle without changing the system interpreter."""

import argparse
import hashlib
import os
import platform
from pathlib import Path
import subprocess
import sys
import tempfile
import venv

HERE = Path(__file__).resolve().parent
WHEELS = HERE / "wheels"


def install():
    manifest = (WHEELS / "SHA256SUMS").read_bytes()
    wheels = sorted(WHEELS.glob("*.whl"))
    hashes = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in wheels}
    expected = {name: digest for digest, name in (s.split() for s in manifest.decode("ascii").splitlines())}
    if hashes != expected or len(hashes) != 2:
        raise ValueError("Wheel checksum failed. Please download the complete release again.")

    # Keep upgrades away from the interpreter in use and from proof workspaces.
    build = f"py{sys.version_info.major}{sys.version_info.minor}-" + hashlib.sha256(manifest).hexdigest()[:16]
    base = Path(os.environ["LOCALAPPDATA"]) / "Tenon" / "app" / build
    python = base / "Scripts" / "python.exe"
    marker = base / ".ready"
    if not python.is_file() or not marker.is_file():
        import msvcrt

        base.mkdir(parents=True, exist_ok=True, mode=0o700)
        with (base / ".install").open("a+b") as lock:
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
            if not python.is_file() or not marker.is_file():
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
                marker.touch()
    return [str(python), "-I", "-X", "utf8", "-B"]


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
            LOCALAPPDATA=str(Path(tmp) / "local"),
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
            prefix = []
            if lean and suite[0] == "test_native_port.py":
                # Pick up Elan installed by the desktop even on an unchanged PATH.
                prefix = [
                    "-c",
                    "from tenon_panel.setup_service import environment; import runpy,sys; "
                    "environment(); sys.argv.pop(0); runpy.run_path(sys.argv[0],run_name='__main__')",
                ]
            else:
                env["TENON_TOOLS_HOME"] = str(Path(tmp) / "tools")
            result = subprocess.run([*python, *prefix, HERE / suite[0], *suite[1:], "-v"], cwd=tmp, env=env)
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
    except (OSError, RuntimeError, ValueError, subprocess.CalledProcessError) as exc:
        print(exc, file=sys.stderr)
        sys.exit(1)
