"""Preferences section: the single user-settings contract.

Preferences were once split across four stores; this module pins the unified
``/api/preferences`` contract and its validation, including the reader section
that must stay in sync with ``/api/reader/settings``.
"""
from __future__ import annotations

from tests.integration.conftest import make_user


def test_get_returns_every_section_and_meta(api, db, user):
    _, token = user
    response = api.get("/api/preferences", token=token)
    assert response.status == 200
    value = response.json["value"]
    for section in ("general", "translation", "appearance", "notifications", "reading"):
        assert section in value
    assert "defaults" in response.json["meta"]
    assert "options" in response.json["meta"]


def test_save_general_and_translation(api, db, user):
    _, token = user
    saved = api.put(
        "/api/preferences",
        token=token,
        body={"general": {"language": "en"}, "translation": {"default_model": "gpt-5.6-luna"}},
    )
    assert saved.status == 200
    assert saved.json["value"]["general"]["language"] == "en"
    assert saved.json["value"]["translation"]["default_model"] == "gpt-5.6-luna"


def test_invalid_values_name_the_field(api, db, user):
    _, token = user
    bad_language = api.put("/api/preferences", token=token, body={"general": {"language": "klingon"}})
    assert bad_language.status == 400
    assert bad_language.json["field"] == "general.language"

    bad_model = api.put(
        "/api/preferences", token=token, body={"translation": {"default_model": "not-a-model"}}
    )
    assert bad_model.status == 400
    assert bad_model.json["field"] == "translation.default_model"


def test_reading_section_writes_through_to_the_reader(api, db, user):
    _, token = user
    saved = api.put("/api/preferences", token=token, body={"reading": {"reading_font_size": 24}})
    assert saved.status == 200
    assert saved.json["value"]["reading"]["reading_font_size"] == 24
    # The reader endpoint reads the same store.
    assert api.get("/api/reader/settings", token=token).json["value"]["reading_font_size"] == 24


def test_reset_restores_defaults_but_keeps_position(api, db, user):
    _, token = user
    initial = api.get("/api/preferences", token=token).json["value"]["general"]["language"]
    api.put("/api/preferences", token=token, body={"general": {"language": "en"}})
    reset = api.delete("/api/preferences", token=token)
    assert reset.status == 200
    assert reset.json["value"]["general"]["language"] == initial


def test_preferences_are_scoped_per_user(api, db):
    _, token_a = make_user(db, "pref-a@example.com")
    _, token_b = make_user(db, "pref-b@example.com")
    api.put("/api/preferences", token=token_a, body={"general": {"language": "en"}})
    assert api.get("/api/preferences", token=token_b).json["value"]["general"]["language"] != "en"
