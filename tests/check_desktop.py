"""Offline, cold-start acceptance tests for an already built desktop app."""

import argparse
import hashlib
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import re
import selectors
import subprocess
import sys
import tempfile
import time


# The setup service invokes this local stub with --version. This also exercises
# the environment inherited by real subprocesses after the core is activated.
PROBE = """
import os, sqlite3, ssl, subprocess, sys, sysconfig
from pathlib import Path
prefix = Path(sys.base_prefix).resolve()
assert prefix == Path(os.environ["RUNTIME"])
assert sysconfig.get_config_var("BINDIR") == str(prefix / "bin")
assert ssl.create_default_context().get_ca_certs()
assert sqlite3.sqlite_version
if os.environ.get("PYTHONPATH"):
    import tenon_panel, tenon_runtime
    assert Path(tenon_runtime.__file__).is_relative_to(Path.home())
    assert Path(tenon_panel.__file__).is_relative_to(prefix.parent / "app")
    subprocess.run([sys.executable, "-m", "tenon", "--help"], check=True, stdout=subprocess.DEVNULL)
    (Path.home() / "child-ok").touch()
print("offline-test")
"""


def request(port, path, **payload):
    connection = HTTPConnection("127.0.0.1", port, timeout=90)
    try:
        headers = {"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{port}"}
        connection.request(
            "POST" if payload else "GET", path, body=json.dumps(payload) if payload else None, headers=headers
        )
        response = connection.getresponse()
        data = response.read()
        if response.status != 200:
            raise RuntimeError(f"HTTP {response.status} on {path}: {data[:160]!r}")
        return json.loads(data) if path.startswith("/api/") else data
    finally:
        connection.close()


def state(port):
    end = time.monotonic() + 30
    while time.monotonic() < end:
        value = request(port, "/api/setup", action="state")
        if value["checked"] and not value["busy"]:
            return value
        time.sleep(0.05)
    raise RuntimeError("Desktop setup timed out")


def check(bundle, preview, extra_args, browse, home, *, lean=False):
    base = bundle / "Contents" if sys.platform == "darwin" else bundle
    exe = (base / "MacOS" if sys.platform == "darwin" else base) / "Tenon"
    app = base / "Resources/app"
    bundled = json.loads((app / "core.json").read_bytes())
    wheel = app / bundled["file"]
    pin = json.loads((app / "tenon_panel/installers.json").read_bytes())[wheel.name]
    digest = hashlib.sha256(wheel.read_bytes()).hexdigest()
    assert pin == dict(sha256=digest, bytes=wheel.stat().st_size)
    assert bundled == dict(file=wheel.name, sha256=digest)
    tools = home / "tools"
    path = home / "empty-path"
    path.mkdir()
    # No system interpreter, Lean, user site or logged-in Codex is available.
    for tool in ("elan", "lean", "lake"):
        (path / tool).symlink_to("/usr/bin/false")
    codex = path / "codex"
    codex.write_text('#!/bin/sh\n[ "$1" = --version ] || exit 1\nexec python3 -s "$HOME/probe.py"\n')
    if browse:
        codex.write_text("#!/bin/sh\nexit 1\n")
    codex.chmod(0o755)
    (home / "probe.py").write_text(PROBE)
    (home / "tenon_runtime.py").write_text('raise RuntimeError("host import")\n')
    env = dict(
        HOME=str(home),
        TMPDIR=str(home),
        PATH=str(path),
        RUNTIME=str(base / "Resources/runtime"),
        PYTHONHOME=str(path),
        PYTHONPATH=str(home),
        TENON_HOME=str(home / "data"),
        TENON_TOOLS_HOME=str(tools),
        TENON_CODEX=str(codex),
        CODEX_HOME=str(home / "account"),
        ELAN_HOME=str(home / "elan"),
        XDG_STATE_HOME=str(home / "state"),
    )
    if lean:
        env["ELAN_HOME"] = os.environ.get("ELAN_HOME", str(Path.home() / ".elan"))
        env["PATH"] = os.pathsep.join([str(Path(env["ELAN_HOME"]) / "bin"), os.environ.get("PATH", "")])
    with subprocess.Popen(
        [exe, "--no-browser", *extra_args],
        cwd=home,
        env=env,
        stdout=subprocess.PIPE,
        stdin=subprocess.DEVNULL,
        text=True,
    ) as proc:
        try:
            with selectors.DefaultSelector() as selector:
                selector.register(proc.stdout, selectors.EVENT_READ)
                if not selector.select(timeout=20):
                    raise RuntimeError("Desktop failed to open a loopback port")
            line = proc.stdout.readline().strip()
            match = re.fullmatch(r"http://127\.0\.0\.1:([0-9]+)/", line)
            if not match:
                raise RuntimeError(f"No local URL: {line!r}")
            port = int(match[1])
            assert b"start.js" in request(port, "/")
            for resource in (
                "start.js",
                "packages.js",
                "start.css",
                "controls.js",
                "controls.css",
                "i18n.js",
                "mark.svg",
                "codex.png",
                "lean.svg",
                "community.svg",
            ):
                assert request(port, "/" + resource)
            readonly = request(port, "/examples-readonly")
            assert "只读示例".encode() in readonly and "无需安装组件".encode() in readonly
            for resource in ("panel.css", "panel.js", "recordings.json"):
                assert request(port, "/" + resource)
            initial = state(port)
            assert initial["preview"] is preview and initial["rows"]["core"]["status"] == "missing", initial
            if browse:
                assert initial["rows"]["codex"]["status"] == "missing", initial
            else:
                assert initial["rows"]["codex"].get("version") == "offline-test", initial
            assert initial["rows"]["lean"]["status"] == ("ready" if lean else "missing"), initial
            assert not (tools / "core").exists()
            if browse:
                assert len(json.loads(request(port, "/recordings.json"))["en"]["/api/runs"]) == 5
                assert not (tools / "core").exists()
                assert not (home / "data/runs").exists()
                return
            else:
                request(port, "/api/setup", action="install", keys=["core"])
                updated = state(port)
                assert updated["rows"]["core"]["status"] == "ready", updated
                assert (home / "child-ok").exists(), updated
                assert len(list((tools / "core").glob("*/.ready"))) == 1
            assert request(port, "/api/capabilities")["preview"] is preview
            assert request(port, "/api/runs") == []
            catalog = request(port, "/api/examples", action="list")
            assert len(catalog["items"]) == 5 and not any(i["installed"] for i in catalog["items"])
            assert b"panel.js" in request(port, "/?examples=1")
            for resource in ("guide.js", "guide.css", "panel.js", "pilot.js", "suggestions.js"):
                assert request(port, "/" + resource)
            if preview:
                assert not (home / "data").exists()
            if lean:
                assert preview and not browse
                request(port, "/api/examples", action="import", key="even")
                ids = request(port, "/api/runs")
                assert len(ids) == 1
                paused = request(port, "/api/runs/" + ids[0]["id"])
                assert paused["state"] == "paused" and paused["model_calls"] == 0
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--preview", action="store_true", help="This is a preview-only build")
    parser.add_argument(
        "--with-lean",
        action="store_true",
        help="Also test copy and resume with the installed Lean 4.35 toolchain",
    )
    args = parser.parse_args()
    if not __debug__:
        raise RuntimeError("Run these checks without -O")
    for browse in (True, False):
        with tempfile.TemporaryDirectory(prefix="tenon-test-") as tmp:
            check(
                args.bundle.resolve(),
                args.preview or browse,
                ["--preview"] if browse else [],
                browse,
                Path(tmp).resolve(),
            )
    if args.with_lean:
        with tempfile.TemporaryDirectory(prefix="tenon-test-") as tmp:
            check(args.bundle.resolve(), True, ["--preview"], False, Path(tmp).resolve(), lean=True)
        print("Local Lean practice copy, continuation and zero model calls passed.")
    print("Offline startup, TLS, temporary browsing, local installation and CLI checks passed.")


if __name__ == "__main__":
    main()
