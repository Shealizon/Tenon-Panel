"""Create the offline catalog from the same checked imports the desktop app uses."""

import gzip
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from tenon_panel.examples import TITLES, _prepare
from tenon_runtime.monitor_data import list_runs, snapshot
from tenon_runtime.monitor_library import Library
from tenon_runtime.state import RunError


def record(home, lang):
    (home / "runs").mkdir(parents=True)
    ids = []
    for key in TITLES:
        db = _prepare(home, home / "stage", key, lang)
        db.path.rename(home / "runs" / db.id)
        ids.append(db.id)
    return catalog(home, ids)


def catalog(home, ids):
    library = Library(home)
    rows = {row["id"]: row for row in list_runs(home)}
    data = {"/api/runs": [rows[key] for key in ids]}
    for key in ids:
        path = "/api/runs/" + key
        data[path] = view = snapshot(home, key)
        if view.get("interactive") or view["budget_editable"] or view["events_truncated"]:
            raise ValueError("Incomplete recording")
        path += "/library"
        data[path] = index = library.read(key)
        for block in index["blocks"]:
            data[path + "/" + block["id"]] = library.read(key, block["id"])
        for goal in view["goals"]:
            try:
                data[path + "/goal/" + goal] = library.goal(key, goal)
            except RunError:
                continue
    return data


def save(data):
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    if any(
        x in raw
        for x in ("/Users/", "/private/", "/var/folders/", "/home/", "AppData", "access_token", "api_key")
    ):
        raise ValueError("Local data in recording")
    dest = Path(__file__).resolve().parents[1] / "tenon_panel/examples_data/recordings.json.gz"
    dest.write_bytes(gzip.compress(raw.encode(), mtime=0))


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        save({lang: record(Path(tmp).resolve() / lang, lang) for lang in ("en", "zh-CN")})
