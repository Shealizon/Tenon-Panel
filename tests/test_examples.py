"""Project imports use ordinary journals and never launch an agent."""

from http.client import HTTPConnection
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, Thread
import time
import unittest
from unittest.mock import patch

from tenon_runtime import collections
from tenon_runtime.collections import read
from tenon_runtime.state import run_ids
from tenon_panel import examples
from tenon_panel.server import listener


class Examples(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        env = patch.dict(
            os.environ, TENON_HOME=str(self.home), TENON_CODEX="false", CODEX_HOME=str(self.home / "mock")
        )
        env.start()
        self.addCleanup(env.stop)

    def resume_old_import(self, lang):
        with collections._edit(self.home) as state:
            examples._new_group(state, lang)["initializing"] = lang
            collections._bump(state)
        return examples._retry(self.home)

    def start(self, interactive=True):
        server = listener(self.home, 0, interactive=interactive)
        self.addCleanup(server.server_close)
        self.port = server.server_port
        thread = Thread(target=server.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

    def request(self, path, data=None, *, zh=False, origin=None, expected=200):
        headers = {"X-Tenon-Language": "zh-CN" if zh else "en"}
        body = None
        if data is not None:
            headers["Origin"] = origin or f"http://127.0.0.1:{self.port}"
            headers["Content-Type"] = "application/json"
            body = json.dumps(data)
        conn = HTTPConnection("127.0.0.1", self.port, timeout=120)
        try:
            conn.request("POST" if data is not None else "GET", path, body=body, headers=headers)
            response = conn.getresponse()
            value = json.loads(response.read()) if response.status != 501 else None
            self.assertEqual(response.status, expected, value)
            return value
        finally:
            conn.close()

    def test_catalog_import_and_ownership(self):
        self.start()

        def call(action="list", **kwargs):
            return self.request("/api/examples", dict(action=action, **kwargs))

        self.assertFalse(call()["group"])
        self.assertEqual(call(lang="zh-CN")["items"][0]["title"], "加法交换律")
        self.assertEqual(self.request("/api/runs"), [])
        self.request("/api/examples", dict(action="import", key="../x"), expected=400)
        self.request(
            "/api/examples", dict(action="import", key="even"), origin="http://example.org", expected=403
        )
        group = call("import", key="even", lang="zh-CN")["group"]
        result = call("import", key="even", lang="en")
        self.assertEqual(result["group"], group)
        [row] = self.request("/api/runs")
        self.assertEqual(row["title"], "连续自然数的积是偶数")
        self.assertEqual(read(self.home)["members"][row["id"]], group)
        run = self.request("/api/runs/" + row["id"])
        self.assertEqual(run["state"], "paused")
        self.assertEqual(run["model_calls"], 0)
        self.assertIn("parity", run["goals"])
        self.assertFalse(run.get("example", False))
        self.assertEqual(run["example_through"], run["events"][-1]["id"])
        after = run["example_through"] + 1
        resumed = dict(run, events=run["events"] + [dict(id=after, kind="start", data={})])
        self.assertEqual(examples.display_labels(self.home, row["id"], resumed)["example_through"], after - 1)
        self.assertTrue(run["interactive"])

    def test_legacy_summary_is_view_only_and_bound_to_the_original_delivery(self):
        self.start()
        self.request("/api/examples", dict(action="import", key="add", lang="zh-CN"))
        [row] = self.request("/api/runs")
        run = row["id"]
        view = self.request("/api/runs/" + run)
        original = view["delivery"]["note"]
        self.assertTrue(original)
        view["delivery"]["note"] = ""
        labels = examples.display_labels(self.home, run, view)
        self.assertEqual(labels["delivery"]["example_summary"], original)
        self.assertNotIn("example_summary", view["delivery"])
        self.assertFalse(examples._example_summary(self.home, "different", view))
        self.assertFalse(examples._example_summary(self.home, run, dict(view, integrity="stale")))
        view["delivery"]["fingerprint"] = "other"
        self.assertFalse(examples._example_summary(self.home, run, view))

    def test_failed_verification_is_invisible(self):
        self.start()
        from tenon_runtime.state import RunError

        with patch("tenon_panel.example_run.prove", side_effect=RunError("Test")):
            self.request("/api/examples", dict(action="import", key="add"), expected=400)
        self.assertEqual(self.request("/api/runs"), [])
        self.assertEqual(read(self.home)["groups"], [])

    def test_no_local_replay_import(self):
        self.start()
        catalog = self.request("/api/examples", dict(action="list"))
        self.assertEqual([r["key"] for r in catalog["items"]], ["add", "prime", "even", "sqrt", "route"])
        self.request("/api/examples", dict(action="import", key="kakeya"), expected=400)
        self.assertFalse(read(self.home)["groups"])

    def test_rename_detaches_and_manual_reimport_preserves_work(self):
        def group(action, **kwargs):
            return collections.dispatch(
                self.home, dict(action=action, version=read(self.home)["version"], **kwargs)
            )

        def install():
            return examples.dispatch(self.home, dict(action="import", key="even", lang="en"))["group"]

        group("save", name="Examples")
        self.assertFalse(group("list")["examples"]["group"])
        self.assertIsNone(examples._retry(self.home))
        old = install()
        before = read(self.home)
        run = before["imports"]["even"]
        self.assertEqual(before["groups"][1]["name"], "Examples 2")
        group("save", id=old, name="Examples 2", description="My edited description")
        self.assertEqual(group("list")["examples"]["group"], old)
        changed = group("save", id=old, name="Keep")
        self.assertEqual(changed["examples"], {"group": "", "ids": [run]})
        self.assertEqual(group("undo", undo=changed["undo"])["examples"]["group"], old)
        group("save", id=old, name="Keep")
        group("save", id=old, name="Examples 2")
        self.assertFalse(group("list")["examples"]["group"])
        self.assertFalse(examples.dispatch(self.home, dict(action="list"))["group"])
        new = install()
        self.assertNotEqual(old, new)
        self.assertEqual(install(), new)
        runs = run_ids(self.home)
        self.assertEqual(len(runs), 2)
        current = group("list")
        self.assertEqual(current["members"][run], old)
        self.assertEqual(set(current["examples"]["ids"]), set(runs))
        self.assertFalse(group("dissolve", id=new)["examples"]["group"])
        self.assertEqual(run_ids(self.home), runs)
        self.assertIsNone(examples._retry(self.home))

    def test_first_run_failure_retry_and_removal_are_idempotent(self):
        self.start()
        started, proceed = Event(), Event()
        prepare = examples._prepare

        def interrupt(home, folder, key, lang):
            if key == "prime":
                started.set()
                proceed.wait(45)
                raise OSError("interrupted")
            return prepare(home, folder, key, lang)

        with patch.object(examples, "_prepare", interrupt):
            worker = self.resume_old_import("zh-CN")
            try:
                self.assertTrue(started.wait(60))
                self.assertIsNone(examples._retry(self.home))
                self.assertEqual(
                    self.request("/api/examples", dict(action="list"))["progress"],
                    dict(status="running", done=1, total=5, current="prime"),
                )
                self.request("/api/examples", dict(action="import", key="prime"), expected=400)
            finally:
                proceed.set()
                worker.join(60)
        [removed] = run_ids(self.home)
        (self.home / "runs" / removed).rename(self.home / "moved-away")
        collections.forget(self.home, [removed])
        self.assertEqual(self.request("/api/examples", dict(action="list"))["progress"]["status"], "failed")
        self.request("/api/examples", dict(action="retry", lang="en"))
        deadline = time.monotonic() + 100
        while time.monotonic() < deadline:
            catalog = self.request("/api/examples", dict(action="list"))
            if not catalog["progress"] or catalog["progress"]["status"] != "running":
                break
            time.sleep(0.2)
        self.assertIsNone(catalog["progress"])
        self.assertFalse(catalog["items"][0]["installed"])
        self.assertIsNone(examples._retry(self.home))
        self.assertIsNone(self.request("/api/examples", dict(action="retry"))["progress"])
        rows = self.request("/api/runs")
        self.assertEqual({r["title"] for r in rows}, {t[1] for k, t in examples.TITLES.items() if k != "add"})
        for r in rows:
            self.assertEqual(self.request("/api/runs/" + r["id"])["model_calls"], 0)
        self.assertEqual(read(self.home)["groups"][0]["name"], "示例项目")

    def test_existing_workspace_does_not_auto_import(self):
        examples.dispatch(self.home, dict(action="import", key="even"))
        (self.home / "collections.json").rename(self.home / "previous-collections.json")
        self.assertIsNone(examples._retry(self.home))
        self.assertEqual(len(run_ids(self.home)), 1)
        self.assertFalse(read(self.home)["groups"])

    def test_dissolve_during_verification_prevents_relink_or_publication(self):
        started, proceed = Event(), Event()
        prepare = examples._prepare

        def pause(home, folder, key, lang):
            staged = prepare(home, folder, key, lang)
            started.set()
            proceed.wait(45)
            return staged

        with patch.object(examples, "_prepare", pause):
            worker = self.resume_old_import("en")
            try:
                self.assertTrue(started.wait(60))
                data = read(self.home)
                collections.dispatch(
                    self.home, dict(action="dissolve", id=data["imports"]["group"], version=data["version"])
                )
            finally:
                proceed.set()
                worker.join(60)
        state = examples.dispatch(self.home, dict(action="retry"))
        self.assertFalse(state["group"])
        self.assertIsNone(state["progress"])
        self.assertFalse(run_ids(self.home))
        self.assertFalse(read(self.home)["groups"])
