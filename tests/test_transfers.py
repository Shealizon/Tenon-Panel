"""Import confirmation is bound to one local, authenticated upload."""

import io
import os
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch

from tenon_panel.transfers import Transfers
from tenon_runtime import commission, transfer
from tenon_runtime.state import RunError, run_ids
from tenon_runtime.workspace import ActionConflict


class TransfersTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name).resolve()
        for p in (
            patch.dict(os.environ, {"XDG_STATE_HOME": str(root / "state")}),
            patch("tenon_runtime.runtime.launch", side_effect=AssertionError("unexpected launch")),
        ):
            p.start()
            self.addCleanup(p.stop)
        source = root / "source"
        run = commission.create(source, dict(problem="True", title="Sample"))["id"]
        self.data = transfer.package(source, run)
        self.share = transfer.package(source, run, parts=["request"])
        self.home = root / "target"
        self.queue = Transfers(self.home, transfer)
        self.addCleanup(lambda: self.queue._expire(self.queue.status.get("job")))

    def poll(self, job):
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            state = self.queue.dispatch({"job": job})
            if not state["running"]:
                return state
            time.sleep(0.01)
        self.fail("import timed out")

    def upload(self, data, **options):
        result = self.queue.dispatch(dict(package=io.BytesIO(data), size=len(data), **options))
        return self.poll(result["job"])

    def test_check_and_explicit_confirmation_do_not_duplicate(self):
        state = self.upload(self.data, inspect=True)
        self.assertTrue(state["confirm"])
        self.assertEqual(state["source_title"], "Sample")
        self.assertFalse(list(run_ids(self.home)))
        job = state["job"]
        payload = self.queue.pending[0]
        for extra in (
            dict(title="bad\n"),
            dict(collection="wrong"),
            dict(expected="0" * 64),
            dict(confirm=1),
        ):
            with self.assertRaises(RunError):
                self.queue.dispatch({"job": job, "confirm": True, **extra})
        submit = dict(job=job, confirm=True, title="Chosen")
        start = self.queue.dispatch(submit)
        self.assertNotEqual(start["job"], job)
        self.assertEqual(self.queue.dispatch(submit)["job"], start["job"])
        result = self.poll(job)
        self.assertTrue(payload.closed)
        self.assertEqual(result, self.poll(start["job"]))
        self.assertEqual(result, self.queue.dispatch(submit))
        self.assertEqual(result["title"], "Chosen")
        self.assertEqual(list(run_ids(self.home)), [result["id"]])

    def test_cancel_timeout_and_replacement_discard_only_the_right_file(self):
        first = self.upload(self.data, inspect=True)["job"]
        old = self.queue.pending[0]
        next_job = self.upload(self.data, inspect=True)["job"]
        new = self.queue.pending[0]
        self.assertTrue(old.closed)
        self.queue._expire(first)
        with self.assertRaises(ActionConflict):
            self.queue.dispatch(dict(job=first, confirm=True))
        self.assertFalse(new.closed)
        self.queue.dispatch(dict(job=next_job, confirm=False))
        self.assertTrue(new.closed)
        last = self.upload(self.data, inspect=True)["job"]
        pending = self.queue.pending[0]
        self.queue._expire(last)
        self.assertTrue(pending.closed)
        with self.assertRaises(ActionConflict):
            self.queue.dispatch(dict(job=last, confirm=True))
        self.assertFalse(list(run_ids(self.home)))

    def test_share_or_failed_check_cannot_be_confirmed(self):
        for options in (dict(readonly=True), dict(inspect=True, readonly=True)):
            result = self.upload(self.share, **options)
            self.assertEqual(result["shared"], ["request"])
            self.assertNotIn("source_title", result)
            with self.assertRaises(ActionConflict):
                self.queue.dispatch(dict(job=result["job"], confirm=True))
        for opts in (dict(readonly=True), dict(inspect=True, expected="0" * 64)):
            self.assertIn("error", self.upload(self.data, **opts))
        self.assertIsNone(self.queue.pending)
        self.assertFalse(list(run_ids(self.home)))
