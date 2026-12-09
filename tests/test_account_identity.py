"""Phase 0-2: one identity, and no email change without a proven code.

The plan's acceptance is behavioural: the display name has one source, the
profile route cannot change an address, and a change only completes after a
code the server minted was confirmed. These drive the real ``Handler`` so the
CSRF pair, the session cookie and the status codes are exercised end to end.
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


@pytest.fixture
def live(tmp_path, monkeypatch):
    from app.account import service as account_service

    database = Database(tmp_path / "identity.db")
    monkeypatch.setattr(web, "db", database)
    # The portal/profile reads through the account service's own singleton;
    # both must point at the same file for the assertions to be real.
    monkeypatch.setattr(account_service, "db", database)
    monkeypatch.setattr(web, "JOBS", {})
    monkeypatch.setattr(web, "JOB_META_DIR", tmp_path / "jobs")
    monkeypatch.setattr(web, "UPLOAD_DIR", tmp_path / "uploads")
    monkeypatch.setattr(web, "WEB_OUTPUT_DIR", tmp_path / "output")
    monkeypatch.setattr(web, "COVERS_DIR", tmp_path / "covers")
    monkeypatch.setattr(web, "_run_job", lambda job, **kwargs: None)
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


_CODES: dict[str, str] = {}


@pytest.fixture
def capture_codes(monkeypatch):
    """Capture the codes the service would mail, without SMTP."""
    from app.auth import service as auth_service

    _CODES.clear()

    def fake_sender_factory(kind):
        def send(address, code):
            _CODES[address] = code
            return "log"

        return send

    monkeypatch.setattr(auth_service, "_otp_sender", fake_sender_factory)
    return _CODES


def test_display_name_writes_both_stores(live):
    database, server = live
    uid, token = _user(database, "owner@example.com")

    status, payload = _call(server, "PUT", "/api/account", token=token,
                            body={"display_name": "نام تازه", "email": "owner@example.com", "locale": "fa"})
    assert status == 200
    users_row = database.fetch_one("SELECT display_name FROM users WHERE id=?", (uid,))
    accounts_row = database.fetch_one("SELECT display_name FROM accounts WHERE user_id=?", (uid,))
    assert users_row["display_name"] == "نام تازه"
    assert accounts_row["display_name"] == "نام تازه"


def test_profile_email_is_read_only(live):
    database, server = live
    uid, token = _user(database, "owner@example.com")

    status, payload = _call(server, "PUT", "/api/account", token=token,
                            body={"display_name": "نام", "email": "hijack@example.com", "locale": "fa"})
    assert status == 400
    assert "مسیر تأیید" in payload["error"]
    assert database.fetch_one("SELECT email FROM users WHERE id=?", (uid,))["email"] == "owner@example.com"


def test_email_change_requires_the_password_and_a_fresh_address(live, capture_codes):
    database, server = live
    _, token = _user(database, "owner@example.com")

    # Wrong password: 401, no code minted, nothing pending.
    status, payload = _call(server, "POST", "/api/account/email/change", token=token,
                            body={"new_email": "new@example.com", "password": "wrong-pass-123"})
    assert status == 401
    assert database.fetch_one("SELECT * FROM email_changes") is None

    # The same address and a taken address are refused before any code.
    status, payload = _call(server, "POST", "/api/account/email/change", token=token,
                            body={"new_email": "owner@example.com", "password": "Sup3r-secret-pass"})
    assert status == 400
    other, _ = _user(database, "taken@example.com")
    status, payload = _call(server, "POST", "/api/account/email/change", token=token,
                            body={"new_email": "taken@example.com", "password": "Sup3r-secret-pass"})
    assert status == 409

    # The real request mints a code for the new address.
    status, payload = _call(server, "POST", "/api/account/email/change", token=token,
                            body={"new_email": "new@example.com", "password": "Sup3r-secret-pass"})
    assert status == 200 and payload["sent"] is True
    assert payload["deliver_to"] == "new@example.com"
    assert "new@example.com" in capture_codes


def test_email_change_completes_only_with_the_code(live, capture_codes):
    database, server = live
    uid, token = _user(database, "owner@example.com")
    status, _ = _call(server, "POST", "/api/account/email/change", token=token,
                      body={"new_email": "moved@example.com", "password": "Sup3r-secret-pass"})
    assert status == 200
    code = capture_codes["moved@example.com"]

    # A wrong code consumes an attempt, changes nothing.
    status, payload = _call(server, "POST", "/api/account/email/confirm", token=token, body={"code": "000000"})
    assert status == 401
    assert database.fetch_one("SELECT email FROM users WHERE id=?", (uid,))["email"] == "owner@example.com"

    status, payload = _call(server, "POST", "/api/account/email/confirm", token=token, body={"code": code})
    assert status == 200
    assert payload["user"]["email"] == "moved@example.com"
    assert payload["user"]["email_verified"] is True
    row = database.fetch_one("SELECT email, email_verified FROM users WHERE id=?", (uid,))
    assert row["email"] == "moved@example.com" and row["email_verified"] == 1
    # The accounts mirror moved with the identity, and the pending row is gone.
    assert database.fetch_one("SELECT email FROM accounts WHERE user_id=?", (uid,))["email"] == "moved@example.com"
    assert database.fetch_one("SELECT * FROM email_changes") is None
    # The next login uses the new address with the old password.
    logged, _ = auth.login(database, "moved@example.com", "Sup3r-secret-pass")
    assert int(logged["id"]) == uid


def test_email_change_revokes_other_sessions_but_keeps_the_caller(live, capture_codes):
    database, server = live
    uid, token = _user(database, "owner@example.com")
    _, second_token = auth.login(database, "owner@example.com", "Sup3r-secret-pass")

    status, _ = _call(server, "POST", "/api/account/email/change", token=token,
                      body={"new_email": "moved@example.com", "password": "Sup3r-secret-pass"})
    assert status == 200
    status, _ = _call(server, "POST", "/api/account/email/confirm", token=token,
                      body={"code": capture_codes["moved@example.com"]})
    assert status == 200

    # The confirming session still works; the sibling one is gone.
    status, _ = _call(server, "GET", "/api/account/portal", token=token)
    assert status == 200
    status, _ = _call(server, "GET", "/api/account/portal", token=second_token)
    assert status == 401


def test_oauth_only_account_gets_the_code_on_its_current_address(live, capture_codes):
    database, server = live
    uid, token = _user(database, "provider@example.com")
    database.execute(
        "UPDATE users SET google_sub='sub-123', password_hash='' WHERE id=?", (uid,),
    )

    status, payload = _call(server, "POST", "/api/account/email/change", token=token,
                            body={"new_email": "moved@example.com", "password": None})
    # No password to step up with, and none required (D-17).
    assert status == 200
    assert payload["deliver_to"] == "provider@example.com"
    assert "provider@example.com" in capture_codes
    assert "moved@example.com" not in capture_codes

    status, payload = _call(server, "POST", "/api/account/email/confirm", token=token,
                            body={"code": capture_codes["provider@example.com"]})
    assert status == 200
    assert payload["user"]["email"] == "moved@example.com"
    # The new address was never proven: it lands unverified, not claimed.
    assert payload["user"]["email_verified"] is False


def test_two_users_change_email_independently(live, capture_codes):
    database, server = live
    owner, owner_token = _user(database, "owner@example.com")
    other, other_token = _user(database, "other@example.com")

    status, _ = _call(server, "POST", "/api/account/email/change", token=owner_token,
                      body={"new_email": "moved@example.com", "password": "Sup3r-secret-pass"})
    assert status == 200
    status, _ = _call(server, "POST", "/api/account/email/confirm", token=owner_token,
                      body={"code": capture_codes["moved@example.com"]})
    assert status == 200

    # The other user is untouched and their address still theirs.
    assert database.fetch_one("SELECT email FROM users WHERE id=?", (other,))["email"] == "other@example.com"
    status, portal = _call(server, "GET", "/api/account/portal", token=other_token)
    assert status == 200
    assert portal["overview"]["account"]["email"] == "other@example.com"
