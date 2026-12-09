"""Auth + health section, end to end over HTTP.

The unit tests cover hashing and session rows in isolation. This module proves
the *wiring*: the real handler mints a cookie, the CSRF double-submit is
enforced on mutating calls, and a session token resolves to the right user on
later requests.
"""
from __future__ import annotations

from tests.integration.conftest import make_user


def test_health_and_version_are_public(api):
    health = api.get("/api/health")
    assert health.status == 200
    assert health.json["status"] in {"ready", "error"}
    assert health.json["version"]

    version = api.get("/api/version")
    assert version.status == 200
    assert version.json["name"] == "kalima"


def test_signup_login_me_and_logout_round_trip(api, db):
    created = api.post(
        "/api/auth/signup",
        body={"email": "flow@example.com", "password": "Sup3r-secret-pass", "display_name": "Flow"},
    )
    assert created.status == 201
    assert created.json["user"]["email"] == "flow@example.com"
    assert "password_hash" not in created.json["user"]
    # The signup response carries a session cookie.
    assert "Set-Cookie" in created.headers

    login = api.post(
        "/api/auth/login",
        body={"email": "flow@example.com", "password": "Sup3r-secret-pass"},
    )
    assert login.status == 200
    cookie = login.headers["Set-Cookie"]
    assert "kalima_session" in cookie
    token = cookie.split("kalima_session=", 1)[1].split(";", 1)[0]

    me = api.get("/api/auth/me", token=token)
    assert me.status == 200
    assert me.json["user"]["email"] == "flow@example.com"

    sessions = api.get("/api/auth/sessions", token=token)
    assert sessions.status == 200
    assert sum(1 for item in sessions.json["items"] if item["current"]) == 1

    logout = api.post("/api/auth/logout", token=token)
    assert logout.status == 200
    assert logout.json["ok"] is True

    # The token is dead after logout.
    assert api.get("/api/auth/me", token=token).status == 401


def test_duplicate_signup_conflicts_and_bad_password_is_rejected(api, db):
    api.post(
        "/api/auth/signup",
        body={"email": "dup@example.com", "password": "Sup3r-secret-pass", "display_name": "Dup"},
    )
    again = api.post(
        "/api/auth/signup",
        body={"email": "dup@example.com", "password": "Sup3r-secret-pass", "display_name": "Dup"},
    )
    assert again.status == 409

    bad = api.post(
        "/api/auth/signup",
        body={"email": "short@example.com", "password": "short", "display_name": "Short"},
    )
    assert bad.status == 400


def test_wrong_password_is_unauthorised(api, db):
    api.post(
        "/api/auth/signup",
        body={"email": "wrong@example.com", "password": "Sup3r-secret-pass", "display_name": "Wrong"},
    )
    response = api.post(
        "/api/auth/login",
        body={"email": "wrong@example.com", "password": "not-the-pass"},
    )
    assert response.status == 401


def test_cookie_mutation_without_csrf_token_is_refused(api, db):
    _, token = make_user(db, "csrf@example.com")
    refused = api.post("/api/auth/logout", token=token, csrf=False)
    assert refused.status == 403
    # The session is still alive because the write never ran.
    assert api.get("/api/auth/me", token=token).status == 200


def test_two_sessions_resolve_to_their_own_user(api, db):
    _, token_a = make_user(db, "a@example.com")
    _, token_b = make_user(db, "b@example.com")
    assert api.get("/api/auth/me", token=token_a).json["user"]["email"] == "a@example.com"
    assert api.get("/api/auth/me", token=token_b).json["user"]["email"] == "b@example.com"


def test_account_portal_is_gated_by_the_session(api, db):
    # Phase 0-1: the portal is the first surface where the anonymous fallback
    # in `_user_id` would be a data breach, so it 401s without a session even
    # though user #1 exists, and the refusal is not cacheable.
    refused = api.get("/api/account/portal")
    assert refused.status == 401
    assert refused.json["error"]
    assert refused.headers.get("Cache-Control") == "private, no-store"

    # With a session the portal answers for the session's own account.
    _, token = make_user(db, "gated@example.com")
    portal = api.get("/api/account/portal", token=token)
    assert portal.status == 200
    assert portal.json["capabilities"]
    assert portal.headers.get("Cache-Control") == "private, no-store"


def test_auth_events_are_recorded_for_the_signed_in_user(api, db):
    _, token = make_user(db, "events@example.com")
    response = api.get("/api/auth/events?limit=10", token=token)
    assert response.status == 200
    assert isinstance(response.json["items"], list)
    assert response.json["items"], "login should have produced at least one auth event"
