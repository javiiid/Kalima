"""Phase 0-2: the resend-verification flow for unverified addresses.

Signup mints an address nobody has proven. This flow sends a code to the
session's current address and flips ``users.email_verified`` when the user
echoes it back. Resending replaces the previous code; a code for a different
address proves nothing.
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

_CODES: dict[str, str] = {}


@pytest.fixture
def live(tmp_path, monkeypatch):
    database = Database(tmp_path / "verify.db")
    monkeypatch.setattr(web, "db", database)
    monkeypatch.setattr(web, "JOBS", {})
    monkeypatch.setattr(web, "JOB_META_DIR", tmp_path / "jobs")
    monkeypatch.setattr(web, "UPLOAD_DIR", tmp_path / "uploads")
    monkeypatch.setattr(web, "WEB_OUTPUT_DIR", tmp_path / "output")
    monkeypatch.setattr(web, "COVERS_DIR", tmp_path / "covers")
    monkeypatch.setattr(web, "_run_job", lambda job, **kwargs: None)

    def fake_sender_factory(kind):
        def send(address, code):
            _CODES[address] = code
            return "log"

        return send

    from app.auth import service as auth_service
    monkeypatch.setattr(auth_service, "_otp_sender", fake_sender_factory)

    server = ThreadingHTTPServer(("127.0.0.1", 0), web.Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield database, server
    finally:
        server.shutdown()
        server.close() if hasattr(server, "close") else server.server_close()


def _user(database, email: str) -> tuple[int, str]:
    auth.signup(database, email, "Sup3r-secret-pass", email.split("@")[0])
    user, token = auth.login(database, email, "Sup3r-secret-pass")
    return int(user["id"]), token


def _call(server, method, path, *, token="", csrf=True, body=None):
    connection = HTTPConnection(*server.server_address)
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Cookie"] = f"{web.SESSION_COOKIE}={token}"
        if csrf:
            headers["Cookie"] += f"; {web.CSRF_COOKIE}=tok123456789012345678"
            headers["X-CSRF-Token"] = "tok123456789012345678"
    payload = json.dumps(body).encode("utf-8") if body is not None else None
    connection.request(method, path, payload, headers)
    response = connection.getresponse()
    raw = response.read()
    connection.close()
    return response.status, json.loads(raw or b"{}")


def test_signup_leaves_the_address_unverified(live):
    database, server = live
    uid, token = _user(database, "fresh@example.com")
    assert database.fetch_one("SELECT email_verified FROM users WHERE id=?", (uid,))["email_verified"] == 0
    # The session payload already tells the UI the badge state.
    status, me = _call(server, "GET", "/api/auth/me", token=token)
    assert status == 200 and me["user"]["email_verified"] is False


def test_request_mints_a_code_for_the_current_address(live):
    database, server = live
    uid, token = _user(database, "fresh@example.com")

    status, payload = _call(server, "POST", "/api/auth/verify-email/request", token=token)
    assert status == 200 and payload["sent"] is True
    assert payload["deliver_to"] == "fresh@example.com"
    assert "fresh@example.com" in _CODES
    row = database.fetch_one("SELECT * FROM email_verifications WHERE email=?", ("fresh@example.com",))
    assert row is not None and row["user_id"] == uid and row["used"] == 0


def test_confirm_flips_verified_and_consumes_the_code(live):
    database, server = live
    uid, token = _user(database, "fresh@example.com")
    status, _ = _call(server, "POST", "/api/auth/verify-email/request", token=token)
    code = _CODES["fresh@example.com"]

    status, payload = _call(server, "POST", "/api/auth/verify-email/confirm", token=token, body={"code": "000000"})
    assert status == 401
    assert database.fetch_one("SELECT email_verified FROM users WHERE id=?", (uid,))["email_verified"] == 0

    status, payload = _call(server, "POST", "/api/auth/verify-email/confirm", token=token, body={"code": code})
    assert status == 200
    assert payload["user"]["email_verified"] is True
    assert database.fetch_one("SELECT email_verified FROM users WHERE id=?", (uid,))["email_verified"] == 1
    # The row is spent: replaying the same code buys nothing.
    status, payload = _call(server, "POST", "/api/auth/verify-email/confirm", token=token, body={"code": code})
    assert status == 401


def test_resend_replaces_the_previous_code(live):
    database, server = live
    uid, token = _user(database, "fresh@example.com")
    status, _ = _call(server, "POST", "/api/auth/verify-email/request", token=token)
    first = _CODES["fresh@example.com"]

    status, _ = _call(server, "POST", "/api/auth/verify-email/request", token=token)
    second = _CODES["fresh@example.com"]

    # The stale code is dead; the fresh one works.
    status, _ = _call(server, "POST", "/api/auth/verify-email/confirm", token=token, body={"code": first})
    assert status == 401
    status, payload = _call(server, "POST", "/api/auth/verify-email/confirm", token=token, body={"code": second})
    assert status == 200
    assert payload["user"]["email_verified"] is True


def test_an_already_verified_address_refuses_to_remark(live):
    database, server = live
    uid, token = _user(database, "fresh@example.com")
    status, _ = _call(server, "POST", "/api/auth/verify-email/request", token=token)
    status, _ = _call(server, "POST", "/api/auth/verify-email/confirm", token=token,
                      body={"code": _CODES["fresh@example.com"]})
    assert status == 200

    status, payload = _call(server, "POST", "/api/auth/verify-email/request", token=token)
    assert status == 400
    # Nothing new was minted: the address already carries proof.
    assert database.fetch_one(
        "SELECT COUNT(*) AS n FROM email_verifications WHERE used=0 AND email=?", ("fresh@example.com",)
    )["n"] == 0


def test_the_verification_flow_requires_a_session(live):
    _, server = live
    status, _ = _call(server, "POST", "/api/auth/verify-email/request")
    assert status == 401
    status, _ = _call(server, "POST", "/api/auth/verify-email/confirm", body={"code": "123456"})
    assert status == 401
