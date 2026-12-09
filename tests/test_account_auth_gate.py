"""Phase 0-1: the account portal never serves an anonymous caller.

``_user_id`` keeps its first-user fallback for the legacy domain routes so the
single-user local build keeps working, but the account routes must never ride
it: on a hosted deployment that fallback would hand user #1's account, API
keys, orders and checkout to any visitor. This module drives the real
``Handler``: every ``/api/account/*`` route without a cookie is 401, with a
session it is a sensible 2xx/4xx -- never 500, and the 401/200 responses carry
``Cache-Control: private, no-store``.
"""
from __future__ import annotations

import json
import threading
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer

import pytest

from app import web
from app.auth import service as auth
from app.storage.database import Database

# One route per account surface, GET/POST/PUT. The backup route is admin-only
# but must still 401 an anonymous caller before its admin check, not 403/404.
ANONYMOUS_ROUTES: list[tuple[str, str, dict | None]] = [
    ("GET", "/api/account/portal", None),
    ("GET", "/api/account/ledger", None),
    ("GET", "/api/account/usage", None),
    ("GET", "/api/account/marketplace", None),
    ("GET", "/api/account/backup", None),
    ("POST", "/api/account/checkout", {"target": "topup", "amount_usdt": 5}),
    ("POST", "/api/account/api-keys", {"name": "Key"}),
    ("POST", "/api/account/api-keys/1/revoke", None),
    ("POST", "/api/account/marketplace/pack/install", None),
    ("POST", "/api/account/orders", {"title": "Medical Book"}),
    ("POST", "/api/account/business-requests",
     {"request_type": "enterprise", "contact_name": "Test", "email": "team@example.com"}),
    ("PUT", "/api/account", {"display_name": "Anon"}),
]


@pytest.fixture
def live(tmp_path, monkeypatch, isolated_db):
    """The real handler on an ephemeral port, on the autouse sandbox database.

    ``isolated_db`` (tests/conftest.py) has already rebound ``app.web.db`` and
    ``app.account.service.db`` to the same fresh database, so the session
    table and the account tables agree.
    """
    database = isolated_db
    monkeypatch.setattr(web, "JOBS", {})
    monkeypatch.setattr(web, "CONVERTS", {})
    monkeypatch.setattr(web, "JOB_META_DIR", tmp_path / "jobs")
    monkeypatch.setattr(web, "UPLOAD_DIR", tmp_path / "uploads")
    monkeypatch.setattr(web, "WEB_OUTPUT_DIR", tmp_path / "output")
    monkeypatch.setattr(web, "COVERS_DIR", tmp_path / "covers")
    monkeypatch.setattr(web, "_run_job", lambda job, **kwargs: None)
    server = ThreadingHTTPServer(("127.0.0.1", 0), web.Handler)
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        yield database, server
    finally:
        server.shutdown()
        server.server_close()
        worker.join(timeout=5)


def _user(database: Database, email: str) -> tuple[int, str]:
    auth.signup(database, email, "Sup3r-secret-pass", email.split("@")[0])
    user, token = auth.login(database, email, "Sup3r-secret-pass")
    return int(user["id"]), token


def _call(server: ThreadingHTTPServer, method: str, path: str, *, token: str = "", body: dict | None = None):
    """One raw request; returns (status, json-payload, headers).

    With a session cookie the double-submit CSRF pair rides along, exactly as
    the browser would send it back from the cookie a GET minted.
    """
    connection = HTTPConnection(*server.server_address)
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Cookie"] = f"{web.SESSION_COOKIE}={token}; {web.CSRF_COOKIE}=tok123456789012345678"
        headers["X-CSRF-Token"] = "tok123456789012345678"
    payload = json.dumps(body).encode("utf-8") if body is not None else None
    connection.request(method, path, payload, headers)
    response = connection.getresponse()
    raw = response.read()
    result = (response.status, json.loads(raw or b"{}"), dict(response.getheaders()))
    connection.close()
    return result


@pytest.mark.parametrize("method,path,body", ANONYMOUS_ROUTES)
def test_account_routes_reject_anonymous_callers(live, method, path, body):
    database, server = live
    # User #1 exists, so the legacy fallback WOULD have an owner to serve.
    # The account gate must still refuse: no session, no account data.
    _user(database, "first@example.com")

    status, payload, _headers = _call(server, method, path, body=body)
    assert status == 401, payload
    assert payload["error"]


def test_account_401_is_not_cacheable(live):
    database, server = live
    _user(database, "first@example.com")

    status, _payload, headers = _call(server, "GET", "/api/account/portal")
    assert status == 401
    assert headers.get("Cache-Control") == "private, no-store"


def test_garbage_session_cookie_is_unauthorised(live):
    database, server = live
    _user(database, "first@example.com")

    status, payload, _headers = _call(server, "GET", "/api/account/portal", token="not-a-real-token")
    assert status == 401, payload
    assert payload["error"]


def test_account_routes_answer_with_a_session(live):
    database, server = live
    _, token = _user(database, "owner@example.com")

    status, payload, headers = _call(server, "GET", "/api/account/portal", token=token)
    assert status == 200, payload
    assert payload["overview"]["account"]["plan"] == "free"
    assert "capabilities" in payload
    assert headers.get("Cache-Control") == "private, no-store"

    status, payload, _headers = _call(server, "GET", "/api/account/ledger", token=token)
    assert status == 200, payload

    status, payload, _headers = _call(server, "GET", "/api/account/usage", token=token)
    assert status == 200 and payload["has_data"] is False

    status, payload, _headers = _call(server, "GET", "/api/account/marketplace", token=token)
    assert status == 200 and isinstance(payload, list)

    status, payload, _headers = _call(
        server, "POST", "/api/account/api-keys", token=token, body={"name": "CLI"})
    assert status == 201, payload
    assert payload["token"].startswith("jbt_live_")
    key_id = payload["id"]

    status, payload, _headers = _call(
        server, "POST", f"/api/account/api-keys/{key_id}/revoke", token=token)
    assert status == 200 and payload["ok"] is True

    status, payload, _headers = _call(
        server, "PUT", "/api/account", token=token,
        body={"display_name": "Owner", "organization": "Acme", "locale": "fa"})
    assert status == 200 and payload["display_name"] == "Owner"

    status, payload, _headers = _call(
        server, "POST", "/api/account/orders", token=token,
        body={"title": "Medical Book", "word_count": 5000})
    assert status == 201 and payload["status"] == "submitted"

    status, payload, _headers = _call(
        server, "POST", "/api/account/business-requests", token=token,
        body={"request_type": "enterprise", "contact_name": "Test", "email": "team@example.com"})
    assert status == 201 and payload["status"] == "new"

    status, payload, _headers = _call(
        server, "POST", "/api/account/checkout", token=token,
        body={"target": "topup", "amount_usdt": 5})
    # Phase 3: the route is reachable and authenticated; with billing.crypto
    # disabled in config (the default) it honestly refuses with 403.
    assert status == 403 and "فعال نشده" in payload["error"]


def test_session_scoped_routes_use_the_callers_account(live, monkeypatch):
    """A key minted by user A never shows in user B's portal."""
    from app.account import service as account_service

    database, server = live
    # The isolation fixture binds web.db but not the account singleton; the
    # gate test needs both on the same database to prove scoping, not absence.
    monkeypatch.setattr(account_service, "db", database)
    _, owner_token = _user(database, "owner@example.com")
    _, other_token = _user(database, "other@example.com")

    status, payload, _headers = _call(
        server, "POST", "/api/account/api-keys", token=owner_token, body={"name": "Owner key"})
    assert status == 201

    status, payload, _headers = _call(server, "GET", "/api/account/portal", token=other_token)
    assert status == 200
    assert payload["api_keys"] == []

    status, payload, _headers = _call(server, "GET", "/api/account/portal", token=owner_token)
    assert status == 200
    assert [item["name"] for item in payload["api_keys"]] == ["Owner key"]
