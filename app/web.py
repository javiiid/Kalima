"""Local dashboard for KALIMA; run with ``python -m app.web``."""
from __future__ import annotations

import io
import hashlib
import json
import mimetypes
import os
import re
import secrets
import shutil
import sys
import threading
import time
import traceback
import uuid
import zipfile
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email import policy
from email.parser import BytesParser
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from openai import OpenAI
from app.core.config import (
    DEFAULT_BASE_URL,
    MAX_TRANSLATION_CONCURRENCY,
    get_billing_config,
    get_openai_config,
    get_chunking_config,
    get_analytics_config,
    get_storage_config,
    get_upload_limit_bytes,
    get_scheduler_config,
    get_translation_config,
    normalize_base_url,
    read_config_safe,
    update_openai_config,
    write_config,
)
from app.core.models import (
    DEFAULT_MODEL,
    SUPPORTED_MODELS,
    is_supported_model,
    resolve_default_model,
)
from app.core.paths import ensure_dir
from app.core.job_log import (
    capture as capture_job_log,
    install as install_job_log,
    register_events,
    unregister_events,
)
from app.core.provider_gate import GatedClient, shared_gate, shared_rate_limiter
from app.core.metrics import METRICS, prometheus_text
from app.version import get_version
from app.core.validation import ensure_disk_space, validate_book
from app.core.web_i18n import inject_language_switcher
from app.pipeline.pipeline import translate
from app.jobs.scheduler import JobScheduler
from app.output.convert import convert_file, normalize_convert_formats
from app.output.book_meta import book_meta
from app.translation.prompts import get_default_prompt, with_author_voice
from app.storage.database import db
from app.reader.service import chapter_blocks as reader_chapter_blocks, chapters as reader_chapters, chapter as reader_chapter, read_asset as reader_read_asset, clean_bookmarks as reader_clean_bookmarks, job_glossary_terms as reader_glossary_terms
from app.reader.page import reader_page
from app.welcome.page import welcome_page
from app.account.service import (
    account_overview,
    api_keys as account_api_keys,
    capabilities as account_capabilities,
    create_api_key,
    create_business_request,
    create_order,
    credit_packages,
    install_marketplace_item,
    ledger as account_ledger,
    marketplace as account_marketplace,
    orders as account_orders,
    plans_catalog,
    publisher_overview,
    revoke_api_key,
    update_account,
    usage_summary as account_usage_summary,
)
from app.account import billing as account_billing
from app.account import crypto as account_crypto
from app.library.view import library_page
from app.library import covers as book_covers
from app.library import shelves as book_shelves
from app.preferences.reading import (
    READING_DEFAULTS,
    clean_reading_settings,
    reading_setting_key,
    reading_settings,
)
from app.preferences.service import (
    PreferenceError,
    get_preferences,
    preferences_meta,
    reset_preferences,
    save_preferences,
)
from app.logs.service import (
    job_events as logs_job_events,
    list_events as logs_list_events,
    summary as logs_summary,
)
from app.analytics import service as analytics_service
from app.settings.service import (
    SettingsError,
    get_system_settings,
    save_system_settings,
)
from app.auth.service import (
    SESSION_COOKIE,
    SESSION_DAYS,
    login as auth_login,
    logout as auth_logout,
    signup as auth_signup,
    user_from_token,
    change_password as auth_change_password,
    list_auth_events as auth_list_events,
    list_sessions as auth_list_sessions,
    revoke_session as auth_revoke_session,
    revoke_all_sessions as auth_revoke_all_sessions,
    request_email_code as auth_request_email_code,
    verify_email_code as auth_verify_email_code,
    request_password_reset as auth_request_password_reset,
    reset_password as auth_reset_password,
    request_email_change as auth_request_email_change,
    confirm_email_change as auth_confirm_email_change,
    request_email_verification as auth_request_email_verification,
    confirm_email_verification as auth_confirm_email_verification,
    EmailTakenError as AuthEmailTakenError,
)
from app.glossary.proposal import (
    _key as _glossary_key,
    merge_approved,
    propose_terms,
    propose_unapproved,
)
from app.glossary.service import (
    PROPOSAL_ORIGINS,
    clear_proposal,
    get_glossary,
    get_proposal,
    save_glossary,
    save_proposal,
)
from app.glossary.automatic import sync_book
from app.glossary.proposal_page import install_glossary_proposal
from app.core.brand import kalima_mark
from app.jobs.state import _atomic_json, deduplicate_chunks
from app.jobs.estimate import estimate
from app.jobs.dashboard import install_jobs_dashboard
from app.jobs.detail_page import job_detail_page
from app.jobs.workspace import install_workspace
from app.calibration.routes import handle as calibration_route

UTC = timezone.utc
UPLOAD_DIR = ensure_dir("data") / "uploads"
WEB_OUTPUT_DIR = ensure_dir("output") / "web"
JOB_META_DIR = ensure_dir("data") / "jobs"
COVERS_DIR = ensure_dir("data") / "covers"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
WEB_OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
JOB_META_DIR.mkdir(parents=True, exist_ok=True)
CSRF_COOKIE = "kalima_csrf"
CSRF_HEADER = "X-CSRF-Token"
DEFAULT_QUOTA_BYTES = 5 * 1024 * 1024 * 1024
KALIMA_VERSION = get_version()

#: The React build served on the same origin as the API. Dev keeps using the
#: Vite server; this path is only used when a built bundle is present (or when
#: KALIMA_UI_DIST / KALIMA_SERVE_SPA overrides it). See
#: frontend/docs/audit_bundle.py for the pre-flight check on that bundle.
_DEFAULT_UI_DIST = Path(__file__).resolve().parent.parent / "frontend" / "ui" / "dist"

#: Headers every SPA/asset response carries. The reverse proxy adds HSTS on
#: top, but these hold even when the Python server is reached directly.
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Permissions-Policy": "geolocation=(), microphone=(), camera=()",
}

#: CSP for the app shell. img-src must allow the reader's server-sanitised
#: chapter illustrations (/reader/<id>/asset/...); style-src needs
#: 'unsafe-inline' because React sets inline style attributes.
SPA_CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; "
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
)


def spa_dist_dir() -> Path | None:
    """The built React bundle, or ``None`` when there is nothing to serve."""
    override = (os.environ.get("KALIMA_UI_DIST") or "").strip()
    base = Path(override) if override else _DEFAULT_UI_DIST
    return base if (base / "index.html").is_file() else None


def spa_enabled() -> bool:
    """Whether the backend answers client routes with the SPA shell.

    Default is "auto": on when a build exists. ``KALIMA_SERVE_SPA=0`` keeps the
    legacy server-rendered pages for a local deployment that still wants them.
    """
    flag = (os.environ.get("KALIMA_SERVE_SPA") or "").strip().lower()
    if flag in {"0", "false", "no", "off"}:
        return False
    if flag in {"1", "true", "yes", "on"}:
        return True
    return spa_dist_dir() is not None


#: What a preview may be served as, by suffix. Anything not listed is
#: refused rather than handed out as ``application/octet-stream`` with
#: ``inline``, which is how a preview becomes a drive-by download with a
#: guessed type. ``text/html`` here means "this module renders it": a
#: DOCX and a Markdown file do not open in a tab on their own.
PREVIEW_TYPES = {
    ".pdf": "application/pdf",
    ".json": "application/json; charset=utf-8",
    ".docx": "text/html; charset=utf-8",
    ".md": "text/html; charset=utf-8",
    ".txt": "text/html; charset=utf-8",
    ".srt": "text/html; charset=utf-8",
}

#: A preview is somebody else's document rendered on our origin. It may
#: not run script, fetch anything remote, or navigate the app.
PREVIEW_CSP = (
    "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'"
)


_ACCESS_LOGGER: "StructuredLogger | None | bool" = None


def _app_access_logger():
    """Lazy JSONL access/error log; ``None`` when it cannot be opened."""
    global _ACCESS_LOGGER
    if _ACCESS_LOGGER is None:
        try:
            from app.core.structured_logging import get_app_logger

            _ACCESS_LOGGER = get_app_logger()
        except Exception:
            _ACCESS_LOGGER = False
    return _ACCESS_LOGGER or None


def _record_request(method: str, path: str, status: int, duration_ms: float) -> None:
    """Meter one finished request: counters + one structured log line."""
    try:
        METRICS.record(method, path, status, duration_ms)
    except Exception:
        pass
    logger = _app_access_logger()
    if logger is None:
        return
    try:
        logger.emit(
            "http_request",
            f"{method} {path} -> {status}",
            level="ERROR" if int(status) >= 500 else "INFO",
            durable=False,
            method=method,
            path=path,
            status=int(status),
            duration_ms=round(duration_ms, 2),
        )
    except OSError:
        pass

def user_upload_dir(user_id: int) -> Path:
    directory = UPLOAD_DIR / str(int(user_id))
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def user_output_dir(user_id: int) -> Path:
    directory = WEB_OUTPUT_DIR / str(int(user_id))
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def user_covers_dir(user_id: int) -> Path:
    directory = COVERS_DIR / str(int(user_id))
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def storage_quota_bytes() -> int:
    # One source of truth with explicit precedence: the env override wins for
    # operators, then config.yaml ``storage.user_quota_bytes``, then the
    # built-in default. No other module may restate the number.
    raw = (os.environ.get("KALIMA_USER_QUOTA_BYTES") or "").strip()
    if raw:
        try:
            return max(1, int(raw))
        except (TypeError, ValueError):
            pass
    config = read_config_safe()
    storage = config.get("storage") if isinstance(config, dict) else None
    if isinstance(storage, dict) and storage.get("user_quota_bytes") is not None:
        try:
            return max(1, int(storage["user_quota_bytes"]))
        except (TypeError, ValueError):
            pass
    return max(1, DEFAULT_QUOTA_BYTES)


def user_storage_used(user_id: int) -> int:
    row = db.fetch_one(
        "SELECT COALESCE(SUM(size_bytes),0) AS total FROM files WHERE user_id=?",
        (int(user_id),),
    ) or {"total": 0}
    used = int(row.get("total") or 0)
    # Estimate-only uploads have no files row yet; count their bytes too so a
    # client cannot bypass the quota by never pressing "start".
    try:
        directory = UPLOAD_DIR / str(int(user_id))
        if directory.is_dir():
            used = max(used, sum(path.stat().st_size for path in directory.rglob("*") if path.is_file()))
    except OSError:
        pass
    return used


def check_user_quota(user_id: int, incoming_bytes: int) -> None:
    if user_storage_used(user_id) + max(0, int(incoming_bytes)) > storage_quota_bytes():
        raise ValueError("سهمیهٔ فضای این حساب پر شده است؛ مصرف فضا در بخش حساب کاربری دیده می‌شود.")


def account_storage_payload(user_id: int) -> dict:
    """Phase 2-2: the storage facts the account quota card shows.

    Every number is computed here and scoped to the session's user; the
    client never supplies an id. Archived books appear too -- their files
    still occupy the quota. The breakdown is capped at the ten largest books
    so the portal payload stays small.
    """
    uid = int(user_id)
    used = user_storage_used(uid)
    limit = storage_quota_bytes()
    percent = round(used * 100.0 / limit, 1) if limit > 0 else None
    rows = db.fetch_all(
        "SELECT f.book_id AS id, b.title AS title, COALESCE(SUM(f.size_bytes),0) AS used_bytes"
        " FROM files f JOIN library_books b ON b.id = f.book_id"
        " WHERE f.user_id=? GROUP BY f.book_id, b.title"
        " ORDER BY used_bytes DESC, f.book_id DESC LIMIT 10",
        (uid,),
    )
    return {
        "used_bytes": used,
        "limit_bytes": limit,
        "percent": percent,
        "books": [
            {
                "id": int(row["id"]),
                "title": str(row["title"] or ""),
                "used_bytes": int(row["used_bytes"] or 0),
            }
            for row in rows
        ],
    }


def account_wallet(account: dict) -> dict:
    """Phase 2: the low-credit facts for the portal banner.

    Takes the account row the portal already fetched -- no second pass over
    the counts. ``low`` is a display decision, not a gate: nothing is blocked
    at the threshold, and the banner's only action links to the credit
    ledger, which always exists. When phase 3 turns checkout on, the banner
    can grow a top-up link without changing this shape.
    """
    balance = int(account.get("credit_balance") or 0)
    threshold = get_billing_config()["low_balance_credits"]
    return {"balance": balance, "threshold": threshold, "low": balance <= threshold}


def secure_cookies() -> bool:
    flag = (os.environ.get("KALIMA_SECURE_COOKIES") or "").strip().lower()
    if flag in {"1", "true", "yes", "on"}:
        return True
    return (os.environ.get("KALIMA_ENV") or "").strip().lower() in {"prod", "production"}


def configured_hosts() -> set[str]:
    hosts = set(ALLOWED_HOSTS)
    for raw in (os.environ.get("KALIMA_ALLOWED_HOSTS") or "").split(","):
        value = raw.strip().lower()
        if value:
            hosts.add(value)
    bind_host = (os.environ.get("KALIMA_HOST") or "").strip().lower()
    bind_port = (os.environ.get("KALIMA_PORT") or "8765").strip()
    if bind_host and bind_host not in {"127.0.0.1", "localhost", "0.0.0.0", "::1"}:
        hosts.add(bind_host)
        hosts.add(f"{bind_host}:{bind_port}")
    return hosts


def configured_origins() -> set[str]:
    origins = set(ALLOWED_ORIGINS)
    for raw in (os.environ.get("KALIMA_CORS_ORIGINS") or "").split(","):
        value = raw.strip().rstrip("/")
        if value:
            origins.add(value)
    return origins


def _safe_upload_name(token: str) -> str:
    name = Path(str(token or "")).name
    if not name or name != str(token or "") or "/" in str(token or "") or "\\" in str(token or ""):
        raise ValueError("شناسهٔ آپلود نامعتبر است.")
    return name


def resolve_upload(user_id: int, token: str) -> Path:
    """Resolve an upload token inside this user's directory only."""
    name = _safe_upload_name(token)
    target = (UPLOAD_DIR / str(int(user_id)) / name).resolve()
    root = (UPLOAD_DIR / str(int(user_id))).resolve()
    if root not in target.parents or not target.is_file():
        raise LookupError("فایل آپلودشده پیدا نشد.")
    return target


def now() -> str:
    return datetime.now(UTC).isoformat()


@dataclass
class Job:
    id: str
    filename: str
    input_path: Path
    filetype: str
    file_size: int
    options: dict[str, str]
    source_language: str
    target_language: str
    model: str
    mode: str
    status: str = "queued"
    created_at: str = field(default_factory=now)
    started_at: str | None = None
    last_activity: str = field(default_factory=now)
    updated_at: str = field(default_factory=now)
    pipeline_job_id: str | None = None
    paths: dict | None = None
    log: io.StringIO = field(default_factory=io.StringIO)
    stop_event: threading.Event = field(default_factory=threading.Event)
    output_path: Path | None = None
    error: str | None = None
    cancel_requested: bool = False
    progress: dict[str, int] = field(default_factory=lambda: {"completed": 0, "total": 0})
    # PDF pages, not chunks: one chunk can be a slice of one page. NULL for
    # EPUB, where "page" has no meaning, so the analytics page can say so
    # instead of inventing a number.
    pages_total: int | None = None
    pages_completed: int | None = None
    assets: dict[str, str] = field(default_factory=dict)
    qa_report: str | None = None
    quality: dict | None = None
    style: str = "literary"
    user_id: int = 1
    estimated_cost: float = 0.0
    queued_at: str | None = None


JOBS: dict[str, Job] = {}
CONVERTS: dict[str, dict] = {}
CONVERTS_LOCK = threading.RLock()
JOBS_LOCK = threading.RLock()
_SCHEDULER: JobScheduler | None = None
_SCHEDULER_LOCK = threading.Lock()


def _dispatch_job(job: Job, *, resume: bool = False) -> None:
    """Run one job through the current ``_run_job``.

    The scheduler keeps a reference to this dispatcher, not to ``_run_job``
    itself, so a test (or a future restart hook) can replace the runner after
    the scheduler already exists.
    """
    _run_job(job, resume=resume)


def _scheduler() -> JobScheduler:
    """Return the process-wide job scheduler.

    The scheduler replaces the old process-wide run lock: it serialises jobs
    through a fixed number of slots, keeps one user from owning all of them and
    lets a queued job be cancelled before it spends anything. Slots and the
    per-user cap are read from config.
    """
    global _SCHEDULER
    with _SCHEDULER_LOCK:
        if _SCHEDULER is None:
            settings = get_scheduler_config()
            _SCHEDULER = JobScheduler(
                slots=settings["max_parallel_jobs"],
                per_user_limit=settings["max_jobs_per_user"],
                runner=_dispatch_job,
            )
        return _SCHEDULER


def _user_has_active_job(user_id: int) -> bool:
    """True when the user already holds as many jobs as the scheduler allows.

    The check reads the scheduler, not a scan of every job ever created: a job
    that already finished but lingers in ``JOBS`` must not block the next
    upload, and a queued job must, because it is still going to spend money.
    """
    scheduler = _scheduler()
    limit = scheduler.stats()["per_user_limit"]
    active = [
        job for job in scheduler.active_jobs(int(user_id))
        if getattr(job, "status", None) in {"queued", "running"}
    ]
    return len(active) >= limit


def _persist_job(job: Job) -> None:
    """Persist web-job metadata so a server restart can recover it."""
    JOB_META_DIR.mkdir(parents=True, exist_ok=True)
    payload = {
        "id": job.id, "user_id": job.user_id,
        "filename": job.filename, "input_path": str(job.input_path),
        "filetype": job.filetype, "file_size": job.file_size, "options": job.options,
        "source_language": job.source_language, "target_language": job.target_language,
        "model": job.model, "mode": job.mode, "status": job.status,
        "created_at": job.created_at, "started_at": job.started_at,
        "updated_at": job.updated_at, "pipeline_job_id": job.pipeline_job_id,
        "paths": job.paths, "output_path": str(job.output_path) if job.output_path else None,
        "error": job.error, "progress": job.progress,
        "pages_total": job.pages_total, "pages_completed": job.pages_completed,
        "assets": dict(job.assets or {}), "qa_report": job.qa_report,
        "quality": job.quality,
        "style": job.style,
        "estimated_cost": job.estimated_cost,
        "queued_at": job.queued_at,
    }
    target = JOB_META_DIR / f"{job.id}.json"
    temporary = target.with_suffix(f".{uuid.uuid4().hex}.tmp")
    try:
        with temporary.open("w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
            handle.flush()
        temporary.replace(target)
    finally:
        if temporary.exists():
            temporary.unlink()
    try:
        db.upsert_job(payload)
    except Exception:
        # SQLite is an observability/index layer; pipeline state remains the
        # authoritative recovery source if the index is temporarily locked.
        pass


def _job_event(job: Job, event: str, message: str, level: str = "INFO", data: dict | None = None) -> None:
    """Record a user-facing job event without affecting translation flow.

    ``data`` is stored in ``job_events.data_json`` so the monitor can show a
    machine-readable reason (``error_code``, ``action``, remaining chunks)
    next to the human message instead of a single opaque sentence.
    """
    try:
        db.record_event(job.id, level, event, message, recoverable=level != "ERROR", data=data)
    except Exception:
        pass


def _rescue_job(job: Job) -> Path:
    """Create a portable snapshot of all currently recoverable job state."""
    rescue_path = user_output_dir(job.user_id) / f"{job.id}_rescue.zip"
    candidates = [JOB_META_DIR / f"{job.id}.json", job.input_path]
    if job.output_path:
        candidates.append(job.output_path)
    if job.paths:
        candidates.extend(Path(value) for value in job.paths.values())
    with zipfile.ZipFile(rescue_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        seen = set()
        for candidate in candidates:
            if not candidate.exists():
                continue
            files = candidate.rglob("*") if candidate.is_dir() else [candidate]
            for file_path in files:
                if not file_path.is_file():
                    continue
                resolved = file_path.resolve()
                if resolved in seen:
                    continue
                seen.add(resolved)
                archive.write(file_path, f"project/{file_path.name}")
        # How this job was chunked, so the import can say *why* it cannot be
        # replayed rather than only that it cannot.
        #
        # Chunk ids are positional, so an archive without its settings is a
        # puzzle. A real one from 2026-09-24 carried 166 chunks, and no budget of
        # today's chunker produces 166 -- it ran before the semantic chunker
        # existed. The count was the only clue available; the settings are better,
        # and the cost of writing them is a hundred bytes.
        chunking = get_chunking_config()
        archive.writestr(
            "project/chunking.json",
            json.dumps(
                {
                    "semantic_chunking": bool(chunking.get("semantic_chunking")),
                    "chunk_max_tokens": int(chunking.get("chunk_max_tokens") or 1200),
                    "chunk_context_window": int(chunking.get("chunk_context_window") or 2),
                    "created_at": now(),
                },
                ensure_ascii=False,
            ),
        )
    _job_event(job, "rescue_created", "نسخهٔ نجات پروژه ساخته شد.")
    return rescue_path


def _library_book_for_job(job: Job) -> int | None:
    row = db.fetch_one(
        "SELECT book_id FROM files WHERE job_id=? AND user_id=? ORDER BY id LIMIT 1",
        (job.id, int(job.user_id)),
    )
    return int(row["book_id"]) if row and row.get("book_id") else None


def _ensure_library_source(job: Job) -> int:
    existing = _library_book_for_job(job)
    if existing:
        return existing
    timestamp = now()
    title = Path(job.filename).stem.replace("_", " ").strip() or job.filename
    book_id = db.execute(
        "INSERT INTO library_books(user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
        (int(job.user_id), title, timestamp, timestamp),
    )
    db.execute("INSERT INTO files(user_id, job_id, book_id, path, kind, display_name, extension, mime_type, language, size_bytes, is_readable, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", (int(job.user_id), job.id, book_id, str(job.input_path), "original", job.filename, job.filetype, mimetypes.guess_type(job.filename)[0] or "application/octet-stream", job.source_language, job.file_size, int(job.filetype == "epub"), timestamp))
    _store_book_cover(int(book_id), job.input_path, int(job.user_id))
    return int(book_id)


def _store_book_cover(book_id: int, source: Path, user_id: int = 1) -> str | None:
    """Extract a cover for a book and record its URL. Best-effort by design."""
    try:
        cover_file = book_covers.extract_cover(
            Path(source), user_covers_dir(user_id) / str(int(book_id))
        )
    except Exception:
        return None
    if cover_file is None:
        return None
    url = book_covers.cover_url(book_id, cover_file.suffix)
    try:
        db.execute(
            "UPDATE library_books SET cover_path=?, updated_at=? WHERE id=? AND user_id=?",
            (url, now(), int(book_id), int(user_id)),
        )
    except Exception:
        return None
    return url


def _register_library_output(job: Job) -> None:
    if not job.output_path or not job.output_path.is_file():
        return
    book_id = _ensure_library_source(job)
    digest = hashlib.sha256()
    with job.output_path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    timestamp = now()
    db.execute(
        "UPDATE library_books SET updated_at=? WHERE id=? AND user_id=?",
        (timestamp, book_id, int(job.user_id)),
    )
    db.execute("INSERT INTO files(user_id, job_id, book_id, path, kind, display_name, extension, mime_type, language, size_bytes, checksum, is_readable, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM files WHERE job_id=? AND kind=? AND user_id=?)", (int(job.user_id), job.id, book_id, str(job.output_path), "translated", job.output_path.name, job.filetype, mimetypes.guess_type(job.output_path.name)[0] or "application/octet-stream", job.target_language, job.output_path.stat().st_size, digest.hexdigest(), int(job.filetype == "epub"), timestamp, job.id, "translated", int(job.user_id)))


def _restored_job_owner(data: dict) -> int:
    """Resolve a restored job's owner.

    Snapshots written before jobs became user-scoped carry no ``user_id``.
    Blindly falling back to user 1 parks every restored book under an owner
    nobody is signed in as, so both ``/api/jobs`` and the reader (which
    filter on the session's user) stop seeing it -- the book lists in the
    library but opening it 404s forever. Prefer the snapshot, then the
    authoritative DB row, and only then the legacy single-user default.
    """
    snapshot = data.get("user_id")
    if snapshot:
        return int(snapshot)
    try:
        row = db.fetch_one("SELECT user_id FROM jobs WHERE id=?", (str(data.get("id") or ""),))
    except Exception:  # the observability index must not block recovery
        row = None
    return int((row or {}).get("user_id") or 1)


def _backfill_job_owner(metadata_path: Path, data: dict, owner: int) -> None:
    """Persist a resolved owner so a later restore cannot lose it again."""
    try:
        payload = dict(data)
        payload["user_id"] = owner
        temporary = metadata_path.with_suffix(f".{uuid.uuid4().hex}.tmp")
        with temporary.open("w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
            handle.flush()
        temporary.replace(metadata_path)
    except OSError:
        pass


def restore_jobs() -> None:
    """Restore jobs from metadata and mark interrupted work resumable."""
    recover = []
    # Materialised: the loop rewrites snapshots in place, and a lazily
    # iterated directory on Windows may skip entries it sees change.
    for metadata_path in sorted(JOB_META_DIR.glob("*.json")):
        try:
            data = json.loads(metadata_path.read_text(encoding="utf-8"))
            input_path = Path(data["input_path"])
            output_path = Path(data["output_path"]) if data.get("output_path") else None
            input_present = input_path.exists()
            # A finished book must stay readable after its uploaded source is
            # pruned (the reader serves the translated EPUB, not the input).
            # Skip the snapshot only when neither file survives.
            if not input_present and not (output_path and output_path.is_file()):
                continue
            job = Job(data["id"], data["filename"], input_path, data["filetype"], data["file_size"],
                data.get("options", {}), data["source_language"], data["target_language"],
                data["model"], data["mode"], data.get("status", "failed"), data.get("created_at", now()),
                data.get("started_at"), data.get("updated_at", now()), data.get("updated_at", now()),
                data.get("pipeline_job_id"), data.get("paths"), io.StringIO(), threading.Event(),
                output_path, data.get("error"), False,
                data.get("progress", {"completed": 0, "total": 0}),
                assets=data.get("assets") or {}, qa_report=data.get("qa_report"),
                quality=data.get("quality"), style=data.get("style", "literary"))
            owner = _restored_job_owner(data)
            job.user_id = owner
            if not data.get("user_id"):
                _backfill_job_owner(metadata_path, data, owner)
            job.estimated_cost = float(data.get("estimated_cost") or 0.0)
            job.queued_at = data.get("queued_at")
            resumable = False
            was_active = job.status in {"queued", "running"}
            if was_active:
                # Resuming re-reads the source, so a pruned upload cannot be
                # continued -- report it instead of queueing a doomed run.
                resumable = bool(job.pipeline_job_id) and input_present
                job.status = "paused" if resumable else "failed"
                job.error = None if resumable else (
                    "The uploaded source file is missing, so this job cannot be resumed."
                    if job.pipeline_job_id else "Job stopped before a resumable state was created."
                )
            JOBS[job.id] = job
            try:
                _ensure_library_source(job)
                if job.status == "completed":
                    _register_library_output(job)
            except Exception:
                pass
            if resumable and job.filetype == "epub":
                recover.append(job)
        except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError):
            continue
    for job in recover:
        _scheduler().submit(job, resume=True)


def _safe_filename(name: str) -> str:
    return "".join(char if char.isalnum() or char in "._- " else "_" for char in Path(name).name)


def _friendly_error(error: Exception) -> str:
    if isinstance(error, account_billing.InsufficientCredit):
        return "اعتبار حساب تمام شد. از پنل حساب اعتبار شارژ کنید و سپس دکمهٔ «ادامه» را بزنید."
    text = str(error).lower()
    if "missing 'openai" in text or "api configuration" in text or "api_key" in text:
        return "کلید یا Base URL سرویس ترجمه تنظیم نشده است. از پنل کاربری ← تنظیمات سرویس ترجمه آن را وارد کنید."
    if "401" in text or "unauthorized" in text:
        return "کلید Provider پذیرفته نشد (401). این کلید با API Keyهای حساب کاربری تفاوت دارد."
    if "403" in text or "forbidden" in text:
        return "سرویس دسترسی را رد کرد (403). اعتبار حساب، مجوز مدل یا Firewall را بررسی کنید."
    if "404" in text or "not found" in text:
        return "Base URL یا مدل پیدا نشد (404). آدرس سازگار معمولاً باید به /v1 ختم شود."
    if "429" in text or "rate limit" in text:
        return "سقف درخواست‌های API پر شده است؛ کمی بعد دوباره ادامه دهید."
    if "10013" in text or "permissionerror" in text:
        return "ویندوز دسترسی شبکهٔ برنامه را مسدود کرده است (WinError 10013). برنامه را در Firewall مجاز کنید."
    if "timeout" in text or "timed out" in text:
        return "پاسخ Provider بیش از حد طول کشید؛ اینترنت یا وضعیت سرویس را بررسی کنید."
    if "connection" in text or "network" in text:
        return "ارتباط با Provider برقرار نشد. اینترنت، Firewall و Base URL را بررسی کنید."
    detail = str(error).strip()
    if detail:
        return f"ترجمه به‌دلیل خطای غیرمنتظره متوقف شد ({type(error).__name__}): {detail[:200]}"
    return "ترجمه به‌دلیل خطای غیرمنتظره متوقف شد."


def _describe_job_error(job: Job, error: Exception) -> tuple[str, str, dict]:
    """Return ``(user_message, error_code, event_data)`` for a job that stopped.

    Running out of credit is not a bug: every remaining chunk would be an
    unpaid provider call, so the job must stop. But it stops as a *resumable
    pause* with an actionable message, not a generic "failed", so a top-up
    followed by Resume continues from the last committed chunk. Every other
    error keeps the failure path but now carries a code and a hint for the log.
    """
    if isinstance(error, account_billing.InsufficientCredit):
        completed = int(job.progress.get("completed") or 0)
        total = int(job.progress.get("total") or 0)
        remaining = max(0, total - completed) if total else 0
        if total:
            message = (
                f"اعتبار حساب تمام شد؛ {completed} از {total} چانک ترجمه شد و "
                f"{remaining} چانک باقی مانده است. از پنل حساب اعتبار شارژ کنید و سپس "
                "دکمهٔ «ادامه» را بزنید تا ترجمه از همین نقطه ادامه پیدا کند."
            )
        else:
            message = (
                "اعتبار حساب تمام شد. از پنل حساب اعتبار شارژ کنید و سپس دکمهٔ «ادامه» را بزنید."
            )
        return message, "insufficient_credit", {
            "error_code": "insufficient_credit",
            "action": "top_up_and_resume",
            "category": "api",
            "completed": completed,
            "total": total,
            "remaining": remaining,
        }
    category = _error_category(job, error)
    return _friendly_error(error), "translation_error", {
        "error_code": "translation_error",
        "action": "check_provider_settings",
        "category": category,
        "exception": type(error).__name__,
    }


def _error_category(job: Job, error: BaseException) -> str:
    """Classify a failed job for the diagnostics page.

    The pipeline does not tag its exceptions, so this is a deliberate
    heuristic: the exception type first (provider SDK errors are named), then
    the file type plus a few stage words. A misclassification costs a filter
    chip, not correctness; the message and job link are unchanged.
    """
    name = type(error).__name__.lower()
    text = str(error).lower()
    if any(token in name for token in ("api", "rate", "connection", "timeout", "authentication", "permission")):
        return "api"
    if job.filetype == "pdf" and any(
        token in text or token in name
        for token in ("pdf", "ghostscript", "render", "ocr", "pymupdf", "fitz", "page")
    ):
        return "pdf"
    if job.filetype == "epub" and any(
        token in text or token in name
        for token in ("epub", "zip", "chapter", "xml", "html", "badzipfile")
    ):
        return "epub"
    return "crash"


def _error_event_name(data: dict) -> str:
    return {
        "api": "api_error",
        "pdf": "pdf_render_failed",
        "epub": "epub_parse_failed",
        "crash": "job_crash",
    }.get(str(data.get("category") or ""), "failed")


def _candidate_provider_config(payload: dict) -> tuple[dict[str, str], str]:
    """Build a candidate provider config without mutating the saved config."""
    saved = read_config_safe()
    provider = saved.get("openai", {}) or {}
    base_url = normalize_base_url(payload.get("base_url") or provider.get("base_url") or DEFAULT_BASE_URL)
    api_key = str(payload.get("api_key") or provider.get("api_key") or "").strip()
    model = str(payload.get("default_model") or saved.get("translation", {}).get("default_model") or DEFAULT_MODEL).strip()
    if not api_key:
        raise ValueError("کلید Provider وارد نشده است.")
    return {"api_key": api_key, "base_url": base_url}, model


def _verify_provider_config(config: dict[str, str], model: str) -> dict:
    """Verify connectivity and report whether the selected model is listed."""
    response = OpenAI(**config).models.list()
    model_ids = [str(item.id) for item in (getattr(response, "data", []) or []) if getattr(item, "id", None)]
    return {
        "message": "اتصال سرویس ترجمه برقرار است",
        "base_url": config["base_url"],
        "models": len(model_ids),
        "selected_model": model,
        "model_available": not model_ids or model in model_ids,
    }


def _update_progress(job: Job) -> None:
    if not job.paths:
        return
    try:
        sync_book(db, job.paths, int(job.user_id))
    except Exception:
        pass
    try:
        previous = (job.progress["completed"], job.progress["total"])
        chunks = Path(job.paths["chunks_file"])
        translations = Path(job.paths["translations_file"])
        chapter_map: dict = {}
        if chunks.exists():
            with chunks.open(encoding="utf-8") as file:
                payload = json.load(file)
                job.progress["total"] = len(payload.get("chunks", []))
                chapter_map = payload.get("chapter_map") or {}
        completed_ids: set[str] = set()
        if translations.exists():
            with translations.open(encoding="utf-8") as file:
                completed_ids = {str(key) for key in json.load(file)}
                job.progress["completed"] = len(completed_ids)
        # Pages are a PDF concept. chapter_map maps each chunk to the page it
        # came from, so a page counts as done only when every chunk cut from it
        # is translated -- otherwise a half-translated page would be reported
        # as finished.
        if job.filetype == "pdf" and chapter_map:
            per_page: dict[str, int] = {}
            done_per_page: dict[str, int] = {}
            for chunk_id, entry in chapter_map.items():
                page = str(entry.get("item")) if isinstance(entry, dict) and entry.get("item") else None
                if not page:
                    continue
                per_page[page] = per_page.get(page, 0) + 1
                if str(chunk_id) in completed_ids:
                    done_per_page[page] = done_per_page.get(page, 0) + 1
            job.pages_total = len(per_page)
            job.pages_completed = sum(
                1 for page, total in per_page.items() if done_per_page.get(page, 0) >= total
            )
        if previous != (job.progress["completed"], job.progress["total"]):
            job.last_activity = job.updated_at = now()
    except (OSError, json.JSONDecodeError, KeyError, TypeError):
        pass


def _on_pipeline_started(job: Job, pipeline_job_id: str, paths: dict) -> None:
    snapshot_path = Path(paths['job_dir']) / 'glossary.json'
    if not snapshot_path.exists():
        _atomic_json(snapshot_path, json.loads(job.options.get('glossary_snapshot', '{}')))
    with JOBS_LOCK:
        job.pipeline_job_id = pipeline_job_id
        job.paths = {key: str(value) for key, value in paths.items()}
        job.started_at = job.started_at or now()
        job.last_activity = job.updated_at = now()
        _persist_job(job)


def _run_job(job: Job, *, resume: bool = False) -> None:
    """Run one job on a scheduler slot, with its own log stream."""
    register_events(
        job.log,
        lambda event, message, level, data: _job_event(job, event, message, level, data),
        usage={"user_id": int(job.user_id), "job_id": job.id, "stage": "translate"},
    )
    with capture_job_log(job.log):
        try:
            job.status = "running"
            job.started_at = job.started_at or now()
            job.last_activity = job.updated_at = now()
            _persist_job(job)
            _job_event(job, "resumed" if resume else "started", "ترجمه از آخرین نقطهٔ سالم ادامه یافت." if resume else "ترجمه شروع شد.")
            # One gate and one limiter for every job: a per-job budget would
            # double the provider traffic as soon as two books run together.
            client = GatedClient(OpenAI(**get_openai_config()), shared_gate(), job.stop_event)
            output_name = f"{job.input_path.stem}_{job.options['to_lang'].lower()}_{job.options['model']}.{job.filetype}"
            job.output_path = user_output_dir(job.user_id) / f"{job.id}_{output_name}"
            prompt = job.options["prompt"] or get_default_prompt(job.options["from_lang"], job.options["to_lang"], job.filetype)
            if job.options.get("preserve_voice", "true") == "true":
                prompt = with_author_voice(prompt)
            mode = "resume" if resume else job.mode
            print(f"Starting web job {job.id}")
            if job.options.get("calibration_id"):
                from app.calibration.routes import get_service
                from app.calibration.runner import run_calibrated_job
                manifest = run_calibrated_job(get_service(int(job.user_id)), job,
                    lambda pipeline_id, paths: _on_pipeline_started(job, pipeline_id, paths),
                    lambda: _update_progress(job))
            else:
                manifest = translate(client=client, input_path=job.input_path, output_path=job.output_path,
                    from_lang=job.options["from_lang"], to_lang=job.options["to_lang"], mode=mode,
                    model=job.options["model"], resume_job_id=job.pipeline_job_id if resume else None,
                    debug=not get_storage_config()["auto_cleanup"], filetype=job.filetype,
                    output_formats=job.options.get("outputs"), translation_prompt=prompt, stop_event=job.stop_event,
                    style_preset=job.style,
                    fallback_model=job.options.get("fallback_model"),
                    user_id=int(job.user_id),
                    log_sink=job.log,
                    rate_limiter=shared_rate_limiter(),
                    on_job_started=lambda pipeline_id, paths: _on_pipeline_started(job, pipeline_id, paths))
            _update_progress(job)
            job.status = "cancelled" if job.cancel_requested else ("paused" if job.stop_event.is_set() else ("completed" if job.output_path.exists() else "failed"))
            if job.status == "completed":
                _register_library_output(job)
                _settle_job_chunks(job)
                if manifest:
                    job.assets = {name: str(path) for name, path in (manifest.get("generated") or {}).items()}
                    job.qa_report = manifest.get("qa_report")
                    job.quality = manifest.get("quality")
                    job.style = manifest.get("style", "literary")
            job.last_activity = job.updated_at = now()
            _persist_job(job)
            _job_event(job, job.status, "ترجمه با موفقیت تکمیل شد." if job.status == "completed" else "ترجمه در نقطهٔ امن متوقف شد.")
            if job.status == "paused":
                print("Job paused safely. Use Resume to continue from saved progress.")
        except KeyboardInterrupt:
            # A cooperative stop (user pressed Stop, or the provider gate
            # aborted a wait) is a safe pause with resumable state, never a
            # failure. TranslationStopped subclasses KeyboardInterrupt.
            _update_progress(job)
            job.status = "cancelled" if job.cancel_requested else "paused"
            job.error = None
            job.last_activity = job.updated_at = now()
            _persist_job(job)
            _job_event(job, job.status, "ترجمه به‌درخواست کاربر متوقف شد؛ از همین نقطه قابل ادامه است.")
        except BaseException as exc:
            _update_progress(job)
            message, code, data = _describe_job_error(job, exc)
            if code == "insufficient_credit":
                # Pause, not fail: every committed chunk is safe and a resume
                # after a top-up continues exactly where it stopped instead of
                # failing again on the first unit.
                job.status, job.error = "paused", message
                job.last_activity = job.updated_at = now()
                _persist_job(job)
                _job_event(job, "paused", message, "WARNING", data)
                print(f"Job paused (insufficient credit): {message}")
            else:
                job.status, job.error = "failed", message
                job.last_activity = job.updated_at = now()
                _persist_job(job)
                _job_event(job, _error_event_name(data), message, "ERROR", data)
            traceback.print_exc()
        finally:
            unregister_events(job.log)
            if job.options.get("calibration_id"):
                from app.calibration.routes import get_service
                state = {"completed": "COMPLETED", "cancelled": "CANCELLED", "paused": "PAUSED", "failed": "FAILED"}.get(job.status, "FULL_PROCESSING")
                get_service(int(job.user_id)).store.change(job.options["calibration_id"], lambda s: s.update(state=state))


_CHUNK_FLAG_MARKERS = ("{NOTE", "{BOUNDARY_WARNING", "{WARNING")


def _job_chunks_payload(job: Job | None) -> dict:
    """Return per-chunk source/target rows for the job-monitor Chunks tab.

    Reads the durable pipeline files written after every chunk, so the monitor
    reflects exactly the state that a resume would continue from. Chapter
    labels are resolved from ``chunks.json`` when the map is available.
    """
    if job is None:
        return {"error": "کار موردنظر پیدا نشد."}
    if not job.paths:
        return {"items": [], "total": 0, "available": False, "translated": 0}
    chunks_path = Path(job.paths["chunks_file"])
    translations_path = Path(job.paths["translations_file"])
    if not chunks_path.is_file():
        return {"items": [], "total": 0, "available": False, "translated": 0}
    try:
        with chunks_path.open(encoding="utf-8") as handle:
            payload = json.load(handle)
        translations: dict[str, str] = {}
        if translations_path.is_file():
            with translations_path.open(encoding="utf-8") as handle:
                translations = {str(k): v for k, v in json.load(handle).items()}
    except (OSError, json.JSONDecodeError):
        return {"items": [], "total": 0, "available": False, "translated": 0}
    chapter_map = payload.get("chapter_map") or {}
    items = []
    for chunk_id, source in deduplicate_chunks(payload.get("chunks", [])):
        key = str(chunk_id)
        target = translations.get(key, "")
        entry = chapter_map.get(key) or {}
        items.append({
            "id": key,
            "chapter": str(entry.get("item", "")) if isinstance(entry, dict) else "",
            "source": source,
            "target": target,
            "flagged": any(marker in (target or "") or marker in (source or "") for marker in _CHUNK_FLAG_MARKERS),
        })
    return {"items": items, "total": len(items), "available": True, "translated": len(translations)}


def _book_source_chunks(book_id: int, user_id: int = 1) -> tuple[list, dict]:
    """Locate the newest chunk/translation state for a user's book.

    The proposal samples the same durable files the pipeline reads, so it sees
    exactly the text a translation would. Falls back to any job that holds
    paths for the book.
    """
    with JOBS_LOCK:
        candidates = [job for job in JOBS.values()
                      if job.paths and int(job.user_id) == int(user_id)]
    for job in candidates:
        if _library_book_for_job(job) != book_id:
            continue
        _update_progress(job)
        chunks_path = Path(job.paths["chunks_file"])
        if not chunks_path.is_file():
            continue
        try:
            with chunks_path.open(encoding="utf-8") as handle:
                raw = json.load(handle)
            translations = {}
            translations_path = Path(job.paths["translations_file"])
            if translations_path.is_file():
                with translations_path.open(encoding="utf-8") as handle:
                    translations = {str(k): v for k, v in json.load(handle).items()}
        except (OSError, json.JSONDecodeError):
            continue
        return deduplicate_chunks(raw.get("chunks", [])), translations
    return [], {}


def _generate_proposal(book_id: int, body: dict, user_id: int = 1) -> dict:
    """Build a draft glossary from samples across the book. One LLM call."""
    source = str(body.get("from_lang", "EN"))
    target = str(body.get("to_lang", "FA"))
    origin = str(body.get("origin", "preflight")).lower()
    if origin not in PROPOSAL_ORIGINS:
        raise ValueError("نوع پیشنهاد نامعتبر است.")
    model = str(body.get("model") or DEFAULT_MODEL).strip()
    if not model:
        raise ValueError("مدل نامعتبر است.")

    # Pre-dispatch ledger guard: one paid LLM call leaves from here.
    account_billing.check_credit(int(user_id or 1), 1)

    chunks, translations = _book_source_chunks(book_id, user_id)
    if not chunks:
        raise LookupError(
            "برای این کتاب هنوز بخشی ساخته نشده. اول یک‌بار ترجمه را شروع و متوقف کنید "
            "تا متن کتاب آمادهٔ نمونه‌برداری شود."
        )

    client = OpenAI(**get_openai_config())
    if origin == "postrun":
        existing = get_glossary(db, book_id, source, target)["terms"]
        terms = propose_unapproved(
            client, chunks, translations, model, source, target,
            existing_terms=existing,
        )
    else:
        terms = propose_terms(client, chunks, model, source, target)
    return save_proposal(db, book_id, source, target, terms, origin)


def _approve_proposal(book_id: int, body: dict) -> dict:
    """Fold the user's decisions into the live glossary.

    A proposal is a draft. Only terms the user ticked are promoted, and the
    draft is cleared afterwards so the review panel does not offer the same
    suggestions twice.
    """
    source = str(body.get("from_lang", "EN"))
    target = str(body.get("to_lang", "FA"))
    origin = str(body.get("origin", "preflight")).lower()
    approved = body.get("approved")
    if not isinstance(approved, list) or any(not isinstance(item, str) for item in approved):
        raise ValueError("فهرست اصطلاحات تأییدشده نامعتبر است.")

    proposal = get_proposal(db, book_id, source, target, origin)
    current = get_glossary(db, book_id, source, target)
    wanted = {key for key in (_glossary_key(term) for term in approved)}
    merged = merge_approved(proposal["terms"], current["terms"], wanted)
    result = save_glossary(db, book_id, {
        "source_language": source,
        "target_language": target,
        "version": current["version"],
        "terms": merged,
    })
    clear_proposal(db, book_id, source, target, origin)
    return {**result, "proposal_origin": origin,
            "approved_count": len(wanted)}


def model_select_html(page: str) -> str:
    """Stamp the model dropdown for the current config, at request time.

    The dropdown used to be a hand-written list in the page template with the
    preselected option baked in when the file was written. Changing
    config.yaml then did nothing visible, which is how the form could say
    "luna" while the pipeline sent "terra".

    Rewriting the ``selected`` attribute per request keeps the two honest: the
    list comes from SUPPORTED_MODELS, and the preselection comes from
    config.yaml. Only the attribute changes, so the option order and labels
    stay exactly as authored.

    Scoped to the ``name="model"`` select on purpose: a page-wide rewrite
    would strip the preselected option out of the mode and language dropdowns
    too, silently changing what those forms submit.
    """
    default_model = resolve_default_model()
    select_pattern = re.compile(r'(<select name="model"[^>]*>)(.*?)(</select>)', re.S)

    def rewrite(match):
        opening, body, closing = match.groups()
        # re.sub hands the callback a Match, so read the value off it rather
        # than re-matching the string.
        return opening + re.sub(
            r'(<option value="([^"]+)"[^>]*?)(>)',
            lambda option: option.group(1)
            + (" selected" if option.group(2) == default_model else "")
            + option.group(3),
            re.sub(r"\s+selected", "", body),
        ) + closing

    return select_pattern.sub(rewrite, page, count=1)


def _job_payload(job: Job) -> dict:
    _update_progress(job)
    total, completed = job.progress["total"], job.progress["completed"]
    elapsed_seconds = 0
    if job.started_at:
        try: elapsed_seconds = max(0, (datetime.now(UTC) - datetime.fromisoformat(job.started_at)).total_seconds())
        except ValueError: pass
    rate = completed / elapsed_seconds if completed and elapsed_seconds else 0
    eta_seconds = round((total - completed) / rate) if rate and total > completed else 0
    inactive_seconds = 0
    try: inactive_seconds = max(0, (datetime.now(UTC) - datetime.fromisoformat(job.updated_at)).total_seconds())
    except ValueError: pass
    queue_wait_seconds = 0.0
    if job.queued_at:
        try:
            wait_until = datetime.fromisoformat(job.started_at) if job.started_at else datetime.now(UTC)
            queue_wait_seconds = max(0.0, (wait_until - datetime.fromisoformat(job.queued_at)).total_seconds())
        except ValueError:
            pass
    health = "red" if job.status == "failed" or (job.status == "running" and inactive_seconds > 600) else "yellow" if job.status in {"queued", "paused", "stopping"} or (job.status == "running" and inactive_seconds > 120) else "green"
    result = {"id": job.id, "filename": job.filename, "filetype": job.filetype.upper(), "file_size": job.file_size,
        "source_language": job.source_language, "target_language": job.target_language, "model": job.model, "mode": job.mode,
        "status": job.status, "created_at": job.created_at, "started_at": job.started_at, "updated_at": job.updated_at, "last_activity": job.updated_at, "output_path": str(job.output_path) if job.output_path else None,
        "progress": {"completed": completed, "total": total, "percent": round(completed * 100 / total) if total else 0},
        "health": health, "eta_seconds": eta_seconds, "chunks_per_minute": round(rate * 60, 2),
        "queued_at": job.queued_at, "queue_wait_seconds": round(queue_wait_seconds, 1),
        "log": job.log.getvalue(), "error": job.error,
        "can_stop": job.status in {"queued", "running"},
        "can_cancel": job.status in {"queued", "running", "paused"},
        "can_resume": job.status in {"paused", "failed"} and bool(job.pipeline_job_id) and job.filetype == "epub"}
    result["rescue"] = f"/downloads/rescue/{job.id}"
    result["assets"] = dict(job.assets or {})
    result["qa_report"] = job.qa_report
    result["quality"] = job.quality
    result["style"] = job.style
    if job.status == "completed" and job.output_path:
        result["download"] = f"/downloads/{job.id}"
        result["asset_downloads"] = {name: f"/downloads/{job.id}/{name}" for name in (job.assets or {})}
        # The preview of the same files, served inline by the app instead of
        # downloaded. A client that renders `asset_downloads` gets a download
        # button; one that renders these gets a "look at it first" button.
        result["preview"] = f"/preview/{job.id}"
        result["asset_previews"] = {name: f"/preview/{job.id}/{name}" for name in (job.assets or {})}
        if job.filetype == "epub":
            result["reader"] = f"/reader/{job.id}"
    return result


def dashboard_summary(user_id: int = 1) -> dict:
    """Return the lightweight aggregate used by the future dashboard sidebar."""
    with JOBS_LOCK:
        jobs = [job for job in JOBS.values() if int(job.user_id) == int(user_id)]
    counts = {
        "active_jobs": sum(job.status in {"queued", "running"} for job in jobs),
        "paused_jobs": sum(job.status == "paused" for job in jobs),
        "completed_jobs": sum(job.status == "completed" for job in jobs),
        "failed_jobs": sum(job.status == "failed" for job in jobs),
        "total_books": len({str(job.input_path) for job in jobs}),
    }
    config = read_config_safe().get("openai", {})
    api_status = "ready" if config.get("api_key") and config.get("base_url") else "not_configured"
    storage_free = shutil.disk_usage(ensure_dir("data")).free
    # Token usage is not persisted by the provider layer yet; returning zero
    # is explicit and avoids presenting an invented cost to the user.
    return {
        **counts,
        "storage_free": storage_free,
        "api_status": api_status,
        "estimated_cost": 0.0,
    }


def _library_user_id(token: str = "") -> int:
    """User id for library reads/writes.

    Authenticated callers get their own id; everyone else falls back to the
    first user (or 1). Loopback-justified for the current local build — the
    scoping itself is Phase-A-shaped, only the fallback dies at launch.
    """
    try:
        user = user_from_token(db, token)
    except Exception:
        user = None
    if user:
        return int(user["id"])
    return book_shelves.resolve_user_id(db)


def _safe_zip_name(value: str) -> str:
    """One path-safe component for a download archive.

    Book titles and file names come from users and can carry ``/``, ``..`` or
    control characters; an archive that stores them verbatim invites a path
    traversal on extraction, so every component is flattened first.
    """
    cleaned = re.sub(r'[\\/:*?"<>|\r\n\t]+', "_", str(value or "")).strip().strip(".")
    return (cleaned or "book")[:120]


def library_summary(query: str = "", user_id: int | None = None) -> dict:
    params = parse_qs(query)
    search = params.get("q", [""])[0].strip().lower()
    status_filter = params.get("status", [""])[0].strip().lower()
    type_filter = params.get("type", [""])[0].strip().lower()
    shelf_filter = params.get("shelf", [""])[0].strip().lower()
    tag_filter = book_shelves.normalize_tag(params.get("tag", [""])[0]) if params.get("tag") else ""
    if shelf_filter and shelf_filter not in book_shelves.SHELVES:
        shelf_filter = ""
    # ``scope=content`` widens the search box from the title to the translated
    # text (the chunk store). Anything else is title-only, which is what the
    # endpoint has always done.
    scope = params.get("scope", ["title"])[0].strip().lower()
    if scope != "content":
        scope = "title"
    model_filter = params.get("model", [""])[0].strip()
    since = params.get("since", [""])[0].strip()[:10]
    until = params.get("until", [""])[0].strip()[:10]
    sort_key = params.get("sort", ["updated"])[0].strip().lower()
    if sort_key not in {"updated", "created", "title", "size", "cost", "progress"}:
        sort_key = "updated"
    uid = user_id if user_id is not None else book_shelves.resolve_user_id(db)
    archived_mode = status_filter == "archived"
    archived_flag = 1 if archived_mode else 0
    books = db.fetch_all(f"SELECT * FROM library_books WHERE user_id=? AND archived={archived_flag} ORDER BY updated_at DESC", (uid,))
    # Batch the per-book reads into one query per table. Database opens a
    # fresh SQLite connection per fetch (~0.9ms with WAL + RLock), so the old
    # per-book queries cost ~2.2s at 800+ books; batched they cost ~1ms with
    # identical results (same filters, same ordering).
    shelf_by_book = {row["book_id"]: row["shelf"] for row in db.fetch_all("SELECT book_id, shelf FROM book_shelves WHERE user_id=?", (uid,))}
    tags_by_book: dict[int, list[str]] = {}
    for row in db.fetch_all("SELECT book_id, tag FROM book_tags WHERE user_id=? ORDER BY book_id, tag", (uid,)):
        tags_by_book.setdefault(row["book_id"], []).append(row["tag"])
    files_by_book: dict[int, list[dict]] = {}
    for row in db.fetch_all(f"SELECT * FROM files WHERE user_id=? AND archived={archived_flag} ORDER BY book_id, CASE kind WHEN 'translated' THEN 0 ELSE 1 END, id", (uid,)):
        files_by_book.setdefault(row["book_id"], []).append(row)
    # Full-text search inside the translated text is one query over the chunk
    # store, not a walk over chapter files, so `scope=content` stays a single
    # round trip however large the library is. `LIKE` is ASCII
    # case-insensitive, and `search` is already lowercased.
    content_hits: set[int] = set()
    if search and scope == "content":
        hit_rows = db.fetch_all(
            "SELECT DISTINCT f.book_id AS book_id FROM job_chunks c "
            "JOIN files f ON f.job_id = c.job_id "
            "WHERE f.user_id=? AND f.archived=? AND c.translated_text LIKE ?",
            (uid, archived_flag, f"%{search}%"),
        )
        content_hits = {int(row["book_id"]) for row in hit_rows if row["book_id"] is not None}
    items = []
    for book in books:
        if search and search not in book["title"].lower():
            # A title hit is always shown; `content` only adds books whose
            # translated text matches, so the box never hides a visible match.
            if not (scope == "content" and int(book["id"]) in content_hits):
                continue
        if since and str(book.get("updated_at") or "")[:10] < since:
            continue
        if until and str(book.get("updated_at") or "")[:10] > until:
            continue
        shelf = shelf_by_book.get(int(book["id"]))
        tags = tags_by_book.get(int(book["id"]), [])
        if shelf_filter and shelf != shelf_filter:
            continue
        if tag_filter and tag_filter not in tags:
            continue
        files = files_by_book.get(book["id"], [])
        variants = []
        statuses = []
        for file in files:
            if type_filter and file.get("extension", "").lower() != type_filter.lstrip("."):
                continue
            job = db.fetch_one("SELECT status, progress_completed, progress_total, source_language, target_language, model, error, estimated_cost FROM jobs WHERE id=? AND user_id=?", (file.get("job_id"), uid)) if file.get("job_id") else None
            status = (job or {}).get("status") or ("completed" if file["kind"] in {"original", "translated"} else "unknown")
            statuses.append(status)
            variant = {**file, "status": status, "progress": {"completed": (job or {}).get("progress_completed", 0), "total": (job or {}).get("progress_total", 0)}, "error": (job or {}).get("error"), "model": str((job or {}).get("model") or ""), "cost": round(float((job or {}).get("estimated_cost") or 0), 4)}
            if file.get("job_id") and file["kind"] == "translated":
                variant["download"] = f"/downloads/{file['job_id']}"
                if file.get("extension", "").lower() == "epub":
                    variant["reader"] = f"/reader/{file['job_id']}"
                job_object = JOBS.get(file["job_id"])
                if job_object is not None and int(job_object.user_id) != int(uid):
                    job_object = None
                assets = dict((job_object.assets or {}) if job_object else {})
                if assets:
                    versions = [{"name": "main", "download": f"/downloads/{file['job_id']}"}]
                    versions += [{"name": name, "download": f"/downloads/{file['job_id']}/{name}"} for name in sorted(assets)]
                    variant["versions"] = versions
            variants.append(variant)
        if not variants:
            continue
        variant_models = [str(v.get("model") or "") for v in variants if v.get("model")]
        if model_filter and model_filter not in variant_models:
            continue
        overall = "archived" if archived_mode else ("completed" if any(s == "completed" for s in statuses) else ("running" if any(s in {"queued", "running"} for s in statuses) else ("failed" if any(s == "failed" for s in statuses) else "available")))
        if status_filter and status_filter not in statuses and status_filter != overall:
            continue
        cover_path = book.get("cover_path")
        if not cover_path:
            # Backfill for books shelved before covers existed. One attempt
            # per listing at most; a miss simply keeps the initials tile.
            original = next((v for v in variants if v.get("kind") == "original" and Path(str(v.get("path", ""))).is_file()), None)
            if original is not None:
                cover_path = _store_book_cover(int(book["id"]), Path(str(original["path"])), uid)
        items.append({"id": book["id"], "title": book["title"], "author": book.get("author", ""), "cover_path": cover_path, "created_at": book["created_at"], "updated_at": book["updated_at"], "status": overall, "shelf": shelf, "tags": tags, "variants": variants, "size_bytes": sum(int(item.get("size_bytes", 0)) for item in variants), "translated": any(item["kind"] == "translated" for item in variants), "readable": any(item.get("reader") for item in variants), "model": variant_models[0] if variant_models else "", "cost": round(sum(float(v.get("cost") or 0) for v in variants), 4)})
    total = len(items)
    # Sorting happens after every filter so the order is over the whole set,
    # not the page: a client-side sort over one page would be wrong the moment
    # a library has a second page.
    def _progress_percent(item: dict) -> float:
        for variant in item["variants"]:
            if variant.get("kind") == "translated":
                total = int(variant.get("progress", {}).get("total") or 0)
                if total:
                    return round(int(variant.get("progress", {}).get("completed") or 0) * 100 / total)
        return 0

    if sort_key == "title":
        items.sort(key=lambda item: item["title"].lower())
    elif sort_key == "size":
        items.sort(key=lambda item: item["size_bytes"], reverse=True)
    elif sort_key == "cost":
        items.sort(key=lambda item: item["cost"], reverse=True)
    elif sort_key == "progress":
        items.sort(key=_progress_percent, reverse=True)
    elif sort_key == "created":
        items.sort(key=lambda item: item["created_at"], reverse=True)
    else:
        items.sort(key=lambda item: item["updated_at"], reverse=True)
    try: page, limit = max(1, int(params.get("page", [1])[0])), max(1, min(100, int(params.get("limit", [24])[0])))
    except ValueError: page, limit = 1, 24
    start = (page - 1) * limit
    return {"items": items[start:start + limit], "total": total, "page": page, "limit": limit, "storage": {"used": sum(item["size_bytes"] for item in items), "free": shutil.disk_usage(ensure_dir("data")).free}, "models": sorted({str(row["model"]) for row in db.fetch_all("SELECT DISTINCT model FROM jobs WHERE user_id=? AND model<>''", (uid,))})}


PAGE = r'''<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KALIMA</title><style>
@import url('https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800&display=swap');:root{--bg:#f4f7fb;--surface:#fff;--ink:#142033;--muted:#6d7a90;--line:#e3e9f2;--blue:#356df6;--purple:#7257e8;--cyan:#0ca6a6;--green:#08966c;--red:#e24a4a;--shadow:0 18px 55px rgba(38,57,93,.08)}*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(circle at 8% 0,#e6efff 0,transparent 32%),radial-gradient(circle at 96% 11%,#eee9ff 0,transparent 27%),var(--bg);font:15px Vazirmatn,Segoe UI,Tahoma,sans-serif;color:var(--ink)}.shell{max-width:1180px;margin:auto;padding:34px 22px 62px}.top{display:flex;align-items:center;justify-content:space-between;gap:18px;margin-bottom:26px}.brand{display:flex;align-items:center;gap:14px}.logo{width:49px;height:49px;border-radius:15px;display:grid;place-items:center;background:linear-gradient(140deg,var(--blue),var(--purple));color:#fff;font-size:25px;box-shadow:0 9px 24px #506ff466}.brand h1{font-size:22px;margin:0;font-weight:800}.brand p{margin:3px 0 0;color:var(--muted);font-size:13px}.api-pill{display:flex;align-items:center;gap:8px;background:#fff;border:1px solid var(--line);border-radius:999px;padding:8px 12px;color:var(--muted);font-size:12px;box-shadow:0 4px 16px #26395a0a}.dot{width:8px;height:8px;border-radius:50%;background:#aeb8c7}.dot.ready{background:var(--green);box-shadow:0 0 0 4px #12b9811b}.dot.error{background:var(--red)}.dashboard{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:20px}.card{background:rgba(255,255,255,.92);border:1px solid rgba(224,230,240,.9);border-radius:20px;box-shadow:var(--shadow)}.form-card{padding:27px}.side{display:grid;gap:20px;align-content:start}.side .card{padding:21px}.section-title{display:flex;justify-content:space-between;align-items:center;margin-bottom:23px}.section-title h2{font-size:18px;margin:0}.step{font-size:12px;color:var(--blue);background:#edf3ff;padding:5px 10px;border-radius:999px}.drop{position:relative;border:1.5px dashed #9ab4eb;background:linear-gradient(135deg,#f8faff,#f0f5ff);border-radius:15px;min-height:136px;display:grid;place-items:center;text-align:center;padding:18px;transition:.2s}.drop.drag{border-color:var(--blue);background:#eaf1ff}.drop input{position:absolute;inset:0;width:100%;opacity:0;cursor:pointer}.upload-icon{font-size:28px;color:var(--blue)}.drop strong{display:block;margin:5px 0 3px}.drop small{color:var(--muted)}.file-info{display:none;margin-top:12px;padding:10px 12px;background:#eff8f5;border-radius:9px;color:#166b55;font-size:13px}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:13px}label{display:block;font-size:13px;font-weight:700;margin:18px 0 7px}input,select,textarea{width:100%;font:inherit;border:1px solid #d9e1ed;border-radius:10px;padding:10px 12px;background:#fff;color:var(--ink)}input:focus,select:focus,textarea:focus{outline:0;border-color:var(--blue);box-shadow:0 0 0 3px #356df61a}textarea{resize:vertical;min-height:100px}.optional{font-weight:400;color:var(--muted)}.advanced{margin-top:17px}.advanced summary{cursor:pointer;color:var(--blue);font-weight:700;font-size:13px}.check{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:13px;margin-top:14px}.check input{width:auto;accent-color:var(--blue)}button{border:0;font:700 14px Vazirmatn,Segoe UI,sans-serif;cursor:pointer;border-radius:10px;padding:12px 15px;transition:.15s}button:hover:not(:disabled){filter:brightness(.97);transform:translateY(-1px)}button:disabled{cursor:not-allowed;opacity:.55}.primary{width:100%;margin-top:21px;color:#fff;background:linear-gradient(135deg,var(--blue),#5a62e8);box-shadow:0 10px 20px #4268d338}.secondary{background:#eef3ff;color:#2d5ed4}.danger{background:#fff0f0;color:#ca3636}.intro{display:flex;gap:11px;line-height:1.8;color:#506078;font-size:13px}.intro i{font-style:normal;display:grid;place-items:center;min-width:34px;height:34px;border-radius:10px;background:#eaf1ff;color:var(--blue)}.fact{display:flex;justify-content:space-between;padding:12px 0;border-bottom:1px solid var(--line);font-size:13px}.fact span{color:var(--muted)}.job{display:none;margin-top:20px;padding:23px}.job-head{display:flex;justify-content:space-between;align-items:flex-start;gap:15px}.job-name{font-weight:800;font-size:16px;word-break:break-word}.job-meta{margin-top:4px;color:var(--muted);font-size:12px}.chip{white-space:nowrap;font-size:12px;font-weight:700;border-radius:999px;padding:6px 10px;background:#f0f3f7;color:#687587}.chip.running{background:#eaf1ff;color:#2b62df}.chip.completed{background:#e6f8f1;color:#087d5c}.chip.stopped,.chip.finished{background:#fff5df;color:#a96b00}.chip.failed{background:#fff0f0;color:#c03636}.progress-row{display:flex;justify-content:space-between;margin:21px 0 8px;font-size:13px;font-weight:700}.progress-track{height:10px;background:#e9eef7;border-radius:99px;overflow:hidden}.progress-value{height:100%;width:0;border-radius:inherit;background:linear-gradient(90deg,var(--blue),var(--cyan));transition:width .45s}.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;margin-top:16px}.stat{background:#f8faff;border:1px solid #edf1f7;border-radius:11px;padding:10px}.stat span{display:block;color:var(--muted);font-size:11px;margin-bottom:3px}.stat strong{font-size:13px}.job-actions{display:flex;flex-wrap:wrap;gap:9px;margin-top:18px}.job-actions button,.download{padding:9px 12px;text-decoration:none;display:inline-block}.download{border-radius:10px;background:var(--green);color:#fff;font-size:13px;font-weight:700}.error{display:none;margin-top:14px;background:#fff2f2;color:#a93434;border:1px solid #ffd9d9;border-radius:10px;padding:11px;font-size:13px}.logs{margin-top:19px}.logs summary{cursor:pointer;color:var(--muted);font-weight:700;font-size:13px}.logs pre{direction:ltr;text-align:left;white-space:pre-wrap;max-height:280px;overflow:auto;background:#101827;color:#c9f8df;border-radius:11px;padding:13px;font:12px ui-monospace,Consolas,monospace}.small{font-size:12px;color:var(--muted)}@media(max-width:850px){.dashboard{grid-template-columns:1fr}.side{grid-template-columns:1fr 1fr}.top{align-items:flex-start}}@media(max-width:570px){.shell{padding:22px 13px}.top{display:block}.api-pill{display:inline-flex;margin-top:14px}.form-card{padding:19px}.grid2,.side,.stats{grid-template-columns:1fr}.job-head{display:block}.chip{display:inline-block;margin-top:10px}}
</style></head><body><main class="shell"><header class="top"><div class="brand"><div class="logo">__KALIMA_LOGO__</div><div><h1>KALIMA</h1><p>داشبورد ترجمهٔ امن EPUB و PDF</p></div></div><div class="api-pill"><i class="dot" id="api-dot"></i><span id="api-status">در حال بررسی تنظیمات API…</span><button class="secondary" id="verify-api" aria-label="بررسی اتصال provider" style="padding:5px 9px;font-size:11px">بررسی اتصال</button></div></header><div class="dashboard"><section><div class="card form-card"><div class="section-title"><h2>ترجمهٔ جدید</h2><span class="step">گام ۱ از ۱</span></div><form id="translate-form"><div class="drop" id="drop"><input required type="file" id="book" name="book" accept=".epub,.pdf"><div><div class="upload-icon">⇧</div><strong>کتاب را اینجا رها کنید یا انتخاب کنید</strong><small>فرمت‌های EPUB و PDF تا حداکثر ۱ گیگابایت</small></div></div><div class="file-info" id="file-info"></div><div class="grid2"><div><label>زبان مبدأ</label><select name="from_lang"><option value="EN" selected>انگلیسی</option><option value="FA">فارسی</option><option value="AR">عربی</option><option value="FR">فرانسوی</option><option value="DE">آلمانی</option><option value="ES">اسپانیایی</option><option value="IT">ایتالیایی</option><option value="RU">روسی</option><option value="TR">ترکی</option><option value="ZH">چینی</option><option value="JA">ژاپنی</option><option value="KO">کره‌ای</option></select></div><div><label>زبان مقصد</label><select name="to_lang"><option value="EN">انگلیسی</option><option value="FA" selected>فارسی</option><option value="AR">عربی</option><option value="FR">فرانسوی</option><option value="DE">آلمانی</option><option value="ES">اسپانیایی</option><option value="IT">ایتالیایی</option><option value="RU">روسی</option><option value="TR">ترکی</option><option value="ZH">چینی</option><option value="JA">ژاپنی</option><option value="KO">کره‌ای</option></select></div></div><div class="grid2"><div><label>مدل ترجمه</label><select name="model" aria-label="مدل ترجمه"><option value="gpt-5.6-terra">gpt-5.6-terra — High-quality translation model</option><option value="gpt-5.6-luna">gpt-5.6-luna — Primary translation model</option><option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite — Fast, lower-cost translation model</option><option value="deepseek-v4.1-flash">deepseek-v4.1-flash — Fast, low-cost DeepSeek translation model</option><option value="deepseek-v4.1-flash-low">deepseek-v4.1-flash-low — DeepSeek V4.1 Flash, low reasoning (fast)</option></select></div><div><label>حالت اجرا</label><select name="mode"><option value="">سریع (پیشنهادی)</option><option value="pdfbilingual">PDF دوزبانه</option></select></div></div><details class="advanced"><summary>تنظیمات پیشرفته و دستور ترجمه</summary><label>دستور ترجمه <span class="optional">(اختیاری)</span></label><textarea name="prompt" placeholder="خالی بگذارید تا دستور استاندارد برنامه استفاده شود."></textarea><label class="check"><input type="checkbox" name="debug" value="true" checked>نگهداری فایل‌های موقت برای ادامهٔ امن کار</label></details><button class="primary" id="submit" type="submit">شروع ترجمه</button></form></div><section class="card job" id="job"><div class="job-head"><div><div class="job-name" id="job-name"></div><div class="job-meta" id="job-meta"></div></div><span class="chip" id="chip">در انتظار</span></div><div class="progress-row"><span id="progress-label">در حال آماده‌سازی…</span><span id="percent">۰٪</span></div><div class="progress-track"><div class="progress-value" id="progress"></div></div><div class="stats"><div class="stat"><span>Chunk تکمیل‌شده</span><strong id="completed">۰</strong></div><div class="stat"><span>زمان شروع</span><strong id="started">—</strong></div><div class="stat"><span>آخرین فعالیت</span><strong id="activity">—</strong></div></div><div class="error" id="error"></div><div id="quality-box" style="display:none;margin-top:12px;padding:14px;background:#f0f7ff;border:1px solid #356df633;border-radius:12px"><div class="section-title"><h2>گزارش کیفیت</h2></div><div id="quality-content"></div></div><div class="job-actions"><button class="danger" hidden id="stop">توقف امن</button><button class="secondary" hidden id="resume">ادامهٔ ترجمه</button><a class="download" hidden id="download">دریافت خروجی</a></div><details class="logs"><summary>نمایش لاگ فنی</summary><pre id="log"></pre></details></section></section><aside class="side"><div class="card"><div class="section-title"><h2>پیش از شروع</h2></div><div class="intro"><i>✓</i><div>کلید API هرگز به مرورگر ارسال یا در صفحه نمایش داده نمی‌شود. فایل‌ها فقط روی همین دستگاه پردازش می‌شوند.</div></div></div><div class="card"><div class="section-title"><h2>تنظیمات فعال</h2></div><div class="fact"><span>محدودهٔ اجرا</span><strong>فقط محلی</strong></div><div class="fact"><span>ذخیرهٔ پیشرفت</span><strong>بعد از هر chunk</strong></div><div class="fact"><span>ادامهٔ کار</span><strong>برای EPUB</strong></div><p class="small">برای توقف امن، درخواست در حال اجرا تمام و ذخیره می‌شود؛ سپس ترجمه پیش از chunk بعدی متوقف خواهد شد.</p></div></aside></div></main><script>
const $=s=>document.querySelector(s),form=$('#translate-form'),submit=$('#submit'),jobBox=$('#job'),drop=$('#drop'),book=$('#book'),fileInfo=$('#file-info'),apiDot=$('#api-dot'),apiStatus=$('#api-status');let jobId,timer;const fa=n=>new Intl.NumberFormat('fa-IR').format(n||0),date=v=>v?new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',year:'numeric',month:'short',day:'numeric'}).format(new Date(v)):'—',size=n=>n<1024*1024?(n/1024).toFixed(0)+' KB':(n/1024/1024).toFixed(1)+' MB';function fileChanged(){const f=book.files[0];if(!f){fileInfo.style.display='none';return}fileInfo.textContent=`${f.name} · ${f.name.split('.').pop().toUpperCase()} · ${size(f.size)}`;fileInfo.style.display='block'}book.addEventListener('change',fileChanged);['dragenter','dragover'].forEach(e=>drop.addEventListener(e,x=>{x.preventDefault();drop.classList.add('drag')}));['dragleave','drop'].forEach(e=>drop.addEventListener(e,x=>{x.preventDefault();drop.classList.remove('drag')}));drop.addEventListener('drop',e=>{e.preventDefault();if(e.dataTransfer&&e.dataTransfer.files[0]){book.files=e.dataTransfer.files;fileChanged()}});async function health(verify=false){try{const r=await fetch('/api/health'+(verify?'?verify=1':'')),d=await r.json();apiStatus.textContent=d.message;apiDot.className='dot '+(d.status==='ready'?'ready':'error')}catch{apiStatus.textContent='وضعیت API نامشخص است';apiDot.className='dot error'}}$('#verify-api').onclick=()=>health(true);health();form.addEventListener('submit',async e=>{e.preventDefault();if(!book.files[0])return;submit.disabled=true;submit.textContent='در حال ایجاد کار…';try{const r=await fetch('/api/jobs',{method:'POST',body:new FormData(form)}),d=await r.json();if(!r.ok)throw Error(d.error||'ایجاد job ناموفق بود');jobId=d.id;if(window.jbtGlossary&&d.book_id)window.jbtGlossary.setBook(d.book_id,d.from_lang,d.to_lang);jobBox.style.display='block';$('#error').style.display='none';watch()}catch(err){alert(err.message);submit.disabled=false;submit.textContent='شروع ترجمه'}});async function action(name){if(!jobId)return;const r=await fetch(`/api/jobs/${jobId}/${name}`,{method:'POST'}),d=await r.json();if(!r.ok)alert(d.error||'عملیات انجام نشد');watch()}$('#stop').onclick=()=>action('stop');$('#resume').onclick=()=>action('resume');function render(d){const p=d.progress;$('#job-name').textContent=d.filename;$('#job-meta').textContent=`${d.filetype} · ${size(d.file_size)} · ${d.id}`;$('#chip').textContent={queued:'در صف',running:'در حال ترجمه',stopping:'در حال توقف',stopped:'متوقف شده',completed:'تکمیل شد',finished:'پایان یافت',failed:'خطا'}[d.status]||d.status;$('#chip').className='chip '+d.status;$('#progress').style.width=p.percent+'%';$('#percent').textContent=fa(p.percent)+'٪';$('#progress-label').textContent=p.total?`${fa(p.completed)} از ${fa(p.total)} chunk`:'در حال آماده‌سازی chunkها…';$('#completed').textContent=p.total?`${fa(p.completed)} / ${fa(p.total)}`:fa(p.completed);$('#started').textContent=date(d.started_at);$('#activity').textContent=date(d.last_activity);$('#log').textContent=d.log||'در انتظار شروع…';const error=$('#error');error.textContent=d.error||'';error.style.display=d.error?'block':'none';const ql=document.getElementById('quality-box');if(ql){ql.style.display=d.quality?'block':'none';if(d.quality){document.getElementById('quality-content').innerHTML='<div style="padding:8px 0"><strong>Quality Report</strong><br>Total chunks: '+d.quality.total_chunks+' · Flagged: '+d.quality.flagged_count+' · Average: '+d.quality.average_composite+'</div>'}}$('#stop').hidden=!d.can_stop;$('#resume').hidden=!d.can_resume;const dl=$('#download');dl.hidden=!d.download;if(d.download)dl.href=d.download;const active=['queued','running','stopping'].includes(d.status);if(!active){clearInterval(timer);submit.disabled=false;submit.textContent='شروع ترجمه'}}function watch(){clearInterval(timer);const tick=async()=>{try{const r=await fetch('/api/jobs/'+jobId),d=await r.json();if(!r.ok)throw Error();render(d)}catch{clearInterval(timer)}};tick();timer=setInterval(tick,1000)}
</script></body></html>'''.replace("__DEFAULT_MODEL__", DEFAULT_MODEL)


SIDEBAR_HTML = r'''<style>
.app-sidebar{position:fixed;z-index:10;right:18px;top:18px;bottom:18px;width:250px;padding:18px 14px;background:rgba(255,255,255,.94);border:1px solid #e2e8f2;border-radius:20px;box-shadow:0 18px 55px rgba(38,57,93,.1);display:flex;flex-direction:column;gap:18px}.shell{margin-right:292px;max-width:calc(1180px - 292px)}.side-brand{display:flex;align-items:center;gap:10px;padding:4px 7px 15px;border-bottom:1px solid #e9edf4}.side-brand-mark{width:36px;height:36px;border-radius:11px;display:grid;place-items:center;color:#fff;background:linear-gradient(140deg,#356df6,#7257e8);font-size:18px}.side-brand strong{font-size:14px}.side-brand small{display:block;color:#78859a;font-size:10px;margin-top:2px}.side-nav{display:grid;gap:5px}.side-nav button{width:100%;border:0;background:transparent;color:#69778d;text-align:right;padding:10px 11px;border-radius:9px;font:600 12px Vazirmatn,Segoe UI,sans-serif;cursor:pointer}.side-nav button:hover,.side-nav button.active{background:#edf3ff;color:#2e62dc}.side-nav button span{display:inline-block;width:23px;color:#7890bd;font-size:15px;vertical-align:-2px}.side-section{color:#a0aabd;font-size:10px;font-weight:700;padding:8px 11px 1px}.side-summary{margin-top:auto;padding:13px;border-radius:13px;background:linear-gradient(145deg,#f4f7ff,#f4fbfa);border:1px solid #e8eef8}.side-summary-title{font-size:11px;font-weight:700;margin-bottom:9px}.side-stat{display:flex;justify-content:space-between;padding:5px 0;color:#6c7890;font-size:11px}.side-stat strong{color:#263852}.side-api{display:flex;align-items:center;gap:6px;margin-top:8px;color:#07805e;font-size:10px}.side-dot{width:7px;height:7px;border-radius:50%;background:#aeb8c7}.side-dot.ready{background:#09a174;box-shadow:0 0 0 3px #09a1741a}.side-dot.error{background:#e24a4a}.dashboard-cards{display:grid;grid-template-columns:repeat(4,1fr);gap:11px;margin-bottom:18px}.dashboard-card{padding:14px;background:#fff;border:1px solid #e5ebf4;border-radius:14px;box-shadow:0 8px 20px rgba(38,57,93,.06);transition:all 200ms ease;cursor:default}.dashboard-card:hover{box-shadow:0 12px 32px rgba(38,57,93,.12);transform:translateY(-2px)}.dashboard-card.blue{background:linear-gradient(135deg,#eff6ff,#dbeafe);border-color:#93c5fd}.dashboard-card.orange{background:linear-gradient(135deg,#fff7ed,#fed7aa);border-color:#fdba74}.dashboard-card.green{background:linear-gradient(135deg,#ecfdf5,#d1fae5);border-color:#6ee7b7}.dashboard-card.red{background:linear-gradient(135deg,#fef2f2,#fecaca);border-color:#f87171}.dashboard-card label{font-size:11px;color:#7c899c;margin:0 0 7px}.dashboard-card strong{font-size:21px;color:#263b5d}.dashboard-card.blue{border-top:3px solid #356df6}.dashboard-card.orange{border-top:3px solid #e8a137}.dashboard-card.green{border-top:3px solid #08966c}.dashboard-card.red{border-top:3px solid #e24a4a}.summary-strip{display:flex;gap:12px;flex-wrap:wrap;padding:11px 14px;margin-bottom:16px;background:#f8faff;border:1px solid #e8eef7;border-radius:12px;color:#68778d;font-size:11px}.summary-strip b{color:#2e62dc}.sidebar-toast{position:fixed;right:285px;bottom:25px;background:#142033;color:#fff;border-radius:10px;padding:10px 14px;font-size:12px;display:none;z-index:20}@media(max-width:850px){.app-sidebar{position:relative;right:auto;top:auto;bottom:auto;width:auto;margin:0 13px 0;padding:12px;border-radius:15px}.shell{margin-right:auto;max-width:1180px}.side-brand{display:none}.side-nav{display:flex;overflow:auto}.side-nav button{white-space:nowrap;width:auto}.side-section,.side-summary{display:none}.dashboard-cards{grid-template-columns:repeat(2,1fr)}}@media(max-width:480px){.dashboard-cards{grid-template-columns:1fr 1fr}.dashboard-card strong{font-size:17px}}
</style><aside class="app-sidebar" aria-label="ناوبری اصلی"><div class="side-brand"><div class="side-brand-mark">__KALIMA_MARK__</div><div><strong>KALIMA</strong><small>Word by word, book by book</small></div></div><nav class="side-nav"><button class="active" data-scroll="dashboard-summary" aria-label="داشبورد"><span>⌂</span>داشبورد</button><button data-scroll="translate-form" aria-label="ترجمهٔ جدید"><span>＋</span>ترجمهٔ جدید</button><button data-scroll="job" aria-label="Jobهای فعال"><span>◷</span>Jobهای فعال</button></nav><div class="side-section">مدیریت محتوا</div><nav class="side-nav"><button data-toast="کتابخانه در مرحلهٔ بعد فعال می‌شود" aria-label="کتابخانه"><span>▣</span>کتابخانه</button><button data-toast="Glossary در مرحلهٔ بعد فعال می‌شود" aria-label="واژه‌نامه"><span>⌘</span>Glossary</button><button data-toast="Analytics در مرحلهٔ بعد فعال می‌شود" aria-label="آمار و هزینه"><span>◒</span>آمار و هزینه</button></nav><div class="side-summary"><div class="side-summary-title">خلاصهٔ سیستم</div><div class="side-stat"><span>فضای آزاد</span><strong id="sb-storage">—</strong></div><div class="side-stat"><span>هزینهٔ تقریبی</span><strong id="sb-cost">—</strong></div><div class="side-api"><i class="side-dot" id="sb-api-dot"></i><span id="sb-api">در حال بررسی provider…</span></div></div></aside><div class="sidebar-toast" id="sidebar-toast"></div><script>
(function(){const root=document.querySelector('.dashboard'),nav=document.querySelectorAll('.side-nav button[data-scroll]'),toast=document.querySelector('#sidebar-toast');if(root){root.id='dashboard-summary';const cards=document.createElement('div');cards.className='dashboard-cards';cards.innerHTML='<div class="dashboard-card blue"><label>ترجمه‌های فعال</label><strong id="sb-active">۰</strong></div><div class="dashboard-card orange"><label>متوقف‌شده</label><strong id="sb-paused">۰</strong></div><div class="dashboard-card green"><label>تکمیل‌شده</label><strong id="sb-completed">۰</strong></div><div class="dashboard-card red"><label>دارای خطا</label><strong id="sb-failed">۰</strong></div>';root.prepend(cards);const strip=document.createElement('div');strip.className='summary-strip';strip.innerHTML='<span>کتاب‌ها: <b id="sb-books">۰</b></span><span>فضای آزاد: <b id="sb-storage-main">—</b></span><span>Provider: <b id="sb-provider-main">—</b></span><span>هزینه: <b id="sb-cost-main">—</b></span>';root.prepend(strip)}const fa=n=>new Intl.NumberFormat('fa-IR').format(n||0),formatBytes=n=>n>=1073741824?(n/1073741824).toFixed(1)+' GB':(n/1048576).toFixed(0)+' MB';async function refresh(){try{const response=await fetch('/api/dashboard/summary');if(!response.ok)throw Error();const d=await response.json();document.querySelector('#sb-active').textContent=fa(d.active_jobs);document.querySelector('#sb-paused').textContent=fa(d.paused_jobs);document.querySelector('#sb-completed').textContent=fa(d.completed_jobs);document.querySelector('#sb-failed').textContent=fa(d.failed_jobs);document.querySelector('#sb-books').textContent=fa(d.total_books);document.querySelector('#sb-storage').textContent=formatBytes(d.storage_free);document.querySelector('#sb-storage-main').textContent=formatBytes(d.storage_free);document.querySelector('#sb-cost').textContent='$'+Number(d.estimated_cost||0).toFixed(2);document.querySelector('#sb-cost-main').textContent='$'+Number(d.estimated_cost||0).toFixed(2);document.querySelector('#sb-provider-main').textContent=d.api_status==='ready'?'آماده':'تنظیم نشده';document.querySelector('#sb-api').textContent=d.api_status==='ready'?'Provider آماده است':'Provider تنظیم نشده';document.querySelector('#sb-api-dot').className='side-dot '+(d.api_status==='ready'?'ready':'error')}catch{document.querySelector('#sb-api').textContent='خطا در دریافت وضعیت';document.querySelector('#sb-api-dot').className='side-dot error'}}nav.forEach(button=>button.addEventListener('click',()=>{nav.forEach(item=>item.classList.remove('active'));button.classList.add('active');document.getElementById(button.dataset.scroll)?.scrollIntoView({behavior:'smooth',block:'start'})}));document.querySelectorAll('[data-toast]').forEach(button=>button.addEventListener('click',()=>{toast.textContent=button.dataset.toast;toast.style.display='block';setTimeout(()=>toast.style.display='none',2400)}));refresh();setInterval(refresh,5000)})();
</script>'''
PAGE = PAGE.replace("</body>", SIDEBAR_HTML + r'''<style>
@keyframes intro-rise{from{opacity:0;transform:translateY(14px) scale(.985)}to{opacity:1;transform:none}}@keyframes intro-glow{0%,100%{box-shadow:0 0 0 rgba(83,111,167,0)}50%{box-shadow:0 0 34px rgba(83,111,167,.13)}}body.app-intro .top{animation:intro-rise .55s ease both}body.app-intro .form-card{animation:intro-rise .6s .08s ease both}body.app-intro .side .card{animation:intro-rise .55s ease both}body.app-intro .side .card:nth-child(2){animation-delay:.14s}body.app-intro .job{animation:intro-rise .5s ease both}.theme-toggle{display:inline-flex;align-items:center;gap:6px;margin-inline-start:7px;padding:6px 10px!important;border:1px solid var(--line)!important;background:var(--surface)!important;color:var(--ink)!important;border-radius:999px!important;font-size:11px!important}.theme-toggle .theme-icon{font-size:14px}.theme-toggle:hover{transform:none!important;filter:brightness(.96)}body.app-dark{--bg:#17191d;--surface:#22252b;--ink:#d8d2c8;--muted:#aaa69f;--line:#343941;--shadow:0 18px 55px rgba(0,0,0,.22);background:radial-gradient(circle at 8% 0,#242c3d 0,transparent 32%),radial-gradient(circle at 96% 11%,#2b263d 0,transparent 27%),var(--bg)}body.app-dark .card,body.app-dark .app-sidebar{background:rgba(34,37,43,.96);border-color:#343941;box-shadow:var(--shadow)}body.app-dark input,body.app-dark select,body.app-dark textarea{background:#1d2025;color:var(--ink);border-color:#3b424d}body.app-dark .drop{background:linear-gradient(135deg,#252b35,#20252c);border-color:#546b92}body.app-dark .file-info{background:#1c302a;color:#a8dfca}body.app-dark .dashboard-card,body.app-dark .summary-strip,body.app-dark .stat{background:#1d2025;border-color:#343941}body.app-dark .side-nav button{color:#aaaeb8}body.app-dark .side-nav button:hover,body.app-dark .side-nav button.active{background:#29344b;color:#b8caff}body.app-dark .api-pill{background:#22252b;border-color:#343941;color:#aaa69f}body.app-dark .intro,body.app-dark .fact,body.app-dark .small{color:#aaa69f}body.app-dark .logs pre{background:#101216}body.app-dark .secondary{background:#29344b;color:#c1d0ff}body.app-dark .danger{background:#3b2427;color:#ffb7b7}
</style><script>(function(){const body=document.body;body.classList.add('app-intro');const key='jbook-study-dark';const saved=localStorage.getItem(key)==='1';if(saved)body.classList.add('app-dark');const pill=document.querySelector('.api-pill');if(!pill)return;const button=document.createElement('button');button.type='button';button.className='theme-toggle';button.innerHTML='<span class="theme-icon">◐</span><span class="theme-label"></span>';pill.appendChild(button);const sync=()=>{const dark=body.classList.contains('app-dark');button.querySelector('.theme-icon').textContent=dark?'☀':'◐';button.querySelector('.theme-label').textContent=dark?'حالت روشن':'حالت شب';button.setAttribute('aria-pressed',dark)};button.onclick=()=>{body.classList.toggle('app-dark');localStorage.setItem(key,body.classList.contains('app-dark')?'1':'0');sync()};sync();setTimeout(()=>body.classList.remove('app-intro'),1400)})();</script><script>(function(){const routes={'کتابخانه':'/api/library','Glossary':'/api/glossaries','آمار و هزینه':'/api/analytics/overview'};document.querySelectorAll('[data-toast]').forEach(b=>b.addEventListener('click',async()=>{const key=Object.keys(routes).find(k=>b.textContent.includes(k));if(!key)return;try{const d=await (await fetch(routes[key])).json();const t=document.querySelector('#sidebar-toast');t.textContent=key+' · '+(d.items?('تعداد: '+d.items.length):'داده دریافت شد');t.style.display='block';setTimeout(()=>t.style.display='none',3000)}catch{}}));const dl=document.querySelector('#download');if(dl){const reader=document.createElement('a');reader.id='reader-link';reader.className='download';reader.textContent='مطالعه در مرورگر';reader.hidden=true;dl.parentElement.appendChild(reader);const monitor=document.createElement('a');monitor.id='monitor-link';monitor.className='download';monitor.textContent='پایش تفصیلی';monitor.hidden=true;monitor.setAttribute('aria-label','باز کردن صفحهٔ پایش تفصیلی ترجمه');dl.parentElement.appendChild(monitor);const sync=()=>{reader.hidden=dl.hidden||!dl.href;reader.href=dl.href.replace('/downloads/','/reader/');monitor.hidden=dl.hidden||!dl.href;monitor.href=dl.href.replace('/downloads/','/workspace/job/')};new MutationObserver(sync).observe(dl,{attributes:true});sync()}})();</script>''' + "</body>")


PAGE = PAGE.replace("</head>", "<style>body.app-dark .side-summary{background:linear-gradient(145deg,#20252d,#202c2b)!important;border-color:#3b4650!important;color:#d8d2c8}body.app-dark .side-summary .side-stat{color:#a9b0bb;border-bottom-color:#343941}body.app-dark .side-summary .side-stat strong{color:#e0d9cd}body.app-dark .side-summary .side-api{color:#83d0b3}body.app-dark .side-summary-title{color:#ece5d9}#translation-field-5{margin-right:8px;padding:6px 10px;border-radius:8px;border:1px solid var(--line);background:var(--surface);color:var(--ink);font-size:13px}</style></head>")

# The KALIMA mark in the sidebar. Inlined rather than linked because this server
# has no static route, the same reason the font is inlined by app/core/fonts.py.
# Both variants are emitted and CSS picks one, so the mark follows the theme
# without a round trip; the two are not colour inversions, the hues swap roles.
PAGE = PAGE.replace(
    "__KALIMA_MARK__",
    (
        '<style>.side-brand-mark svg{width:100%;height:100%;display:block}'
        '.side-brand-mark .mark-dark{display:none}'
        'body.app-dark .side-brand-mark .mark-light{display:none}'
        'body.app-dark .side-brand-mark .mark-dark{display:block}'
        '</style>'
        f'<span class="mark-light">{kalima_mark("light", 34)}</span>'
        f'<span class="mark-dark">{kalima_mark("dark", 34)}</span>'
    ),
    1,
)

# The header logo on the same page: the same mechanism, but the class is
# `.logo` rather than `.side-brand-mark`, so it needs its own display rules.
PAGE = PAGE.replace(
    "__KALIMA_LOGO__",
    (
        '<style>.logo svg{width:100%;height:100%;display:block}'
        '.logo .mark-dark{display:none}'
        'body.app-dark .logo .mark-light{display:none}'
        'body.app-dark .logo .mark-dark{display:block}'
        '</style>'
        f'<span class="mark-light">{kalima_mark("light", 40)}</span>'
        f'<span class="mark-dark">{kalima_mark("dark", 40)}</span>'
    ),
    1,
)
PAGE = PAGE.replace("</body>", "<script>document.addEventListener('click',function(event){const button=event.target.closest('[data-toast]');if(button&&button.textContent.includes('کتابخانه')){event.preventDefault();event.stopImmediatePropagation();location.href='/library'}},true);</script></body>")


PAGE = PAGE.replace('<button class="primary" id="submit"', '''<div class="glossary-box" id="glossary-box"><div class="glossary-head"><strong>واژه‌نامهٔ کتاب</strong><span class="glossary-count" id="glossary-count">—</span></div><p class="glossary-note" id="glossary-note">واژه‌نامه پیش از ترجمه ساخته می‌شود و شما آن را تأیید می‌کنید؛ حین ترجمه چیزی خودکار اضافه نمی‌شود.</p><div class="glossary-actions"><button type="button" class="btn-secondary" id="glossary-propose" aria-label="ساخت پیشنهاد واژه‌نامه">پیشنهاد واژه‌نامه</button><button type="button" class="btn-secondary" id="glossary-review" hidden aria-label="بازبینی پیشنهادها">بازبینی پیشنهادها</button></div><div class="glossary-status" id="glossary-status" role="status" aria-live="polite"></div></div><input type="hidden" name="auto_glossary" id="auto_glossary_field" value="false"><button class="primary" id="submit"''', 1)
PAGE = PAGE.replace('<button class="primary" id="submit"', '''<label class="check"><input type="checkbox" name="preserve_voice" value="true" checked>حفظ لحن و صدای نویسنده</label><button class="primary" id="submit"''', 1)
PAGE = PAGE.replace('<button class="primary" id="submit"', '''<div class="grid2"><div style="grid-column:1/-1"><label>خروجی‌های اضافی پس از ترجمه (اختیاری)</label><div><label class="check"><input type="checkbox" name="outputs" value="json_segments">JSON_SEGMENTS <small>(حافظهٔ ترجمه)</small></label><label class="check"><input type="checkbox" name="outputs" value="txt_bilingual">TXT_BILINGUAL</label><label class="check"><input type="checkbox" name="outputs" value="markdown">MARKDOWN</label><label class="check"><input type="checkbox" name="outputs" value="docx">DOCX</label><label class="check"><input type="checkbox" name="outputs" value="translated_pdf">TRANSLATED_PDF</label><label class="check"><input type="checkbox" name="outputs" value="mobile_pdf">MOBILE_PDF <small>(چیدمان موبایل)</small></label><label class="check"><input type="checkbox" name="outputs" value="bilingual_pdf">BILINGUAL_PDF</label><label class="check"><input type="checkbox" name="outputs" value="srt">SRT <small>(زمان‌بندی تخمینی برای کتاب)</small></label><label class="check"><input type="checkbox" name="outputs" value="quality_report">QUALITY_REPORT <small>(امتیاز شش‌بعدی LLM)</small></label><small style="display:block;color:#8892a0;margin-top:4px">سگمنت‌های پرچم‌شده ({NOTE:} / {BOUNDARY_WARNING}) در خروجی‌ها هایلایت شده و در QA_REPORT فهرست می‌شوند.</small></div></div></div><button class="primary" id="submit"''', 1)
PAGE = PAGE.replace('</textarea><label class="check"><input type="checkbox" name="debug"', '''</textarea><label style="display:block;margin:6px 0"><strong>سبک ترجمه:</strong>
<select name="style_preset" id="translation-field-5">
<option value="literary" selected>📖 ادبی</option>
<option value="technical">⚙️ فنی</option>
<option value="conversational">💬 محاوره‌ای</option>
<option value="formal">🏛️ رسمی</option>
</select></label><label class="check"><input type="checkbox" name="debug"''', 1)


CONVERT_CARD_HTML = r'''<div class="card form-card" id="convert-card" style="margin-top:18px"><div class="section-title"><h2>تبدیل سریع فایل</h2><span class="step">بدون ترجمه</span></div><p class="small" style="color:var(--muted);margin:-8px 0 14px;line-height:1.7">فایل EPUB / PDF / SRT / TXT را انتخاب کنید و فرمت‌های خروجی را تیک بزنید — فایل شما بدون استفاده از هوش مصنوعی، مستقیم به فرمت‌های دیگر تبدیل می‌شود.</p><form id="convert-form"><div class="drop" id="convert-drop"><input type="file" id="convert-book" name="convert_book" accept=".epub,.pdf,.srt,.txt,.md"><div><div class="upload-icon">⇄</div><strong>فایل را اینجا رها کنید یا انتخاب کنید</strong><small>EPUB · PDF · SRT · TXT تا ۱ گیگابایت</small></div></div><div class="file-info" id="convert-file-info" style="display:none"></div><div class="grid2"><div style="grid-column:1/-1"><label>فرمت‌های خروجی</label><div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px"><label class="check"><input type="checkbox" name="convert_outputs" value="txt_bilingual">TXT</label><label class="check"><input type="checkbox" name="convert_outputs" value="markdown">Markdown</label><label class="check"><input type="checkbox" name="convert_outputs" value="docx">DOCX</label><label class="check"><input type="checkbox" name="convert_outputs" value="translated_pdf">PDF</label><label class="check"><input type="checkbox" name="convert_outputs" value="json_segments">JSON</label></div><small style="display:block;color:#8892a0;margin-top:6px">حداقل یک فرمت را انتخاب کنید. خروجی‌ها از متن اصلی فایل ساخته می‌شوند.</small></div></div><button class="primary" id="convert-submit" type="submit" aria-label="تبدیل فایل به فرمت انتخاب شده">تبدیل فایل</button></form><div id="convert-result" style="display:none;margin-top:16px;padding:14px;background:#f4f7ff;border:1px solid #e3e9f2;border-radius:12px"></div></div>'''
CONVERT_SCRIPT = r'''<script>(()=>{const form=document.getElementById('convert-form'),fileInput=document.getElementById('convert-book'),drop=document.getElementById('convert-drop'),info=document.getElementById('convert-file-info'),btn=document.getElementById('convert-submit'),result=document.getElementById('convert-result');if(!form)return;const size=n=>n<1024*1024?(n/1024).toFixed(0)+' KB':(n/1024/1024).toFixed(1)+' MB';function fileChanged(){const f=fileInput.files[0];if(!f){info.style.display='none';return}info.textContent=`${f.name} · ${f.name.split('.').pop().toUpperCase()} · ${size(f.size)}`;info.style.display='block'}fileInput.addEventListener('change',fileChanged);['dragenter','dragover'].forEach(e=>drop.addEventListener(e,x=>{x.preventDefault();drop.classList.add('drag')}));['dragleave','drop'].forEach(e=>drop.addEventListener(e,x=>{x.preventDefault();drop.classList.remove('drag')}));drop.addEventListener('drop',e=>{if(e.dataTransfer.files[0]){fileInput.files=e.dataTransfer.files;fileChanged()}});form.addEventListener('submit',async e=>{e.preventDefault();const f=fileInput.files[0];if(!f){alert('فایل را انتخاب کنید.');return}const checked=[...form.querySelectorAll('input[name="convert_outputs"]:checked')].map(i=>i.value);if(!checked.length){alert('حداقل یک فرمت خروجی انتخاب کنید.');return}btn.disabled=true;btn.textContent='در حال تبدیل…';result.style.display='none';try{const fd=new FormData();fd.append('convert_book',f);checked.forEach(v=>fd.append('convert_outputs',v));const r=await fetch('/api/convert',{method:'POST',body:fd}),d=await r.json();if(!r.ok)throw Error(d.error||'تبدیل ناموفق بود');result.innerHTML=`<strong style="color:var(--green)">تبدیل انجام شد ✓</strong><div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px">${d.versions.map(v=>`<a href="${v.download}" style="padding:7px 10px;background:#eaf1ff;color:#2d5ed4;border-radius:8px;font:700 11px Vazirmatn;text-decoration:none">دانلود ${v.name.toUpperCase()}</a>`).join('')}</div>`;result.style.display='block';}catch(err){alert(err.message)}finally{btn.disabled=false;btn.textContent='تبدیل فایل'}}})();</script>'''
PAGE = PAGE.replace('</section><aside class="side">', CONVERT_CARD_HTML + '</section><aside class="side">', 1)
PAGE = PAGE.replace('</body>', CONVERT_SCRIPT + '</body>', 1)

# Inject aria-labels into key PAGE buttons
PAGE = PAGE.replace('id="stop"', 'id="stop" aria-label="توقف امن ترجمه"')
PAGE = PAGE.replace('id="resume"', 'id="resume" aria-label="ادامهٔ ترجمه از آخرین جای سالم"')
PAGE = PAGE.replace('id="cancel"', 'id="cancel" aria-label="لغو ترجمه"')
# Add aria-label to submit button via post-processing
PAGE = PAGE.replace('<button class="primary" id="submit"', '<button class="primary" id="submit" aria-label="شروع ترجمه"')

PAGE = install_jobs_dashboard(PAGE)
PAGE = install_workspace(PAGE)
PAGE = install_glossary_proposal(PAGE)


ALLOWED_HOSTS = {"127.0.0.1:8765", "localhost:8765", "127.0.0.1", "localhost"}
LOOPBACK_HOSTS = {"127.0.0.1", "localhost"}
ALLOWED_ORIGINS = {"http://127.0.0.1:8765", "http://localhost:8765"}
MUTATING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}

# A client that navigated away, reloaded, or cancelled a poller closes the
# socket mid-response. Windows surfaces that as ConnectionAbortedError
# (WinError 10053); POSIX as BrokenPipe/ConnectionReset. All three mean "the
# reader is gone" — routine on a page that polls (health, library, jobs) and
# keeps several requests in flight, never a server bug — so every response
# write below tolerates them instead of printing one traceback per abort.
_CLIENT_GONE = (BrokenPipeError, ConnectionResetError, ConnectionAbortedError)


def _loopback_authority(value: str) -> bool:
    """True for ``127.0.0.1[:port]`` / ``localhost[:port]``.

    The server binds 127.0.0.1 only, so any loopback authority is a page on the
    user's own machine. This keeps the Vite dev proxy (localhost:5173) working
    while still refusing pages served from the internet.
    """
    host, _, port = value.partition(":")
    if host not in LOOPBACK_HOSTS:
        return False
    return not port or port.isdigit()


def _origin_permitted(origin: str) -> bool:
    origin = origin.strip().rstrip("/")
    if origin in configured_origins():
        return True
    return origin.startswith(("http://", "https://")) and _loopback_authority(
        origin.split("://", 1)[1]
    )


# ============================================================
# Upload
# ============================================================

def _parse_upload(handler, *, required: bool = True):
    """Read one multipart file upload off the request.

    Lifted out of the ``POST /api/jobs`` handler so the upload-only route and the
    start-a-translation route cannot drift apart. The two used to be one block of
    code; splitting them into separate implementations is how a file ends up
    accepted by one and rejected by the other.

    With ``required=False`` a fields-only body is accepted; ``POST /api/jobs``
    uses that to consume the token returned by ``/api/jobs/upload`` instead of
    receiving the book bytes a second time.

    Returns ``(fields, filename, payload)``. Raises ``ValueError`` for anything
    the caller should answer with a 400.
    """
    content_type = handler.headers.get("Content-Type", "")
    if "multipart/form-data" not in content_type:
        raise ValueError("multipart/form-data required.")

    try:
        size = int(handler.headers.get("Content-Length", "0"))
        limit = get_upload_limit_bytes()
        if not 0 < size <= limit:
            raise ValueError(f"Upload size is missing or too large ({limit // (1024 * 1024)} MB max).")
        raw = (
            f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode()
            + handler.rfile.read(size)
        )
        message = BytesParser(policy=policy.default).parsebytes(raw)
    except (ValueError, OSError) as exc:
        raise ValueError(str(exc)) from exc

    fields: dict[str, str] = {}
    upload_name = ""
    upload_data = b""
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        if not name:
            continue
        payload = part.get_payload(decode=True) or b""
        if part.get_filename():
            upload_name, upload_data = part.get_filename(), payload
        else:
            value = payload.decode("utf-8", errors="replace")
            fields[name] = fields[name] + "," + value if name in fields else value

    if required and (not upload_name or not upload_data):
        raise ValueError("No file in the upload.")
    return fields, _safe_filename(upload_name) if upload_name else "", upload_data


def _store_upload(filename: str, payload: bytes, user_id: int = 1) -> Path:
    """Write an upload into this user's directory under a safe, unique name."""
    suffix = Path(filename).suffix.lower()
    if suffix not in {".epub", ".pdf", ".txt"}:
        raise ValueError("Only EPUB, PDF and TXT files are accepted.")
    check_user_quota(user_id, len(payload))
    job_id = uuid.uuid4().hex[:12]
    target = user_upload_dir(user_id) / f"{job_id}_{filename}"
    ensure_disk_space(target.parent, required_bytes=len(payload) * 3)
    target.write_bytes(payload)
    return target


def _charge_job_start(user_id: int, reference: str, estimated_cost: float = 0.0) -> dict:
    credits = max(1, account_billing.credits_for_usd(estimated_cost))
    return account_billing.charge(user_id, credits, "translation", reference,
                                  amount_usd=estimated_cost, require_positive=True)


def _settle_job_chunks(job: Job) -> None:
    """Settle the difference between the reserved and the translated chunks.

    ``_charge_job_start`` reserves a credit as the gate; the honest bill is
    the chunks that actually came back translated (one credit per chunk, the
    sale unit from the phase-3 catalog). The difference settles once under the
    ``{job.id}:settle`` reference — the ``translation`` dedupe in
    ``billing.charge`` makes a retried settlement a no-op. A shortfall is
    never refunded here; the ledger stays append-only and refunds are a
    ticket-driven decision (D-24).
    """
    try:
        rows = db.fetch_all(
            "SELECT COUNT(*) AS total FROM job_chunks"
            " WHERE job_id=? AND translated_text IS NOT NULL AND translated_text!=''",
            (job.id,),
        )
        translated = int((rows[0] if rows else {}).get("total") or 0)
        spent_rows = db.fetch_all(
            "SELECT COALESCE(SUM(t.credits), 0) AS spent FROM billing_transactions t"
            " JOIN accounts a ON a.id = t.account_id"
            " WHERE a.user_id=? AND t.kind='translation' AND t.reference_id=?"
            " AND t.status='committed'",
            (int(job.user_id), str(job.id)[:120]),
        )
        already = -int((spent_rows[0] if spent_rows else {}).get("spent") or 0)
        diff = translated - max(already, 0)
        if diff > 0:
            account_billing.charge(int(job.user_id), diff,
                                   "translation", f"{job.id}:settle",
                                   amount_usd=0.0, require_positive=False)
    except Exception as exc:  # noqa: BLE001 - a finished book is never a failure
        try:
            _job_event(job, "billing", f"تسویهٔ اعتبار پایانی انجام نشد: {exc}", "warning")
        except Exception:  # noqa: BLE001 - event bus is best-effort here
            pass


def _import_rescue(payload: bytes, *, force: bool, user_id: int = 1) -> dict:
    """Unpack a rescue archive and put the book back in a resumable state.

    Returns a descriptor for the client. Raises ``ValueError`` when the archive
    is not a rescue, or when a job with this id already exists and ``force`` was
    not set.

    ## Why the conflict is a question and not a decision

    A rescue carries the settings it ran with, so importing one silently would
    change the language pair, the model or the glossary of a book that is
    already queued. That is not a preference -- a different model means a
    different bill, and mixing translations from two models in one book produces
    a glossary nobody chose. So the caller is told what differs and decides.

    The job is created ``paused``, not ``queued``: ``POST /api/jobs/{id}/resume``
    only accepts a paused or failed job, and a rescue that started translating
    on import would skip the estimate dialog the whole point of this is to feed.
    """
    from app.jobs.rescue import check_chunking, read_rescue, restore, RescueError

    try:
        imported = read_rescue(payload)
    except RescueError as exc:
        raise ValueError(str(exc)) from None

    if not imported.model or not is_supported_model(imported.model):
        raise ValueError(
            "مدل «%s» در این نسخهٔ نجاتی پشتیبانی نمی‌شود." % (imported.model or "؟")
        )

    with JOBS_LOCK:
        existing = JOBS.get(imported.job_id)
    if existing is not None and int(existing.user_id) != int(user_id):
        raise ValueError("این شناسهٔ کار روی سرور قابل استفاده نیست.")
    if existing is not None and not force:
        raise _RescueConflict(imported, existing)

    # The book goes to its real location first, because the chunking check below
    # has to read it. Nothing else is written until the check passes.
    check_user_quota(user_id, len(imported.book_bytes))
    uploads = user_upload_dir(user_id)
    uploads.mkdir(parents=True, exist_ok=True)
    book_path = uploads / f"{imported.job_id}_{imported.filename}"
    book_path.write_bytes(imported.book_bytes)

    settings = get_chunking_config()
    check = check_chunking(
        imported,
        book_path,
        int(settings.get("chunk_max_tokens") or 1200),
        int(settings.get("chunk_context_window") or 2),
        semantic_chunking=bool(settings.get("semantic_chunking", True)),
    )
    if not check.matches:
        # Left on disk deliberately: the estimate dialog and the resume both need
        # the book to exist, and the reader's next move is to fix the config and
        # try again. It is an upload of a file they already had.
        raise ValueError(check.message())

    # The job state. The estimate endpoint reads the book off disk and the resume
    # reads this directory, so both have to be real before the client is told.
    written = restore(imported, uploads, ensure_dir("temp"))

    options = dict(imported.options)
    options.update({
        "from_lang": imported.from_lang,
        "to_lang": imported.to_lang,
        "model": imported.model,
        "mode": imported.mode,
    })

    job = Job(
        imported.job_id,
        imported.filename,
        Path(written["book"]),
        imported.filetype,
        imported.file_size,
        options,
        imported.from_lang,
        imported.to_lang,
        imported.model,
        imported.mode,
        style=imported.style,
        user_id=int(user_id),
    )
    # The pipeline reads this to find the directory it resumes from.
    job.pipeline_job_id = imported.pipeline_job_id
    job.paths = written
    # `paused` is what makes the resume route accept it, and it is the honest
    # state: nothing is running, and there is work left.
    job.status = "paused"
    job.started_at = now()
    job.progress = {"completed": imported.chunks_completed, "total": imported.chunks_total}

    with JOBS_LOCK:
        JOBS[job.id] = job
    _persist_job(job)
    _job_event(
        job,
        "rescue_imported",
        "نسخهٔ نجاتی وارد شد: %d از %d بخش پیش‌تر ترجمه شده است."
        % (imported.chunks_completed, imported.chunks_total),
    )
    try:
        _ensure_library_source(job)
    except Exception:
        # The translation job is authoritative. A missing library row only costs
        # the glossary binding, and failing the import over it would be worse.
        pass

    return {
        "id": job.id,
        "filename": job.filename,
        "file_path": str(job.input_path),
        "from_lang": job.source_language,
        "to_lang": job.target_language,
        "model": job.model,
        "mode": job.mode,
        "status": job.status,
        # The same field names the estimate endpoint uses, so the client reads one
        # vocabulary from both. A page that had to learn two spellings of "how many
        # chunks are in this book" would eventually read the wrong one.
        "chunk_count_total": imported.chunks_total,
        "chunks_already_done": imported.chunks_completed,
        "chunks_remaining": imported.chunks_remaining,
        "resumed_from": imported.pipeline_job_id,
    }


class _RescueConflict(ValueError):
    """A job of this id already exists, and the caller did not say to replace it."""

    def __init__(self, imported, existing) -> None:
        super().__init__("این کتاب از قبل روی سرور هست.")
        self.imported = imported
        self.existing = existing
        #: What the reader needs to choose. ``None`` means "same", which is
        #: reported as such rather than omitted.
        self.differences = {
            "model": (imported.model, existing.model),
            "from_lang": (imported.from_lang, existing.source_language),
            "to_lang": (imported.to_lang, existing.target_language),
            "mode": (imported.mode, existing.mode),
        }


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None: return

    def send_response(self, code: int, message: str | None = None) -> None:
        """Record the status so ``handle_one_request`` can meter it once."""
        self._status_code = int(code)
        super().send_response(code, message)

    def handle_one_request(self) -> None:
        self._status_code = 0
        started = time.perf_counter()
        try:
            super().handle_one_request()
        finally:
            code = getattr(self, "_status_code", 0)
            if code:
                path = urlparse(self.path).path if getattr(self, "path", None) else ""
                _record_request(self.command or "", path, code, (time.perf_counter() - started) * 1000)

    def _send_spa_file(self, file_path: Path, *, immutable: bool) -> None:
        content_type = mimetypes.guess_type(file_path.name)[0] or "application/octet-stream"
        extra = dict(SECURITY_HEADERS)
        if immutable:
            extra["Cache-Control"] = "public, max-age=31536000, immutable"
        else:
            extra["Cache-Control"] = "no-cache"
            if content_type.startswith("text/html"):
                extra["Content-Security-Policy"] = SPA_CSP
        self._send_file(file_path, content_type, extra=extra)

    def _serve_spa(self, path: str) -> bool:
        """Serve the built SPA; return True when a response was written.

        A real file wins (hashed assets, fonts, favicon). An extension-less
        path falls back to ``index.html`` so the client router owns deep links
        like ``/library`` or ``/reader/<id>``. Backend-owned prefixes and
        missing files are left to the caller so its own 404 still happens.
        """
        if not spa_enabled():
            return False
        dist = spa_dist_dir()
        if dist is None:
            return False
        rel = unquote(path).lstrip("/")
        if not rel:
            rel = "index.html"
        elif rel.split("/", 1)[0] in {"api", "covers", "downloads", "preview"}:
            return False
        # Sourcemaps expose the original TypeScript; never serve them. The
        # bundle ships them for local debugging only (frontend/docs/audit_bundle.py
        # flags them as do-not-serve-in-production).
        if rel.endswith(".map"):
            return False
        root = dist.resolve()
        candidate = (dist / rel).resolve()
        if candidate != root and root not in candidate.parents:
            return False  # path traversal attempt: leave it to the 404
        if candidate.is_file():
            self._send_spa_file(candidate, immutable=rel.startswith("assets/"))
            return True
        index = dist / "index.html"
        if "." not in Path(rel).name and index.is_file():
            self._send_spa_file(index, immutable=False)
            return True
        return False

    def end_headers(self) -> None:
        """Attach the per-request security headers exactly once."""
        origin = (self.headers.get("Origin") or "").strip().rstrip("/")
        if origin and _origin_permitted(origin):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Credentials", "true")
            self.send_header("Vary", "Origin")
        cookie = getattr(self, "_csrf_set_cookie", None)
        if cookie:
            self.send_header("Set-Cookie", cookie)
        super().end_headers()

    def _ensure_csrf(self) -> str:
        """Read or mint the double-submit token carried by the CSRF cookie."""
        cached = getattr(self, "_csrf_token", "")
        if cached:
            return cached
        try:
            morsel = SimpleCookie(self.headers.get("Cookie") or "").get(CSRF_COOKIE)
        except Exception:
            morsel = None
        token = morsel.value if morsel and len(morsel.value) >= 20 else ""
        if not token:
            token = secrets.token_urlsafe(32)
            secure = "; Secure" if secure_cookies() else ""
            self._csrf_set_cookie = (
                f"{CSRF_COOKIE}={token}; Path=/; SameSite=Lax; Max-Age={SESSION_DAYS * 86400}{secure}"
            )
        self._csrf_token = token
        return token

    def _csrf_valid(self) -> bool:
        try:
            morsel = SimpleCookie(self.headers.get("Cookie") or "").get(CSRF_COOKIE)
        except Exception:
            return False
        cookie = morsel.value if morsel else ""
        header = self.headers.get(CSRF_HEADER) or ""
        return bool(cookie and header) and secrets.compare_digest(str(cookie), str(header))

    def _cookie_authenticated(self) -> bool:
        """True when the request carries a session cookie (cookie auth)."""
        try:
            morsel = SimpleCookie(self.headers.get("Cookie") or "").get(SESSION_COOKIE)
        except Exception:
            return False
        return bool(morsel and morsel.value)

    def send_error(self, code, message=None, explain=None):
        """Refuse to leak a traceback when the client has already gone.

        ``BaseHTTPRequestHandler.send_error`` writes the body straight to the
        socket, so an aborted reader (a closed cover/download request) turns a
        routine 404 into a printed exception. Every caller in this handler uses
        ``send_error`` for a benign "not found"; swallow the client-gone class.
        """
        try:
            super().send_error(code, message, explain)
        except _CLIENT_GONE:
            pass

    def _reject(self, reason: str) -> None:
        """Refuse a request that a local page should never have issued."""
        try:
            self._json({"error": reason}, 403)
        except _CLIENT_GONE:
            pass

    def _host_allowed(self) -> bool:
        """Block DNS rebinding.

        Loopback authorities stay allowed for the local build and the Vite
        proxy. A hosted deployment adds its real host through
        ``KALIMA_ALLOWED_HOSTS`` / ``KALIMA_HOST``; anything else is refused.
        """
        host = (self.headers.get("Host") or "").strip().lower()
        if not host:
            return True
        return _loopback_authority(host) or host in configured_hosts()

    def _origin_allowed(self) -> bool:
        """Reject cross-origin writes.

        A local server with no origin check can be driven by any web page the
        user visits: a cross-origin POST with ``Content-Type: text/plain`` is a
        CORS "simple request", so the browser sends it with no preflight and
        CORS cannot stop it. That would let a page spend the user's provider
        credits. Two independent checks guard this:

        * ``Sec-Fetch-Site`` is set by the browser and cannot be forged by page
          script, so it is checked first when present.
        * ``Origin`` is validated for clients that omit ``Sec-Fetch-Site``
          (curl, older browsers).

        Only meaningful for state-changing methods: a top-level navigation or
        an image load legitimately carries no Origin.
        """
        if not self._host_allowed():
            return False
        if self.command not in MUTATING_METHODS:
            return True
        fetch_site = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
        if fetch_site and fetch_site not in {"same-origin", "none"}:
            return False
        origin = (self.headers.get("Origin") or "").strip()
        if origin and not _origin_permitted(origin):
            return False
        return True

    def _guarded(self) -> bool:
        if not self._origin_allowed():
            self._reject("این درخواست از مبدأ مجاز ارسال نشده است.")
            return False
        # CSRF double-submit protects cookie authentication. A request that
        # carries no session cookie is not riding the user's browser session
        # (anonymous local fallback, or a Bearer-authorized API client), so a
        # missing token cannot be a cross-site forgery and must not be refused.
        # The Origin/Sec-Fetch-Site check above still blocks cross-site writes.
        if (self.command in MUTATING_METHODS and self._cookie_authenticated()
                and not self._csrf_valid()):
            self._reject("توکن محافظت CSRF نامعتبر است؛ صفحه را تازه کنید.")
            return False
        return True

    def _json(self, payload: dict, status: int = 200, headers: dict[str, str] | None = None) -> None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        try:
            self.send_response(status); self.send_header("Content-Type", "application/json; charset=utf-8"); self.send_header("Content-Length", str(len(data)))
            for name, value in (headers or {}).items(): self.send_header(name, value)
            self.end_headers(); self.wfile.write(data)
        except _CLIENT_GONE:
            pass

    def _send_file(self, path: Path, content_type: str, disposition: str | None = None, extra: dict[str, str] | None = None) -> None:
        """Stream one file; a client that disconnects mid-download is routine.

        Cancelling a multi-megabyte download (covers, PDF/DOCX outputs, rescue
        archives, backups) aborts the socket exactly like closing a tab aborts
        a poll — the server just stops writing instead of tracebacks.
        """
        try:
            self.send_response(200); self.send_header("Content-Type", content_type)
            if disposition: self.send_header("Content-Disposition", disposition)
            for name, value in (extra or {}).items(): self.send_header(name, value)
            self.send_header("Content-Length", str(path.stat().st_size)); self.end_headers()
            with path.open("rb") as stream: shutil.copyfileobj(stream, self.wfile)
        except _CLIENT_GONE:
            pass
    def _send_bytes(self, payload: bytes, content_type: str, extra: dict[str, str] | None = None) -> None:
        """Write an in-memory body with the same disconnect tolerance as a file."""
        try:
            self.send_response(200); self.send_header("Content-Type", content_type)
            for name, value in (extra or {}).items(): self.send_header(name, value)
            self.send_header("Content-Length", str(len(payload))); self.end_headers()
            self.wfile.write(payload)
        except _CLIENT_GONE:
            pass
    def _send_preview(self, path: Path, name: str) -> None:
        """Serve one output inline: a PDF in the viewer, a DOCX as text.

        The ownership check is the caller's (it is the same one
        ``/downloads/`` uses); this only decides how to hand the bytes
        over. ``nosniff`` plus a sandboxed CSP matter here more than on
        a download: the document is rendered on the app's own origin.
        """
        content_type = PREVIEW_TYPES.get(path.suffix.lower())
        if content_type is None:
            self.send_error(404); return
        headers = {
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": PREVIEW_CSP,
            "Cache-Control": "private, no-store",
        }
        if content_type.startswith("text/html"):
            from app.output.preview import docx_preview, text_preview

            title = Path(name).stem or path.stem
            page = (
                docx_preview(path, title)
                if path.suffix.lower() == ".docx"
                else text_preview(path, title)
            )
            self._send_bytes(page.encode("utf-8"), content_type, headers)
            return
        self._send_file(path, content_type, f'inline; filename="{path.name}"', headers)
    def _session_token(self) -> str:
        """Read the session cookie. A missing or unparsable cookie is no session."""
        try:
            morsel = SimpleCookie(self.headers.get("Cookie") or "").get(SESSION_COOKIE)
        except Exception:
            return ""
        return morsel.value if morsel else ""
    def _client_ip(self) -> str:
        """Remote address for login throttling. Proxies are untrusted: raw peer only."""
        try:
            return str((self.client_address or [""])[0] or "")
        except Exception:
            return ""
    def _set_session_cookie(self, token: str) -> dict[str, str]:
        secure = "; Secure" if secure_cookies() else ""
        return {"Set-Cookie": f"{SESSION_COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSION_DAYS * 86400}{secure}"}
    def _clear_session_cookie(self) -> dict[str, str]:
        secure = "; Secure" if secure_cookies() else ""
        return {"Set-Cookie": f"{SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure}"}
    def _user_id(self) -> int:
        """Caller id for the legacy domain routes (library, jobs, reader).

        Without a session this falls back to the anonymous first-user
        resolution so the single-user local build keeps working. That
        fallback is a local-build convenience, not an identity: no
        ``/api/account/*`` route may call this — those use
        :meth:`_require_user`, which answers 401 instead of guessing an
        owner (execution plan phase 0-1, D-16).
        """
        cached = getattr(self, "_cached_user_id", None)
        if cached is not None:
            return int(cached)
        principal = self._principal()
        uid = int(principal["id"]) if principal else int(book_shelves.resolve_user_id(db))
        self._cached_user_id = uid
        return uid

    def _principal(self) -> dict | None:
        """The session's user, or ``None`` — never a guessed owner.

        One answer to "who is this request from" for the surfaces that must
        always know. ``_user_id`` keeps the anonymous first-user fallback for
        the legacy single-user domain routes; account data may never ride it.
        """
        if not hasattr(self, "_cached_principal"):
            try:
                self._cached_principal = user_from_token(db, self._session_token())
            except Exception:
                self._cached_principal = None
        return self._cached_principal

    def _require_user(self) -> int | None:
        """401 unless a valid session names the caller.

        Every ``/api/account/*`` route starts with this. Returns the user's
        id when authenticated; otherwise a Persian 401 has already been sent
        and the caller must stop.
        """
        principal = self._principal()
        if principal is None:
            self._json(
                {"error": "برای دیدن این بخش باید وارد حساب خود شوید."},
                401,
                headers={"Cache-Control": "private, no-store"},
            )
            return None
        return int(principal["id"])
    def _owned_book(self, book_id: object) -> dict | None:
        try:
            return db.fetch_one(
                "SELECT * FROM library_books WHERE id=? AND user_id=?",
                (int(book_id), self._user_id()),
            )
        except (TypeError, ValueError):
            return None
    def _is_admin(self) -> bool:
        return self._user_id() == int(book_shelves.resolve_user_id(db))
    def _job(self, job_id: str) -> Job | None:
        with JOBS_LOCK:
            job = JOBS.get(job_id)
        if job is not None and int(job.user_id) != self._user_id():
            return None
        return job
    def _convert_output(self, convert_id: str, format_name: str) -> Path | None:
        """The file a quick conversion produced, if this user owns it.

        Shared by ``/downloads/convert/`` and ``/preview/convert/`` so the
        two can never disagree about who may read what.
        """
        entry = CONVERTS.get(convert_id)
        if entry and int(entry.get("user_id", 1)) != self._user_id():
            entry = None
        file_path = (entry or {}).get("generated", {}).get(format_name) if entry else None
        if not file_path:
            cand_dir = user_output_dir(self._user_id()) / f"convert_{convert_id}"
            if cand_dir.is_dir():
                from app.output.formats import SUFFIXES as _SUFFIXES
                if format_name not in _SUFFIXES:
                    return None
                for cand in cand_dir.glob(f"*{_SUFFIXES.get(format_name, '')}"):
                    if cand.is_file():
                        file_path = str(cand)
                        break
        candidate = Path(file_path) if file_path else None
        if not candidate or not candidate.is_file() or user_output_dir(self._user_id()) not in candidate.parents:
            return None
        return candidate
    def _resumable_job_for_book(self, book_id: int) -> Job | None:
        """The live job a bulk resume would continue, or ``None``.

        Mirrors ``_job_payload.can_resume``: a resume needs a job still held in
        memory to rebuild the pipeline from, an EPUB that restarted cleanly, and
        a paused/failed run. Restarted servers have no in-memory job to resume,
        so those books are reported skipped instead of silently lost.
        """
        rows = db.fetch_all(
            "SELECT job_id FROM files WHERE book_id=? AND user_id=? AND job_id IS NOT NULL ORDER BY id",
            (book_id, self._user_id()),
        )
        for row in rows:
            job = self._job(str(row["job_id"]))
            if job and job.filetype == "epub" and job.pipeline_job_id and job.status in {"paused", "failed"}:
                return job
        return None
    def _request_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length > 2 * 1024 * 1024:
            raise ValueError("JSON request is too large.")
        payload = json.loads(self.rfile.read(length) or b"{}")
        if not isinstance(payload, dict):
            raise ValueError("JSON body must be an object.")
        return payload

    def do_OPTIONS(self) -> None:
        if not self._host_allowed():
            self._reject("این درخواست از مبدأ مجاز ارسال نشده است."); return
        origin = (self.headers.get("Origin") or "").strip()
        if origin and not _origin_permitted(origin):
            self._reject("این درخواست از مبدأ مجاز ارسال نشده است."); return
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token, Authorization")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self) -> None:
        if not self._host_allowed():
            self._reject("این درخواست از مبدأ مجاز ارسال نشده است."); return
        self._ensure_csrf()
        parsed = urlparse(self.path)
        if calibration_route(self, "GET"): return
        if parsed.path.startswith('/api/library/') and '/glossary/proposal' in parsed.path:
            query = parse_qs(parsed.query)
            origin = (query.get('origin', ['preflight'])[0] or 'preflight').lower()
            book_id = int(parsed.path.split('/')[3])
            if not self._owned_book(book_id):
                self._json({'error': 'کتاب پیدا نشد.'}, 404); return
            try:
                self._json(get_proposal(
                    db, book_id,
                    query.get('from', ['EN'])[0], query.get('to', ['FA'])[0], origin,
                ))
            except LookupError as exc: self._json({'error': str(exc)}, 404)
            except ValueError as exc: self._json({'error': str(exc)}, 400)
            return
        if parsed.path.startswith('/api/library/') and parsed.path.endswith('/glossary'):
            query = parse_qs(parsed.query)
            book_id = int(parsed.path.split('/')[3])
            if not self._owned_book(book_id):
                self._json({'error': 'کتاب پیدا نشد.'}, 404); return
            try:
                with JOBS_LOCK:
                    book_jobs = [job for job in JOBS.values()
                                 if job.paths and int(job.user_id) == self._user_id()]
                for job in book_jobs:
                    _update_progress(job)
                self._json(get_glossary(db, book_id, query.get('from', ['EN'])[0], query.get('to', ['FA'])[0]))
            except LookupError as exc: self._json({'error': str(exc)}, 404)
            except ValueError as exc: self._json({'error': str(exc)}, 400)
            return
        if parsed.path == "/api/preferences":
            uid = self._user_id()
            self._json({"value": get_preferences(uid), "meta": preferences_meta(uid)}); return
        if parsed.path == "/api/reader/settings":
            self._json({"value": reading_settings(self._user_id())}); return
        if parsed.path.startswith("/api/reader/") and parsed.path.endswith("/glossary"):
            job = self._job(parsed.path.split("/")[3])
            if not job or job.filetype != "epub":
                self._json({"error": "Translated EPUB is not available yet."}, 404); return
            self._json({"items": reader_glossary_terms(job.paths if isinstance(job.paths, dict) else None)}); return
        if parsed.path.startswith("/api/reader/") and parsed.path.endswith("/chapters"):
            job = self._job(parsed.path.split("/")[3])
            if not job or job.filetype != "epub" or not job.output_path or not job.output_path.is_file():
                self._json({"error": "Translated EPUB is not available yet."}, 404); return
            try:
                # The header shows the book's own title and author, not the
                # uploaded filename. ``book_meta`` reads the source EPUB and
                # falls back to the filename stem when the file is gone or has
                # no metadata, so this never blanks the header.
                meta = book_meta(job.input_path, title=Path(job.filename).stem)
                self._json({
                    "book": job.filename,
                    "title": meta.title or job.filename,
                    "author": meta.author,
                    "items": reader_chapters(job.output_path),
                })
            except (OSError, ValueError, zipfile.BadZipFile) as exc: self._json({"error": str(exc)}, 422)
            return
        if parsed.path.startswith("/reader/") and "/asset/" in parsed.path:
            rest = parsed.path[len("/reader/"):]
            job_id, _, asset_path = rest.partition("/asset/")
            job = self._job(unquote(job_id))
            if not job or job.filetype != "epub" or not job.output_path or not job.output_path.is_file():
                self.send_error(404); return
            try:
                payload, mime = reader_read_asset(job.output_path, asset_path)
            except (FileNotFoundError, ValueError, OSError, zipfile.BadZipFile):
                self.send_error(404); return
            # An SVG is same-origin active content, so it is served in a
            # sandbox that blocks script execution and outbound requests.
            sandbox = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:"
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Content-Security-Policy", sandbox)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "private, max-age=86400")
            if mime == "image/svg+xml":
                self.send_header("Content-Disposition", "inline")
            try: self.end_headers(); self.wfile.write(payload)
            except _CLIENT_GONE: pass
            return
        if parsed.path.startswith("/api/reader/") and "/chapters/" in parsed.path:
            pieces = parsed.path.split("/")
            job = self._job(pieces[3])
            if not job or job.filetype != "epub" or not job.output_path or not job.output_path.is_file(): self._json({"error": "Translated EPUB is not available yet."}, 404); return
            asset_prefix = f"/reader/{job.id}/asset"
            try:
                chapter_id = int(pieces[5])
                if len(pieces) > 6 and pieces[6] == "blocks":
                    if not job.paths:
                        self._json({"error": "Original chapter data is not available."}, 404); return
                    self._json({"items": reader_chapter_blocks(job.paths, job.output_path, chapter_id, asset_prefix=asset_prefix)})
                else:
                    self._json(reader_chapter(job.output_path, chapter_id, asset_prefix=asset_prefix))
            except (IndexError, ValueError, OSError, zipfile.BadZipFile) as exc: self._json({"error": str(exc)}, 404)
            return
        if not spa_enabled() and parsed.path.startswith("/workspace/job/"):
            job = self._job(parsed.path.rstrip("/").rsplit("/", 1)[-1])
            if not job: self.send_error(404); return
            data = job_detail_page(job.id).encode("utf-8")
            try: self.send_response(HTTPStatus.OK); self.send_header("Content-Type", "text/html; charset=utf-8"); self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)
            except _CLIENT_GONE: pass
            return
        if not spa_enabled() and parsed.path.startswith("/reader/"):
            job = self._job(parsed.path.rsplit("/", 1)[-1])
            if not job or job.filetype != "epub" or not job.output_path or not job.output_path.is_file(): self.send_error(404); return
            data = reader_page(job.id).encode("utf-8")
            try: self.send_response(HTTPStatus.OK); self.send_header("Content-Type", "text/html; charset=utf-8"); self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)
            except _CLIENT_GONE: pass
            return
        if parsed.path == "/api/dashboard/summary":
            self._json(dashboard_summary(self._user_id())); return
        if parsed.path == "/api/auth/me":
            user = user_from_token(db, self._session_token())
            if user is None: self._json({"error": "وارد نشده‌اید."}, 401); return
            self._json({"user": {**user, "is_admin": self._is_admin()}}); return
        if parsed.path == "/api/auth/sessions":
            try:
                items = auth_list_sessions(db, self._session_token())
            except LookupError as exc: self._json({"error": str(exc)}, 401); return
            self._json({"items": items}); return
        if parsed.path == "/api/auth/events":
            try:
                query = parse_qs(parsed.query)
                try:
                    limit = int((query.get("limit") or ["50"])[0])
                except (TypeError, ValueError):
                    limit = 50
                items = auth_list_events(db, self._session_token(), limit)
            except LookupError as exc: self._json({"error": str(exc)}, 401); return
            self._json({"items": items}); return
        if parsed.path == "/api/auth/oauth/google/start":
            try:
                from app.auth import oauth as auth_oauth
                self._json(auth_oauth.google_start(db)); return
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 422); return
        if parsed.path == "/api/auth/oauth/status":
            from app.auth import oauth as auth_oauth
            self._json(auth_oauth.provider_status()); return
        if parsed.path == "/api/auth/oauth/apple/start":
            try:
                from app.auth import oauth as auth_oauth
                self._json(auth_oauth.apple_start(db)); return
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 422); return
        if parsed.path in {"/api/auth/oauth/google/callback", "/api/auth/oauth/apple/callback"}:
            from urllib.parse import quote as _quote
            query = parse_qs(parsed.query)
            provider = "google" if "google" in parsed.path else "apple"
            try:
                from app.auth import oauth as auth_oauth
                finish = auth_oauth.google_callback if provider == "google" else auth_oauth.apple_callback
                _, token = finish(db, (query.get("code") or [""])[0], (query.get("state") or [""])[0])
            except Exception as exc:
                origin = auth_oauth.frontend_origin()
                self.send_response(302)
                self.send_header("Location", (origin + "/login?auth_error=" + _quote(str(exc)[:200])) if origin else ("/login?auth_error=" + _quote(str(exc)[:200])))
                self.end_headers(); return
            from app.auth import oauth as auth_oauth
            origin = auth_oauth.frontend_origin()
            self.send_response(302)
            self.send_header("Location", (origin + "/library") if origin else "/library")
            for name, value in self._set_session_cookie(token).items(): self.send_header(name, value)
            self.end_headers(); return
        if parsed.path == "/api/account/portal":
            uid = self._require_user()
            if uid is None: return
            overview = account_overview(uid)
            # Phase 3 (D-02/H): the sale catalog travels with the portal only
            # when crypto checkout is actually enabled on this deployment —
            # otherwise the UI hides the section entirely (no coming-soon).
            checkout_on = account_crypto.checkout_enabled()
            self._json({
                "overview": overview,
                "wallet": account_wallet(overview["account"]),
                "plans": plans_catalog(),
                "packages": credit_packages(),
                "api_keys": account_api_keys(uid),
                "marketplace": account_marketplace("", uid),
                "orders": account_orders(uid),
                "publisher": publisher_overview(uid),
                # Honest plan display (D-07): an expired plan says so instead
                # of pretending it is still active.
                "plan_state": account_crypto.plan_state(overview["account"]),
                "sale": account_crypto.catalog() if checkout_on else None,
                # Server-owned flags: ``provider_settings`` gates the admin-only
                # settings link (phase 0-5) and keeps a normal user's account
                # free of CTAs to surfaces they cannot change. ``checkout``
                # mirrors billing.crypto.enabled from the live config.
                "capabilities": {
                    **account_capabilities(),
                    "provider_settings": self._is_admin(),
                    "checkout": checkout_on,
                },
            }, headers={"Cache-Control": "private, no-store"}); return
        if parsed.path == "/api/account/ledger":
            uid = self._require_user()
            if uid is None: return
            query = parse_qs(parsed.query)
            one = lambda key, default="": (query.get(key) or [default])[0]
            cursor_raw = one("cursor")
            try:
                cursor = int(cursor_raw) if cursor_raw else None
            except ValueError:
                self._json({"error": "شناسهٔ صفحه نامعتبر است."}, 400); return
            try:
                limit = int(one("limit", "25") or 25)
            except ValueError:
                self._json({"error": "تعداد ردیف نامعتبر است."}, 400); return
            self._json(account_ledger(
                uid, cursor=cursor, limit=limit,
                date_from=one("from"), date_to=one("to"), kind=one("kind"),
            ), headers={"Cache-Control": "private, no-store"}); return
        if parsed.path == "/api/account/usage":
            uid = self._require_user()
            if uid is None: return
            query = parse_qs(parsed.query)
            one = lambda key, default="": (query.get(key) or [default])[0]
            self._json(account_usage_summary(
                uid, date_from=one("from"), date_to=one("to"),
                group=one("group", "day") or "day",
            ), headers={"Cache-Control": "private, no-store"}); return
        if parsed.path == "/api/account/storage":
            uid = self._require_user()
            if uid is None: return
            self._json(account_storage_payload(uid), headers={"Cache-Control": "private, no-store"}); return
        if parsed.path == "/api/account/backup":
            if self._require_user() is None: return
            if not self._is_admin():
                self._json({"error": "دسترسی به بکاپ فقط برای مدیر سرور است."}, 403); return
            backups = db.list_backups()
            if not backups or not backups[0].is_file(): self._json({"error": "بکاپی وجود ندارد."}, 404); return
            latest = backups[0]
            self._send_file(latest, "application/octet-stream", f'attachment; filename="{latest.name}"',
                            extra={"Cache-Control": "private, no-store"})
            return
        if parsed.path == "/api/billing/crypto/invoices":
            uid = self._require_user()
            if uid is None: return
            self._json({"invoices": account_crypto.list_invoices(uid)},
                       headers={"Cache-Control": "private, no-store"}); return
        if parsed.path.startswith("/api/billing/crypto/invoice/"):
            uid = self._require_user()
            if uid is None: return
            remainder = parsed.path[len("/api/billing/crypto/invoice/"):]
            invoice_part, _, suffix = remainder.partition("/")
            try:
                invoice_id = int(invoice_part)
            except ValueError:
                self._json({"error": "شناسهٔ فاکتور نامعتبر است."}, 400); return
            try:
                if suffix == "receipt.txt":
                    text = account_crypto.receipt_text(invoice_id, uid)
                    self._send_bytes(
                        text.encode("utf-8"), "text/plain; charset=utf-8",
                        extra={"Content-Disposition": f'attachment; filename="kalima-invoice-{invoice_id}.txt"',
                               "Cache-Control": "private, no-store"},
                    )
                elif suffix == "":
                    self._json(account_crypto.invoice_payload(invoice_id, uid),
                               headers={"Cache-Control": "private, no-store"})
                else:
                    self._json({"error": "مسیر پیدا نشد."}, 404)
            except LookupError as exc: self._json({"error": str(exc)}, 404)
            return
        if parsed.path == "/api/account/marketplace":
            uid = self._require_user()
            if uid is None: return
            self._json(account_marketplace(parse_qs(parsed.query).get("kind", [""])[0], uid), headers={"Cache-Control": "private, no-store"}); return
        if parsed.path == "/api/jobs":
            status_filter = dict(item.split("=", 1) for item in parsed.query.split("&") if "=" in item).get("status") if parsed.query else None
            uid = self._user_id()
            with JOBS_LOCK:
                jobs = [_job_payload(job) for job in JOBS.values()
                        if int(job.user_id) == uid and (not status_filter or job.status == status_filter)]
            self._json({"items": jobs, "total": len(jobs)}); return
        if parsed.path == "/api/languages":
            self._json({"items": [{"code": code, "name": name} for code, name in [("EN", "English"), ("FA", "فارسی"), ("DE", "Deutsch"), ("FR", "Français"), ("AR", "العربية")]]}); return
        if parsed.path == "/api/models":
            self._json({"items": [{"id": model_id, "provider": "configured", "available": True} for model_id in SUPPORTED_MODELS]}); return
        if parsed.path == "/api/profiles":
            self._json({"items": db.fetch_all("SELECT id, name, temperature, preserve_html, preserve_quotes, glossary_id, created_at, updated_at FROM translation_profiles WHERE user_id=? ORDER BY name", (self._user_id(),))}); return
        if parsed.path == "/api/providers":
            config = read_config_safe().get("openai", {})
            self._json({"items": [{"name": "configured", "base_url": config.get("base_url") or DEFAULT_BASE_URL, "enabled": bool(config.get("api_key"))}]}); return
        if parsed.path.startswith("/api/providers/") and parsed.path.endswith("/models"):
            self._json({"items": [{"id": DEFAULT_MODEL, "available": True}]}); return
        if parsed.path == "/api/provider-config":
            # Single source of truth: config/config.yaml. The account
            # settings page and every other API check read from here so
            # the base URL can never drift into a second, disconnected path.
            config = read_config_safe().get("openai", {}) or {}
            translation_config = read_config_safe().get("translation", {}) or {}
            self._json({
                "base_url": config.get("base_url") or DEFAULT_BASE_URL,
                "has_api_key": bool(config.get("api_key")),
                "default_model": translation_config.get("default_model", DEFAULT_MODEL),
                "max_concurrency": max(1, min(int(translation_config.get("max_concurrency", 3)), MAX_TRANSLATION_CONCURRENCY)),
            }); return
        if parsed.path == "/api/glossaries":
            self._json({"items": db.fetch_all("SELECT g.*, COUNT(t.id) AS term_count FROM glossaries g LEFT JOIN glossary_terms t ON t.glossary_id=g.id WHERE g.user_id=? GROUP BY g.id ORDER BY g.name", (self._user_id(),))}); return
        if parsed.path == "/api/memory/search":
            self._json({"items": db.fetch_all("SELECT * FROM translation_memory WHERE user_id=? ORDER BY last_used_at DESC LIMIT 100", (self._user_id(),))}); return
        if parsed.path == "/api/memory/export":
            self._json({"items": db.fetch_all("SELECT * FROM translation_memory WHERE user_id=? ORDER BY id", (self._user_id(),))}); return
        if parsed.path == "/api/library":
            self._json(library_summary(parsed.query, _library_user_id(self._session_token()))); return
        if parsed.path == "/api/reading/stats":
            query = parse_qs(parsed.query)
            try: days = int((query.get("days", ["30"])[0] or "30"))
            except (TypeError, ValueError): days = 30
            self._json(book_shelves.reading_stats(db, _library_user_id(self._session_token()), days)); return
        if parsed.path.startswith("/api/library/") and parsed.path.endswith("/files"):
            book_id = parsed.path.split("/")[3]
            book = self._owned_book(book_id)
            if not book: self._json({"error": "Book not found."}, 404); return
            self._json({"book": book, "items": db.fetch_all("SELECT * FROM files WHERE book_id=? AND user_id=? ORDER BY id", (book_id, self._user_id()))}); return
        if parsed.path.startswith("/api/library/") and parsed.path.count("/") == 3:
            book_id = parsed.path.rsplit("/", 1)[-1]
            uid = _library_user_id(self._session_token())
            result = next((item for item in library_summary("", uid)["items"] if str(item["id"]) == book_id), None)
            if not result: self._json({"error": "Book not found."}, 404); return
            self._json(result); return
        if parsed.path.startswith("/api/analytics/"):
            query = parse_qs(parsed.query)

            def one(name, default=None):
                return (query.get(name) or [default])[0]

            all_users = one("scope", "mine") == "all"
            if all_users and not self._is_admin():
                self._json({"error": "forbidden"}, 403); return
            common = {
                "since": one("since", "30d"),
                "until": one("until"),
                "job_id": one("job_id"),
                "model": one("model"),
                "all_users": all_users,
            }
            try:
                if parsed.path == "/api/analytics/overview":
                    self._json(analytics_service.overview(
                        db, self._user_id(), stage=one("stage"), **common,
                    )); return
                if parsed.path == "/api/analytics/jobs":
                    self._json(analytics_service.jobs(
                        db, self._user_id(),
                        sort=one("sort", "cost"),
                        limit=one("limit", "50"),
                        offset=one("offset", "0"),
                        **common,
                    )); return
                if parsed.path == "/api/analytics/cost":
                    self._json(analytics_service.cost(
                        db, self._user_id(),
                        stage=one("stage"),
                        bucket=one("bucket", "day"),
                        **common,
                    )); return
            except ValueError as exc:
                self._json({"error": str(exc)}, 400); return
            self._json({"error": "not found"}, 404); return
        if parsed.path == "/api/settings":
            self._json(get_system_settings(db, is_admin=self._is_admin())); return
        if parsed.path == "/api/logs":
            query = parse_qs(parsed.query)
            scope = (query.get("scope") or ["mine"])[0]
            all_users = scope == "all"
            if all_users and not self._is_admin():
                self._json({"error": "forbidden"}, 403); return
            try:
                self._json(logs_list_events(
                    db,
                    self._user_id(),
                    level=(query.get("level") or [None])[0],
                    category=(query.get("category") or [None])[0],
                    job_id=(query.get("job_id") or [None])[0],
                    since=(query.get("since") or [None])[0],
                    until=(query.get("until") or [None])[0],
                    q=(query.get("q") or [None])[0],
                    limit=(query.get("limit") or [100])[0],
                    before_id=(query.get("before_id") or [None])[0],
                    all_users=all_users,
                )); return
            except ValueError as exc:
                self._json({"error": str(exc)}, 400); return
        if parsed.path == "/api/logs/summary":
            query = parse_qs(parsed.query)
            scope = (query.get("scope") or ["mine"])[0]
            all_users = scope == "all"
            if all_users and not self._is_admin():
                self._json({"error": "forbidden"}, 403); return
            try:
                self._json(logs_summary(
                    db,
                    self._user_id(),
                    since=(query.get("since") or ["24h"])[0],
                    job_id=(query.get("job_id") or [None])[0],
                    all_users=all_users,
                )); return
            except ValueError as exc:
                self._json({"error": str(exc)}, 400); return
        if parsed.path.startswith("/api/jobs/") and (parsed.path.endswith("/logs") or parsed.path.endswith("/events")):
            query = parse_qs(parsed.query)
            scope = (query.get("scope") or ["mine"])[0]
            all_users = scope == "all"
            if all_users and not self._is_admin():
                self._json({"error": "forbidden"}, 403); return
            payload = logs_job_events(
                db,
                parsed.path.split("/")[-2],
                self._user_id(),
                order=(query.get("order") or ["asc"])[0],
                all_users=all_users,
            )
            if payload is None:
                self._json({"error": "کار موردنظر پیدا نشد."}, 404); return
            self._json(payload); return
        if parsed.path.startswith("/api/jobs/") and parsed.path.endswith("/chunks"):
            self._json(_job_chunks_payload(self._job(parsed.path.split("/")[-2]))); return
        if parsed.path == "/api/health":
            try:
                config = get_openai_config()
                if "verify=1" in parsed.query: OpenAI(**config).models.list(); message = "اتصال سرویس ترجمه برقرار است"
                else: message = "تنظیمات سرویس ترجمه آماده است"
                self._json({"status":"ready","message":message,"version":KALIMA_VERSION}); return
            except Exception as exc: self._json({"status":"error","message":_friendly_error(exc),"version":KALIMA_VERSION}); return
        if parsed.path == "/api/version":
            self._json({"name": "kalima", "version": KALIMA_VERSION}); return
        if parsed.path == "/api/metrics":
            if not self._is_admin():
                self._json({"error": "متریک‌های سرور فقط برای مدیر است."}, 403); return
            snapshot = METRICS.snapshot()
            job_stats = _scheduler().stats()
            if parse_qs(parsed.query).get("format", [""])[0] == "prometheus":
                body = prometheus_text(snapshot, job_stats).encode("utf-8")
                try:
                    self.send_response(200)
                    self.send_header("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers(); self.wfile.write(body)
                except _CLIENT_GONE: pass
                return
            self._json({"version": KALIMA_VERSION, **snapshot, "jobs": job_stats}); return
        if parsed.path.startswith("/api/jobs/") and parsed.path.count("/") == 3:
            job=self._job(parsed.path.rsplit("/",1)[-1])
            if not job: self._json({"error":"کار موردنظر پیدا نشد."},404); return
            self._json(_job_payload(job)); return
        if parsed.path.startswith("/covers/"):
            name = parsed.path[len("/covers/"):]
            if not re.fullmatch(r"[0-9]+\.(jpg|jpeg|png|webp|gif)", name):
                self.send_error(404); return
            book_id = name.split(".", 1)[0]
            book = self._owned_book(book_id)
            if not book:
                self.send_error(404); return
            cover_file = user_covers_dir(self._user_id()) / name
            if not cover_file.is_file() and self._is_admin():
                legacy = COVERS_DIR / name
                if legacy.is_file():
                    cover_file = legacy
            if not cover_file.is_file():
                self.send_error(404); return
            mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
            self._send_file(cover_file, mime, extra={"Cache-Control": "private, max-age=86400"})
            return
        if parsed.path.startswith("/preview/"):
            if parsed.path.startswith("/preview/convert/"):
                rest = parsed.path[len("/preview/convert/"):]
                if "/" not in rest:
                    self.send_error(404); return
                convert_id, format_name = rest.split("/", 1)
                converted = self._convert_output(convert_id, format_name)
                if converted is None:
                    self.send_error(404); return
                self._send_preview(converted, converted.name)
                return
            if parsed.path.count("/") == 3:
                job_id, asset_name = parsed.path[len("/preview/"):].split("/", 1)
                job = self._job(job_id)
                asset_path = (job.assets or {}).get(asset_name) if job else None
                asset_file = Path(asset_path) if asset_path else None
                if not asset_file or not asset_file.is_file() or user_output_dir(job.user_id) not in asset_file.parents:
                    self.send_error(404); return
                self._send_preview(asset_file, asset_name)
                return
            job = self._job(parsed.path.rsplit("/", 1)[-1])
            if not job or not job.output_path or not job.output_path.is_file():
                self.send_error(404); return
            self._send_preview(job.output_path, job.output_path.name)
            return
        if parsed.path.startswith("/downloads/"):
            if parsed.path.startswith("/downloads/convert/"):
                rest = parsed.path[len("/downloads/convert/"):]
                if "/" in rest:
                    convert_id, format_name = rest.split("/", 1)
                    converted = self._convert_output(convert_id, format_name)
                    if converted is None:
                        self.send_error(404); return
                    self._send_file(converted, "application/octet-stream", f'attachment; filename="{converted.name}"')
                    return
            if parsed.path.startswith("/downloads/rescue/"):
                job = self._job(parsed.path.rsplit("/", 1)[-1])
                rescue_path = user_output_dir(job.user_id) / f"{job.id}_rescue.zip" if job else None
                if not rescue_path or not rescue_path.is_file(): self.send_error(404); return
                self._send_file(rescue_path, "application/zip", f'attachment; filename="{rescue_path.name}"')
                return
            if parsed.path.count("/") == 3:
                asset_job_id, asset_name = parsed.path[len("/downloads/"):].split("/", 1)
                asset_job = self._job(asset_job_id)
                asset_path = (asset_job.assets or {}).get(asset_name) if asset_job else None
                asset_file = Path(asset_path) if asset_path else None
                if not asset_file or not asset_file.is_file() or user_output_dir(asset_job.user_id) not in asset_file.parents:
                    self.send_error(404); return
                self._send_file(asset_file, "application/octet-stream", f'attachment; filename="{asset_file.name}"')
                return
            job=self._job(parsed.path.rsplit("/",1)[-1])
            if not job or not job.output_path or not job.output_path.is_file(): self.send_error(404); return
            self._send_file(job.output_path, "application/octet-stream", f'attachment; filename="{job.output_path.name}"')
            return
        if self._serve_spa(parsed.path): return
        self.send_error(404)
    def do_POST(self) -> None:
        if not self._guarded(): return
        if calibration_route(self, "POST"): return
        path=urlparse(self.path).path
        if path in {"/api/auth/signup", "/api/auth/login", "/api/auth/logout",
                      "/api/auth/change-password", "/api/auth/sessions/revoke", "/api/auth/revoke-all",
                      "/api/auth/email-code/request", "/api/auth/email-code/verify",
                      "/api/auth/password-reset/request", "/api/auth/password-reset/confirm"}:
            try: body = self._request_json()
            except (ValueError, json.JSONDecodeError) as exc: self._json({"error": str(exc)}, 400); return
            if path == "/api/auth/logout":
                auth_logout(db, self._session_token())
                self._json({"ok": True}, headers=self._clear_session_cookie()); return
            if path == "/api/auth/password-reset/request":
                try:
                    self._json(auth_request_password_reset(db, body.get("email")))
                except LookupError as exc: self._json({"error": str(exc)}, 429)
                except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400)
                return
            if path == "/api/auth/password-reset/confirm":
                try:
                    user = auth_reset_password(db, body.get("email"), body.get("code"), body.get("new_password"))
                    self._json({"user": user}, headers=self._clear_session_cookie())
                except LookupError as exc: self._json({"error": str(exc)}, 401)
                except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400)
                return
            if path == "/api/auth/email-code/request":
                try:
                    result = auth_request_email_code(db, body.get("email"))
                except LookupError as exc: self._json({"error": str(exc)}, 429); return
                except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400); return
                self._json(result); return
            if path == "/api/auth/email-code/verify":
                try:
                    user, token = auth_verify_email_code(db, body.get("email"), body.get("code"))
                except LookupError as exc: self._json({"error": str(exc)}, 401); return
                except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400); return
                self._json({"user": user}, headers=self._set_session_cookie(token)); return
            try:
                if path == "/api/auth/change-password":
                    user = auth_change_password(db, self._session_token(), body.get("current_password"), body.get("new_password"))
                    self._json({"user": user}); return
                if path == "/api/auth/sessions/revoke":
                    try:
                        auth_revoke_session(db, self._session_token(), body.get("session_id"))
                    except LookupError as exc:
                        self._json({"error": str(exc)}, 401 if str(exc) == "وارد نشده‌اید." else 404); return
                    self._json({"ok": True}); return
                if path == "/api/auth/revoke-all":
                    closed = auth_revoke_all_sessions(db, self._session_token())
                    self._json({"ok": True, "closed": closed}); return
                if path == "/api/auth/signup":
                    auth_signup(db, body.get("email"), body.get("password"), body.get("display_name", ""))
                user, token = auth_login(db, body.get("email"), body.get("password"), ip=self._client_ip())
            except LookupError as exc:
                status = 409 if path == "/api/auth/signup" else 401
                if "تلاش‌های ناموفق" in str(exc):
                    status = 429
                self._json({"error": str(exc)}, status); return
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400); return
            self._json({"user": user}, 201 if path == "/api/auth/signup" else 200, headers=self._set_session_cookie(token)); return
        if path.startswith('/api/library/') and path.endswith('/translate'):
            try:
                body = self._request_json()
                book_id = int(path.split('/')[3])
                if not self._owned_book(book_id):
                    raise LookupError('کتاب پیدا نشد.')
                snapshot = get_glossary(db, book_id, body.get('from_lang', 'EN'), body.get('to_lang', 'FA'))
                auto_extract = body.get('auto_glossary', True)
                if type(auto_extract) is not bool:
                    raise ValueError('گزینهٔ واژه‌نامهٔ خودکار باید روشن یا خاموش باشد.')
                snapshot['auto_extract'] = auto_extract
                source = db.fetch_one("SELECT * FROM files WHERE book_id=? AND user_id=? AND kind='original' ORDER BY id LIMIT 1", (book_id, self._user_id()))
                if not source or not Path(source['path']).is_file():
                    raise ValueError('فایل اصلی کتاب در دسترس نیست.')
                model = body.get('model', DEFAULT_MODEL)
                if not isinstance(model, str) or not model.strip() or len(model) > 150 or any(char in model for char in '/\\:'):
                    raise ValueError('مدل نامعتبر است.')
                options = dict(from_lang=snapshot['source_language'], to_lang=snapshot['target_language'], model=model.strip(), mode='fast', prompt='', outputs=body.get('outputs') or '', glossary_snapshot=json.dumps(snapshot, ensure_ascii=False))
                uid = self._user_id()
                with JOBS_LOCK:
                    if _user_has_active_job(uid):
                        self._json({'error': 'یک ترجمه در حال اجراست.'}, 409); return
                    job = Job(uuid.uuid4().hex[:12], source['display_name'] or Path(source['path']).name, Path(source['path']), source['extension'], source['size_bytes'], options, options['from_lang'], options['to_lang'], options['model'], 'fast', user_id=uid)
                    _charge_job_start(uid, job.id)
                    _persist_job(job)
                    db.execute('INSERT INTO files(user_id,job_id,book_id,path,kind,display_name,extension,size_bytes,created_at) VALUES (?,?,?,?,?,?,?,?,?)', (uid, job.id, book_id, source['path'], 'original', job.filename, job.filetype, job.file_size, now()))
                    JOBS[job.id] = job
                _scheduler().submit(job)
                self._json({'id': job.id}, 201)
            except account_billing.InsufficientCredit as exc: self._json({'error': str(exc)}, 402)
            except LookupError as exc: self._json({'error': str(exc)}, 404)
            except (ValueError, TypeError) as exc: self._json({'error': str(exc)}, 400)
            return
        if path == "/api/convert":
            content_type = self.headers.get("Content-Type","")
            if "multipart/form-data" not in content_type:
                self._json({"error": "فرم آپلود نامعتبر است."},400); return
            try:
                size = int(self.headers.get("Content-Length","0"))
                limit = get_upload_limit_bytes()
                if not 0 < size <= limit:
                    raise ValueError(f"فایل خالی است یا بیش از {limit // (1024 * 1024)} مگابایت حجم دارد.")
                message = BytesParser(policy=policy.default).parsebytes(f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode()+self.rfile.read(size))
                fields, upload_name, upload_data = {}, "", b""
                for part in message.iter_parts():
                    name = part.get_param("name",header="content-disposition")
                    if not name: continue
                    payload = part.get_payload(decode=True) or b""
                    if part.get_filename():
                        upload_name, upload_data = part.get_filename(), payload
                    else:
                        value = payload.decode("utf-8",errors="replace")
                        fields[name] = fields[name]+","+value if name in fields else value
            except (ValueError,OSError) as exc:
                self._json({"error":str(exc)},400); return
            filename = _safe_filename(upload_name)
            suffix = Path(filename).suffix.lower()
            if not filename or suffix not in {".epub",".pdf",".srt",".txt",".md"}:
                self._json({"error":"فرمت فایل برای تبدیل پشتیبانی نمی‌شود. (EPUB, PDF, SRT, TXT)"},400); return
            convert_id = uuid.uuid4().hex[:10]
            input_path = user_upload_dir(self._user_id()) / f"convert_{convert_id}_{filename}"
            try:
                check_user_quota(self._user_id(), len(upload_data))
                ensure_disk_space(input_path.parent, required_bytes=len(upload_data) * 3)
                input_path.write_bytes(upload_data)
            except (OSError, ValueError) as exc:
                if input_path.exists(): input_path.unlink(missing_ok=True)
                self._json({"error":str(exc)},400); return
            formats_str = fields.get("convert_outputs") or fields.get("formats") or fields.get("outputs") or ""
            try:
                normalized = normalize_convert_formats(formats_str)
                if not normalized:
                    raise ValueError("حداقل یک فرمت خروجی انتخاب کنید.")
            except ValueError as exc:
                if input_path.exists(): input_path.unlink(missing_ok=True)
                self._json({"error":str(exc)},400); return
            try:
                output_dir = user_output_dir(self._user_id()) / f"convert_{convert_id}"
                output_dir.mkdir(parents=True, exist_ok=True)
                result = convert_file(input_path, output_dir, normalized, title=Path(filename).stem)
                with CONVERTS_LOCK:
                    CONVERTS[convert_id] = {"generated": result["generated"], "source": filename, "created_at": now(), "user_id": self._user_id()}
                versions = [{"name": name, "download": f"/downloads/convert/{convert_id}/{name}", "filename": Path(pp).name} for name, pp in result["generated"].items()]
                self._json({"id": convert_id, "versions": versions, "generated": result["generated"]}, 201)
            except Exception as exc:
                traceback.print_exc()
                self._json({"error": str(exc)}, 500)
            finally:
                try:
                    if input_path.exists(): input_path.unlink()
                except Exception:
                    pass
            return
        # Resource creation and import endpoints
        if path == "/api/glossaries":
            try: body = self._request_json()
            except (ValueError, json.JSONDecodeError) as exc: self._json({"error": str(exc)}, 400); return
            name = str(body.get("name", "")).strip()
            if not name: self._json({"error": "Glossary name is required."}, 400); return
            try:
                gid = db.execute("INSERT INTO glossaries(user_id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)", (self._user_id(), name, str(body.get("description", "")), now(), now()))
            except Exception as exc: self._json({"error": "Glossary already exists or is invalid."}, 409); return
            self._json({"id": gid, "name": name}, 201); return
        if path == "/api/memory":
            try: body = self._request_json()
            except (ValueError, json.JSONDecodeError) as exc: self._json({"error": str(exc)}, 400); return
            required = ["source_text", "translated_text", "source_language", "target_language"]
            if any(not str(body.get(k, "")).strip() for k in required): self._json({"error": "source_text, translated_text and languages are required."}, 400); return
            from app.translation.memory import manual_fingerprint
            values = tuple(str(body.get(k, "")) for k in required)
            fingerprint = manual_fingerprint(self._user_id(), values[0], values[2], values[3])
            db.execute("INSERT INTO translation_memory(user_id, source_text, translated_text, source_language, target_language, source, confidence, last_used_at, translation_fingerprint, profile_version, profile_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '{\"manual\":true}') ON CONFLICT(user_id, translation_fingerprint) DO UPDATE SET translated_text=excluded.translated_text, confidence=excluded.confidence, last_used_at=excluded.last_used_at", (self._user_id(),) + values + (str(body.get("source", "manual")), float(body.get("confidence", 1)), now(), fingerprint))
            self._json({"ok": True}, 201); return
        if path == "/api/memory/import":
            try: body = self._request_json(); entries = body.get("items", body.get("entries", []))
            except (ValueError, json.JSONDecodeError) as exc: self._json({"error": str(exc)}, 400); return
            count = 0
            for item in entries if isinstance(entries, list) else []:
                try:
                    from app.translation.memory import manual_fingerprint
                    source_language, target_language = item.get("source_language", "EN"), item.get("target_language", "FA")
                    fingerprint = manual_fingerprint(self._user_id(), item["source_text"], source_language, target_language)
                    db.execute("INSERT INTO translation_memory(user_id, source_text, translated_text, source_language, target_language, source, confidence, last_used_at, translation_fingerprint, profile_version, profile_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '{\"manual\":true}') ON CONFLICT(user_id, translation_fingerprint) DO UPDATE SET translated_text=excluded.translated_text, last_used_at=excluded.last_used_at", (self._user_id(), item["source_text"], item["translated_text"], source_language, target_language, item.get("source", "import"), float(item.get("confidence", 1)), now(), fingerprint)); count += 1
                except (KeyError, TypeError, ValueError): continue
            self._json({"imported": count}); return
        if path == "/api/profiles":
            try: body = self._request_json()
            except (ValueError, json.JSONDecodeError) as exc: self._json({"error": str(exc)}, 400); return
            name, prompt = str(body.get("name", "")).strip(), str(body.get("system_prompt", "")).strip()
            if not name or not prompt: self._json({"error": "name and system_prompt are required."}, 400); return
            try:
                pid = db.execute("INSERT INTO translation_profiles(user_id, name, system_prompt, temperature, preserve_html, preserve_quotes, glossary_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", (self._user_id(), name, prompt, float(body.get("temperature", .2)), int(bool(body.get("preserve_html", True))), int(bool(body.get("preserve_quotes", True))), body.get("glossary_id"), now(), now()))
            except Exception: self._json({"error": "Profile already exists or is invalid."}, 409); return
            self._json({"id": pid, "name": name}, 201); return
        if path == "/api/jobs/upload":
            # Store a book without translating it, so the estimate dialog has a
            # path to measure. The real start is still POST /api/jobs, which will
            # re-read the file; storing it twice costs disk, and re-uploading on
            # confirm would be worse, so this returns a path the client hands back
            # as `upload_token` and the start route looks it up.
            try:
                fields, filename, payload = _parse_upload(self)
                target = _store_upload(filename, payload, self._user_id())
            except ValueError as exc: self._json({"error": str(exc)}, 400); return
            except OSError as exc: self._json({"error": str(exc)}, 500); return
            self._json({
                "file_path": str(target),
                "upload_id": target.name,
                "filename": filename,
                "size": len(payload),
            }, 201); return
        if path == "/api/jobs/estimate":
            # This used to answer from the file's size in bytes:
            #   chunks = ceil(file_size / 12000); seconds = chunks * 4; cost = 0.0
            # None of which was a measurement. The cost was a hardcoded zero, and
            # shown beside a "start translating" button a zero reads as "free"
            # rather than "unknown". The count ignored how the book actually
            # chunks, and the time ignored max_concurrency -- so it overstated by
            # roughly 12x. The real numbers come from app/jobs/estimate.py, which
            # runs the same chunker the translator will.
            try:
                body = self._request_json()
                file_path = str(body.get("file_path") or body.get("path") or "")
                if not file_path:
                    raise ValueError("file_path is required.")
                requested = Path(file_path).resolve()
                root = user_upload_dir(self._user_id()).resolve()
                if root not in requested.parents or not requested.is_file():
                    raise LookupError("فایل موردنظر پیدا نشد.")
                file_path = str(requested)
                model = str(body.get("model") or DEFAULT_MODEL)
                settings = get_translation_config()
                mode = str(body.get("mode") or "fast")
                concurrency = int(
                    body.get("concurrency")
                    or settings.get("max_concurrency")
                    or MAX_TRANSLATION_CONCURRENCY
                )
                # Glossary learning is opt-in and off by default, and it adds one
                # LLM call per chunk, so it has to be priced and timed separately
                # rather than folded in silently.
                glossary_auto = bool(
                    body.get("glossary_auto")
                    or settings.get("glossary_mode") in {"inline", "deferred"}
                )
                self._json(estimate(
                    file_path=file_path,
                    model=model,
                    concurrency=concurrency,
                    mode=mode,
                    glossary_auto=glossary_auto,
                    source_lang=str(body.get("from_lang") or settings.get("default_from_lang") or ""),
                    target_lang=str(body.get("to_lang") or settings.get("default_to_lang") or ""),
                    max_tokens=int(settings.get("chunk_max_tokens") or 1200),
                    context_window=int(settings.get("chunk_context_window") or 2),
                ).to_payload()); return
            except LookupError as exc: self._json({"error": str(exc)}, 404); return
            except (ValueError, TypeError, json.JSONDecodeError) as exc: self._json({"error": str(exc)}, 400); return
            except Exception as exc: self._json({"error": _friendly_error(exc)}, 500); return
        if path == "/api/provider-config/test":
            try:
                body = self._request_json()
                config, model = _candidate_provider_config(body)
                self._json(_verify_provider_config(config, model)); return
            except Exception as exc:
                self._json({"error": _friendly_error(exc)}, 502); return
        if path == "/api/account/checkout":
            # Phase 3 (contract §G): crypto checkout. The server fixes the
            # amount, currency and address; the client only names the target.
            # An ``Idempotency-Key`` header replays the original invoice, a
            # second active invoice for the same target is a 409.
            uid = self._require_user()
            if uid is None: return
            try:
                body = self._request_json()
                invoice = account_crypto.create_invoice(
                    uid,
                    str(body.get("target", "")),
                    str(body.get("id") or body.get("reference_id") or ""),
                    topup_usdt=body.get("amount_usdt"),
                    idempotency_key=str(self.headers.get("Idempotency-Key") or ""),
                )
                self._json(invoice, 201, headers={"Cache-Control": "private, no-store"})
            except account_crypto.CheckoutDisabled as exc: self._json({"error": str(exc)}, 403)
            except account_crypto.InvoiceError as exc: self._json({"error": str(exc)}, 400)
            except account_crypto.InvoiceConflict as exc:
                self._json({"error": str(exc), "invoice_id": exc.invoice_id}, 409)
            except LookupError as exc: self._json({"error": str(exc)}, 404)
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400)
            return
        if path == "/api/account/email/change":
            # Phase 0-2: the identity change starts here. The password step-up
            # (or the OAuth-only code-to-current-address path) happens in the
            # service; this route only maps failure kinds to honest statuses.
            uid = self._require_user()
            if uid is None: return
            try:
                body = self._request_json()
                result = auth_request_email_change(
                    db, self._session_token(), body.get("new_email"),
                    body.get("password"), ip=self._client_ip(),
                )
                self._json(result, headers={"Cache-Control": "private, no-store"})
            except AuthEmailTakenError as exc: self._json({"error": str(exc)}, 409)
            except LookupError as exc:
                self._json({"error": str(exc)}, 429 if "تلاش" in str(exc) else 401)
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400)
            return
        if path == "/api/account/email/confirm":
            uid = self._require_user()
            if uid is None: return
            try:
                body = self._request_json()
                user = auth_confirm_email_change(db, self._session_token(), body.get("code"))
                self._json({"user": user}, headers={"Cache-Control": "private, no-store"})
            except LookupError as exc:
                self._json({"error": str(exc)}, 429 if "تلاش" in str(exc) else 401)
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400)
            return
        if path == "/api/auth/verify-email/request":
            uid = self._require_user()
            if uid is None: return
            try:
                result = auth_request_email_verification(db, self._session_token())
                self._json(result, headers={"Cache-Control": "private, no-store"})
            except LookupError as exc:
                self._json({"error": str(exc)}, 429 if "تلاش" in str(exc) else 401)
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400)
            return
        if path == "/api/auth/verify-email/confirm":
            uid = self._require_user()
            if uid is None: return
            try:
                body = self._request_json()
                user = auth_confirm_email_verification(db, self._session_token(), body.get("code"))
                self._json({"user": user}, headers={"Cache-Control": "private, no-store"})
            except LookupError as exc:
                self._json({"error": str(exc)}, 429 if "تلاش" in str(exc) else 401)
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400)
            return
        if path == "/api/account/api-keys":
            uid = self._require_user()
            if uid is None: return
            try:
                body = self._request_json(); self._json(create_api_key(body.get("name", ""), body.get("scopes", "translate:write jobs:read"), uid), 201)
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400)
            return
        if path.startswith("/api/account/api-keys/") and path.endswith("/revoke"):
            uid = self._require_user()
            if uid is None: return
            try: revoke_api_key(int(path.split("/")[-2]), uid); self._json({"ok": True})
            except ValueError as exc: self._json({"error": str(exc)}, 400)
            return
        if path.startswith("/api/account/marketplace/") and path.endswith("/install"):
            uid = self._require_user()
            if uid is None: return
            try: self._json(install_marketplace_item(path.split("/")[-2], uid), 201)
            except LookupError as exc: self._json({"error": str(exc)}, 404)
            return
        if path == "/api/account/orders":
            uid = self._require_user()
            if uid is None: return
            try: self._json(create_order(self._request_json(), uid), 201)
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400)
            return
        if path == "/api/account/business-requests":
            uid = self._require_user()
            if uid is None: return
            try: self._json(create_business_request(self._request_json(), uid), 201)
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400)
            return
        if path.startswith("/api/providers/") and path.endswith("/test"):
            # Legacy path, now backed by the same config.yaml as
            # /api/provider-config/test so results always agree.
            config = read_config_safe().get("openai", {}) or {}
            self._json({"ok": bool(config.get("api_key")), "status": "ready" if config.get("api_key") else "not_configured", "base_url": config.get("base_url") or DEFAULT_BASE_URL}); return
        if path.startswith("/api/glossaries/") and path.endswith("/import"):
            gid = path.split("/")[-2]
            if not db.fetch_one("SELECT id FROM glossaries WHERE id=? AND user_id=?", (gid, self._user_id())):
                self._json({"error": "Glossary not found."}, 404); return
            try: body = self._request_json(); terms = body.get("terms", body.get("items", []))
            except (ValueError, json.JSONDecodeError) as exc: self._json({"error": str(exc)}, 400); return
            count = 0
            for term in terms if isinstance(terms, list) else []:
                if not term.get("source_term") or not term.get("target_term"): continue
                db.execute("INSERT INTO glossary_terms(user_id, glossary_id, source_term, target_term, notes) VALUES (?, ?, ?, ?, ?) ON CONFLICT(glossary_id, source_term) DO UPDATE SET target_term=excluded.target_term, notes=excluded.notes", (self._user_id(), gid, term["source_term"], term["target_term"], term.get("notes", ""))); count += 1
            self._json({"imported": count}); return
        if path.startswith("/api/library/") and path.endswith("/archive"):
            book_id = path.split("/")[-2]
            if not self._owned_book(book_id):
                self._json({"error": "Book not found."}, 404); return
            db.execute("UPDATE library_books SET archived=1, updated_at=? WHERE id=? AND user_id=?", (now(), book_id, self._user_id())); db.execute("UPDATE files SET archived=1 WHERE book_id=? AND user_id=?", (book_id, self._user_id())); self._json({"ok": True}); return
        if path.startswith("/api/library/") and path.endswith("/progress"):
            try: body = self._request_json()
            except (ValueError, json.JSONDecodeError) as exc: self._json({"error": str(exc)}, 400); return
            try:
                book_id = int(path.split("/")[3])
                if not self._owned_book(book_id):
                    raise LookupError("کتاب پیدا نشد.")
                result = book_shelves.record_progress(db, _library_user_id(self._session_token()), book_id, body.get("pages"), body.get("location"))
                self._json({"ok": True, **result}); return
            except LookupError as exc: self._json({"error": str(exc)}, 404); return
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400); return
        if path.startswith("/api/jobs/") and path.endswith("/stop"):
            job=self._job(path.split("/")[-2])
            if not job or job.status not in {"queued", "running"}: self._json({"error":"این کار قابل توقف نیست."},400); return
            if job.status=="queued":
                # Nothing has been spent yet, so a stop on a queued job is a
                # cancel: drop it from the scheduler instead of signalling a
                # worker loop that never started.
                _scheduler().cancel(job.id)
                job.cancel_requested=True; job.stop_event.set(); job.status="cancelled"; job.last_activity=job.updated_at=now(); _persist_job(job); _job_event(job, "cancelled", "کار پیش از شروع از صف حذف شد."); self._json({"ok":True}); return
            job.stop_event.set(); job.last_activity=job.updated_at=now(); _persist_job(job); _job_event(job, "stop_requested", "درخواست توقف امن ثبت شد."); self._json({"ok":True}); return
        if path.startswith("/api/jobs/") and path.endswith("/cancel"):
            job=self._job(path.split("/")[-2])
            if not job or job.status not in {"queued", "running", "paused"}: self._json({"error":"این کار قابل لغو نیست."},400); return
            job.cancel_requested=True; job.stop_event.set()
            if job.status=="queued": _scheduler().cancel(job.id); job.status="cancelled"
            job.last_activity=job.updated_at=now(); _persist_job(job); self._json({"ok":True}); return
        if path.startswith("/api/jobs/") and path.endswith("/resume"):
            job=self._job(path.split("/")[-2])
            if not job or job.filetype!="epub" or not job.pipeline_job_id or job.status not in {"paused","failed"}: self._json({"error":"این کار قابل ادامه نیست."},400); return
            job.stop_event=threading.Event(); job.cancel_requested=False; job.status="queued"; job.error=None; job.last_activity=job.updated_at=now(); _persist_job(job); _job_event(job, "resume_queued", "ادامه از آخرین جای سالم وارد صف شد."); _scheduler().submit(job, resume=True); self._json({"ok":True},202); return
        if path.startswith('/api/library/') and path.endswith('/glossary/propose'):
            try: body = self._request_json()
            except (ValueError, json.JSONDecodeError) as exc: self._json({"error": str(exc)}, 400); return
            try:
                book_id = int(path.split('/')[3])
                if not self._owned_book(book_id):
                    raise LookupError('کتاب پیدا نشد.')
                self._json(_generate_proposal(book_id, body, self._user_id()), 201)
            except LookupError as exc: self._json({'error': str(exc)}, 404)
            except account_billing.InsufficientCredit as exc: self._json({'error': str(exc)}, 402)
            except (ValueError, TypeError) as exc: self._json({'error': str(exc)}, 400)
            except Exception as exc: self._json({'error': _friendly_error(exc)}, 502)
            return
        if path == "/api/jobs/rescue/import":
            # The way back in. `POST /api/jobs/{id}/rescue` has always produced a
            # portable archive of a job's state; there was no route that read one,
            # so a rescue could be looked at and never used. This restores the
            # book and its job directory, and leaves the job `paused` so the
            # client can price the remaining chunks before spending anything.
            try:
                fields, _name, payload = _parse_upload(self)
            except ValueError as exc:
                self._json({"error": str(exc)}, 400); return
            # `force` says "replace what is on the server", which is the answer to
            # the conflict question rather than a default.
            force = (fields.get("force", "") or "").strip().lower() in {"1", "true", "yes"}
            try:
                self._json(_import_rescue(payload, force=force, user_id=self._user_id()), 201); return
            except _RescueConflict as conflict:
                # 409 with the differences, so the page can ask rather than pick.
                self._json({
                    "error": str(conflict),
                    "conflict": {
                        "id": conflict.existing.id,
                        "status": conflict.existing.status,
                        "progress": conflict.existing.progress,
                        "rescued": {
                            "chunks_already_done": conflict.imported.chunks_completed,
                            "chunk_count_total": conflict.imported.chunks_total,
                        },
                        "differences": {
                            key: {"rescue": was, "server": now_}
                            for key, (was, now_) in conflict.differences.items()
                        },
                    },
                }, 409); return
            except (ValueError, TypeError, json.JSONDecodeError) as exc:
                self._json({"error": str(exc)}, 400); return
            except OSError as exc:
                self._json({"error": str(exc)}, 500); return
        if path.startswith("/api/jobs/") and path.endswith("/rescue"):
            job = self._job(path.split("/")[-2])
            if not job: self._json({"error": "Job not found."}, 404); return
            try:
                rescue_path = _rescue_job(job)
                self._json({"ok": True, "download": f"/downloads/rescue/{job.id}", "size": rescue_path.stat().st_size}, 201)
            except OSError as exc: self._json({"error": str(exc)}, 500)
            return
        if path == "/api/library/bulk":
            # One endpoint for the library's group operations. The archive
            # route edits a single book, and a 50-book library needs the same
            # verbs over a selection without 50 round trips.
            try:
                body = self._request_json()
            except (ValueError, json.JSONDecodeError) as exc: self._json({"error": str(exc)}, 400); return
            action = str(body.get("action") or "").strip().lower()
            raw_ids = body.get("ids")
            if not isinstance(raw_ids, list):
                self._json({"error": "فهرست کتاب‌ها نامعتبر است."}, 400); return
            ids: list[int] = []
            for value in raw_ids:
                try:
                    ids.append(int(value))
                except (TypeError, ValueError):
                    continue
            # The client caps its selection at one page; this is the backstop
            # against a hand-built request trying to touch the whole table.
            ids = list(dict.fromkeys(ids))[:100]
            if not ids:
                self._json({"error": "کتابی انتخاب نشده است."}, 400); return
            uid = self._user_id()
            if action == "delete":
                # Same rows the single-book archive route hides, so a bulk
                # delete is only ever N of the action the UI already offers.
                deleted = 0
                for book_id in ids:
                    if not self._owned_book(book_id):
                        continue
                    db.execute("UPDATE library_books SET archived=1, updated_at=? WHERE id=? AND user_id=?", (now(), book_id, uid))
                    db.execute("UPDATE files SET archived=1 WHERE book_id=? AND user_id=?", (book_id, uid))
                    deleted += 1
                self._json({"ok": True, "action": "delete", "deleted": deleted, "requested": len(ids)}); return
            if action == "resume":
                resumed = 0
                skipped: list[dict] = []
                for book_id in ids:
                    if not self._owned_book(book_id):
                        skipped.append({"id": book_id, "reason": "not_found"}); continue
                    job = self._resumable_job_for_book(book_id)
                    if job is None:
                        skipped.append({"id": book_id, "reason": "not_resumable"}); continue
                    job.stop_event = threading.Event(); job.cancel_requested = False
                    job.status = "queued"; job.error = None; job.last_activity = job.updated_at = now()
                    _persist_job(job)
                    _job_event(job, "resume_queued", "ادامه از آخرین جای سالم وارد صف شد.")
                    _scheduler().submit(job, resume=True)
                    resumed += 1
                self._json({"ok": True, "action": "resume", "resumed": resumed, "skipped": skipped, "requested": len(ids)}); return
            if action == "download":
                # The whole archive is built in memory and written once: a
                # chunked/streamed zip on this HTTP/1.0 handler corrupts the
                # stream the moment the client disconnects.
                buffer = io.BytesIO()
                with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
                    count = 0
                    for book_id in ids:
                        book = self._owned_book(book_id)
                        if not book:
                            continue
                        rows = db.fetch_all("SELECT * FROM files WHERE book_id=? AND user_id=? AND kind='translated' ORDER BY id", (book_id, uid))
                        for index, row in enumerate(rows):
                            source = Path(str(row.get("path") or ""))
                            if not source.is_file():
                                continue
                            name = _safe_zip_name(str(row.get("display_name") or source.name))
                            if index:
                                stem, dot, ext = name.rpartition(".")
                                name = f"{stem}-{index}{dot}{ext}" if dot else f"{name}-{index}"
                            archive.write(source, f"{_safe_zip_name(book.get('title'))}/{name}")
                            count += 1
                if not count:
                    self._json({"error": "خروجی ترجمه‌ای برای دانلود پیدا نشد."}, 404); return
                payload = buffer.getvalue()
                try:
                    self.send_response(200)
                    self.send_header("Content-Type", "application/zip")
                    self.send_header("Content-Disposition", 'attachment; filename="kalima-library.zip"')
                    self.send_header("Content-Length", str(len(payload)))
                    self.end_headers(); self.wfile.write(payload)
                except _CLIENT_GONE:
                    pass
                return
            self._json({"error": "عملیات گروهی ناشناخته است."}, 400); return
        if path!="/api/jobs": self.send_error(404); return
        uid = self._user_id()
        content_type = self.headers.get("Content-Type", "")
        try:
            if "application/json" in content_type:
                fields = self._request_json()
                filename, upload_data = "", b""
            else:
                fields, filename, upload_data = _parse_upload(self, required=False)
        except (ValueError, json.JSONDecodeError) as exc:
            self._json({"error": str(exc)}, 400); return
        token = str(fields.get("upload_id") or fields.get("upload_token") or "").strip()
        fresh_upload = False
        try:
            if token:
                input_path = resolve_upload(uid, token)
                job_id = input_path.name.split('_', 1)[0]
                filename = filename or input_path.name.split('_', 1)[-1]
                upload_size = input_path.stat().st_size
            else:
                if not filename or not upload_data:
                    raise ValueError("فایلی برای ترجمه ارسال نشده است.")
                input_path = _store_upload(filename, upload_data, uid)
                fresh_upload = True
                job_id = input_path.name.split('_', 1)[0]
                upload_size = len(upload_data)
        except LookupError as exc:
            self._json({"error": str(exc)}, 404); return
        except ValueError as exc:
            self._json({"error": str(exc)}, 400); return
        except OSError as exc:
            self._json({"error": str(exc)}, 500); return
        suffix=Path(filename).suffix.lower()
        if suffix == ".txt":
            self._json({"error": "فایل TXT را از مسیر تأیید نمونه شروع کنید."}, 400); return
        try:
            validate_book(input_path)
        except (OSError, ValueError) as exc:
            if fresh_upload and input_path.exists(): input_path.unlink()
            self._json({"error":str(exc)},400); return
        options={key:str(fields.get(key,"") or "").strip() for key in ("from_lang","to_lang","model","mode","prompt","debug")}
        options["preserve_voice"] = str(fields.get("preserve_voice", "false"))
        options["from_lang"] = options["from_lang"] or "EN"
        options["to_lang"] = options["to_lang"] or "FA"
        # An empty model field resolves through config.yaml, not the code
        # constant, so the form and the pipeline agree on the default.
        options["model"] = options["model"] or resolve_default_model()
        if not is_supported_model(options["model"]):
            # Reject here rather than letting an unknown name reach the
            # provider, where it would fail on the first paid chunk.
            if fresh_upload and input_path.exists(): input_path.unlink()
            self._json({"error": "مدل «%s» پشتیبانی نمی‌شود." % options["model"]}, 400)
            return
        options["mode"] = options["mode"] or "fast"
        # Batch modes were removed: a stale page or archive may still send one,
        # and it must become the fast run it will actually be, not a failure.
        if options["mode"] not in {"fast", "resume", "test", "pdfbilingual"}:
            options["mode"] = "fast"
        raw_outputs = fields.get("outputs", "")
        options["outputs"] = ",".join(str(item) for item in raw_outputs) if isinstance(raw_outputs, list) else str(raw_outputs or "")
        options["style_preset"] = str(fields.get("style_preset", "literary") or "literary")
        try:
            with JOBS_LOCK:
                if _user_has_active_job(uid):
                    self._json({"error": "یک ترجمه در حال اجراست."}, 409); return
                if job_id in JOBS:
                    self._json({"error": "این فایل از قبل در حال ترجمه است."}, 409); return
                job=Job(job_id, filename, input_path, suffix.lstrip("."), upload_size, options,
                        options["from_lang"], options["to_lang"], options["model"], options["mode"],
                        style=options.get("style_preset","literary"), user_id=uid)
                _charge_job_start(uid, job.id)
                JOBS[job_id]=job
                _persist_job(job)
                _job_event(job, "queued", "کتاب به صف ترجمه اضافه شد.")
                book_id = None
                try:
                    book_id = _ensure_library_source(job)
                    snapshot = get_glossary(db, book_id, options['from_lang'], options['to_lang'])
                    # glossary_mode is the explicit switch; the form field is only a
                    # compatibility shim for clients that still send the old checkbox.
                    snapshot['auto_extract'] = fields.get('auto_glossary', 'false') == 'true' and options['mode'] != 'test'
                    options['glossary_snapshot'] = json.dumps(snapshot, ensure_ascii=False)
                    _persist_job(job)
                except Exception:
                    # The translation Job remains authoritative if the library index is unavailable.
                    pass
            _scheduler().submit(job)
            self._json({"id": job_id, "book_id": book_id,
                        "from_lang": options["from_lang"], "to_lang": options["to_lang"]},201)
        except account_billing.InsufficientCredit as exc:
            self._json({"error": str(exc)}, 402)
        except (ValueError, TypeError) as exc:
            self._json({"error": str(exc)}, 400)

    def do_PUT(self) -> None:
        if not self._guarded(): return
        if calibration_route(self, "PUT"): return
        path = urlparse(self.path).path
        # The account route answers 401 before the body is even parsed: an
        # anonymous caller must not get a JSON-decode error for a request it
        # may not make at all.
        if path == "/api/account" and self._require_user() is None: return
        if path.startswith('/api/library/') and '/glossary/proposal/approve' in path:
            try: body = self._request_json()
            except (ValueError, json.JSONDecodeError) as exc: self._json({"error": str(exc)}, 400); return
            try:
                book_id = int(path.split('/')[3])
                if not self._owned_book(book_id):
                    raise LookupError('کتاب پیدا نشد.')
                self._json(_approve_proposal(book_id, body))
            except LookupError as exc: self._json({'error': str(exc)}, 404)
            except (ValueError, TypeError) as exc: self._json({'error': str(exc)}, 400)
            return
        if path.startswith('/api/library/') and path.endswith('/glossary'):
            try:
                book_id = int(path.split('/')[3])
                if not self._owned_book(book_id):
                    raise LookupError('کتاب پیدا نشد.')
                self._json(save_glossary(db, book_id, self._request_json()))
            except LookupError as exc: self._json({'error': str(exc)}, 404)
            except (ValueError, TypeError) as exc: self._json({'error': str(exc)}, 400)
            return
        try: body = self._request_json()
        except (ValueError, json.JSONDecodeError) as exc: self._json({"error": str(exc)}, 400); return
        if path.startswith("/api/library/") and path.endswith("/shelf"):
            try:
                book_id = int(path.split("/")[3])
                if not self._owned_book(book_id):
                    raise LookupError("کتاب پیدا نشد.")
                shelf = body.get("shelf")
                result = book_shelves.set_shelf(db, _library_user_id(self._session_token()), book_id, shelf)
                self._json({"ok": True, "shelf": result}); return
            except LookupError as exc: self._json({"error": str(exc)}, 404); return
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400); return
        if path.startswith("/api/library/") and path.endswith("/tags"):
            try:
                book_id = int(path.split("/")[3])
                if not self._owned_book(book_id):
                    raise LookupError("کتاب پیدا نشد.")
                tags = book_shelves.set_tags(db, _library_user_id(self._session_token()), book_id, body.get("tags"))
                self._json({"ok": True, "tags": tags}); return
            except LookupError as exc: self._json({"error": str(exc)}, 404); return
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400); return
        if path == "/api/account":
            uid = self._require_user()
            if uid is None: return
            try: self._json(update_account(body, uid), headers={"Cache-Control": "private, no-store"})
            except (ValueError, TypeError) as exc: self._json({"error": str(exc)}, 400)
            return
        if path == "/api/provider-config":
            if not self._is_admin():
                self._json({"error": "تنظیمات Provider در سطح پلتفرم مدیریت می‌شود."}, 403); return
            try:
                candidate, default_model = _candidate_provider_config(body)
                verification = _verify_provider_config(candidate, default_model)
                if not verification["model_available"]:
                    self._json({"error": f"مدل {default_model} در Provider انتخاب‌شده پیدا نشد."}, 400); return
                config = read_config_safe()
                config["openai"] = candidate
                translation_config = dict(config.get("translation") or {})
                translation_config["default_model"] = default_model
                max_concurrency = int(body.get("max_concurrency", translation_config.get("max_concurrency", 3)))
                if not 1 <= max_concurrency <= MAX_TRANSLATION_CONCURRENCY:
                    raise ValueError(
                        f"تعداد درخواست هم‌زمان باید بین 1 تا {MAX_TRANSLATION_CONCURRENCY} باشد."
                    )
                translation_config["max_concurrency"] = max_concurrency
                config["translation"] = translation_config
                write_config(config)
                self._json({
                    "base_url": candidate["base_url"],
                    "has_api_key": True,
                    "default_model": default_model,
                    "max_concurrency": max_concurrency,
                    "verified": True,
                    "models": verification["models"],
                }); return
            except ValueError as exc:
                self._json({"error": str(exc)}, 400); return
            except Exception as exc:
                self._json({"error": _friendly_error(exc)}, 502); return
        if path == "/api/reader/settings":
            # The clamps live in app/preferences/reading.py so the reader and
            # the settings page cannot disagree about what a valid value is.
            try: clean = clean_reading_settings(body, clean_bookmarks=reader_clean_bookmarks)
            except ValueError as exc: self._json({"error": str(exc)}, 400); return
            for key, value in clean.items(): db.execute("INSERT INTO settings(key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at", (reading_setting_key(self._user_id(), key), json.dumps(value, ensure_ascii=False), now()))
            self._json({"ok": True, "value": reading_settings(self._user_id())}); return
        if path == "/api/preferences":
            try: value = save_preferences(self._user_id(), body)
            except PreferenceError as exc: self._json({"error": str(exc), "field": exc.field}, 400); return
            self._json({"ok": True, "value": value}); return
        if path == "/api/settings":
            if not self._is_admin():
                self._json({"error": "تنظیمات سراسری فقط برای مدیر سرور است."}, 403); return
            try:
                self._json(save_system_settings(db, body, is_admin=True)); return
            except SettingsError as exc:
                self._json({"error": str(exc), "field": exc.field}, 400); return
        if path.startswith("/api/library/") and path.count("/") == 3:
            book_id = path.rsplit("/", 1)[-1]
            if not self._owned_book(book_id):
                self._json({"error": "Book not found."}, 404); return
            title = str(body.get("title", "")).strip()
            if not title: self._json({"error": "Title is required."}, 400); return
            db.execute("UPDATE library_books SET title=?, author=COALESCE(?, author), description=COALESCE(?, description), updated_at=? WHERE id=? AND user_id=?", (title, body.get("author"), body.get("description"), now(), book_id, self._user_id())); self._json({"ok": True}); return
        parts = path.strip("/").split("/")
        if len(parts) == 3 and parts[0:2] == ["api", "glossaries"]:
            gid = parts[2]
            if not db.fetch_one("SELECT id FROM glossaries WHERE id=? AND user_id=?", (gid, self._user_id())):
                self._json({"error": "Glossary not found."}, 404); return
            db.execute("UPDATE glossaries SET name=COALESCE(NULLIF(?, ''), name), description=COALESCE(?, description), updated_at=? WHERE id=? AND user_id=?", (str(body.get("name", "")), body.get("description"), now(), gid, self._user_id())); self._json({"ok": True}); return
        if len(parts) == 3 and parts[0:2] == ["api", "profiles"]:
            pid = parts[2]
            if not db.fetch_one("SELECT id FROM translation_profiles WHERE id=? AND user_id=?", (pid, self._user_id())):
                self._json({"error": "Profile not found."}, 404); return
            glossary_id = body.get("glossary_id")
            if glossary_id is not None and not db.fetch_one("SELECT id FROM glossaries WHERE id=? AND user_id=?", (glossary_id, self._user_id())):
                self._json({"error": "Glossary not found."}, 404); return
            db.execute("UPDATE translation_profiles SET name=COALESCE(NULLIF(?, ''), name), system_prompt=COALESCE(NULLIF(?, ''), system_prompt), temperature=COALESCE(?, temperature), preserve_html=COALESCE(?, preserve_html), preserve_quotes=COALESCE(?, preserve_quotes), glossary_id=?, updated_at=? WHERE id=? AND user_id=?", (str(body.get("name", "")), str(body.get("system_prompt", "")), body.get("temperature"), body.get("preserve_html"), body.get("preserve_quotes"), glossary_id, now(), pid, self._user_id())); self._json({"ok": True}); return
        if len(parts) == 3 and parts[0:2] == ["api", "providers"]:
            if not self._is_admin():
                self._json({"error": "تنظیمات Provider در سطح پلتفرم مدیریت می‌شود."}, 403); return
            # Kept for backward compatibility, but writes go through the
            # same config.yaml path as /api/provider-config so this can
            # never diverge into a second base URL.
            provider_id = parts[2]
            db.execute("UPDATE providers SET name=COALESCE(NULLIF(?, ''), name), base_url=COALESCE(NULLIF(?, ''), base_url), default_model=COALESCE(?, default_model), enabled=COALESCE(?, enabled), updated_at=? WHERE id=?", (str(body.get("name", "")), str(body.get("base_url", "")), body.get("default_model"), body.get("enabled"), now(), provider_id))
            if body.get("base_url"): update_openai_config(base_url=str(body.get("base_url")))
            self._json({"ok": True}); return
        self.send_error(404)

    def do_DELETE(self) -> None:
        if not self._guarded(): return
        path = urlparse(self.path).path
        if path == "/api/preferences":
            self._json({"ok": True, "value": reset_preferences(self._user_id())}); return
        parts = path.strip("/").split("/")
        if len(parts) == 3 and parts[0:2] == ["api", "jobs"]:
            job = self._job(parts[2])
            if not job: self._json({"error": "Job not found."}, 404); return
            if job.status in {"queued", "running"}: self._json({"error": "Stop or cancel the job before deleting it."}, 409); return
            with JOBS_LOCK: JOBS.pop(job.id, None)
            meta = JOB_META_DIR / f"{job.id}.json"
            if meta.exists(): meta.unlink()
            db.execute("DELETE FROM jobs WHERE id=? AND user_id=?", (job.id, int(job.user_id))); self._json({"ok": True}); return
        if len(parts) == 3 and parts[0:2] == ["api", "library"]:
            book_id = parts[2]
            if not self._owned_book(book_id):
                self._json({"error": "Book not found."}, 404); return
            uid = self._user_id()
            files = db.fetch_all("SELECT path FROM files WHERE book_id=? AND user_id=?", (book_id, uid))
            active = db.fetch_one("SELECT j.id FROM jobs j JOIN files f ON f.job_id=j.id WHERE f.book_id=? AND f.user_id=? AND j.status IN ('queued','running') LIMIT 1", (book_id, uid))
            if active: self._json({"error": "این کتاب در حال ترجمه است و فعلاً قابل حذف نیست."}, 409); return
            db.execute("DELETE FROM files WHERE book_id=? AND user_id=?", (book_id, uid)); db.execute("DELETE FROM library_books WHERE id=? AND user_id=?", (book_id, uid))
            # Keep deletion scoped to this library book.
            for item in files:
                file_path = Path(item["path"])
                if file_path.is_file() and (UPLOAD_DIR in file_path.parents or WEB_OUTPUT_DIR in file_path.parents):
                    try: file_path.unlink()
                    except OSError: pass
            self._json({"ok": True}); return
        table_map = {"glossaries": "glossaries", "memory": "translation_memory", "profiles": "translation_profiles"}
        if len(parts) == 3 and parts[0] == "api" and parts[1] in table_map:
            db.execute(f"DELETE FROM {table_map[parts[1]]} WHERE id=? AND user_id=?", (parts[2], self._user_id())); self._json({"ok": True}); return
        self.send_error(404)


def main() -> None:
    install_job_log()
    restore_jobs()
    try:
        db.prune_api_calls(get_analytics_config()["retention_days"])
    except Exception:
        # Retention is housekeeping; a locked ledger must not stop the server.
        pass
    try:
        # Security tables are append-only too: every failed login and every
        # abandoned OAuth flow leaves a row. Prune on the same housekeeping
        # path so they do not grow without bound.
        db.prune_auth_attempts(get_analytics_config()["retention_days"])
        db.prune_oauth_states()
    except Exception:
        pass
    try:
        # Phase 3: the chain watcher is the only payment authority. It starts
        # only when billing.crypto is enabled in config; a deployment without
        # checkout never touches the network. A watcher that cannot start must
        # not keep the server down — invoices stay unobserved until restart.
        if account_crypto.start_watcher() is not None:
            print("KALIMA: crypto checkout watcher started (USDT-TRC20).")
    except Exception:
        pass
    host = (os.environ.get("KALIMA_HOST") or "127.0.0.1").strip()
    try:
        port = int(os.environ.get("KALIMA_PORT") or 8765)
    except ValueError:
        port = 8765
    if host not in {"127.0.0.1", "localhost", "::1"}:
        # Binding a public interface is now a deliberate deployment choice;
        # put a TLS reverse proxy in front of it (LAUNCH.md Phase A).
        print("KALIMA: non-loopback bind requested. Use a TLS reverse proxy and set KALIMA_ALLOWED_HOSTS.")
    print(f"KALIMA UI: http://{host}:{port}")
    ThreadingHTTPServer((host, port), Handler).serve_forever()


def _publish_as_canonical_module(module_name: str | None = None, registry: dict | None = None) -> None:
    """Make ``from app import web`` resolve to the module that is running.

    ``python -m app.web`` executes this file as ``__main__`` and never
    registers it under ``app.web``. A later ``from app import web`` -- the
    calibration routes do exactly that -- would then import a *second* copy
    with its own ``JOBS``, ``_SCHEDULER`` and ``Job`` class. A job created in
    that copy is invisible to the running server, which is how starting a
    calibrated book landed on the monitor with "job not found".

    Registering the running module under its canonical name makes every later
    import resolve to this single instance. A normal ``import app.web`` is
    already registered, so ``setdefault`` leaves it untouched.
    """
    registry = sys.modules if registry is None else registry
    name = __name__ if module_name is None else module_name
    if name == "app.web":
        return
    module = registry.get(name)
    if module is None:
        return
    registry.setdefault("app.web", module)
    parent = registry.get("app")
    if parent is not None:
        setattr(parent, "web", module)


if __name__ == "__main__":
    _publish_as_canonical_module()
    main()
