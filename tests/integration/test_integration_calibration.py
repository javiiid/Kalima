"""Calibration workshop section: create, read, edit, guard.

The workshop is the gated entry to a full-book run, so its contract is strict:
a session is created from a stored upload, edits are revision-checked, and a
profile cannot be approved before its samples are. These drive the real
``/api/calibrations`` routes with a service rooted in a temp directory.
"""
from __future__ import annotations

import pytest

from app.calibration import routes as calibration_routes
from app.calibration.service import CalibrationService


@pytest.fixture
def workshop(tmp_path, monkeypatch, db):
    monkeypatch.setattr(calibration_routes, "_services", {})

    def factory(user_id: int = 1):
        return CalibrationService(
            db, tmp_path / "calibrations" / str(user_id), user_id=int(user_id)
        )

    monkeypatch.setattr(calibration_routes, "get_service", factory)
    return tmp_path


def _create_session(api, token, *, extra=None):
    uploaded = api.upload(
        "/api/jobs/upload",
        fields={},
        files={"book": ("novel.txt", b"Chapter one.\n\nA quiet river ran through the town.\n\nChapter two.\n")},
        token=token,
    )
    assert uploaded.status == 201
    body = {
        "upload_id": uploaded.json["upload_id"],
        "model": "gpt-5.6-luna",
        "final_model": "gpt-5.6-luna",
        "tone": "literary",
        "from_lang": "EN",
        "to_lang": "FA",
    }
    body.update(extra or {})
    return api.post("/api/calibrations", token=token, body=body)


def test_create_session_returns_a_calibratable_payload(api, db, user, workshop):
    _, token = user
    created = _create_session(api, token)
    assert created.status == 201, created.body
    payload = created.json
    assert payload["state"] == "AWAITING_USER_CALIBRATION"
    assert payload["unit_count"] >= 1
    assert payload["candidates"]
    assert {tone["id"] for tone in payload["tones"]} >= {"literary", "academic"}
    assert "quote" in payload


def test_session_is_listed_and_readable(api, db, user, workshop):
    _, token = user
    created = _create_session(api, token)
    session_id = created.json["id"]

    listing = api.get("/api/calibrations", token=token)
    assert listing.status == 200
    assert any(item["id"] == session_id for item in listing.json["items"])

    fetched = api.get(f"/api/calibrations/{session_id}", token=token)
    assert fetched.status == 200
    assert fetched.json["id"] == session_id


def test_edit_bumps_revision_and_rejects_unknown_tone(api, db, user, workshop):
    _, token = user
    created = _create_session(api, token)
    session_id = created.json["id"]
    revision = created.json["revision"]

    edited = api.put(
        f"/api/calibrations/{session_id}",
        token=token,
        body={"tone": "academic", "revision": revision},
    )
    assert edited.status == 200
    assert edited.json["profile"]["tone"] == "academic"
    assert edited.json["revision"] == revision + 1

    bad_tone = api.put(
        f"/api/calibrations/{session_id}",
        token=token,
        body={"tone": "shakespearean", "revision": edited.json["revision"]},
    )
    assert bad_tone.status == 422


def test_edit_with_stale_revision_conflicts(api, db, user, workshop):
    _, token = user
    created = _create_session(api, token)
    session_id = created.json["id"]
    first = api.put(f"/api/calibrations/{session_id}", token=token, body={"tone": "academic", "revision": 0})
    assert first.status == 200
    stale = api.put(f"/api/calibrations/{session_id}", token=token, body={"tone": "modern", "revision": 0})
    assert stale.status == 409
    assert stale.json["code"] == "CALIBRATION_CONFLICT"


def test_srt_and_quality_outputs_are_refused(api, db, user, workshop):
    _, token = user
    response = _create_session(api, token, extra={"outputs": ["srt"]})
    assert response.status == 422


def test_approve_before_samples_conflicts(api, db, user, workshop):
    _, token = user
    created = _create_session(api, token)
    session_id = created.json["id"]
    response = api.post(
        f"/api/calibrations/{session_id}/approve",
        token=token,
        body={"revision": created.json["revision"]},
    )
    assert response.status == 409


def test_upload_id_traversal_is_refused(api, db, user, workshop):
    _, token = user
    response = api.post(
        "/api/calibrations",
        token=token,
        body={"upload_id": "../etc/passwd", "model": "gpt-5.6-luna", "final_model": "gpt-5.6-luna"},
    )
    assert response.status == 422


def test_unknown_session_is_a_clean_404(api, db, user, workshop):
    _, token = user
    assert api.get("/api/calibrations/nope", token=token).status == 404
