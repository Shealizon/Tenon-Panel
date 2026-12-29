"""Synthetic data for HTTP and browser tests."""

import os
import threading
import gzip
import unittest
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from tenon_runtime import pilot, presets
from tenon_runtime.codex import Codex
from tenon_runtime.state import Journal, encode


def file_alias(source, destination):
    """Create a real link even on Windows profiles without symlink privilege."""
    try:
        destination.symlink_to(source)
    except OSError as exc:
        if os.name != "nt" or getattr(exc, "winerror", None) != 1314:
            raise
        os.link(source, destination)


def local_turns():
    """Keep patched model fixtures in their test interpreter."""

    def spawn(entry, payload, *, pass_fds, key_home=None):
        (fd,) = pass_fds
        threading.Thread(target=entry, args=(dict(payload, fd=os.dup(fd)),), daemon=True).start()
        return os.getpid()

    return patch.object(pilot, "spawn", spawn)


def paper(*pages):
    refs = " ".join(f"{4 + 2 * i} 0 R" for i in range(len(pages)))
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{refs}] /Count {len(pages)} >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    for i, text in enumerate(pages):
        stream = f"BT /F1 12 Tf 20 50 Td ({text}) Tj ET\n"
        objects.extend(
            [
                (
                    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 640 128] "
                    f"/Resources << /Font << /F1 3 0 R >> >> /Contents {5 + 2 * i} 0 R >>"
                ),
                f"<< /Length {len(stream)} >>\nstream\n{stream}endstream",
            ]
        )
    raw = "%PDF-1.4\n"
    offsets = ["0000000000 65535 f \n"]
    for i, obj in enumerate(objects, 1):
        offsets.append(f"{len(raw):010} 00000 n \n")
        raw += f"{i} 0 obj\n{obj}\nendobj\n"
    xref = len(raw)
    raw += f"xref\n0 {len(offsets)}\n" + "".join(offsets)
    raw += f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    return raw.encode()


META = b"""<meta name="citation_title" content="Test &amp; proof" />
<meta name="citation_author" content="Author, Example" />
<meta name="citation_arxiv_id" content="2004.02763" />
<meta name="citation_abstract" content="Some notes." />
<div class="submission-history"><a>[v1]</a><strong>[v2]</strong></div>"""
ATOM = b"""<feed xmlns="http://www.w3.org/2005/Atom">
<entry><id>http://arxiv.org/abs/2004.02763v2</id><title>Test &amp; proof</title>
<author><name>Example Author</name></author><summary>Some notes.</summary></entry>
<entry><id>https://invalid.example.org</id><title>wrong</title></entry></feed>"""
TEX = gzip.compress(b"\\documentclass{article}\n\\title{Test proof}")
PDF = paper("arXiv:2004.02763v2 [math.PR]")


class PresetFixture(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.mock(local_turns())
        self.verify = self.mock(patch.object(presets, "_verify"))
        self.turn = self.mock(patch.object(Codex, "turn", autospec=True))
        self.mock(patch("tenon_runtime.startup.codex_path", return_value="/mock/codex"))
        self.mock(
            patch(
                "tenon_runtime.budget._query_quota",
                return_value=([{"name": "primary", "remaining": 80}], None),
            )
        )
        self.project = self.delivered()

    def mock(self, patcher):
        self.addCleanup(patcher.stop)
        return patcher.start()

    def delivered(self):
        """Small sealed receipt readable by both Pilot and the preset export gate."""
        db = Journal.new(self.home)
        db.init(SimpleNamespace(goal="keep"), "local", {"plan": "plan.json", "max_agents": 1})
        root = db.project / "main"
        state = root / ".tenon"
        (state / "snapshots").mkdir(parents=True)
        goal = {"kind": "claim", "statement": "恒真命题", "children": [], "proof": "main#keep"}
        (db.project / "plan.json").write_text(encode({"goals": {"keep": goal}}))
        (db.project / ".proof-project.json").write_text(
            encode({"plan": "plan.json", "goal": "keep", "workspaces": ["main"], "targets": {}})
        )
        node = {
            "id": "keep",
            "kind": "lemma",
            "lean_decl_name": "Main.keep",
            "lean_file": "Main.lean",
            "status": "fully_verified",
            "header_hash": None,
        }
        files = {
            "Main.lean": "theorem Main.keep : True := trivial\n",
            "lakefile.toml": 'name = "Main"\n',
            ".tenon/nodes.json": encode([node]),
        }
        for name, text in files.items():
            (root / name).write_text(text)
        manifest = encode({k: sha256(v.encode()).hexdigest() for k, v in files.items()})
        digest = sha256(manifest.encode()).hexdigest()
        (state / "snapshots" / digest).write_text(manifest)
        (state / "operations.jsonl").write_text(encode({"snapshot": digest}))
        (state / "verifications.jsonl").write_text(
            encode(
                {
                    "node_id": "keep",
                    "run_id": db.id,
                    "verifier": "lean_kernel",
                    "passed": True,
                    "has_sorry": False,
                }
            )
        )
        item = {
            "goal": "keep",
            "status": "proved",
            "statement": goal["statement"],
            "evidence": {"proof": goal["proof"]},
        }
        (db.path / "delivery.json").write_text(
            encode(
                {
                    "id": db.id,
                    "state": "completed",
                    "accepted": True,
                    "counts": {"proved": 1},
                    "items": [item],
                }
            )
        )
        db.state("completed")
        return db


# Stdio peer for the interactive Owner conversation, including a turn held until a pause.
PEER = r"""
import json
import time
from pathlib import Path
import sys
from uuid import uuid4

cwd = Path.cwd()
def emit(**obj):
    print(json.dumps(obj), flush=True)

for line in sys.stdin:
    m = json.loads(line)
    if "id" not in m:
        continue
    name, args = m["method"], m.get("params", {})
    result = {}
    if name == "initialize":
        origin = args["clientInfo"]["name"]
    elif name == "config/read":
        result = {"config": {}}
    elif name in ("thread/start", "thread/resume", "thread/read"):
        if name == "thread/start":
            tid = str(uuid4())
            (cwd / "id").write_text(tid)
        else:
            tid = (cwd / "id").read_text()
            assert tid == args["threadId"]
        result = {"thread": {"id": tid, "originator": origin, "status": {"type": "idle"}},
                  "sandbox": {"type": "readOnly"}, "approvalPolicy": "never"}
    elif name == "mcpServerStatus/list":
        result = {"data": []}
    elif name == "turn/start":
        uid = str(uuid4())
        emit(id=m["id"], result={"turn":{"id":uid}})
        prompt = args["input"][0]["text"]
        fields = args["outputSchema"]["properties"]
        if "action" in fields:
            if "approved" in prompt:
                Path(sys.argv[1]).touch()
                continue
            val = {"message":"需要确认范围", "action":{"kind":"decision"}}
        else:
            assert "补充甲" in prompt
            common = dict(threadId=tid, turnId=uid)
            emit(method="item/started", params=dict(common, item=dict(type="agentMessage", id="m", phase="final_answer")))
            for chunk in ('{"message":"**仅回答**', '本轮问题'):
                emit(method="item/agentMessage/delta", params=dict(common, itemId="m", delta=chunk))
                time.sleep(0.9)
            val = {"message":"**仅回答**本轮问题"}
        item = {"type":"agentMessage","phase":"final_answer","text":json.dumps(val)}
        emit(method="turn/completed", params={"threadId":tid, "turn":{
            "id":uid,"status":"completed","items":[item]}})
        continue
    emit(id=m["id"], result=result)
"""
