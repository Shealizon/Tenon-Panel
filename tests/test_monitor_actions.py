"""Exercise the interactive loopback service only on isolated, paused projects."""

from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import tempfile
from threading import Event, Thread
import unittest
from unittest.mock import patch

from tenon_runtime.cli import parser
from tenon_runtime.codex import CodexError
from tenon_panel.server import listener
from tenon_runtime.roles import Roles
from tenon_runtime.state import Journal, RunError, run_ids


class InteractiveMonitorTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name).resolve()
        # No monitor request in the suite can launch a real model or supervisor.
        self.start = self.mock("tenon_runtime.runtime.launch")
        self.model = self.mock("tenon_runtime.codex.Codex.turn", return_value=("one", {"message": "答复"}))
        self.mock("tenon_runtime.startup.codex_path", return_value="disabled")
        self.serve(interactive=True)

    def mock(self, target, **options):
        mock = patch(target, **options)
        self.addCleanup(mock.stop)
        return mock.start()

    def serve(self, **options):
        server = listener(self.home, 0, **options)
        self.port = server.server_port
        self.origin = "http://127.0.0.1:" + str(self.port)
        self.addCleanup(server.server_close)
        thread = Thread(target=server.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

    def request(self, path, data=None, *, headers=None, status=200):
        conn = HTTPConnection("127.0.0.1", self.port, timeout=6)
        try:
            if data is None:
                conn.request("GET", path)
            else:
                body = data if isinstance(data, bytes) else json.dumps(data).encode()
                conn.request(
                    "POST",
                    path,
                    body=body,
                    headers={"Content-Type": "application/json", "Origin": self.origin, **(headers or {})},
                )
            result = conn.getresponse()
            raw = result.read()
            self.assertEqual(result.status, status, raw[:200])
            if status == 501:
                return
            if data is not None:
                self.assertEqual(result.getheader("Cache-Control"), "no-store")
            body = json.loads(raw)
            if status != 200:
                self.assertIn("error", body)
            return body
        finally:
            conn.close()

    def create(self, **settings):
        result = self.request("/api/projects", {"problem": "测试委托", **settings})
        self.path = "/api/runs/" + result["id"]
        self.run = Journal.select(self.home, result["id"])
        return self.request(self.path)

    def act(self, action, status=200, **fields):
        return self.request(self.path + "/action", dict(action=action, **fields), status=status)

    def test_purge_is_interactive_only_and_requires_an_exact_confirmation(self):
        self.create()
        preview = dict(action="preview", kind="project", id=self.run.id)
        path = "/api/purge"
        self.request(path, preview, headers={"Origin": "https://example.invalid"}, status=403)
        self.request(path, preview, headers={"Sec-Fetch-Site": "cross-site"}, status=403)
        self.request(path, preview, headers={"Content-Type": "text/plain"}, status=415)
        self.request(path, dict(preview, allArchived=True), status=400)
        plan = self.request(path, preview)
        self.assertEqual(plan["items"][0]["id"], self.run.id)
        self.assertNotIn(str(self.home), json.dumps(plan))
        confirm = dict(action="confirm", token=plan["token"])
        self.request(path, dict(confirm, ids=[self.run.id]), status=400)
        self.assertTrue(self.run.database.is_file())
        self.request(path, dict(confirm, action="cancel"))
        self.request(path, confirm, status=400)
        self.serve(edit_budget=True)
        self.request(path, preview, status=404)
        self.serve(interactive=False)
        self.request(path, preview, status=501)
        self.assertTrue(self.run.database.is_file())
        self.start.assert_not_called()
        self.model.assert_not_called()

    def test_purge_rechecks_after_preview_and_handles_double_confirm(self):
        self.create()
        path = "/api/purge"
        preview = dict(action="preview", kind="project", id=self.run.id)
        first = self.request(path, preview)
        self.request("/api/projects/update", dict(id=self.run.id, changes=dict(title="Renamed")))
        self.request(path, dict(action="confirm", token=first["token"]), status=400)
        self.assertTrue(self.run.database.is_file())
        next_plan = self.request(path, preview)
        self.assertEqual(next_plan["items"][0]["title"], "Renamed")
        confirm = dict(action="confirm", token=next_plan["token"])
        self.assertEqual(self.request(path, confirm)["projects"], [self.run.id])
        self.request(path, confirm, status=400)
        self.assertFalse(self.request("/api/runs"))
        self.assertFalse(self.run.path.exists())
        self.start.assert_not_called()
        self.model.assert_not_called()

    def test_scoped_replan_before_resume(self):
        from tenon_runtime.proof import ProofProject
        from tenon_runtime.scope import assign, materialize

        self.create()
        self.run.state("blocked")
        project = ProofProject.open(self.run.project)
        materialize(
            self.run,
            project,
            assign(
                self.run,
                project,
                "owner",
                items=[dict(goal="answer", statement="claim", start=0, end=0)],
                assumptions="as given",
                instruction="prove",
            ),
        )
        self.run.frontier(project.block("answer", "waiting"))
        view = self.request(self.path)
        self.assertTrue(view["planning"]["replan"])
        req = dict(goal="answer", revision=view["revision"])
        self.act("resume", expected_state="blocked", replan=req, expected_account="codex:stale", status=409)
        self.act("resume", expected_state="blocked", replan=req, expected_account=[], status=400)

        def events():
            return self.run.rows("SELECT * FROM events WHERE kind='brief'")

        for invalid, status in (
            (dict(req, goal="stale"), 409),
            (dict(req, revision=-1), 409),
            (dict(req, instruction="unexpected"), 400),
            (dict(req, goal=None), 400),
        ):
            self.act("resume", expected_state="blocked", replan=invalid, status=status)
        self.assertFalse(events())
        self.start.assert_not_called()
        self.start.side_effect = RunError("预算不足")
        failed = self.act(
            "resume",
            expected_state="blocked",
            replan=req,
            expected_account=view["models"]["next_account"],
            status=409,
        )
        self.assertIn("已记录规划请求", failed["error"])
        view = self.request(self.path)
        self.assertTrue(view["planning"]["pending_replan"])
        self.assertFalse(view["planning"]["replan"])
        brief, failure = [e for e in view["events"] if e["kind"] in ("brief", "resume_failed")]
        self.assertEqual(brief["data"]["operation"], "replan")
        self.assertNotIn("pilot", brief["data"])
        self.assertEqual(failure["data"]["detail"], "预算不足")
        self.assertEqual(failure["data"]["goal"], "answer")
        self.assertFalse(self.run.rows("SELECT id FROM events WHERE kind='brief_status'"))
        self.start.side_effect = None
        self.act("resume", expected_state="blocked", replan=req)
        (event,) = events()
        brief = json.loads(event["data"])
        self.assertEqual(
            (brief["actor"], brief["approved_by"], brief["operation"], brief["goal"]),
            ("local", "local", "replan", "answer"),
        )
        self.assertEqual(self.start.call_count, 2)
        self.run.event(
            "brief_status", "system:scheduler", pilot=brief["pilot"], operation="replan", status="skipped"
        )
        self.assertFalse(self.request(self.path)["planning"]["pending_replan"])
        self.run.state("paused")
        self.act("resume", expected_state="paused", replan=dict(req, goal=""))
        self.assertEqual(len(events()), 2)
        self.run.assign([dict(goal="answer", agent="prover:answer", instruction="check", workspace="main")])
        self.assertFalse(self.request(self.path)["planning"]["replan"])
        self.act("resume", expected_state="paused", replan=req, status=409)
        self.assertEqual(len(events()), 2)
        self.model.assert_not_called()

    def test_recheck_is_distinct_from_resuming_proof_work(self):
        from tenon_runtime.proof import ProofProject
        from tenon_runtime.scope import assign, materialize

        self.create()
        self.run.state("blocked", "held")
        self.assertNotIn("recheck", self.request(self.path)["actions"])
        project = ProofProject.open(self.run.project)
        scope = assign(
            self.run,
            project,
            "owner",
            items=[dict(goal="answer", statement="claim", start=0, end=0)],
            assumptions="as given",
            instruction="prove",
        )
        materialize(self.run, project, scope)
        self.run.frontier(project.block("answer", "waiting"))
        self.assertIn("recheck", self.request(self.path)["actions"])
        self.act("recheck", expected_state="blocked")
        self.assertEqual(self.start.call_args.kwargs, dict(recheck=True))
        self.model.assert_not_called()
        self.run.assign([dict(goal="answer", agent="prover:answer", instruction="check", workspace="main")])
        self.assertNotIn("recheck", self.request(self.path)["actions"])
        self.run.state("running")
        self.act("recheck", expected_state="blocked", status=409)
        self.start.assert_called_once()

    def test_upload_title_and_attachments_create_a_paused_project(self):
        self.assertTrue(parser().parse_args(["monitor", "--interactive", "--detach"]).interactive)
        self.assertTrue(self.request("/api/capabilities")["interactive"])
        problem = "列出边界条件。" * 5000 + "\n```lean\nexample : True := by trivial\n```"
        data = self.create(
            title="测试项目",
            problem=problem,
            max_agents=2,
            files=[dict(name="声明.tex", content="题目内容"), dict(name="注解.md", content="文本")],
        )
        self.assertEqual(self.request("/api/runs")[0]["title"], data["title"])
        self.assertEqual(data["title"], "测试项目")
        self.assertEqual(data["input"]["text"], problem)
        self.assertEqual(data["input"]["files"], ["声明.tex", "注解.md"])
        self.assertNotIn(str(self.home), json.dumps(data))
        self.assertEqual((data["state"], data["owner"], data["max_agents"]), ("paused", "llm", 2))
        self.assertCountEqual(data["actions"], ["resume", "stop", "chat"])
        self.assertTrue(data["interactive"] and data["budget_editable"])
        self.assertFalse(data["messages"])
        self.start.assert_not_called()
        self.model.assert_not_called()
        self.request(self.path + "/budget", dict(version=0, changes=dict(max_responses=30)))
        self.assertEqual(self.request(self.path)["budget"]["max_responses"], 30)

    def test_opt_in_does_not_promote_a_read_only_or_budget_service(self):
        self.create()
        self.run.send("历史消息")
        for mode, status in (({}, 501), (dict(edit_budget=True), 404)):
            with self.subTest(mode=mode):
                self.serve(**mode)
                self.assertFalse(self.request("/api/capabilities")["interactive"])
                view = self.request(self.path)
                self.assertNotIn("actions", view)
                self.assertNotIn("messages", view)
                self.assertNotIn("models", view)
                self.assertNotIn("历史消息", str(view))
                self.request("/api/projects", dict(problem="X"), status=status)
                self.request("/api/documents", dict(arxiv="2401.11111"), status=status)
                self.request(self.path + "/models", dict(version=0, changes=dict(owner=None)), status=status)
                self.request(self.path + "/mode", dict(version=0, changes=dict(mode="fast")), status=status)
                self.act("resume", status=status)
        self.start.assert_not_called()
        self.assertEqual(len(run_ids(self.home)), 1)

    def test_document_parser_has_limited_inputs_and_same_origin(self):
        fetch = self.mock("tenon_runtime.documents._download", return_value=b"\\documentclass{article}")
        path = "/api/documents"
        binary = {"Content-Type": "application/pdf"}
        self.request(path, b"%PDF-1.4", headers=binary, status=400)
        self.request("/api/pilot", b"garbage", headers=binary, status=415)
        self.request(path, dict(arxiv="https://example.org"), status=400)
        self.request(path, dict(arxiv="2401.11111"), headers={"Origin": "https://example.org"}, status=403)
        self.request(path, dict(arxiv="2401.11111", url="other"), status=400)
        fetch.assert_not_called()
        self.assertIn("documentclass", self.request(path, dict(arxiv="2401.11111"))["content"])
        fetch.assert_called_once_with("2401.11111")
        self.model.assert_not_called()
        self.assertFalse(run_ids(self.home))

    def test_flat_project_metadata_and_concurrency(self):
        view = self.create(max_agents=1, lean_slots=5)
        self.assertEqual(self.request("/api/capabilities")["max_agents_limit"], 8)
        self.assertEqual(view["lean_slots"], 5)
        self.assertTrue(self.request("/api/capabilities")["choices"])
        self.assertTrue(self.request("/api/runs")[0]["prepared"])
        location = self.run.path
        path = "/api/projects/update"

        def update(status=200, **changes):
            return self.request(path, dict(id=view["id"], changes=changes), status=status)

        for changes in (
            dict(title=" "),
            dict(max_agents=True),
            dict(max_agents=9),
            dict(archived=0),
            dict(lean_slots=True),
            dict(lean_slots=None),
            dict(lean_slots=-1),
            dict(lean_slots=9),
            dict(title="X", favorite=True),
            dict(folder="/tmp"),
            dict(plan="plan.json"),
        ):
            update(400, **changes)
        update(title=" 测试名称 ")
        update(favorite=True)
        update(archived=True)
        (row,) = self.request("/api/runs")
        self.assertEqual(
            (row["id"], row["title"], row["favorite"], row["archived"]), (view["id"], "测试名称", True, True)
        )
        self.assertEqual(Journal.select(self.home, row["id"]).path, location)
        self.assertEqual(self.request(self.path)["input"], view["input"])
        update(archived=False)
        with self.run.lock():
            self.run.start()
            self.run.state("running")
            update(400, archived=True)
            for invalid in (-1, True, 0.5, "1200", 99999):
                update(400, verify_timeout=invalid)
            for limit in (1200, 3600, 14400, 0):
                update(verify_timeout=limit)
                self.assertEqual(self.request(self.path)["verify_timeout"], limit)
            update(max_agents=3)
            update(max_agents=3)
            self.assertEqual(self.request(self.path)["max_agents"], 3)
            (event,) = self.run.rows("SELECT data FROM events WHERE kind='concurrency_changed'")
            self.assertEqual(json.loads(event["data"])["previous"], 1)
            update(max_agents=8)
            update(lean_slots=0)
            self.assertEqual(self.request(self.path)["max_agents"], 8)
            self.assertEqual(self.request(self.path)["lean_slots"], 0)
            event = self.run.rows("SELECT data FROM events WHERE kind='concurrency_changed' ORDER BY id")[-1]
            change = json.loads(event["data"])
            self.assertEqual(
                (change["previous"], change["max_agents"], change["previous_lean_slots"]), (8, 8, 5)
            )
        self.run.state("completed")
        update(400, max_agents=2)
        update(400, lean_slots=2)
        update(400, verify_timeout=3600)
        self.start.assert_not_called()
        self.model.assert_not_called()

    def test_legacy_live_process_and_resource_snapshot(self):
        view = self.create()
        with self.run.lock():
            self.run.state("running", pid=42)
            with self.run.connect(write=True) as db:
                db.execute("UPDATE run SET config=json_remove(config,'$.lean_slots')")
            current = self.request(self.path)
            self.assertEqual(current["max_agents_limit"], 4)
            self.assertIsNone(current["resources"])
            for change in ({"max_agents": 8}, {"lean_slots": 3}):
                self.request("/api/projects/update", dict(id=view["id"], changes=change), status=400)
            self.run.state("paused")
            self.run.start()
            self.run.state("running", pid=43)
            stats = dict(
                pid=42,
                model=dict(running=1, limit=4, waiting=33, running_tasks=["manager:goal"]),
                lean=dict(running=3, limit=2, waiting=0, waiting_tasks=[], reason="等待在途请求结束"),
            )
            path = self.run.path / "resources.json"
            path.write_text(json.dumps(stats))
            self.assertIsNone(self.request(self.path)["resources"])
            stats["pid"] = 43
            path.write_text(json.dumps(stats))
            current = self.request(self.path)
            self.assertEqual(current["max_agents_limit"], 8)
            self.assertEqual(current["resources"], stats)
            path.write_text(json.dumps(dict(stats, lean=dict(stats["lean"], waiting=True))))
            self.assertIsNone(self.request(self.path)["resources"])
            path.write_text(json.dumps(stats))
        self.assertIsNone(self.request(self.path)["resources"])

    def test_project_paths_only_open_the_registered_location(self):
        view = self.create()
        path = "/api/projects/open"
        data = dict(id=view["id"], where="folder")
        with (
            patch("tenon_panel.server.sys.platform", "darwin"),
            patch("tenon_panel.server.subprocess.run") as call,
        ):
            self.request(path, dict(data, where="/private"), status=400)
            self.request(path, dict(data, folder="/private"), status=400)
            call.assert_not_called()
            self.request(path, data)
            call.assert_called_once_with(
                ["/usr/bin/open", "-a", "Finder", str(self.run.path)], check=True, timeout=10
            )
        self.request(path, data, headers={"Origin": "null"}, status=403)

    def test_mode_change_is_live_versioned_and_preserves_strategy_and_limits(self):
        self.assertEqual(self.create()["mode"], "economy")
        for value in ("solve", "balanced", [], None):
            self.request("/api/projects", dict(problem="X", mode=value), status=400)
        view = self.create(mode="economy", strategy="solo", max_agents=2)
        self.assertEqual((view["mode"], view["mode_version"]), ("economy", 0))
        path = self.path + "/mode"
        for changes in (
            dict(mode="fast", strategy="auto"),
            dict(mode=None),
            dict(mode="auto"),
            dict(mode="solve"),
            {},
        ):
            self.request(path, dict(version=0, changes=changes), status=400)
        change = dict(version=0, changes=dict(mode="fast"))
        self.request(path, change, headers=dict(Origin="null"), status=403)
        with self.run.lock():
            self.run.start()
            self.run.state("running")
            self.request(self.path + "/budget", dict(version=0, changes=dict(max_turns=87)))
            before = self.run.info()["config"]
            self.assertEqual(self.request(path, change), dict(mode="fast", version=1))
            self.request(path, change, status=409)
            self.assertEqual(self.request(path, dict(change, version=1)), dict(mode="fast", version=1))
            self.assertEqual(self.run.info()["config"], dict(before, mode="fast", mode_version=1))
            view = self.request(self.path)
            self.assertEqual((view["state"], view["strategy"], view["mode"]), ("running", "solo", "fast"))
            events = [e["data"] for e in view["events"] if e["kind"] == "mode_changed"]
            self.assertEqual([(e["previous"], e["mode"]) for e in events], [("economy", "fast")])
        self.run.state("completed")
        self.request(path, dict(version=1, changes=dict(mode="economy")), status=403)
        self.model.assert_not_called()
        self.start.assert_not_called()

    def test_legacy_modes_keep_history_but_resume_with_economy(self):
        self.create()
        with self.run.connect(write=True) as db:
            db.execute("UPDATE run SET config=json_set(config, '$.mode', 'solve')")
        self.assertEqual(self.request(self.path)["mode"], "economy")
        self.run.state("completed")
        self.assertEqual(self.request(self.path)["mode"], "solve")
        self.create()
        with self.run.connect(write=True) as db:
            db.execute("UPDATE run SET config=json_remove(config, '$.mode')")
        self.assertEqual(self.request(self.path)["mode"], "economy")
        self.run.state("stopped")
        self.assertIsNone(self.request(self.path)["mode"])

    def test_authorization_is_explicit_and_never_echoes_key(self):
        path = "/api/connections"
        vault = self.mock("tenon_runtime.connections._vault")
        config = dict(
            name="test",
            provider="deepseek",
            base_url="https://api.deepseek.com",
            models=["deepseek-flash"],
            key="temporary-test-value",
        )
        saved = self.request(path, dict(action="save", version=0, connection=config))
        args = dict(action="authorize", version=saved["version"], id=saved["connections"][0]["id"])
        vault.reset_mock()
        self.request(path, {"action": "list"})
        self.request(path, args, headers={"Origin": "https://invalid.test"}, status=403)
        vault.assert_not_called()
        vault.side_effect = RunError("钥匙串未授权，请在模型连接中重新授权")
        error = self.request(path, args, status=400)
        self.assertIn("钥匙串未授权", error["error"])
        vault.side_effect = None
        response = self.request(path, args)
        self.assertEqual(response["version"], saved["version"])
        self.assertNotIn(config["key"], json.dumps([saved, error, response]))
        self.assertNotIn("key_id", json.dumps(response))

    def test_connection_switch_and_explicit_adoption_through_loopback(self):
        path = "/api/connections"
        self.request(
            path,
            {"action": "codex_login", "version": 0},
            headers={"Origin": "https://invalid.test"},
            status=403,
        )
        original = self.create(budget=dict(max_turns=31, min_remaining_percent=12))
        old = original["models"]["default"]
        view = self.request(
            path,
            dict(
                action="save",
                version=0,
                connection=dict(
                    provider="openai",
                    name="test",
                    base_url="http://127.0.0.1:9876/v1",
                    models=["small", dict(model="large", efforts=["high"])],
                ),
            ),
        )
        dest = view["connections"][0]["id"]
        small, large = (f"api:{dest}:{model}" for model in ("small", "large"))
        self.assertNotIn(small, view["choices"])
        selection = dict(
            action="defaults",
            version=1,
            defaults=dict(model=small, roles=dict(prover=old), efforts=dict(prover="high")),
        )
        self.request(path, selection, status=400)
        selection["defaults"]["roles"]["prover"] = large
        with self.run.lock():
            failure = self.request(path, selection, status=400)
            self.assertIn("正在运行", failure["error"])
        current = self.request(path, selection)
        self.assertEqual(current["choices"], [small, large])
        self.assertEqual(current["active"], dest)
        models = self.request(self.path)["models"]
        self.assertTrue(models["mismatch"])
        self.assertEqual(models["default"], old)
        edit = self.path + "/models"
        self.request(edit, dict(version=0, changes=dict(prover=large)), status=400)
        self.request(edit, dict(version=0, changes={}, adopt=1), status=400)
        self.assertEqual(self.request(self.path)["models"]["version"], 0)
        result = self.request(edit, dict(version=0, changes={}, adopt=current["version"]))
        self.assertFalse(result.get("mismatch"))
        self.assertEqual(
            (result["default"], result["roles"]["prover"], result["efforts"]["prover"]),
            (small, large, "high"),
        )
        self.assertEqual(result["choices"], [small, large])
        self.request(edit, dict(version=0, changes={}, adopt=current["version"]), status=409)
        self.request(edit, dict(version=1, changes=dict(doctor=old)), status=400)
        after = self.request(self.path)
        self.assertEqual(after["state"], "paused")
        for field in ("max_turns", "min_remaining_percent"):
            self.assertEqual(original["budget"][field], after["budget"][field])
        self.start.assert_not_called()
        self.model.assert_not_called()

    def test_role_model_edit_is_versioned_run_local_and_independent_of_budget(self):
        with patch.dict(os.environ, CODEX_HOME=str(self.home)):
            (self.home / "models_cache.json").write_text(
                '{"models":[{"slug":"personal","visibility":"list"}]}'
            )
            private = self.home / "codex/default"
            private.mkdir(parents=True, exist_ok=True)
            (private / "models_cache.json").write_text(
                json.dumps(
                    {
                        "models": [
                            dict(slug="custom-x", visibility="list", metadata="PRIVATE"),
                            dict(slug="hidden", visibility="hide"),
                            dict(slug="../bad", visibility="list"),
                            dict(slug="sk-PRIVATE", visibility="list"),
                        ]
                    }
                )
            )
            models = self.create()["models"]
            self.assertEqual(
                models,
                dict(
                    version=0,
                    default="custom-x",
                    editable=True,
                    next_account="codex:local",
                    choices=["custom-x"],
                    roles=dict(owner=None, manager=None, prover=None, doctor=None, curator=None),
                ),
            )
            path = self.path + "/models"
            bad = [
                dict(verifier="custom-x"),
                dict(manager=["custom-x"]),
                dict(owner="hidden"),
                dict(owner="../bad"),
                dict(owner="--config"),
                {},
                dict(prover=""),
                dict(manager="arbitrary"),
            ]
            for changes in bad:
                self.request(path, dict(version=0, changes=changes), status=400)
            edit = dict(version=0, changes=dict(owner="custom-x", manager="custom-x", doctor="custom-x"))
            self.request(path, edit, headers=dict(Origin="null"), status=403)
            self.request(path, dict(edit, version=False), status=400)
            with self.run.lock():
                self.run.start()
                self.run.state("running")
                saved = self.request(path, edit)
                self.assertEqual(saved["version"], 1)
                self.request(path, edit, status=409)
                self.request(self.path + "/budget", dict(version=0, changes=dict(max_responses=23)))
                snapshot = self.request(self.path)
                self.assertEqual(snapshot["models"], saved)
                self.assertEqual(snapshot["budget"]["max_responses"], 23)
                self.assertEqual(snapshot["state"], "running")
            self.assertEqual(
                self.request(path, dict(version=1, changes=dict(owner=None)))["roles"],
                dict(owner=None, manager="custom-x", prover=None, doctor="custom-x", curator=None),
            )
            self.run.state("stopped")
            self.assertFalse(self.request(self.path)["models"]["editable"])
            self.request(path, dict(version=2, changes=dict(manager=None)), status=403)
            self.assertEqual(self.create()["models"], models)
            self.start.assert_not_called()
            self.model.assert_not_called()

    def test_running_owner_queue_drain_and_stop(self):
        self.create()
        with self.run.lock():
            self.run.start()
            self.run.state("running")
            self.assertCountEqual(self.request(self.path)["actions"], ["pause", "drain", "stop", "chat"])
            self.assertTrue(self.act("chat", message="范围保持不变")["queued"])
            self.assertIsNone(self.request(self.path)["messages"][0]["reply"])
            self.model.assert_not_called()
            self.run.reply(self.run.messages(), "已收到", agent="owner")
            self.assertEqual(self.request(self.path)["messages"][0]["reply"], "已收到")
            # The launcher can hand off while the button is being pressed.
            self.act("drain", expected_state="starting")
            self.assertEqual(self.run.requested(), "drain")
            self.assertCountEqual(self.request(self.path)["actions"], ["pause", "stop"])
            self.act("drain", status=409)
            self.act("pause", expected_state="running", status=409)
            self.act("chat", message="新消息", status=409)
            with self.assertRaises(RunError):
                self.run.send("过期的排队请求", require_active=True)
            self.assertEqual(self.run.messages(), [])
            self.act("pause")
            self.assertEqual(self.run.requested(), "pause")
            self.act("stop")
            self.assertEqual(self.run.requested(), "stop")
            self.assertFalse(self.request(self.path)["actions"])
        operations = [e["data"] for e in self.run.events() if e["kind"] == "tool_call"]
        self.assertEqual([e["request"] for e in operations], ["drain", "pause", "stop"])
        self.assertTrue(all(e["channel"] == "monitor" and e["actor"] == "local" for e in operations))

    def test_language_belongs_to_new_project_and_survives_changes_to_ui(self):
        en, zh = ({"X-Tenon-Language": locale} for locale in ("en", "zh-CN"))
        problem = dict(problem="原文用中文，代码和引文不应被改写。", system_env="basic")
        first = self.request("/api/projects", problem, headers=en)["id"]
        self.request("/api/projects", dict(problem, edit=first), headers=zh)
        second = self.request("/api/projects", problem, headers=zh)["id"]
        for run, locale in ((first, "en"), (second, "zh-CN")):
            self.assertEqual(self.request(f"/api/runs/{run}")["language"], locale)
        self.request(
            f"/api/runs/{first}/action",
            {"action": "chat", "message": "请用中文解释。"},
            headers=zh,
        )
        prompt = self.model.call_args.args[0]
        self.assertIn("explicit language preference", prompt)
        self.assertIn("If unclear, use English", prompt)
        self.assertIn("请用中文解释。", prompt)
        self.assertIn(problem["problem"], prompt)
        self.assertNotIn("用中文简短回答", prompt)
        self.start.assert_not_called()

    def test_idle_chat_replies_without_resuming_and_is_not_charged_automatically(self):
        self.create()
        for state in ("paused", "stopped", "completed"):
            self.run.state(state)
            self.assertFalse(self.act("chat", message="进度怎样？")["queued"])
            data = self.request(self.path)
            self.assertEqual(data["state"], state)
            self.assertEqual(data["messages"][-1]["reply"], "答复")
            self.assertEqual(data["budget"]["turns"], 0)
        self.start.assert_not_called()
        self.assertEqual(self.model.call_count, 3)
        self.assertTrue(all(r["name"] == "owner" for r in self.run.agents()))

    def test_chat_attachments_use_owner_prompt_not_project_sources_or_event_history(self):
        view = self.create()
        files = [
            dict(name="补充.lean", content="private attachment text"),
            dict(name="原文.md", content="来自附件的说明"),
        ]
        self.act("chat", message="[[claim:" + view["goal"] + "]]", files=files)
        prompt = self.model.call_args.args[0]
        self.assertIn('"claims":{"' + view["goal"] + '"', prompt)
        self.assertIn("测试委托", prompt)
        self.assertIn(files[0]["content"], prompt)
        response = self.request(self.path)
        self.assertEqual(response["messages"][0]["files"], [f["name"] for f in files])
        self.assertNotIn(files[0]["content"], str(response))
        self.assertFalse(list(self.run.project.rglob(files[0]["name"])))
        self.assertEqual(self.request(self.path + "/owner")["last_reply"], 1)
        self.act("chat", message="", files=files)
        for invalid in (
            None,
            [dict(name="../file.md", content="data")],
            [dict(name="a.txt", content="x" * (128 * 1024 + 1))],
            files + files,
        ):
            self.act("chat", status=400, message="hello", files=invalid)
        self.assertEqual(self.model.call_count, 2)
        with self.run.lock():
            self.run.start()
            self.run.state("running")
            self.act("chat", message="材料", files=files)
            self.assertEqual(self.run.messages()[0]["files"], files)
            self.assertEqual(self.request(self.path + "/owner")["status"], "queued")
        self.assertEqual(self.request(self.path + "/owner")["status"], "paused")
        self.serve(edit_budget=True)
        self.request(self.path + "/owner", status=404)

    def test_markdown_urls_survive_projection_but_paths_and_secrets_do_not(self):
        self.create()
        link = "[文档](https://example.org/lean/guide)"
        self.act("chat", message=link + " /Users/file.txt")
        self.act("chat", message="https://example.org/?token=TEST_SECRET")
        first, second = self.request(self.path)["messages"]
        self.assertIn(link, first["text"])
        self.assertNotIn("/Users", first["text"])
        self.assertNotIn("TEST_SECRET", second["text"])

    def test_owner_queue_reports_status_without_a_request_count(self):
        from tenon_runtime.runtime import Supervisor

        self.create(max_agents=1)
        supervisor = Supervisor(self.run)
        agents = supervisor.agents
        with self.run.lock():
            self.run.start()
            self.run.state("running")
            with agents._slot("manager", "root", 0, False):
                self.act("chat", message="查看进展")
                status = self.request(self.path + "/owner")
                self.assertEqual((status["status"], status["ids"]), ("queued", [1]))
                self.assertNotIn("ahead", status)
            self.assertEqual(self.request(self.path + "/owner")["status"], "queued")

    def test_idle_chat_does_not_block_reads_or_allow_duplicate_requests(self):
        self.create()
        started, finish = Event(), Event()

        def reply(*args, **kwargs):
            kwargs["on_message"]("**当前答复**")
            started.set()
            self.assertTrue(finish.wait(5))
            return "one", {"message": "已答复"}

        self.model.side_effect = reply
        with ThreadPoolExecutor(1) as pool:
            first = pool.submit(self.act, "chat", message="是否仍在计算？")
            try:
                self.assertTrue(started.wait(5))
                preview = self.request(self.path + "/owner")
                self.assertEqual((preview["status"], preview["text"]), ("streaming", "**当前答复**"))
                self.assertNotIn("当前答复", str(self.run.events()))
                self.act("chat", status=409, message="重复发送")
                self.act("resume", status=409)
                self.assertEqual(self.request(self.path)["state"], "paused")
                self.request(self.path + "/budget", dict(version=0, changes=dict(max_tokens=50000)))
            finally:
                finish.set()
            self.assertTrue(first.result(timeout=5)["ok"])
        self.assertEqual(self.model.call_count, 1)
        self.assertEqual(self.request(self.path + "/owner")["status"], "idle")
        self.assertFalse((self.run.path / "owner-live.json").exists())
        self.assertEqual(len(self.request(self.path)["messages"]), 1)
        self.assertEqual(self.request(self.path)["budget"]["max_tokens"], 50000)
        self.model.side_effect = CodexError("TEST_SECRET")
        err = self.act("chat", status=503, message="再次发送")
        self.assertNotIn("TEST_SECRET", str(err))

    def test_pending_decision_must_match_and_has_no_implicit_resume(self):
        self.create()
        for action, result in (("approve", "approved"), ("reject", "rejected")):
            num = self.run.decide("申请决定", agent="owner")
            self.run.state("waiting")
            data = self.request(self.path)
            self.assertNotIn("resume", data["actions"])
            self.assertIn("approve", data["actions"])
            self.act("resume", status=409)
            self.act(action, number=num + 1, status=409)
            self.act(action, number=num, note="理由")
            self.act(action, number=num, status=409)
            data = self.request(self.path)
            self.assertEqual(data["state"], "paused")
            self.assertEqual(data["decisions"][-1]["state"], result)
            self.assertEqual(data["decisions"][-1]["note"], "理由")
        self.start.assert_not_called()
        self.act("resume")
        self.start.assert_called_once()
        self.act("stop")
        self.assertEqual(self.request(self.path)["actions"], ["chat"])
        self.act("resume", status=409)

    def test_cross_origin_unknown_actions_and_identity_override_fail_closed(self):
        for headers in [dict(Origin="null"), {"Sec-Fetch-Site": "cross-site"}, dict(Host="wrong.test")]:
            self.request("/api/projects", dict(problem="X"), headers=headers, status=403)
        for data in [
            dict(problem="X", actor="local"),
            dict(environment="/../missing"),
            dict(problem="X", files=[dict(name="../file.tex", content="abc")]),
        ]:
            self.request("/api/projects", data, status=400)
        self.assertEqual(run_ids(self.home), [])
        self.create()
        self.request(self.path + "/action", dict(action="stop"), headers=dict(Origin="null"), status=403)
        for data in [
            dict(action="chat", message="text", role="owner"),
            dict(action="chat", message="text", agent="manager"),
            dict(action="chat", message="  "),
            dict(action="resume", extra_turns=50),
            dict(action="stop", expected_state=1),
            dict(action="approve", number=True),
            dict(action="reject", number=1, note=[]),
            dict(action="register"),
            dict(action=None),
            [],
            b'{"action":"stop","action":"chat"}',
        ]:
            self.request(self.path + "/action", data, status=400)
        self.act("resume", status=409, expected_state="running")
        self.assertEqual(self.run.info()["state"], "paused")
        self.model.assert_not_called()
        self.start.assert_not_called()

    def test_never_route_chat_to_a_manager_or_an_unauthorized_user(self):
        self.create()
        self.run.send("历史私信")
        with self.run.connect(write=True) as db:
            db.execute("UPDATE run SET config=json_set(config,'$.owner','human')")
        data = self.request(self.path)
        self.assertNotIn("chat", data["actions"])
        self.request(self.path + "/owner", status=403)
        self.assertNotIn("owner", data["models"]["roles"])
        self.request(self.path + "/models", dict(version=0, changes=dict(owner=None)), status=400)
        self.assertEqual(data["messages"], [])
        self.act("chat", message="不可转给 Manager", status=403)
        Roles(self.run)
        with self.run.connect(write=True) as db:
            db.execute("UPDATE run SET config=json_set(config,'$.owner','llm')")
            db.execute("UPDATE role_actors SET owner_uid=? WHERE name='local'", (os.getuid() + 1,))
        view = self.request(self.path)
        self.assertEqual(view["messages"], [])
        self.assertEqual(view["actions"], [])
        self.request(self.path + "/owner", status=403)
        self.assertNotIn("models", view)
        self.request(self.path + "/models", dict(version=0, changes=dict(prover=None)), status=403)
        self.act("chat", message="不允许", status=403)
        self.act("resume", status=403)
        self.model.assert_not_called()
        self.start.assert_not_called()
