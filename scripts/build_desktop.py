"""Build a native Tenon desktop bundle from a local standalone CPython and two source trees."""

import argparse
import gzip
import base64
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import platform
import plistlib
import re
import runpy
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile

PANEL = Path(__file__).resolve().parents[1]
MAC = sys.platform == "darwin"
LAUNCHER = r"""
#define _GNU_SOURCE
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#ifdef __APPLE__
#include <mach-o/dyld.h>
extern int runMenu(char **args);
#endif

static char *join(const char *left, const char *right) {
    char *result;
    if (asprintf(&result, "%s%s", left, right) < 0) exit(1);
    return result;
}

static void put(const char *key, const char *value, int overwrite) {
    if (setenv(key, value, overwrite)) { perror(key); exit(1); }
}

int main(int argc, char **argv) {
    char executable[PATH_MAX];
#ifdef __APPLE__
    uint32_t size = sizeof(executable);
    if (_NSGetExecutablePath(executable, &size)) return 1;
#else
    ssize_t size = readlink("/proc/self/exe", executable, sizeof(executable));
    if (size <= 0 || size >= (ssize_t)sizeof(executable)) return 1;
    executable[size] = 0;
#endif
    char *dir = realpath(executable, NULL);
    if (!dir || !strrchr(dir, '/')) return 1;
    *strrchr(dir, '/') = 0;
#ifdef __APPLE__
    *strrchr(dir, '/') = 0;
#endif
    char *root = join(dir, "/Resources");
    char *bin = join(root, "/runtime/bin");
    const char *path = getenv("PATH");
    put("PATH", join(bin, join(":", path && *path ? path : "/usr/bin:/bin")), 1);
    unsetenv("PYTHONHOME");
    unsetenv("PYTHONPATH");
    unsetenv("PYTHONEXECUTABLE");
    unsetenv("PYTHONSTARTUP");
    unsetenv("PYTHONPYCACHEPREFIX");
    unsetenv("__PYVENV_LAUNCHER__");
    unsetenv("VIRTUAL_ENV");
    put("PYTHONSAFEPATH", "1", 1);
    put("PYTHONNOUSERSITE", "1", 1);
    put("PYTHONDONTWRITEBYTECODE", "1", 1);
    const char *certs[] = {"/etc/ssl/cert.pem", "/etc/ssl/certs/ca-certificates.crt",
                           "/etc/pki/tls/certs/ca-bundle.crt", "/etc/ssl/ca-bundle.pem", NULL};
    for (int i = 0; certs[i]; i++) {
        if (!access(certs[i], R_OK)) { put("SSL_CERT_FILE", certs[i], 0); break; }
    }
    int preview = PREVIEW;
    for (int i = 1; i < argc; i++) if (!strcmp(argv[i], "--preview")) preview = 1;
    if (preview && getenv("HOME"))
        put("TENON_TOOLS_HOME", join(getenv("HOME"), "/.local/share/tenon/desktop-preview"), 0);
    char **args = calloc(argc + 6, sizeof(char *));
    if (!args) return 1;
    int n = 0;
    args[n++] = join(bin, "/python3");
    args[n++] = "-I";
    args[n++] = "-B";
    args[n++] = "-s";
    args[n++] = join(root, "/app/tenon_panel/launcher.py");
    if (PREVIEW) args[n++] = "--preview";
#ifdef __APPLE__
    // Finder expects the original executable to service Launch Services events.
    // Keep explicit command-line invocations as the foreground Python process.
    if (argc == 1 || (argc == 2 && !strncmp(argv[1], "-psn_", 5))) return runMenu(args);
#endif
    for (int i = 1; i < argc; i++) args[n++] = argv[i];
    execv(args[0], args);
    perror("Tenon");
    return 1;
}
"""


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(args, **options):
    result = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, **options)
    if result.returncode:
        raise RuntimeError(f"{args[0]} failed ({result.returncode})\n{result.stdout}")
    return result.stdout


def copy(source, target):
    require(source.is_file() and not source.is_symlink(), f"Expected a regular file: {source}")
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)


def stage_wheel(work, builder, repo, name, patterns, *, core_wheel=None):
    """Build offline in a clean staging area. Never include a worktree wholesale."""
    root = work / name
    for pattern in ("pyproject.toml", "LICENSE", "README.md", *patterns):
        for source in repo.glob(pattern):
            rel = source.relative_to(repo)
            if any(part.startswith(".") for part in rel.parts):
                continue
            require(source.resolve() == source, f"Symlink in package source: {rel}")
            copy(source, root / rel)
    # Share the package builder's pairing rules even when run with python -I.
    # Do not rely on a pin copied from a previous build in the checkout.
    kit = runpy.run_path(str(PANEL / "scripts/build_packages.py"))
    if core_wheel is not None:
        kit["pin_core"](root / "tenon_panel", core_wheel)
    env = os.environ.copy()
    env.setdefault("SOURCE_DATE_EPOCH", kit["DEFAULT_EPOCH"])
    run([builder, "-I", "-m", "build", "--wheel", "--no-isolation"], cwd=root, env=env)
    (wheel,) = (root / "dist").glob(f"{name}-*-py3-none-any.whl")
    kit["normalize_wheel"](wheel, env["SOURCE_DATE_EPOCH"])
    version = wheel.name.split("-")[1]
    require(re.fullmatch(r"\d+\.\d+\.\d+", version), "Expected a stable package version")
    info = f"{name}-{version}.dist-info"
    with zipfile.ZipFile(wheel) as archive:
        records = io.StringIO(archive.read(f"{info}/RECORD").decode())
        seen = set()
        for path, digest, size in csv.reader(records):
            parts = path.split("/")
            require(
                path not in seen and "\\" not in path and all(p and not p.startswith(".") for p in parts),
                f"Unsafe or duplicate wheel path: {path}",
            )
            seen.add(path)
            require(stat.S_ISREG(archive.getinfo(path).external_attr >> 16), f"Invalid member: {path}")
            if parts[0] != info:
                require(
                    (root / path).is_file() and (root / path).read_bytes() == archive.read(path),
                    f"Unexpected file: {path}",
                )
            if path != f"{info}/RECORD":
                data = archive.read(path)
                expected = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode()
                require(digest == f"sha256={expected}" and str(len(data)) == size, f"Bad RECORD: {path}")
        require(len(seen) == len(archive.namelist()), "Wheel has unrecorded files")
    return wheel, version


def package(work, resources, builder, core, identity="-"):
    wheel, core_version = stage_wheel(
        work,
        builder,
        core,
        "tenon_lean",
        (
            "tenon/*.py",
            "tenon/Probe.lean",
            "tenon/ProofUse.lean.inc",
            "tenon_runtime/*.py",
            "tenon_runtime/credential_service.m",
            "tenon_runtime/credential_http.inc",
        ),
    )
    panel, version = stage_wheel(
        work,
        builder,
        PANEL,
        "tenon_panel",
        (
            "tenon_panel/*.py",
            "tenon_panel/installers.json",
            "tenon_panel/examples_data/*.json.gz",
            "tenon_panel/web/*.html",
            "tenon_panel/web/*.css",
            "tenon_panel/web/*.js",
            "tenon_panel/web/*.svg",
            "tenon_panel/web/codex.png",
            "tenon_panel/web/katex/*.min.*",
            "tenon_panel/web/katex/LICENSE",
            "tenon_panel/web/katex/fonts/*.woff2",
            "tenon_panel/web/katex/fonts/OFL.txt",
            "tenon_panel/web/pdfjs/*.mjs",
            "tenon_panel/web/pdfjs/LICENSE",
            "tenon_panel/web/pdfjs/cmaps/LICENSE",
            "tenon_panel/web/pdfjs/cmaps/*.bcmap",
        ),
        core_wheel=wheel,
    )
    require(version == core_version, "Mismatched core and panel versions")
    app = resources / "app"
    with zipfile.ZipFile(panel) as archive:
        archive.extractall(app)
    for name in (
        "launcher.py",
        "installers.json",
        "web/start.html",
        "web/start.js",
        "web/packages.js",
        "web/mathlib.js",
        "web/start.css",
        "web/index.html",
        "web/guide.js",
        "web/guide.css",
        "web/katex/LICENSE",
        "web/pdfjs/LICENSE",
        "web/pdfjs/cmaps/LICENSE",
        "web/pdfjs/cmaps/Adobe-GB1-UCS2.bcmap",
        "web/katex/fonts/OFL.txt",
    ):
        require((app / "tenon_panel" / name).stat().st_size, f"Missing panel asset: {name}")
    if MAC:
        # Build the native, signed helper from exactly the core staged above.
        # End users do not need a compiler to use the desktop bundle.
        helper = resources.parent / "Helpers" / "Tenon Credentials"
        run(
            [
                builder,
                "-I",
                "-B",
                "-c",
                "import sys; sys.path.insert(0, sys.argv[1]); from tenon_runtime.credentials import build; build(sys.argv[2], identity=sys.argv[3])",
                work / "tenon_lean",
                helper,
                identity,
            ]
        )
        helper.chmod(0o755)
    copy(wheel, app / wheel.name)
    manifest = dict(file=wheel.name, sha256=hashlib.sha256(wheel.read_bytes()).hexdigest())
    (app / "core.json").write_text(json.dumps(manifest) + "\n", encoding="utf-8")
    copy(PANEL / "LICENSE", resources / "Licenses" / "Tenon-Panel.txt")
    copy(core / "LICENSE", resources / "Licenses" / "Tenon.txt")
    return version


def runtime(resources):
    """Copy the standalone interpreter, never the builder's environment or installed packages."""
    prefix = Path(sys.base_prefix).resolve()
    require(
        sys.implementation.name == "cpython" and sys.version_info >= (3, 11) and (prefix / "BUILD").is_file(),
        "Run this script with a uv-managed standalone CPython >= 3.11",
    )
    name = f"python{sys.version_info.major}.{sys.version_info.minor}"
    source = prefix / "lib" / name
    dest = resources / "runtime"
    target = dest / "bin" / name
    copy(prefix / "bin" / name, target)
    target.chmod(0o755)
    for alias in ("python", "python3"):
        (target.parent / alias).symlink_to(name)
    if not MAC:
        for lib in (prefix / "lib").glob(f"lib{name}.so*"):
            if lib.is_symlink():
                require(lib.resolve().parent == lib.parent, "External libpython link")
                (dest / "lib").mkdir(exist_ok=True)
                (dest / "lib" / lib.name).symlink_to(lib.resolve().name)
            else:
                copy(lib, dest / "lib" / lib.name)
    for directory, dirs, files in os.walk(source):
        dirs[:] = [
            p
            for p in dirs
            if p
            not in (
                "__pycache__",
                "site-packages",
                "test",
                "tests",
                "idlelib",
                "tkinter",
                "turtledemo",
                "ensurepip",
            )
            and not p.startswith((".", "config-"))
        ]
        for file in files:
            if file.startswith((".", "_tkinter")) or file.endswith((".pyc", ".pyo", ".pth")):
                continue
            src = Path(directory) / file
            out = dest / "lib" / name / src.relative_to(source)
            copy(src, out)
            if file.startswith("_sysconfigdata") and file.endswith(".py"):
                # uv expands the install prefix when it installs standalone Python.
                text = out.read_text().replace(str(prefix), "@TENON_PREFIX@")
                text = re.sub(r"(?:/private)?/tmp/tmp[\w-]+/(?:Python-[0-9.]+|tools)", "@TENON_PREFIX@", text)
                out.write_text(
                    text + "\nimport sys as _sys\nbuild_time_vars = {k: v.replace("
                    "'@TENON_PREFIX@', _sys.base_prefix) if isinstance(v, str) else v "
                    "for k, v in build_time_vars.items()}\n"
                )
    copy(source / "LICENSE.txt", resources / "Licenses" / "Python.txt")
    copy(prefix / "BUILD", dest / "BUILD")
    return target


def mac_icon(resources):
    """Render the panel's own SVG mark at each Finder icon resolution."""
    mark = resources / "app/tenon_panel/web/mark.svg"
    with tempfile.TemporaryDirectory() as tmp:
        iconset = Path(tmp) / "Tenon.iconset"
        iconset.mkdir()
        for points in (16, 32, 128, 256, 512):
            for scale in (1, 2):
                pixels = str(points * scale)
                suffix = "@2x" if scale == 2 else ""
                image = iconset / f"icon_{points}x{points}{suffix}.png"
                run(["/usr/bin/sips", "-s", "format", "png", "-z", pixels, pixels, mark, "--out", image])
        run(["/usr/bin/iconutil", "-c", "icns", "-o", resources / "Tenon.icns", iconset])


def native(bundle, version, preview, interpreter, identity="-"):
    base = bundle / "Contents" if MAC else bundle
    exe = (base / "MacOS" if MAC else base) / "Tenon"
    exe.parent.mkdir(parents=True, exist_ok=True)
    sources = ["-x", "c", "-"]
    if MAC:
        sources = [
            "-mmacosx-version-min=11.0",
            "-fobjc-arc",
            "-framework",
            "Cocoa",
            "-x",
            "objective-c",
            "-",
            PANEL / "scripts" / "desktop_macos.m",
        ]
    run(
        ["cc", "-Os", "-Wall", "-Werror", f"-DPREVIEW={int(preview)}", "-o", exe, *sources],
        input=LAUNCHER,
    )
    if MAC:
        label = bundle.stem
        mac_icon(base / "Resources")
        info = dict(
            CFBundleIconFile="Tenon.icns",
            CFBundleName=label,
            CFBundleDisplayName=label,
            CFBundleExecutable="Tenon",
            CFBundleIdentifier="io.github.shealizon.tenon" + (".preview" if preview else ""),
            CFBundlePackageType="APPL",
            CFBundleVersion=version,
            CFBundleShortVersionString=version,
            LSMinimumSystemVersion="11.0",
            LSUIElement=True,
        )
        (base / "Info.plist").write_bytes(plistlib.dumps(info))
        flags = ["--timestamp=none"] if identity == "-" else ["--options", "runtime", "--timestamp"]
        for code in (interpreter, *base.rglob("*.so"), bundle):
            run(["/usr/bin/codesign", "--force", "--sign", identity, *flags, code])
        verify_signature(bundle)


def verify_signature(bundle):
    if MAC:
        run(["/usr/bin/codesign", "--verify", "--strict", "--deep", bundle])


def audit(bundle):
    forbidden = tuple(
        str(p).encode() for p in (Path.home(), PANEL, Path(sys.base_prefix).resolve()) if len(str(p)) > 2
    )
    for path in bundle.rglob("*"):
        if path.is_symlink():
            require(path.resolve().is_relative_to(bundle) and path.exists(), f"Broken/external link {path}")
            continue
        if not path.is_file():
            continue
        require(
            path.name
            not in {
                "auth.json",
                ".env",
                ".netrc",
                "credentials.json",
                "id_rsa",
                "id_ed25519",
                "sitecustomize.py",
                "usercustomize.py",
            }
            and "site-packages" not in path.parts
            and path.suffix not in {".pyc", ".key", ".pem", ".p12", ".pfx"},
            f"Unexpected private file in bundle: {path}",
        )
        data = path.read_bytes()
        if path.suffix == ".whl" or path.suffix == ".zip":
            with zipfile.ZipFile(path) as archive:
                data = b"\n".join(
                    gzip.decompress(archive.read(p)) if p.endswith(".gz") else archive.read(p)
                    for p in archive.namelist()
                )
        require(not any(marker in data for marker in forbidden), f"Build host path in {path}")
        require(
            not re.search(
                rb"-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----|sk-(?:proj-)?[a-zA-Z0-9_-]{36,}|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[a-zA-Z0-9_]{70,}",
                data,
            ),
            f"Possible credential in {path}",
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--builder",
        type=Path,
        default=Path(sys.executable),
        help="Python environment with build, wheel and setuptools >= 77.0.3",
    )
    parser.add_argument("--core", type=Path, default=PANEL.parent / "Tenon", help="Tenon source checkout")
    parser.add_argument("--output", type=Path, default=PANEL / "dist", help="Parent of the new bundle")
    parser.add_argument("--preview", action="store_true", help="Always run in the isolated preview mode")
    parser.add_argument(
        "--mac-identity", default="-", help="SHA-1 fingerprint of a Developer ID Application certificate"
    )
    args = parser.parse_args()
    if args.mac_identity != "-" and (not MAC or not re.fullmatch(r"[A-Fa-f0-9]{40}", args.mac_identity)):
        parser.error("--mac-identity requires macOS and a 40-character certificate fingerprint")
    require(MAC or sys.platform.startswith("linux"), "Build on the target macOS or Linux machine")
    require(platform.machine().lower() in ("arm64", "aarch64", "x86_64", "amd64"), "Unsupported architecture")
    name = "Tenon Preview" if args.preview else "Tenon"
    dest = args.output.resolve() / (name + ".app" if MAC else name.replace(" ", "-"))
    require(not dest.exists() and not dest.is_symlink(), f"{dest} already exists. Choose a fresh --output.")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        work = Path(tmp)
        # Exercise a non-ASCII installation path including spaces before publishing the bundle.
        bundle = work / "Tenon 冷启动" / dest.name
        resources = (bundle / "Contents" if MAC else bundle) / "Resources"
        print("Building core and panel wheels locally...", flush=True)
        version = package(work, resources, args.builder.absolute(), args.core.resolve(), args.mac_identity)
        interpreter = runtime(resources)
        native(bundle, version, args.preview, interpreter, args.mac_identity)
        audit(bundle)
        print("Testing the desktop launcher in temporary homes...", flush=True)
        test = PANEL / "tests" / "check_desktop.py"
        run([sys.executable, "-I", "-B", test, bundle] + (["--preview"] if args.preview else []), cwd=work)
        if MAC:
            # Run the same delegate as Finder without opening a browser, a menu or the pasteboard.
            home = work / "test-home"
            home.mkdir(mode=0o700)
            probe = work / "check-menu"
            run(
                [
                    "cc",
                    "-mmacosx-version-min=11.0",
                    "-Os",
                    "-Wall",
                    "-Werror",
                    "-fobjc-arc",
                    "-framework",
                    "Cocoa",
                    PANEL / "tests" / "check_macos.m",
                    "-o",
                    probe,
                ]
            )
            run([probe, bundle / "Contents" / "MacOS" / "Tenon", home], cwd=work, timeout=55)
        verify_signature(bundle)
        bundle.rename(dest)
    print(f"Tenon {version} ({platform.system()} {platform.machine()}) ready: {dest}")


if __name__ == "__main__":
    main()
