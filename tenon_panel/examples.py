"""One-time import of ordinary, owner-controlled proof projects."""

from functools import lru_cache
import gzip
import hashlib
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4
import threading

from tenon.portable import file_lock, open_local
from tenon_runtime import collections, connections, preferences, scope
from tenon_runtime.monitor_library import delivery_current
from tenon_runtime.report import save_review
from tenon_runtime.state import RunError, encode, run_ids
from . import example_run as recipes

TITLES = {
    "add": ("Commutativity of addition", "加法交换律"),
    "prime": ("Is every prime odd?", "所有素数都是奇数吗？"),
    "even": ("An even product", "连续自然数的积是偶数"),
    "sqrt": ("The irrationality of √2", "√2 的无理性"),
    "route": ("Repairing a false lemma", "错误引理与证明改线"),
}

_NOTES = {
    "add": (
        "Use commutativity, then apply the successor function to both sides.",
        "先用加法交换律交换两个加数，再对等式两边取后继。",
    ),
    "prime": (
        "2 is prime and even. This counterexample refutes the original claim.",
        "2 是素数且为偶数，构成原命题的反例。",
    ),
    "even": (
        "The parity lemma is verified. Resume the imported project to prove the product is even.",
        "奇偶性引理已核验。导入后可继续证明乘积为偶数。",
    ),
    "sqrt": (
        "A solution would yield a smaller positive denominator, contradicting infinite descent.",
        "若存在解，就能构造分母更小的正整数解，由无穷递降法得到矛盾。",
    ),
    "route": (
        "Doubling fails to increase zero. The weaker bound n ≤ n + n suffices after adding one.",
        "当 n = 0 时严格增大不成立。改用 n ≤ n + n，再将右侧加一即可证明原目标。",
    ),
}

# Read-only compatibility for existing English imports from 0.20.
_DISPLAY_VERSION = "en.1:45603117aeda0a5e7148f872f0be084796fb11e0a6d23fa2cbb5f47c755c491e"
_LEXICON_HASH = "4b578ee3038ca759e7d2783509af721d13e5acb7ce29dd482bb3145a55ae4039"
_LABEL_FIELDS = frozenset(
    (
        "short_name",
        "statement",
        "via",
        "steps",
        "reason",
        "blocked",
        "detail",
        "summary",
        "message",
        "text",
        "instruction",
        "assumptions",
        "note",
    )
)


@lru_cache(maxsize=1)
def _labels():
    raw = (Path(__file__).with_name("examples_data") / "legacy-labels.json.gz").read_bytes()
    if hashlib.sha256(raw).hexdigest() != _LEXICON_HASH:
        return None, {}
    return json.loads(gzip.decompress(raw))


@lru_cache(maxsize=1)
def _recorded_goals():
    from .assets import asset

    catalog = json.loads(asset("/recordings.json")[0])
    return {
        (lang, row["goal"]): records["/api/runs/" + row["id"]]
        for lang, records in catalog.items()
        for row in records["/api/runs"]
    }


def _example_summary(home, run, view):
    """Display older imports without modifying their evidence or inventing an Owner event."""
    result = view.get("delivery")
    if not result or result.get("note") or view.get("integrity") or not result.get("fingerprint"):
        return None
    lang, goal = view.get("language", "en"), view.get("goal")
    try:
        if not goal or (lang, goal) not in _recorded_goals():
            return None
        manifest = collections.read(home).get("imports", {})
        if not isinstance(manifest, dict) or not any(manifest.get(key) == run for key in TITLES):
            return None
        original = _recorded_goals()[lang, goal]
        if (
            original["state"] == view["state"]
            and original["delivery"]["fingerprint"] == result["fingerprint"]
        ):
            return original["delivery"]["note"]
        # The parity exercise is deliberately supplied halfway through.
        if (
            goal == "even"
            and manifest.get("even") == run
            and view["state"] == "completed"
            and result["accepted"]
        ):
            root = view["goals"][goal]
            if root["header"] and all(root[k] == original["goals"][goal][k] for k in ("statement", "header")):
                return (
                    "Lean verified that two consecutive natural numbers have an even product.",
                    "Lean 已核验两个连续自然数的乘积可被 2 整除。",
                )[lang == "zh-CN"]
    except (RunError, OSError, KeyError, EOFError, ValueError):
        return None


def display_labels(home, run, view):
    """Apply exact phrase matches only to the panel response, after all evidence checks."""
    from tenon_runtime.monitor_data import matches_document

    # Only the initial, scripted segment is attributable to the bundled example.
    events = view.get("events", [])
    if events and any(e["data"].get("channel") == "python" for e in events):
        try:
            if run in collections.example_links(collections.read(home))["ids"]:
                cut = next(
                    (
                        e["id"] - 1
                        for e in events
                        if e["kind"] == "start" or e["data"].get("channel") == "monitor"
                    ),
                    events[-1]["id"],
                )
                view = dict(view, example_through=cut)
        except (OSError, RunError, ValueError):
            pass
    if summary := _example_summary(home, run, view):
        view = dict(view, delivery=dict(view["delivery"], example_summary=summary))
    if view.get("language", "en") != "en":
        return view
    try:
        document, labels = _labels()
    except (OSError, ValueError, EOFError):
        return view
    if not document or not matches_document(
        home, run, language="en", version=_DISPLAY_VERSION, digest=document
    ):
        return view

    def project(data, key=None):
        if isinstance(data, dict):
            return {k: project(v, k) for k, v in data.items()}
        if isinstance(data, list):
            return [project(v, key) for v in data]
        if isinstance(data, str) and key in _LABEL_FIELDS:
            return labels.get(data, data)
        return data

    sections = (
        "statement",
        "scope",
        "goals",
        "delivery",
        "input",
        "progress",
        "events",
        "jobs",
        "task_prefix",
    )
    return {**view, **{k: project(view[k], k) for k in sections if k in view}}


def _prepare(home, folder, key, lang):
    token = recipes.locale.set(lang)
    try:
        db = getattr(recipes, key)(folder, TITLES[key][lang == "zh-CN"])
    finally:
        recipes.locale.reset(token)
    target = home / "runs" / db.id
    info = db.info()
    config = info["config"]
    default = connections.defaults(home)
    config.update(connections.for_project(default))
    prefs = preferences.load(home)
    config.update({k: prefs[k] for k in ("max_agents", "lean_slots", "mode", "max_turns") if k in prefs})
    source = Path(info["source"]).relative_to(db.path)
    with db.connect(write=True) as conn:
        conn.execute("UPDATE run SET source=?,config=?", (str(target / source), encode(config)))
    result = scope.delivery(db)
    db.event(
        "delivery_note",
        "owner",
        text=_NOTES[key][lang == "zh-CN"],
        counts=result["counts"],
        fingerprint=result["fingerprint"],
    )
    save_review(db, project_path=target / "project")
    proof = json.loads((db.path / "delivery.json").read_bytes())
    if info["state"] == "completed" and (
        not proof["accepted"]
        or not delivery_current(
            db.path, config, json.loads((db.project / ".proof-project.json").read_bytes())
        )
    ):
        raise RunError("Proof data is incomplete." if lang == "en" else "工程核验记录不完整。")
    if key == "prime" and proof["counts"] != {"refuted": 1}:
        raise RunError("Missing counterexample." if lang == "en" else "未找到反例核验记录。")
    return db


def _lock(home):
    """One publisher, across tabs and server processes. Never queue a stale request."""
    fd = open_local(home / ".examples.lock", os.O_CREAT | os.O_RDWR)
    stream = os.fdopen(fd, "r+b")
    try:
        file_lock(fd, blocking=False)
        return stream
    except BlockingIOError:
        stream.close()
        return None


def _new_group(state, lang):
    links = collections.example_links(state)
    if links["group"]:
        return state["imports"]
    state["exampleHistory"] = links["ids"]
    base = "示例项目" if lang == "zh-CN" else "Examples"
    names = {g["name"].casefold() for g in state["groups"]}
    name = base
    n = 1
    while name.casefold() in names:
        n += 1
        name = f"{base} {n}"
    manifest = dict(group=uuid4().hex, name=name)
    state["groups"].append(dict(id=manifest["group"], name=name, description="", icon="folder", color="blue"))
    state["imports"] = manifest
    return manifest


def _catalog(home, lang):
    data = collections.read(home)
    manifest = data.get("imports", {})
    if not isinstance(manifest, dict) or any(not isinstance(value, str) for value in manifest.values()):
        raise RunError("Invalid import history." if lang == "en" else "导入记录损坏。")
    links = collections.example_links(data)
    existing = set(run_ids(home))
    group = links["group"]
    progress = None
    if group and manifest.get("initializing"):
        # In-flight work owns the lock. If the app exited mid-build the next
        # session offers an explicit retry, never an unattended second import.
        probe = _lock(home)
        if probe is not None:
            probe.close()
        pending = [key for key in TITLES if key not in manifest]
        if pending:
            progress = dict(
                status="failed" if probe else "running",
                done=len(TITLES) - len(pending),
                total=len(TITLES),
                current=pending[0],
            )
    return dict(
        group=group,
        seen=bool(manifest or links["ids"]),
        progress=progress,
        items=[
            dict(key=k, title=title[lang == "zh-CN"], installed=bool(group and manifest.get(k) in existing))
            for k, title in TITLES.items()
        ],
    )


def _publish(home, key, lang, expected):
    runs = home / "runs"
    runs.mkdir(parents=True, exist_ok=True, mode=0o700)
    if runs.is_symlink():
        raise RunError("Invalid projects folder." if lang == "en" else "项目目录异常。")
    with TemporaryDirectory(dir=runs, prefix=".import-") as temp:
        db = _prepare(home, Path(temp), key, lang)
        target = runs / db.id
        if any(os.path.lexists(f) for f in (target, target.with_suffix(".location"))):
            raise RunError("Project ID conflict")
        # Do not overwrite a rename/dissolve made while Lean was running.
        with collections._edit(home) as state:
            if collections.example_links(state)["group"] != expected:
                raise RunError(collections.STALE)
            imports = _new_group(state, lang)
            initial = imports.get("initializing")
            imports[key] = db.id
            state["members"][db.id] = imports["group"]
            if TITLES.keys() <= imports.keys():
                imports.pop("initializing", None)
            collections._bump(state)
        try:
            db.path.rename(target)
        except OSError:
            with collections._edit(home) as state:
                if state.get("imports", {}).get(key) == db.id:
                    state["imports"].pop(key)
                    if initial:
                        state["imports"]["initializing"] = initial
                    state["members"].pop(db.id, None)
                    collections._bump(state)
            raise


def _build(home, group, lang, lock):
    with lock:
        for key in TITLES:
            state = collections.read(home)
            if collections.example_links(state)["group"] != group:
                return
            # An entry means the key was published, even if the user has
            # since moved, edited or deleted the project. Never replenish it.
            if key in state["imports"]:
                continue
            try:
                _publish(home, key, lang, group)
            except Exception:
                # Leave the marker intact for user-initiated retries. Do not
                # expose compiler diagnostics or local paths to the browser.
                return


def _retry(home):
    """Continue an interrupted import from earlier versions on explicit request."""
    lock = _lock(home)
    if not lock:
        return
    try:
        data = collections.read(home)
        manifest = data.get("imports", {})
        language = manifest.get("initializing")
        if language not in ("en", "zh-CN") or not collections.example_links(data)["group"]:
            return
        worker = threading.Thread(
            name="tenon-examples", target=_build, args=(home, manifest["group"], language, lock), daemon=True
        )
        worker.start()
        lock = None  # hand ownership to the worker
        return worker
    finally:
        if lock:
            lock.close()


def dispatch(home, data):
    home = Path(home).resolve()
    lang = data.get("lang", "en")
    if lang not in ("en", "zh-CN") or data.keys() - {"action", "key", "lang"}:
        raise RunError("Invalid import." if lang == "en" else "导入参数无效。")
    action = data.get("action")
    if action == "list":
        return _catalog(home, lang)
    if action == "retry":
        _retry(home)
        return _catalog(home, lang)
    key = data.get("key")
    if action != "import" or not isinstance(key, str) or key not in TITLES:
        raise RunError("Unknown project." if lang == "en" else "未找到项目。")
    home.mkdir(parents=True, exist_ok=True, mode=0o700)
    lock = _lock(home)
    if not lock:
        raise RunError("An import is in progress." if lang == "en" else "正在导入示例项目。")
    with lock:
        catalog = _catalog(home, lang)
        if not any(r["key"] == key and r["installed"] for r in catalog["items"]):
            _publish(home, key, lang, catalog["group"])
    return _catalog(home, lang)
