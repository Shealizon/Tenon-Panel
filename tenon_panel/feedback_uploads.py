"""Short-lived, local feedback attachments. Only explicit submissions reach disk."""

import re
import secrets
from threading import Lock
from time import monotonic

from tenon_runtime import feedback
from tenon_runtime.state import RunError


class FeedbackUploads:
    """One bounded pool per interactive workspace, never shared by listeners."""

    def __init__(self, home):
        self.home = home
        self._pending = {}
        self._lock = Lock()

    def _expire(self):
        now = monotonic()
        for key, (until, _, _) in list(self._pending.items()):
            if until <= now:
                del self._pending[key]

    def stage(self, data):
        nonce = data.get("request_id")
        if (
            set(data) != {"request_id", "png"}
            or not isinstance(nonce, str)
            or not re.fullmatch("[A-Za-z0-9_-]{8,128}", nonce)
        ):
            raise RunError("截图请求无效")
        image = feedback.PanelImage(data["png"])
        token = secrets.token_urlsafe(24)
        with self._lock:
            self._expire()
            # Identical retries keep a single buffer. Discard the oldest item
            # before exceeding the per-listener limit of 8 x 4 MiB.
            for key, (_, owner, prior) in list(self._pending.items()):
                if owner == nonce and prior.digest == image.digest:
                    del self._pending[key]
            if len(self._pending) >= 8:
                del self._pending[next(iter(self._pending))]
            self._pending[token] = (monotonic() + 300, nonce, image)
        return {"attachment": token}

    def submit(self, data):
        token = data.pop("attachment")
        with self._lock:
            self._expire()
            pending = self._pending.get(token) if isinstance(token, str) else None
            if not pending or pending[1] != data.get("request_id"):
                raise RunError("截图已过期或与反馈不匹配，请重新提交")
            # A successful submit consumes the ticket. A lost response can
            # safely restage the same PNG with the same form request ID.
            del self._pending[token]
        return feedback.collaborate(self.home, data, channel="panel", attachment=pending[2])
