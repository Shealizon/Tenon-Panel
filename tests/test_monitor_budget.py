"""Loopback budget reads and the opt-in Owner endpoint on throwaway journals."""

from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from io import BytesIO
import json
import os
from pathlib import Path
import socket
import tempfile
from threading import Thread
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from tenon.portable import user_id
from tenon_panel.launcher import Bootstrap
from tenon_panel.server import Monitor, _LocalEditor, listener
from tenon_runtime.roles import Roles
from tenon_runtime.state import Journal

if __package__:
    from .web_fixtures import file_alias
else:
    from web_fixtures import file_alias


class RejectedPostTests(unittest.TestCase):
    def reject(self, handler, status, receive):
        # Only headers have reached the buffered reader. The body arrives later.
        peer = Mock(spec=socket.socket)
        peer.makefile.return_value = BytesIO(
            b"POST /api/setup HTTP/1.1\r\nHost: 127.0.0.1:1234\r\nOrigin: null\r\n"
            b"Content-Type: application/json\r\nContent-Length: 2\r\n\r\n"
        )
        reply = bytearray()
        peer.sendall.side_effect = reply.extend

        def eof(direction):
            self.assertEqual(direction, socket.SHUT_WR)
            headers, body = reply.split(b"\r\n\r\n", 1)
            self.assertEqual(int(headers.split()[1]), status)
            self.assertIn(f"Content-Length: {len(body)}".encode(), headers)
            self.assertTrue(body)

        def late_body(size):
            peer.shutdown.assert_called_once_with(socket.SHUT_WR)
            return receive(size)

        peer.shutdown.side_effect = eof
        peer.recv.side_effect = late_body
        handler(peer, ("127.0.0.1", 1235), SimpleNamespace(server_port=1234))
        return peer

    def test_reply_precedes_late_body(self):
        for handler, status in ((_LocalEditor, 403), (Bootstrap, 403), (Monitor, 501)):
            with self.subTest(handler=handler):
                fragments = iter((b"{", b"}", b""))
                peer = self.reject(handler, status, lambda size: next(fragments))
                self.assertEqual(peer.recv.call_count, 3)

    def test_rejected_body_has_byte_and_total_time_limits(self):
        with patch("tenon_panel.local_http.time") as clock:
            clock.monotonic.side_effect = [0] * 16 + [1]
            peer = self.reject(_LocalEditor, 403, lambda size: b"x" * size)
            self.assertEqual(sum(call.args[0] for call in peer.recv.call_args_list), 64 * 1024)
            clock.monotonic.side_effect = (0, 0.01, 0.07, 0.11)
            peer = self.reject(_LocalEditor, 403, lambda size: b"x")
            self.assertEqual(peer.recv.call_count, 2)
            self.assertAlmostEqual(peer.settimeout.call_args.args[0], 0.03)


class MonitorBudgetTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.run = Journal.new(self.home)
        self.run.init(
            SimpleNamespace(goal="root"),
            self.home / "input",
            dict(max_turns=60, max_agents=4, plan="plan.json"),
        )
        self.path = "/api/runs/" + self.run.id

    def start(self, **options):
        server = listener(self.home, 0, **options)
        self.port = server.server_port
        self.addCleanup(server.server_close)
        thread = Thread(target=server.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        self.version = self.read()["budget"]["version"]

    def request(self, method, suffix="", **kwargs):
        connection = HTTPConnection("127.0.0.1", self.port, timeout=4)
        try:
            connection.request(method, self.path + suffix, **kwargs)
            response = connection.getresponse()
            body = response.read()
            if response.status == 501:
                return 501, None
            data = json.loads(body)
            if response.status != 200:
                self.assertIn("error", data)
            if method == "POST":
                self.assertEqual(response.getheader("Cache-Control"), "no-store")
            return response.status, data
        finally:
            connection.close()

    def read(self):
        status, data = self.request("GET")
        self.assertEqual(status, 200, data)
        return data

    def post(self, changes=None, *, suffix="/budget", body=None, **overrides):
        headers = {"Origin": f"http://127.0.0.1:{self.port}", "Content-Type": "application/json"}
        if body is None:
            body = json.dumps(dict(version=self.version, changes=changes)).encode()
        headers.update(overrides)
        return self.request("POST", suffix, body=body, headers={k: v for k, v in headers.items() if v})

    def test_reads_leave_old_journal_untouched_and_writes_are_opt_in(self):
        before = self.run.database.read_bytes()
        self.start()
        data = self.read()
        self.assertIs(data["budget_editable"], False)
        self.assertEqual(data["budget"]["max_turns"], 60)
        self.assertEqual(self.post(dict(max_tokens=123))[0], 501)
        self.start(edit_budget=True)
        self.assertIs(self.read()["budget_editable"], True)
        self.assertEqual(self.run.database.read_bytes(), before)

    def test_partial_update_clear_and_conflict_do_not_resume_or_overwrite(self):
        Roles(self.run)
        self.start(edit_budget=True)
        changes = dict(max_tokens=123456, max_responses=80, min_remaining_percent=15, max_turns=100)
        status, saved = self.post(
            changes, **{"Content-Type": "application/json; charset=UTF-8", "Sec-Fetch-Site": "same-origin"}
        )
        self.assertEqual(status, 200, saved)
        self.assertGreater(saved["version"], self.version)
        self.assertEqual({key: saved[key] for key in changes}, changes)
        self.assertEqual(self.post(dict(max_turns=200))[0], 409)
        project = self.read()
        self.assertEqual(project["budget"], saved)
        (event,) = [e["data"] for e in project["events"] if e["kind"] == "budget_changed"]
        self.assertEqual((event["actor"], event["role"], event["channel"]), ("local", "owner", "monitor"))
        self.version = saved["version"]
        status, cleared = self.post(dict(max_responses=None))
        self.assertEqual(status, 200, cleared)
        self.assertIsNone(cleared["max_responses"])
        self.assertEqual(cleared["max_turns"], 100)
        self.assertEqual(self.read()["state"], "paused")
        self.assertFalse(self.run.agents())

    def test_concurrent_editors_cannot_overwrite_each_other(self):
        self.start(edit_budget=True)
        with ThreadPoolExecutor(max_workers=3) as pool:
            for i in range(4):
                first = pool.submit(self.post, {"max_tokens": 500 + i})
                poll = pool.submit(self.read)
                second = pool.submit(self.post, {"max_tokens": 1000 + i})
                results = dict([first.result(), second.result()])
                self.assertEqual(set(results), {200, 409})
                self.assertEqual(self.read()["budget"], results[200])
                self.assertIn(poll.result()["budget"]["version"], (self.version, results[200]["version"]))
                self.version = results[200]["version"]

    def test_requires_same_origin_json_and_one_exact_endpoint(self):
        self.start(edit_budget=True)
        before = self.read()
        for options, code in [
            ({"Origin": None}, 403),
            ({"Origin": "null"}, 403),
            ({"Origin": "https://external.invalid"}, 403),
            ({"Origin": f"http://localhost:{self.port}"}, 403),
            ({"Host": "external.invalid", "Origin": "http://external.invalid"}, 403),
            ({"Sec-Fetch-Site": "cross-site"}, 403),
            ({"Content-Type": "text/plain"}, 415),
            ({"Transfer-Encoding": "chunked"}, 400),
            ({"body": b" " * 4097}, 413),
            ({"suffix": "/stop"}, 404),
            ({"suffix": "/budget?version=1"}, 404),
            ({"suffix": "/../budget"}, 404),
        ]:
            with self.subTest(options=options):
                self.assertEqual(self.post(dict(max_tokens=123), **options)[0], code)
        self.assertEqual(self.read(), before)

    def test_strict_schema_and_bad_limits_are_atomic(self):
        self.start(edit_budget=True)
        before = self.read()
        for changes in (
            None,
            [],
            {},
            {"max_turns": 10, "role": "owner"},
            {"max_tokens": True},
            {"max_responses": -1},
            {"min_remaining_percent": 101},
        ):
            with self.subTest(changes=changes):
                self.assertEqual(self.post(changes)[0], 400)
        for body in (
            b'{"changes":{"max_turns":12}}',
            b'{"version":true,"changes":{"max_turns":12}}',
            b'{"version":0,"changes":{"max_turns":10,"max_turns":11}}',
            b'{"version":0,"changes":{"max_turns":12},"actor":"local"}',
            b"\xff",
            b"{}[]",
        ):
            with self.subTest(body=body):
                self.assertEqual(self.post(body=body)[0], 400)
        self.assertEqual(self.read(), before)

    def test_rechecks_owner_and_state_on_every_save(self):
        Roles(self.run)
        self.start(edit_budget=True)
        self.assertTrue(self.read()["budget_editable"])
        uid = user_id()
        with self.run.connect(write=True) as db:
            db.execute("UPDATE role_actors SET owner_uid=? WHERE name='local'", (uid ^ 1,))
        self.assertEqual(self.post(dict(max_tokens=80))[0], 403)
        self.assertFalse(self.read()["budget_editable"])
        with self.run.connect(write=True) as db:
            db.execute("UPDATE role_actors SET owner_uid=? WHERE name='local'", (uid,))
        self.assertTrue(self.read()["budget_editable"])
        with self.run.connect(write=True) as db:
            db.execute("UPDATE run SET state='stopped'")
        self.assertFalse(self.read()["budget_editable"])
        self.assertEqual(self.post(dict(max_tokens=80))[0], 403)
        self.assertEqual(self.read()["budget"]["version"], self.version)

    def test_refuses_linked_database(self):
        self.start(edit_budget=True)
        path = self.run.database
        outside = path.rename(self.home / "outside.sqlite3")
        self.assertEqual(self.post(dict(max_tokens=80))[0], 404)
        file_alias(outside, path)
        if path.is_symlink():
            self.assertEqual(self.post(dict(max_tokens=80))[0], 404)
            path.unlink()
            os.link(outside, path)
        self.assertTrue(path.samefile(outside))
        self.assertEqual(path.stat().st_nlink, 2)
        self.assertEqual(self.post(dict(max_tokens=80))[0], 403)

    def test_busy_journal_cannot_disappear_or_accept_unconfirmed_edits(self):
        from unittest.mock import patch
        from tenon_runtime.monitor_data import SnapshotUnavailable

        self.start(interactive=True)
        with (
            patch("tenon_runtime.monitor_data._read", side_effect=SnapshotUnavailable("busy")),
            patch("tenon_runtime.workspace._read", side_effect=SnapshotUnavailable("busy")),
        ):
            self.assertEqual(self.request("GET")[0], 503)
            self.assertEqual(self.post(dict(max_tokens=80))[0], 503)
            self.assertEqual(self.post(dict(mode="economy"), suffix="/mode")[0], 503)
            self.assertEqual(self.post(suffix="/action", body=b'{"action":"resume"}')[0], 503)
        self.assertEqual(self.read()["budget"]["version"], self.version)

    def test_broken_meter_does_not_hide_project_or_reset_spending(self):
        self.start(edit_budget=True)
        with self.run.connect(write=True) as db:
            db.execute("UPDATE run SET config=?", (json.dumps({"meter": {}}),))
        data = self.read()
        self.assertIsNone(data["budget"])
        self.assertFalse(data["budget_editable"])
        self.assertEqual(data["goal"], "root")
        self.assertEqual(self.post(dict(max_tokens=80))[0], 503)
        self.assertEqual(self.run.info()["config"], {"meter": {}})
