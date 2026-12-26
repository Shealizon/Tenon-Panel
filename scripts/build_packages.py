"""Build matching, offline-installable Tenon packages from two checkouts. Never uploads."""

import argparse
from email.parser import BytesParser
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

PANEL = Path(__file__).resolve().parents[1]


def verify_package(folder, name):
    (wheel,) = folder.glob(f"{name}-*-py3-none-any.whl")
    version = wheel.name.split("-")[1]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError(f"Expected a stable version in {wheel.name}")
    prefix = f"{name}-{version}"
    source = folder / (prefix + ".tar.gz")
    with tarfile.open(source) as archive:
        for member in archive:
            path = Path(member.name)
            if (
                not (member.isfile() or member.isdir())
                or path.parts[0] != prefix
                or ".." in path.parts
                or path.suffix in {".pyc", ".key", ".sqlite3", ".db", ".p12"}
                or path.name in {".env", "auth.json", "connections.json", "credentials.json"}
            ):
                raise ValueError(f"Invalid source member: {path}")
    with ZipFile(wheel) as archive:
        metadata = BytesParser().parsebytes(archive.read(f"{prefix}.dist-info/METADATA"))
        if metadata["Name"] != name.replace("_", "-") or metadata["Version"] != version:
            raise ValueError(f"Unexpected metadata in {wheel.name}")
        required = {
            "tenon_lean": ["tenon_runtime/cli.py", "tenon/ProofUse.lean.inc", "tenon/Probe.lean"],
            "tenon_panel": [
                "tenon_panel/launcher.py",
                "tenon_panel/desktop_session.py",
                "tenon_panel/maintenance.py",
                "tenon_panel/portable.py",
                "tenon_panel/_win32.py",
                "tenon_panel/web/panel.js",
                "tenon_panel/web/start.html",
                "tenon_panel/assets.py",
                "tenon_panel/examples_data/recordings.json.gz",
                "tenon_panel/installers.json",
            ],
        }
        for resource in required[name]:
            if not archive.read(resource):
                raise ValueError(f"Empty resource: {resource}")
    return version, wheel, source


def windows_bundle(target, core, version):
    """The Windows kit uses the same two verified wheels as the other platforms."""
    name = f"Tenon-{version}-Windows"
    dest = target / (name + ".zip")
    sources = [
        PANEL / "scripts/Start.cmd",
        PANEL / "scripts/Check.cmd",
        PANEL / "scripts/windows.py",
        PANEL / "docs/Windows.md",
        PANEL / "tests/test_desktop_session.py",
        core / "tests/test_native_port.py",
        core / "tests/test_evidence_history.py",
        core / "tests/test_credential_platforms.py",
    ]
    with ZipFile(dest, "x", ZIP_DEFLATED) as archive:
        for path in sources:
            data = path.read_bytes()
            if path.suffix == ".cmd":
                data = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
            archive.writestr(f"{name}/{path.name}", data)
        for path in sorted((target / "wheels").iterdir()):
            archive.write(path, f"{name}/wheels/{path.name}")
    digest = hashlib.sha256(dest.read_bytes()).hexdigest()
    dest.with_suffix(".zip.sha256").write_text(f"{digest}  {dest.name}\n", encoding="ascii")
    print(f"{dest.name}  SHA256 {digest}")


def stage_panel(dest, core):
    """Pin this build's exact wheel, without writing to either checkout's package data."""
    dest.mkdir()
    for name in (
        "LICENSE",
        "MANIFEST.in",
        "pyproject.toml",
        "README.md",
        "README.zh-CN.md",
        ".prettierrc.json",
        "package.json",
        "package-lock.json",
    ):
        shutil.copyfile(PANEL / name, dest / name)
    for name in ("tenon_panel", "docs", "examples/kakeya", "scripts", "tests"):
        shutil.copytree(
            PANEL / name,
            dest / name,
            ignore=shutil.ignore_patterns("__pycache__", ".DS_Store", "node_modules", ".git", "build"),
        )
    package = dest / "tenon_panel"
    # Windows needs private files and locking before Core can be installed.
    with ZipFile(core) as archive:
        for name in ("portable.py", "_win32.py"):
            (package / name).write_bytes(archive.read("tenon/" + name))
    manifest = package / "installers.json"
    records = json.loads(manifest.read_text(encoding="utf-8"))
    records = {k: v for k, v in records.items() if not k.startswith("tenon_lean-")}
    records[core.name] = dict(sha256=hashlib.sha256(core.read_bytes()).hexdigest(), bytes=core.stat().st_size)
    manifest.write_text(json.dumps(records, indent=2) + "\n", encoding="utf-8")
    return dest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--windows", action="store_true", help="Include native Windows startup and checks")
    parser.add_argument("--core", type=Path, default=PANEL.parent / "Tenon")
    args = parser.parse_args()
    target = args.output.resolve()
    target.mkdir(parents=True, exist_ok=True)
    for kind in ("wheels", "sdist"):
        if (target / kind).exists():
            raise FileExistsError(f"Use a fresh destination. Found {target / kind}")
    env = os.environ.copy()
    env.setdefault("SOURCE_DATE_EPOCH", "1781654400")
    with TemporaryDirectory() as stage:
        work = Path(stage)
        packages = []
        for root, name in ((args.core.resolve(), "tenon_lean"), (PANEL, "tenon_panel")):
            if name == "tenon_panel":
                root = stage_panel(work / "panel", packages[0][1])
            subprocess.run(
                [sys.executable, "-I", "-B", "-m", "build", "--no-isolation", "--outdir", str(work)],
                cwd=root,
                env=env,
                check=True,
            )
            packages.append(verify_package(work, name))
        if packages[0][0] != packages[1][0]:
            raise ValueError("Core and panel versions differ")
        for index, kind in enumerate(("wheels", "sdist"), 1):
            dest = target / kind
            dest.mkdir()
            sums = []
            for entry in packages:
                path = entry[index]
                shutil.copyfile(path, dest / path.name)
                sums.append(f"{hashlib.sha256(path.read_bytes()).hexdigest()}  {path.name}\n")
            (dest / "SHA256SUMS").write_text("".join(sums), encoding="ascii")
    if args.windows:
        windows_bundle(target, args.core.resolve(), packages[0][0])
    print(f"Tenon {packages[0][0]} packages ready in {target}")


if __name__ == "__main__":
    main()
