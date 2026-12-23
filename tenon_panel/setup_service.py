"""First-run setup. Only named packages from the bundled manifest may be installed."""

from concurrent.futures import ThreadPoolExecutor
import hashlib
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
from urllib.request import Request, urlopen
import zipfile

WINDOWS = os.name == "nt"
HERE = Path(__file__).resolve().parent
CHAIN = "leanprover/lean4:v4.35.0"
CODEX_APP = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex"
PACKAGES = ("core", "elan", "lean", "codex", "mathlib")
ROOT = Path(os.environ.get("TENON_TOOLS_HOME", Path.home() / ".local/share/tenon/desktop")).resolve()


def environment():
    suffix = ".exe" if WINDOWS else ""
    folders = [ROOT / "elan/bin", Path.home() / ".elan/bin", Path.home() / ".local/bin"]
    if not WINDOWS:
        folders.extend([Path("/opt/homebrew/bin"), Path("/usr/local/bin")])
    os.environ["PATH"] = os.pathsep.join(
        dict.fromkeys([str(ROOT / "bin"), *os.get_exec_path(), *map(str, folders)])
    )
    if (ROOT / ("elan/bin/elan" + suffix)).exists():
        os.environ["ELAN_HOME"] = str(ROOT / "elan")
    tool = ROOT / ("bin/codex" + suffix)
    if tool.is_file():
        os.environ.setdefault("TENON_CODEX", str(tool))


def activate(folder):
    if str(folder) not in sys.path:
        sys.path.insert(0, str(folder))
    os.environ["PYTHONPATH"] = os.pathsep.join(
        dict.fromkeys(
            [str(folder), str(HERE.parent), *filter(None, os.getenv("PYTHONPATH", "").split(os.pathsep))]
        )
    )


def bundled():
    manifest = HERE.parent / "core.json"
    if not manifest.exists():
        return None
    item = json.loads(manifest.read_text())
    return HERE.parent / item["file"], item["sha256"]


def core_path():
    pack = bundled()
    if pack:
        return ROOT / "core" / pack[1][:20]
    return None


def core_ready():
    path = core_path()
    if path and (path / ".ready").exists():
        activate(path)
    try:
        from tenon_runtime.version import __version__

        return __version__ if __version__.startswith("0.22.") else ""
    except ImportError:
        return ""


def codex():
    specified = os.getenv("TENON_CODEX")
    if specified:
        return shutil.which(specified)
    return shutil.which("codex") or (shutil.which(CODEX_APP) if sys.platform == "darwin" else None)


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


def package_spec(key):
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
        # Check before setup writes account details. Never add examples to an
        # existing workspace, including one where all projects were deleted.
        self.fresh = not preview and not any(
            (self.home / name).exists()
            for name in (
                "preferences.json",
                "collections.json",
                "connections.json",
                "pilot/history.sqlite3",
                "feedback/history.sqlite3",
            )
        )
        runs = self.home / "runs"
        if self.fresh:
            try:
                self.fresh = not runs.is_symlink() and (not runs.exists() or not any(runs.iterdir()))
            except OSError:
                self.fresh = False
        self.lock = threading.RLock()
        self.resume = threading.Event()
        self.resume.set()
        self.cancel = threading.Event()
        self.rows = {name: dict(status="checking") for name in PACKAGES}
        self.busy = False
        self.checked = False
        self.verified = False
        self.current = ""
        self.process = None
        self.account = None
        self.observed_codex = None
        self.temporary = None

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

    def check(self):
        environment()
        self.verified = False
        version = core_ready()
        if self.temporary and core_path() and not (core_path() / ".ready").exists():
            version = ""
        self.update("core", "ready" if version else "missing", version=version)

        def native():
            tool = codex()
            value = inspect([tool, "--version"]) if tool else ""
            self.update("codex", "ready" if value else "missing", version=value[:52])

        def lean():
            elan = inspect(["elan", "--version"])
            self.update("elan", "ready" if elan else "missing", version=elan.split(" (")[0][:42])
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
            ok = bool(re.search(r"version 4\.35\.0\b", value) and inspect(cmd + ["lake", "--version"]))
            self.lean_cmd = cmd
            self.update("lean", "ready" if ok else "missing", version="4.35.0" if ok else "")

        with ThreadPoolExecutor(max_workers=2) as pool:
            a, b = pool.submit(native), pool.submit(lean)
            a.result()
            b.result()
        ready = False
        if version:
            from tenon_runtime.presets import dispatch

            ready = dispatch(self.home, {"action": "systems"})["systems"][0]["ready"]
        self.update("mathlib", "ready" if ready else "optional")
        self.checked = True

    def progress(self, key, done, total, speed=0):
        self.update(key, "installing", done=done, total=total, speed=int(speed))

    def download(self, key):
        name, spec = package_spec(key)
        dest = ROOT / "downloads"
        dest.mkdir(mode=0o700, parents=True, exist_ok=True)
        path = dest / (spec["sha256"] + ".part")
        total = spec["bytes"]
        start = path.stat().st_size if path.exists() else 0
        if start < total:
            req = Request(spec["url"], headers={"Range": f"bytes={start}-"} if start else {})
            with urlopen(req, timeout=45) as r:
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
                            raise ValueError("size")
                        f.write(chunk)
                        self.progress(key, done, total, (done - start) / max(0.1, time.monotonic() - begin))
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
        if digest.hexdigest() != spec["sha256"]:
            path.unlink(missing_ok=True)
            raise ValueError("checksum")
        return path, name.removesuffix(".tar.gz").removesuffix(".zip")

    def checkpoint(self):
        self.resume.wait()
        if self.cancel.is_set():
            raise InterruptedError()

    def command(self, argv, cwd=None, **env):
        self.checkpoint()
        with tempfile.TemporaryFile() as log:
            proc = subprocess.Popen(
                argv,
                cwd=cwd or ROOT,
                env=dict(os.environ, **env),
                stdin=subprocess.DEVNULL,
                stdout=log,
                stderr=subprocess.STDOUT,
                start_new_session=True,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            self.process = proc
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
                    raise RuntimeError("command")
            finally:
                self.process = None

    def signal(self, sig):
        p = self.process
        if p and p.poll() is None:
            try:
                os.killpg(p.pid, sig)
            except ProcessLookupError:
                pass

    def install_core(self, temporary=False):
        pack = bundled()
        if pack:
            archive, expected = pack
            if hashlib.sha256(archive.read_bytes()).hexdigest() != expected:
                raise ValueError("checksum")
            target = core_path()
            if temporary:
                self.temporary = tempfile.TemporaryDirectory()
                target = Path(self.temporary.name) / "core"
            target.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(dir=target.parent) as t:
                tmp = Path(t) / "payload"
                with zipfile.ZipFile(archive) as z:
                    z.extractall(tmp)
                (tmp / ".ready").write_text(expected)
                if not target.exists():
                    tmp.rename(target)
            activate(target)
        else:
            # Support a local checkout with a sibling Tenon tree as well.
            sibling = HERE.parent.parent / "Tenon"
            if not (sibling / "tenon_runtime/version.py").exists():
                raise RuntimeError("bundle")
            activate(sibling)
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
                    (ROOT / "bin").mkdir(exist_ok=True)
                    if WINDOWS:
                        for sibling in Path(t).iterdir():
                            if sibling != tool:
                                if sibling.is_dir():
                                    shutil.copytree(sibling, ROOT / "bin" / sibling.name, dirs_exist_ok=True)
                                else:
                                    os.replace(sibling, ROOT / "bin" / sibling.name)
                    os.replace(tool, ROOT / "bin" / tool.name)
            environment()
        elif key == "lean":
            self.command(["elan", "toolchain", "install", CHAIN])
        elif key == "mathlib":
            if not shutil.which("git"):
                raise RuntimeError("git")
            self.command(
                [
                    sys.executable,
                    "-c",
                    "from pathlib import Path; from tenon_runtime.presets import dispatch; import sys; dispatch(Path(sys.argv[1]), dict(action='install_mathlib'))",
                    str(self.home),
                ]
            )
        self.checkpoint()
        self.update(key, "ready")

    def worker(self, keys, verify):
        try:
            if not self.checked or not keys:
                self.check()
            for key in keys:
                self.checkpoint()
                if self.rows[key]["status"] != "ready":
                    self.install(key)
                    self.check()
                    if self.rows[key]["status"] != "ready":
                        raise RuntimeError("verify")
            if verify and all(self.rows[k]["status"] == "ready" for k in ("core", "lean")):
                self.current = "lean"
                self.update("lean", "verifying")
                with tempfile.TemporaryDirectory() as tmp:
                    (Path(tmp) / "Check.lean").write_text("example (n : Nat) : n + 0 = n := rfl\n")
                    self.command(self.lean_cmd + ["lean", "Check.lean"], Path(tmp))
                self.update("lean", "ready", version="4.35.0")
                self.verified = True
        except InterruptedError:
            if self.current:
                self.update(self.current, "missing")
        except Exception as e:
            code = (
                str(e)
                if str(e) in ("checksum", "version", "bundle", "git", "verify", "command")
                else "download"
            )
            self.update(self.current or "core", "error", code=code)
        finally:
            with self.lock:
                self.busy = False
                self.current = ""
                self.resume.set()

    def state(self):
        return dict(
            rows=self.rows.copy(),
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
        first = self.fresh and not (self.home / "preferences.json").exists()
        preferences.save(self.home, prefs)
        if first:
            from .examples import initialize

            self.fresh = False
            initialize(self.home, lang)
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
            if action == "browse":
                if self.busy:
                    raise ValueError()
                if not core_ready():
                    self.install_core(temporary=True)
                return {"ok": True}
            if action in ("check", "install", "verify") and not self.busy:
                keys = data.get("keys", []) if action == "install" else []
                if not isinstance(keys, list) or any(k not in PACKAGES for k in keys):
                    raise ValueError()
                keys = [
                    k
                    for k in PACKAGES
                    if k in keys
                    or (k == "elan" and "lean" in keys)
                    or (k in ("core", "lean", "elan") and "mathlib" in keys)
                ]
                self.busy = True
                self.cancel.clear()
                self.resume.set()
                threading.Thread(target=self.worker, args=(keys, action != "check"), daemon=True).start()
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
