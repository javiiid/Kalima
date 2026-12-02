"""Analytics, dashboard, account portal, system settings and metrics.

These are the "look at what happened" surfaces. They read the same database
from several angles, so the integration risk is a query that silently returns
another user's numbers or an empty page where a real one should be.
"""
from __future__ import annotations

from pathlib import Path

from app import web
from tests.integration.conftest import make_user, seed_api_call, seed_job


def _memory_job(job_id: str, user_id: int, status: str) -> web.Job:
    job = web.Job(
        job_id, f"{job_id}.epub", Path(f"{job_id}.epub"), "epub", 10, {}, "EN", "FA",
        "gpt-5.6-luna", "fast", status=status, user_id=user_id,
    )
    web.JOBS[job_id] = job
    return job


def test_analytics_overview_and_jobs_reflect_recorded_calls(api, db, user):
    uid, token = user
    seed_job(db, uid, "job-a", status="completed", completed=5, total=5)
    seed_api_call(db, uid, job_id="job-a", input_tokens=100, output_tokens=50, cost_usd=0.002)
    seed_api_call(db, uid, job_id="job-a", input_tokens=40, output_tokens=10, cost_usd=0.001)

    overview = api.get("/api/analytics/overview?since=30d", token=token)
    assert overview.status == 200
    totals = overview.json["totals"]
    assert totals["requests"] == 2
    assert totals["input_tokens"] == 140
    assert totals["cost_usd"] == 0.003
    assert totals["jobs"] == 1

    jobs = api.get("/api/analytics/jobs?since=30d", token=token)
    assert jobs.status == 200
    assert [item["job_id"] for item in jobs.json["items"]] == ["job-a"]

    cost = api.get("/api/analytics/cost?since=30d&bucket=model", token=token)
    assert cost.status == 200
    assert cost.json["series"]


def test_analytics_is_scoped_and_all_scope_needs_admin(api, db):
    uid_a, token_a = make_user(db, "ana-a@example.com")
    _, token_b = make_user(db, "ana-b@example.com")
    seed_api_call(db, uid_a, cost_usd=0.01)

    mine = api.get("/api/analytics/overview?since=30d", token=token_b)
    assert mine.json["totals"]["requests"] == 0

    forbidden = api.get("/api/analytics/overview?since=30d&scope=all", token=token_b)
    assert forbidden.status == 403


def test_dashboard_summary_counts_live_jobs(api, db, user):
    uid, token = user
    _memory_job("d-run", uid, "running")
    _memory_job("d-pause", uid, "paused")
    _memory_job("d-done", uid, "completed")
    _memory_job("d-fail", uid, "failed")

    summary = api.get("/api/dashboard/summary", token=token)
    assert summary.status == 200
    assert summary.json["active_jobs"] == 1
    assert summary.json["paused_jobs"] == 1
    assert summary.json["completed_jobs"] == 1
    assert summary.json["failed_jobs"] == 1
    assert summary.json["total_books"] == 4


def test_account_portal_returns_the_catalogues(api, db, user):
    _, token = user
    portal = api.get("/api/account/portal", token=token)
    assert portal.status == 200
    for key in ("overview", "plans", "packages", "api_keys", "marketplace", "orders", "publisher"):
        assert key in portal.json


def test_system_settings_are_admin_only(api, db):
    _, token_admin = make_user(db, "admin@example.com")
    _, token_member = make_user(db, "member@example.com")

    as_admin = api.get("/api/settings", token=token_admin)
    assert as_admin.status == 200
    assert as_admin.json["meta"]["is_admin"] is True
    assert as_admin.json["sections"]

    as_member = api.get("/api/settings", token=token_member)
    assert as_member.status == 200
    assert as_member.json["meta"]["is_admin"] is False

    refused = api.put("/api/settings", token=token_member, body={"translation.default_model": "gpt-5.6-luna"})
    assert refused.status == 403


def test_metrics_are_admin_only(api, db):
    _, token_admin = make_user(db, "metrics-admin@example.com")
    _, token_member = make_user(db, "metrics-member@example.com")

    snapshot = api.get("/api/metrics", token=token_admin)
    assert snapshot.status == 200
    assert snapshot.json["version"]
    assert "jobs" in snapshot.json

    assert api.get("/api/metrics", token=token_member).status == 403
