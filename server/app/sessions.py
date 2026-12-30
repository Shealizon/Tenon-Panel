"""Opaque, revocable single-browser sessions. No browser secret in the database."""
from __future__ import annotations

from collections import deque
from contextlib import contextmanager
import hashlib
import ipaddress
import math
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time

from argon2 import PasswordHasher, extract_parameters
from argon2.exceptions import VerifyMismatchError
from argon2.low_level import Type

SESSION = "__Host-tenon-cloud"
DAY = 86400
LONG = 7 * DAY
SHORT = 12 * 3600
IDLE = 2 * 3600
SID = re.compile(r"^[A-Za-z0-9_-]{43}$")


def digest(value: str) -> str:
    return hashlib.sha256(value.encode("ascii")).hexdigest()


class Account:
    """Read the existing verifier. Never accept credentials from command-line flags."""

    def __init__(self, path: Path):
        self.name, self._verifier = path.read_text(encoding="ascii").split()
        params = extract_parameters(self._verifier)
        if (not re.fullmatch(r"[a-zA-Z0-9_.-]{1,60}", self.name)
                or params.type is not Type.ID or params.version != 19
                or not 19456 <= params.memory_cost <= 131072
                or not 2 <= params.time_cost <= 8 or not 1 <= params.parallelism <= 8):
            raise ValueError("Unsupported account settings")
        self.binding = digest(self.name + "\n" + self._verifier)
        self._hasher = PasswordHasher()
        self._slots = threading.BoundedSemaphore(2)

    def check(self, user: str, password: str) -> bool | None:
        if not self._slots.acquire(blocking=False):
            return None
        try:
            named = secrets.compare_digest(self.name.encode(), user.strip().encode())
            try:
                matched = self._hasher.verify(self._verifier, password)
            except VerifyMismatchError:
                matched = False
            return named and matched
        finally:
            self._slots.release()


class Limited:
    """Thread-safe sliding windows for one supervised process. Limit pre-auth work."""

    def __init__(self, clock=time.monotonic):
        self.clock = clock
        self.lock = threading.Lock()
        self._recent = deque()

    def admit(self, addr):
        try:
            ip = ipaddress.ip_address(addr)
            prefix = str(ip) if ip.version == 4 else str(ipaddress.ip_network((ip, 64), strict=False))
        except ValueError:
            prefix = "local"
        with self.lock:
            now = self.clock()
            while self._recent and self._recent[0][0] <= now - 60:
                self._recent.popleft()
            here = [v[0] for v in self._recent if v[1] == prefix]
            if len(here) >= 6 or len(self._recent) >= 90:
                oldest = here[0] if len(here) >= 6 else self._recent[0][0]
                return None, max(1, math.ceil(oldest + 60 - now))
            ticket = (now, prefix, object())
            self._recent.append(ticket)
            return ticket, 0

    def release(self, ticket):
        with self.lock:
            try:
                self._recent.remove(ticket)
            except ValueError:
                pass


class Sessions:
    """Bound to a single account verifier. Replacing that verifier invalidates old sessions."""

    def __init__(self, path: Path, binding: str, clock=time.time):
        self.path, self.binding, self.clock = path, binding, clock
        with self._db() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS sessions (
                key TEXT PRIMARY KEY, account TEXT NOT NULL, created INTEGER NOT NULL,
                touched INTEGER NOT NULL, expires INTEGER NOT NULL, persistent INTEGER NOT NULL)""")
            self._prune(db, int(self.clock()))

    @contextmanager
    def _db(self):
        db = sqlite3.connect(self.path, timeout=2)
        try:
            with db:
                yield db
        finally:
            db.close()

    def _prune(self, db, now):
        db.execute("DELETE FROM sessions WHERE account<>? OR expires<=? OR (persistent=0 AND touched<=?)",
                   (self.binding, now, now - IDLE))

    def issue(self, previous, remember):
        now = int(self.clock())
        raw = secrets.token_urlsafe(32)
        with self._db() as db:
            self._prune(db, now)
            if previous and SID.fullmatch(previous):
                db.execute("DELETE FROM sessions WHERE key=?", (digest(previous),))
            db.execute("INSERT INTO sessions VALUES(?,?,?,?,?,?)",
                       (digest(raw), self.binding, now, now, now + (LONG if remember else SHORT), int(remember)))
            db.execute("""DELETE FROM sessions WHERE key IN
                       (SELECT key FROM sessions ORDER BY touched DESC, rowid DESC LIMIT -1 OFFSET 64)""")
        return raw

    def valid(self, raw):
        if not raw or not SID.fullmatch(raw):
            return False
        key, now = digest(raw), int(self.clock())
        with self._db() as db:
            row = db.execute("SELECT created,touched,expires,persistent FROM sessions WHERE key=? AND account=?",
                             (key, self.binding)).fetchone()
            if row is None:
                return False
            created, touched, expires, remember = row
            if now >= expires or created > now + 60 or (not remember and now - touched >= IDLE):
                db.execute("DELETE FROM sessions WHERE key=?", (key,))
                return False
            if now - touched >= 60:
                db.execute("UPDATE sessions SET touched=? WHERE key=? AND touched=?", (now, key, touched))
        return True

    def revoke(self, raw):
        if raw and SID.fullmatch(raw):
            with self._db() as db:
                db.execute("DELETE FROM sessions WHERE key=?", (digest(raw),))
