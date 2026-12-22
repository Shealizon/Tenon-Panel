"""Build matching, offline-installable Tenon packages from two checkouts. Never uploads."""

import argparse
from email.parser import BytesParser
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
from zipfile import ZipFile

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
                "tenon_panel/web/panel.js",
                "tenon_panel/web/start.html",
                "tenon_panel/installers.json",
            ],
        }
        for resource in required[name]:
            if not archive.read(resource):
                raise ValueError(f"Empty resource: {resource}")
    return version, wheel, source


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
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
    print(f"Tenon {packages[0][0]} packages ready in {target}")


if __name__ == "__main__":
    main()
