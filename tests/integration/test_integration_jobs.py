"""Jobs section: upload, estimate, create, monitor, stop/resume, delete.

The provider call and the background runner are neutralised in the harness, so
these assert the HTTP/state wiring a monitor page depends on: the job is
created with the right fields, the list is user-scoped, and every lifecycle
verb answers with the status the UI branches on.
"""
from __future__ import annotations

from pathlib import Path

from app import web
from app.calibration.documents import make_epub
from tests.integration.conftest import make_user, seed_event, seed_job, utc_now


def _epub_bytes() -> bytes:
    import tempfile

    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "book.epub"
        make_epub(path, [("Chapter 1", "<p>" + "Hello world. " * 40 + "</p>")], "Test Book")
        return path.read_bytes()


def _memory_job(job_id: str, user_id: int, *, status: str = "queued", filetype: str = "epub", pipeline_job_id=None) -> web.Job:
    job = web.Job(
        job_id, "book.epub", Path("book.epub"), filetype, 10, {}, "EN", "FA",
        "gpt-5.6-luna", "fast", status=status, user_id=user_id,
        pipeline_job_id=pipeline_job_id,
    )
    web.JOBS[job_id] = job
    return job


def test_upload_then_estimate_measures_the_file(api, db, user):
    uid, token = user
    uploaded = api.upload(
        "/api/jobs/upload",
        fields={},
        files={"book": ("sample.txt", b"First paragraph.\n\nSecond paragraph.\n")},
        token=token,
    )
    assert uploaded.status == 201
    assert uploaded.json["filename"] == "sample.txt"
    file_path = uploaded.json["file_path"]
    assert Path(file_path).is_file()

    estimate = api.post("/api/jobs/estimate", token=token, body={"file_path": file_path})
    assert estimate.status == 200
    assert estimate.json["chunk_count"] >= 1
    assert "estimated_cost" in estimate.json


def test_estimate_rejects_a_path_outside_the_upload_dir(api, db, user, tmp):
    _, token = user
    outside = tmp / "elsewhere.txt"
    outside.write_text("nope", encoding="utf-8")
    response = api.post("/api/jobs/estimate", token=token, body={"file_path": str(outside)})
    assert response.status == 404


def test_create_job_from_uploaded_epub(api, db, user, monkeypatch):
    uid, token = user
    monkeypatch.setattr(web, "_charge_job_start", lambda *args, **kwargs: {})
    uploaded = api.upload(
        "/api/jobs/upload",
        fields={},
        files={"book": ("book.epub", _epub_bytes())},
        token=token,
    )
    assert uploaded.status == 201

    _, other_token = make_user(db, "other@example.com")
    fields = {"upload_id": uploaded.json["upload_id"], "from_lang": "EN", "to_lang": "FA"}
    denied = api.post("/api/jobs", token=other_token, body=fields)
    assert denied.status == 404
    assert api.get("/api/jobs", token=other_token).json["items"] == []

    created = api.post(
        "/api/jobs",
        token=token,
        body=fields,
    )
    assert created.status == 201, created.body
    job_id = created.json["id"]
    assert created.json["book_id"]

    listing = api.get("/api/jobs", token=token)
    assert listing.status == 200
    assert any(item["id"] == job_id for item in listing.json["items"])

    detail = api.get(f"/api/jobs/{job_id}", token=token)
    assert detail.status == 200
    assert detail.json["filetype"] == "EPUB"
    assert detail.json["status"] in {"queued", "running"}

    chunks = api.get(f"/api/jobs/{job_id}/chunks", token=token)
    assert chunks.status == 200
    assert chunks.json["available"] is False


def test_txt_cannot_start_a_job_directly(api, db, user):
    _, token = user
    uploaded = api.upload(
        "/api/jobs/upload",
        fields={},
        files={"book": ("notes.txt", b"plain text")},
        token=token,
    )
    response = api.post("/api/jobs", token=token, body={"upload_id": uploaded.json["upload_id"]})
    assert response.status == 400


def test_job_list_filters_by_status(api, db, user):
    uid, token = user
    seed_job(db, uid, "job-done", status="completed")
    seed_job(db, uid, "job-fail", status="failed")
    _memory_job("job-run", uid, status="running")

    running = api.get("/api/jobs?status=running", token=token)
    assert running.status == 200
    assert [item["id"] for item in running.json["items"]] == ["job-run"]


def test_stop_on_a_queued_job_cancels_it(api, db, user):
    uid, token = user
    _memory_job("job-q", uid, status="queued")
    response = api.post("/api/jobs/job-q/stop", token=token)
    assert response.status == 200
    assert web.JOBS["job-q"].status == "cancelled"


def test_stop_on_a_running_job_requests_a_safe_stop(api, db, user):
    uid, token = user
    job = _memory_job("job-r", uid, status="running")
    response = api.post("/api/jobs/job-r/stop", token=token)
    assert response.status == 200
    assert job.stop_event.is_set()
    assert job.status == "running"


def test_resume_requires_a_paused_epub_with_a_pipeline(api, db, user):
    uid, token = user
    _memory_job("job-p", uid, status="paused", pipeline_job_id=None)
    assert api.post("/api/jobs/job-p/resume", token=token).status == 400

    _memory_job("job-ok", uid, status="paused", pipeline_job_id="pipeline-1")
    resumed = api.post("/api/jobs/job-ok/resume", token=token)
    assert resumed.status == 202
    assert web.JOBS["job-ok"].status == "queued"


def test_job_detail_and_events_are_scoped_to_the_owner(api, db):
    uid_a, token_a = make_user(db, "owner-a@example.com")
    _, token_b = make_user(db, "owner-b@example.com")
    _memory_job("private", uid_a, status="running")
    seed_job(db, uid_a, "private", status="running")
    seed_event(db, "private", "chunk 1 done")

    assert api.get("/api/jobs/private", token=token_a).status == 200
    assert api.get("/api/jobs/private", token=token_b).status == 404

    events = api.get("/api/jobs/private/events", token=token_a)
    assert events.status == 200
    assert events.json["items"]


def test_delete_refuses_active_and_removes_finished_jobs(api, db, user):
    uid, token = user
    _memory_job("job-active", uid, status="running")
    assert api.delete("/api/jobs/job-active", token=token).status == 409

    _memory_job("job-done", uid, status="completed")
    seed_job(db, uid, "job-done", status="completed")
    removed = api.delete("/api/jobs/job-done", token=token)
    assert removed.status == 200
    assert "job-done" not in web.JOBS
    assert db.fetch_one("SELECT 1 FROM jobs WHERE id=?", ("job-done",)) is None


def test_unknown_job_is_a_clean_404(api, db, user):
    _, token = user
    assert api.get("/api/jobs/does-not-exist", token=token).status == 404
