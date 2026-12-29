"""Build matching, offline-installable Tenon packages from two checkouts. Never uploads."""

import argparse
from email.parser import BytesParser
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import time
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

PANEL = Path(__file__).resolve().parents[1]
DEFAULT_EPOCH = "1781654400"


def normalize_wheel(wheel, epoch):
    """Normalize archive headers, leaving all installed bytes and RECORD intact.

    Setuptools inherits the build directory's file modes. Identical packages
    built with different umasks must still match the same installer digest.
    Only call this on fresh, unsigned build output.
    """
    stamp = time.gmtime(max(int(epoch), 315532800))[:6]
    with TemporaryDirectory(dir=wheel.parent) as work:
        output = Path(work) / wheel.name
        with ZipFile(wheel) as src, ZipFile(output, "x", ZIP_DEFLATED) as dst:
            seen = set()
            for item in src.infolist():
                name = item.filename
                if (
                    name in seen
                    or "\\" in name
                    or any(part in ("", ".", "..") for part in name.split("/"))
                    or (item.external_attr >> 16) & 0o170000 not in (0, 0o100000)
                ):
                    raise ValueError(f"Unexpected wheel entry: {name}")
                seen.add(name)
                entry = ZipInfo(name, stamp)
                entry.create_system = 3
                # Tenon exposes scripts through entry points. It ships no executable payload.
                entry.external_attr = 0o100644 << 16
                dst.writestr(entry, src.read(item), compress_type=ZIP_DEFLATED)
        output.replace(wheel)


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
                "tenon_panel/transfers.py",
                "tenon_panel/portable.py",
                "tenon_panel/_win32.py",
                "tenon_panel/web/panel.js",
                "tenon_panel/web/packages.js",
                "tenon_panel/web/intake_draft.js",
                "tenon_panel/web/pdfjs/cmaps/Adobe-GB1-UCS2.bcmap",
                "tenon_panel/web/pdfjs/cmaps/LICENSE",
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


def write_source(source, target, epoch):
    """Keep the verified payload, stripping host ownership and local timestamps."""
    with tarfile.open(source) as src, target.open("xb") as raw:
        with gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=epoch) as compressed:
            with tarfile.open(mode="w|", fileobj=compressed, format=tarfile.PAX_FORMAT) as dst:
                for member in src:
                    if not (member.isfile() or member.isdir()):
                        raise ValueError(f"Unsupported source entry: {member.name}")
                    member.uid = member.gid = 0
                    member.uname = member.gname = ""
                    member.mtime = epoch
                    member.pax_headers = {}
                    member.mode = 0o755 if member.isdir() or member.mode & 0o111 else 0o644
                    if member.isdir():
                        dst.addfile(member)
                    else:
                        with src.extractfile(member) as data:
                            dst.addfile(member, data)


def pin_launcher(data, manifest):
    # The reviewed kit, not an editable venv marker, pins this exact pair.
    marker = b"MANIFEST_SHA256 = None"
    if data.count(marker) != 1:
        raise ValueError("Missing Windows release pin")
    pin = hashlib.sha256(manifest).hexdigest()
    return data.replace(marker, f'MANIFEST_SHA256 = "{pin}"'.encode("ascii"))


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
    # Normalize the archive independently of checkout times and the local time zone.
    epoch = int(os.environ.get("SOURCE_DATE_EPOCH", DEFAULT_EPOCH))
    stamp = time.gmtime(max(epoch, 315532800))[:6]

    def add(archive, relative, data):
        entry = ZipInfo(f"{name}/{relative}", stamp)
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, data, compress_type=ZIP_DEFLATED)

    with ZipFile(dest, "x", ZIP_DEFLATED) as archive:
        for path in sources:
            data = path.read_bytes()
            if path.name == "windows.py":
                data = pin_launcher(data, (target / "wheels/SHA256SUMS").read_bytes())
            if path.suffix == ".cmd":
                data = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
            add(archive, path.name, data)
        for path in sorted((target / "wheels").iterdir()):
            add(archive, f"wheels/{path.name}", path.read_bytes())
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
    pin_core(dest / "tenon_panel", core)
    return dest


def pin_core(package, core):
    # Windows needs private files and locking before Core can be installed.
    with ZipFile(core) as archive:
        for name in ("portable.py", "_win32.py"):
            (package / name).write_bytes(archive.read("tenon/" + name))
        payload = {
            name: hashlib.sha256(archive.read(name)).hexdigest()
            for name in archive.namelist()
            if name.startswith(("tenon/", "tenon_runtime/")) and not name.endswith("/")
        }
    manifest = package / "installers.json"
    records = json.loads(manifest.read_text(encoding="utf-8"))
    records = {k: v for k, v in records.items() if not k.startswith("tenon_lean-")}
    records[core.name] = dict(sha256=hashlib.sha256(core.read_bytes()).hexdigest(), bytes=core.stat().st_size)
    manifest.write_text(json.dumps(records, indent=2) + "\n", encoding="utf-8")
    # The launcher can validate a managed Core after the download is evicted.
    # Keep this reference in the shipped Panel, outside the writable Core slot.
    init = package / "__init__.py"
    # A Panel source distribution can already include a generated pin.
    body = init.read_text(encoding="utf-8")
    body = re.sub(r"^__core_pair__ = .*\n?", "", body, flags=re.MULTILINE).rstrip()
    pin = hashlib.sha256(manifest.read_bytes()).hexdigest()
    with init.open("w", encoding="utf-8", newline="\n") as out:
        out.write(f'{body}\n\n__core_pair__ = ("{pin}", {json.dumps(payload, sort_keys=True)})\n')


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
    env.setdefault("SOURCE_DATE_EPOCH", DEFAULT_EPOCH)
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
            package = verify_package(work, name)
            normalize_wheel(package[1], env["SOURCE_DATE_EPOCH"])
            packages.append(package)
        if packages[0][0] != packages[1][0]:
            raise ValueError("Core and panel versions differ")
        for index, kind in enumerate(("wheels", "sdist"), 1):
            dest = target / kind
            dest.mkdir()
            sums = []
            for entry in packages:
                path = entry[index]
                output = dest / path.name
                if kind == "sdist":
                    write_source(path, output, int(env["SOURCE_DATE_EPOCH"]))
                else:
                    shutil.copyfile(path, output)
                sums.append(f"{hashlib.sha256(output.read_bytes()).hexdigest()}  {path.name}\n")
            (dest / "SHA256SUMS").write_text("".join(sums), encoding="ascii")
    if args.windows:
        windows_bundle(target, args.core.resolve(), packages[0][0])
    print(f"Tenon {packages[0][0]} packages ready in {target}")


if __name__ == "__main__":
    main()
