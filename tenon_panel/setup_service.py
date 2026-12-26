"""First-run setup. Only named packages from the bundled manifest may be installed."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext
import hashlib
import importlib.util
import io
import json
import os
import platform
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import zipfile

from . import __version__

WINDOWS = os.name == "nt"
HERE = Path(__file__).resolve().parent
CHAIN = "leanprover/lean4:v4.35.0"
LEAN_VERSION = CHAIN.split(":v")[-1]
CODEX_APP = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex"
CODEX_APPS = (
    CODEX_APP,
    "/Applications/ChatGPT.app/Contents/Resources/codex-cli/codex",
    "/Applications/Codex.app/Contents/MacOS/codex",
)
PACKAGES = ("core", "elan", "lean", "codex", "mathlib")
MATHLIB_STAGES = ("deps", "build", "index", "download", "unpack", "verify", "publish")
ROOT = Path(os.environ.get("TENON_TOOLS_HOME", Path.home() / ".local/share/tenon/desktop")).resolve()


def environment():
    suffix = ".exe" if WINDOWS else ""
    folders = [ROOT / "elan/bin", Path.home() / ".elan/bin", Path.home() / ".local/bin"]
    elan_home = os.environ.get("ELAN_HOME")
    if elan_home:
        folders.append(Path(elan_home).expanduser() / "bin")
    if WINDOWS:
        local = os.environ.get("LOCALAPPDATA")
        if local:
            folders.extend([Path(local) / "Programs/elan/bin", Path(local) / "bin"])
        folders.append(Path("C:/Program Files/elan/bin"))
    else:
        folders.extend([Path("/opt/homebrew/bin"), Path("/usr/local/bin")])
    os.environ["PATH"] = os.pathsep.join(
        dict.fromkeys([str(ROOT / "bin"), *os.get_exec_path(), *map(str, folders)])
    )
    if (ROOT / ("elan/bin/elan" + suffix)).exists():
        os.environ["ELAN_HOME"] = str(ROOT / "elan")
    tool = managed_codex()
    if not os.environ.get("TENON_CODEX") and (ROOT / "use-local-codex").is_file():
        if local := local_codex():
            os.environ["TENON_CODEX"] = local
    # A stale TENON_CODEX must not hide a freshly installed managed CLI.
    selected = os.environ.get("TENON_CODEX")
    if tool.is_file() and (not selected or not _candidate(selected)):
        os.environ["TENON_CODEX"] = str(tool)


def activate(folder):
    if folder.parent == ROOT / "core":
        # Keep the sealed extraction unchanged in this process and all children.
        sys.dont_write_bytecode = True
        os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
    if str(folder) not in sys.path:
        sys.path.insert(0, str(folder))
    os.environ["PYTHONPATH"] = os.pathsep.join(
        dict.fromkeys(
            [str(folder), str(HERE.parent), *filter(None, os.getenv("PYTHONPATH", "").split(os.pathsep))]
        )
    )


CORE_SERIES = __version__.rsplit(".", 1)[0] + "."
CORE_WHEEL = f"tenon_lean-{__version__}-py3-none-any.whl"


def bundled():
    manifest = HERE.parent / "core.json"
    if manifest.is_file():
        item = json.loads(manifest.read_text())
        if item["file"] != CORE_WHEEL or not re.fullmatch("[0-9a-f]{64}", item["sha256"]):
            raise ValueError("version")
        return HERE.parent / CORE_WHEEL, item["sha256"]


def core_digest():
    pack = bundled()
    if pack:
        return pack[1]
    try:
        return package_spec("core")[1]["sha256"]
    except RuntimeError:
        return None


def core_path():
    digest = core_digest()
    return ROOT / "core" / digest[:20] if digest else None


def _core_version(package):
    path = package / "version.py"
    if path.is_file():
        m = re.search(r"""^__version__\s*=\s*["']([0-9.]+)["']""", path.read_text(encoding="utf-8"), re.M)
        if m:
            return m[1]
    return ""


def core_ready():
    # Never cache imports from an incompatible local package in the bootstrap process.
    if "tenon_runtime" not in sys.modules:
        path = core_path()
        if path and (path / ".ready").is_file():
            marker = path / ".ready"
            if path.resolve() != path or marker.is_symlink() or marker.read_text() != core_digest():
                return ""
            if _core_version(path / "tenon_runtime") != __version__:
                return ""
            activate(path)
        spec = importlib.util.find_spec("tenon_runtime")
        if not spec or not spec.origin or not _core_version(Path(spec.origin).parent).startswith(CORE_SERIES):
            return ""
    try:
        from tenon_runtime.version import __version__ as version

        return version if version.startswith(CORE_SERIES) else ""
    except ImportError:
        return ""


def core_source():
    """Only a safe label is returned by automatic discovery."""
    spec = importlib.util.find_spec("tenon_runtime")
    if not spec or not spec.origin:
        return ""
    return "managed" if Path(spec.origin).resolve().parents[1] == core_path() else "local"


def _candidate(path):
    try:
        path = Path(path).expanduser()
        if path.is_file() and os.access(path, os.X_OK):
            return str(path)
    except (OSError, TypeError, ValueError):
        pass
    return None


def managed_codex():
    return ROOT / ("bin/codex.exe" if WINDOWS else "bin/codex")


def codex():
    specified = os.getenv("TENON_CODEX")
    if specified:
        found = _candidate(specified)
        if found:
            return found
        if "/" not in specified and "\\" not in specified:
            return shutil.which(specified)
        return None
    return _candidate(managed_codex()) or local_codex()


def local_codex():
    candidates = []
    if sys.platform == "darwin":
        candidates.extend((CODEX_APP, *[path for path in CODEX_APPS if path != CODEX_APP]))
    if WINDOWS:
        local = os.environ.get("LOCALAPPDATA")
        appdata = os.environ.get("APPDATA")
        for folder in filter(None, (local, appdata)):
            candidates.extend(
                [
                    Path(folder) / "Programs/Codex/codex.exe",
                    Path(folder) / "Programs/OpenAI/Codex/codex.exe",
                    Path(folder) / "npm/codex.cmd",
                ]
            )
    paths = [p for p in os.get_exec_path() if p and Path(p).resolve() != ROOT / "bin"]
    candidates.append(shutil.which("codex", path=os.pathsep.join(paths)))
    return next(
        (found for p in candidates if p and (found := _candidate(p)) and codex_source(found) != "managed"),
        None,
    )


def tool_source(name):
    path = shutil.which(name)
    return "managed" if path and Path(path).resolve().is_relative_to(ROOT) else "local"


def codex_source(tool):
    if not tool:
        return ""
    try:
        path = Path(tool).resolve()
        managed = (ROOT / "bin").resolve()
        if path.parent == managed:
            return "managed"
        if str(path).startswith(str(Path.home().resolve())):
            return "local"
        if sys.platform == "darwin" and "/Applications/" in str(path):
            return "app"
    except (OSError, RuntimeError, ValueError):
        pass
    return "local"


def inspect(args, timeout=7, cwd=None):
    try:
        result = subprocess.run(
            args,
            capture_output=True,
            stdin=subprocess.DEVNULL,
            timeout=timeout,
            text=True,
            errors="replace",
            cwd=cwd or HERE,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        return result.stdout.strip() if result.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


class CommandError(RuntimeError):
    """Keep a small, safe diagnostic. Tool output can contain private paths and URLs."""

    def __init__(self, returncode, log):
        super().__init__("command")
        self.returncode = returncode
        size = log.seek(0, os.SEEK_END)
        log.seek(max(0, size - 4096))
        tail = log.read(4096).lower()
        if WINDOWS and re.search(rb"os error 3[23]\b|sharing violation|being used by another process", tail):
            self.reason = "locked"
        elif b"no space left" in tail or b"not enough space on the disk" in tail:
            self.reason = "space"
        elif b"permission denied" in tail or b"access is denied" in tail:
            self.reason = "access"
        elif b"could not resolve host" in tail or b"connection timed out" in tail:
            self.reason = "network"
        else:
            self.reason = ""


def codex_status(tool, version):
    if not version:
        return "missing"
    if not WINDOWS:
        return "ready"
    # Older CLIs can pass login and model/list yet omit thread provenance.
    # Probe with a disposable profile, without opening a user session or sending a turn.
    from tenon_runtime.codex import Codex, CodexError, CodexTimeout

    for _ in range(2):
        try:
            with tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                with Codex(root, home=root, executable=tool, timeout=10) as client:
                    client._connect()
                    client._open_thread(None)
            return "ready"
        except (OSError, CodexTimeout):
            continue
        except CodexError as exc:
            if exc.category not in ("transport", "timeout", "server_busy"):
                return "incompatible"
        except (ValueError, TypeError, KeyError, AttributeError):
            return "incompatible"
    # Transient startup failures do not establish a protocol mismatch.
    return "error"


def package_spec(key):
    if key == "core":
        # The Panel release pins the matching wheel. The browser cannot choose the package or URL.
        spec = json.loads((HERE / "installers.json").read_text(encoding="utf-8")).get(CORE_WHEEL)
        if (
            not isinstance(spec, dict)
            or not isinstance(spec.get("sha256"), str)
            or not re.fullmatch("[a-f0-9]{64}", spec["sha256"])
            or type(spec.get("bytes")) is not int
            or not 0 < spec["bytes"] <= 64 * 1024 * 1024
        ):
            raise RuntimeError("bundle")
        return CORE_WHEEL, dict(
            spec, url=f"https://github.com/Shealizon/Tenon/releases/download/v{__version__}/{CORE_WHEEL}"
        )
    system = platform.system()
    arch = {"arm64": "aarch64", "amd64": "x86_64"}.get(platform.machine().lower(), platform.machine().lower())
    target = {
        "Darwin": "apple-darwin",
        "Linux": "unknown-linux-" + ("musl" if key == "codex" else "gnu"),
    }.get(system)
    if system == "Windows":
        # Elan publishes an x64 Windows installer. Keep Codex native on Arm.
        name = "elan-x86_64-pc-windows-msvc.zip" if key == "elan" else f"codex-{arch}-pc-windows-msvc.exe.zip"
    else:
        name = f"{key}-{arch}-{target}.tar.gz"
    return name, json.loads((HERE / "installers.json").read_text())[name]


DEMO_MODELS = {"demo": ["low", "medium", "high"], "demo-fast": ["low", "medium"]}


def preview_catalog(home):
    """Keep the sandbox independent of the user's Codex account and model list."""
    folder = home / "codex" / "default"
    for path in (folder.parent, folder):
        if path.is_symlink() or (hasattr(path, "is_junction") and path.is_junction()):
            raise ValueError("Invalid preview directory")
        path.mkdir(mode=0o700, exist_ok=True)
    file = folder / "models_cache.json"
    if not file.exists():
        models = [
            dict(
                slug=name,
                visibility="list",
                supported_reasoning_levels=[dict(effort=level) for level in levels],
            )
            for name, levels in DEMO_MODELS.items()
        ]
        with file.open("x", encoding="utf-8") as stream:
            json.dump({"models": models}, stream)


class Setup:
    def __init__(self, home, preview=False):
        self.home = Path(home)
        self.preview = preview
        self.lock = threading.RLock()
        self.resume = threading.Event()
        self.resume.set()
        self.cancel = threading.Event()
        self.rows = {name: dict(status="checking") for name in PACKAGES}
        self.busy = False
        self.checked = False
        self.verified = False
        self.mathlib_started = None
        self.current = ""
        self.process = None
        self.account = None
        self.observed_codex = None
        self.catalog_cli = None
        self.lean_cmd = []
        self.local_cli = None

    def prefs(self):
        if not core_ready():
            return {}
        from tenon_runtime.preferences import load

        return load(self.home)

    def show(self, query):
        from urllib.parse import parse_qs

        q = parse_qs(query)
        if q.get("setup") == ["1"]:
            return True
        if (self.preview and q.get("practice") == ["1"]) or q.get("examples") == ["1"]:
            return not core_ready()
        if self.preview:
            return True
        if q.get("run") or self.prefs():
            return False
        # Only a real project identifies a pre-onboarding workspace. Browsing
        # recordings can leave an empty runs directory in an otherwise fresh home.
        if not core_ready():
            return True
        from tenon_runtime.state import run_ids

        return not run_ids(self.home)

    def update(self, key, status, **data):
        with self.lock:
            self.rows[key] = dict(status=status, **data)

    def refresh_catalog(self, tool):
        try:
            from tenon_runtime.codex_login import refresh_models

            refresh_models(self.home, tool=tool, background=True)
        except (ImportError, RuntimeError, OSError):
            # The last good catalog remains usable, even offline or with an older core.
            pass

    def check(self):
        environment()
        self.verified = False
        version = core_ready()
        self.update(
            "core",
            "ready" if version else "missing",
            version=version,
            **({"source": core_source()} if version else {}),
        )

        def native():
            tool = codex()
            if tool and codex_source(tool) != "managed":
                self.local_cli = tool
            value = inspect([tool, "--version"]) if tool else ""
            status = codex_status(tool, value) if version else ("ready" if value else "missing")
            self.update(
                "codex",
                status,
                version=value[:52],
                source=codex_source(tool),
                has_local=bool(_candidate(self.local_cli) or local_codex()),
                has_managed=bool(_candidate(managed_codex())),
                **({"code": "probe"} if status == "error" else {}),
            )
            if version and not self.preview and status == "ready" and self.catalog_cli != (tool, value):
                self.catalog_cli = (tool, value)
                threading.Thread(target=self.refresh_catalog, args=(tool,), daemon=True).start()

        def lean():
            elan = inspect(["elan", "--version"])
            self.update(
                "elan",
                "ready" if elan else "missing",
                version=elan.split(" (")[0][:42],
                source=tool_source("elan") if elan else "",
            )
            available = any(
                line.partition(" ")[0] == CHAIN
                for line in inspect(["elan", "toolchain", "list"]).splitlines()
            )
            cmd = ["elan", "run", CHAIN] if available else []
            # Avoid invoking an elan shim that would implicitly download a toolchain.
            direct = shutil.which("lean")
            if (
                not available
                and direct
                and shutil.which("elan")
                and os.path.samefile(direct, shutil.which("elan"))
            ):
                direct = None
            value = inspect(cmd + ["lean", "--version"]) if available or direct else ""
            ok = bool(
                re.search(rf"version {re.escape(LEAN_VERSION)}\b", value)
                and inspect(cmd + ["lake", "--version"])
            )
            self.lean_cmd = cmd
            self.update(
                "lean",
                "ready" if ok else "missing",
                version=LEAN_VERSION if ok else "",
                source=tool_source("elan" if cmd else "lean") if ok else "",
            )

        with ThreadPoolExecutor(max_workers=2) as pool:
            a, b = pool.submit(native), pool.submit(lean)
            a.result()
            b.result()
        self.check_mathlib()
        self.checked = True

    def check_mathlib(self):
        ready = False
        if self.rows["core"]["status"] == "ready" and self.rows["lean"]["status"] == "ready":
            from tenon_runtime.presets import dispatch

            ready = dispatch(self.home, {"action": "systems"})["systems"][0]["ready"]
        if ready:
            self.update("mathlib", "ready", source="managed")
        else:
            missing = [key for key in ("core", "lean") if self.rows[key]["status"] != "ready"]
            self.update("mathlib", "optional", **({"blocked_by": missing} if missing else {}))

    def progress(self, key, done, total, speed=0):
        self.update(key, "installing", done=done, total=total, speed=int(speed))

    def download(self, key):
        name, spec = package_spec(key)
        dest = ROOT / "downloads"
        dest.mkdir(mode=0o700, parents=True, exist_ok=True)
        if dest.resolve() != dest:
            raise PermissionError("download")
        path = dest / (spec["sha256"] + ".part")
        if path.is_symlink() or path.exists() and (not path.is_file() or path.stat().st_nlink != 1):
            raise PermissionError("download")
        total = spec["bytes"]
        start = path.stat().st_size if path.exists() else 0
        if start < total:
            req = Request(spec["url"], headers={"Range": f"bytes={start}-"} if start else {})
            try:
                response = urlopen(req, timeout=45)
            except HTTPError as exc:
                if key == "core" and exc.code in (404, 410):
                    raise RuntimeError("bundle") from exc
                raise
            with response as r:
                if r.status != 206:
                    start = 0
                done = start
                begin = time.monotonic()
                with path.open("ab" if start else "wb") as f:
                    while True:
                        self.checkpoint()
                        chunk = r.read(131072)
                        if not chunk:
                            break
                        done += len(chunk)
                        if done > total:
                            raise ValueError("checksum")
                        f.write(chunk)
                        self.progress(key, done, total, (done - start) / max(0.1, time.monotonic() - begin))
        if key == "core" and path.stat().st_size < total:
            # Preserve an interrupted transfer for a Range retry.
            raise RuntimeError("download")
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
        if path.stat().st_size != total or digest.hexdigest() != spec["sha256"]:
            path.unlink(missing_ok=True)
            raise ValueError("checksum")
        return path, name.removesuffix(".tar.gz").removesuffix(".zip")

    def checkpoint(self):
        self.resume.wait()
        if self.cancel.is_set():
            raise InterruptedError()

    def read_mathlib_progress(self, stream):
        # The installer is a separate process. Never forward logs or paths to the browser.
        with stream:
            for line in iter(lambda: stream.readline(256), b""):
                try:
                    item = json.loads(line)
                except (ValueError, RecursionError):
                    continue
                if not isinstance(item, dict) or item.get("stage") not in MATHLIB_STAGES:
                    continue
                done, total = item.get("done"), item.get("total")
                details = {}
                if item.get("cleaning") is True:
                    details = dict(cleaning=True)
                elif type(done) is int and type(total) is int and 0 <= done <= total and 0 < total <= 10**9:
                    details = dict(done=done, total=total)
                self.update("mathlib", "installing", stage=item["stage"], **details)

    def command(self, argv, cwd=None, *, mathlib=False, **env):
        self.checkpoint()
        with tempfile.TemporaryFile() as log:
            proc = subprocess.Popen(
                argv,
                cwd=cwd or ROOT,
                env=dict(os.environ, **env),
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE if mathlib else log,
                stderr=log,
                start_new_session=True,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            self.process = proc
            reader = None
            if mathlib:
                reader = threading.Thread(target=self.read_mathlib_progress, args=(proc.stdout,), daemon=True)
                reader.start()
            try:
                while proc.poll() is None:
                    if self.cancel.wait(0.15):
                        if WINDOWS:
                            from tenon.portable import kill_tree

                            kill_tree(proc)
                        else:
                            self.signal(signal.SIGTERM)
                            try:
                                proc.wait(timeout=3)
                            except subprocess.TimeoutExpired:
                                self.signal(signal.SIGKILL)
                        proc.wait()
                        raise InterruptedError()
                self.checkpoint()
                if proc.returncode:
                    raise CommandError(proc.returncode, log)
            finally:
                if reader:
                    reader.join()
                self.process = None

    def signal(self, sig):
        p = self.process
        if p and p.poll() is None:
            try:
                os.killpg(p.pid, sig)
            except ProcessLookupError:
                pass

    def install_core(self):
        from . import maintenance

        pack = bundled()
        sibling = HERE.parent.parent / "Tenon"
        if pack:
            archive, expected = pack
        elif (HERE.parent / "pyproject.toml").is_file() and _core_version(
            sibling / "tenon_runtime"
        ).startswith(CORE_SERIES):
            activate(sibling)
            if not core_ready():
                raise RuntimeError("version")
            return
        else:
            name, spec = package_spec("core")
            expected = spec["sha256"]
            archive = ROOT / "downloads" / name
            if (
                archive.is_symlink()
                or archive.exists()
                and (not archive.is_file() or archive.stat().st_size != spec["bytes"])
            ):
                raise ValueError("offline")
            if not archive.is_file():
                archive, _ = self.download("core")
        # Verify the exact bytes we unpack, including offline and resumed downloads.
        data = archive.read_bytes()
        if hashlib.sha256(data).hexdigest() != expected:
            raise ValueError("offline" if not pack and archive.name == CORE_WHEEL else "checksum")
        target = core_path()
        target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        if target.resolve() != target or target.exists():
            raise RuntimeError("version")
        self.update("core", "unpacking")
        with tempfile.TemporaryDirectory(dir=target.parent) as t:
            tmp = Path(t) / "payload"
            if not zipfile.is_zipfile(io.BytesIO(data)):
                raise ValueError("version")
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                for name in z.namelist():
                    if (
                        name.split("/", 1)[0]
                        not in ("tenon", "tenon_runtime", f"tenon_lean-{__version__}.dist-info")
                        or ".." in name.split("/")
                        or "\\" in name
                        or ":" in name
                    ):
                        raise ValueError("version")
                required = {
                    "tenon_runtime/__init__.py",
                    "tenon_runtime/cli.py",
                    "tenon/portable.py",
                    "tenon/Probe.lean",
                    "tenon/ProofUse.lean.inc",
                }
                if not required.issubset(z.namelist()) or len(set(z.namelist())) != len(z.namelist()):
                    raise ValueError("version")
                z.extractall(tmp)
            if _core_version(tmp / "tenon_runtime") != __version__:
                raise ValueError("version")
            self.checkpoint()
            (tmp / ".ready").write_text(expected)
            maintenance.seal_core(tmp)
            tmp.rename(target)
        activate(target)
        if not core_ready():
            raise RuntimeError("version")

    def install(self, key):
        self.current = key
        self.update(key, "installing")
        ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
        if key == "core":
            self.install_core()
        elif key in ("elan", "codex"):
            source, name = self.download(key)
            self.update(key, "unpacking")
            with tempfile.TemporaryDirectory(dir=ROOT) as t:
                tool = Path(t) / ("elan-init" if key == "elan" else "codex")
                if WINDOWS:
                    tool = tool.with_suffix(".exe")
                    with zipfile.ZipFile(source) as archive:
                        if key == "codex":
                            # Preserve the verified Windows CLI's adjacent runtime and sandbox tools.
                            archive.extractall(t)
                            (Path(t) / name).rename(tool)
                        else:
                            archive.extract(tool.name, t)
                else:
                    with tarfile.open(source, "r:gz") as archive:
                        member = next(
                            m for m in archive if m.isfile() and Path(m.name).name in (name, tool.name)
                        )
                        with archive.extractfile(member) as inp, tool.open("wb") as out:
                            shutil.copyfileobj(inp, out)
                tool.chmod(0o755)
                if key == "elan":
                    self.command(
                        [str(tool), "-y", "--no-modify-path", "--default-toolchain", "none"],
                        ELAN_HOME=str(ROOT / "elan"),
                    )
                else:
                    # Validate the staged binary before replacing a working installation.
                    self.probe_codex(str(tool))
                    self.checkpoint()
                    (ROOT / "bin").mkdir(exist_ok=True)
                    if WINDOWS:
                        for sibling in Path(t).iterdir():
                            if sibling != tool:
                                if sibling.is_dir():
                                    shutil.copytree(sibling, ROOT / "bin" / sibling.name, dirs_exist_ok=True)
                                else:
                                    os.replace(sibling, ROOT / "bin" / sibling.name)
                    os.replace(tool, ROOT / "bin" / tool.name)
                    self.select_codex(str(managed_codex()))
            environment()
        elif key == "lean":
            self.command(["elan", "toolchain", "install", CHAIN])
        elif key == "mathlib":
            self.command(
                [
                    sys.executable,
                    "-c",
                    "from pathlib import Path; from tenon_runtime.presets import dispatch; "
                    "import inspect, json, sys; "
                    "report = lambda row: print(json.dumps(row), flush=True); "
                    "opts = {'progress': report} if 'progress' in inspect.signature(dispatch).parameters else {}; "
                    "dispatch(Path(sys.argv[1]), dict(action='install_mathlib'), **opts)",
                    str(self.home),
                ],
                mathlib=True,
            )
        self.checkpoint()
        if key != "mathlib":
            self.update(key, "ready")

    def verify_lean(self):
        self.current = "lean"
        self.verified = False
        self.update("lean", "verifying")
        for attempt in range(2):
            try:
                with tempfile.TemporaryDirectory() as tmp:
                    path = Path(tmp)
                    (path / "Check.lean").write_text(
                        "example (n : Nat) : n + 0 = n := rfl\n", encoding="utf-8"
                    )
                    self.command(self.lean_cmd + ["lean", "Check.lean"], path)
                break
            except (CommandError, OSError) as exc:
                locked = getattr(exc, "winerror", None) in (32, 33) or getattr(exc, "reason", "") == "locked"
                if not WINDOWS or attempt or not locked:
                    raise
                self.cancel.wait(0.3)
                self.checkpoint()
        self.update(
            "lean", "ready", version=LEAN_VERSION, source=tool_source("elan" if self.lean_cmd else "lean")
        )
        self.verified = True

    def probe_codex(self, tool):
        value = inspect([tool, "--version"]) if tool else ""
        if not value or (core_ready() and codex_status(tool, value) != "ready"):
            raise RuntimeError("verify")

    def select_codex(self, tool):
        # Only a source preference persists. Personal login and sessions stay separate.
        ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
        marker = ROOT / "use-local-codex"
        if codex_source(tool) == "managed":
            marker.unlink(missing_ok=True)
        else:
            marker.touch(mode=0o600)
        os.environ["TENON_CODEX"] = tool
        self.catalog_cli = self.account = self.observed_codex = None

    def worker(self, keys, verify, source=None):
        from . import maintenance

        previous = None
        old_tool = None
        try:
            # A failed example does not imply a missing installation, even for older clients.
            if not self.checked or not keys or self.rows["lean"].get("code") == "lean_check":
                self.check()
            managed = [k for k in keys if k != "mathlib"]
            if managed:
                self.current = managed[0]
            with maintenance.installing(ROOT) if managed else nullcontext():
                for key in managed:
                    self.checkpoint()
                    if key == "codex" and source:
                        self.current = key
                        old_tool = codex()
                        if self.rows[key]["status"] == "ready":
                            previous = self.rows[key]
                        candidate = (
                            (_candidate(self.local_cli) or local_codex())
                            if source == "local"
                            else _candidate(managed_codex())
                        )
                        if not candidate and source == "managed":
                            self.install(key)
                        else:
                            self.update(key, "checking")
                            self.probe_codex(candidate)
                            self.checkpoint()
                            self.select_codex(candidate)
                        self.check()
                        if self.rows[key]["status"] != "ready":
                            raise RuntimeError("verify")
                        previous = None
                    elif self.rows[key]["status"] != "ready":
                        # A second workspace may have finished while this one was checking.
                        if key != "core" or not core_ready():
                            self.install(key)
                        self.check()
                        if self.rows[key]["status"] != "ready":
                            raise RuntimeError("verify")
            optional = "mathlib" in keys and self.rows["mathlib"]["status"] != "ready"
            if optional and verify and not shutil.which("git"):
                self.current = "mathlib"
                raise RuntimeError("git")
            if (
                verify
                and (not optional or not self.verified)
                and all(self.rows[k]["status"] == "ready" for k in ("core", "lean"))
            ):
                self.verify_lean()
            if optional:
                self.mathlib_started = time.monotonic()
                self.install("mathlib")
                self.check_mathlib()
                if self.rows["mathlib"]["status"] != "ready":
                    raise RuntimeError("verify")
        except InterruptedError:
            if self.current:
                self.update(self.current, "missing")
        except Exception as e:
            code = (
                str(e)
                if str(e) in ("checksum", "offline", "version", "bundle", "git", "verify", "command")
                else "download"
            )
            if isinstance(e, BlockingIOError):
                code = "busy"
            details = {}
            if self.current == "mathlib":
                stage = self.rows["mathlib"].get("stage")
                if stage in MATHLIB_STAGES:
                    details["stage"] = stage
            if self.current in ("mathlib", "lean") and isinstance(e, CommandError):
                details.update(exit_code=e.returncode, reason=e.reason)
            if self.current == "lean":
                if self.rows["lean"]["status"] == "verifying":
                    code = "lean_check"
                elif code in ("command", "download"):
                    code = "lean_install"
                if isinstance(e, OSError):
                    if getattr(e, "winerror", None) in (32, 33):
                        details["reason"] = "locked"
                    elif isinstance(e, PermissionError):
                        details["reason"] = "access"
            self.update(self.current or "core", "error", code=code, **details)
        finally:
            with self.lock:
                if previous and old_tool:
                    if codex() != old_tool:
                        self.select_codex(old_tool)
                    self.rows["codex"] = dict(previous, switch_failed=not self.cancel.is_set())
                self.busy = False
                self.mathlib_started = None
                self.current = ""
                self.resume.set()

    def state(self):
        rows = self.rows.copy()
        if not self.resume.is_set() and self.current in rows:
            rows[self.current] = dict(rows[self.current], paused=True)
        if self.mathlib_started is not None:
            # Mathlib is queued behind the required tools.  Reporting it as
            # installing made the whole setup look paused while Elan/Lean
            # were still being prepared and gave users no useful progress.
            if rows["mathlib"]["status"] in ("optional", "checking", "missing"):
                if not self.current or self.current == "mathlib":
                    rows["mathlib"] = dict(status="installing", stage="prepare")
                else:
                    rows["mathlib"] = dict(status="queued", stage="prepare")
            if rows["mathlib"]["status"] == "installing":
                rows["mathlib"] = dict(rows["mathlib"], elapsed=int(time.monotonic() - self.mathlib_started))
        return dict(
            rows=rows,
            maintenance=True,
            busy=self.busy,
            current=self.current,
            verified=self.verified,
            checked=self.checked,
            paused=not self.resume.is_set(),
            preview=self.preview,
            prefs=self.prefs(),
            platform=platform.system(),
            cpus=os.cpu_count() or 2,
        )

    def identity(self, version):
        # Only an explicitly opened account view needs this. Keep the address
        # out of settings files, session records, logs and the general catalog.
        if self.preview or type(version) is not int or not core_ready() or not (tool := codex()):
            return None
        from tenon_runtime.connections import identity

        return identity(self.home, version, tool)

    def accounts(self, refresh=False):
        from tenon_runtime.connections import discover

        account, live, email = discover(self.home, None if self.preview else codex())
        with self.lock:
            self.observed_codex = live
            self.account = account
        return dict(account, email=email)

    def save(self, data):
        from tenon_runtime import connections, preferences

        prefs = preferences.validated(data.get("prefs"))
        model = data.get("model")
        lang = data.get("lang", "en")
        if lang not in ("en", "zh-CN") or self.preview or not self.account or not self.verified:
            raise ValueError()
        route = next((r for r in self.account["routes"] if model in r["choices"]), None)
        if not route or type(data.get("version")) is not int or self.account["version"] != data["version"]:
            raise ValueError()
        connections.select_model(
            self.home, self.account, model, effort=data.get("effort"), observed_codex=self.observed_codex
        )
        # Browsing examples reads only packaged recordings. Only explicit imports run Lean.
        preferences.save(self.home, prefs)
        return {"ok": True}

    def save_demo(self, data):
        from tenon_runtime import connections, preferences

        if not self.preview or not self.verified or os.getenv("TENON_PRACTICE") != "1":
            raise ValueError()
        prefs = preferences.validated(data.get("prefs"))
        model = data.get("model")
        effort = data.get("effort")
        if model not in DEMO_MODELS or effort not in ["auto", *DEMO_MODELS[model]]:
            raise ValueError()
        defaults = connections.defaults(self.home)
        levels = {} if effort == "auto" else {role: effort for role in connections.ROLES}
        connections.dispatch(
            self.home,
            dict(
                action="defaults",
                version=defaults["version"],
                defaults=dict(model=model, efforts=levels, roles={}),
            ),
        )
        preferences.save(self.home, prefs)
        return {"ok": True}

    def dispatch(self, data):
        action = data.get("action")
        if action in ("components", "cleanup"):
            from . import maintenance

            if self.preview or not core_ready() or self.show(""):
                raise ValueError()
            if action == "components":
                if set(data) != {"action"}:
                    raise ValueError()
                return maintenance.components(self)
            if set(data) != {"action", "token"} or not isinstance(data["token"], str):
                raise ValueError()
            try:
                return maintenance.cleanup(self, data["token"])
            except BlockingIOError:
                return {"error": "busy"}
            except ValueError:
                return {"error": "stale"}
            except OSError:
                return {"error": "cleanup"}
        if action == "demo" and self.preview:
            return self.save_demo(data)
        if action == "identity":
            return {"email": self.identity(data.get("version"))}
        if action == "accounts":
            return self.accounts(data.get("refresh") is True)
        if action == "save":
            with self.lock:
                return self.save(data)
        with self.lock:
            if action == "workspace_location":
                if self.preview or not core_ready() or self.show("") or set(data) != {"action"}:
                    raise ValueError()
                return {"path": str(self.home.resolve())}
            if action == "save_preferences":
                # Changing proof defaults must never initialize a fresh home
                # or commit account/model changes from the setup wizard.
                if self.preview or self.show("") or set(data) != {"action", "prefs"}:
                    raise ValueError()
                from tenon_runtime import preferences

                try:
                    prefs = preferences.validated(data["prefs"])
                except KeyError as e:
                    raise ValueError("Invalid preferences") from e
                preferences.save(self.home, prefs)
                return {"prefs": prefs}
            if action == "install" and data.keys() - {"action", "keys", "source"}:
                raise ValueError()
            if action in ("check", "install", "verify") and not self.busy:
                keys = data.get("keys", []) if action == "install" else []
                if not isinstance(keys, list) or any(k not in PACKAGES for k in keys):
                    raise ValueError()
                source = data.get("source")
                if source is not None and (keys != ["codex"] or source not in ("managed", "local")):
                    raise ValueError()
                keys = [
                    k
                    for k in PACKAGES
                    if k in keys
                    or (k == "elan" and "lean" in keys)
                    or (k in ("core", "lean", "elan") and "mathlib" in keys)
                ]
                self.busy = True
                self.mathlib_started = time.monotonic() if "mathlib" in keys else None
                if self.mathlib_started is not None and self.rows["mathlib"]["status"] == "error":
                    self.update("mathlib", "optional")
                self.cancel.clear()
                self.resume.set()
                threading.Thread(
                    target=self.worker, args=(keys, action != "check", source), daemon=True
                ).start()
            elif action == "pause" and self.busy:
                self.resume.clear()
                # Windows pauses at the next download or setup boundary.
                if not WINDOWS:
                    self.signal(signal.SIGSTOP)
            elif action in ("resume", "stop"):
                # Resume before notifying the cancellation thread. A SIGCONT
                # following SIGTERM can race an already exiting process group.
                if not WINDOWS and not self.resume.is_set():
                    self.signal(signal.SIGCONT)
                if action == "stop":
                    self.cancel.set()
                self.resume.set()
            elif action not in ("state", "check", "install", "verify", "pause"):
                raise ValueError()
            return self.state()
