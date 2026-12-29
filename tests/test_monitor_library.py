"""Offline LeanBlock reader tests. Neither Lean nor a model process is needed."""

from contextlib import closing
from hashlib import sha256
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import sqlite3
import tempfile
from threading import Thread
import unittest
from unittest.mock import patch

from tenon_runtime.declarations import new_block
from tenon_runtime.lean_index import parse_module, resolve_refs
from tenon_panel.server import listener
from tenon_runtime.workspace import accepted_proof as _proof
from tenon_runtime.monitor_library import _ledger, delivery_current
from tenon_runtime.proof import ProofProject, condition_key
from tenon_runtime.state import RunError


def digest(data):
    return sha256(data).hexdigest()


class LibraryTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        self.rid = "20261214-001122-0123456789"
        self.run = self.home / "runs" / self.rid
        self.project = self.run / "project"
        self.ws = self.project / "main"
        self.src = self.ws / "Main"
        self.src.mkdir(parents=True)
        self.db = sqlite3.connect(self.run / "runtime.sqlite3")
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE run(id,goal,state,config);
            CREATE TABLE jobs(id,goal,state,workspace);
            CREATE TABLE drafts(task PRIMARY KEY, revision, updated, proof, parts, base, diagnostics);
        """)
        self.db.execute(
            "INSERT INTO run VALUES(?,?,?,?)",
            (self.rid, "result", "paused", json.dumps(dict(plan="plan.json"))),
        )
        self.db.commit()
        self.target = dict(
            workspace="main",
            decl="Main.result",
            file="Main/Result.lean",
            header="import Main.Base\n\ntheorem Main.result (n : Nat) : Main.inc n > n := by",
        )
        self.goals = {"result": {}}
        self.meta = dict(
            plan="plan.json", goal="result", workspaces=["main"], targets={"result": self.target}
        )
        self.save()
        self.api = f"/api/runs/{self.rid}/library"
        self.server = listener(self.home, 0)
        self.addCleanup(self.server.server_close)
        thread = Thread(target=self.server.serve_forever, args=(0.01,), daemon=True)
        self.addCleanup(thread.join)
        thread.start()
        self.addCleanup(self.server.shutdown)

    def save(self):
        (self.project / "plan.json").write_text(json.dumps(dict(root="result", goals=self.goals)))
        (self.project / ".proof-project.json").write_text(json.dumps(self.meta))

    def get(self, path="", expected=200, **headers):
        with closing(HTTPConnection(*self.server.server_address, timeout=4)) as connection:
            connection.request("GET", self.api + path, headers=headers)
            response = connection.getresponse()
            self.assertEqual(response.status, expected)
            return json.loads(response.read())

    def catalog(self):
        data = self.get()
        self.assertFalse(data["truncated"])
        self.assertTrue(all("file_code" not in b for b in data["blocks"]))
        return {b["name"]: b for b in data["blocks"]}

    def test_only_the_owner_can_read_the_matching_rejected_submission(self):
        from tenon_runtime.state import encode

        self.db.executescript("""
            ALTER TABLE jobs ADD COLUMN result;
            CREATE TABLE events(id INTEGER PRIMARY KEY, kind, data);
        """)
        candidate = dict(
            proof="  exact saved", parts=[], base="basis", author="worker", revision=1, modules=[], reuse=[]
        )
        receipt = dict(
            task="result",
            job_id=7,
            tool="proof.submit",
            run_id=self.rid,
            base="basis",
            author="worker",
            revision=1,
            candidate=digest(encode(candidate).encode()),
        )
        self.db.execute("INSERT INTO jobs VALUES(7,'result','rejected','main',?)", (encode(candidate),))
        self.db.execute("INSERT INTO events VALUES(11,'integration_failed',?)", (encode(receipt),))
        self.db.execute("INSERT INTO events VALUES(12,'rejected',?)", (encode(dict(goal="result", job=7)),))
        self.db.commit()
        self.get("/rejected/12", 404)
        self.server.interactive = True
        self.assertEqual(self.get("/rejected/11"), {})
        self.assertEqual(self.get("/rejected/12"), dict(event=12, goal="result", proof=candidate["proof"]))
        self.db.execute("UPDATE jobs SET result=?", (encode(dict(candidate, proof="  exact final")),))
        self.db.commit()
        self.assertEqual(self.get("/rejected/12"), {})
        with patch("tenon_runtime.monitor_library._local_owner", return_value=False):
            self.assertNotIn("proof", self.get("/rejected/12", 404))

    def test_signatures_reuse_negation_and_full_file_context(self):
        (self.src / "Base.lean").write_text("def Main.inc (n : Nat) := n+1\n")
        self.target["modules"] = [
            dict(file="Main/Base.lean", decl="Main.inc", header="def Main.inc (n : Nat) : Nat :=")
        ]
        self.meta["targets"]["result-refutation"] = dict(
            self.target,
            decl="Main.negative",
            modules=[],
            file="Main/Negative.lean",
            refutes="result",
            header="theorem Main.negative : False := by",
        )
        self.goals["result-refutation"] = {}
        self.goals["reuse"] = self.goals["reuse2"] = dict(proof="main#old")
        self.save()
        other = "import Init\n\nlemma Main.old : True := trivial\nlemma Main.extra : True := Main.old\n"
        (self.src / "Other.lean").write_text(other)
        state = self.ws / ".tenon"
        state.mkdir()
        (state / "nodes.json").write_text(
            json.dumps(
                [
                    dict(
                        id="old",
                        status="fully_verified",
                        lean_file="Main/Other.lean",
                        lean_decl_name="Main.old",
                    )
                ]
            )
        )
        blocks = self.catalog()
        self.assertEqual(set(blocks), {"Main.inc", "Main.result", "Main.negative", "Main.old", "Main.extra"})
        target = blocks["Main.result"]
        self.assertEqual(target["status"], "signature")
        self.assertNotIn("code", target)
        self.assertEqual(target["refs"][0]["id"], blocks["Main.inc"]["id"])
        self.assertEqual(blocks["Main.inc"]["owners"], ["result"])
        self.assertEqual(blocks["Main.inc"]["goals"], [])
        self.assertIn("def Main.inc", blocks["Main.inc"]["code"])
        self.assertEqual(blocks["Main.negative"]["goals"], ["result-refutation"])
        self.assertEqual(blocks["Main.old"]["goals"], ["reuse", "reuse2"])
        self.assertEqual(blocks["Main.extra"]["owners"], [])
        self.assertEqual(blocks["Main.extra"]["status"], "source")
        item = self.get("/" + blocks["Main.old"]["id"])
        self.assertEqual(item["code"], "lemma Main.old : True := trivial")
        self.assertEqual(item["file_code"], other)
        self.assertEqual((item["line"], item["end"]), (3, 3))
        self.assertNotIn(":=", self.get("/" + target["id"])["code"])

    def test_only_saved_draft_with_matching_base_not_diagnostics_or_stale_content(self):
        self.target["modules"] = [
            dict(
                file="Main/Base.lean",
                decl="Main.inc",
                header="import Init\n\ndef Main.inc (n : Nat) : Nat :=",
            )
        ]
        self.save()
        (self.ws / "lean-toolchain").write_text("fixture")
        (self.src / "Existing.lean").write_text("def Main.extra := 2")
        project = ProofProject(self.project, "plan.json", "result")
        project.workspaces = ["main"]
        project.targets = self.meta["targets"]
        base = project.base("result")
        before = self.catalog()["Main.result"]
        self.db.execute(
            "INSERT INTO drafts VALUES (?,?,?,?,?,?,?)",
            (
                "result",
                1,
                "2026-12-14T15:00:00+00:00",
                "exact draft_marker",
                json.dumps([dict(decl="Main.inc", body="n + 1")]),
                base,
                "not_a_lean_body",
            ),
        )
        self.db.commit()
        blocks = self.catalog()
        result = blocks["Main.result"]
        self.assertEqual((result["id"], result["status"], result["revision"]), (before["id"], "draft", 1))
        self.assertIn("n + 1", blocks["Main.inc"]["code"])
        self.assertEqual(blocks["Main.inc"]["status"], "draft")
        item = self.get("/" + result["id"])
        self.assertIn("exact draft_marker", item["code"])
        self.assertNotIn("not_a_lean_body", json.dumps(item))
        self.assertFalse((self.src / "Result.lean").exists())
        self.db.execute("UPDATE drafts SET revision=2,proof='exact new_marker'")
        self.db.commit()
        item = self.get("/" + result["id"])
        self.assertEqual(item["revision"], 2)
        self.assertIn("exact new_marker", item["file_code"])
        (self.src / "Existing.lean").write_text("def Main.extra := 3")
        self.assertEqual(self.get("/" + result["id"])["status"], "draft")
        (self.ws / "lean-toolchain").write_text("changed")
        stale = self.get("/" + result["id"])
        self.assertEqual((stale["status"], stale["stale"]), ("signature", True))
        self.assertNotIn("new_marker", stale["file_code"])
        self.assertNotIn("n + 1", self.catalog()["Main.inc"]["code"])
        (self.src / "Result.lean").write_text(self.target["header"] + "\n  exact saved_body\n")
        self.assertIn("saved_body", self.get("/" + result["id"])["code"])

    def test_task_blocks_follow_the_same_import_revision_as_the_editor(self):
        base = self.src / "Base.lean"
        base.write_text("def Main.inc (n : Nat) := n + 1")
        project = ProofProject(self.project, "plan.json", "result")
        project.workspaces = ["main"]
        project.targets = self.meta["targets"]
        module = new_block(self.target, "claim.create", "Main.help", ": True")
        proposed = project.extended("result", [module])
        self.db.execute("ALTER TABLE drafts ADD COLUMN blocks TEXT")
        self.db.execute(
            "INSERT INTO drafts VALUES (?,?,?,?,?,?,?,?)",
            (
                "result",
                1,
                "2026-12-14T15:00:00+00:00",
                "exact draft_marker",
                json.dumps([dict(decl="Main.help", body="exact True.intro")]),
                project.base("result", proposed),
                "",
                json.dumps(dict(modules=[module])),
            ),
        )
        self.db.commit()
        blocks = self.catalog()
        self.assertEqual(blocks["Main.help"]["status"], "draft")
        self.assertEqual(blocks["Main.help"]["file"], blocks["Main.result"]["file"])
        self.assertEqual(blocks["Main.help"]["owners"], ["result"])
        self.db.execute("UPDATE drafts SET proof='', revision=2")
        self.db.commit()
        blocks = self.catalog()
        self.assertEqual(blocks["Main.result"]["status"], "signature")
        self.assertEqual(blocks["Main.help"]["status"], "draft")
        self.assertNotIn("exact ?_", self.get("/" + blocks["Main.help"]["id"])["file_code"])
        base.write_text("def Main.inc (n : Nat) := n + 2")
        self.assertNotIn("Main.help", self.catalog())
        self.assertEqual(self.catalog()["Main.result"]["status"], "signature")

    def test_enumeration_excludes_aliases_external_files_and_secrets(self):
        outside = self.project / "not-registered"
        outside.mkdir()
        file = outside / "Outside.lean"
        file.write_text("def Outside := 91\n")
        (self.src / "Linked.lean").symlink_to(file)
        (self.src / "Dir").symlink_to(outside, target_is_directory=True)
        os.link(file, self.src / "Alias.lean")
        for directory in [".lake/packages/Other", ".hidden", "nested"]:
            path = self.ws / directory
            path.mkdir(parents=True)
            (path / "Another.lean").write_text("def Outside := 123")
        (self.ws / "nested/lakefile.toml").write_text('name = "other"')
        (self.src / "Sensitive.lean").write_text("-- api_key=do_not_serve\ndef Example := 17")
        (self.src / "Path.lean").write_text("-- /Users/private/path\ndef Example2 := 18")
        self.meta["workspaces"].extend(["../not-registered", ".lake", str(outside)])
        self.save()
        self.assertEqual(set(self.catalog()), {"Main.result"})
        for path in ["/Main/Result.lean", "/%2e%2e", "/.lake", "/" + ("a" * 24)]:
            self.get(path, expected=404)
        self.get(expected=403, Origin="https://example.org")

    def test_only_changed_files_reparsed_and_removed_entries_are_gone(self):
        base = self.src / "Base.lean"
        base.write_text("def Main.inc (n : Nat) := n + 1")
        (self.src / "Other.lean").write_text("def unused := 1")
        with patch("tenon_runtime.monitor_library.parse_module", wraps=parse_module) as parser:
            first = self.catalog()["Main.inc"]
            parser.reset_mock()
            self.catalog()
            self.assertFalse(any(c.args[0] in ("Main.Other", "Main.Base") for c in parser.call_args_list))
            base.write_text("def Main.inc (n : Nat) := n + 2")
            second = self.catalog()["Main.inc"]
            self.assertEqual(first["id"], second["id"])
            self.assertIn("n + 2", second["code"])
            self.assertEqual(sum(c.args[0] == "Main.Base" for c in parser.call_args_list), 1)
            self.assertFalse(any(c.args[0] == "Main.Other" for c in parser.call_args_list))
        base.unlink()
        self.get("/" + first["id"], expected=404)
        self.assertEqual(self.catalog()["Main.result"]["refs"], [])

    def test_large_library_and_goal_preview_do_not_depend_on_first_1024_files(self):
        for n in range(1025):
            (self.src / f"A{n}.lean").write_text(f"def Main.item{n} := {n}\n")
        path = self.src / "Result.lean"
        path.write_text(self.target["header"] + "\n  exact saved_result\n")
        with patch("tenon_runtime.monitor_library._evidence", side_effect=AssertionError("full audit")):
            preview = self.get("/goal/result")
            self.assertNotIn("status", preview)
            self.assertIn("exact saved_result", preview["code"])
        catalog = self.catalog()
        self.assertEqual(len(catalog), 1026)
        block = catalog["Main.result"]
        with patch("tenon_runtime.monitor_library.resolve_refs", wraps=resolve_refs) as resolve:
            self.catalog()
            resolve.assert_not_called()
            self.assertEqual(self.get("/" + block["id"])["code"], preview["code"])
            self.assertEqual(len(resolve.call_args.args[0]), 1)
        path.write_text("-- /Users/private/key\n" + preview["code"])
        self.get("/goal/result", expected=404)
        self.get("/" + block["id"], expected=404)
        self.get("/goal/..%2Fresult", expected=404)
        path.unlink()
        path.symlink_to(self.src / "A0.lean")
        self.get("/goal/result", expected=404)
        path.unlink()
        (self.src / "lakefile.toml").write_text('name = "nested"')
        path.write_text(preview["code"])
        self.get("/goal/result", expected=404)

    def test_appended_ledger_validates_prefix_before_reuse(self):
        log = self.home / "verifications.jsonl"

        def entry(key, ok):
            return json.dumps(dict(node_id=key, verifier="lean_kernel", passed=ok)) + "\n"

        log.write_text(entry("first", True))
        old, _ = _ledger(log)
        with log.open("a") as stream:
            stream.write(entry("new", True))
        with patch("tenon_runtime.monitor_library._json", wraps=json.loads) as parse:
            current, _ = _ledger(log)
            self.assertEqual(parse.call_count, 1)
        self.assertNotIn("new", old)
        self.assertTrue(current["new"]["passed"])
        log.write_text(entry("first", False) + entry("new", True) + entry("last", True))
        self.assertFalse(_ledger(log)[0]["first"]["passed"])
        with log.open("a") as stream:
            stream.write('{"node_id":')
        with self.assertRaises(RunError):
            _ledger(log)

    def test_held_preview_survives_promotion_but_not_a_new_attempt(self):
        self.db.executescript("ALTER TABLE jobs ADD COLUMN updated; ALTER TABLE jobs ADD COLUMN result;")
        self.goals["result"]["children"] = ["sub"]
        self.goals["sub"] = {}
        targets = self.meta["targets"]
        targets["sub"] = dict(
            self.target,
            file="Main/Sub.lean",
            decl="Main.sub",
            header=self.target["header"].replace("Main.result", "Main.sub"),
        )
        self.save()
        saved = dict(
            condition_key=condition_key(targets, "result", ["sub"]),
            premises=["sub"],
            proof="  exact Main.sub n",
        )
        self.db.execute(
            """INSERT INTO jobs VALUES(1, 'result', 'conditional', 'main',
                           '2026-12-16T01:02:03Z', ?)""",
            (json.dumps(saved),),
        )
        for state in ("conditional", "applying", "delivered"):
            self.db.execute("UPDATE jobs SET state=?", (state,))
            self.db.commit()
            self.assertEqual(self.catalog()["Main.result"]["status"], "conditional")
        self.db.execute("INSERT INTO jobs VALUES(2, 'result', 'assigned', 'main', 'now', NULL)")
        self.db.commit()
        self.assertEqual(self.catalog()["Main.result"]["status"], "signature")

    def _audit_fixture(self):
        self.goals["result"]["proof"] = "main#result"
        self.save()
        self.db.execute("INSERT INTO jobs VALUES (1, 'result', 'accepted', 'main')")
        self.db.commit()
        state = self.ws / ".tenon"
        (state / "snapshots").mkdir(parents=True)
        name, decl = self.target["file"], self.target["decl"]
        source = self.ws / name
        code = self.target["header"] + "\n  exact saved_body\n"
        source.write_text(code)
        node = dict(id="result", status="fully_verified", lean_decl_name=decl, lean_file=name)
        nodes = json.dumps([node]).encode()
        (state / "nodes.json").write_bytes(nodes)
        manifest = json.dumps({name: digest(code.encode()), ".tenon/nodes.json": digest(nodes)}).encode()
        snapshot = state / "snapshots" / digest(manifest)
        snapshot.write_bytes(manifest)
        audit = dict(
            node_id="result",
            run_id=self.rid,
            call_id="test",
            verifier="lean_kernel",
            passed=True,
            has_sorry=False,
            output="'Main.result' checked",
            content_hash="d" * 64,
        )
        log = state / "verifications.jsonl"
        log.write_text(json.dumps(audit))
        ops = state / "operations.jsonl"
        op = dict(
            run_id=self.rid,
            call_id="test",
            tool="proof.submit",
            actor="system:verifier",
            action_kind="run_check",
            channel="lake",
            outcome="success",
            snapshot=snapshot.name,
        )
        return state, source, code, snapshot, manifest, nodes, log, audit, ops, op

    def test_large_ledger_preserves_delivery_reader_and_catalog_and_rechecks_changes(self):
        state, source, code, _, _, _, log, audit, ops, op = self._audit_fixture()
        self.db.execute("UPDATE run SET state='completed'")
        self.db.commit()
        (self.run / "delivery.json").write_text(
            json.dumps(dict(id=self.rid, state="completed", accepted=True, counts={"proved": 1}, items=[]))
        )
        for path, entry in ((log, audit), (ops, dict(op, tool="verify.run"))):
            with path.open("w") as stream:
                line = json.dumps(entry) + " " * 65536 + "\n"
                for _ in range(256):
                    stream.write(line)
            self.assertGreater(path.stat().st_size, 16 * 1024 * 1024)

        def current():
            return delivery_current(self.run, {"plan": "plan.json"}, self.meta)

        self.assertTrue(current())
        self.assertEqual(_proof(self.home, self.rid, "result")["code"], code)
        self.assertEqual(self.catalog()["Main.result"]["status"], "accepted")
        source.write_text(code + "-- changed\n")
        self.assertFalse(current())
        source.write_text(code)
        self.assertTrue(current())
        with log.open("a") as stream:
            stream.write(json.dumps(dict(audit, passed=False)) + "\n")
        self.assertFalse(current())
        with self.assertRaises(RunError):
            _proof(self.home, self.rid, "result")
        self.assertEqual(self.catalog()["Main.result"]["status"], "draft")
        log.write_text(json.dumps(audit) + '\n{"node_id":')
        self.assertFalse(current())
        clean = state / "clean.jsonl"
        clean.write_text(json.dumps(audit))
        log.unlink()
        log.symlink_to(clean)
        self.assertFalse(current())

    def test_status_requires_fresh_kernel_snapshot_and_distinct_final_acceptance(self):
        state, source, code, snapshot, manifest, nodes, log, audit, ops, op = self._audit_fixture()
        decl = self.target["decl"]

        def status():
            return self.catalog()[decl]["status"]

        log.write_text(
            json.dumps(dict(audit, mathlib_refs=["Real.sq_sqrt", "/tmp/private", "bad name", "saved_body"]))
        )
        self.assertEqual(status(), "draft")
        self.assertNotIn("mathlib_refs", self.catalog()[decl])
        ops.write_text(json.dumps(op))
        self.assertEqual(status(), "verified")
        self.assertEqual(self.catalog()[decl]["mathlib_refs"], ["saved_body", "Real.sq_sqrt"])
        self.db.execute("UPDATE run SET state='completed'")
        self.db.commit()
        (self.run / "delivery.json").write_text(
            json.dumps(dict(id=self.rid, state="completed", accepted=True, counts={"proved": 1}, items=[]))
        )
        self.assertEqual(status(), "verified")
        ops.write_text(json.dumps(dict(op, tool="verify.run")))
        self.assertEqual(status(), "accepted")
        uid = self.catalog()[decl]["id"]
        source.write_text(code + "-- changed\n")
        item = self.get("/" + uid)
        self.assertEqual(item["status"], "draft")
        self.assertIn("-- changed", item["file_code"])
        source.write_text(code)
        self.assertEqual(status(), "accepted")
        snapshot.write_bytes(manifest + b"\n")
        self.assertEqual(status(), "draft")
        snapshot.write_bytes(manifest)
        (state / "nodes.json").write_bytes(nodes + b"\n")
        self.assertEqual(status(), "draft")
        (state / "nodes.json").write_bytes(nodes)
        self.assertEqual(status(), "accepted")
        log.write_text(json.dumps(audit) + "\n" + json.dumps(dict(audit, passed=False)))
        self.assertEqual(status(), "draft")
