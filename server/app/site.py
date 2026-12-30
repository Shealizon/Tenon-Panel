"""Only login, revocation, the private auth check and the two HTML entry points.
Caddy streams all other authenticated page resources and APIs directly to Tenon.
"""
from __future__ import annotations

from http.client import HTTPConnection, HTTPException
from pathlib import Path
from urllib.parse import urlsplit
import json
import logging
import sqlite3

from flask import Flask, Response, jsonify, render_template, request, send_from_directory

from .sessions import Account, Sessions, Limited, SESSION, LONG

STATIC = Path(__file__).resolve().parent / "static"
PUBLIC = {"sign.css", "sign.js", "init.js", "mark.svg"}
MEMBER = {"account.js", "account.css"}
STRICT = ("default-src 'none'; base-uri 'none'; script-src 'self'; style-src 'self'; "
          "img-src 'self'; form-action 'self'; connect-src 'self'; frame-ancestors 'none'; object-src 'none'")
LOG = logging.getLogger("access")


def create(account_file: Path, storage: Path, *, origin: str,
           panel=("127.0.0.1", 7450)):
    app = Flask(__name__, static_folder=None)
    app.config.update(MAX_CONTENT_LENGTH=4096, TRUSTED_HOSTS=[urlsplit(origin).hostname])
    app.url_map.merge_slashes = False
    account = Account(account_file)
    sessions = Sessions(storage, account.binding)
    attempts = Limited()

    def current():
        values = request.cookies.getlist(SESSION)
        return values[0] if len(values) == 1 else None

    def denied():
        return Response('{"status":"signed_out"}', 401, {"X-Tenon-Session": "required"},
                        content_type="application/json")

    def problem(code, status, wait=0):
        r = jsonify(error=code, retry=wait)
        r.status_code = status
        if wait:
            r.headers["Retry-After"] = str(wait)
        return r

    @app.before_request
    def origin_policy():
        incoming = request.headers.get("Origin")
        relationship = request.headers.get("Sec-Fetch-Site")
        if incoming is not None and incoming != origin:
            return problem("origin", 403)
        if request.method not in ("GET", "HEAD", "POST"):
            return problem("method", 405)
        if request.method == "POST":
            if (incoming != origin or relationship not in (None, "same-origin")
                    or request.headers.get("X-Tenon-Access") != "1"):
                return problem("origin", 403)
            if request.mimetype != "application/json":
                return problem("format", 415)
            if request.query_string or request.content_length is None or request.content_length > 4096:
                return problem("size", 413)

    @app.after_request
    def policy(response):
        h = response.headers
        h.setdefault("Content-Security-Policy", STRICT)
        h["X-Frame-Options"] = "DENY"
        h["X-Content-Type-Options"] = "nosniff"
        h["Referrer-Policy"] = "no-referrer"
        h["Cross-Origin-Resource-Policy"] = "same-origin"
        h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        h.setdefault("Cache-Control", "private, no-store")
        return response

    @app.errorhandler(sqlite3.Error)
    def db_error(_exc):
        LOG.error("Session storage temporarily unavailable")
        return problem("busy", 503, 3)

    @app.get("/_tenon_internal/check")
    def check():
        # Only reachable by the gateway's private forward_auth subrequest.
        return Response(status=204) if sessions.valid(current()) else denied()

    @app.get("/_access/status")
    def status():
        if request.headers.get("Sec-Fetch-Site") not in (None, "same-origin", "none"):
            return problem("origin", 403)
        return jsonify(authenticated=True) if sessions.valid(current()) else denied()

    @app.post("/_access/login")
    def login():
        try:
            data = json.loads(request.get_data(cache=False).decode("utf8"))
            if type(data) is not dict or set(data) != {"username", "password", "remember"}:
                raise ValueError
            for field, limit in (("username", 128), ("password", 1024)):
                value = data[field]
                if type(value) is not str or not 1 <= len(value.encode()) <= limit:
                    raise ValueError
            if type(data["remember"]) is not bool:
                raise ValueError
        except (ValueError, RecursionError):
            return problem("fields", 400)
        ticket, retry = attempts.admit(request.headers.get("X-Tenon-Client-IP", ""))
        if retry:
            return problem("rate", 429, retry)
        ok = account.check(data["username"], data["password"])
        if ok is None:
            attempts.release(ticket)
            return problem("busy", 503, 2)
        if not ok:
            return problem("invalid", 401)
        attempts.release(ticket)
        raw = sessions.issue(current(), data["remember"])
        res = jsonify(authenticated=True)
        res.set_cookie(SESSION, raw, max_age=LONG if data["remember"] else None, path="/",
                       secure=True, httponly=True, samesite="Lax")
        return res

    @app.post("/_access/logout")
    def logout():
        sessions.revoke(current())
        res = jsonify(authenticated=False)
        res.delete_cookie(SESSION, path="/", secure=True, httponly=True, samesite="Lax")
        return res

    @app.get("/_access/assets/<name>")
    def assets(name):
        if name in MEMBER and not sessions.valid(current()):
            return denied()
        if name not in PUBLIC | MEMBER:
            return Response(status=404)
        resp = send_from_directory(STATIC, name, conditional=True, max_age=0)
        resp.headers["Cache-Control"] = "private, no-cache"
        return resp

    @app.get("/favicon.ico")
    def favicon():
        return assets("mark.svg")

    @app.get("/")
    @app.get("/index.html")
    @app.get("/start.html")
    @app.get("/login")
    def entry():
        if not sessions.valid(current()):
            return render_template("login.html")
        if request.path == "/login":
            return Response(status=303, headers={"Location": "/"})
        # Only fetch an allowlisted local HTML document. No Cookie, credentials,
        # external URL, forwarded headers, or user-controlled request path.
        path = "/start.html" if request.path == "/start.html" else "/"
        if request.query_string:
            if len(request.query_string) > 8192 or any(c < 33 or c > 126 for c in request.query_string):
                return problem("query", 400)
            path += "?" + request.query_string.decode("ascii")
        conn = HTTPConnection(*panel, timeout=8)
        try:
            conn.request("GET", path, headers={"Accept-Encoding": "identity", "Connection": "close"})
            res = conn.getresponse()
            if res.status != 200 or res.getheader("Content-Type", "").split(";")[0] != "text/html":
                return problem("panel", 502)
            content = res.read(1048577)
            if len(content) > 1048576 or b"</head>" not in content:
                return problem("panel", 502)
            links = (b'<link rel="stylesheet" href="/_access/assets/account.css">'
                     b'<script src="/_access/assets/account.js"></script>')
            result = Response(content.replace(b"</head>", links + b"</head>", 1),
                              content_type="text/html; charset=utf-8")
            result.headers["Content-Security-Policy"] = res.getheader("Content-Security-Policy") or STRICT
            return result
        except (OSError, HTTPException):
            return problem("panel", 502)
        finally:
            conn.close()

    return app
