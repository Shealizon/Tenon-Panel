"""Synthetic, project-free feedback upload contract."""

import base64
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import random
import struct
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import patch
import zlib

from tenon_panel.server import listener
from tenon_runtime import feedback


def image():
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    random_bytes = random.Random(29).randbytes
    header = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">2I5B", 800, 620, 8, 2, 0, 0, 0))
    payload = b"".join(b"\0" + random_bytes(2400) for _ in range(620))
    rest = chunk(b"IDAT", zlib.compress(payload)) + chunk(b"IEND", b"")
    return base64.b64encode(header + chunk(b"tEXt", b"private\0not included") + rest).decode(), header + rest


class UploadTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, TENON_FEEDBACK_HOME="local"))
        self.root = Path(self.enterContext(TemporaryDirectory())).resolve()
        self.server = self.listen("first")
        self.new = dict(request_id="fixture-1", title="Test", detail="Description")

    def listen(self, name, interactive=True):
        home = self.root / name
        home.mkdir()
        server = self.enterContext(listener(home, 0, interactive=interactive))
        thread = Thread(target=server.serve_forever, args=(0.01,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        return server

    def request(self, payload=None, *, route="", server=None, code=200, **headers):
        host, port = (server or self.server).server_address
        conn = HTTPConnection(host, port, timeout=5)
        try:
            conn.request(
                "GET" if payload is None else "POST",
                "/api/me/feedback" + route,
                None if payload is None else json.dumps(payload).encode(),
                {"Origin": f"http://{host}:{port}", "Content-Type": "application/json", **headers},
            )
            response = conn.getresponse()
            raw = response.read()
            self.assertEqual(response.status, code, raw[:80])
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
            if code == 200:
                return raw if route.endswith(".png") else json.loads(raw)
        finally:
            conn.close()

    def test_large_image_consent_isolation_and_retry(self):
        png, clean = image()
        self.assertGreater(len(clean), 1.41 * 1024 * 1024)
        self.assertLess(len(clean), 4 * 1024 * 1024)
        other = self.listen("second")
        payload = dict(request_id=self.new["request_id"], png=png)
        ticket = self.request(payload, route="/attachments")
        self.assertEqual(set(ticket), {"attachment"})
        self.assertEqual(self.request(), [])
        self.assertFalse((self.server.home / "feedback/images").exists())
        body = dict(self.new, **ticket)
        self.request(body, server=other, code=400)
        self.request(dict(body, request_id="not-the-owner"), code=400)
        self.request(body, code=403, **{"X-Tenon-Practice": "1"})
        first = self.request(body)
        self.request(body, code=400)
        self.assertEqual(self.request(route=f"/{first['id']}/0.png"), clean)
        self.assertEqual(self.request(route=f"/{first['id']}")["images"], 1)
        again = self.request(payload, route="/attachments")
        self.assertNotEqual(ticket, again)
        self.assertEqual(self.request(dict(self.new, **again)), first)
        self.assertEqual(len(self.request()), 1)
        self.assertEqual(self.request(server=other), [])
        self.assertFalse((self.server.home / "pilot").exists())

    def test_expired_and_invalid_uploads_create_no_issue(self):
        route = "/attachments"
        for bad in ("/tmp/not-allowed.png", "a" * 64, "iVBORw0KGgo=", None):
            self.request(dict(request_id="fixture-1", png=bad), route=route, code=400)
        self.request(self.new, route=route, code=403, Origin="https://other.invalid")
        self.request(self.new, route=route, code=403, **{"X-Tenon-Practice": "1"})
        self.request(dict(self.new, image_files=["/tmp/private.png"]), code=400)
        self.request(dict(self.new, attachment="0" * 64), code=400)
        self.request(dict(self.new, images=["0" * 64]), code=400)
        self.request(dict(self.new, attachment=None), code=400)
        self.request(self.new, code=413, **{"Content-Length": str(512 * 1024 + 1)})
        self.request(self.new, route=route, code=413, **{"Content-Length": str(6 * 1024 * 1024 + 1)})
        png, _ = image()
        payload = dict(request_id="fixture-1", png=png)
        self.request(dict(payload, png="A" * (5600000)), route=route, code=400)
        with patch("tenon_panel.feedback_uploads.monotonic", return_value=0):
            token = self.request(payload, route=route)
        with patch("tenon_panel.feedback_uploads.monotonic", return_value=301):
            self.request(dict(self.new, **token), code=400)
        self.assertEqual(feedback.inbox(self.server.home), [])
        self.assertFalse((self.server.home / "feedback/images").exists())
