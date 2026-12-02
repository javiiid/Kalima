"""Logs section: the event viewer, its filters and its summary cards.

The log viewer reads the same ``job_events`` table the pipeline writes, joined
to ``jobs`` for ownership. These tests seed a small event history and pin the
filtering, ordering and admin-only "all users" scope.
"""
from __future__ import annotations

from tests.integration.conftest import make_user, seed_event, seed_job


def _seed_history(db, user_id):
    seed_job(db, user_id, "job-log", status="completed")
    seed_event(db, "job-log", "chunk 1 translated", level="INFO", category="job", event="progress")
    seed_event(db, "job-log", "provider timeout", level="ERROR", category="provider", event="error")
    seed_event(db, "job-log", "retry scheduled", level="WARNING", category="job", event="retry")


def test_logs_list_and_level_filter(api, db, user):
    uid, token = user
    _seed_history(db, uid)

    everything = api.get("/api/logs", token=token)
    assert everything.status == 200
    assert len(everything.json["items"]) == 3

    errors = api.get("/api/logs?level=ERROR", token=token)
    assert errors.status == 200
    assert [item["level"] for item in errors.json["items"]] == ["ERROR"]

    provider = api.get("/api/logs?category=provider", token=token)
    assert [item["message"] for item in provider.json["items"]] == ["provider timeout"]


def test_logs_search_and_job_filter(api, db, user):
    uid, token = user
    _seed_history(db, uid)
    hits = api.get("/api/logs?q=retry", token=token)
    assert [item["message"] for item in hits.json["items"]] == ["retry scheduled"]

    by_job = api.get("/api/logs?job_id=job-log", token=token)
    assert len(by_job.json["items"]) == 3


def test_logs_summary_counts_by_level(api, db, user):
    uid, token = user
    _seed_history(db, uid)
    summary = api.get("/api/logs/summary?since=24h", token=token)
    assert summary.status == 200
    assert summary.json["total"] == 3
    assert summary.json["by_level"]["ERROR"] == 1
    assert summary.json["by_category"]["job"] == 2


def test_job_events_order_and_ownership(api, db):
    uid_a, token_a = make_user(db, "logs-a@example.com")
    _, token_b = make_user(db, "logs-b@example.com")
    _seed_history(db, uid_a)

    ascending = api.get("/api/jobs/job-log/events?order=asc", token=token_a)
    assert ascending.status == 200
    assert ascending.json["items"][0]["message"] == "chunk 1 translated"

    descending = api.get("/api/jobs/job-log/events?order=desc", token=token_a)
    assert descending.json["items"][0]["message"] == "retry scheduled"

    assert api.get("/api/jobs/job-log/events", token=token_b).status == 404


def test_all_users_scope_is_admin_only(api, db):
    uid_a, token_admin = make_user(db, "logs-admin@example.com")
    _, token_member = make_user(db, "logs-member@example.com")
    _seed_history(db, uid_a)

    assert api.get("/api/logs?scope=all", token=token_member).status == 403
    as_admin = api.get("/api/logs?scope=all", token=token_admin)
    assert as_admin.status == 200
    assert len(as_admin.json["items"]) == 3
