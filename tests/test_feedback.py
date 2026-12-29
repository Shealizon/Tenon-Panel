"""Feedback is local, independent of the project state and never a monitor tool."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stderr, redirect_stdout
from http.client import HTTPConnection
from io import StringIO
import json
import os
from pathlib import Path
import sqlite3
import sys
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import patch

from tenon_runtime import cli, feedback
from tenon_panel.server import listener
from tenon_runtime.state import RunError


RUN = "20260101-120000-1234567890"
OTHER = "20260101-130000-1234567891"


class FeedbackTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.database = self.home / "feedback" / "history.sqlite3"

    def cli(self, *args, code=0, plain=False):
        line = ["tenon", "--home", str(self.home), "feedback", *args]
        if not plain:
            line.append("--json")
        out, err = StringIO(), StringIO()
        with (
            redirect_stdout(out),
            redirect_stderr(err),
            patch.object(sys, "argv", line),
            patch.dict(os.environ, {"TENON_FEEDBACK_HOME": "local"}, clear=True),
        ):
            self.assertEqual(cli.main(), code, err.getvalue())
        result = (err if code else out).getvalue()
        return result if plain else json.loads(result)

    def report(self, **kwargs):
        fields = dict(
            run=RUN,
            source="doctor",
            goal="test",
            category="bug",
            priority="P1",
            title="依赖缺失",
            detail="核验失败",
            evidence="事件 13、24",
            suggestion="检查环境",
        )
        return feedback.submit(self.home, **dict(fields, **kwargs))

    def test_cli_and_history(self):
        self.assertEqual(self.cli("list"), [])
        self.assertEqual(self.cli("log"), [])
        self.assertFalse(self.database.exists())
        row = self.cli(
            "--run",
            RUN,
            "add",
            "--category",
            "workflow",
            "--priority",
            "p2",
            "--title",
            "a",
            "--detail",
            "b",
            "--evidence",
            "c",
        )
        self.assertEqual(row["source"], "manual")
        key = str(row["id"])
        self.assertEqual(self.cli("show", key), row)
        self.cli("set", key, "--status", "in_progress")
        self.cli("set", key, "--status", "resolved", "--priority", "P3", "--note", "已复测")
        self.cli("set", key, "--status", "resolved")
        self.assertEqual(self.cli("list", "--status", "open"), [])
        self.assertEqual(self.cli("list", "--priority", "P3")[0]["status"], "resolved")
        self.assertEqual(len(self.cli("log", key)), 3)
        history = self.cli("log", key, "--after", "1")
        self.assertEqual(history[1]["previous_status"], "in_progress")
        self.assertEqual(history[1]["previous_priority"], "P2")
        self.assertEqual(history[1]["actor"], "local")
        self.assertEqual(self.cli("log", "--status", "in_progress"), history[:1])
        self.assertIn("已复测", self.cli("log", key, plain=True))
        self.assertIn("未找到", self.cli("show", key, "--run", OTHER, code=2)["error"])
        self.cli("set", key, "--status", "open", "--run", OTHER, code=2)
        self.assertEqual(self.cli("show", key)["status"], "resolved")
        self.assertEqual(self.cli("set", key, "--status", "open")["status"], "open")

    def _doctor_history(self, events):
        row = self.report(fingerprint="stop:f")
        folder = self.home / "runs" / RUN
        folder.mkdir(parents=True)
        db = sqlite3.connect(folder / "runtime.sqlite3")
        self.addCleanup(db.close)
        db.execute("CREATE TABLE run(id,goal,state)")
        db.execute("INSERT INTO run VALUES(?,?,?)", (RUN, "test", "paused"))
        db.execute("CREATE TABLE events(id INTEGER PRIMARY KEY,kind,data)")
        for kind, data in events:
            db.execute(
                "INSERT INTO events(kind,data) VALUES(?,?)", (kind, json.dumps({"goal": "test", **data}))
            )
        db.commit()
        return self.cli("show", str(row["id"]), "--peek")

    def test_followup_reads_only_later_events_for_the_same_goal(self):
        result = self._doctor_history(
            [
                ("accepted", {}),
                ("doctor_applied", {"fingerprint": "f", "decision": "stop"}),
                ("accepted", {"goal": "other"}),
                ("assigned", {}),
                ("conditional", {}),
            ]
        )
        self.assertEqual(result["status"], "unread")
        self.assertEqual([e["event"] for e in result["followup"]], [4, 5])
        self.assertEqual(result["followup"][0]["label"], "已派工")

    def test_followup_distinguishes_reopening_from_acceptance(self):
        events = self._doctor_history(
            [
                ("doctor_applied", dict(fingerprint="f", decision="stop")),
                ("branch_reopened", dict(goal="other", cause="replan")),
                ("branch_reopened", dict(cause="replan")),
                ("route", dict(children=["child"])),
                ("conditional", dict(premises=["child"])),
            ]
        )["followup"]
        self.assertEqual([item["label"] for item in events], ["已恢复调度", "已规划路线", "条件核验通过"])

    def test_followup_separates_issue_source_from_replacement_verification(self):
        route = dict(goal="parent", previous=["test"], removed=["test"], children=["new"])
        events = self._doctor_history(
            [
                ("doctor_applied", dict(fingerprint="f", decision="stop")),
                ("issue_resolved", dict(source="child", action="stop")),
                ("task_finished", {}),
                ("issue_resolved", dict(source="late", action="stop")),
                ("route", route),
                ("route", dict(route, goal="other")),
                ("manager_state", dict(status="abandoned", parent="parent", parents=["parent"])),
                ("conditional", dict(goal="parent")),
                ("accepted", dict(goal="other")),
                ("invalidated", dict(goal="parent")),
                ("replanned", dict(goal="parent")),
                ("accepted", dict(goal="parent")),
            ]
        )["followup"]
        self.assertEqual([item["event"] for item in events], [2, 5, 7, 8, 10])
        self.assertEqual(events[0]["source"], "child")
        self.assertEqual(events[3]["goal"], "parent")
        self.assertIn("条件核验通过", events[3]["label"])
        self.assertIn("核验失效", events[4]["label"])

    def test_followup_requires_explicit_removal_on_the_current_route(self):
        route = dict(goal="stale", previous=["test"], removed=["test"], children=["new"])
        names = ["stale", "still", "unknown", "missing", "older"]
        events = self._doctor_history(
            [
                ("route", dict(route, goal="older")),
                ("doctor_applied", dict(fingerprint="f", decision="stop")),
                ("route", route),
                ("route", dict(route, previous=["new"], removed=["new"])),
                ("route", dict(route, goal="still", children=["test"])),
                ("route", dict(route, goal="unknown", children=[{"id": "test"}])),
                ("route", dict(route, goal="missing", removed=[])),
                ("manager_state", dict(status="abandoned", parents=names)),
                *(("accepted", dict(goal=p)) for p in names),
            ]
        )["followup"]
        self.assertEqual([item["kind"] for item in events], ["manager_state"])

    def test_filters_and_project_bound_deduplication(self):
        initial = self.report(fingerprint="x")
        self.assertEqual(self.report(title="重复", fingerprint="x"), initial)
        self.report(goal="next", fingerprint="x")
        self.report(run=OTHER, fingerprint="x")
        self.report(source="assessment", category="cost", priority="P4", fingerprint="x")
        self.report(category="performance", priority="P0")
        self.assertEqual(self.cli("list")[0]["priority"], "P0")
        rows = self.cli("list", "--run", RUN, "--goal", "test", "--category", "bug", "--source", "doctor")
        self.assertEqual([r["id"] for r in rows], [initial["id"]])
        self.assertEqual(len(self.cli("log")), 5)
        self.assertEqual(len(self.cli("log", "--source", "assessment", "--priority", "P4")), 1)

    def test_read_receipt_and_lifecycle(self):
        initial = self.report()
        self.assertEqual(initial["status"], "unread")
        self.assertIn("未读", self.cli("list", "--status", "未读", plain=True))
        self.assertIn("未读", self.cli("show", "1", "--peek", plain=True))
        self.assertEqual(self.cli("show", "1"), initial)
        self.cli("show", "1", "--run", OTHER, "--mark-read", code=2)
        self.assertEqual(len(self.cli("log")), 1)
        self.assertIn("已读", self.cli("show", "1", plain=True))
        self.assertEqual(self.cli("show", "1", "--mark-read")["status"], "read")
        self.assertFalse(self.cli("list", "--status", "unread"))
        self.assertEqual(len(self.cli("log", "--status", "已读")), 1)
        for name, code in (
            ("已采纳", "accepted"),
            ("处理中", "in_progress"),
            ("已实现", "implemented"),
            ("已关闭", "closed"),
        ):
            changed = self.cli("set", "1", "--status", name)
            self.assertEqual(changed["status"], code)
            self.assertEqual(self.cli("show", "1", "--mark-read"), changed)
            self.assertEqual(self.report(), changed)
            self.assertIn(name, self.cli("list", "--status", code, plain=True))
        self.assertEqual(
            [e["status"] for e in self.cli("log")],
            ["unread", "read", "accepted", "in_progress", "implemented", "closed"],
        )
        self.assertEqual(self.cli("set", "1", "--status", "未读")["status"], "unread")
        self.assertEqual(self.cli("show", "1", "--mark-read")["status"], "read")

    def test_legacy_unread_and_latest_are_stable_after_updates(self):
        self.report(priority="P0")
        with feedback._store(self.home, write=True) as db:
            db.execute("UPDATE reports SET status='open'")
            db.execute("UPDATE events SET status='open'")
        self.report(goal="newer")
        self.report(run=OTHER, priority="P5")
        self.assertEqual(len(self.cli("list", "--status", "未读")), 3)
        self.assertEqual(len(self.cli("log", "--status", "open")), 3)
        self.assertIn("已读", self.cli("show", "1", plain=True))
        self.assertEqual(self.cli("log", "1")[-1]["previous_status"], "open")
        self.cli("set", "1", "--note", "新备注")
        self.assertEqual([r["id"] for r in self.cli("list", "--latest", "2")], [3, 2])
        self.assertEqual(self.cli("list", "--latest", "1", "--run", RUN)[0]["id"], 2)
        self.assertEqual(self.cli("list", "--latest", "1", "--status", "read")[0]["id"], 1)
        self.cli("list", "--latest", "0", code=2)

    def test_read_log_failure_does_not_lose_unread_state(self):
        self.report()
        with patch.object(feedback, "_event", side_effect=sqlite3.OperationalError("disk full")):
            self.cli("show", "1", "--mark-read", code=2)
        self.assertEqual(self.cli("show", "1")["status"], "unread")
        self.assertEqual(len(self.cli("log")), 1)

    def test_concurrent_retries_and_updates(self):
        with ThreadPoolExecutor(max_workers=8) as pool:
            reports = list(pool.map(lambda _: self.report(), range(32)))
            self.assertEqual(len({r["id"] for r in reports}), 1)
            number = reports[0]["id"]
            updates = [
                pool.submit(feedback.update, self.home, number, **change)
                for change in ({"priority": "P2"}, {"status": "dismissed"})
            ]
            for task in updates:
                task.result()
        self.assertEqual(len(self.cli("log")), 3)
        latest = self.report()
        self.assertEqual((latest["priority"], latest["status"]), ("P2", "dismissed"))
        self.assertEqual(self.database.stat().st_mode & 0o077, 0)

    def test_rollback_on_failed_log(self):
        row = self.report()
        with patch.object(feedback, "_event", side_effect=sqlite3.OperationalError("disk full")):
            with self.assertRaises(sqlite3.OperationalError):
                feedback.update(self.home, row["id"], status="resolved")
            with self.assertRaises(sqlite3.OperationalError):
                self.report(goal="second")
        self.assertEqual(len(self.cli("list")), 1)
        self.assertEqual(self.cli("show", str(row["id"])), row)
        self.assertEqual(len(self.cli("log")), 1)

    def test_validation_and_isolation(self):
        for invalid in (
            dict(run="../run"),
            dict(source="pilot"),
            dict(category="wrong"),
            dict(priority="P6"),
            dict(evidence="  "),
            dict(title="\0"),
            dict(goal=[]),
        ):
            with self.subTest(invalid=invalid), self.assertRaises(RunError):
                self.report(**invalid)
        self.cli("list", "--role", "doctor", code=2)
        self.assertFalse(self.database.exists())
        self.report(detail="\x1b[0m\nB")
        self.assertNotIn("\x1b", self.cli("show", "1", plain=True))
        side = self.database.with_name("history.sqlite3-journal")
        side.symlink_to(self.home / "target")
        with self.assertRaises(RunError):
            self.report()
        self.assertFalse((self.home / "target").exists())

    def test_assessment_report_is_an_isolated_read_only_snapshot(self):
        self.assertIsNone(feedback.read_assessment(self.home, RUN))
        self.assertIn("doctor --evaluate", self.cli("report", "--run", RUN, code=2)["error"])
        self.assertFalse(self.database.exists())
        initial = dict(metrics={"accepted": True, "elapsed_s": 3.5}, feedback_ids=[])
        feedback.save_assessment(self.home, RUN, initial)
        feedback.save_assessment(self.home, OTHER, initial)
        self.assertEqual(self.cli("report", "--run", RUN), initial)
        self.assertEqual(self.cli("log"), [])
        number = self.report(source="assessment")["id"]
        data = dict(
            metrics={
                "accepted": True,
                "partial": True,
                "tokens": 1536,
                "lean_s": 0,
                "cache_hit_pct": 72.5,
                "peak_rss_bytes": 5 * 2**20,
                "cpu_s": None,
                "resource_note": "采样间隔 3 秒",
            },
            feedback_ids=[number],
            version=1,
        )
        feedback.save_assessment(self.home, RUN, data)
        with self.assertRaises(ValueError):
            feedback.save_assessment(self.home, RUN, dict(metrics={"tokens": float("nan")}, feedback_ids=[]))
        self.assertEqual(feedback.read_assessment(self.home, RUN), data)
        self.assertEqual(self.cli("report", "--run", OTHER), initial)
        output = self.cli("report", "--run", RUN, plain=True)
        for field in ("已验收", "部分记录", "1,536", "72.50%", "5.00 MiB", "CPU —", f"#{number}"):
            self.assertIn(field, output)
        self.assertTrue(output.rstrip().endswith("采样间隔 3 秒"))
        self.assertEqual(len(self.cli("log")), 1)

    @patch.dict(os.environ, TENON_FEEDBACK_HOME="local")
    def test_public_thread_across_channels_and_reopen(self):
        from tenon_runtime import Workspace

        server = self.enterContext(listener(self.home, 0, interactive=True))
        host, port = server.server_address
        thread = Thread(target=server.serve_forever, args=(0.01,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

        def panel(payload=None, *, suffix="", code=200, origin=None):
            conn = HTTPConnection(host, port, timeout=5)
            try:
                conn.request(
                    "GET" if payload is None else "POST",
                    "/api/me/feedback" + suffix,
                    None if payload is None else json.dumps(payload).encode(),
                    {"Content-Type": "application/json", "Origin": origin or f"http://{host}:{port}"},
                )
                response = conn.getresponse()
                raw = response.read()
                self.assertEqual(response.status, code, raw)
                if code == 200:
                    self.assertEqual(response.getheader("Cache-Control"), "no-store")
                    return json.loads(raw)
            finally:
                conn.close()

        n = panel(dict(title="核验", detail="提交"))["id"]
        created = self.cli("issue", str(n))
        revision = created["revision"]
        self.assertEqual(created["updates"][0]["channel"], "panel")
        reply = dict(id=n, revision=revision, message="用户回复", quote=revision)
        panel(reply, origin="http://localhost:8888", code=403)
        panel(dict(reply, channel="model", verified_actor="false"), code=400)
        panel(reply)
        panel(reply, code=400)
        self.cli("set", str(n), "--note", "仅内部可见")
        current = panel(suffix=f"/{n}")
        self.assertNotIn("仅内部可见", str(current))
        Workspace.open(self.home).call(
            "feedback.write",
            id=n,
            revision=current["revision"],
            message="公开补充",
            links=["commit:abc", "entity:T01"],
            status="in_progress",
        )
        feedback.collaborate(
            self.home,
            dict(id=n, revision=self.cli("issue", str(n))["revision"], status="closed", message="完成"),
            channel="model",
            verified_actor="host-agent",
        )
        closed = panel(suffix=f"/{n}")
        self.assertEqual(closed["status"], "closed")
        self.assertEqual(closed["updates"][0]["identity"], "verified")
        self.assertEqual(closed["updates"][1]["channel"], "workspace")
        self.assertIn("公开补充", str(closed))
        self.assertNotIn("仅内部可见", str(closed))
        panel(dict(id=n, revision=closed["revision"], status="unread", message="复现"))
        reopened = self.cli("issue", str(n))
        self.assertEqual(reopened["status"], "unread")
        self.assertEqual(reopened["updates"][0]["channel"], "panel")
        self.assertEqual(reopened["links"], ["commit:abc", "entity:T01"])

    def test_settings_access_is_read_only_and_interactive(self):
        number = self.report()["id"]
        route = "/api/me/feedback"
        for interactive in (True, False):
            with listener(self.home, 0, interactive=interactive) as server:
                host, port = server.server_address
                thread = Thread(target=server.serve_forever, args=(0.01,), daemon=True)
                thread.start()
                try:
                    for suffix in ("", f"/{number}", "?workspace=other", f"/{number}/0.png"):
                        conn = HTTPConnection(host, port, timeout=5)
                        conn.request("GET", route + suffix, headers={"Origin": f"http://{host}:{port}"})
                        response = conn.getresponse()
                        if interactive and suffix in ("", f"/{number}"):
                            self.assertEqual(response.status, 200)
                            self.assertEqual(response.getheader("Cache-Control"), "no-store")
                            payload = json.loads(response.read())
                            self.assertNotIn("fingerprint", str(payload))
                            self.assertEqual((payload if suffix else payload[0])["status"], "unread")
                        else:
                            self.assertEqual(response.status, 404)
                        conn.close()
                finally:
                    server.shutdown()
                    thread.join()
        self.assertEqual(self.cli("show", str(number))["status"], "unread")

    def test_no_panel_endpoint(self):
        self.report()
        with listener(self.home, 0, interactive=True) as server:
            host, port = server.server_address
            thread = Thread(target=server.serve_forever, args=(0.01,), daemon=True)
            thread.start()
            try:
                for method, path in [
                    ("GET", "/api/feedback"),
                    ("POST", "/api/feedback"),
                    ("GET", "/feedback/history.sqlite3"),
                ]:
                    conn = HTTPConnection(host, port, timeout=5)
                    conn.request(method, path, headers={"Origin": f"http://{host}:{port}"})
                    self.assertEqual(conn.getresponse().status, 404)
                    conn.close()
            finally:
                server.shutdown()
                thread.join()
