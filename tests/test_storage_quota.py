"""Phase 2/2-2: the per-user storage quota is visible, scoped and honest.

``check_user_quota`` already enforces a quota on every upload; before this
endpoint the user could not see the numbers behind a rejection. These tests
drive the real ``Handler`` with session cookies and assert: the endpoint
needs a session, the byte counts are real (database rows and the upload
directory agree), the breakdown is scoped to the session's user, the limit
comes from config with the env override winning, and the portal's wallet
banner facts follow the real balance and the configured threshold.
"""
from __future__ import annotations

import json
import threading
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer

import pytest

from app import web
from app.account import billing, service as account_service
from app.auth import service as auth
from app.storage.database import Database


@pytest.fixture
def live(tmp_path, monkeypatch):
    database = Database(tmp_path / "storage.db")
    monkeypatch.setattr(web, "db", database)
    monkeypatch.setattr(account_service, "db", database)
    monkeypatch.setattr(billing, "db", database)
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
        server.server_close()


def _user(database: Database, email: str) -> tuple[int, str]:
    auth.signup(database, email, "Sup3r-secret-pass", email.split("@")[0])
    user, token = auth.login(database, email, "Sup3r-secret-pass")
    return int(user["id"]), token


def _call(server, method: str, path: str, *, token: str = "", body=None):
    connection = HTTPConnection(*server.server_address)
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Cookie"] = f"{web.SESSION_COOKIE}={token}"
        headers["Cookie"] += f"; {web.CSRF_COOKIE}=tok123456789012345678"
        headers["X-CSRF-Token"] = "tok123456789012345678"
    payload = json.dumps(body).encode("utf-8") if body is not None else None
    connection.request(method, path, payload, headers)
    response = connection.getresponse()
    raw = response.read()
    connection.close()
    return response.status, json.loads(raw or b"{}")


def _seed_book(database: Database, user_id: int, title: str) -> int:
    book_id = database.execute(
        "INSERT INTO library_books(user_id, title, created_at, updated_at) VALUES (?, ?, 'now', 'now')",
        (user_id, title),
    )
    return int(book_id)


def _seed_file(database: Database, user_id: int, book_id: int, size: int) -> None:
    database.execute(
        "INSERT INTO files(user_id, book_id, path, kind, display_name, extension, size_bytes, created_at)"
        " VALUES (?, ?, 'book.epub', 'original', 'book.epub', 'epub', ?, 'now')",
        (user_id, book_id, size),
    )


def test_storage_needs_a_session(live):
    database, server = live
    status, payload = _call(server, "GET", "/api/account/storage")
    assert status == 401
    assert "error" in payload


def test_storage_numbers_are_real_and_scoped(live, monkeypatch):
    database, server = live
    monkeypatch.setenv("KALIMA_USER_QUOTA_BYTES", "1000")
    owner, owner_token = _user(database, "owner@example.com")
    other, other_token = _user(database, "other@example.com")
    book_a = _seed_book(database, owner, "کتاب بزرگ")
    book_b = _seed_book(database, owner, "کتاب کوچک")
    _seed_file(database, owner, book_a, 500)
    _seed_file(database, owner, book_b, 300)

    # An estimate-only upload with no files row still counts: the directory
    # scan wins whenever it is the larger side (1000 > 800).
    upload_dir = web.UPLOAD_DIR / str(owner)
    upload_dir.mkdir(parents=True, exist_ok=True)
    (upload_dir / "pending.epub").write_bytes(b"x" * 1000)

    status, payload = _call(server, "GET", "/api/account/storage", token=owner_token)
    assert status == 200
    assert payload["used_bytes"] == 1000  # max(file rows 800, upload dir 1000)
    assert payload["limit_bytes"] == 1000
    assert payload["percent"] == 100.0
    assert [book["title"] for book in payload["books"]] == ["کتاب بزرگ", "کتاب کوچک"]
    assert [book["used_bytes"] for book in payload["books"]] == [500, 300]

    # Once the files rows dominate, the same bytes are not counted twice: the
    # smaller upload directory is subsumed, not summed on top of them.
    (upload_dir / "pending.epub").unlink()
    status, payload = _call(server, "GET", "/api/account/storage", token=owner_token)
    assert status == 200 and payload["used_bytes"] == 800

    # The other user's card shows their own empty facts, never the owner's.
    status, payload = _call(server, "GET", "/api/account/storage", token=other_token)
    assert status == 200
    assert payload["used_bytes"] == 0
    assert payload["books"] == []


def test_quota_limit_reads_config_and_env_wins(live, monkeypatch):
    database, server = live
    monkeypatch.setattr(
        web,
        "read_config_safe",
        lambda: {"storage": {"user_quota_bytes": 4000}},
    )
    _, token = _user(database, "reader@example.com")

    status, payload = _call(server, "GET", "/api/account/storage", token=token)
    assert status == 200 and payload["limit_bytes"] == 4000

    # An operator's env override beats config.yaml ...
    monkeypatch.setenv("KALIMA_USER_QUOTA_BYTES", "250")
    status, payload = _call(server, "GET", "/api/account/storage", token=token)
    assert status == 200 and payload["limit_bytes"] == 250

    # ... and a garbage env value falls through to config, not to zero.
    monkeypatch.setenv("KALIMA_USER_QUOTA_BYTES", "not-a-number")
    status, payload = _call(server, "GET", "/api/account/storage", token=token)
    assert status == 200 and payload["limit_bytes"] == 4000


def test_over_quota_rejection_points_at_the_account_card(live, monkeypatch):
    database, _ = live
    monkeypatch.setenv("KALIMA_USER_QUOTA_BYTES", "100")
    owner, _ = _user(database, "writer@example.com")
    book = _seed_book(database, owner, "پرکننده")
    _seed_file(database, owner, book, 90)

    # The message must name where the user can see the usage, not dead-end.
    with pytest.raises(ValueError) as excinfo:
        web.check_user_quota(owner, 500)
    assert "بخش حساب" in str(excinfo.value)


def test_portal_wallet_follows_balance_and_threshold(live):
    database, server = live
    owner, owner_token = _user(database, "owner@example.com")

    status, payload = _call(server, "GET", "/api/account/portal", token=owner_token)
    assert status == 200
    wallet = payload["wallet"]
    assert wallet["balance"] == 100  # the free starting balance
    assert wallet["threshold"] == 10  # the documented default
    assert wallet["low"] is False

    # Spending down to the threshold flips the banner fact.
    billing.charge(owner, 95, "translation", "job-wallet")
    status, payload = _call(server, "GET", "/api/account/portal", token=owner_token)
    assert payload["wallet"]["balance"] == 5
    assert payload["wallet"]["low"] is True

    # A different configured threshold changes the display decision only.
    original = web.get_billing_config
    web.get_billing_config = lambda: {"low_balance_credits": 3}  # type: ignore[assignment]
    try:
        status, payload = _call(server, "GET", "/api/account/portal", token=owner_token)
        assert payload["wallet"]["threshold"] == 3
        assert payload["wallet"]["low"] is False  # 5 > 3
    finally:
        web.get_billing_config = original  # type: ignore[assignment]


def test_wallet_threshold_helper_defaults(live):
    _, wallet = None, web.account_wallet({"credit_balance": 10})
    assert wallet == {"balance": 10, "threshold": 10, "low": True}
    assert web.account_wallet({"credit_balance": 11})["low"] is False
    assert web.account_wallet({})["balance"] == 0  # absent column reads as zero, not a crash
