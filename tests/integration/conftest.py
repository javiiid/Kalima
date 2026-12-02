"""Shared harness for the integration suite.

The fixtures here start one real ``ThreadingHTTPServer`` per test against an
isolated database and runtime directories, then hand the test an ``Api``
client. Nothing is mocked below the HTTP boundary: the handler, the routes,
the services and SQLite all run for real. Only the outbound provider call and
the background job runner are neutralised, because those would either spend
money or block the test.
"""
from __future__ import annotations

import json
import threading
import uuid
from datetime import datetime, timezone
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer

import pytest

from app import web
from app.auth import service as auth
from app.storage.database import Database

UTC = timezone.utc


def utc_now() -> str:
    return datetime.now(UTC).isoformat()


class Response:
    def __init__(self, status: int, body: bytes, headers: dict[str, str]):
        self.status = status
        self.body = body
        self.headers = headers
        try:
            self.json = json.loads(body or b"{}")
        except (ValueError, json.JSONDecodeError):
            self.json = None

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<Response {self.status} {self.body[:120]!r}>"


class Api:
    """A tiny JSON/multipart client bound to one test server."""

    CSRF = "integration-csrf-token-1234567890"

    def __init__(self, server: ThreadingHTTPServer):
        self.server = server

    def request(
        self,
        method: str,
        path: str,
        *,
        token: str = "",
        body: object | None = None,
        raw: bytes | None = None,
        headers: dict[str, str] | None = None,
        csrf: bool = True,
    ) -> Response:
        connection = HTTPConnection(*self.server.server_address)
        sent = dict(headers or {})
        if raw is not None:
            payload = raw
        elif body is not None:
            payload = json.dumps(body).encode("utf-8")
            sent.setdefault("Content-Type", "application/json")
        else:
            payload = None
        if token:
            cookie = f"{web.SESSION_COOKIE}={token}"
            if csrf:
                cookie += f"; {web.CSRF_COOKIE}={self.CSRF}"
                sent["X-CSRF-Token"] = self.CSRF
            sent["Cookie"] = cookie
        connection.request(method, path, payload, sent)
        response = connection.getresponse()
        data = response.read()
        result = Response(response.status, data, dict(response.getheaders()))
        connection.close()
        return result

    def get(self, path: str, **kwargs) -> Response:
        return self.request("GET", path, **kwargs)

    def post(self, path: str, **kwargs) -> Response:
        return self.request("POST", path, **kwargs)

    def put(self, path: str, **kwargs) -> Response:
        return self.request("PUT", path, **kwargs)

    def delete(self, path: str, **kwargs) -> Response:
        return self.request("DELETE", path, **kwargs)

    def upload(self, path: str, *, fields: dict[str, str], files: dict[str, tuple[str, bytes]], token: str = "") -> Response:
        content_type, payload = multipart(fields, files)
        return self.request("POST", path, token=token, raw=payload, headers={"Content-Type": content_type})


def multipart(fields: dict[str, str] | None = None, files: dict[str, tuple[str, bytes]] | None = None) -> tuple[str, bytes]:
    boundary = "----kalima" + uuid.uuid4().hex
    chunks: list[bytes] = []
    for name, value in (fields or {}).items():
        chunks.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode("utf-8")
        )
    for name, (filename, content) in (files or {}).items():
        chunks.append(
            (
                f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"; '
                f'filename="{filename}"\r\nContent-Type: application/octet-stream\r\n\r\n'
            ).encode("utf-8")
        )
        chunks.append(content)
        chunks.append(b"\r\n")
    chunks.append(f"--{boundary}--\r\n".encode("utf-8"))
    return f"multipart/form-data; boundary={boundary}", b"".join(chunks)


@pytest.fixture
def live(tmp_path, monkeypatch, isolated_db):
    """Start the real handler on an ephemeral port with isolated state.

    ``isolated_db`` is the per-test database the shared conftest already bound
    into every service module (preferences, account, calibration). Reusing it
    instead of opening a second file keeps the whole stack on one database.
    """
    database = isolated_db
    monkeypatch.setattr(web, "db", database)
    monkeypatch.setattr(web, "JOBS", {})
    monkeypatch.setattr(web, "CONVERTS", {})
    monkeypatch.setattr(web, "JOB_META_DIR", tmp_path / "jobs")
    monkeypatch.setattr(web, "UPLOAD_DIR", tmp_path / "uploads")
    monkeypatch.setattr(web, "WEB_OUTPUT_DIR", tmp_path / "output")
    monkeypatch.setattr(web, "COVERS_DIR", tmp_path / "covers")
    monkeypatch.setattr(web, "_SCHEDULER", None)
    monkeypatch.setattr(web, "_ACCESS_LOGGER", False)
    monkeypatch.setattr(web, "_run_job", lambda job, **kwargs: None)
    (tmp_path / "uploads").mkdir(parents=True, exist_ok=True)
    (tmp_path / "output").mkdir(parents=True, exist_ok=True)
    (tmp_path / "jobs").mkdir(parents=True, exist_ok=True)

    server = ThreadingHTTPServer(("127.0.0.1", 0), web.Handler)
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        yield Api(server), database, tmp_path
    finally:
        server.shutdown()
        server.server_close()
        worker.join(timeout=5)
        scheduler = getattr(web, "_SCHEDULER", None)
        if scheduler is not None:
            scheduler.shutdown(wait=False)


@pytest.fixture
def api(live):
    return live[0]


@pytest.fixture
def db(live):
    return live[1]


@pytest.fixture
def tmp(live):
    return live[2]


@pytest.fixture
def user(db):
    """Create and log in one user; returns ``(user_id, session_token)``."""
    auth.signup(db, "owner@example.com", "Sup3r-secret-pass", "Owner")
    created, token = auth.login(db, "owner@example.com", "Sup3r-secret-pass")
    return int(created["id"]), token


def make_user(db, email: str) -> tuple[int, str]:
    auth.signup(db, email, "Sup3r-secret-pass", email.split("@")[0])
    created, token = auth.login(db, email, "Sup3r-secret-pass")
    return int(created["id"]), token


# --------------------------------------------------------------------------
# Seeding helpers
# --------------------------------------------------------------------------

def seed_book(
    db,
    user_id: int,
    title: str,
    *,
    author: str = "",
    created_at: str | None = None,
    updated_at: str | None = None,
    archived: int = 0,
) -> int:
    stamp = created_at or utc_now()
    return int(
        db.execute(
            "INSERT INTO library_books(user_id, title, author, created_at, updated_at, archived)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            (user_id, title, author, stamp, updated_at or stamp, archived),
        )
    )


def seed_file(
    db,
    user_id: int,
    book_id: int,
    *,
    kind: str = "original",
    path: str = "book.epub",
    extension: str = "epub",
    display_name: str = "book.epub",
    size_bytes: int = 10,
    job_id: str | None = None,
) -> int:
    return int(
        db.execute(
            "INSERT INTO files(user_id, job_id, book_id, path, kind, display_name, extension, size_bytes, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (user_id, job_id, book_id, path, kind, display_name, extension, size_bytes, utc_now()),
        )
    )


def seed_job(
    db,
    user_id: int,
    job_id: str,
    *,
    filename: str = "book.epub",
    filetype: str = "epub",
    status: str = "completed",
    completed: int = 0,
    total: int = 0,
    model: str = "gpt-5.6-luna",
    estimated_cost: float = 0.0,
    created_at: str | None = None,
) -> str:
    stamp = created_at or utc_now()
    db.execute(
        "INSERT INTO jobs(id, user_id, filename, input_path, filetype, source_language,"
        " target_language, model, mode, status, progress_completed, progress_total,"
        " created_at, updated_at, estimated_cost)"
        " VALUES (?, ?, ?, ?, ?, 'EN', 'FA', ?, 'fast', ?, ?, ?, ?, ?, ?)",
        (job_id, user_id, filename, filename, filetype, model, status, completed, total, stamp, stamp, estimated_cost),
    )
    return job_id


def seed_chunk(db, job_id: str, chunk_id: str, source: str, translated: str) -> None:
    db.execute(
        "INSERT INTO job_chunks(job_id, chunk_id, status, source_text, translated_text, updated_at)"
        " VALUES (?, ?, 'done', ?, ?, ?)",
        (job_id, chunk_id, source, translated, utc_now()),
    )


def seed_api_call(
    db,
    user_id: int,
    *,
    job_id: str | None = None,
    model: str = "gpt-5.6-luna",
    stage: str = "translate",
    status: str = "ok",
    input_tokens: int = 100,
    output_tokens: int = 50,
    cost_usd: float = 0.001,
    started_at: str | None = None,
) -> None:
    db.execute(
        "INSERT INTO api_calls(user_id, job_id, chunk_id, model, stage, status, started_at,"
        " input_tokens, output_tokens, cost_usd, price_known)"
        " VALUES (?, ?, 'chunk-1', ?, ?, ?, ?, ?, ?, ?, 1)",
        (user_id, job_id, model, stage, status, started_at or utc_now(), input_tokens, output_tokens, cost_usd),
    )


def seed_event(db, job_id: str, message: str, *, level: str = "INFO", category: str = "job", event: str = "progress") -> None:
    db.execute(
        "INSERT INTO job_events(job_id, timestamp, level, category, event, message)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (job_id, utc_now(), level, category, event, message),
    )
