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

HERE = Path(__file__).resolve().parent
CHAIN = "leanprover/lean4:v4.35.0"
CODEX_APP = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex"
PACKAGES = ("core", "elan", "lean", "codex", "mathlib")
ROOT = Path(os.environ.get("TENON_TOOLS_HOME", Path.home() / ".local/share/tenon/desktop")).resolve()


def environment():
    folders = [
        ROOT / "bin",
        ROOT / "elan/bin",
        Path.home() / ".elan/bin",
        Path.home() / ".local/bin",
        Path("/opt/homebrew/bin"),
        Path("/usr/local/bin"),
    ]
    os.environ["PATH"] = os.pathsep.join(
        dict.fromkeys([str(ROOT / "bin"), *os.get_exec_path(), *map(str, folders)])
    )
    if (ROOT / "elan/bin/elan").exists():
        os.environ["ELAN_HOME"] = str(ROOT / "elan")
    if (ROOT / "bin/codex").is_file():
        os.environ.setdefault("TENON_CODEX", str(ROOT / "bin/codex"))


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

        return __version__ if __version__.startswith("0.21.") else ""
    except ImportError:
        return ""


def codex():
    specified = os.getenv("TENON_CODEX")
    return shutil.which(specified) if specified else shutil.which("codex") or shutil.which(CODEX_APP)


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
        )
        return result.stdout.strip() if result.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def _display_email(client):
    """Read one display field only. Older clients may not provide an email."""
    from tenon_runtime.codex import CodexError

    try:
        result = client._rpc("account/read", dict(refreshToken=False))
    except (CodexError, OSError, ValueError):
        return None
    account = result.get("account") if isinstance(result, dict) else None
    if not isinstance(account, dict) or account.get("type") != "chatgpt":
        return None
    email = account.get("email")
    if (
        isinstance(email, str)
        and email.isprintable()
        and len(email) <= 254
        and re.fullmatch(r'[^\s@<>"\\]+@[^\s@<>"\\]+', email)
    ):
        return email
    return None


def package_spec(key):
    system = platform.system()
    arch = {"arm64": "aarch64", "amd64": "x86_64"}.get(platform.machine().lower(), platform.machine().lower())
    target = {
        "Darwin": "apple-darwin",
        "Linux": "unknown-linux-" + ("musl" if key == "codex" else "gnu"),
    }.get(system)
    name = f"{key}-{arch}-{target}.tar.gz"
    return name, json.loads((HERE / "installers.json").read_text())[name]


DEMO_MODELS = {"demo": ["low", "medium", "high"], "demo-fast": ["low", "medium"]}


def preview_catalog(home):
    """Keep the sandbox independent of the user's Codex account and model list."""
    folder = home / "mock-codex"
    if folder.is_symlink():
        raise ValueError("Invalid preview directory")
    folder.mkdir(mode=0o700, exist_ok=True)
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
            from tenon_runtime.presets import _systems

            ready = _systems(self.home)[0]["ready"]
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
        if hashlib.sha256(path.read_bytes()).hexdigest() != spec["sha256"]:
            path.unlink(missing_ok=True)
            raise ValueError("checksum")
        return path, name[:-7]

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
            )
            self.process = proc
            try:
                while proc.poll() is None:
                    if self.cancel.wait(0.15):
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
                with tarfile.open(source, "r:gz") as archive:
                    member = next(m for m in archive if m.isfile() and Path(m.name).name in (name, tool.name))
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
                    os.replace(tool, ROOT / "bin/codex")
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
                    "from pathlib import Path; from tenon_runtime.presets import _install_mathlib; import sys; _install_mathlib(Path(sys.argv[1]))",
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
        from tenon_runtime.codex import Codex, CodexError
        from tenon_runtime.connections import _read

        if _read(self.home)["version"] != version:
            return None
        try:
            with (
                tempfile.TemporaryDirectory() as tmp,
                Codex(Path(tmp), executable=tool, timeout=5, home=self.home) as client,
            ):
                client._connect()
                email = _display_email(client)
        except (OSError, ValueError, subprocess.SubprocessError, CodexError):
            return None
        return email if _read(self.home)["version"] == version else None

    def accounts(self, refresh=False):
        from tenon_runtime import connections, role_models
        from tenon_runtime.codex import Codex, CodexError, checked_profile, client_environment
        from tenon_runtime.codex_login import _models
        from tenon_runtime.preferences import preferred_model

        # Discovery is read-only. The CLI may have switched subscriptions since
        # the last installation, so its on-disk cache cannot authorize a choice.
        data = connections._read(self.home)
        live = None
        models, levels = [], {}
        logged = False
        email = None
        tool = codex()
        if tool and not self.preview:
            try:
                profile = checked_profile(self.home, state=data)
                flags = ["-c", 'cli_auth_credentials_store="file"'] if profile else []
                logged = (
                    subprocess.run(
                        [tool, *flags, "login", "status"],
                        env=client_environment(profile),
                        stdin=subprocess.DEVNULL,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        timeout=12,
                    ).returncode
                    == 0
                )
                if logged:
                    with (
                        tempfile.TemporaryDirectory() as tmp,
                        Codex(Path(tmp), executable=tool, timeout=12, home=self.home) as client,
                    ):
                        client._connect()
                        live = _models(client)
                        email = _display_email(client)
                    if live:
                        models, levels = role_models.detected_options(
                            self.home,
                            dict(codex_models=live, codex_recommended=getattr(live, "recommended", None)),
                        )
            except (OSError, ValueError, subprocess.SubprocessError, CodexError):
                pass
        routes = []
        if logged:
            routes.append(
                dict(
                    name="Codex",
                    id="codex",
                    choices=models,
                    levels=levels,
                    preferred=models[0] if models else None,
                )
            )
        for row in data["connections"]:
            names = [m["model"] for m in row["models"]]
            prefix = "api:" + row["id"] + ":"
            routes.append(
                dict(
                    name=row["name"],
                    id=row["id"],
                    choices=[prefix + n for n in names],
                    levels={prefix + m["model"]: m["efforts"] for m in row["models"]},
                    preferred=prefix + preferred_model(names) if names else None,
                )
            )
        account = dict(
            version=data["version"],
            routes=routes,
            login=logged,
            saved=data["defaults"].get("model"),
            efforts=data["defaults"].get("efforts", {}),
            roles=data["defaults"].get("roles", {}),
        )
        with self.lock:
            self.observed_codex = live
            self.account = account
        return dict(account, email=email)

    def save(self, data):
        from tenon_runtime import connections, preferences
        from tenon.store import write

        prefs = preferences.validated(data.get("prefs"))
        model = data.get("model")
        lang = data.get("lang", "en")
        if lang not in ("en", "zh-CN") or self.preview or not self.account or not self.verified:
            raise ValueError()
        route = next((r for r in self.account["routes"] if model in r["choices"]), None)
        if not route or type(data.get("version")) is not int or self.account["version"] != data["version"]:
            raise ValueError()
        # Preserve explicit role choices still supported by this account.
        # A removed role override must not transfer its old effort to a different model.
        roles = {k: v for k, v in self.account["roles"].items() if v in route["choices"]}
        levels = {
            k: v
            for k, v in self.account["efforts"].items()
            if roles.get(k, model) == self.account["roles"].get(k, self.account["saved"])
            and v in route["levels"].get(roles.get(k, model), [])
        }
        effort = data.get("effort")
        if effort not in (None, "keep", "auto") and effort not in route["levels"].get(model, []):
            raise ValueError()
        if effort != "keep":
            levels = {k: v for k, v in levels.items() if k in roles}
            if effort and effort in route["levels"].get(model, []):
                levels.update({role: effort for role in connections.ROLES if not roles.get(role)})
        connections.dispatch(
            self.home,
            dict(
                action="defaults",
                version=self.account["version"],
                defaults=dict(model=model, roles=roles, efforts=levels),
            ),
            observed_codex=self.observed_codex if route["id"] == "codex" else None,
        )
        first = self.fresh and not (self.home / "preferences.json").exists()
        write(self.home / "preferences.json", prefs)
        if first:
            from .examples import initialize

            self.fresh = False
            initialize(self.home, lang)
        return {"ok": True}

    def save_demo(self, data):
        from tenon_runtime import connections, preferences
        from tenon.store import write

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
        write(self.home / "preferences.json", prefs)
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
                from tenon.store import write
                from tenon_runtime import preferences

                try:
                    prefs = preferences.validated(data["prefs"])
                except KeyError as e:
                    raise ValueError("Invalid preferences") from e
                write(self.home / "preferences.json", prefs)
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
                self.signal(signal.SIGSTOP)
            elif action in ("resume", "stop"):
                if action == "stop":
                    self.cancel.set()
                self.resume.set()
                self.signal(signal.SIGCONT)
            elif action not in ("state", "check", "install", "verify", "pause"):
                raise ValueError()
            return self.state()
