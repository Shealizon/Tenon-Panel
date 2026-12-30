"""Local settings are shared, separately revisioned and independent of Pilot."""
from contextlib import ExitStack
from http.client import HTTPConnection
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import patch

from tenon import host_resources
from tenon_panel import setup_service, server


@unittest.skipIf(os.name == "nt", "Mac file locks")
class HostLimits(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.root = Path(stack.enter_context(TemporaryDirectory())).resolve()
        stack.enter_context(patch.object(host_resources, "_root", return_value=self.root / "locks"))
        stack.enter_context(patch.object(host_resources, "ENABLED", True))
        stack.enter_context(patch.object(setup_service, "core_ready", return_value="0.23.1"))
        self.home = self.root / "test"
        self.home.mkdir()
        self.pref = self.home / "preferences.json"
        self.pref.write_text('{"max_agents":3,"lean_slots":1,"max_turns":50,"preset":"balanced"}')
        self.initial = self.pref.read_bytes()
        self.server = stack.enter_context(server.listener(self.home, 0, interactive=True))
        self.server.setup = setup_service.Setup(self.home)
        thread = Thread(target=self.server.serve_forever, args=(.01,), daemon=True)
        thread.start()
        stack.callback(thread.join)
        stack.callback(self.server.shutdown)

    def call(self, settings=None, expected=200, origin=None, headers=None):
        host, port = self.server.server_address
        conn = HTTPConnection(host, port, timeout=4)
        data = {"action": "host_resources"}
        if settings is not None:
            data = {"action": "save_host_resources", "settings": settings}
        try:
            conn.request("POST", "/api/setup", json.dumps(data),
                         {"Content-Type": "application/json",
                          "Origin": origin or f"http://{host}:{port}", **(headers or {})})
            response = conn.getresponse()
            raw = response.read()
            self.assertEqual(response.status, expected)
            self.assertEqual(self.pref.read_bytes(), self.initial)
            return json.loads(raw)
        finally:
            conn.close()

    def test_http(self):
        state = self.call()
        self.assertEqual(state["revision"], "initial")
        change = dict(lean=1, model=2, revision=state["revision"])
        saved = self.call(change)
        self.assertNotEqual(saved["revision"], state["revision"])
        self.assertEqual((saved["lean"], saved["model"]), (1, 2))
        self.call(change, 400)
        self.assertEqual(saved["revision"], self.call()["revision"])
        self.assertFalse((self.home / "runs").exists())

    def test_extended_limit_is_host_only(self):
        state = self.call()
        self.assertEqual(state["model_max"], 16)
        change = dict(lean=0, model=16, revision=state["revision"])
        saved = self.call(change)
        self.assertEqual(self.call()["model"], 16)
        for delta in [dict(lean=9), dict(model=17), dict(model=False)]:
            self.call({**change, "revision": saved["revision"], **delta}, 400)
        self.assertEqual(self.call()["model"], 16)
        self.call(change, 400)

    def test_origin_and_preview(self):
        new = dict(lean=1, model=1, revision="initial")
        self.call(new, 403, origin="https://invalid.test")
        self.call(new, 403, headers={"X-Tenon-Practice": "1"})
        self.server.setup.preview = True
        self.call(new, 400)
        self.server.setup.preview = False
        self.assertEqual(self.call()["revision"], "initial")

    def test_invalid_data(self):
        for value in (False, {}, {"lean":1}, dict(host="unknown", lean=1,model=2,revision="initial")):
            self.call(value, 400)
        self.assertEqual(self.call()["revision"], "initial")
