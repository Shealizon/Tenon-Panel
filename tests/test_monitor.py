"""Offline tests for the loopback service."""

import hashlib
import json
import sqlite3
import tempfile
import unittest
from http.client import HTTPConnection
from pathlib import Path
from threading import Thread
from unittest.mock import patch

from tenon_panel.server import ASSETS, WEB, listener
from tenon_runtime.state import RunError


class MonitorTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.home = Path(directory.name) / "empty"
        self.server = listener(self.home, 0)
        self.addCleanup(self.server.server_close)
        thread = Thread(target=self.server.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(self.server.shutdown)

    def request(self, path, method="GET", **headers):
        conn = HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
        try:
            conn.request(method, path, headers=headers)
            result = conn.getresponse()
            return result.status, result.headers, result.read()
        finally:
            conn.close()

    def test_static_routes_cover_exactly_the_shipped_browser_assets(self):
        shipped = {p.relative_to(WEB).as_posix() for p in WEB.rglob("*") if p.is_file()}
        licenses = {"katex/LICENSE", "katex/fonts/OFL.txt", "pdfjs/LICENSE", "pdfjs/cmaps/LICENSE"}
        self.assertTrue((WEB.parent / "examples_data" / ASSETS["/recordings.json"][0]).is_file())
        self.assertEqual(
            shipped, {path for url, (path, _) in ASSETS.items() if url != "/recordings.json"} | licenses
        )
        self.assertTrue(licenses.isdisjoint(path for path, _ in ASSETS.values()))
        self.assertEqual(sum(path.endswith(".woff2") for path in ASSETS), 20)

    def test_assets_and_conditional_reads(self):
        for path, (_, mime) in ASSETS.items():
            with self.subTest(path=path):
                status, headers, content = self.request(path + "?run=test")
                self.assertEqual(status, 200)
                self.assertEqual(headers.get_content_type(), mime)
                self.assertTrue(content)
                self.assertIn("frame-ancestors 'none'", headers["Content-Security-Policy"])
                status, _, body = self.request(path, **{"If-None-Match": headers["ETag"]})
                self.assertEqual((status, body), (304, b""))
        status, headers, body = self.request("/", "HEAD")
        self.assertEqual((status, body), (200, b""))
        self.assertGreater(int(headers["Content-Length"]), 0)
        self.assertEqual(self.request("/api/runs")[2], b"[]")
        self.assertFalse(self.home.exists())

    def test_read_only_index_omits_parent_run_ids(self):
        with patch("tenon_panel.server.list_runs", return_value=[dict(id="copy", copy_source="other")]):
            self.assertEqual(json.loads(self.request("/api/runs")[2]), [{"id": "copy"}])

    def test_loopback_and_no_write_or_file_routes(self):
        self.assertEqual(self.server.server_address[0], "127.0.0.1")
        with self.assertRaises(RunError):
            listener(self.home, 65536)
        for headers in (
            {"Host": "elsewhere.test"},
            {"Origin": "https://elsewhere.test"},
            {"Sec-Fetch-Site": "cross-site"},
        ):
            self.assertEqual(self.request("/api/runs", **headers)[0], 403)
        for path in (
            "/../state.py",
            "/api/runs/../run",
            "/api/runs/%2e%2e",
            "/api/runs/20260201-123456-123456789a",
            "/api/runs/invalid/stop",
        ):
            self.assertEqual(self.request(path)[0], 404)
        self.assertEqual(self.request("/api/runs", "POST")[0], 501)
        self.assertFalse(self.home.exists())

    def test_build_tracks_ui_and_transfer_even_on_unchanged_journals(self):
        from unittest.mock import patch

        _, headers, _ = self.request("/api/runs")
        build = headers["X-Tenon-Build"]
        self.assertIn(f'data-tenon-build="{build}"'.encode(), self.request("/")[2])

        def unchanged():
            status, latest, body = self.request("/api/runs", **{"If-None-Match": headers["ETag"]})
            self.assertEqual((status, body), (304, b""))
            return latest["X-Tenon-Build"]

        self.assertEqual(build, unchanged())
        with patch("tenon_panel.server._web_build", return_value="new-ui"):
            self.assertEqual(unchanged(), "new-ui")
        self.server.transfers = object()
        self.assertNotEqual(build, unchanged())

    def test_temporary_journal_failure_is_not_a_missing_project(self):
        rid = "20261214-001122-0123456789"
        folder = self.home / "runs" / rid
        folder.mkdir(parents=True)
        status, _, missing = self.request("/api/runs/" + rid)
        self.assertEqual(status, 404)
        self.assertEqual(json.loads(missing)["code"], "project_not_found")
        with sqlite3.connect(folder / "runtime.sqlite3") as db:
            db.execute("BEGIN EXCLUSIVE")
            self.assertEqual(self.request("/api/runs/" + rid)[0], 503)
        db.close()
        with sqlite3.connect(folder / "runtime.sqlite3") as db:
            db.execute("CREATE TABLE run(id TEXT)")
        db.close()
        self.assertEqual(self.request("/api/runs/" + rid)[0], 503)

    def _definitions_project(self, header):
        rid = "20261214-001122-0123456789"
        folder = self.home / "runs" / rid
        project = folder / "project"
        src = project / "main/Main"
        src.mkdir(parents=True)
        db = sqlite3.connect(folder / "runtime.sqlite3")
        self.addCleanup(db.close)
        db.execute("CREATE TABLE run(id,goal,state,config)")
        db.execute(
            "INSERT INTO run VALUES(?,?,?,?)", (rid, "root", "paused", json.dumps({"plan": "plan.json"}))
        )
        db.commit()
        plan = dict(root="root", goals=dict(root=dict(children=["item"]), item={}, hidden={}))
        (project / "plan.json").write_text(json.dumps(plan))
        target = dict(workspace="main", file="Main/Result.lean", decl="Main.result", header=header)
        meta = dict(plan="plan.json", workspaces=["main"], targets=dict(item=target, hidden=target))
        (project / ".proof-project.json").write_text(json.dumps(meta))
        return src, f"/api/runs/{rid}/definitions/"

    def test_definitions_follow_only_reachable_project_sources_before_proof(self):
        # Only the preset header exists. No Result.lean, build artifacts or delivery.
        src, api = self._definitions_project(
            "import Main.Derived\nimport Main.Linked\n\n"
            "theorem Main.result (n : Nat) : Main.twice n = Main.linked n := by"
        )
        (src / "Base.lean").write_text(
            "def Aux.step (n : Nat) := n + 1\ntheorem Aux.extra : True := by trivial\ndef Aux.unused := 42\n"
        )
        (src / "Derived.lean").write_text(
            "import Main.Base\nnamespace Main\n"
            "abbrev step := Aux.step\n"
            "def twice (n : Nat) := step (step n)\nend Main\n"
        )
        outside = self.home / "outside.lean"
        outside.write_text("def Main.linked (n : Nat) := n + 123456\n")
        (src / "Linked.lean").symlink_to(outside)

        status, _, body = self.request(api + "item")
        self.assertEqual(status, 200)
        graph = json.loads(body)
        self.assertEqual([(r["name"], r["token"]) for r in graph["roots"]], [("Main.twice", "Main.twice")])
        nodes = graph["nodes"]
        self.assertEqual(set(nodes), {"Main.twice", "Main.step", "Aux.step"})
        self.assertEqual({r["name"] for r in nodes["Main.twice"]["refs"]}, {"Main.step"})
        self.assertEqual([r["name"] for r in nodes["Main.step"]["refs"]], ["Aux.step"])
        self.assertEqual(nodes["Aux.step"]["code"].strip(), "def Aux.step (n : Nat) := n + 1")
        self.assertTrue(nodes["Aux.step"]["file"].endswith("Main/Base.lean"))
        self.assertEqual(nodes["Aux.step"]["line"], 1)
        self.assertFalse((src / "Result.lean").exists())
        for bad in ("hidden", "Main/Base.lean", "%2e%2e%2fitem"):
            self.assertEqual(self.request(api + bad)[0], 404)

    def test_indexed_definitions_follow_the_type_and_nested_local_notation(self):
        header = "import Main.Defs\nopen Math.Local\ntheorem Main.result (n : Nat) : P n := by"
        src, api = self._definitions_project(header)
        (src / "Result.lean").write_text(header + "\n  exact witness n\n")
        (src / "Defs.lean").write_text(
            'namespace Math.Local\nlocal notation "X" => Nat\nlocal notation "Y" => Bool\n'
            "def Inner (n : X) := n = n\ndef P (n : Nat) := Inner n\n"
            "def witness (n : X) : P n := rfl\nend Math.Local\n"
        )
        index = src.parent / ".lake/build/lib/lean/Main"
        index.mkdir(parents=True)
        # Lean .ilean v5 uses zero-based ranges and JSON-encoded constant keys.
        p, inner, witness = "Math.Local.P", "Math.Local.Inner", "Math.Local.witness"

        def ref(name):
            return json.dumps({"c": {"m": "Main.Defs", "n": name}}, separators=(",", ":"))

        (index / "Result.ilean").write_text(
            json.dumps(
                dict(
                    version=5,
                    module="Main.Result",
                    directImports=[["Main.Defs", False, False, False]],
                    decls={"Main.result": [2, 0, 3, 17, 2, 8, 2, 19]},
                    references={
                        ref(p): dict(definition=None, usages=[[2, 32, 2, 33, "Main.result"]]),
                        ref(witness): dict(definition=None, usages=[[3, 8, 3, 15, "Main.result"]]),
                    },
                )
            )
        )
        (index / "Defs.ilean").write_text(
            json.dumps(
                dict(
                    version=5,
                    module="Main.Defs",
                    directImports=[],
                    decls={
                        inner: [3, 0, 3, 26, 3, 4, 3, 9],
                        p: [4, 0, 4, 26, 4, 4, 4, 5],
                        witness: [5, 0, 5, 32, 5, 4, 5, 11],
                    },
                    references={
                        ref(inner): dict(definition=[3, 4, 3, 9], usages=[[4, 19, 4, 24, p]]),
                        ref(p): dict(definition=[4, 4, 4, 5], usages=[[5, 22, 5, 23, witness]]),
                    },
                )
            )
        )
        status, _, body = self.request(api + "item")
        self.assertEqual(status, 200)
        graph = json.loads(body)
        self.assertEqual(graph["roots"], [dict(name=p, token="P")])
        self.assertEqual(set(graph["nodes"]), {p, inner})
        self.assertEqual(graph["nodes"][p]["refs"], [dict(name=inner, token="Inner")])
        self.assertEqual(graph["nodes"][inner]["notation"], ['local notation "X" => Nat'])

    def test_unindexed_reader_excludes_binders_and_out_of_scope_notation(self):
        src, api = self._definitions_project(
            'import Main.Defs\nopen Aux\nlocal notation "X" => Nat\n'
            'section\nlocal notation "X" => Bool\nend\n'
            "theorem Main.result (x : X) : Pair.pred x := by"
        )
        (src / "Defs.lean").write_text(
            "namespace Aux\nnamespace Base\ndef data := (0, 1)\nend Base\n"
            "namespace Pair\nopen Base\ndef x := 33\n"
            "def pred (x : Nat) := data.fst = x\nend Pair\nend Aux\n"
        )
        status, _, body = self.request(api + "item")
        self.assertEqual(status, 200)
        graph = json.loads(body)
        self.assertEqual(graph["notation"], ['local notation "X" => Nat'])
        self.assertEqual(set(graph["nodes"]), {"Aux.Pair.pred", "Aux.Base.data"})
        self.assertEqual(graph["nodes"]["Aux.Pair.pred"]["refs"], [dict(name="Aux.Base.data", token="data")])

    def test_index_uses_field_prefix_but_excludes_same_name_in_proof(self):
        header = "import Main.Defs\ntheorem Main.result (x : Nat) : pair.fst = x := by"
        src, api = self._definitions_project(header)
        (src / "Result.lean").write_text(header + "\n  exact x\n")
        (src / "Defs.lean").write_text("def pair := (0, 1)\ndef x := 3\n")
        index = src.parent / ".lake/build/lib/lean/Main"
        index.mkdir(parents=True)
        refs = {}
        for name, line, start in [("pair", 1, header.splitlines()[1].index("pair")), ("x", 2, 8)]:
            key = json.dumps({"c": {"m": "Main.Defs", "n": name}})
            refs[key] = dict(usages=[[line, start, line, start + len(name), "Main.result"]])
        (index / "Result.ilean").write_text(
            json.dumps(
                dict(module="Main.Result", decls={"Main.result": [1, 0, 2, 9, 1, 8, 1, 19]}, references=refs)
            )
        )
        status, _, body = self.request(api + "item")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["roots"], [dict(name="pair", token="pair")])

    def test_source_requires_matching_delivery_job_and_kernel_snapshot(self):
        rid = "20261214-001122-0123456789"
        folder = self.home / "runs" / rid
        project = folder / "project"
        state = project / "main/.tenon"
        (state / "snapshots").mkdir(parents=True)
        db = sqlite3.connect(folder / "runtime.sqlite3")
        self.addCleanup(db.close)
        db.executescript(
            "CREATE TABLE run(id,goal,state,config);"
            "CREATE TABLE jobs(id,goal,state,workspace);"
            "INSERT INTO jobs VALUES(1,'item','accepted','main');"
        )
        db.execute(
            "INSERT INTO run VALUES(?,?,?,?)", (rid, "item", "completed", json.dumps({"plan": "plan.json"}))
        )
        db.commit()
        name, code = "Main/Result.lean", "-- verified test fixture\n"
        source = project / "main" / name
        source.parent.mkdir()
        source.write_text(code)
        delivery = dict(id=rid, state="completed", accepted=True, counts={"proved": 1}, items=[])
        receipt = folder / "delivery.json"
        receipt.write_text(json.dumps(delivery))
        target = dict(file=name, decl="Main.item", workspace="main")
        (project / ".proof-project.json").write_text(
            json.dumps(dict(workspaces=["main"], plan="plan.json", targets=dict(item=target)))
        )
        (project / "plan.json").write_text(json.dumps(dict(goals=dict(item=dict(proof="main#item")))))
        node = dict(id="item", status="fully_verified", lean_decl_name="Main.item", lean_file=name)
        nodes = json.dumps([node]).encode()
        (state / "nodes.json").write_bytes(nodes)
        manifest = json.dumps(
            {
                name: hashlib.sha256(code.encode()).hexdigest(),
                ".tenon/nodes.json": hashlib.sha256(nodes).hexdigest(),
            }
        ).encode()
        key = hashlib.sha256(manifest).hexdigest()
        (state / "snapshots" / key).write_bytes(manifest)
        audit = dict(
            node_id="item",
            run_id=rid,
            call_id="audit",
            verifier="lean_kernel",
            passed=True,
            has_sorry=False,
            output="'Main.item' ok",
            content_hash="a" * 64,
        )
        log = state / "verifications.jsonl"
        log.write_text(json.dumps(audit))
        (state / "operations.jsonl").write_text(
            json.dumps(
                dict(
                    run_id=rid,
                    call_id="audit",
                    tool="verify.run",
                    actor="system:verifier",
                    action_kind="run_check",
                    channel="lake",
                    outcome="success",
                    snapshot=key,
                )
            )
        )
        api = f"/api/runs/{rid}/proof/"
        url = api + "item"
        status, _, body = self.request(url)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), dict(file=name, code=code))
        self.assertEqual(self.request(url, Origin="http://example.com")[0], 403)
        for bad in ["../item", "%2e%2e%2fitem", name, "other"]:
            self.assertEqual(self.request(api + bad)[0], 404)
        receipt.write_text(json.dumps(dict(delivery, accepted=False)))
        self.assertEqual(self.request(url)[0], 404)
        receipt.write_text(json.dumps(delivery))
        db.execute("UPDATE jobs SET state='delivered'")
        db.commit()
        self.assertEqual(self.request(url)[0], 404)
        db.execute("UPDATE jobs SET state='accepted'")
        db.commit()
        source.write_text("changed")
        self.assertEqual(self.request(url)[0], 404)
        source.unlink()
        outside = self.home / "other.lean"
        outside.write_text(code)
        source.symlink_to(outside)
        self.assertEqual(self.request(url)[0], 404)
        source.unlink()
        source.write_text(code)
        (state / "nodes.json").write_bytes(nodes + b"\n")
        self.assertEqual(self.request(url)[0], 404)
        (state / "nodes.json").write_bytes(nodes)
        self.assertEqual(self.request(url)[0], 200)
        log.write_text(json.dumps(audit) + "\n" + json.dumps(dict(audit, passed=False)))
        self.assertEqual(self.request(url)[0], 404)
