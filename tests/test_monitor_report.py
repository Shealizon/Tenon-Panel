"""End-to-end archive checks against a synthetic local receipt, without Lean or a model."""

from contextlib import closing
from hashlib import sha256
from http.client import HTTPConnection
from io import BytesIO
import json
import os
from pathlib import Path
import sqlite3
import tempfile
from threading import Thread
import unittest
from zipfile import ZipFile

from tenon_panel.server import listener
from tenon_runtime.monitor_report import export, summary, verified_sources, workspace
from tenon_runtime.state import RunError


class MonitorReportTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        self.run = "20261214-001122-0123456789"
        self.folder = self.home / "runs" / self.run
        self.project = self.folder / "project"
        self.main = self.project / "main"
        self.state = self.main / ".tenon"
        (self.state / "snapshots").mkdir(parents=True)
        self.db = sqlite3.connect(self.folder / "runtime.sqlite3")
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE run(id,goal,state,config);
            CREATE TABLE events(id INTEGER PRIMARY KEY, time, agent, kind, data);
            CREATE TABLE jobs(id, goal, state);
        """)
        self.config = {"plan": "plan.json", "max_agents": 2, "request": "对照实验", "title": "第一次"}
        self.db.execute(
            "INSERT INTO run VALUES (?,?,?,?)", (self.run, "root", "completed", json.dumps(self.config))
        )
        self.emit(0, "state", state="running")
        self.emit(1, "model_request", model="gpt-6.3-astra")
        self.emit(
            2,
            "token_usage",
            input_tokens=20,
            cached_input_tokens=15,
            output_tokens=4,
            total=24,
            thread_id="thread",
            turn_id="turn",
        )
        self.emit(3, "model_result", duration_ms=2000, success=True)
        self.emit(4, "tool_call", tool="verify.run", duration_ms=1000)
        self.emit(4, "checkpoint_verified", duration_ms=1000)
        self.emit(5, "state", state="paused")
        self.emit(20, "state", state="running")
        self.emit(22, "batch_checked", lean_wait_ms=1200, lean_hold_ms=800)
        self.emit(25, "state", state="completed")
        self.meta = dict(plan="plan.json", goal="root", workspaces=["main"], targets={})
        self.save_meta()
        goals = dict(
            root=dict(kind="group", children=["a"]),
            a=dict(proof="main#a", statement="成功目标", children=["b", "c"]),
            b=dict(proof="main#b", children=["c"]),
            c=dict(kind="definition", proof="main#c"),
        )
        (self.project / "plan.json").write_text(json.dumps({"goals": goals}))
        self.receipt = self.folder / "delivery.json"
        self.receipt.write_text(
            json.dumps(
                dict(
                    id=self.run,
                    state="completed",
                    accepted=True,
                    counts={"proved": 1},
                    items=[
                        dict(
                            goal="a",
                            statement="成功目标",
                            status="proved",
                            evidence=dict(proof="main#a", decl="Main.a", file="Main.lean", calls=["Main.b"]),
                        )
                    ],
                    project=str(self.folder),
                    note="PRIVATE_HANDOFF",
                )
            )
        )
        self.source = self.main / "Main.lean"
        self.source.write_text("import Init\n")
        (self.main / "lakefile.toml").write_text('name = "Main"')
        (self.main / "lean-toolchain").write_text("leanprover/lean4:v4.35.0")
        (self.state / "nodes.json").write_text("[]")
        (self.state / "verifications.jsonl").write_text(
            "".join(
                json.dumps(
                    dict(node_id=node, run_id=self.run, verifier="lean_kernel", passed=True, has_sorry=False)
                )
                + "\n"
                for node in "abc"
            )
        )
        self.seal()
        (self.main / ".lake").mkdir()
        (self.main / ".lake" / "cache.lean").write_text("PRIVATE_CACHE")
        (self.main / "secret.txt").write_text("PRIVATE_ATTACHMENT")

    def emit(self, second, kind, **data):
        self.db.execute(
            "INSERT INTO events(time,agent,kind,data) VALUES (?,?,?,?)",
            (f"2026-12-18T10:00:{second:02d}Z", "owner", kind, json.dumps(data)),
        )
        self.db.commit()

    def save_meta(self):
        (self.project / ".proof-project.json").write_text(json.dumps(self.meta))

    def seal(self):
        manifest = json.dumps(
            {
                name: sha256((self.main / name).read_bytes()).hexdigest()
                for name in ["Main.lean", "lakefile.toml", "lean-toolchain", ".tenon/nodes.json"]
            }
        )
        key = sha256(manifest.encode()).hexdigest()
        (self.state / "snapshots" / key).write_text(manifest)
        (self.state / "operations.jsonl").write_text(json.dumps(dict(snapshot=key)))

    def files(self, kind):
        name, data = export(self.home, self.run, kind)
        self.assertTrue(name.endswith(".zip"))
        with ZipFile(BytesIO(data)) as archive:
            return {name: archive.read(name) for name in archive.namelist()}

    def test_independent_metrics_and_matching_keys(self):
        a = summary(self.home, self.run)
        self.assertEqual((a["elapsed_s"], a["active_s"], a["paused_s"], a["occupancy_pct"]), (25, 10, 15, 10))
        self.assertEqual((a["verify_s"], a["lean_wait_s"], a["lean_s"]), (1, 1.2, 0.8))
        self.assertEqual((a["cache_hit_pct"], a["tokens"], a["partial"]), (75, 24, False))
        self.assertEqual((a["proved"], a["definitions"], a["targets"]), (2, 1, 1))
        self.assertIsNone(a["peak_rss_bytes"])
        self.config.update(title="第二次", mode="fast")
        self.db.execute("UPDATE run SET config=?", (json.dumps(self.config),))
        self.db.commit()
        b = summary(self.home, self.run)
        for key in ("question_key", "environment_key"):
            self.assertTrue(a[key])
            self.assertEqual(a[key], b[key])

    def test_legacy_receipt_must_cover_the_complete_commission(self):
        goal = dict(goal="a", statement="成功目标")
        self.emit(0, "commission", scope=dict(items=[goal]))
        self.assertTrue(summary(self.home, self.run)["can_export"])
        self.emit(0, "commission", scope=dict(items=[goal, dict(goal="b", statement="遗漏的目标")]))
        result = summary(self.home, self.run)
        self.assertEqual(result["targets"], 2)
        self.assertEqual(result["integrity"], "changed")
        self.assertFalse(result["accepted"] or result["can_export"])
        self.assertEqual(verified_sources(self.home, self.run), (None, {}))
        with self.assertRaises(RunError):
            export(self.home, self.run, "bundle")

    def test_typeset_source_and_safe_math(self):
        from tenon_runtime.monitor_data import _visible
        from tenon_runtime.tex_report import _text

        prose = "t(s)=(s+1)/((a-b)(a+bs))，N(c₀/D,w)，Δmax(𝕋)=max_K (∑_{T⊆K} |T|)/|K|≤δ^(−η)"
        self.assertEqual(_visible(prose), prose)
        self.assertNotIn("/private/", _visible("文件 /private/server/secrets"))
        self.assertNotIn("secret", _visible("(a)/|K|/secret"))
        self.assertIn(r"\(\frac{a}{b}\)", _text(r"$\frac{a}{b}$"))
        for payload in (r"\input{evil}", r"$\text{\input{evil}}$", r"$^^5cinput{evil}$"):
            self.assertNotIn(r"\input", _text(payload))
            self.assertNotIn("^^", _text(payload))
        name, tex = export(self.home, self.run, "tex")
        self.assertTrue(name.endswith(".tex"))
        self.assertIn("成功目标", tex.decode())
        self.assertNotIn("运行统计", tex.decode())
        self.assertNotIn("PRIVATE_HANDOFF", tex.decode())
        self.assertNotIn(str(self.home), tex.decode())
        self.assertIn("运行统计", export(self.home, self.run, "tex-stats")[1].decode())

    def test_only_verified_sources_and_public_fields(self):
        self.assertEqual(workspace(self.home, self.run), self.main)
        project = self.files("project")
        self.assertEqual(set(project), {"main/Main.lean", "main/lean-toolchain", "main/lakefile.toml"})
        self.assertEqual(project["main/Main.lean"], self.source.read_bytes())
        report = self.files("report")
        self.assertEqual(set(report), {"delivery.md", "delivery.json"})
        self.assertIn("Main.b", report["delivery.md"].decode())
        self.assertEqual(self.files("bundle"), {**project, **report})
        self.assertEqual(set(verified_sources(self.home, self.run)[1]), set(project))
        for text in report.values():
            self.assertNotIn(str(self.home).encode(), text)
            self.assertNotIn(b"PRIVATE_", text)
        self.source.write_text("-- /Users/private/file\n")
        self.seal()
        with self.assertRaisesRegex(RunError, "敏感信息"):
            self.files("bundle")

    def test_replaced_or_stale_file_disables_export_and_reuse(self):
        original = self.folder / "old"
        self.source.rename(original)
        self.source.symlink_to(original)
        self.assertFalse(summary(self.home, self.run)["accepted"])
        self.source.unlink()
        os.link(original, self.source)
        with self.assertRaises(RunError):
            self.files("project")
        self.source.unlink()
        self.source.write_text("changed")
        self.assertEqual(summary(self.home, self.run)["integrity"], "changed")
        self.assertEqual(verified_sources(self.home, self.run), (None, {}))
        self.assertFalse(json.loads(self.files("report")["delivery.json"])["accepted"])
        self.receipt.unlink()
        self.assertEqual(summary(self.home, self.run)["integrity"], "missing")
        with self.assertRaises(RunError):
            self.files("bundle")
        with self.assertRaises(RunError):
            workspace(self.home, "../other")

    def test_merged_paper_exceeding_single_source_limit_is_still_hashed(self):
        paper = self.folder / "input" / "paper.tex"
        paper.parent.mkdir()
        block = b"A" * (1024 * 1024)
        digest = sha256()
        with paper.open("wb") as target:
            for _ in range(17):
                target.write(block)
                digest.update(block)
        self.config["document"] = dict(sha256=digest.hexdigest())
        self.db.execute("UPDATE run SET config=?", (json.dumps(self.config),))
        self.db.commit()
        self.assertTrue(summary(self.home, self.run)["can_export"])
        with paper.open("r+b") as target:
            target.seek(-1, 2)
            target.write(b"B")
        self.assertFalse(summary(self.home, self.run)["can_export"])

    def test_unpinned_dependency_is_explained_and_not_silently_shipped(self):
        self.meta["workspaces"].append("dep")
        self.save_meta()
        dep = self.project / "dep"
        dep.mkdir()
        (dep / "lakefile.toml").write_text('name = "Dep"')
        (self.main / "lakefile.toml").write_text('name = "Main"\n[[require]]\nname="Dep"\npath="../dep"')
        self.seal()
        current = summary(self.home, self.run)
        self.assertTrue(current["accepted"])
        self.assertFalse(current["can_export"])
        with self.assertRaisesRegex(RunError, "依赖的核验快照"):
            self.files("bundle")
        entries = {"project/dep/lakefile.toml": sha256((dep / "lakefile.toml").read_bytes()).hexdigest()}
        body = json.dumps({"id": self.run, "state": "completed", "entries": entries})
        key = sha256(body.encode()).hexdigest()
        folder = self.home / "checkpoints" / self.run / key
        folder.mkdir(parents=True)
        (folder / "manifest.json").write_text(body)
        self.emit(27, "checkpoint", checkpoint=key)
        self.assertIn("dep/lakefile.toml", self.files("bundle"))
        (dep / "lakefile.toml").write_text("different")
        with self.assertRaises(RunError):
            self.files("project")

    def test_interactive_http_only_and_partial_report(self):
        server = listener(self.home, 0, interactive=True)
        self.addCleanup(server.server_close)
        thread = Thread(target=server.serve_forever, args=(0.01,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

        def send(code, kind, origin=None):
            with closing(HTTPConnection(*server.server_address, timeout=4)) as c:
                c.request(
                    "POST",
                    "/api/projects/export",
                    json.dumps({"id": self.run, "kind": kind}),
                    {
                        "Content-Type": "application/json",
                        "Origin": origin or f"http://127.0.0.1:{server.server_port}",
                    },
                )
                response = c.getresponse()
                body = response.read()
                self.assertEqual(response.status, code, body[:60])
                if code == 200:
                    self.assertEqual(response.getheader("Content-Type"), "application/zip")
                    self.assertIn("attachment;", response.getheader("Content-Disposition"))
                    self.assertEqual(response.getheader("Cache-Control"), "no-store")
                    return ZipFile(BytesIO(body))

        send(403, "project", origin="https://not.local")
        send(400, "../project")
        with send(200, "project") as data:
            self.assertIn("main/Main.lean", data.namelist())
        self.db.execute("UPDATE run SET state='blocked'")
        self.db.commit()
        send(400, "project")
        with send(200, "report") as data:
            self.assertIn("阶段记录", data.read("delivery.md").decode())
