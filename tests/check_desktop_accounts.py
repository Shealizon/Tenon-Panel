"""Exercise a regular desktop build without an external account, model, keychain or network."""

import argparse
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import selectors
import subprocess
import sys
import tempfile
import threading
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_desktop import request, state


ELAN = """#!/bin/sh
case "$1" in
    --version) echo 'elan test';;
    toolchain) [ "$2" = list ] || exit 1; echo 'leanprover/lean4:v4.35.0 (default)';;
    run) [ "$2" = leanprover/lean4:v4.35.0 ] || exit 1; shift 2; exec "$@";;
    *) exit 1;;
esac
"""

PEER = r"""
from pathlib import Path
import json, os, sys, time
from uuid import uuid4
home = Path.home()
profile = Path(os.environ["CODEX_HOME"])
assert profile.is_relative_to(home)
if sys.argv[1:] == ["--version"]:
    print("codex-test")
    sys.exit()
if sys.argv[-2:] == ["login", "status"]:
    sys.exit(0 if (profile / 'auth.json').exists() else 1)
assert sys.argv[1] == 'app-server'
assert profile.is_relative_to(home / 'state' / 'codex')
def send(**data):
    print(json.dumps(data), flush=True)
for line in sys.stdin:
    call = json.loads(line)
    if "id" not in call:
        continue
    name, args = call["method"], call.get("params", {})
    with (home / 'rpc').open('a') as f:
        print(name, file=f)
    result = {}
    if name == "initialize":
        origin = args["clientInfo"]["name"]
    elif name == "account/login/start":
        kind = args["type"]
        (profile / "auth.json").write_text(kind)
        result = dict(type=kind, loginId="offline", authUrl="https://auth.openai.com/test",
                      verificationUrl="https://auth.openai.com/test", userCode="TEST-1234")
    elif name == "account/read":
        assert args == {"refreshToken": False}
        result = dict(account=dict(type="chatgpt", email="user@example.invalid"))
    elif name == "model/list":
        assert (profile / "auth.json").exists()
        assert not args["includeHidden"]
        result = dict(data=[
            dict(model="gpt-6.3-astra", hidden=True),
            dict(model="gpt-5-mini", isDefault=True),
            dict(model="gpt-5.4", supportedReasoningEfforts=[dict(reasoningEffort="high")]),
        ])
    elif name == "config/read":
        result = {"config":{}}
    elif name in ("thread/start", "thread/resume", "thread/read"):
        tid = args.get("threadId") or str(uuid4())
        result = {"thread":{"id":tid, "originator":origin, "status":{"type":"idle"}},
                  "sandbox":{"type":"readOnly"}, "approvalPolicy":"never"}
    elif name == "mcpServerStatus/list":
        result = {"data":[]}
    elif name == "turn/start":
        assert (home/"confirmed").exists() and args["model"] == "gpt-5.4"
        assert (profile / "auth.json").read_text() == "chatgptDeviceCode"
        uid = str(uuid4())
        send(id=call["id"], result={"turn":{"id":uid}})
        fields = args["outputSchema"]["properties"]
        val = {"message":"Use the parity lemma."}
        if "action" in fields:
            val["action"] = dict(kind="dispatch", jobs=[dict(goal="even", instruction="Compose parity.")])
        if "proof" in fields:
            val["proof"] = ("rcases Main.parity n with h | h\n"
                            "· exact Nat.dvd_mul_right_of_dvd h (n + 1)\n"
                            "· exact Nat.dvd_mul_left_of_dvd h n")
        send(method="turn/completed", params={"threadId":tid, "turn":{"id":uid, "status":"completed",
             "items":[{"type":"agentMessage","phase":"final_answer","text":json.dumps(val)}]}})
        continue
    send(id=call["id"], result=result)
    if name == "account/login/start":
        for _ in range(500):
            if (home / kind).exists():
                break
            time.sleep(.04)
        else:
            raise RuntimeError("Sign-in was not confirmed")
        send(method="account/login/completed", params=dict(loginId="offline", success=True))
"""


class Catalog(BaseHTTPRequestHandler):
    def do_GET(self):
        self.server.calls.append(self.path)
        data = json.dumps(dict(data=[dict(id="gpt-5-mini"), dict(id="gpt-5.1")])).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


@contextmanager
def launch(bundle, home, lean_bin):
    exe = bundle / "Contents/MacOS/Tenon" if sys.platform == "darwin" else bundle / "Tenon"
    path = home / "bin"
    path.mkdir(exist_ok=True)
    (home / "peer.py").write_text(PEER)
    for name, text in (("elan", ELAN), ("codex", '#!/bin/sh\nexec python3 -I -B "$HOME/peer.py" "$@"\n')):
        (path / name).write_text(text)
        (path / name).chmod(0o700)
    env = dict(
        HOME=str(home),
        TMPDIR=str(home),
        TENON_HOME=str(home / "state"),
        TENON_TOOLS_HOME=str(home / "tools"),
        TENON_CODEX=str(path / "codex"),
        PATH=os.pathsep.join([str(path), str(lean_bin), "/usr/bin", "/bin"]),
        ELAN_HOME=str(home / "elan"),
        CODEX_HOME=str(home / "cli"),
    )
    with subprocess.Popen(
        [exe, "--no-browser"], cwd=home, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True
    ) as proc:
        try:
            with selectors.DefaultSelector() as selector:
                selector.register(proc.stdout, selectors.EVENT_READ)
                if not selector.select(timeout=15):
                    raise TimeoutError("Desktop did not start")
            match = re.fullmatch(r"http://127\.0\.0\.1:([0-9]+)/", proc.stdout.readline().strip())
            assert match
            yield int(match[1])
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


def login(port, home, version, device):
    kind = "chatgptDeviceCode" if device else "chatgpt"
    ticket = request(port, "/api/connections", action="codex_login", version=version, device=device)["ticket"]
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        reply = request(port, "/api/connections", action="codex_status", ticket=ticket)
        if reply["status"] == "complete":
            assert (home / kind).exists()
            return
        assert reply["status"] in ("starting", "waiting"), reply
        if reply["status"] == "waiting":
            assert reply["url"] == "https://auth.openai.com/test"
            if device:
                assert reply["code"] == "TEST-1234"
            (home / kind).touch()
        time.sleep(0.04)
    raise TimeoutError(kind)


def exercise(bundle, home, lean_bin):
    cli = home / "cli"
    cli.mkdir()
    auth = cli / "auth.json"
    auth.write_text("original")
    (cli / "models_cache.json").write_text(
        json.dumps({"models": [dict(slug="gpt-6.3-astra", visibility="list")]})
    )
    with launch(bundle, home, lean_bin) as port:
        initial = state(port)
        assert not initial["preview"] and initial["rows"]["core"]["status"] == "missing", initial
        assert initial["rows"]["lean"]["status"] == "ready", initial
        assert b"start.js" in request(port, "/")
        request(port, "/api/setup", action="install", keys=["core"])
        ready = state(port)
        assert ready["verified"], ready
        account = request(port, "/api/setup", action="accounts")
        assert not account["login"] and not account["routes"] and account["email"] is None, account
        for device in (False, True):
            login(port, home, account["version"], device)
            account = request(port, "/api/setup", action="accounts", refresh=True)
            assert account["login"] and account["routes"][0]["preferred"] == "gpt-5.4", account
            assert "gpt-6.3-astra" not in json.dumps(account)
            assert account["email"] == "user@example.invalid"
            assert request(port, "/api/setup", action="identity", version=account["version"]) == {
                "email": "user@example.invalid"
            }
            assert auth.read_text() == "original"
        prefs = dict(preset="performance", max_agents=2, max_turns=19, lean_slots=1)
        request(
            port,
            "/api/setup",
            action="save",
            lang="en",
            model="gpt-5.4",
            effort="high",
            version=account["version"],
            prefs=prefs,
        )
        # Setup saves defaults only. Creating each project requires an explicit import.
        catalog = request(port, "/api/examples", action="list")
        assert not catalog["group"] and not any(r["installed"] for r in catalog["items"]), catalog
        assert request(port, "/api/runs") == []
        for item in catalog["items"]:
            catalog = request(port, "/api/examples", action="import", key=item["key"], lang="en")
        assert catalog["group"] and not catalog["progress"], catalog
        assert len(catalog["items"]) == 5 and all(r["installed"] for r in catalog["items"]), catalog
        examples = request(port, "/api/runs")
        assert len(examples) == 5
        [copy] = [r for r in examples if r["title"] == "An even product"]
        print("CLI detection, browser and device authorization, model discovery and save passed.", flush=True)
    with launch(bundle, home, lean_bin) as port:
        ready = state(port)
        assert ready["rows"]["core"]["status"] == "ready", ready
        assert b"panel.js" in request(port, "/")
        project = request(port, "/api/projects", problem="Prove 1 + 1 = 2.", system_env="basic")
        run = request(port, "/api/runs/" + project["id"])
        assert run["state"] == "paused" and run["model_calls"] == 0
        assert (run["max_agents"], run["lean_slots"], run["max_turns"]) == (2, 1, 19)
        assert run["models"]["default"] == "gpt-5.4", run["models"]
        before = {r["id"] for r in request(port, "/api/runs")}
        request(port, "/api/examples", action="import", key="even")
        assert before == {r["id"] for r in request(port, "/api/runs")}
        path = "/api/runs/" + copy["id"]
        run = request(port, path)
        assert run["model_calls"] == 0 and run["state"] == "paused"
        assert "turn/start" not in (home / "rpc").read_text()
        print("Reopen, new project and paused copy passed.", flush=True)
        (home / "confirmed").touch()
        request(port, path + "/action", action="resume", expected_state="paused")
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            time.sleep(0.25)
            run = request(port, path)
            if run["state"] in ("completed", "paused", "stopped", "blocked", "failed"):
                break
        if run["state"] != "completed":
            print("RPC", (home / "rpc").read_text()[-500:])
            print("events", json.dumps(run["events"][-4:], ensure_ascii=False)[:1300])
            log = home / "state/runs" / copy["id"] / "supervisor.log"
            if log.is_file():
                print(log.read_text()[-800:])
        assert run["state"] == "completed" and run["delivery"]["accepted"], run["state"]
        assert "turn/start" in (home / "rpc").read_text()
        assert len(request(port, "/api/runs")) == len(before)
        print(
            "Regular supervisor resumed the copy through a local protocol peer. Lean accepted it.", flush=True
        )
        with ThreadingHTTPServer(("127.0.0.1", 0), Catalog) as server:
            server.calls = []
            thread = threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True)
            thread.start()
            try:
                config = dict(
                    name="Test", provider="openai", base_url=f"http://127.0.0.1:{server.server_port}/v1"
                )
                config["models"] = request(port, "/api/connections", action="test", connection=config)[
                    "models"
                ]
                data = request(port, "/api/connections", action="list")
                request(port, "/api/connections", action="save", version=data["version"], connection=config)
                request(port, "/api/setup", action="verify")
                assert state(port)["verified"]
                account = request(port, "/api/setup", action="accounts")
                api = next(r for r in account["routes"] if r["id"] != "codex")
                assert api["preferred"].endswith(":gpt-5.1")
                request(
                    port,
                    "/api/setup",
                    action="save",
                    version=account["version"],
                    model=api["preferred"],
                    effort="auto",
                    prefs=prefs,
                )
                assert request(port, "/api/connections", action="list")["active"] == api["id"]
                assert server.calls == ["/v1/models"]
                assert auth.read_text() == "original"
            finally:
                server.shutdown()
                thread.join(3)
        print("Local API catalog, connection and model selection passed.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument(
        "--lean-bin", required=True, type=Path, help="Directory of the native Lean 4.35 and Lake binaries"
    )
    args = parser.parse_args()
    if not __debug__:
        raise RuntimeError("Run these checks without -O")
    lean = args.lean_bin.resolve()
    for name in ("lean", "lake"):
        if not (lean / name).is_file() or (lean / name).resolve().name == "elan":
            raise ValueError("Use a toolchain's own bin directory")
    with tempfile.TemporaryDirectory(prefix="tenon accounts ") as t:
        exercise(args.bundle.resolve(), Path(t).resolve(), lean)


if __name__ == "__main__":
    main()
